<?php
declare(strict_types=1);
require_once __DIR__ . '/data-integrity.php';

// Anonymous counts for /statistika/ (stats-lib.php): region letters and statuses only, never the plate.
function plate_stats(string $kind, string $plate, array $result): void
{
    try {
        if (!is_file(__DIR__ . '/stats-lib.php')) return;
        require_once __DIR__ . '/stats-lib.php';
        if ($kind === 'gtp') vx_stats_gtp($result);
        else vx_stats_plate($plate, $result);
    } catch (Throwable $error) {
        // statistics never stop a check
    }
}

// Kept callable separately so provider fixtures can be tested without HTTP requests.
function plate_main(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
    header('X-Content-Type-Options: nosniff');
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET' && ($_GET['capabilities'] ?? '') === '1') {
        try {
            plate_send(['capabilities' => plate_capabilities(plate_config())]);
        } catch (Throwable $error) {
            plate_send(['error' => 'configuration_unavailable'], 503);
        }
    }
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        header('Allow: GET, POST');
        plate_send(['error' => 'method_not_allowed'], 405);
    }
    $raw = file_get_contents('php://input', false, null, 0, 2049);
    $input = is_string($raw) && strlen($raw) <= 2048 ? json_decode($raw, true) : null;
    if (!is_array($input) || !is_string($input['plate'] ?? null) || !is_string($input['country'] ?? null)) {
        plate_send(['error' => 'invalid_request'], 400);
    }
    $plate = strtoupper(preg_replace('/[\s-]/', '', $input['plate']) ?? '');
    $country = strtoupper(trim($input['country']));
    $catalogJson = @file_get_contents(__DIR__ . '/../data/plate-coverage.json');
    $catalog = is_string($catalogJson) ? json_decode($catalogJson, true) : null;
    if (!is_array($catalog)) plate_send(['error' => 'configuration_unavailable'], 503);
    if (!preg_match('/^[A-Z0-9]{2,12}$/D', $plate) || !in_array($country, array_column($catalog, 'code'), true)
        || ($country === 'IL' && !preg_match('/^\d{7,8}$/D', $plate))) {
        plate_send(['error' => 'invalid_request'], 400);
    }
    $base = ['plate' => $plate, 'country' => $country, 'checkedAt' => gmdate('c')];
    try {
        if ($country === 'BG') {
            if (($input['source'] ?? null) === 'rta') {
                // Inspection validity, ECO group and VIN from ИА „Автомобилна администрация“ (visitor types the code).
                require_once __DIR__ . '/bg-inspection.php';
                if (!rta_request_valid($input)) plate_send(['error' => 'invalid_request'], 400);
                $found = rta_lookup($plate, $input);
                plate_stats('gtp', $plate, $found);
                plate_send($base + $found);
            }
            require_once __DIR__ . '/check-insurance.php';
            $found = plate_lookup_bulgaria($plate);
            plate_stats('plate', $plate, $found);
            plate_send($base + $found);
        }
        if ($country === 'NL') {
            $url = 'https://opendata.rdw.nl/resource/m9d7-ebf2.json?' . http_build_query(['kenteken' => $plate, '$limit' => 1]);
            $response = plate_http($url);
            $rows = plate_json_response($response, true);
            if (!is_array($rows) || !array_is_list($rows)) throw new RuntimeException('invalid_provider_data');
            if ($rows === []) plate_send($base + ['status' => 'not_found']);
            if (!is_array($rows[0]) || ($rows[0]['kenteken'] ?? '') !== $plate) throw new RuntimeException('registration_mismatch');
            plate_send($base + ['status' => 'found', 'vehicle' => plate_normalize_nl($rows[0]), 'inspections' => []]);
        }
        if ($country === 'GB') {
            $privateDir = dirname(__DIR__, 2) . '/vintrax-private';
            $config = plate_config();
            if (!plate_capabilities($config)['GB']) plate_send($base + ['status' => 'unavailable']);
            $token = plate_uk_token($config, $privateDir);
            $response = plate_http('https://history.mot.api.gov.uk/v1/trade/vehicles/registration/' . rawurlencode($plate), [
                'Authorization: Bearer ' . $token, 'X-API-Key: ' . $config['api_key'],
            ]);
            if ($response['status'] === 404) plate_send($base + ['status' => 'not_found']);
            $row = plate_json_response($response);
            if (!is_array($row) || strtoupper((string)($row['registration'] ?? '')) !== $plate) throw new RuntimeException('registration_mismatch');
            plate_send($base + ['status' => 'found'] + plate_normalize_uk($row));
        }
        if ($country === 'IL') {
            plate_send($base + plate_lookup_israel($plate));
        }
        if ($country === 'IT') {
            if (!plate_capabilities(plate_config())['IT']) plate_send($base + ['status' => 'unavailable']);
            require_once __DIR__ . '/italy-plate.php';
            if (!plate_italy_request_valid($plate, $input)) plate_send(['error' => 'invalid_request'], 400);
            plate_send($base + plate_lookup_italy($plate, $input));
        }
        plate_send($base + ['status' => 'unavailable']);
    } catch (Throwable $error) {
        // Never expose credentials, request bodies or plate-bearing upstream URLs.
        plate_send(['error' => 'provider_unavailable'], 502);
    }
}

