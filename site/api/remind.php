<?php
declare(strict_types=1);

// ГО / ГТП / vignette reminders (2026-12-27).
// POST (JSON) from the plate check page: email, plate, the end dates the check showed, lang and
// consent. The visitor gets an email with a confirmation link; only confirmed reminders are used.
// Emails go out 14 and 3 days before each date through Brevo (the newsletter's key), and every
// email has a link that deletes the reminder. Data: api/private/reminders.json (blocked from the
// web and left out of the backup). Unconfirmed requests are deleted after 3 days, the rest once
// all their dates have passed. The daily sending is started by api/health.php (visitors' hourly
// ping), after 09:00 Sofia time.
//   GET ?confirm=<code>  turns the reminder on      GET ?stop=<code>  deletes it

const REMIND_STORE = __DIR__ . '/private/reminders.json';
const REMIND_LOCK = __DIR__ . '/private/reminders.lock';
const REMIND_DAY = __DIR__ . '/private/reminders-day.txt';
const REMIND_SALT = __DIR__ . '/private/reminders-salt.txt';
const REMIND_SENDER = __DIR__ . '/private/health-config.php';
const REMIND_OFFSETS = [14, 3];
const REMIND_KINDS = ['go', 'gtp', 'vignette'];
const REMIND_PENDING_TTL = 259200;
const REMIND_IP_LIMIT = 5;
const REMIND_EMAIL_PENDING_LIMIT = 3;
const REMIND_MAX_ENTRIES = 5000;
const REMIND_MAX_PER_RUN = 150;
const REMIND_SEND_FROM_HOUR = 9;
const REMIND_SITE = 'https://vintrax.info';
const REMIND_TZ = 'Europe/Sofia';

function remind_texts(string $lang): array
{
    if ($lang === 'en') return [
        'kinds' => ['go' => 'Third-party liability insurance (GO)', 'gtp' => 'Technical inspection', 'vignette' => 'Vignette'],
        'confirmSubject' => 'Confirm your reminder for %s',
        'confirmIntro' => 'You asked VINTRAX to remind you about these dates for the car with plate %s:',
        'until' => 'until %s',
        'confirmWhen' => 'You will get an email 14 days and 3 days before each date.',
        'confirmLink' => 'Confirm with this link (valid for 3 days):',
        'confirmIgnore' => 'If you did not ask for this, do nothing: without confirmation you will not get any more emails.',
        'remindSubjectOne' => 'Reminder: %s for %s ends %s',
        'remindSubjectMany' => 'Reminder: dates for %s are coming up',
        'remindIntro' => 'Dates for the car with plate %s are coming up:',
        'endsOn' => '%s ends on %s (%s)',
        'days' => fn(int $d) => $d === 0 ? 'today' : ($d === 1 ? 'tomorrow' : "in $d days"),
        'checkAgain' => 'Check the current status for free: ' . REMIND_SITE . '/en/plate-check/',
        'datesNote' => 'The dates come from the public registers at the time of your check. If you have already renewed, check again.',
        'stop' => 'No more reminders for this car: %s',
        'signature' => 'VINTRAX – free car checks',
        'pageOnTitle' => 'Reminder is on',
        'pageOn' => 'We will email you 14 and 3 days before the dates for %s.',
        'pageStopTitle' => 'Reminders stopped',
        'pageStop' => 'Reminders for %s are stopped and the data is deleted.',
        'pageBadTitle' => 'This link no longer works',
        'pageBad' => 'It may have expired or been used already. You can ask for a reminder again from the plate check.',
        'pageBack' => 'Go to VINTRAX',
        'home' => REMIND_SITE . '/en/plate-check/',
    ];
    return [
        'kinds' => ['go' => 'Гражданска отговорност', 'gtp' => 'Технически преглед', 'vignette' => 'Винетка'],
        'confirmSubject' => 'Потвърдете напомнянето за %s',
        'confirmIntro' => 'Поискахте VINTRAX да ви напомня за тези срокове на автомобил с номер %s:',
        'until' => 'до %s',
        'confirmWhen' => 'Ще получите писмо 14 дни и 3 дни преди всяка дата.',
        'confirmLink' => 'Потвърдете с този линк (валиден 3 дни):',
        'confirmIgnore' => 'Ако не сте поискали това, не правете нищо: без потвърждение няма да получавате писма.',
        'remindSubjectOne' => 'Напомняне: %s на %s изтича %s',
        'remindSubjectMany' => 'Напомняне: наближават срокове за %s',
        'remindIntro' => 'Наближават сроковете за автомобил с номер %s:',
        'endsOn' => '%s изтича на %s (%s)',
        'days' => fn(int $d) => $d === 0 ? 'днес' : ($d === 1 ? 'утре' : "след $d дни"),
        'checkAgain' => 'Проверете актуалното състояние безплатно: ' . REMIND_SITE . '/proverka-registracionen-nomer/',
        'datesNote' => 'Датите са от публичните регистри към момента на проверката ви. Ако вече сте подновили, проверете отново.',
        'stop' => 'Без повече напомняния за този автомобил: %s',
        'signature' => 'VINTRAX – безплатна проверка на автомобили',
        'pageOnTitle' => 'Напомнянето е включено',
        'pageOn' => 'Ще ви пишем 14 и 3 дни преди сроковете на %s.',
        'pageStopTitle' => 'Напомнянията са спрени',
        'pageStop' => 'Напомнянията за %s са спрени и данните са изтрити.',
        'pageBadTitle' => 'Линкът вече не работи',
        'pageBad' => 'Може да е изтекъл или вече използван. Можете да поискате напомняне отново от проверката по номер.',
        'pageBack' => 'Към VINTRAX',
        'home' => REMIND_SITE . '/proverka-registracionen-nomer/',
    ];
}

