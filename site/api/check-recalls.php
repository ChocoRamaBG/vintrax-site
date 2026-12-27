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

$make = clean_input($body['make'] ?? '');
$model = clean_input($body['model'] ?? '');
$modelYear = clean_input($body['modelYear'] ?? '');

if ($make === '' || $model === '' || !preg_match('/^(19|20)\d{2}$/', $modelYear)) {
    send_json([
        'status' => 'not_available',
        'count' => null,
        'recalls' => [],
        'message' => 'Нужни са декодирани година, марка и модел, за да се направи recall справка.',
    ]);
}

$url = 'https://api.nhtsa.gov/recalls/recallsByVehicle?' . http_build_query([
    'make' => $make,
    'model' => $model,
    'modelYear' => $modelYear,
], '', '&', PHP_QUERY_RFC3986);

$response = fetch_json_text($url, [
    'Accept: application/json',
    'User-Agent: VINTRAX/1.0 (+https://vintrax.info)',
]);

if (!$response['ok']) {
    send_json(['error' => 'Recall каталогът не отговори. Опитайте отново по-късно.'], 502);
}

$decoded = json_decode($response['body'], true);
if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded) || !is_array(json_decode($response['body'])->results ?? null)) {
    send_json(['error' => 'Неочакван отговор от recall каталога.'], 502);
}

try {
    send_json(vt_recalls($decoded, $make, $model, $modelYear));
} catch (RuntimeException) {
    send_json(['error' => 'Неочакван отговор от recall каталога.'], 502);
}

function send_json(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function clean_input(mixed $value): string
{
    if (!is_string($value) || strlen($value) > 160 || preg_match('/[\x00-\x1F]/', $value)) return '';
    return trim($value);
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
