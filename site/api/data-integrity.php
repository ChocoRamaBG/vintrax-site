<?php
declare(strict_types=1);

// Pure source adapters: unavailable values stay null; malformed responses fail closed.
function vt_text(mixed $value): ?string
{
    if (!is_string($value) && !is_int($value) && !is_float($value)) return null;
    $text = trim((string)$value);
    return $text === '' || strcasecmp($text, 'Not Applicable') === 0 ? null : $text;
}

function vt_integer(mixed $value): ?int
{
    if ((!is_int($value) && !is_float($value) && !is_string($value)) ||
        !preg_match('/^\d+(?:\.0+)?$/D', (string)$value)) return null;
    $number = (float)$value;
    return is_finite($number) && $number <= 9007199254740991 ? (int)$number : null;
}

function vt_date(mixed $value): ?string
{
    if (!is_string($value) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $value, $m)) return null;
    return checkdate((int)$m[2], (int)$m[3], (int)$m[1]) ? $value : null;
}

function vt_date_label(?string $date): ?string
{
    return $date === null ? null : substr($date, 8, 2) . '.' . substr($date, 5, 2) . '.' . substr($date, 0, 4);
}

function vt_history(mixed $data, string $vin, ?string $today = null): array
{
    if (!is_array($data) || !array_is_list($data)) throw new RuntimeException('invalid_history_response');
    $today ??= (new DateTimeImmutable('today', new DateTimeZone('Europe/Sofia')))->format('Y-m-d');
    $base = ['vin' => $vin, 'source' => 'bg_public_inspections', 'retrievedAt' => gmdate('c'), 'historyLimited' => count($data) >= 100];
    if (!$data) return $base + ['found' => false];
    $inspections = [];
    $datedReadings = [];
    foreach ($data as $row) {
        if (!is_array($row) || !array_key_exists('date', $row) || !array_key_exists('kmCovered', $row)) {
            throw new RuntimeException('invalid_inspection_record');
        }
        if (isset($row['vin']) && strtoupper(trim((string)$row['vin'])) !== $vin) throw new RuntimeException('history_vin_mismatch');
        $date = vt_date($row['date']);
        if ($date !== null && $date > $today) $date = null;
        $nextDate = vt_date($row['nextInspectionDate'] ?? null);
        $km = vt_integer($row['kmCovered']);
        $conclusion = vt_text($row['conclusion'] ?? null);
        $status = match ($conclusion) {
            'IA' => 'approved', 'TA' => 'temporarilyAllowed', 'NA' => 'notAllowed', default => 'unknown',
        };
        $inspections[] = [
            'date' => $date, 'dateLabel' => vt_date_label($date), 'kmCovered' => $km,
            'deltaKm' => null, 'comparisonDate' => null,
            'conclusion' => $conclusion, 'statusText' => $conclusion, 'statusCss' => $status,
            'nextInspectionDate' => $nextDate, 'nextInspectionLabel' => vt_date_label($nextDate),
        ];
        if ($date !== null && $km !== null) $datedReadings[$date][] = $km;
    }
    usort($inspections, fn($a, $b) => strcmp($b['date'] ?? '', $a['date'] ?? ''));
    ksort($datedReadings);
    $previous = null;
    $deltas = [];
    $conflict = false;
    $yearMap = [];
    foreach ($datedReadings as $date => $values) {
        $year = (int)substr($date, 0, 4);
        $yearMap[$year] = max($yearMap[$year] ?? 0, max($values));
        // Date-only records cannot establish the order of conflicting same-day readings.
        if (count(array_unique($values)) > 1) { $conflict = true; continue; }
        $km = $values[0];
        if ($previous !== null) $deltas[$date] = ['deltaKm' => $km - $previous['km'], 'comparisonDate' => $previous['date']];
        $previous = ['date' => $date, 'km' => $km];
    }
    foreach ($inspections as &$inspection) {
        if ($inspection['kmCovered'] !== null && isset($deltas[$inspection['date'] ?? ''])) {
            $inspection = array_replace($inspection, $deltas[$inspection['date']]);
        }
    }
    unset($inspection);
    $decrease = count(array_filter($deltas, fn($d) => $d['deltaKm'] < 0)) > 0;
    $repeated = count(array_filter($deltas, fn($d) => $d['deltaKm'] === 0)) > 0;
    $verdict = $decrease ? 'rolled_back' : ($conflict || $repeated ? 'suspicious' : ($deltas ? 'clean' : 'insufficient_data'));
    krsort($yearMap, SORT_NUMERIC);
    $yearlyData = [];
    foreach ($yearMap as $year => $km) $yearlyData[] = ['year' => $year, 'km' => $km];
    $last = $inspections[0];
    $latestRows = array_values(array_filter($inspections, fn($i) => $i['date'] === $last['date']));
    $latestUnique = count($latestRows) === 1 && $last['date'] !== null;
    $deadline = $latestUnique && in_array($last['conclusion'], ['IA', 'TA'], true) && $last['nextInspectionDate'] !== null &&
        $last['nextInspectionDate'] >= $last['date'] ? $last['nextInspectionDate'] : null;
    $readings = array_values(array_filter(array_column($inspections, 'kmCovered'), fn($km) => $km !== null));
    return $base + [
        'found' => true, 'lastMileage' => $latestUnique ? $last['kmCovered'] : null,
        'lastInspectionDate' => $last['date'], 'lastInspectionLabel' => $last['dateLabel'],
        'nextInspectionDate' => $deadline, 'nextInspectionLabel' => vt_date_label($deadline),
        'techInspValid' => $deadline === null ? null : $deadline >= $today,
        'maxKm' => $readings ? max($readings) : null, 'inspections' => $inspections, 'yearlyData' => $yearlyData,
        'rollbackDetected' => $decrease, 'suspicious' => $conflict || $repeated, 'verdict' => $verdict,
    ];
}

