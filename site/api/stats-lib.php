<?php
declare(strict_types=1);

// Anonymous statistics for the /statistika/ page (2026-12-27). The check endpoints add one count
// per answered check: the make (from the VIN's first 3 characters, the same table as the site's
// app), the mileage verdict and band; the plate's region letters, ГО and vignette status; the ГТП
// status and ECO group. Never the VIN, the plate, an IP address or anything about the visitor.
// Totals per month in api/private/stats.json; stats-page.php builds the page from them daily.
// A failure here never affects the check itself.

const VX_STATS_FILE = __DIR__ . '/private/stats.json';
const VX_STATS_LOCK = __DIR__ . '/private/stats.lock';
const VX_STATS_TZ = 'Europe/Sofia';
const VX_WMI_MAKES = [
    'WVW' => 'Volkswagen', 'WV1' => 'Volkswagen', 'WV2' => 'Volkswagen', 'WVG' => 'Volkswagen', '1VW' => 'Volkswagen',
    '3VW' => 'Volkswagen', '9BW' => 'Volkswagen', 'AAV' => 'Volkswagen', 'WAU' => 'Audi', 'WA1' => 'Audi',
    'TRU' => 'Audi', 'WUA' => 'Audi', 'TMB' => 'Skoda', 'VSS' => 'SEAT', 'VSK' => 'Nissan',
    'WP0' => 'Porsche', 'WP1' => 'Porsche', 'WBA' => 'BMW', 'WBS' => 'BMW', 'WBY' => 'BMW',
    'WBX' => 'BMW', '5UX' => 'BMW', '5YM' => 'BMW', 'WMW' => 'MINI', 'WDB' => 'Mercedes-Benz',
    'WDC' => 'Mercedes-Benz', 'WDD' => 'Mercedes-Benz', 'WDF' => 'Mercedes-Benz', 'W1K' => 'Mercedes-Benz', 'W1N' => 'Mercedes-Benz',
    'W1V' => 'Mercedes-Benz', 'WME' => 'Smart', 'W0L' => 'Opel', 'W0V' => 'Opel', 'VSX' => 'Opel',
    'WF0' => 'Ford', 'NM0' => 'Ford', '1FA' => 'Ford', '1FM' => 'Ford', 'VF1' => 'Renault',
    'UU1' => 'Dacia', 'VF3' => 'Peugeot', 'VR3' => 'Peugeot', 'VF7' => 'Citroen', 'VR7' => 'Citroen',
    'VR1' => 'DS', 'ZFA' => 'Fiat', 'ZAR' => 'Alfa Romeo', 'ZLA' => 'Lancia', 'ZAM' => 'Maserati',
    'ZCF' => 'Iveco', 'JTD' => 'Toyota', 'JTE' => 'Toyota', 'JTM' => 'Toyota', 'NMT' => 'Toyota',
    'SB1' => 'Toyota', 'JTJ' => 'Lexus', 'JTH' => 'Lexus', 'JN1' => 'Nissan', 'JN8' => 'Nissan',
    'SJN' => 'Nissan', 'JMZ' => 'Mazda', 'JM1' => 'Mazda', 'JHM' => 'Honda', 'SHH' => 'Honda',
    'JMB' => 'Mitsubishi', 'MMC' => 'Mitsubishi', 'JSA' => 'Suzuki', 'TSM' => 'Suzuki', 'JF1' => 'Subaru',
    'JF2' => 'Subaru', 'KMH' => 'Hyundai', 'TMA' => 'Hyundai', 'KNA' => 'Kia', 'KND' => 'Kia',
    'U5Y' => 'Kia', 'KPT' => 'SsangYong', 'YV1' => 'Volvo', 'YV4' => 'Volvo', 'LYV' => 'Volvo',
    'SAL' => 'Land Rover', 'SAJ' => 'Jaguar', '5YJ' => 'Tesla', 'LRW' => 'Tesla', 'XP7' => 'Tesla',
    '1G1' => 'Chevrolet', 'KL1' => 'Chevrolet', '1C4' => 'Jeep', '1J4' => 'Jeep', 'ZAC' => 'Jeep',
    'LGW' => 'Great Wall', 'LSJ' => 'MG', 'SHS' => 'Honda', 'VNK' => 'Toyota', '2FM' => 'Ford',
    '1J8' => 'Jeep', '5TD' => 'Toyota', 'JT1' => 'Toyota', 'XTA' => 'Lada', '1G0' => 'Opel',
    '5NM' => 'Hyundai', '5NP' => 'Hyundai', 'JM6' => 'Mazda', 'KNE' => 'Kia', 'LUC' => 'Honda',
    'NLH' => 'Hyundai', 'VXK' => 'Opel', '1FT' => 'Ford', '1HG' => 'Honda', '1V2' => 'Volkswagen',
    '1YV' => 'Mazda', '2HK' => 'Honda', '2T3' => 'Toyota', '3GN' => 'Chevrolet', '3MD' => 'Mazda',
    '4JG' => 'Mercedes-Benz', '4T1' => 'Toyota', '5XX' => 'Kia', '5XY' => 'Kia / Hyundai', '7SA' => 'Tesla',
    'AHT' => 'Toyota', 'JKA' => 'Kawasaki', 'JM3' => 'Mazda', 'JS1' => 'Suzuki', 'JYA' => 'Yamaha',
    'KLA' => 'Daewoo / Chevrolet', 'LC0' => 'BYD', 'LCE' => 'CFMOTO', 'MAL' => 'Hyundai', 'SN1' => 'Polaris',
    'VG5' => 'Yamaha', 'ZDM' => 'Ducati', 'ZN6' => 'Maserati', 'VF6' => 'Renault Trucks', 'WMA' => 'MAN',
    'YS3' => 'Saab', 'VSE' => 'Suzuki', 'VWV' => 'Volkswagen', 'ZFF' => 'Ferrari', 'ZHW' => 'Lamborghini',
    'SCB' => 'Bentley', 'SCF' => 'Aston Martin', 'WAP' => 'BMW', 'NM4' => 'Fiat', 'XMC' => 'Mitsubishi',
    'U6Y' => 'Kia', 'VS6' => 'Ford', 'VS7' => 'Citroen', 'VS5' => 'Renault', 'VS8' => 'Peugeot',
    '1N4' => 'Nissan', '3N1' => 'Nissan', '5N1' => 'Nissan', '4S3' => 'Subaru', '4S4' => 'Subaru',
    '2HG' => 'Honda', '19X' => 'Honda', '5FN' => 'Honda', '5J6' => 'Honda', 'JH4' => 'Acura',
    '2T1' => 'Toyota', '4T3' => 'Toyota', '5TF' => 'Toyota', 'JTN' => 'Toyota', 'JTK' => 'Toyota',
    '2C3' => 'Chrysler / Dodge', '2C4' => 'Chrysler / Dodge / Jeep', '1C3' => 'Chrysler / Dodge', '1C6' => 'Ram', '3C4' => 'Chrysler / Dodge / Jeep',
    '1D7' => 'Dodge', '1G4' => 'Buick', '1G6' => 'Cadillac', '1GC' => 'Chevrolet', '2G1' => 'Chevrolet',
    '3G1' => 'Chevrolet', 'KL4' => 'Buick', 'KNM' => 'Nissan', 'LVS' => 'Ford', 'LBV' => 'BMW',
    'LE4' => 'Mercedes-Benz', 'LPS' => 'Polestar', 'L6T' => 'Zeekr', 'LGX' => 'BYD', 'SAD' => 'Jaguar',
    'SCA' => 'Rolls-Royce', 'YV2' => 'Volvo', 'WDA' => 'Mercedes-Benz', 'SJK' => 'Nissan', 'JS2' => 'Suzuki',
    'JS3' => 'Suzuki', 'KMF' => 'Hyundai', 'VSA' => 'Mercedes-Benz', 'X7L' => 'Renault', 'MMB' => 'Mitsubishi',
    'MMA' => 'Mitsubishi',
];