// ---------- input ----------

function remind_plate(string $plate): ?string
{
    $map = ['А' => 'A', 'В' => 'B', 'Е' => 'E', 'К' => 'K', 'М' => 'M', 'Н' => 'H', 'О' => 'O', 'Р' => 'P', 'С' => 'C', 'Т' => 'T', 'У' => 'Y', 'Х' => 'X'];
    $plate = strtr(mb_strtoupper(preg_replace('/[\s\-]+/u', '', $plate) ?? '', 'UTF-8'), $map);
    return preg_match('/^[A-Z]{1,2}\d{4}[A-Z]{1,2}$/', $plate) ? $plate : null;
}

// Accepts the formats the sources use: 2027-03-01, 01.03.2027, 01/03/2027 (time parts ignored).
function remind_date(mixed $value): ?string
{
    $value = trim((string)$value);
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $value, $m)) [$y, $mo, $d] = [(int)$m[1], (int)$m[2], (int)$m[3]];
    elseif (preg_match('/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})/', $value, $m)) [$y, $mo, $d] = [(int)$m[3], (int)$m[2], (int)$m[1]];
    else return null;
    return checkdate($mo, $d, $y) ? sprintf('%04d-%02d-%02d', $y, $mo, $d) : null;
}

function remind_today(int $now): string
{
    return (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone(REMIND_TZ))->format('Y-m-d');
}

function remind_days(string $from, string $to): int
{
    return (int)(new DateTimeImmutable($from . ' UTC'))->diff(new DateTimeImmutable($to . ' UTC'))->format('%r%a');
}

function remind_show_date(string $iso): string
{
    [$y, $m, $d] = explode('-', $iso);
    return "$d.$m.$y";
}

// ---------- storage ----------