function plate_lookup_bulgaria(string $plate, ?callable $insurance = null, ?callable $http = null): array
{
    $insurance ??= 'insurance_lookup';
    $http ??= 'plate_http';
    try {
        $policy = $insurance($plate, 'plate');
        if (($policy['plate'] ?? null) !== $plate || !is_bool($policy['active'] ?? null)) throw new RuntimeException('invalid_insurance_data');
        if ($policy['active'] && (empty($policy['insurer']) || empty($policy['validFrom']) || empty($policy['validTo']))) throw new RuntimeException('incomplete_insurance_data');
        $checks['insurance'] = [
            'status' => $policy['active'] ? 'active' : 'not_confirmed',
            'insurer' => plate_text($policy['insurer'] ?? null),
            'validFrom' => plate_text($policy['validFrom'] ?? null),
            'validTo' => plate_text($policy['validTo'] ?? null),
            'checkedAt' => gmdate('c'),
        ];
    } catch (Throwable $error) {
        $checks['insurance'] = ['status' => 'unavailable'];
    }
    try {
        $response = $http('https://check.bgtoll.bg/check/vignette/plate/BG/' . rawurlencode($plate));
        $checks['vignette'] = plate_normalize_vignette(plate_json_response($response));
        $checks['vignette']['checkedAt'] = gmdate('c');
    } catch (Throwable $error) {
        $checks['vignette'] = ['status' => 'unavailable'];
    }
    if ($checks['insurance']['status'] === 'unavailable' && $checks['vignette']['status'] === 'unavailable') throw new RuntimeException('providers_unavailable');
    // A completed insurance/toll query does not establish the vehicle's identity or history.
    return ['status' => 'checked', 'vehicle' => [], 'inspections' => [], 'checks' => $checks];
}

function plate_normalize_vignette(array $data): array
{
    if (($data['ok'] ?? null) === false && ($data['status']['message'] ?? '') === 'public.ui.ok.noVignette' && ($data['vignette'] ?? null) === null) {
        return ['status' => 'not_found'];
    }
    $row = $data['vignette'] ?? null;
    if (($data['ok'] ?? null) !== true || !is_array($row)) throw new RuntimeException('unrecognised_vignette_response');
    $status = match ($row['status'] ?? null) {
        'Активна' => 'active', 'Изтекла' => 'expired', 'Неизползвана' => 'not_started', default => 'unknown',
    };
    if (($row['exempt'] ?? false) === true) $status = 'exempt';
    return [
        'status' => $status,
        'registerStatus' => plate_text($row['status'] ?? null),
        'validFrom' => plate_text($row['validityDateFromFormated'] ?? null),
        'validTo' => plate_text($row['validityDateToFormated'] ?? null),
    ];
}

