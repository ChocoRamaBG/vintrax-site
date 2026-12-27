<?php
declare(strict_types=1);

// Bulgarian periodic technical inspection check by plate, from the public service of
// ИА „Автомобилна администрация“ (https://rta.government.bg/services/check-inspection/).
// It answers with the vehicle's identification number (VIN), the ECO group and whether the
// inspection is valid. The visitor must type the source's security code: never solve it here.
// The source keeps that code in its PHP session, so the session cookie is held on this server
// between the visitor's two requests, under a random one-time id, for at most 10 minutes.

const RTA_BASE = 'https://rta.government.bg/services/check-inspection/';
const RTA_TTL = 600;

function rta_request_valid(array $input): bool
{
    if (!array_key_exists('captcha', $input)) return true;
    $captcha = $input['captcha'];
    return is_array($captcha) && is_string($captcha['id'] ?? null) && is_string($captcha['answer'] ?? null)
        && preg_match('/^[a-f0-9]{32}$/D', $captcha['id']) === 1
        && preg_match('/^[a-zA-Z0-9]{4}$/D', $captcha['answer']) === 1;
}

function rta_store_dir(): string
{
    foreach ([dirname(__DIR__, 2) . '/vintrax-private/rta-sessions', sys_get_temp_dir() . '/vintrax-rta'] as $dir) {
        if ((is_dir($dir) || @mkdir($dir, 0700, true)) && is_writable($dir)) return $dir;
    }
    throw new RuntimeException('storage_unavailable');
}

function rta_cleanup(string $dir): void
{
    foreach (array_slice(glob($dir . '/*.json') ?: [], 0, 200) as $file) {
        if (@filemtime($file) < time() - RTA_TTL) @unlink($file);
    }
}

function rta_http(string $url, ?string $cookie = null, ?string $postBody = null): array
{
    $headers = ['User-Agent: VINTRAX/1.0 (+https://vintrax.info)'];
    if ($cookie !== null) $headers[] = 'Cookie: ' . $cookie;
    if ($postBody !== null) {
        $headers[] = 'Content-Type: application/x-www-form-urlencoded; charset=UTF-8';
        $headers[] = 'Accept: application/json';
    }
    $responseHeaders = [];
    $body = '';
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers, CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_HEADERFUNCTION => static function ($handle, string $line) use (&$responseHeaders): int {
            if (count($responseHeaders) < 60) $responseHeaders[] = trim($line);
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$body): int {
            if (strlen($body) + strlen($chunk) > 1048576) return 0;
            $body .= $chunk;
            return strlen($chunk);
        },
    ]);
    if ($postBody !== null) curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $postBody]);
    $ok = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    if ($ok === false) throw new RuntimeException('provider_network_error');
    $cookies = [];
    foreach ($responseHeaders as $line) {
        if (preg_match('/^Set-Cookie:\s*([A-Za-z0-9_-]{1,64})=([A-Za-z0-9,-]{1,256})/i', $line, $m)) $cookies[$m[1]] = $m[2];
    }
    return ['status' => $status, 'body' => $body, 'cookies' => $cookies];
}

function rta_challenge(): array
{
    $dir = rta_store_dir();
    rta_cleanup($dir);
    $response = rta_http(RTA_BASE . 'checkinsp.php?captcha/inspection=1&rand=' . random_int(0, 100));
    $session = $response['cookies']['PHPSESSID'] ?? null;
    $image = $response['body'];
    if ($response['status'] !== 200 || !is_string($session) || strlen($image) > 200000 || !str_starts_with($image, "\xFF\xD8\xFF")) {
        throw new RuntimeException('invalid_captcha');
    }
    $id = bin2hex(random_bytes(16));
    $saved = json_encode(['cookie' => 'PHPSESSID=' . $session, 'created' => time()]);
    if (!is_string($saved) || @file_put_contents($dir . '/' . $id . '.json', $saved, LOCK_EX) === false) {
        throw new RuntimeException('storage_unavailable');
    }
    return ['status' => 'verification_required', 'captcha' => ['id' => $id, 'image' => 'data:image/jpeg;base64,' . base64_encode($image)]];
}