function remind_with_store(callable $change, bool $wait = true): mixed
{
    $lock = @fopen(REMIND_LOCK, 'c');
    if (!$lock) throw new RuntimeException('store_unavailable');
    if (!flock($lock, $wait ? LOCK_EX : LOCK_EX | LOCK_NB)) { fclose($lock); return null; }
    try {
        $raw = @file_get_contents(REMIND_STORE);
        $store = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
        $store += ['entries' => [], 'rate' => []];
        $before = json_encode($store);
        $result = $change($store);
        if (json_encode($store) !== $before) {
            if (@file_put_contents(REMIND_STORE . '.tmp', json_encode($store, JSON_UNESCAPED_UNICODE)) === false || !@rename(REMIND_STORE . '.tmp', REMIND_STORE)) {
                throw new RuntimeException('store_unavailable');
            }
        }
        return $result;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function remind_ip_key(string $ip): string
{
    $salt = @file_get_contents(REMIND_SALT);
    if (!is_string($salt) || strlen($salt) < 32) {
        $salt = bin2hex(random_bytes(32));
        @file_put_contents(REMIND_SALT, $salt);
    }
    return substr(hash('sha256', $salt . '|' . $ip), 0, 24);
}

// Drops unconfirmed requests older than 3 days, reminders whose dates have all passed, and
// rate-limit marks older than an hour.
function remind_tidy(array &$store, int $now): void
{
    $today = remind_today($now);
    foreach ($store['entries'] as $code => $entry) {
        $stale = !($entry['confirmed'] ?? false) && $now - (int)($entry['created'] ?? 0) > REMIND_PENDING_TTL;
        $dates = array_filter((array)($entry['dates'] ?? []), fn($date) => is_string($date) && $date >= $today);
        if ($stale || $dates === []) unset($store['entries'][$code]);
    }
    foreach ($store['rate'] as $key => $times) {
        $times = array_values(array_filter((array)$times, fn($t) => $now - (int)$t < 3600));
        if ($times) $store['rate'][$key] = $times; else unset($store['rate'][$key]);
    }
}

// ---------- email ----------

function remind_send(string $to, string $subject, string $text, ?callable $post = null): bool
{
    // Sender: the site's own address (vintrax.info is authenticated in Brevo); replies go to the owner.
    $own = is_file(REMIND_SENDER) ? (include REMIND_SENDER) : null;
    $owner = is_array($own) ? ($own['alert_to'] ?? null) : null;
    $from = is_array($own) && is_string($own['sender'] ?? null) ? $own['sender'] : $owner;
    $config = is_file(__DIR__ . '/subscribe-config.php') ? (include __DIR__ . '/subscribe-config.php') : null;
    $key = is_array($config) ? ($config['api_key'] ?? null) : null;
    if (!is_string($from) || !is_string($key) || $key === '') return false;
    $message = ['sender' => ['name' => 'VINTRAX', 'email' => $from], 'to' => [['email' => $to]],
        'subject' => $subject, 'textContent' => $text];
    if (is_string($owner) && $owner !== $from) $message['replyTo'] = ['email' => $owner];
    $body = json_encode($message, JSON_UNESCAPED_UNICODE);
    $post ??= function (string $url, array $headers, string $body): int {
        $curl = curl_init($url);
        curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 10]);
        curl_exec($curl);
        $status = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        curl_close($curl);
        return $status;
    };
    $status = $post('https://api.brevo.com/v3/smtp/email', ['accept: application/json', 'content-type: application/json', 'api-key: ' . $key], (string)$body);
    return $status >= 200 && $status < 300;
}

function remind_confirm_email(array $entry, string $code): array
{
    $t = remind_texts($entry['lang']);
    $lines = [sprintf($t['confirmIntro'], $entry['plate'])];
    foreach (REMIND_KINDS as $kind) {
        if (isset($entry['dates'][$kind])) $lines[] = '- ' . $t['kinds'][$kind] . ': ' . sprintf($t['until'], remind_show_date($entry['dates'][$kind]));
    }
    array_push($lines, $t['confirmWhen'], '', $t['confirmLink'], REMIND_SITE . '/api/remind.php?confirm=' . $code, '', $t['confirmIgnore'], '', $t['signature']);
    return ['subject' => sprintf($t['confirmSubject'], $entry['plate']), 'text' => implode("\n", $lines)];
}

function remind_due_email(array $entry, string $code, array $due): array
{
    $t = remind_texts($entry['lang']);
    $lines = [sprintf($t['remindIntro'], $entry['plate'])];
    foreach ($due as $kind => $days) {
        $lines[] = '- ' . sprintf($t['endsOn'], $t['kinds'][$kind], remind_show_date($entry['dates'][$kind]), $t['days']($days));
    }
    array_push($lines, '', $t['checkAgain'], $t['datesNote'], '', sprintf($t['stop'], REMIND_SITE . '/api/remind.php?stop=' . $code), $t['signature']);
    if (count($due) === 1) {
        $kind = array_key_first($due);
        $subject = sprintf($t['remindSubjectOne'], $t['kinds'][$kind], $entry['plate'], $t['days']($due[$kind]));
    } else {
        $subject = sprintf($t['remindSubjectMany'], $entry['plate']);
    }
    return ['subject' => $subject, 'text' => implode("\n", $lines)];
}

// ---------- actions ----------

