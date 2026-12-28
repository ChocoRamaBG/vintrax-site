<?php
declare(strict_types=1);

// Builds /statistika/ and /en/statistics/ (2026-12-27) from the anonymous totals in
// api/private/stats.json (stats-lib.php) plus a starting set from Google Analytics for
// 15–26 Dec 2026 (data/stats-seed.json). Header, footer and styles are taken from the current
// "About" pages, so the pages always match the site; the React app is left out, because it
// does not know these routes. Runs once a day from api/health.php.

require_once __DIR__ . '/stats-lib.php';

const VX_STATS_SEED = __DIR__ . '/../data/stats-seed.json';
const VX_STATS_DAY = __DIR__ . '/private/stats-day.txt';
const VX_STATS_MIN_VIN = 100;
const VX_STATS_MIN_MAKE = 30;
const VX_STATS_PAGES = [
    'bg' => ['template' => 'za-saita/index.html', 'out' => 'statistika/index.html', 'path' => '/statistika/'],
    'en' => ['template' => 'en/about/index.html', 'out' => 'en/statistics/index.html', 'path' => '/en/statistics/'],
];
const VX_REGIONS = [
    'A' => ['Бургас', 'Burgas'], 'B' => ['Варна', 'Varna'], 'BH' => ['Видин', 'Vidin'], 'BP' => ['Враца', 'Vratsa'],
    'BT' => ['Велико Търново', 'Veliko Tarnovo'], 'E' => ['Благоевград', 'Blagoevgrad'], 'EB' => ['Габрово', 'Gabrovo'],
    'EH' => ['Плевен', 'Pleven'], 'H' => ['Шумен', 'Shumen'], 'K' => ['Кърджали', 'Kardzhali'], 'KH' => ['Кюстендил', 'Kyustendil'],
    'M' => ['Монтана', 'Montana'], 'OB' => ['Ловеч', 'Lovech'], 'P' => ['Русе', 'Ruse'], 'PA' => ['Пазарджик', 'Pazardzhik'],
    'PB' => ['Пловдив', 'Plovdiv'], 'PK' => ['Перник', 'Pernik'], 'PP' => ['Разград', 'Razgrad'],
    'C' => ['София (град)', 'Sofia (city)'], 'CA' => ['София (град)', 'Sofia (city)'], 'CB' => ['София (град)', 'Sofia (city)'],
    'CH' => ['Сливен', 'Sliven'], 'CM' => ['Смолян', 'Smolyan'], 'CO' => ['София (област)', 'Sofia (province)'],
    'CC' => ['Силистра', 'Silistra'], 'CT' => ['Стара Загора', 'Stara Zagora'], 'T' => ['Търговище', 'Targovishte'],
    'TX' => ['Добрич', 'Dobrich'], 'X' => ['Хасково', 'Haskovo'], 'Y' => ['Ямбол', 'Yambol'],
];

