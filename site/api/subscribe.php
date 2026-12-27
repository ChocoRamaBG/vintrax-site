<?php
declare(strict_types=1);

// Email sign-up for car-buying tips (2026-12-10).
// GET  -> {"enabled": bool}  (the sign-up card only shows when true)
// POST -> sends a Brevo double opt-in email; the address joins the list only
//         after the person clicks the confirmation link.
// Settings live in subscribe-config.php next to this file, which the
// .htaccess keeps unreachable from the web.

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function sub_out(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$config = is_file(__DIR__ . '/subscribe-config.php') ? (include __DIR__ . '/subscribe-config.php') : null;
// List and template numbers can also come from subscribe-lists.php (no secrets in it),
// so they can be changed without touching the file that holds the API key.
$lists = is_file(__DIR__ . '/subscribe-lists.php') ? (include __DIR__ . '/subscribe-lists.php') : null;
if (is_array($config) && is_array($lists)) {
    foreach (['list_bg', 'template_bg', 'list_en', 'template_en'] as $key) {
        if (isset($lists[$key]) && (int) $lists[$key] > 0) {
            $config[$key] = (int) $lists[$key];
        }
    }
}
$enabled = is_array($config)
    && ($config['enabled'] ?? false) === true
    && is_string($config['api_key'] ?? null) && $config['api_key'] !== ''
    && (int) ($config['list_bg'] ?? 0) > 0
    && (int) ($config['template_bg'] ?? 0) > 0;

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'GET' || $method === 'HEAD') {
    sub_out(['enabled' => $enabled]);
}
if ($method !== 'POST') {
    header('Allow: GET, POST');
    sub_out(['error' => 'method'], 405);
}
if (!$enabled) {
    sub_out(['error' => 'disabled'], 503);
}

// Only accept posts from the site's own pages.
$origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
if ($origin !== '' && $origin !== 'https://vintrax.info') {
    sub_out(['error' => 'origin'], 403);
}

$body = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($body)) {
    sub_out(['error' => 'input'], 400);
}

// Hidden field that people never fill: answer as if it worked, send nothing.
if (trim((string) ($body['website'] ?? '')) !== '') {
    sub_out(['ok' => true]);
}
// Real people need a moment to type an address.
if ((int) ($body['elapsed'] ?? 0) < 2000) {
    sub_out(['error' => 'too_fast'], 400);
}

$email = trim((string) ($body['email'] ?? ''));
if ($email === '' || strlen($email) > 254 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
    sub_out(['error' => 'email'], 400);
}
$lang = ($body['lang'] ?? '') === 'en' ? 'en' : 'bg';

// At most 5 sign-up attempts per visitor address per hour. If the server
// gives no writable temp folder, this check is skipped.
$ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
$bucket = rtrim(sys_get_temp_dir(), '/\\') . '/vx_sub_' . hash('sha256', $ip . '|vintrax');
$now = time();
$hits = [];
$raw = @file_get_contents($bucket);
if (is_string($raw) && $raw !== '') {
    foreach (explode(',', $raw) as $t) {
        if ((int) $t > $now - 3600) {
            $hits[] = (int) $t;
        }
    }
}
if (count($hits) >= 5) {
    sub_out(['error' => 'rate'], 429);
}
$hits[] = $now;
@file_put_contents($bucket, implode(',', $hits), LOCK_EX);

$listId = (int) ($lang === 'en' && (int) ($config['list_en'] ?? 0) > 0 ? $config['list_en'] : $config['list_bg']);
$templateId = (int) ($lang === 'en' && (int) ($config['template_en'] ?? 0) > 0 ? $config['template_en'] : $config['template_bg']);
$redirect = $lang === 'en' ? 'https://vintrax.info/en/?subscribed=1' : 'https://vintrax.info/?subscribed=1';

$request = json_encode([
    'email' => $email,
    'includeListIds' => [$listId],
    'templateId' => $templateId,
    'redirectionUrl' => $redirect,
], JSON_UNESCAPED_SLASHES);

$curl = curl_init('https://api.brevo.com/v3/contacts/doubleOptinConfirmation');
curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $request,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 8,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_HTTPHEADER => [
        'accept: application/json',
        'content-type: application/json',
        'api-key: ' . $config['api_key'],
    ],
]);
$response = curl_exec($curl);
$status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
curl_close($curl);

if ($status >= 200 && $status < 300) {
    sub_out(['ok' => true]);
}

// Brevo rejects some addresses as invalid; tell the visitor to check it.
$reason = is_string($response) ? (json_decode($response, true)['code'] ?? '') : '';
if ($status === 400 && $reason === 'invalid_parameter') {
    sub_out(['error' => 'email'], 400);
}
sub_out(['error' => 'upstream', 'status' => $status], 502);
