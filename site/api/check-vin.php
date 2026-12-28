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

$sourceUrl = 'https://public-eis.rta.government.bg/public-vehicle-check/vin-check';
$endpoint = 'https://public-eis.rta.government.bg/public-vehicle-check/api/vehicle-check/history';
$query = http_build_query([
    'page' => '1',
    'pageSize' => '100',
    'orderBy' => 'insp.id',
    'direction' => 'desc',
    'vin' => $vin,
    'captchaResponse' => '',
]);

$headers = [
    'Accept: application/json, text/plain, */*',
    'Accept-Language: bg-BG,bg;q=0.9,en;q=0.8',
    'Referer: ' . $sourceUrl,
    'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
];

$upstream = null;
for ($attempt = 1; $attempt <= 4; $attempt++) {
    $upstream = fetch_json_text($endpoint . '?' . $query, $headers);
    if ($upstream['ok']) {
        break;
    }
    if ($attempt < 4) {
        usleep(700000 * $attempt);
    }
}

if (!$upstream || !$upstream['ok']) {
    send_json(['error' => 'Държавната база данни не отговори. Опитайте отново по-късно.'], 502);
}

$data = json_decode($upstream['body'], true);
if (json_last_error() !== JSON_ERROR_NONE || !is_array(json_decode($upstream['body']))) {
    send_json(['error' => 'Неочакван отговор от държавната база данни.'], 502);
}

try {
    $history = vt_history($data, $vin);
} catch (RuntimeException) {
    send_json(['error' => 'Неочакван отговор от държавната база данни.'], 502);
}
// Anonymous counts for /statistika/ (stats-lib.php): make, mileage verdict and band only, never the VIN.
try {
    if (is_file(__DIR__ . '/stats-lib.php')) {
        require_once __DIR__ . '/stats-lib.php';
        vx_stats_vin($vin, $history);
    }
} catch (Throwable) {
    // statistics never stop a check
}
send_json($history);

function send_json(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fetch_json_text(string $url, array $headers): array
{
    if (function_exists('curl_init')) {
        $curl = curl_init($url);
        curl_setopt_array($curl, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => 15,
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
            'timeout' => 15,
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
