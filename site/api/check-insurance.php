<?php
declare(strict_types=1);
require_once __DIR__ . '/data-integrity.php';

function insurance_main(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
    header('X-Content-Type-Options: nosniff');
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        header('Allow: POST, OPTIONS');
        return;
    }
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') send_json(['error' => 'Методът не е позволен.'], 405);
    $raw = file_get_contents('php://input', false, null, 0, 2049);
    $body = is_string($raw) && strlen($raw) <= 2048 ? json_decode($raw, true) : null;
    if (!is_array($body) || !is_string($body['vin'] ?? null)) send_json(['error' => 'Моля, въведете VIN номер.'], 400);
    $vin = strtoupper(trim($body['vin']));
    if (!preg_match('/^[A-HJ-NPR-Z0-9]{17}$/D', $vin)) send_json(['error' => 'VIN номерът трябва да съдържа точно 17 символа (без буквите I, O и Q).'], 400);
    try {
        $result = insurance_lookup($vin);
    } catch (Throwable $error) {
        send_json(['error' => 'Регистърът за застраховки не върна потвърден резултат. Опитайте отново по-късно.'], 502);
    }
    send_json($result);
}

function insurance_lookup(string $identifier, string $kind = 'vin', ?callable $http = null): array
{
    $http ??= 'http_request';
    if (!in_array($kind, ['vin', 'plate'], true)
        || !preg_match($kind === 'vin' ? '/^[A-HJ-NPR-Z0-9]{17}$/D' : '/^[A-Z0-9]{2,12}$/D', $identifier)) {
        throw new InvalidArgumentException('invalid_identifier');
    }
    $pageUrl = 'https://www.guaranteefund.org/bg/%D0%B8%D0%BD%D1%84%D0%BE%D1%80%D0%BC%D0%B0%D1%86%D0%B8%D0%BE%D0%BD%D0%B5%D0%BD-%D1%86%D0%B5%D0%BD%D1%82%D1%8A%D1%80-%D0%B8-%D1%81%D0%BF%D1%80%D0%B0%D0%B2%D0%BA%D0%B8/%D1%83%D1%81%D0%BB%D1%83%D0%B3%D0%B8/%D0%BF%D1%80%D0%BE%D0%B2%D0%B5%D1%80%D0%BA%D0%B0-%D0%B7%D0%B0-%D0%B2%D0%B0%D0%BB%D0%B8%D0%B4%D0%BD%D0%B0-%D0%B7%D0%B0%D1%81%D1%82%D1%80%D0%B0%D1%85%D0%BE%D0%B2%D0%BA%D0%B0-%D0%B3%D1%80a%D0%B6%D0%B4a%D0%BD%D1%81%D0%BAa-%D0%BE%D1%82%D0%B3%D0%BE%D0%B2%D0%BE%D1%80%D0%BD%D0%BE%D1%81%D1%82-%D0%BD%D0%B0-%D0%B0%D0%B2%D1%82%D0%BE%D0%BC%D0%BE%D0%B1%D0%B8%D0%BB%D0%B8%D1%81%D1%82%D0%B8%D1%82%D0%B5';
    $challengeUrl = 'https://www.guaranteefund.org/ajax/altchagenchlange.php?code=1';
    $userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    $cookieFile = tempnam(sys_get_temp_dir(), 'vintrax_gf_') ?: null;

    try {
        $baseHeaders = [
            'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language: bg-BG,bg;q=0.9,en;q=0.8',
            'Referer: ' . $pageUrl,
            'User-Agent: ' . $userAgent,
        ];

        $challengeResponse = $http('GET', $challengeUrl, $baseHeaders, null, $cookieFile);
        if (!$challengeResponse['ok']) {
            throw new RuntimeException('Регистърът за застраховки не отговори. Опитайте отново по-късно.');
        }

        $challenge = json_decode($challengeResponse['body'], true);
        if (json_last_error() !== JSON_ERROR_NONE || !is_array($challenge)) {
            throw new RuntimeException('Неочакван отговор при проверката за сигурност.');
        }

        $solution = solve_altcha($challenge);
        if ($solution === null) {
            throw new RuntimeException('Проверката за сигурност не беше успешна. Опитайте отново.');
        }

        $payload = [
            'algorithm' => (string)$challenge['algorithm'],
            'challenge' => (string)$challenge['challenge'],
            'number' => $solution,
            'salt' => (string)$challenge['salt'],
            'signature' => (string)$challenge['signature'],
        ];

        $now = new DateTimeImmutable('now', new DateTimeZone('Europe/Sofia'));
        $formBody = http_build_query([
            'dkn' => $kind === 'plate' ? $identifier : '',
            'rama' => $kind === 'vin' ? $identifier : '',
            'stiker' => '',
            'seria' => '',
            'date' => $now->format('d/m/Y'),
            'datepickertime' => $now->format('H:i'),
            'altcha' => base64_encode((string)json_encode($payload, JSON_UNESCAPED_SLASHES)),
            'altcha_checkbox' => 'on',
            'send' => 'търси',
        ], '', '&', PHP_QUERY_RFC3986);

        $postHeaders = array_merge($baseHeaders, [
            'Content-Type: application/x-www-form-urlencoded',
            'Origin: https://www.guaranteefund.org',
        ]);

        $insuranceResponse = $http('POST', $pageUrl, $postHeaders, $formBody, $cookieFile);
        if (!$insuranceResponse['ok']) {
            throw new RuntimeException('Регистърът за застраховки не върна резултат. Опитайте отново по-късно.');
        }

        return parse_insurance_lookup($insuranceResponse['body'], $identifier, $kind);
    } finally {
        if ($cookieFile && is_file($cookieFile)) {
            @unlink($cookieFile);
        }
    }

}