function vt_qualified_fields(array $row, array $fields): ?string
{
    $parts = [];
    foreach ($fields as $field => $label) {
        $value = vt_text($row[$field] ?? null);
        if ($value !== null) $parts[] = $label . ': ' . $value;
    }
    return $parts ? implode('; ', $parts) : null;
}

function vt_vehicle(mixed $data, string $vin): array
{
    if (!is_array($data) || !isset($data['Results']) || !is_array($data['Results']) || count($data['Results']) !== 1) {
        throw new RuntimeException('invalid_decoder_response');
    }
    $row = $data['Results'][0] ?? null;
    if (!is_array($row) || ($row['VIN'] ?? null) !== $vin || !isset($row['ErrorCode']) || !is_string($row['ErrorCode'])) {
        throw new RuntimeException('decoder_vin_mismatch_or_missing_status');
    }
    $base = [
        'vin' => $vin, 'source' => 'nhtsa_vpic', 'retrievedAt' => gmdate('c'),
        'decoderMessage' => vt_text($row['ErrorText'] ?? null),
        'vinParts' => ['wmi' => substr($vin, 0, 3), 'vds' => substr($vin, 3, 6), 'vis' => substr($vin, 9, 8)],
    ];
    // Never use fields from a corrected, ambiguous or error-bearing decode as vehicle facts.
    if (trim($row['ErrorCode']) !== '0' || vt_text($row['SuggestedVIN'] ?? null) !== null) {
        return $base + ['found' => false, 'decodingStatus' => 'not_decoded'];
    }
    $fields = [
        'make' => 'Make', 'model' => 'Model', 'modelYear' => 'ModelYear', 'vehicleType' => 'VehicleType',
        'bodyClass' => 'BodyClass', 'manufacturer' => 'Manufacturer', 'plantCountry' => 'PlantCountry', 'plantCity' => 'PlantCity',
        'engineLiters' => 'DisplacementL', 'engineCylinders' => 'EngineCylinders', 'engineHp' => 'EngineHP', 'engineModel' => 'EngineModel',
        'fuelType' => 'FuelTypePrimary', 'driveType' => 'DriveType', 'transmissionStyle' => 'TransmissionStyle',
        'doors' => 'Doors', 'seats' => 'Seats', 'seatRows' => 'SeatRows', 'brakeSystemType' => 'BrakeSystemType',
        'steeringLocation' => 'SteeringLocation', 'series' => 'Series', 'trim' => 'Trim', 'abs' => 'ABS', 'esc' => 'ESC',
        'tpms' => 'TPMS', 'tractionControl' => 'TractionControl',
    ];
    $result = [];
    foreach ($fields as $key => $field) $result[$key] = vt_text($row[$field] ?? null);
    $result['plantLabel'] = implode(', ', array_filter([$result['plantCity'], $result['plantCountry']])) ?: null;
    $result['airbagsLabel'] = vt_qualified_fields($row, [
        'AirBagLocFront' => 'Front', 'AirBagLocSide' => 'Side', 'AirBagLocCurtain' => 'Curtain',
        'AirBagLocKnee' => 'Knee', 'AirBagLocSeatCushion' => 'Seat cushion',
    ]);
    $result['airbagsLabelEn'] = $result['airbagsLabel'];
    $result['driverAssistLabel'] = vt_qualified_fields($row, [
        'BlindSpotMon' => 'Blind spot monitoring', 'LaneDepartureWarning' => 'Lane departure warning',
        'LaneKeepSystem' => 'Lane keeping', 'ForwardCollisionWarning' => 'Forward collision warning',
        'AdaptiveCruiseControl' => 'Adaptive cruise control', 'RearCrossTrafficAlert' => 'Rear cross traffic alert',
        'ParkAssist' => 'Park assist', 'TractionControl' => 'Traction control',
    ]);
    return $base + $result + ['found' => (bool)($result['make'] || $result['model']), 'decodingStatus' => 'decoded'];
}