function vx_stats_make(string $vin): string
{
    return VX_WMI_MAKES[strtoupper(substr($vin, 0, 3))] ?? 'Unrecognized';
}

function vx_stats_band(mixed $km): ?string
{
    if (!is_int($km) && !is_float($km) && !(is_string($km) && is_numeric($km))) return null;
    $km = (float)$km;
    if ($km < 0) return null;
    return $km < 50000 ? 'under_50k' : ($km < 100000 ? '50k_100k' : ($km < 150000 ? '100k_150k'
        : ($km < 200000 ? '150k_200k' : ($km < 300000 ? '200k_300k' : 'over_300k'))));
}

function vx_stats_key(mixed $value): ?string
{
    if (!is_string($value) && !is_int($value)) return null;
    $value = trim((string)$value);
    if ($value === '' || mb_strlen($value) > 40 || !preg_match('/^[\p{L}\p{N} _.\/&-]+$/u', $value)) return null;
    return $value;
}

// $values: field => value, or field => [outer, inner] for a two-level count (e.g. make → verdict).
function vx_stats_add(string $kind, array $values, ?int $now = null): void
{
    try {
        $now ??= time();
        $local = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone(VX_STATS_TZ));
        $lock = @fopen(VX_STATS_LOCK, 'c');
        if (!$lock) return;
        if (!flock($lock, LOCK_EX)) { fclose($lock); return; }
        try {
            $raw = @file_get_contents(VX_STATS_FILE);
            $store = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
            $store['since'] ??= $local->format('Y-m-d');
            $month = $local->format('Y-m');
            $node = $store['months'][$month][$kind] ?? [];
            $node['n'] = ($node['n'] ?? 0) + 1;
            foreach ($values as $field => $value) {
                if (is_array($value)) {
                    $outer = vx_stats_key($value[0] ?? null);
                    $inner = vx_stats_key($value[1] ?? null);
                    if ($outer !== null && $inner !== null) $node[$field][$outer][$inner] = ($node[$field][$outer][$inner] ?? 0) + 1;
                    continue;
                }
                $key = vx_stats_key($value);
                if ($key !== null) $node[$field][$key] = ($node[$field][$key] ?? 0) + 1;
            }
            $store['months'][$month][$kind] = $node;
            $store['updated'] = $local->format('c');
            if (@file_put_contents(VX_STATS_FILE . '.tmp', json_encode($store, JSON_UNESCAPED_UNICODE)) !== false) {
                @rename(VX_STATS_FILE . '.tmp', VX_STATS_FILE);
            }
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    } catch (Throwable $error) {
        // statistics must never break a check
    }
}