function rta_bool(mixed $value): ?bool
{
    if ($value === true || $value === 1 || $value === '1' || (is_string($value) && strtolower($value) === 'true')) return true;
    if ($value === false || $value === 0 || $value === '0' || (is_string($value) && strtolower($value) === 'false')) return false;
    return null;
}

function rta_date(mixed $value): ?string
{
    if (!is_string($value)) return null;
    $value = trim($value);
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $value, $m) || preg_match('/^(\d{2})\.(\d{2})\.(\d{4})/', $value, $n)) {
        [$y, $mo, $d] = isset($m[1]) ? [$m[1], $m[2], $m[3]] : [$n[3], $n[2], $n[1]];
        if (checkdate((int) $mo, (int) $d, (int) $y)) return sprintf('%04d-%02d-%02d', $y, $mo, $d);
    }
    return null;
}

// Cyrillic letters that look like Latin ones, as typed into some inspection records.
const RTA_VIN_LOOKALIKES = [
    'А' => 'A', 'В' => 'B', 'Е' => 'E', 'К' => 'K', 'М' => 'M', 'Н' => 'H', 'О' => 'O', 'Р' => 'P',
    'С' => 'C', 'Т' => 'T', 'У' => 'Y', 'Х' => 'X', 'а' => 'A', 'в' => 'B', 'е' => 'E', 'к' => 'K',
    'м' => 'M', 'н' => 'H', 'о' => 'O', 'р' => 'P', 'с' => 'C', 'т' => 'T', 'у' => 'Y', 'х' => 'X',
];

// The identification number as the source gives it, cleaned up for use: Cyrillic look-alikes
// to Latin, separators removed, and in a 17-character number O, I and Q (never valid in a VIN)
// read as the digits 0, 1 and 0. Also returns the number's format and, for a partly hidden
// number, its visible manufacturer code (first three characters).
function rta_vin(?string $raw): array
{
    $plain = strtoupper((string) preg_replace('/\s+/u', '', (string) $raw));
    $text = strtoupper((string) preg_replace('/[\s\-.\/]+/u', '', strtr(trim((string) $raw), RTA_VIN_LOOKALIKES)));
    if ($text === '') return ['vin' => null, 'standard' => false, 'format' => 'missing', 'wmi' => null, 'shape' => ''];
    $fixed = preg_match('/^[A-Z0-9]{17}$/D', $text) === 1 ? strtr($text, ['O' => '0', 'I' => '1', 'Q' => '0']) : $text;
    $standard = preg_match('/^[A-HJ-NPR-Z0-9]{17}$/D', $fixed) === 1;
    if ($standard) $format = $fixed === $plain ? 'full' : 'full_fixed';
    elseif (preg_match('/[*•#?_…]/u', $text)) $format = 'masked';
    elseif (preg_match('/[^A-Z0-9]/', $text)) $format = 'other';
    else $format = strlen($text) < 17 ? 'short' : 'long';
    $wmi = $format === 'masked' && preg_match('/^([A-HJ-NPR-Z0-9]{3})/', $text, $m) ? $m[1] : null;
    // The shape keeps no characters of the number: letters become A, digits 9.
    $shape = (string) preg_replace(['/[A-Z]/', '/[0-9]/'], ['A', '9'], $text);
    $shape = (string) preg_replace('/[^A9*•#?_…]/u', '?', $shape);
    return ['vin' => rta_cut($standard ? $fixed : $text, 30), 'standard' => $standard, 'format' => $format,
        'wmi' => $wmi, 'shape' => rta_cut($shape, 40)];
}

// First $length characters of a UTF-8 string, never cutting a character in half.
function rta_cut(string $text, int $length): string
{
    return preg_match('/^.{0,' . $length . '}/su', $text, $m) === 1 ? $m[0] : '';
}

// Private, temporary record of the formats the source uses (no characters of any number).
// api/private/ is closed to web requests by its own .htaccess.
function rta_note_shape(string $format, string $shape): void
{
    $file = __DIR__ . '/private/rta-vin-shapes.log';
    if (!is_dir(dirname($file)) || (is_file($file) && filesize($file) > 50000)) return;
    @file_put_contents($file, gmdate('Y-m-d H:i') . "\t" . $format . "\t" . $shape . "\n", FILE_APPEND | LOCK_EX);
}