function plate_config(): array
{
    $path = dirname(__DIR__, 2) . '/vintrax-private/plate-config.php';
    // InfinityFree keeps no files outside htdocs; api/private is blocked from the web (.htaccess).
    if (!is_file($path)) $path = __DIR__ . '/private/plate-config.php';
    $config = is_file($path) ? require $path : [];
    return is_array($config) ? $config : [];
}

function plate_israel_record(string $resource, string $plate, callable $http): ?array
{
    $url = 'https://data.gov.il/api/3/action/datastore_search?' . http_build_query([
        'resource_id' => $resource, 'filters' => json_encode(['mispar_rechev' => (int)$plate]), 'limit' => 1,
    ]);
    $response = $http($url);
    $data = plate_json_response($response);
    if (!is_array(json_decode($response['body'])->result->records ?? null)) throw new RuntimeException('invalid_provider_data');
    $rows = $data['result']['records'] ?? null;
    if (($data['success'] ?? false) !== true || !is_array($rows) || !array_is_list($rows)) throw new RuntimeException('invalid_provider_data');
    if ($rows === []) return null;
    $row = $rows[0];
    if (!is_array($row) || !ctype_digit((string)($row['mispar_rechev'] ?? ''))
        || (string)(int)$row['mispar_rechev'] !== (string)(int)$plate) throw new RuntimeException('registration_mismatch');
    return $row;
}

function plate_lookup_israel(string $plate, ?callable $http = null): array
{
    $http ??= 'plate_http';
    $row = null;
    // The official active-vehicle register is split into a main and continuation resource.
    foreach (['053cea08-09bc-40ec-8f7a-156f0677aff3', '0866573c-40cd-4ca8-91d2-9dd2d7a492e5'] as $resource) {
        $row = plate_israel_record($resource, $plate, $http);
        if ($row !== null) break;
    }
    if ($row === null) return ['status' => 'not_found'];
    $vehicle = plate_normalize_israel($row);
    $odometerUnavailable = false;
    try {
        $history = plate_israel_record('56063a99-8a3e-4ff4-912e-5966c0279bad', $plate, $http);
        $km = $history['kilometer_test_aharon'] ?? null;
        $vehicle['lastRecordedKm'] = vt_integer($km);
    } catch (Throwable $error) {
        $vehicle['lastRecordedKm'] = null;
        $odometerUnavailable = true;
    }
    // The mileage resource has no reading date. Do not join it to another dataset's test date.
    return ['status' => 'found', 'vehicle' => $vehicle, 'inspections' => [], 'odometerUnavailable' => $odometerUnavailable];
}

function plate_normalize_israel(array $row): array
{
    $year = plate_text($row['shnat_yitzur'] ?? null);
    return [
        'make' => plate_text($row['tozeret_nm'] ?? null),
        'model' => plate_text($row['kinuy_mishari'] ?? $row['degem_nm'] ?? null),
        'manufactureYear' => $year && preg_match('/^(19|20)\d{2}$/D', $year) ? $year : null,
        'trim' => plate_text($row['ramat_gimur'] ?? null),
        'fuel' => plate_text($row['sug_delek_nm'] ?? null),
        'colour' => plate_text($row['tzeva_rechev'] ?? null),
        'lastInspectionDate' => plate_date($row['mivchan_acharon_dt'] ?? null),
        'registrationExpiry' => plate_date($row['tokef_dt'] ?? null),
    ];
}

function plate_send(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function plate_text(mixed $value): ?string
{
    if (!is_string($value) && !is_int($value) && !is_float($value)) return null;
    $text = trim((string)$value);
    return $text === '' ? null : substr($text, 0, 200);
}

function plate_date(mixed $value): ?string
{
    if (!is_string($value)) return null;
    $text = substr($value, 0, 10);
    if (preg_match('/^(\d{4})(\d{2})(\d{2})$/D', $text, $parts) || preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $text, $parts)) {
        return checkdate((int)$parts[2], (int)$parts[3], (int)$parts[1]) ? "$parts[1]-$parts[2]-$parts[3]" : null;
    }
    return null;
}

