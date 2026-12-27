<?php
declare(strict_types=1);
require_once __DIR__ . '/data-integrity.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    header('Allow: POST, OPTIONS');
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    send_json(['error' => 'Методът не е позволен.'], 405);
}

$rawInput = file_get_contents('php://input');
$body = json_decode($rawInput ?: '{}', true);
if (!is_array($body)) {
    $body = $_POST;
}

$vin = strtoupper(trim((string)($body['vin'] ?? '')));

if ($vin === '') {
    send_json(['error' => 'Моля, въведете VIN номер.'], 400);
}

if (!preg_match('/^[A-HJ-NPR-Z0-9]{17}$/', $vin)) {
    send_json(['error' => 'VIN номерът трябва да съдържа точно 17 символа (без буквите I, O и Q).'], 400);
}

$apiUrl = 'https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValuesExtended/' . rawurlencode($vin) . '?format=json';
$response = fetch_json_text($apiUrl, [
    'Accept: application/json',
    'User-Agent: VINTRAX/1.0 (+https://vintrax.info)',
]);

if (!$response['ok']) {
    send_json(['error' => 'VIN декодерът не отговори. Опитайте отново по-късно.'], 502);
}

$decoded = json_decode($response['body'], true);
if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded) || !is_array(json_decode($response['body'])->Results ?? null)) {
    send_json(['error' => 'Неочакван отговор от VIN декодера.'], 502);
}

try {
    $vehicle = vt_vehicle($decoded, $vin);
} catch (RuntimeException) {
    send_json(['error' => 'Неочакван отговор от VIN декодера.'], 502);
}

// A full-VIN decoding warning does not invalidate a separate manufacturer-code lookup.
if (!$vehicle['found']) {
    $code = vt_wmi_code($vin);
    $vehicle['wmi'] = ['code' => $code, 'status' => 'unavailable', 'source' => 'nhtsa_vpic_wmi', 'retrievedAt' => gmdate('c')];
    $wmiResponse = fetch_json_text('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeWMI/' . rawurlencode($code) . '?format=json', ['Accept: application/json'], 6);
    if ($wmiResponse['ok']) {
        try {
            $vehicle['wmi'] = vt_wmi(json_decode($wmiResponse['body'], true), $code);
        } catch (RuntimeException) {
            // Preserve the full decoder's outcome, with a distinct WMI failure state.
        }
    }
}
// Cars built for Europe are mostly not in the NHTSA catalogue. For makes that put the
// model code in a fixed place in the VIN, add the model (and, for the VW group, the
// year) in separate fields, so the page can show them marked as read from the VIN.
if (!$vehicle['found']) {
    $pattern = vt_vin_pattern($vin);
    if ($pattern !== null) {
        $vehicle['patternMake'] = $pattern['make'];
        $vehicle['patternModel'] = $pattern['model'];
        $vehicle['patternModelYear'] = $pattern['modelYear'];
        $vehicle['patternSource'] = 'vin_model_code';
    }
}
$vehicle = vt_localize_vehicle($vehicle);
send_json($vehicle);

function send_json(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fetch_json_text(string $url, array $headers, int $timeout = 15): array
{
    if (function_exists('curl_init')) {
        $curl = curl_init($url);
        curl_setopt_array($curl, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_CONNECTTIMEOUT => min(8, $timeout),
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_HTTPHEADER => $headers,
        ]);
        $body = curl_exec($curl);
        $status = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        $error = curl_error($curl);
        curl_close($curl);

        return [
            'ok' => $body !== false && $status >= 200 && $status < 300,
            'status' => $status,
            'body' => $body === false ? '' : (string)$body,
            'error' => $error,
        ];
    }

    $context = stream_context_create([
        'http' => [
            'method' => 'GET',
            'header' => implode("\r\n", $headers),
            'timeout' => $timeout,
            'ignore_errors' => true,
        ],
    ]);

    $body = @file_get_contents($url, false, $context);
    $status = 0;
    foreach ($http_response_header ?? [] as $header) {
        if (preg_match('/^HTTP\/\S+\s+(\d+)/', $header, $matches)) {
            $status = (int)$matches[1];
            break;
        }
    }

    return [
        'ok' => $body !== false && $status >= 200 && $status < 300,
        'status' => $status,
        'body' => $body === false ? '' : (string)$body,
        'error' => $body === false ? 'file_get_contents failed' : '',
    ];
}

/**
 * Display clean-up for the VIN decoder: rounds the engine size and, on the
 * Bulgarian pages, translates common decoder values. Requests from the
 * English pages (/en/) keep the original decoder wording.
 */
