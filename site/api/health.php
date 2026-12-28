<?php
declare(strict_types=1);

// Status of the outside data sources the site depends on (2026-12-27). Each source is asked once
// with a made-up identifier and judged only on whether it answers in the expected shape, so a
// change on their side shows up here before visitors report it. Results are cached for an hour
// (sources are never asked more often than that); ?refresh=1 asks again when the last check is
// older than 5 minutes. No plates, VINs or personal data are involved. The Guarantee Fund
// (insurance) is not asked from here.
require_once __DIR__ . '/check-plate.php';
require_once __DIR__ . '/italy-plate.php';
require_once __DIR__ . '/bg-inspection.php';
require_once __DIR__ . '/remind.php';
require_once __DIR__ . '/stats-page.php';

const HEALTH_CACHE = __DIR__ . '/private/health-cache.json';
const HEALTH_STATE = __DIR__ . '/private/health-alerts.json';
const HEALTH_LOCK = __DIR__ . '/private/health.lock';
const HEALTH_TTL = 3600;
const HEALTH_MIN_REFRESH = 300;
const HEALTH_FAKE_VIN = 'WVWZZZ1KZ6W000001';

// Email alerts (2026-12-27): InfinityFree has no scheduled jobs, so visitors' browsers start the
// hourly check (vintrax-addons.js, module 6). A source that fails 2 checks in a row sends one email
// through Brevo (the newsletter's key, from subscribe-config.php), again after 24 hours if it is
// still down, and one more when it works again. Recipient and sender are set in
// private/health-config.php (['alert_to' => owner, 'sender' => site address]), which the public
// backup leaves out; without 'sender' the owner's address sends.
const HEALTH_CONFIG = __DIR__ . '/private/health-config.php';
const HEALTH_ALERT_AFTER = 2;
const HEALTH_ALERT_REPEAT = 86400;
const HEALTH_NAMES = [
    'bg_mileage_by_vin' => 'ИААА – пробег по VIN',
    'bg_inspection_eco' => 'ИААА – ГТП и ЕКО група по номер',
    'bg_vignette' => 'БГ ТОЛ – винетки',
    'nl_rdw' => 'Нидерландия (RDW)',
    'il_registry' => 'Израел',
    'it_inspections' => 'Италия – прегледи и километри',
    'vin_decoder_nhtsa' => 'NHTSA – декодер на VIN',
];

function health_probe(callable $check): array
{
    $start = microtime(true);
    try {
        $note = (string)$check();
        $ok = true;
    } catch (Throwable $error) {
        $note = $error->getMessage();
        $ok = false;
    }
    return ['ok' => $ok, 'ms' => (int)round((microtime(true) - $start) * 1000), 'note' => substr($note, 0, 120)];
}

function health_json(array $response, string $what): array
{
    if ($response['status'] < 200 || $response['status'] >= 300) throw new RuntimeException($what . ': HTTP ' . $response['status']);
    $data = json_decode($response['body'], true);
    if (!is_array($data)) throw new RuntimeException($what . ': answer is not JSON');
    return $data;
}

// The same request as check-vin.php, with the same headers, so this tests what visitors get.
function health_vin_request(string $url): array
{
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => [
            'Accept: application/json, text/plain, */*',
            'Accept-Language: bg-BG,bg;q=0.9,en;q=0.8',
            'Referer: https://public-eis.rta.government.bg/public-vehicle-check/vin-check',
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
        ],
    ]);
    $body = curl_exec($curl);
    $status = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    if ($body === false) throw new RuntimeException('mileage register: no connection');
    return ['status' => $status, 'body' => (string)$body];
}

function health_bg_mileage(?callable $http = null): string
{
    $http ??= 'health_vin_request';
    $url = 'https://public-eis.rta.government.bg/public-vehicle-check/api/vehicle-check/history?' . http_build_query([
        'page' => '1', 'pageSize' => '1', 'orderBy' => 'insp.id', 'direction' => 'desc', 'vin' => HEALTH_FAKE_VIN, 'captchaResponse' => '',
    ]);
    $data = health_json($http($url), 'mileage register');
    if (!array_is_list($data)) throw new RuntimeException('mileage register: unexpected shape');
    return 'answers (' . count($data) . ' records for a made-up VIN)';
}