function send_json(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function http_request(string $method, string $url, array $headers, ?string $body = null, ?string $cookieFile = null): array
{
    // The source omits its intermediate certificate. Keep chain and hostname verification enabled.
    $caFile = __DIR__ . '/certs/guaranteefund-chain.pem';
    if (function_exists('curl_init')) {
        $curl = curl_init($url);
        $responseBody = '';
        curl_setopt_array($curl, [
            CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 12,
            CURLOPT_HTTPHEADER => $headers, CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_CAINFO => $caFile,
            CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$responseBody): int {
                if (strlen($responseBody) + strlen($chunk) > 2097152) return 0;
                $responseBody .= $chunk;
                return strlen($chunk);
            },
        ]);
        if ($method === 'POST') curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body ?? '']);
        if ($cookieFile) curl_setopt_array($curl, [CURLOPT_COOKIEJAR => $cookieFile, CURLOPT_COOKIEFILE => $cookieFile]);
        $ok = curl_exec($curl);
        $status = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        curl_close($curl);
        return ['ok' => $ok !== false && $status >= 200 && $status < 300, 'status' => $status, 'body' => $responseBody];
    }
    $context = stream_context_create([
        'http' => [
            'method' => $method, 'header' => implode("\r\n", $headers),
            'content' => $body ?? '', 'timeout' => 12, 'ignore_errors' => true, 'follow_location' => 0,
        ],
        'ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'cafile' => $caFile],
    ]);
    $responseBody = @file_get_contents($url, false, $context, 0, 2097153);
    $status = 0;
    foreach ($http_response_header ?? [] as $header) {
        if (preg_match('/^HTTP\\/\\S+\s+(\d+)/', $header, $matches)) $status = (int)$matches[1];
    }
    $ok = $responseBody !== false && strlen($responseBody) <= 2097152 && $status >= 200 && $status < 300;
    return ['ok' => $ok, 'status' => $status, 'body' => $ok ? $responseBody : ''];
}