function plate_nl_bool(mixed $value): ?bool
{
    return match (strtolower((string)$value)) { 'ja' => true, 'nee' => false, default => null };
}

function plate_normalize_nl(array $row): array
{
    return [
        'make' => plate_text($row['merk'] ?? null),
        'model' => plate_text($row['handelsbenaming'] ?? null),
        'firstRegistration' => plate_date($row['datum_eerste_toelating'] ?? null),
        'colour' => plate_text($row['eerste_kleur'] ?? null),
        'body' => plate_text($row['inrichting'] ?? null),
        'inspectionExpiry' => plate_date($row['vervaldatum_apk'] ?? null),
        'insured' => plate_nl_bool($row['wam_verzekerd'] ?? null),
        'exported' => plate_nl_bool($row['export_indicator'] ?? null),
        'openRecall' => plate_nl_bool($row['openstaande_terugroepactie_indicator'] ?? null),
        'odometerYear' => plate_text($row['jaar_laatste_registratie_tellerstand'] ?? null),
        'odometerJudgement' => match (strtolower((string)($row['tellerstandoordeel'] ?? ''))) {
            'logisch' => 'logical', 'onlogisch' => 'illogical', 'geen oordeel' => 'no_judgement', default => 'unknown',
        },
    ];
}

function plate_normalize_uk(array $row): array
{
    $inspections = [];
    foreach (($row['motTests'] ?? []) as $test) {
        if (!is_array($test)) continue;
        $date = plate_date($test['completedDate'] ?? null);
        $value = $test['odometerValue'] ?? null;
        $unit = strtoupper((string)($test['odometerUnit'] ?? ''));
        $read = ($test['odometerResultType'] ?? '') === 'READ';
        $km = $read && is_numeric($value) && (float)$value >= 0 && in_array($unit, ['MI', 'KM'], true)
            ? (int)round((float)$value * ($unit === 'MI' ? 1.609344 : 1)) : null;
        $inspections[] = [
            'date' => $date, 'dateLabel' => $date, 'kmCovered' => $km,
            'statusCss' => match (strtoupper((string)($test['testResult'] ?? ''))) { 'PASSED' => 'approved', 'FAILED' => 'notAllowed', default => 'unknown' },
            'expiryDate' => plate_date($test['expiryDate'] ?? null),
        ];
    }
    usort($inspections, fn($a, $b) => strcmp($b['date'] ?? '', $a['date'] ?? ''));
    $manufacture = plate_date($row['manufactureDate'] ?? null);
    $manufactureYear = $manufacture ? substr($manufacture, 0, 4) : plate_text($row['manufactureYear'] ?? null);
    $expiry = $row['motTestDueDate'] ?? null;
    foreach ($inspections as $test) {
        if ($test['statusCss'] === 'approved' && $test['expiryDate']) { $expiry = $test['expiryDate']; break; }
    }
    return ['vehicle' => [
        'make' => plate_text($row['make'] ?? null), 'model' => plate_text($row['model'] ?? null),
        'manufactureYear' => $manufactureYear,
        'firstRegistration' => plate_date($row['registrationDate'] ?? null),
        'fuel' => plate_text($row['fuelType'] ?? null), 'colour' => plate_text($row['primaryColour'] ?? null),
        'inspectionExpiry' => plate_date($expiry),
    ], 'inspections' => $inspections];
}

function plate_capabilities(array $config): array
{
    // Credential syntax alone is not a successful live provider test.
    return ['BG' => true, 'NL' => true, 'IL' => true, 'GB' => ($config['enabled'] ?? false) === true && plate_uk_configured($config),
        'IT' => ($config['italy']['enabled'] ?? false) === true];
}

function plate_uk_configured(array $config): bool
{
    foreach (['client_id', 'client_secret', 'tenant_id', 'api_key'] as $key) {
        if (!is_string($config[$key] ?? null) || trim($config[$key]) === '') return false;
    }
    if (!preg_match('/^[a-zA-Z0-9-]{1,80}$/D', $config['tenant_id'])) return false;
    return !preg_match('/[\r\n]/', $config['api_key']);
}