// Only the security-code image is fetched; no session is stored and no code is sent.
function health_bg_inspection(?callable $http = null): string
{
    $http ??= 'rta_http';
    $response = $http(RTA_BASE . 'checkinsp.php?captcha/inspection=1&rand=' . random_int(0, 100));
    if ($response['status'] !== 200 || !str_starts_with((string)$response['body'], "\xFF\xD8\xFF")) {
        throw new RuntimeException('inspection register: no code image (HTTP ' . $response['status'] . ')');
    }
    if (!is_string($response['cookies']['PHPSESSID'] ?? null)) throw new RuntimeException('inspection register: no session cookie');
    return 'serves its code image';
}

function health_bg_vignette(?callable $http = null): string
{
    $http ??= 'plate_http';
    health_json($http('https://check.bgtoll.bg/check/vignette/plate/BG/CA0000XX'), 'vignette register');
    return 'answers';
}

function health_nl(?callable $http = null): string
{
    $http ??= 'plate_http';
    $data = health_json($http('https://opendata.rdw.nl/resource/m9d7-ebf2.json?' . http_build_query(['kenteken' => '00XXX0', '$limit' => 1])), 'RDW');
    if (!array_is_list($data)) throw new RuntimeException('RDW: unexpected shape');
    return 'answers';
}

function health_il(?callable $http = null): string
{
    $http ??= 'plate_http';
    $data = health_json($http('https://data.gov.il/api/3/action/datastore_search?' . http_build_query([
        'resource_id' => '053cea08-09bc-40ec-8f7a-156f0677aff3', 'filters' => json_encode(['mispar_rechev' => 1000001]), 'limit' => 1,
    ])), 'Israel register');
    if (($data['success'] ?? null) !== true) throw new RuntimeException('Israel register: success is not true');
    return 'answers';
}

// Fetches one code image from the Italian portal, at most once an hour (see the cache).
function health_it(?callable $http = null): string
{
    $result = plate_italy_challenge($http);
    if (($result['status'] ?? null) !== 'verification_required') throw new RuntimeException('Italian portal: no code image');
    return 'serves its code image';
}

function health_decoder(?callable $http = null): string
{
    $http ??= 'plate_http';
    $data = health_json($http('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeWMI/WVW?format=json'), 'NHTSA decoder');
    if (!is_array($data['Results'] ?? null)) throw new RuntimeException('NHTSA decoder: no Results');
    return 'answers';
}

function health_run(array $probes): array
{
    $checks = [];
    foreach ($probes as $name => $probe) $checks[$name] = health_probe($probe);
    $ok = !in_array(false, array_column($checks, 'ok'), true);
    return ['ok' => $ok, 'checkedAt' => gmdate('c'), 'checks' => $checks];
}

function health_probes(): array
{
    return [
        'bg_mileage_by_vin' => fn() => health_bg_mileage(),
        'bg_inspection_eco' => fn() => health_bg_inspection(),
        'bg_vignette' => fn() => health_bg_vignette(),
        'nl_rdw' => fn() => health_nl(),
        'il_registry' => fn() => health_il(),
        'it_inspections' => fn() => health_it(),
        'vin_decoder_nhtsa' => fn() => health_decoder(),
    ];
}

// Decides which emails a check result calls for. State per source: failed checks in a row and when
// the last "down" email went out. Returns the new state and the alerts (down / recovered).
function health_alerts(array $result, array $state, int $now): array
{
    $alerts = [];
    foreach ($result['checks'] as $name => $check) {
        $source = ($state[$name] ?? []) + ['streak' => 0, 'alerted' => 0];
        if ($check['ok']) {
            if ($source['alerted'] > 0) $alerts[] = ['kind' => 'recovered', 'name' => $name, 'note' => $check['note']];
            $source = ['streak' => 0, 'alerted' => 0];
        } else {
            $source['streak']++;
            $due = $source['alerted'] === 0 || $now - $source['alerted'] >= HEALTH_ALERT_REPEAT;
            if ($source['streak'] >= HEALTH_ALERT_AFTER && $due) {
                $alerts[] = ['kind' => 'down', 'name' => $name, 'note' => $check['note']];
                $source['alerted'] = $now;
            }
        }
        $state[$name] = $source;
    }
    return [$state, $alerts];
}