// Make for a manufacturer code, from the NHTSA vPIC catalogue (for partly hidden numbers).
function rta_wmi_make(string $wmi): ?string
{
    try {
        $response = rta_http('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeWMI/' . rawurlencode($wmi) . '?format=json');
    } catch (RuntimeException) {
        return null;
    }
    $data = json_decode($response['body'], true);
    if ($response['status'] !== 200 || !is_array($data) || ($data['SearchCriteria'] ?? null) !== 'WMI:' . $wmi) return null;
    $make = $data['Results'][0]['Make'] ?? null;
    return is_string($make) && trim($make) !== '' && strlen($make) <= 60 ? trim($make) : null;
}

function rta_result(array $data): array
{
    $error = $data['error'] ?? null;
    if ($error === 'InspectionNotFoundException') return ['status' => 'not_found'];
    if ($error === 'RegistrationNumberInvalidException') return ['status' => 'invalid_plate'];
    if ($error !== null || !array_key_exists('rvIdentNum', $data)) throw new RuntimeException('unrecognised_rta_response');
    $id = rta_vin(plate_text($data['rvIdentNum']));
    $rawDate = plate_text($data['nextInspectionDate'] ?? null);
    $eco = plate_text($data['ecoCategory'] ?? null);
    return ['status' => 'found', 'inspection' => [
        'vin' => $id['vin'],
        'vinIsStandard' => $id['standard'],
        'vinFormat' => $id['format'],
        'vinWmi' => $id['wmi'],
        'vinShape' => $id['shape'],
        'valid' => rta_bool($data['isValid'] ?? null),
        'periodic' => rta_bool($data['isPeriodic'] ?? null),
        'validUntil' => rta_date($rawDate),
        'validUntilText' => $rawDate !== null ? substr($rawDate, 0, 40) : null,
        'ecoGroup' => $eco !== null ? substr($eco, 0, 40) : null,
        'checkedAt' => gmdate('c'),
    ]];
}

function rta_lookup(string $plate, array $input): array
{
    if (!rta_request_valid($input)) throw new InvalidArgumentException('invalid_request');
    $base = ['source' => 'bg_rta_inspection'];
    if (!isset($input['captcha'])) return $base + rta_challenge();
    $id = $input['captcha']['id'];
    $file = rta_store_dir() . '/' . $id . '.json';
    $saved = is_file($file) ? json_decode((string) @file_get_contents($file), true) : null;
    @unlink($file); // one use only
    if (!is_array($saved) || !is_string($saved['cookie'] ?? null) || time() - (int) ($saved['created'] ?? 0) > RTA_TTL) {
        return $base + rta_challenge() + ['verificationRejected' => true];
    }
    $response = rta_http(RTA_BASE . 'checkinsp.php', $saved['cookie'],
        http_build_query(['regNum' => $plate, 'captcha' => $input['captcha']['answer']]));
    $data = json_decode($response['body'], true);
    if ($response['status'] !== 200 || !is_array($data)) throw new RuntimeException('invalid_provider_data');
    // A wrong or expired code is not a result about the vehicle: ask for a new one.
    // The source answers {"validation":{"captchaValid":false,...}} for a wrong code.
    $validation = is_array($data['validation'] ?? null) ? $data['validation'] : [];
    if (($validation['captchaValid'] ?? null) === false || ($data['error'] ?? null) === 'CaptchaMismatchException') {
        return $base + rta_challenge() + ['verificationRejected' => true];
    }
    if (($validation['regNumValid'] ?? null) === false) return $base + ['status' => 'invalid_plate'];
    $result = rta_result($data);
    if (isset($result['inspection'])) {
        $inspection = &$result['inspection'];
        rta_note_shape($inspection['vinFormat'], $inspection['vinShape']);
        unset($inspection['vinShape']);
        $inspection['wmiMake'] = $inspection['vinWmi'] !== null ? rta_wmi_make($inspection['vinWmi']) : null;
        unset($inspection);
    }
    return $base + $result;
}