function vt_wmi_code(string $vin): string
{
    if (!preg_match('/^[A-HJ-NPR-Z0-9]{17}$/', $vin)) throw new RuntimeException('invalid_vin');
    // Low-volume identifiers also use VIN positions 12-14.
    return substr($vin, 0, 3) . ($vin[2] === '9' ? substr($vin, 11, 3) : '');
}

function vt_wmi(mixed $data, string $code): array
{
    if (!is_array($data) || ($data['SearchCriteria'] ?? null) !== 'WMI:' . $code ||
        !isset($data['Results']) || !is_array($data['Results']) || !array_is_list($data['Results']) ||
        !is_int($data['Count'] ?? null) || $data['Count'] !== count($data['Results'])) {
        throw new RuntimeException('invalid_wmi_response');
    }
    $base = ['code' => $code, 'source' => 'nhtsa_vpic_wmi', 'retrievedAt' => gmdate('c')];
    if ($data['Count'] === 0) return $base + ['status' => 'not_found'];
    if ($data['Count'] !== 1) return $base + ['status' => 'ambiguous'];
    $row = $data['Results'][0];
    if (!is_array($row) || !vt_text($row['ManufacturerName'] ?? null)) throw new RuntimeException('invalid_wmi_manufacturer');
    return $base + [
        'status' => 'found', 'make' => vt_text($row['Make'] ?? null),
        'manufacturer' => vt_text($row['ManufacturerName']),
    ];
}

function vt_boolean(mixed $value): ?bool
{
    return match ($value) { true, 'true' => true, false, 'false' => false, default => null };
}

function vt_recalls(mixed $data, string $make, string $model, string $year): array
{
    if (!is_array($data) || !isset($data['results']) || !is_array($data['results']) || !array_is_list($data['results']) ||
        !array_key_exists('Count', $data) || vt_integer($data['Count']) !== count($data['results'])) {
        throw new RuntimeException('invalid_recall_response');
    }
    $recalls = [];
    foreach ($data['results'] as $row) {
        if (!is_array($row) || !vt_text($row['NHTSACampaignNumber'] ?? null) ||
            strcasecmp(vt_text($row['Make'] ?? null) ?? '', $make) !== 0 ||
            strcasecmp(vt_text($row['Model'] ?? null) ?? '', $model) !== 0 || vt_text($row['ModelYear'] ?? null) !== $year) {
            throw new RuntimeException('recall_vehicle_mismatch');
        }
        $item = [];
        foreach (['campaignNumber' => 'NHTSACampaignNumber', 'component' => 'Component', 'reportReceivedDate' => 'ReportReceivedDate',
            'manufacturer' => 'Manufacturer', 'summary' => 'Summary', 'consequence' => 'Consequence', 'remedy' => 'Remedy', 'notes' => 'Notes'] as $key => $field) {
            $item[$key] = vt_text($row[$field] ?? null);
        }
        $recalls[] = $item + [
            'parkIt' => vt_boolean($row['parkIt'] ?? null), 'parkOutside' => vt_boolean($row['parkOutSide'] ?? null),
            'overTheAirUpdate' => vt_boolean($row['overTheAirUpdate'] ?? null),
        ];
    }
    return ['status' => 'checked', 'source' => 'nhtsa_recalls', 'scope' => 'model_year', 'retrievedAt' => gmdate('c'),
        'make' => $make, 'model' => $model, 'modelYear' => $year, 'count' => count($recalls), 'recalls' => $recalls];
}