function health_email(array $alerts, string $checkedAt): array
{
    $down = array_values(array_filter($alerts, fn($alert) => $alert['kind'] === 'down'));
    $up = array_values(array_filter($alerts, fn($alert) => $alert['kind'] === 'recovered'));
    $label = fn($alert) => HEALTH_NAMES[$alert['name']] ?? $alert['name'];
    $subject = $down
        ? 'VINTRAX: не работи – ' . implode(', ', array_map($label, $down))
        : 'VINTRAX: отново работи – ' . implode(', ', array_map($label, $up));
    $lines = [];
    if ($down) {
        $lines[] = 'Тези източници не отговарят както трябва при последните ' . HEALTH_ALERT_AFTER . ' проверки:';
        foreach ($down as $alert) $lines[] = '- ' . $label($alert) . ': ' . $alert['note'];
        $lines[] = '';
        $lines[] = 'Посетителите вероятно виждат грешка при тази справка. Ако продължи, вероятно източникът е сменил адреса или формата си, или блокира сървъра ни.';
        $lines[] = '';
    }
    if ($up) {
        $lines[] = 'Отново работят:';
        foreach ($up as $alert) $lines[] = '- ' . $label($alert);
        $lines[] = '';
    }
    $lines[] = 'Проверка: ' . $checkedAt . ' (UTC). Състояние на всички източници: https://vintrax.info/api/health.php';
    $lines[] = 'Ново писмо за същия проблем идва след 24 часа, ако още не е оправен.';
    return ['subject' => $subject, 'text' => implode("\n", $lines)];
}

function health_send(array $mail, ?callable $post = null, ?int &$status = null, ?string &$reply = null): bool
{
    $status = 0;
    $reply = '';
    $own = is_file(HEALTH_CONFIG) ? (include HEALTH_CONFIG) : null;
    $to = is_array($own) ? ($own['alert_to'] ?? null) : null;
    if (!is_string($to) || !filter_var($to, FILTER_VALIDATE_EMAIL)) return false;
    $config = is_file(__DIR__ . '/subscribe-config.php') ? (include __DIR__ . '/subscribe-config.php') : null;
    $key = is_array($config) ? ($config['api_key'] ?? null) : null;
    if (!is_string($key) || $key === '') return false;
    $body = json_encode([
        'sender' => ['name' => 'VINTRAX', 'email' => is_string($own['sender'] ?? null) ? $own['sender'] : $to],
        'to' => [['email' => $to]],
        'subject' => $mail['subject'],
        'textContent' => $mail['text'],
    ], JSON_UNESCAPED_UNICODE);
    $post ??= function (string $url, array $headers, string $body) use (&$reply): int {
        $curl = curl_init($url);
        curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 10]);
        $reply = (string)curl_exec($curl);
        $status = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        curl_close($curl);
        return $status;
    };
    $status = $post('https://api.brevo.com/v3/smtp/email', ['accept: application/json', 'content-type: application/json', 'api-key: ' . $key], (string)$body);
    return $status >= 200 && $status < 300;
}

// A test email on request: put a random code in private/health-test.txt, then open
// /api/health.php?test=<code>. The file is deleted when used, so each code works once.
function health_test_code_ok(string $code, string $file): bool
{
    $want = @file_get_contents($file);
    if ($code === '' || !is_string($want) || strlen(trim($want)) < 16 || !hash_equals(trim($want), $code)) return false;
    @unlink($file);
    return true;
}

