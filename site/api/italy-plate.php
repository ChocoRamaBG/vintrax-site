<?php
declare(strict_types=1);

// The visitor must answer the source CAPTCHA. Never solve it or accept a client-supplied guid.
function plate_italy_challenge(?callable $http = null): array
{
    $http ??= 'plate_http';
    $data = plate_json_response($http('https://www.ilportaledellautomobilista.it/interrogazionistoricorevisioni/noauth/captcha/generate', [], ''));
    $id = $data['id'] ?? null;
    $image = $data['image'] ?? null;
    if (!is_string($id) || !preg_match('/^[a-zA-Z0-9_-]{1,128}$/D', $id)
        || !is_string($image) || strlen($image) > 200000) throw new RuntimeException('invalid_captcha');
    $bytes = base64_decode($image, true);
    if ($bytes === false || !str_starts_with($bytes, "\x89PNG\r\n\x1a\n")) throw new RuntimeException('invalid_captcha');
    return ['status' => 'verification_required', 'captcha' => ['id' => $id, 'image' => 'data:image/png;base64,' . base64_encode($bytes)]];
}

function plate_italy_request_valid(string $plate, array $input): bool
{
    $type = $input['vehicleType'] ?? null;
    if (!in_array($type, ['A', 'M', 'C', 'R'], true)) return false;
    if (!preg_match($type === 'C' ? '/^[A-Z0-9]{6,8}$/D' : '/^[A-Z0-9]{7,8}$/D', $plate)) return false;
    if (!array_key_exists('captcha', $input)) return true;
    $captcha = $input['captcha'];
    return is_array($captcha) && is_string($captcha['id'] ?? null) && is_string($captcha['answer'] ?? null)
        && preg_match('/^[a-zA-Z0-9_-]{1,128}$/D', $captcha['id']) === 1
        && preg_match('/^[a-zA-Z0-9]{1,32}$/D', $captcha['answer']) === 1;
}

function plate_lookup_italy(string $plate, array $input, ?callable $http = null): array
{
    if (!plate_italy_request_valid($plate, $input)) throw new InvalidArgumentException('invalid_request');
    $http ??= 'plate_http';
    if (!isset($input['captcha'])) return plate_italy_challenge($http);
    $response = $http('https://www.ilportaledellautomobilista.it/interrogazionistoricorevisioni/noauth/captcha/verify',
        ['Content-Type: application/json'], json_encode(['id' => $input['captcha']['id'], 'text' => $input['captcha']['answer']]));
    // Rejected/expired verification is not a negative vehicle-history result.
    if (in_array($response['status'], [400, 401, 403], true)) {
        return plate_italy_challenge($http) + ['verificationRejected' => true];
    }
    $verification = plate_json_response($response);
    $guid = $verification['guid'] ?? null;
    if (!is_string($guid) || !preg_match('/^[a-zA-Z0-9_-]{1,128}$/D', $guid)) throw new RuntimeException('invalid_verification');
    $response = $http('https://www.ilportaledellautomobilista.it/interrogazionistoricorevisioni/api/v1/storicorevisioni/' . $input['vehicleType'] . '/' . rawurlencode($plate), ['guid: ' . $guid]);
    $data = plate_json_response($response);
    if (($data['codice'] ?? null) === '200' && !is_array(json_decode($response['body'])->informations ?? null)) throw new RuntimeException('invalid_italy_records');
    return plate_italy_result($data, $plate);
}