function plate_uk_token(array $config, string $privateDir): string
{
    // Cache only authentication, outside htdocs. No vehicle or search data is saved.
    $identity = hash('sha256', $config['client_id'] . $config['client_secret'] . $config['tenant_id']);
    $file = @fopen($privateDir . '/mot-token-' . $identity . '.json', 'c+');
    if (!$file) throw new RuntimeException('token_cache_unavailable');
    try {
        if (!flock($file, LOCK_EX | LOCK_NB)) throw new RuntimeException('token_cache_busy');
        $cached = json_decode(stream_get_contents($file), true);
        if (is_array($cached) && (int)($cached['expires_at'] ?? 0) > time() + 90 && is_string($cached['access_token'] ?? null)) return $cached['access_token'];
        $response = plate_http('https://login.microsoftonline.com/' . rawurlencode($config['tenant_id']) . '/oauth2/v2.0/token', [], http_build_query([
            'grant_type' => 'client_credentials', 'client_id' => $config['client_id'],
            'client_secret' => $config['client_secret'], 'scope' => 'https://tapi.dvsa.gov.uk/.default',
        ]));
        $data = plate_json_response($response);
        if (!is_string($data['access_token'] ?? null) || (int)($data['expires_in'] ?? 0) <= 90 || preg_match('/[\r\n]/', $data['access_token'])) throw new RuntimeException('invalid_token');
        ftruncate($file, 0);
        rewind($file);
        fwrite($file, json_encode(['access_token' => $data['access_token'], 'expires_at' => time() + (int)$data['expires_in']]));
        fflush($file);
        return $data['access_token'];
    } finally {
        flock($file, LOCK_UN);
        fclose($file);
    }
}

function plate_json_response(array $response, bool $expectList = false): array
{
    if ($response['status'] < 200 || $response['status'] >= 300) throw new RuntimeException('provider_http_error');
    $data = json_decode($response['body'], true, 64, JSON_THROW_ON_ERROR);
    if ($expectList && !is_array(json_decode($response['body']))) throw new RuntimeException('provider_json_error');
    if (!is_array($data)) throw new RuntimeException('provider_json_error');
    return $data;
}

function plate_http(string $url, array $headers = [], ?string $postBody = null): array
{
    $headers[] = 'Accept: application/json';
    $headers[] = 'User-Agent: VINTRAX/1.0';
    if ($postBody !== null && !array_filter($headers, fn($header) => stripos($header, 'Content-Type:') === 0)) {
        $headers[] = 'Content-Type: application/x-www-form-urlencoded';
    }
    if (function_exists('curl_init')) {
        $curl = curl_init($url);
        $body = '';
        curl_setopt_array($curl, [
            CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 10,
            CURLOPT_HTTPHEADER => $headers, CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$body): int {
                if (strlen($body) + strlen($chunk) > 2097152) return 0;
                $body .= $chunk;
                return strlen($chunk);
            },
        ]);
        if ($postBody !== null) curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $postBody]);
        $ok = curl_exec($curl);
        $status = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        curl_close($curl);
        if ($ok === false) throw new RuntimeException('provider_network_error');
        return ['status' => $status, 'body' => $body];
    }
    $context = stream_context_create(['http' => [
        'method' => $postBody === null ? 'GET' : 'POST', 'header' => implode("\r\n", $headers),
        'content' => $postBody ?? '', 'timeout' => 10, 'ignore_errors' => true, 'follow_location' => 0,
    ], 'ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
    $body = @file_get_contents($url, false, $context, 0, 2097153);
    if ($body === false || strlen($body) > 2097152) throw new RuntimeException('provider_network_error');
    $status = 0;
    foreach ($http_response_header ?? [] as $header) {
        if (preg_match('/^HTTP\/\S+\s+(\d+)/', $header, $matches)) $status = (int)$matches[1];
    }
    return ['status' => $status, 'body' => $body];
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) plate_main();