// Returns [HTTP status, answer]. $send(to, subject, text): bool.
function remind_signup(array $body, string $ip, int $now, callable $send): array
{
    if (trim((string)($body['website'] ?? '')) !== '') return [200, ['ok' => true]];
    if ((int)($body['elapsed'] ?? 0) < 2000) return [400, ['error' => 'too_fast']];
    if (($body['consent'] ?? null) !== true) return [400, ['error' => 'consent_required']];
    $email = trim((string)($body['email'] ?? ''));
    if (strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) return [400, ['error' => 'invalid_email']];
    $plate = remind_plate((string)($body['plate'] ?? ''));
    if ($plate === null) return [400, ['error' => 'invalid_plate']];
    $today = remind_today($now);
    $latest = (new DateTimeImmutable($today . ' UTC'))->modify('+3 years')->format('Y-m-d');
    $dates = [];
    foreach (REMIND_KINDS as $kind) {
        $date = remind_date($body['dates'][$kind] ?? '');
        if ($date !== null && $date > $today && $date <= $latest) $dates[$kind] = $date;
    }
    if ($dates === []) return [400, ['error' => 'no_dates']];
    $lang = ($body['lang'] ?? '') === 'en' ? 'en' : 'bg';
    $code = bin2hex(random_bytes(16));
    $entry = ['email' => $email, 'plate' => $plate, 'lang' => $lang, 'dates' => $dates, 'sent' => [],
        'confirmed' => false, 'created' => $now];
    $ipKey = remind_ip_key($ip);
    $refused = remind_with_store(function (array &$store) use ($entry, $code, $ipKey, $now) {
        remind_tidy($store, $now);
        if (count($store['rate'][$ipKey] ?? []) >= REMIND_IP_LIMIT) return 'too_many';
        $pending = array_filter($store['entries'], fn($e) => !$e['confirmed'] && strcasecmp($e['email'], $entry['email']) === 0);
        if (count($pending) >= REMIND_EMAIL_PENDING_LIMIT) return 'too_many';
        if (count($store['entries']) >= REMIND_MAX_ENTRIES) return 'full';
        $store['rate'][$ipKey][] = $now;
        $store['entries'][$code] = $entry;
        return null;
    });
    if ($refused !== null) return [$refused === 'full' ? 503 : 429, ['error' => $refused]];
    $mail = remind_confirm_email($entry, $code);
    if (!$send($email, $mail['subject'], $mail['text'])) {
        remind_with_store(function (array &$store) use ($code) { unset($store['entries'][$code]); });
        return [502, ['error' => 'send_failed']];
    }
    return [200, ['ok' => true]];
}

// Returns the confirmed entry, or null for an unknown or expired code.
function remind_confirm(string $code, int $now): ?array
{
    if (!preg_match('/^[a-f0-9]{32}$/', $code)) return null;
    return remind_with_store(function (array &$store) use ($code, $now) {
        remind_tidy($store, $now);
        $entry = $store['entries'][$code] ?? null;
        if ($entry === null) return null;
        if (!$entry['confirmed']) {
            // A newer confirmed request replaces older ones for the same email and plate.
            foreach ($store['entries'] as $other => $e) {
                if ($other !== $code && $e['confirmed'] && strcasecmp($e['email'], $entry['email']) === 0 && $e['plate'] === $entry['plate']) unset($store['entries'][$other]);
            }
            $entry['confirmed'] = true;
            $entry['confirmedAt'] = $now;
            $store['entries'][$code] = $entry;
        }
        return $entry;
    });
}

function remind_stop(string $code): ?array
{
    if (!preg_match('/^[a-f0-9]{32}$/', $code)) return null;
    return remind_with_store(function (array &$store) use ($code) {
        $entry = $store['entries'][$code] ?? null;
        unset($store['entries'][$code]);
        return $entry;
    });
}

// Which dates of an entry need an email today: kind => days left. An email covers every offset
// already reached, so a late start (or a missed day) still sends one email, not two.
function remind_due(array $entry, string $today): array
{
    $due = [];
    foreach (REMIND_KINDS as $kind) {
        $date = $entry['dates'][$kind] ?? null;
        if (!is_string($date)) continue;
        $days = remind_days($today, $date);
        if ($days < 0) continue;
        $reached = array_filter(REMIND_OFFSETS, fn($offset) => $days <= $offset && !in_array($offset, $entry['sent'][$kind] ?? [], true));
        if ($reached) $due[$kind] = $days;
    }
    return $due;
}