function vx_st_texts(string $lang): array
{
    if ($lang === 'en') return [
        'title' => 'Used car check statistics for Bulgaria | VINTRAX',
        'description' => 'Which cars buyers in Bulgaria check most, how many have active liability insurance, a vignette and a valid inspection, and where they are registered. Updated daily, no personal data.',
        'eyebrow' => 'Statistics', 'crumb' => 'Statistics',
        'h1' => 'Which cars buyers in Bulgaria check: statistics',
        'lead' => 'Totals from the checks on VINTRAX: the most checked makes, the share of cars with active liability insurance (GO), a vignette and a valid technical inspection, and the regions they are registered in. No VINs, plates or personal data. Updated every day.',
        'updated' => 'Updated %s · period %s – %s',
        'kpiChecks' => 'checks counted', 'kpiVignette' => 'with an active vignette', 'kpiGo' => 'with active GO insurance',
        'kpiGtp' => 'with a valid inspection', 'kpiNoData' => 'VINs with no Bulgarian inspection records',
        'makesH' => 'Most checked makes',
        'makesP' => 'Share of VIN checks by make, from the manufacturer code in the first three characters of the VIN. %s of the VINs had a code we do not recognise yet; they are left out of the list.',
        'mileageH' => 'Recorded mileage',
        'mileageP' => 'Of the VIN checks with Bulgarian inspection records: what the comparison of the recorded readings found. A drop between two inspections is a warning sign, not proof: it can also be a typing error in the register.',
        'mileagePending' => 'We count these results anonymously from %s. This section appears once at least %d checks with records are counted.',
        'verdicts' => ['clean' => 'No drop between readings', 'suspicious' => 'Inconsistent readings', 'rolled_back' => 'Mileage dropped between inspections', 'insufficient_data' => 'Too few readings to compare'],
        'kmH' => 'Last recorded mileage',
        'km' => ['under_50k' => 'under 50,000 km', '50k_100k' => '50,000–100,000 km', '100k_150k' => '100,000–150,000 km', '150k_200k' => '150,000–200,000 km', '200k_300k' => '200,000–300,000 km', 'over_300k' => 'over 300,000 km'],
        'byMakeH' => 'Warning signs by make',
        'byMakeP' => 'Share of checks with a drop or inconsistent readings, for makes with at least %d checks with records.',
        'regionsH' => 'Plate checks by region',
        'regionsP' => 'Bulgarian plate checks by the region letters of the plate.',
        'other' => 'Other', 'unknownRegion' => 'Unknown code',
        'regionsRest' => 'The other %d regions and plates in another format: %s of the checks.',
        'goSub' => 'Liability insurance (GO)', 'vigSub' => 'Vignette',
        'goH' => 'Liability insurance (GO) and vignette',
        'goP' => 'From the plate checks that got an answer. The Guarantee Fund does not always answer, so the GO share is based on fewer checks.',
        'go' => ['active' => 'Active GO', 'not_confirmed' => 'No active GO found'],
        'vig' => ['active' => 'Active vignette', 'not_started' => 'Vignette not started yet', 'not_found' => 'No vignette', 'expired' => 'Expired vignette', 'exempt' => 'Exempt from the vignette'],
        'gtpH' => 'Technical inspection and ECO group',
        'gtpP' => 'From the inspection checks in the register of the Road Transport Administration (IAAA).',
        'gtp' => ['valid' => 'Valid inspection', 'expired' => 'Expired inspection'],
        'ecoH' => 'ECO group', 'eco' => 'Group %s', 'ecoNone' => 'No ECO group',
        'howH' => 'How the numbers are collected',
        'howP1' => 'From 27 Dec 2026 the VINTRAX server counts every answered check anonymously: the make by the VIN code, the result of the mileage comparison, the region letters of the plate and the status of the insurance, vignette and inspection. The VIN, the plate and anything about the visitor are not stored.',
        'howP2' => 'The figures for 15–26 Dec 2026 come from Google Analytics and cover only visitors who accepted analytics cookies. Percentages are rounded. These are statistics of checks on the site, not official statistics of the car fleet: popular cars are checked more often, and a car can be checked more than once.',
        'cta' => 'Check a car for free', 'ctaVin' => 'Check by VIN', 'ctaPlate' => 'Check by plate',
        'checks' => '%s checks', 'goBase' => 'Based on %s answers about GO and %s about the vignette.',
        'datasetName' => 'VINTRAX used car check statistics (Bulgaria)',
        'locale' => 'en_GB',
    ];
    return [
        'title' => 'Статистика на проверките на коли в България | VINTRAX',
        'description' => 'Кои коли проверяват купувачите в България, колко са с активна гражданска отговорност, винетка и валиден технически преглед и от кои области са. Обновява се всеки ден, без лични данни.',
        'eyebrow' => 'Статистика', 'crumb' => 'Статистика',
        'h1' => 'Какви коли проверяват купувачите в България: статистика',
        'lead' => 'Обобщени данни от проверките във VINTRAX: най-проверяваните марки, делът на колите с активна гражданска отговорност, винетка и валиден технически преглед и областите, в които са регистрирани. Без VIN, номера или лични данни. Обновява се всеки ден.',
        'updated' => 'Обновено на %s · период %s – %s',
        'kpiChecks' => 'отчетени проверки', 'kpiVignette' => 'с активна винетка', 'kpiGo' => 'с активна гражданска отговорност',
        'kpiGtp' => 'с валиден технически преглед', 'kpiNoData' => 'VIN без записи от прегледи в България',
        'makesH' => 'Най-проверявани марки',
        'makesP' => 'Дял от проверките по VIN според марката, определена по кода на производителя в първите три символа на VIN. %s от номерата са с код, който още не разпознаваме; те не са в списъка.',
        'mileageH' => 'Записан пробег',
        'mileageP' => 'От проверките по VIN със записи от технически прегледи в България: какво показва сравнението на записаните показания. Спадът между два прегледа е сигнал за проверка, а не доказателство: може да е и грешно въведено показание.',
        'mileagePending' => 'Отчитаме тези резултати анонимно от %s. Секцията ще се появи, когато се натрупат поне %d проверки със записи.',
        'verdicts' => ['clean' => 'Без спад между показанията', 'suspicious' => 'Несъответстващи показания', 'rolled_back' => 'Спад на пробега между прегледи', 'insufficient_data' => 'Твърде малко показания за сравнение'],
        'kmH' => 'Последен записан пробег',
        'km' => ['under_50k' => 'под 50 000 км', '50k_100k' => '50 000 – 100 000 км', '100k_150k' => '100 000 – 150 000 км', '150k_200k' => '150 000 – 200 000 км', '200k_300k' => '200 000 – 300 000 км', 'over_300k' => 'над 300 000 км'],
        'byMakeH' => 'Сигнали по марки',
        'byMakeP' => 'Дял на проверките със спад или несъответстващи показания, за марки с поне %d проверки със записи.',
        'regionsH' => 'Проверки по регистрационен номер по области',
        'regionsP' => 'Проверки на български номера според буквите на областта в номера.',
        'other' => 'Други', 'unknownRegion' => 'Неизвестен код',
        'regionsRest' => 'Останалите %d области и номерата в друг формат: %s от проверките.',
        'goSub' => 'Гражданска отговорност', 'vigSub' => 'Винетка',
        'goH' => 'Гражданска отговорност и винетка',
        'goP' => 'От проверките по номер, за които има отговор. Гаранционният фонд не винаги отговаря, затова делът за гражданската отговорност се основава на по-малко проверки.',
        'go' => ['active' => 'Активна ГО', 'not_confirmed' => 'Не е намерена активна ГО'],
        'vig' => ['active' => 'Активна винетка', 'not_started' => 'Винетка, която още не е започнала', 'not_found' => 'Без винетка', 'expired' => 'Изтекла винетка', 'exempt' => 'Освободени от винетка'],
        'gtpH' => 'Технически преглед и ЕКО група',
        'gtpP' => 'От проверките на прегледа в регистъра на ИА „Автомобилна администрация“.',
        'gtp' => ['valid' => 'Валиден преглед', 'expired' => 'Изтекъл преглед'],
        'ecoH' => 'ЕКО група', 'eco' => 'Група %s', 'ecoNone' => 'Без ЕКО група',
        'howH' => 'Как събираме данните',
        'howP1' => 'От 27.12.2026 сървърът на VINTRAX отчита анонимно всяка проверка с отговор: марката по кода във VIN, резултата от сравнението на пробега, буквите на областта в номера и статуса на застраховката, винетката и прегледа. VIN номерът, регистрационният номер и данни за посетителя не се пазят.',
        'howP2' => 'Данните за 15–26.12.2026 са от Google Analytics и обхващат само посетителите, приели аналитичните бисквитки. Процентите са закръглени. Това е статистика на проверките в сайта, а не официална статистика на автопарка: популярните коли се проверяват по-често, а една кола може да е проверена повече от веднъж.',
        'cta' => 'Провери кола безплатно', 'ctaVin' => 'Проверка по VIN', 'ctaPlate' => 'Проверка по номер',
        'checks' => '%s проверки', 'goBase' => 'Основа: %s отговора за ГО и %s за винетката.',
        'datasetName' => 'Статистика на проверките на автомобили във VINTRAX (България)',
        'locale' => 'bg_BG',
    ];
}