function vt_localize_vehicle(array $vehicle): array
{
    $liters = $vehicle['engineLiters'] ?? null;
    if (is_string($liters) && is_numeric($liters) && (float)$liters > 0) {
        $vehicle['engineLiters'] = number_format(round((float)$liters, 1), 1, '.', '');
    }

    $refererPath = (string)(parse_url((string)($_SERVER['HTTP_REFERER'] ?? ''), PHP_URL_PATH) ?? '');
    if ($refererPath === '/en' || str_starts_with($refererPath, '/en/')) {
        return $vehicle;
    }

    $maps = [
        'fuelType' => [
            'Gasoline' => 'Бензин',
            'Diesel' => 'Дизел',
            'Electric' => 'Електричество',
            'Flexible Fuel Vehicle (FFV)' => 'Гъвкаво гориво (FFV)',
            'Compressed Natural Gas (CNG)' => 'Метан (CNG)',
            'Liquefied Natural Gas (LNG)' => 'Втечнен природен газ (LNG)',
            'Liquefied Petroleum Gas (propane or LPG)' => 'Пропан-бутан (LPG)',
            'Ethanol (E85)' => 'Етанол (E85)',
            'Methanol (M85)' => 'Метанол (M85)',
            'Natural Gas' => 'Природен газ',
            'Hydrogen' => 'Водород',
            'Fuel Cell' => 'Горивна клетка',
        ],
        'transmissionStyle' => [
            'Automatic' => 'Автоматична',
            'Manual/Standard' => 'Ръчна',
            'Continuously Variable Transmission (CVT)' => 'Безстепенна (CVT)',
            'Automated Manual Transmission (AMT)' => 'Автоматизирана ръчна (AMT)',
            'Dual-Clutch Transmission (DCT)' => 'С двоен съединител (DCT)',
            'Electronic Continuously Variable (e-CVT)' => 'Електронна безстепенна (e-CVT)',
            'Direct Drive' => 'Директно предаване',
        ],
        'driveType' => [
            'FWD/Front-Wheel Drive' => 'Предно (FWD)',
            'RWD/Rear-Wheel Drive' => 'Задно (RWD)',
            'AWD/All-Wheel Drive' => 'Всички колела (AWD)',
            '4WD/4-Wheel Drive/4x4' => '4x4 (4WD)',
        ],
        'bodyClass' => [
            'Coupe' => 'Купе',
            'Sedan/Saloon' => 'Седан',
            'Hatchback/Liftback/Notchback' => 'Хечбек',
            'Wagon' => 'Комби',
            'Convertible/Cabriolet' => 'Кабрио',
            'Roadster' => 'Родстър',
            'Sport Utility Vehicle (SUV)/Multi-Purpose Vehicle (MPV)' => 'SUV / MPV',
            'Crossover Utility Vehicle (CUV)' => 'Кросоувър (CUV)',
            'Sport Utility Truck (SUT)' => 'Пикап SUV (SUT)',
            'Minivan' => 'Миниван',
            'Van' => 'Ван',
            'Cargo Van' => 'Товарен ван',
            'Pickup' => 'Пикап',
            'Limousine' => 'Лимузина',
            'Truck' => 'Камион',
            'Truck-Tractor' => 'Влекач',
            'Bus' => 'Автобус',
        ],
    ];
    foreach ($maps as $key => $map) {
        $value = $vehicle[$key] ?? null;
        if (is_string($value) && isset($map[$value])) {
            $vehicle[$key] = $map[$value];
        }
    }

    if (is_string($vehicle['airbagsLabel'] ?? null)) {
        $vehicle['airbagsLabel'] = strtr($vehicle['airbagsLabel'], [
            'Front:' => 'Предни:',
            'Side:' => 'Странични:',
            'Curtain:' => 'Завеси:',
            'Knee:' => 'За коленете:',
            'Seat cushion:' => 'В седалката:',
            '1st and 2nd and 3rd Rows' => '1-ви, 2-ри и 3-ти ред',
            '1st and 2nd Rows' => '1-ви и 2-ри ред',
            'All Rows' => 'всички редове',
            '1st Row' => '1-ви ред',
            '2nd Row' => '2-ри ред',
            '3rd Row' => '3-ти ред',
            'Driver and Passenger' => 'шофьор и пътник',
            'Driver Seat Only' => 'само шофьор',
            'Passenger Seat Only' => 'само пътник',
            'Driver' => 'шофьор',
            'Passenger' => 'пътник',
        ]);
    }

    return $vehicle;
}

/**
 * Model generation read from the model code inside European VINs, for makes
 * that write it in a fixed place: the Volkswagen group (characters 7-8, model
 * year at character 10) and Mercedes-Benz / smart (characters 4-6). Used only
 * when the NHTSA decoder cannot decode the VIN, which is the case for most cars
 * built for Europe. Only codes known for sure are listed; anything else gives null.
 */