// Once a day, after 09:00 Sofia time: sends the emails that are due. Returns the number sent, or
// null when it is not time yet or another request is already doing it.
function remind_daily(int $now, callable $send): ?int
{
    $local = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone(REMIND_TZ));
    if ((int)$local->format('G') < REMIND_SEND_FROM_HOUR) return null;
    $today = $local->format('Y-m-d');
    if (trim((string)@file_get_contents(REMIND_DAY)) === $today) return null;
    return remind_with_store(function (array &$store) use ($today, $now, $send) {
        if (trim((string)@file_get_contents(REMIND_DAY)) === $today) return null;
        @file_put_contents(REMIND_DAY, $today);
        remind_tidy($store, $now);
        $sent = 0;
        foreach ($store['entries'] as $code => $entry) {
            if (!$entry['confirmed'] || $sent >= REMIND_MAX_PER_RUN) continue;
            $due = remind_due($entry, $today);
            if ($due === []) continue;
            $mail = remind_due_email($entry, $code, $due);
            if (!$send($entry['email'], $mail['subject'], $mail['text'])) continue;
            $sent++;
            foreach ($due as $kind => $days) {
                foreach (REMIND_OFFSETS as $offset) {
                    if ($days <= $offset && !in_array($offset, $store['entries'][$code]['sent'][$kind] ?? [], true)) $store['entries'][$code]['sent'][$kind][] = $offset;
                }
            }
        }
        return $sent;
    }, false);
}

// ---------- pages ----------

function remind_page(string $lang, string $title, string $text, int $status = 200): void
{
    $t = remind_texts($lang);
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store, private');
    header('X-Robots-Tag: noindex, nofollow');
    $e = fn(string $s) => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    echo '<!DOCTYPE html><html lang="' . $e($lang) . '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<meta name="robots" content="noindex,nofollow"><title>' . $e($title) . ' | VINTRAX</title><style>'
        . 'body{margin:0;background:#F1F5F9;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#0F172A}'
        . '.box{max-width:480px;margin:12vh auto 0;padding:32px 28px;background:#fff;border:1px solid #E2E8F0;border-radius:16px;box-shadow:0 1px 2px rgba(2,6,23,.06)}'
        . '.logo{margin:0 0 20px;font-weight:800;letter-spacing:.02em;color:#0047FF}h1{margin:0 0 10px;font-size:22px;line-height:1.3}'
        . 'p{margin:0;font-size:15px;line-height:1.6;color:#334155}a{display:inline-block;margin-top:22px;padding:12px 18px;border-radius:9px;background:#0047FF;color:#fff;font-weight:700;text-decoration:none}'
        . '</style></head><body><main class="box"><p class="logo">VINTRAX</p><h1>' . $e($title) . '</h1><p>' . $e($text) . '</p>'
        . '<a href="' . $e($t['home']) . '">' . $e($t['pageBack']) . '</a></main></body></html>';
}

function remind_main(): void
{
    header('X-Content-Type-Options: nosniff');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $now = time();
    $mailer = fn(string $to, string $subject, string $text) => remind_send($to, $subject, $text);
    try {
        if ($method === 'GET' && isset($_GET['confirm'])) {
            $entry = remind_confirm((string)$_GET['confirm'], $now);
            $lang = $entry['lang'] ?? 'bg';
            $t = remind_texts($lang);
            if ($entry) remind_page($lang, $t['pageOnTitle'], sprintf($t['pageOn'], $entry['plate']));
            else remind_page($lang, $t['pageBadTitle'], $t['pageBad'], 404);
            return;
        }
        if ($method === 'GET' && isset($_GET['stop'])) {
            $entry = remind_stop((string)$_GET['stop']);
            $lang = $entry['lang'] ?? 'bg';
            $t = remind_texts($lang);
            if ($entry) remind_page($lang, $t['pageStopTitle'], sprintf($t['pageStop'], $entry['plate']));
            else remind_page($lang, $t['pageBadTitle'], $t['pageBad'], 404);
            return;
        }
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        if ($method !== 'POST') { http_response_code(405); echo json_encode(['error' => 'method_not_allowed']); return; }
        $origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
        if ($origin !== '' && !in_array($origin, [REMIND_SITE, 'https://www.vintrax.info'], true)) { http_response_code(403); echo json_encode(['error' => 'forbidden']); return; }
        $raw = file_get_contents('php://input', false, null, 0, 4096);
        $body = json_decode((string)$raw, true);
        if (!is_array($body)) { http_response_code(400); echo json_encode(['error' => 'invalid_request']); return; }
        [$status, $answer] = remind_signup($body, (string)($_SERVER['REMOTE_ADDR'] ?? ''), $now, $mailer);
        http_response_code($status);
        echo json_encode($answer);
    } catch (Throwable $error) {
        if (!headers_sent()) { http_response_code(503); header('Content-Type: application/json; charset=utf-8'); }
        echo json_encode(['error' => 'unavailable']);
    }
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) remind_main();