// ---------- numbers ----------

function vx_st_sum(array $into, array $add): array
{
    foreach ($add as $key => $value) {
        if (is_array($value)) $into[$key] = vx_st_sum(is_array($into[$key] ?? null) ? $into[$key] : [], $value);
        elseif (is_int($value) || is_float($value)) $into[$key] = ($into[$key] ?? 0) + (int)$value;
    }
    return $into;
}

// All server months together, the Analytics seed separately and the two combined.
function vx_st_totals(array $store, array $seed): array
{
    $server = [];
    foreach (($store['months'] ?? []) as $month) if (is_array($month)) $server = vx_st_sum($server, $month);
    $both = vx_st_sum($server, array_intersect_key($seed, array_flip(['vin', 'plate', 'gtp'])));
    return ['server' => $server, 'all' => $both];
}

function vx_st_share(int $part, int $whole): ?float
{
    return $whole > 0 ? $part / $whole : null;
}

function vx_st_pct(?float $share, string $lang): string
{
    if ($share === null) return '–';
    $pct = $share * 100;
    if ($pct > 0 && $pct < 1) return '<1%';
    return (string)(int)round($pct) . '%';
}

function vx_st_num(int $n, string $lang): string
{
    return number_format($n, 0, '.', $lang === 'en' ? ',' : ' ');
}