function vt_vin_pattern(string $vin): ?array
{
    static $vw = [
        '1H' => 'Golf III / Vento (1H)', '1J' => 'Golf IV / Bora (1J)', '1K' => 'Golf V / Jetta (1K)',
        '5K' => 'Golf VI (5K)', '5M' => 'Golf Plus (5M)', 'AU' => 'Golf VII (AU)', 'CD' => 'Golf VIII (CD)',
        '6N' => 'Polo III (6N)', '9N' => 'Polo IV (9N)', '6R' => 'Polo V (6R)', '6C' => 'Polo V (6C)', 'AW' => 'Polo VI (AW)',
        '3A' => 'Passat B4 (3A)', '3B' => 'Passat B5 (3B)', '3C' => 'Passat B6 / B7 (3C)', '3G' => 'Passat B8 (3G)',
        '35' => 'Passat CC (35)', '3H' => 'Arteon (3H)', '1T' => 'Touran (1T)', '5T' => 'Touran (5T)',
        '5N' => 'Tiguan (5N)', 'A1' => 'T-Roc (A1)', 'C1' => 'T-Cross (C1)', '7L' => 'Touareg (7L)', '7P' => 'Touareg (7P)',
        '7M' => 'Sharan (7M)', '7N' => 'Sharan (7N)', '7H' => 'Transporter T5 (7H)', '7E' => 'Transporter T5 (7E)',
        '2K' => 'Caddy (2K)', '2E' => 'Crafter (2E)', '2H' => 'Amarok (2H)', '1F' => 'Eos (1F)', '13' => 'Scirocco (13)',
        '9C' => 'New Beetle (9C)', '5C' => 'Beetle (5C)', 'AA' => 'up! (AA)', 'E1' => 'ID.3 (E1)',
    ];
    static $audi = [
        '8L' => 'A3 (8L)', '8P' => 'A3 (8P)', '8V' => 'A3 (8V)', '8Y' => 'A3 (8Y)',
        '8D' => 'A4 B5 (8D)', '8E' => 'A4 B6 / B7 (8E)', '8H' => 'A4 Cabriolet (8H)', '8K' => 'A4 B8 (8K)', '8W' => 'A4 B9 (8W)',
        '4B' => 'A6 C5 (4B)', '4F' => 'A6 C6 (4F)', '4G' => 'A6 / A7 C7 (4G)',
        '8T' => 'A5 (8T)', '8F' => 'A5 Cabriolet (8F)', 'F5' => 'A5 (F5)',
        '4D' => 'A8 D2 (4D)', '4E' => 'A8 D3 (4E)', '4H' => 'A8 D4 (4H)',
        '8X' => 'A1 (8X)', 'GB' => 'A1 (GB)', 'GA' => 'Q2 (GA)', '8U' => 'Q3 (8U)', 'F3' => 'Q3 (F3)',
        '8R' => 'Q5 (8R)', 'FY' => 'Q5 (FY)', '4L' => 'Q7 (4L)', '4M' => 'Q7 / Q8 (4M)',
        '8N' => 'TT (8N)', '8J' => 'TT (8J)', 'FV' => 'TT (FV)', '42' => 'R8 (42)',
    ];
    static $skoda = [
        '1U' => 'Octavia I (1U)', '1Z' => 'Octavia II (1Z)', '5E' => 'Octavia III (5E)', 'NX' => 'Octavia IV (NX)',
        '6Y' => 'Fabia I (6Y)', '5J' => 'Fabia II / Roomster (5J)', 'NJ' => 'Fabia III (NJ)', 'PJ' => 'Fabia IV (PJ)',
        '3U' => 'Superb I (3U)', '3T' => 'Superb II (3T)', '3V' => 'Superb III (3V)',
        '5L' => 'Yeti (5L)', 'NS' => 'Kodiaq (NS)', 'NU' => 'Karoq (NU)', 'NH' => 'Rapid (NH)',
        'NW' => 'Scala / Kamiq (NW)', 'AA' => 'Citigo (AA)',
    ];
    static $seat = [
        '1M' => 'Leon I / Toledo II (1M)', '1P' => 'Leon II (1P)', '5F' => 'Leon III (5F)', 'KL' => 'Leon IV (KL)',
        '6K' => 'Ibiza II / Cordoba (6K)', '6L' => 'Ibiza III / Cordoba (6L)', '6J' => 'Ibiza IV (6J)', 'KJ' => 'Ibiza V / Arona (KJ)',
        '5P' => 'Altea / Toledo III (5P)', '7M' => 'Alhambra (7M)', '7N' => 'Alhambra (7N)', '3R' => 'Exeo (3R)', 'AA' => 'Mii (AA)',
    ];
    static $mercedes = [
        '168' => 'A-Class (W168)', '169' => 'A-Class (W169)', '176' => 'A-Class (W176)', '177' => 'A-Class (W177)',
        '245' => 'B-Class (W245)', '246' => 'B-Class (W246)', '242' => 'B-Class Electric (W242)', '247' => 'B-Class / GLA (247)',
        '202' => 'C-Class (W202)', '203' => 'C-Class (W203)', '204' => 'C-Class (W204)', '205' => 'C-Class (W205)', '206' => 'C-Class (W206)',
        '124' => 'E-Class (W124)', '210' => 'E-Class (W210)', '211' => 'E-Class (W211)', '212' => 'E-Class (W212)',
        '213' => 'E-Class (W213)', '214' => 'E-Class (W214)', '207' => 'E-Class Coupé / Cabriolet (207)', '238' => 'E-Class Coupé / Cabriolet (238)',
        '140' => 'S-Class (W140)', '220' => 'S-Class (W220)', '221' => 'S-Class (W221)', '222' => 'S-Class (W222)', '223' => 'S-Class (W223)',
        '208' => 'CLK (208)', '209' => 'CLK (209)', '219' => 'CLS (C219)', '218' => 'CLS (218)', '257' => 'CLS (C257)',
        '117' => 'CLA (117)', '118' => 'CLA (118)', '156' => 'GLA (X156)', '243' => 'EQA (H243)',
        '163' => 'M-Class (W163)', '164' => 'M-Class / GL (164)', '166' => 'M-Class / GLE / GL (166)', '167' => 'GLE / GLS (167)',
        '292' => 'GLE Coupé (C292)', '253' => 'GLC (253)', '254' => 'GLC (254)', '251' => 'R-Class (251)',
        '463' => 'G-Class (W463)', '293' => 'EQC (N293)',
        '129' => 'SL (R129)', '230' => 'SL (R230)', '231' => 'SL (R231)', '170' => 'SLK (R170)', '171' => 'SLK (R171)', '172' => 'SLK / SLC (R172)',
        '414' => 'Vaneo (414)', '638' => 'Vito / V-Class (W638)', '639' => 'Vito / Viano (W639)', '447' => 'Vito / V-Class (W447)',
        '901' => 'Sprinter (T1N)', '902' => 'Sprinter (T1N)', '903' => 'Sprinter (T1N)', '904' => 'Sprinter (T1N)', '905' => 'Sprinter (T1N)',
        '906' => 'Sprinter (W906)', '907' => 'Sprinter (907)', '910' => 'Sprinter (910)', '415' => 'Citan (W415)', '470' => 'X-Class (W470)',
    ];
    static $smart = ['450' => 'fortwo (450)', '451' => 'fortwo (451)', '453' => 'fortwo / forfour (453)', '454' => 'forfour (454)'];

    $wmi = substr($vin, 0, 3);
    $vag = [
        'WVW' => 'Volkswagen', 'WVG' => 'Volkswagen', 'WV1' => 'Volkswagen', 'WV2' => 'Volkswagen', 'VWV' => 'Volkswagen',
        'WAU' => 'Audi', 'WUA' => 'Audi', 'TRU' => 'Audi', 'TMB' => 'Skoda', 'VSS' => 'SEAT',
    ];
    if (isset($vag[$wmi]) && substr($vin, 3, 3) === 'ZZZ') {
        $make = $vag[$wmi];
        $table = ['Volkswagen' => $vw, 'Audi' => $audi, 'Skoda' => $skoda, 'SEAT' => $seat][$make];
        $model = $table[substr($vin, 6, 2)] ?? null;
        if ($model === null) {
            return null;
        }
        return ['make' => $make, 'model' => $model, 'modelYear' => vt_vin_year($vin[9])];
    }

    $series = substr($vin, 3, 3);
    if (!ctype_digit($series)) {
        return null;
    }
    if (in_array($wmi, ['WDB', 'WDC', 'WDD', 'WDF', 'W1K', 'W1N', 'W1V', 'VSA'], true)) {
        $model = ($series === '204' && $wmi === 'WDC') ? 'GLK (X204)' : ($mercedes[$series] ?? null);
        return $model === null ? null : ['make' => 'Mercedes-Benz', 'model' => $model, 'modelYear' => null];
    }
    if ($wmi === 'WME' && isset($smart[$series])) {
        return ['make' => 'smart', 'model' => $smart[$series], 'modelYear' => null];
    }
    return null;
}

/** Model year from VIN character 10 (the latest year in its 30-year cycle that is not in the future). */
function vt_vin_year(string $char): ?string
{
    $index = strpos('ABCDEFGHJKLMNPRSTVWXY123456789', $char);
    if ($index === false) {
        return null;
    }
    $year = 1980 + $index;
    $latest = (int)gmdate('Y') + 1;
    while ($year + 30 <= $latest) {
        $year += 30;
    }
    return (string)$year;
}