// check-vin.php: one answered VIN history.
function vx_stats_vin(string $vin, array $history, ?int $now = null): void
{
    $found = ($history['found'] ?? false) === true;
    $verdict = $found ? (string)($history['verdict'] ?? 'unknown') : 'not_found';
    $make = vx_stats_make($vin);
    vx_stats_add('vin', [
        'outcome' => $found ? 'found' : 'not_found',
        'verdict' => $verdict,
        'km' => $found ? vx_stats_band($history['lastMileage'] ?? null) : null,
        'make' => $make,
        'make_verdict' => [$make, $verdict],
    ], $now);
}

// check-plate.php: one answered Bulgarian plate check (ГО and vignette).
function vx_stats_plate(string $plate, array $result, ?int $now = null): void
{
    $region = preg_match('/^([A-Z]{1,2})\d{4}[A-Z]{1,2}$/', $plate, $m) ? $m[1] : 'other';
    vx_stats_add('plate', [
        'region' => $region,
        'insurance' => $result['checks']['insurance']['status'] ?? null,
        'vignette' => $result['checks']['vignette']['status'] ?? null,
    ], $now);
}

// check-plate.php (source rta): one answered ИААА inspection check.
function vx_stats_gtp(array $result, ?int $now = null): void
{
    $status = $result['status'] ?? null;
    if ($status === 'not_found') { vx_stats_add('gtp', ['status' => 'not_found'], $now); return; }
    if ($status !== 'found' || !is_array($result['inspection'] ?? null)) return;
    $inspection = $result['inspection'];
    $valid = $inspection['valid'] ?? null;
    $eco = $inspection['ecoGroup'] ?? null;
    vx_stats_add('gtp', [
        'status' => $valid === true ? 'valid' : ($valid === false ? 'expired' : 'unknown'),
        'eco' => is_string($eco) && preg_match('/^[0-9]$/', trim($eco)) ? trim($eco) : 'none',
    ], $now);
}