function vx_st_date(string $iso, string $lang): string
{
    $d = DateTimeImmutable::createFromFormat('!Y-m-d', substr($iso, 0, 10));
    if (!$d) return $iso;
    return $lang === 'en' ? $d->format('j M Y') : $d->format('d.m.Y');
}

// ---------- HTML pieces ----------

function vx_st_e(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

// $rows: label => count, already in order. $total: what the shares are of.
function vx_st_bars(array $rows, int $total, string $lang, string $tone = ''): string
{
    if ($total <= 0 || !$rows) return '';
    $max = max($rows) ?: 1;
    $html = '<ul class="vx-st-bars' . ($tone ? ' vx-st-bars--' . $tone : '') . '">';
    foreach ($rows as $label => $count) {
        $share = $count / $total;
        $width = max(1.5, round($count / $max * 100, 1));
        $html .= '<li class="vx-st-bar"><span class="vx-st-label">' . vx_st_e((string)$label) . '</span>'
            . '<span class="vx-st-track" aria-hidden="true"><span class="vx-st-fill" style="width:' . $width . '%"></span></span>'
            . '<span class="vx-st-val">' . vx_st_pct($share, $lang) . '</span></li>';
    }
    return $html . '</ul>';
}

function vx_st_section(string $title, string $intro, string $body, string $note = ''): string
{
    return '<section class="vx-topic vx-st-section"><h2>' . vx_st_e($title) . '</h2>'
        . ($intro !== '' ? '<p>' . vx_st_e($intro) . '</p>' : '') . $body
        . ($note !== '' ? '<p class="vx-st-note">' . vx_st_e($note) . '</p>' : '') . '</section>';
}

const VX_ST_CSS = '.vx-st-meta{margin-top:14px;font-size:14px;color:#475569}'
    . '.vx-st-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:0 0 8px}'
    . '.vx-st-kpi{border:1px solid #E2E8F0;border-radius:14px;background:#fff;padding:16px 18px;box-shadow:0 1px 2px rgba(2,6,23,.04)}'
    . '.vx-st-kpi b{display:block;font-family:var(--font-heading,Manrope,sans-serif);font-size:30px;font-weight:800;line-height:1.1;color:#0F172A}'
    . '.vx-st-kpi span{display:block;margin-top:6px;font-size:13px;line-height:1.4;color:#64748B}'
    . '.vx-st-bars{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:9px}'
    . '.vx-st-bar{display:grid;grid-template-columns:minmax(120px,210px) 1fr 52px;align-items:center;gap:12px;font-size:14px;color:#0F172A}'
    . '.vx-st-label{overflow-wrap:anywhere}'
    . '.vx-st-track{height:12px;border-radius:6px;background:#EEF2FF;overflow:hidden}'
    . '.vx-st-fill{display:block;height:100%;border-radius:6px;background:#0047FF}'
    . '.vx-st-bars--warn .vx-st-fill{background:#D97706}.vx-st-bars--green .vx-st-fill{background:#059669}'
    . '.vx-st-val{text-align:right;font-variant-numeric:tabular-nums;color:#334155;font-weight:600}'
    . '.vx-st-note{margin-top:12px;font-size:13px;color:#64748B}'
    . '.vx-st-section h3{margin:24px 0 0;font-size:16px;font-weight:700;line-height:1.3;color:#0F172A}'
    . '.vx-st-cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}'
    . '.vx-st-cta a{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:10px;font-weight:700;text-decoration:none}'
    . '.vx-st-cta a:first-child{background:#0047FF;color:#fff}.vx-st-cta a+a{border:1px solid #CBD5E1;color:#0F172A}'
    . '@media (max-width:560px){.vx-st-bar{grid-template-columns:1fr 52px;gap:4px 10px}.vx-st-track{grid-column:1/-1;grid-row:2}.vx-st-kpi b{font-size:26px}}';

function vx_st_main(array $totals, array $seed, string $since, string $today, string $lang): string
{
    $t = vx_st_texts($lang);
    $all = $totals['all'];
    $server = $totals['server'];
    $periodFrom = (string)($seed['period']['from'] ?? $since);
    $count = static fn(array $node, string $field, string $key): int => (int)($node[$field][$key] ?? 0);

    // Headline numbers.
    $checks = (int)($all['vin']['n'] ?? 0) + (int)($all['plate']['n'] ?? 0) + (int)($all['gtp']['n'] ?? 0);
    $vig = $all['plate']['vignette'] ?? [];
    $vigAnswered = array_sum(array_intersect_key($vig, array_flip(['active', 'not_started', 'not_found', 'expired', 'exempt'])));
    $ins = $all['plate']['insurance'] ?? [];
    $insAnswered = (int)($ins['active'] ?? 0) + (int)($ins['not_confirmed'] ?? 0);
    $gtpStatus = $all['gtp']['status'] ?? [];
    $gtpAnswered = (int)($gtpStatus['valid'] ?? 0) + (int)($gtpStatus['expired'] ?? 0);
    $vinServer = $server['vin'] ?? [];
    $vinFound = $count($vinServer, 'outcome', 'found');
    $vinOutcomes = $vinFound + $count($vinServer, 'outcome', 'not_found');

    $kpis = [[vx_st_num($checks, $lang), $t['kpiChecks']]];
    if ($vigAnswered > 0) $kpis[] = [vx_st_pct(vx_st_share((int)($vig['active'] ?? 0), $vigAnswered), $lang), $t['kpiVignette']];
    if ($insAnswered > 0) $kpis[] = [vx_st_pct(vx_st_share((int)($ins['active'] ?? 0), $insAnswered), $lang), $t['kpiGo']];
    if ($gtpAnswered > 0) $kpis[] = [vx_st_pct(vx_st_share((int)($gtpStatus['valid'] ?? 0), $gtpAnswered), $lang), $t['kpiGtp']];
    if ($vinOutcomes >= VX_STATS_MIN_VIN) $kpis[] = [vx_st_pct(vx_st_share($vinOutcomes - $vinFound, $vinOutcomes), $lang), $t['kpiNoData']];
    $kpiHtml = '<div class="vx-st-kpis">';
    foreach ($kpis as [$value, $label]) $kpiHtml .= '<div class="vx-st-kpi"><b>' . vx_st_e($value) . '</b><span>' . vx_st_e($label) . '</span></div>';
    $kpiHtml .= '</div>';

    $sections = '';

    // Makes.
    $makes = $all['vin']['make'] ?? [];
    $vinTotal = array_sum($makes);
    $unrecognized = (int)($makes['Unrecognized'] ?? 0);
    unset($makes['Unrecognized']);
    arsort($makes);
    if ($vinTotal > 0) {
        $sections .= vx_st_section($t['makesH'], sprintf($t['makesP'], vx_st_pct(vx_st_share($unrecognized, $vinTotal), $lang)),
            vx_st_bars(array_slice($makes, 0, 15, true), $vinTotal, $lang));
    }

    // Mileage (server counts only).
    $verdictRows = [];
    foreach (['clean', 'insufficient_data', 'suspicious', 'rolled_back'] as $v) {
        $n = $count($vinServer, 'verdict', $v);
        if ($n > 0) $verdictRows[$t['verdicts'][$v]] = $n;
    }
    if ($vinFound >= VX_STATS_MIN_VIN) {
        $body = vx_st_bars($verdictRows, $vinFound, $lang, 'warn');
        $kmRows = [];
        foreach ($t['km'] as $band => $label) {
            $n = $count($vinServer, 'km', $band);
            if ($n > 0) $kmRows[$label] = $n;
        }
        if ($kmRows) $body .= '<h3>' . vx_st_e($t['kmH']) . '</h3>' . vx_st_bars($kmRows, array_sum($kmRows), $lang);
        $sections .= vx_st_section($t['mileageH'], $t['mileageP'], $body);
        // Warning signs by make.
        $byMake = [];
        foreach (($vinServer['make_verdict'] ?? []) as $make => $verdicts) {
            if ($make === 'Unrecognized' || !is_array($verdicts)) continue;
            $found = array_sum(array_diff_key($verdicts, ['not_found' => 0]));
            if ($found < VX_STATS_MIN_MAKE) continue;
            $byMake[$make] = [(int)($verdicts['rolled_back'] ?? 0) + (int)($verdicts['suspicious'] ?? 0), $found];
        }
        if ($byMake) {
            uasort($byMake, fn($a, $b) => $b[0] / $b[1] <=> $a[0] / $a[1]);
            $html = '<ul class="vx-st-bars vx-st-bars--warn">';
            foreach (array_slice($byMake, 0, 12, true) as $make => [$bad, $found]) {
                $share = $bad / $found;
                $html .= '<li class="vx-st-bar"><span class="vx-st-label">' . vx_st_e((string)$make) . '</span>'
                    . '<span class="vx-st-track" aria-hidden="true"><span class="vx-st-fill" style="width:' . max(1.5, round($share * 100, 1)) . '%"></span></span>'
                    . '<span class="vx-st-val">' . vx_st_pct($share, $lang) . '</span></li>';
            }
            $sections .= vx_st_section($t['byMakeH'], sprintf($t['byMakeP'], VX_STATS_MIN_MAKE), $html . '</ul>');
        }
    } else {
        $sections .= vx_st_section($t['mileageH'], '', '', sprintf($t['mileagePending'], vx_st_date($since, $lang), VX_STATS_MIN_VIN));
    }

    // Regions.
    $regions = [];
    $plateTotal = 0;
    foreach (($all['plate']['region'] ?? []) as $code => $n) {
        $plateTotal += (int)$n;
        $name = VX_REGIONS[$code][$lang === 'en' ? 1 : 0] ?? ($code === 'other' ? $t['other'] : $t['unknownRegion']);
        $regions[$name] = ($regions[$name] ?? 0) + (int)$n;
    }
    if ($plateTotal > 0) {
        $otherName = $t['other'];
        $unknown = $t['unknownRegion'];
        $rest = (int)($regions[$otherName] ?? 0) + (int)($regions[$unknown] ?? 0);
        unset($regions[$otherName], $regions[$unknown]);
        arsort($regions);
        $top = array_slice($regions, 0, 20, true);
        $restNames = array_slice($regions, 20, null, true);
        $rest += array_sum($restNames);
        $note = $rest > 0 ? sprintf($t['regionsRest'], count($restNames), vx_st_pct(vx_st_share($rest, $plateTotal), $lang)) : '';
        $sections .= vx_st_section($t['regionsH'], $t['regionsP'], vx_st_bars($top, $plateTotal, $lang), $note);
    }

    // GO and vignette.
    $body = '';
    if ($insAnswered > 0) {
        $rows = [];
        foreach ($t['go'] as $key => $label) if ((int)($ins[$key] ?? 0) > 0) $rows[$label] = (int)$ins[$key];
        $body .= '<h3>' . vx_st_e($t['goSub']) . '</h3>' . vx_st_bars($rows, $insAnswered, $lang, 'green');
    }
    if ($vigAnswered > 0) {
        $rows = [];
        foreach ($t['vig'] as $key => $label) if ((int)($vig[$key] ?? 0) > 0) $rows[$label] = (int)$vig[$key];
        arsort($rows);
        $body .= '<h3>' . vx_st_e($t['vigSub']) . '</h3>' . vx_st_bars($rows, $vigAnswered, $lang, 'green');
    }
    if ($body !== '') $sections .= vx_st_section($t['goH'], $t['goP'], $body,
        sprintf($t['goBase'], vx_st_num($insAnswered, $lang), vx_st_num($vigAnswered, $lang)));

    // Inspection and ECO group.
    if ($gtpAnswered > 0) {
        $rows = [];
        foreach ($t['gtp'] as $key => $label) if ((int)($gtpStatus[$key] ?? 0) > 0) $rows[$label] = (int)$gtpStatus[$key];
        $body = vx_st_bars($rows, $gtpAnswered, $lang, 'green');
        $eco = $all['gtp']['eco'] ?? [];
        $ecoTotal = array_sum($eco);
        if ($ecoTotal > 0) {
            $ecoRows = [];
            foreach (['5', '4', '3', '2', '1', 'none'] as $g) {
                if ((int)($eco[$g] ?? 0) > 0) $ecoRows[$g === 'none' ? $t['ecoNone'] : sprintf($t['eco'], $g)] = (int)$eco[$g];
            }
            $body .= '<h3>' . vx_st_e($t['ecoH']) . '</h3>' . vx_st_bars($ecoRows, $ecoTotal, $lang);
        }
        $sections .= vx_st_section($t['gtpH'], $t['gtpP'], $body);
    }

    $how = '<section class="vx-topic"><h2>' . vx_st_e($t['howH']) . '</h2><p>' . vx_st_e($t['howP1']) . '</p><p>' . vx_st_e($t['howP2']) . '</p>'
        . '<div class="vx-st-cta"><a href="' . ($lang === 'en' ? '/en/#vin-check' : '/#vin-check') . '">' . vx_st_e($t['ctaVin']) . '</a>'
        . '<a href="' . ($lang === 'en' ? '/en/plate-check/' : '/proverka-registracionen-nomer/') . '">' . vx_st_e($t['ctaPlate']) . '</a></div></section>';

    return '<main id="main-content"><style>' . VX_ST_CSS . '</style>'
        . '<section class="border-b border-slate-200 bg-slatebg"><div class="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:py-16">'
        . '<nav aria-label="' . ($lang === 'en' ? 'Breadcrumb' : 'Навигация') . '" class="mb-6 text-sm text-slate-600"><a class="text-cobalt underline underline-offset-4" href="' . ($lang === 'en' ? '/en/' : '/') . '">VINTRAX</a><span aria-hidden="true"> / </span><span aria-current="page">' . vx_st_e($t['crumb']) . '</span></nav>'
        . '<span class="font-mono text-[11px] uppercase tracking-[0.2em] text-cobalt">' . vx_st_e($t['eyebrow']) . '</span>'
        . '<h1 class="mt-3 font-heading text-4xl font-bold leading-tight text-obsidian sm:text-5xl">' . vx_st_e($t['h1']) . '</h1>'
        . '<p class="mt-4 max-w-3xl text-lg leading-relaxed text-slate-600">' . vx_st_e($t['lead']) . '</p>'
        . '<p class="vx-st-meta">' . vx_st_e(sprintf($t['updated'], vx_st_date($today, $lang), vx_st_date($periodFrom, $lang), vx_st_date($today, $lang))) . '</p>'
        . '</div></section><section class="mx-auto max-w-4xl px-4 py-10 sm:px-6"><article class="vx-guide">'
        . $kpiHtml . $sections . $how . '</article></section></main>';
}

// ---------- the page around it ----------

function vx_st_page(string $template, string $main, string $lang, string $today, string $periodFrom, int $checks): ?string
{
    $t = vx_st_texts($lang);
    $self = 'https://vintrax.info' . VX_STATS_PAGES[$lang]['path'];
    $other = 'https://vintrax.info' . VX_STATS_PAGES[$lang === 'en' ? 'bg' : 'en']['path'];
    $bgUrl = $lang === 'en' ? $other : $self;
    $enUrl = $lang === 'en' ? $self : $other;
    $m = strpos($template, '<main');
    $me = strpos($template, '</main>');
    if ($m === false || $me === false || $me < $m) return null;
    $html = substr($template, 0, $m) . $main . substr($template, $me + 7);
    $e = 'vx_st_e';
    // Head: title, description, social cards, canonical and language links; no React app, no old schema.
    $html = preg_replace('~<title>.*?</title>~s', '<title>' . $e($t['title']) . '</title>', $html, 1);
    foreach (['name="description"', 'property="og:description"', 'name="twitter:description"'] as $attr) {
        $html = preg_replace('~<meta ' . preg_quote($attr, '~') . ' content="[^"]*">~', '<meta ' . $attr . ' content="' . $e($t['description']) . '">', $html, 1);
    }
    foreach (['property="og:title"', 'name="twitter:title"'] as $attr) {
        $html = preg_replace('~<meta ' . preg_quote($attr, '~') . ' content="[^"]*">~', '<meta ' . $attr . ' content="' . $e($t['title']) . '">', $html, 1);
    }
    $html = preg_replace('~<meta property="og:url" content="[^"]*">~', '<meta property="og:url" content="' . $self . '">', $html, 1);
    $html = preg_replace('~<link rel="canonical" href="[^"]*">~', '<link rel="canonical" href="' . $self . '">', $html, 1);
    $html = preg_replace('~\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*">~', '', $html);
    $html = preg_replace('~\s*<script type="module"[^>]*src="[^"]*index-[^"]*\.js"[^>]*></script>~', '', $html);
    $html = preg_replace('~\s*<link rel="modulepreload"[^>]*>~', '', $html);
    $html = preg_replace('~\s*<script type="application/ld\+json"[^>]*>.*?</script>~s', '', $html);
    $schema = json_encode([
        '@context' => 'https://schema.org', '@type' => 'Dataset', 'name' => $t['datasetName'], 'description' => $t['description'],
        'url' => $self, 'inLanguage' => $lang === 'en' ? 'en' : 'bg', 'temporalCoverage' => $periodFrom . '/' . $today,
        'dateModified' => $today, 'spatialCoverage' => ['@type' => 'Place', 'name' => 'Bulgaria'],
        'creator' => ['@type' => 'Organization', 'name' => 'VINTRAX', 'url' => 'https://vintrax.info/'],
        'isAccessibleForFree' => true, 'variableMeasured' => [$t['makesH'], $t['regionsH'], $t['goH'], $t['gtpH']],
        'size' => sprintf($t['checks'], (string)$checks),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $alternates = '<link rel="alternate" hreflang="bg-BG" href="' . $bgUrl . '"><link rel="alternate" hreflang="en" href="' . $enUrl . '">'
        . '<link rel="alternate" hreflang="x-default" href="' . $bgUrl . '">';
    $html = str_replace('</head>', $alternates . '<script type="application/ld+json">' . $schema . '</script></head>', $html);
    // Body: route marker, language switch to the other statistics page, a link in the footer.
    $html = preg_replace('~ data-prerendered="true" data-route="[^"]*"~', ' data-route="' . rtrim(VX_STATS_PAGES[$lang]['path'], '/') . '"', $html, 1);
    $html = preg_replace('~(<a aria-label="[^"]*"[^>]*href=")[^"]*("[^>]*><svg[^>]*lucide-languages)~', '${1}' . VX_STATS_PAGES[$lang === 'en' ? 'bg' : 'en']['path'] . '${2}', $html, 1);
    // Language menu (since 2026-12-27): the statistics exist in Bulgarian and English only.
    $html = preg_replace_callback('~<div class="vx-lang-menu">.*?</div>~s', function () use ($lang) {
        $out = '<div class="vx-lang-menu">';
        foreach ([['bg', VX_STATS_PAGES['bg']['path'], 'Български'], ['en', VX_STATS_PAGES['en']['path'], 'English']] as [$l, $href, $name]) {
            $out .= '<a href="' . $href . '" hrefLang="' . $l . '" lang="' . $l . '"' . ($l === $lang ? ' aria-current="true"' : '') . ' class="vx-lang-item">' . $name . '</a>';
        }
        return $out . '</div>';
    }, $html, 1);
    $about = $lang === 'en' ? '/en/about/' : '/za-saita/';
    $html = preg_replace('~(<a class="transition hover:text-white" href="' . preg_quote($about, '~') . '">[^<]*</a>)~',
        '$1<a class="transition hover:text-white" href="' . VX_STATS_PAGES[$lang]['path'] . '">' . $e($t['crumb']) . '</a>', $html, 1);
    // The app normally opens the mobile menu; here a few lines do it.
    $menu = '<script>document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest(\'button[aria-controls="mobile-navigation"]\');'
        . 'if(!b)return;var n=document.getElementById("mobile-navigation");if(!n)return;var open=n.hasAttribute("hidden");'
        . 'if(open)n.removeAttribute("hidden");else n.setAttribute("hidden","");b.setAttribute("aria-expanded",open?"true":"false");});'
        . 'document.addEventListener("click",function(e){document.querySelectorAll("details.vx-lang[open]").forEach(function(d){if(!d.contains(e.target))d.removeAttribute("open");});});</script>';
    $html = str_replace('</body>', $menu . '</body>', $html);
    return is_string($html) ? $html : null;
}

// Builds and writes both pages. Returns what was written, for the status answer.
function vx_stats_publish(?int $now = null): array
{
    $now ??= time();
    $today = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone(VX_STATS_TZ))->format('Y-m-d');
    $raw = @file_get_contents(VX_STATS_FILE);
    $store = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
    $seedRaw = @file_get_contents(VX_STATS_SEED);
    $seed = is_string($seedRaw) ? (json_decode($seedRaw, true) ?: []) : [];
    $totals = vx_st_totals($store, $seed);
    $since = (string)($store['since'] ?? $today);
    $periodFrom = (string)($seed['period']['from'] ?? $since);
    $checks = (int)($totals['all']['vin']['n'] ?? 0) + (int)($totals['all']['plate']['n'] ?? 0) + (int)($totals['all']['gtp']['n'] ?? 0);
    $root = dirname(__DIR__);
    $done = [];
    foreach (VX_STATS_PAGES as $lang => $page) {
        $template = @file_get_contents($root . '/' . $page['template']);
        if (!is_string($template)) { $done[$lang] = 'no template'; continue; }
        $html = vx_st_page($template, vx_st_main($totals, $seed, $since, $today, $lang), $lang, $today, $periodFrom, $checks);
        if ($html === null) { $done[$lang] = 'template changed'; continue; }
        $file = $root . '/' . $page['out'];
        if (!is_dir(dirname($file))) @mkdir(dirname($file), 0755, true);
        $ok = @file_put_contents($file . '.tmp', $html) !== false && @rename($file . '.tmp', $file);
        $done[$lang] = $ok ? 'ok' : 'write failed';
    }
    return ['date' => $today, 'checks' => $checks, 'pages' => $done];
}

// Once a day (first status ping of the day).
function vx_stats_daily(?int $now = null): ?array
{
    $now ??= time();
    $today = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone(VX_STATS_TZ))->format('Y-m-d');
    if (trim((string)@file_get_contents(VX_STATS_DAY)) === $today) return null;
    @file_put_contents(VX_STATS_DAY, $today);
    return vx_stats_publish($now);
}