function solve_altcha(array $challenge): ?int
{
    $algorithm = strtoupper((string)($challenge['algorithm'] ?? ''));
    $target = (string)($challenge['challenge'] ?? '');
    $salt = (string)($challenge['salt'] ?? '');
    $maxNumber = (int)($challenge['maxNumber'] ?? 0);

    if ($algorithm !== 'SHA-256' || $target === '' || $salt === '' || $maxNumber < 0 || $maxNumber > 1000000) {
        return null;
    }

    for ($number = 0; $number <= $maxNumber; $number++) {
        if (hash('sha256', $salt . $number) === $target) {
            return $number;
        }
    }

    return null;
}

function parse_insurance_lookup(string $html, string $identifier, string $kind): array
{
    $previous = libxml_use_internal_errors(true);
    $document = new DOMDocument();
    try {
        $document->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $xpath = new DOMXPath($document);
        $node = $xpath->query('//*[@id="printresult"]//h6//span')->item(0);
        $text = $node ? preg_replace('/\s+/u', ' ', trim($node->textContent)) : '';
        if (!$text || !preg_match('/(?<![A-Z0-9])' . preg_quote($identifier, '/') . '(?![A-Z0-9])/u', str_replace(' ', '', $text))) {
            throw new RuntimeException('unrecognised_insurance_response');
        }
        $policyRows = $xpath->query('//*[@id="printresult"]//table[contains(concat(" ", normalize-space(@class), " "), " success-results ")]//tr[count(td) >= 3]');
        $policies = [];
        foreach ($policyRows as $row) {
            $values = [];
            foreach ($xpath->query('./td', $row) as $cell) $values[] = trim(preg_replace('/\s+/u', ' ', $cell->textContent));
            // The live table uses td for its heading and a colspan download footer.
            if ($values[0] === 'Застраховател' && str_starts_with($values[1], 'Начална дата') && str_starts_with($values[2], 'Крайна дата')) continue;
            $policies[] = $values;
        }
        if (count($policies) > 1) throw new RuntimeException('ambiguous_insurance_policies');
        $values = $policies[0] ?? [];
        $complete = count($values) >= 3 && $values[0] !== '' && $values[1] !== '' && $values[2] !== '';
        if (count($policies) > 0 && !$complete) throw new RuntimeException('incomplete_policy');
        $result = [
            'found' => $complete, 'vin' => $identifier, 'statusText' => $text,
            'checkedAtLabel' => checked_at_from_status($text), 'retrievedAt' => gmdate('c'), 'source' => 'bg_public_insurance',
        ];
        if ($complete) {
            $start = insurance_policy_day($values[1]);
            $end = insurance_policy_day($values[2]);
            if ($start === null || $end === null || $start > $end) throw new RuntimeException('invalid_policy_dates');
            $result += ['insurer' => $values[0], 'validFrom' => $values[1], 'validTo' => $values[2]];
        }
        $positive = str_contains($text, 'има валидна');
        $negative = str_contains($text, 'няма валидна');
        if ($positive && $negative) throw new RuntimeException('conflicting_insurance_status');
        if ((!$positive && !$negative) || ($positive && !$result['found'])) throw new RuntimeException('unrecognised_insurance_response');
        if ($negative && $result['found']) throw new RuntimeException('conflicting_insurance_response');
        $result['active'] = $positive;
        if ($kind === 'plate') {
            unset($result['vin']);
            $result['plate'] = $identifier;
        }
        return $result;
    } finally {
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
    }
}

function insurance_policy_day(string $value): ?string
{
    if (!preg_match('/^(\d{2})\.(\d{2})\.(\d{4})(?:г\.)?(?:\s|$)/u', $value, $m)) return null;
    return vt_date($m[3] . '-' . $m[2] . '-' . $m[1]);
}

function clean_html_text(string $html): string
{
    $text = html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $text = preg_replace('/\s+/u', ' ', $text) ?? $text;
    return trim($text);
}

function checked_at_from_status(?string $statusText): ?string
{
    if (!$statusText) {
        return null;
    }

    if (preg_match('/Към\s+([0-9]{2}\.[0-9]{2}\.[0-9]{4}г\.\s*[0-9]{2}:[0-9]{2}ч\.)/u', $statusText, $matches)) {
        return $matches[1];
    }

    return null;
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) insurance_main();