function plate_italy_result(array $data, string $plate, ?string $today = null): array
{
    $code = $data['codice'] ?? null;
    $base = ['source' => 'it_public_inspections', 'coverageFrom' => '2018-06-01'];
    if (in_array($code, ['496', '497', '498'], true)) return $base + ['status' => 'not_found'];
    if ($code === '499') return $base + ['status' => 'no_inspections'];
    if ($code !== '200') throw new RuntimeException('unrecognised_italy_response');
    $records = $data['informations'] ?? null;
    if (!is_array($records) || !array_is_list($records) || count($records) > 200) throw new RuntimeException('invalid_italy_records');
    if ($records === []) return $base + ['status' => 'no_inspections'];
    $today ??= (new DateTimeImmutable('today', new DateTimeZone('Europe/Rome')))->format('Y-m-d');
    $inspections = [];
    $matched = false;
    foreach ($records as $row) {
        if (!is_array($row) || !array_key_exists('datRvs', $row) || !array_key_exists('flgEsiRvsVei', $row)) throw new RuntimeException('invalid_italy_record');
        $recordPlate = is_string($row['plate'] ?? null) ? strtoupper(trim($row['plate'])) : null;
        if ($recordPlate === null || !preg_match('/^[A-Z0-9]{6,8}$/D', $recordPlate)) throw new RuntimeException('invalid_italy_plate');
        $matched = $matched || $recordPlate === $plate;
        $date = plate_italy_date($row['datRvs']);
        if ($date !== null && ($date < '2018-06-01' || $date > $today)) $date = null;
        // Like the portal's page: the total, or the reading at inspection when the total is empty or 0.
        $total = plate_italy_km($row['numKmlTotVei'] ?? null);
        $km = $total ?: plate_italy_km($row['numKmiPcsRvs'] ?? null);
        $inspections[] = [
            'date' => $date, 'dateLabel' => vt_date_label($date), 'kmCovered' => $km,
            'plateAtInspection' => $recordPlate,
            'resultCode' => match ($row['flgEsiRvsVei']) { 'P', 'R', 'S' => $row['flgEsiRvsVei'], default => null },
            'statusCss' => match ($row['flgEsiRvsVei']) { 'P' => 'approved', 'R', 'S' => 'notAllowed', default => 'unknown' },
        ];
    }
    // Historical plates can differ; require at least one row matching the searched plate.
    if (!$matched) throw new RuntimeException('registration_mismatch');
    usort($inspections, fn($a, $b) => strcmp($b['date'] ?? '', $a['date'] ?? ''));
    return $base + ['status' => 'found', 'vehicle' => new stdClass()] + plate_italy_summary($inspections);
}

// The portal pads plates to 8 characters ("GG288XZ "), may send dates as ISO text, dd/mm/yyyy
// or a timestamp, and kilometres as numbers or text with decimals. Read them as its own page does.
function plate_italy_date(mixed $value): ?string
{
    $rome = new DateTimeZone('Europe/Rome');
    if (is_string($value)) {
        $value = trim($value);
        if (preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/', $value) && preg_match('/(?:Z|[+-]\d{2}:?\d{2})$/D', $value)) {
            try { return (new DateTimeImmutable($value))->setTimezone($rome)->format('Y-m-d'); } catch (Throwable $e) { return null; }
        }
        $date = plate_date($value);
        if ($date !== null) return $date;
        if (preg_match('/^(\d{2})\/(\d{2})\/(\d{4})$/D', $value, $m)) return checkdate((int)$m[2], (int)$m[1], (int)$m[3]) ? "$m[3]-$m[2]-$m[1]" : null;
        if (!ctype_digit($value)) return null;
        $value = (int)$value;
    }
    if (!is_int($value) && !is_float($value)) return null;
    $seconds = $value > 100000000000 ? intdiv((int)$value, 1000) : (int)$value;
    if ($seconds <= 0) return null;
    return (new DateTimeImmutable('@' . $seconds))->setTimezone($rome)->format('Y-m-d');
}

function plate_italy_km(mixed $value): ?int
{
    if (is_string($value)) $value = trim($value);
    if ((!is_int($value) && !is_float($value) && !is_string($value)) || $value === '' || !is_numeric($value)) return null;
    $number = (float)$value;
    return is_finite($number) && $number >= 0 && $number < 10000000 ? (int)round($number) : null;
}

// The same summary as the Bulgarian VIN report (vt_history): differences between readings,
// verdict, yearly maxima and latest mileage, so the site shows both with the same components.
// Outcomes: P regolare = approved, R ripetere (re-inspection due) = temporarily allowed,
// S sospendere = not allowed. The Italian register gives no next-inspection date.
function plate_italy_summary(array $inspections): array
{
    $rows = array_map(fn(array $i): array => [
        'date' => $i['date'], 'kmCovered' => $i['kmCovered'],
        'conclusion' => match ($i['resultCode']) { 'P' => 'IA', 'R' => 'TA', 'S' => 'NA', default => null },
    ], $inspections);
    $history = vt_history($rows, '');
    $merged = [];
    foreach ($history['inspections'] as $n => $row) {
        $merged[] = $row + ['plateAtInspection' => $inspections[$n]['plateAtInspection'], 'resultCode' => $inspections[$n]['resultCode']];
    }
    $keep = array_flip(['retrievedAt', 'lastMileage', 'lastInspectionDate', 'lastInspectionLabel', 'maxKm', 'yearlyData',
        'rollbackDetected', 'suspicious', 'verdict']);
    return array_intersect_key($history, $keep) + ['inspections' => $merged, 'nextInspectionDate' => null,
        'nextInspectionLabel' => null, 'techInspValid' => null, 'historyLimited' => false];
}