function health_test_email(): array
{
    return [
        'subject' => 'VINTRAX: тестово известие',
        'text' => implode("\n", [
            'Това е тестово писмо от проверката на източниците на vintrax.info.',
            'Щом го виждате, известията работят: ако някой източник спре да отговаря, ще получите писмо като това.',
            '',
            'Състояние на всички източници: https://vintrax.info/api/health.php',
        ]),
    ];
}

// Runs the checks, saves them and sends any alert. A "down" email that could not be sent is tried
// again at the next check.
function health_refresh(array $probes, ?callable $send = null): array
{
    $send ??= 'health_send';
    $result = health_run($probes);
    @file_put_contents(HEALTH_CACHE, json_encode($result, JSON_UNESCAPED_SLASHES), LOCK_EX);
    $raw = @file_get_contents(HEALTH_STATE);
    $state = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
    [$state, $alerts] = health_alerts($result, $state, time());
    if ($alerts && !$send(health_email($alerts, $result['checkedAt']))) {
        foreach ($alerts as $alert) if ($alert['kind'] === 'down') $state[$alert['name']]['alerted'] = 0;
    }
    @file_put_contents(HEALTH_STATE, json_encode($state), LOCK_EX);
    return $result;
}

function health_main(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex, nofollow');
    @set_time_limit(60);
    if (isset($_GET['test'])) {
        if (!health_test_code_ok((string)$_GET['test'], __DIR__ . '/private/health-test.txt')) {
            http_response_code(403);
            echo json_encode(['test' => 'refused']);
            return;
        }
        $sent = health_send(health_test_email(), null, $status, $reply);
        $answer = json_decode((string)$reply, true);
        echo json_encode(['test' => $sent ? 'sent' : 'failed', 'brevoStatus' => $status,
            'brevoCode' => is_array($answer) ? ($answer['code'] ?? null) : null,
            'brevoMessage' => is_array($answer) ? substr((string)($answer['message'] ?? ''), 0, 300) : null], JSON_UNESCAPED_UNICODE);
        return;
    }
    // On request, rebuild the statistics pages now (code in private/stats-build.txt, used once).
    if (isset($_GET['stats'])) {
        if (!health_test_code_ok((string)$_GET['stats'], __DIR__ . '/private/stats-build.txt')) {
            http_response_code(403);
            echo json_encode(['stats' => 'refused']);
            return;
        }
        echo json_encode(['stats' => vx_stats_publish()], JSON_UNESCAPED_UNICODE);
        return;
    }
    // Reminders (remind.php): once a day after 09:00 Sofia time; a quick no-op otherwise.
    try {
        remind_daily(time(), fn(string $to, string $subject, string $text) => remind_send($to, $subject, $text));
    } catch (Throwable $error) {
        // never let reminders break the status page
    }
    // Statistics pages (stats-page.php): rebuilt once a day.
    try {
        vx_stats_daily(time());
    } catch (Throwable $error) {
        // never let the statistics break the status page
    }
    $cached = null;
    $raw = @file_get_contents(HEALTH_CACHE);
    if (is_string($raw)) $cached = json_decode($raw, true);
    $age = is_array($cached) && isset($cached['checkedAt']) ? time() - (int)strtotime((string)$cached['checkedAt']) : PHP_INT_MAX;
    $refresh = ($_GET['refresh'] ?? '') === '1' && $age > HEALTH_MIN_REFRESH;
    $result = null;
    if (!is_array($cached) || $age >= HEALTH_TTL || $refresh) {
        // One check at a time; anyone arriving meanwhile gets the last saved result.
        $lock = @fopen(HEALTH_LOCK, 'c');
        if ($lock && flock($lock, LOCK_EX | LOCK_NB)) {
            $result = health_refresh(health_probes()) + ['cached' => false];
            flock($lock, LOCK_UN);
        }
        if ($lock) fclose($lock);
    }
    if ($result === null) $result = is_array($cached) ? $cached + ['cached' => true] : ['ok' => true, 'checks' => [], 'cached' => true, 'note' => 'first check running'];
    http_response_code($result['ok'] ? 200 : 503);
    echo json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) health_main();
