/* VINTRAX add-ons (2026-12-15). Lives outside the site's app code.
   1. Quick summary box above the VIN report: latest recorded mileage (with the
      inspection date) and year of manufacture from the VIN.
   2. Analytics, only after the visitor accepts analytics cookies:
      - plate_check: country, region of a Bulgarian plate (from its first
        letters, never the plate itself), insurance and vignette status, insurer;
      - vin_insurance_result: insurance status and insurer of a VIN check;
      - plate_inspection_check: region, inspection status and ECO group, with make, model, year,
        mileage band and last mileage (rounded down to 1,000 km) of the car, and the format of the
        register's VIN (full / hidden / ...); never the plate or VIN. (2026-12-18: values are
        always filled in, e.g. "no_full_vin", instead of being left empty.)
   3. (2026-12-17) Under a Bulgarian plate result: technical inspection validity and ECO group
      from ИА „Автомобилна администрация“ (the visitor types the register's code). The register
      shows only the last 4 characters of the VIN, so for the inspection mileage the visitor may
      type the full VIN from the registration certificate; it must end in those characters.
      Analytics then sends plate_inspection_vin (same fields, with make, year and mileage).
      "Full VIN report" opens the VIN check on the home page.
   4. (2026-12-27) A VIN check with no Bulgarian inspection records: a card under the report's
      note asks where the car was imported from and points to that country's free official source
      (vin_no_data_help in Analytics, country only). The plate check accepts ?country=IT / NL.
   5. (2026-12-27) Errors from the site's own data requests go to Analytics as source_error (which
      request, the country of a plate check and an error code, never the plate or VIN), and the
      summary box has a share row (share_click, channel only). /?vin=... runs the check on opening.
   6. (2026-12-27) Once per browser session, a quiet request to /api/health.php keeps the hourly
      check of the data sources running (the server emails the owner when one is down).
   7. (2026-12-27) Under a Bulgarian plate result: email reminders 14 and 3 days before the ГО,
      ГТП and vignette end dates (/api/remind.php, confirmed by email; reminder_signup in
      Analytics with which dates only, never the email or plate).
   8. (2026-12-27) A "Статистика" / "Statistics" link in the footer, to /statistika/.
   2026-12-31 (v17): module 1 became an "at a glance" board (mileage verdict, liability insurance,
   technical inspection, vehicle; each tile jumps to its part of the report), plus
   9. checked cars to compare and reopen (in memory, or in this browser if the visitor asks),
   10. a bar with the answer and the main actions once the visitor scrolls into the report,
   11. pasting a whole line keeps only the VIN; Cyrillic look-alike letters become Latin,
   12. under a Dutch plate result: where the full odometer readings are (RDW vehicle report),
   13. more Analytics events (consent only, no VIN or plate): report_section_view, source_timing,
       section_expand, language_switch, vin_input_invalid, listing_compare_submit, report_print,
       scroll_depth, page_not_found, js_error, plus report_tile_click, report_dock, garage_*,
       vin_paste_cleaned and rdw_tip_click from modules 1 and 9-12.
   v18: on phones the compare list wraps each fact as one line; when the WMI register lists several
   brands for one code, the car name shows the one matching the manufacturer. v19: long car names in
   the compare list wrap to two lines so the "on screen" tag stays whole.
   It watches the site's own requests to /api/*.php and reads their answers;
   it never changes them. */
(() => {
  'use strict';

  const GA_ID = 'G-2L397J59GD';
  // The site switches language without reloading the page, so the language is read
  // from the address each time it is needed (/en/... is English; /it/, /de/ and /nl/ since 2026-12-27).
  const curLang = () => { const m = location.pathname.match(/^\/(en|it|de|nl)(?:\/|$)/); return m ? m[1] : 'bg'; };
  const LOCALES = { bg: 'bg-BG', en: 'en-GB', it: 'it-IT', de: 'de-DE', nl: 'nl-NL' };
  // Language home page, and the language the e-mail services use (they write in Bulgarian or English).
  const homePath = (lang) => (lang === 'bg' ? '/' : '/' + lang + '/');
  const mailLang = (lang) => (lang === 'bg' ? 'bg' : 'en');

  // ---------- Bulgarian plate regions (Latin letters as written on plates) ----------
  const REGIONS = {
    A: ['Бургас', 'Burgas'], B: ['Варна', 'Varna'], BH: ['Видин', 'Vidin'], BP: ['Враца', 'Vratsa'],
    BT: ['Велико Търново', 'Veliko Tarnovo'], E: ['Благоевград', 'Blagoevgrad'], EB: ['Габрово', 'Gabrovo'],
    EH: ['Плевен', 'Pleven'], H: ['Шумен', 'Shumen'], K: ['Кърджали', 'Kardzhali'], KH: ['Кюстендил', 'Kyustendil'],
    M: ['Монтана', 'Montana'], OB: ['Ловеч', 'Lovech'], P: ['Русе', 'Ruse'], PA: ['Пазарджик', 'Pazardzhik'],
    PB: ['Пловдив', 'Plovdiv'], PK: ['Перник', 'Pernik'], PP: ['Разград', 'Razgrad'],
    C: ['София (град)', 'Sofia (city)'], CA: ['София (град)', 'Sofia (city)'], CB: ['София (град)', 'Sofia (city)'],
    CH: ['Сливен', 'Sliven'], CM: ['Смолян', 'Smolyan'], CO: ['София (област)', 'Sofia (province)'],
    CC: ['Силистра', 'Silistra'], CT: ['Стара Загора', 'Stara Zagora'], T: ['Търговище', 'Targovishte'],
    TX: ['Добрич', 'Dobrich'], X: ['Хасково', 'Haskovo'], Y: ['Ямбол', 'Yambol'],
  };
  const CYR = { 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'У': 'Y', 'Х': 'X' };

  function plateRegion(plate) {
    const p = String(plate || '').toUpperCase().replace(/[\s-]/g, '').replace(/[АВЕКМНОРСТУХ]/g, (c) => CYR[c]);
    const m = p.match(/^([A-Z]{1,2})\d{4}[A-Z]{1,2}$/);
    if (!m) return { code: 'other', name: 'Друг формат' };
    return REGIONS[m[1]] ? { code: m[1], name: REGIONS[m[1]][0] } : { code: m[1], name: 'Неизвестна' };
  }

  // ---------- analytics (same consent rule as the site) ----------
  function analyticsAllowed() {
    // Set by vintrax-consent.js from the visitor's choice in Google's consent banner.
    try { return typeof window.vxAnalyticsAllowed === 'function' && window.vxAnalyticsAllowed() === true; } catch (e) { return false; }
  }
  function track(name, params) {
    try {
      if (!analyticsAllowed() || typeof window.gtag !== 'function') return;
      const clean = {};
      for (const [k, v] of Object.entries(params)) {
        if (v === undefined || v === null || v === '') continue;
        clean[k] = typeof v === 'string' ? v.slice(0, 100) : v;
      }
      window.gtag('event', name, { ...clean, site_language: curLang(), send_to: GA_ID });
    } catch (e) { /* analytics must never break the page */ }
  }

  // ---------- 1. (2026-12-31) "At a glance" board above the VIN report ----------
  // Answer first: four tiles with the mileage verdict, Bulgarian liability insurance, the technical
  // inspection (per the last record) and the vehicle. Each tile jumps to its part of the report.
  // Under it: the share row and, after two or more checks, the list of checked cars (module 9).
  const TEXTS = {
    bg: {
      title: 'Накратко', mileage: 'Пробег', insurance: 'Гражданска отговорност', inspection: 'Технически преглед', vehicle: 'Автомобил',
      loading: 'проверява се…', km: 'км', inspectionOn: 'преглед', details: 'подробно',
      v_clean: 'Няма спад в записите', v_rolled_back: 'Спад в показанията', v_suspicious: 'Съмнителни записи',
      v_insufficient: 'Само един запис', v_none: 'Няма записи в България', v_error: 'Проверката не успя',
      ins_active: 'Валидна', ins_until: 'до', ins_none: 'Не е открита валидна', ins_error: 'Проверката не успя',
      tech_valid: 'Валиден', tech_expired: 'Срокът е минал', tech_none: 'Няма данни', tech_note: 'по записа:',
      veh_unknown: 'Не е разпознат', yearNote: 'по VIN',
    },
    en: {
      title: 'At a glance', mileage: 'Mileage', insurance: 'BG liability insurance', inspection: 'Technical inspection', vehicle: 'Vehicle',
      loading: 'checking…', km: 'km', inspectionOn: 'inspection', details: 'details',
      v_clean: 'No drop in the records', v_rolled_back: 'Reading went down', v_suspicious: 'Questionable records',
      v_insufficient: 'Only one record', v_none: 'No Bulgarian records', v_error: 'Check failed',
      ins_active: 'Valid', ins_until: 'until', ins_none: 'No valid policy found', ins_error: 'Check failed',
      tech_valid: 'Valid', tech_expired: 'Overdue', tech_none: 'No data', tech_note: 'per record:',
      veh_unknown: 'Not recognised', yearNote: 'from the VIN',
    },
    it: {
      title: 'In breve', mileage: 'Chilometraggio', insurance: 'RC auto (Bulgaria)', inspection: 'Revisione tecnica', vehicle: 'Veicolo',
      loading: 'verifica in corso…', km: 'km', inspectionOn: 'revisione', details: 'dettagli',
      v_clean: 'Nessun calo nei dati', v_rolled_back: 'La lettura è scesa', v_suspicious: 'Dati dubbi',
      v_insufficient: 'Un solo dato', v_none: 'Nessun dato in Bulgaria', v_error: 'Verifica non riuscita',
      ins_active: 'Valida', ins_until: 'fino al', ins_none: 'Nessuna polizza valida', ins_error: 'Verifica non riuscita',
      tech_valid: 'Valida', tech_expired: 'Scaduta', tech_none: 'Nessun dato', tech_note: 'secondo il registro:',
      veh_unknown: 'Non riconosciuto', yearNote: 'dal VIN',
    },
    de: {
      title: 'Auf einen Blick', mileage: 'Kilometerstand', insurance: 'Kfz-Haftpflicht (BG)', inspection: 'Technische Prüfung', vehicle: 'Fahrzeug',
      loading: 'wird geprüft…', km: 'km', inspectionOn: 'Prüfung', details: 'Details',
      v_clean: 'Kein Rückgang in den Einträgen', v_rolled_back: 'Stand ist gesunken', v_suspicious: 'Fragwürdige Einträge',
      v_insufficient: 'Nur ein Eintrag', v_none: 'Keine bulgarischen Einträge', v_error: 'Abfrage fehlgeschlagen',
      ins_active: 'Gültig', ins_until: 'bis', ins_none: 'Keine gültige Police gefunden', ins_error: 'Abfrage fehlgeschlagen',
      tech_valid: 'Gültig', tech_expired: 'Abgelaufen', tech_none: 'Keine Daten', tech_note: 'laut Eintrag:',
      veh_unknown: 'Nicht erkannt', yearNote: 'laut FIN',
    },
    nl: {
      title: 'In het kort', mileage: 'Kilometerstand', insurance: 'WA-verzekering (BG)', inspection: 'Technische keuring', vehicle: 'Voertuig',
      loading: 'bezig met controleren…', km: 'km', inspectionOn: 'keuring', details: 'details',
      v_clean: 'Geen daling in de gegevens', v_rolled_back: 'Stand is gedaald', v_suspicious: 'Twijfelachtige gegevens',
      v_insufficient: 'Slechts één registratie', v_none: 'Geen Bulgaarse gegevens', v_error: 'Check mislukt',
      ins_active: 'Geldig', ins_until: 'tot', ins_none: 'Geen geldige polis gevonden', ins_error: 'Check mislukt',
      tech_valid: 'Geldig', tech_expired: 'Verlopen', tech_none: 'Geen gegevens', tech_note: 'volgens registratie:',
      veh_unknown: 'Niet herkend', yearNote: 'volgens het VIN',
    },
  };

  const CSS = [
    '.vx-sum{margin:0 auto;max-width:64rem;padding:0 16px;box-sizing:border-box;font-family:var(--font-body,Inter,system-ui,sans-serif)}',
    '@media (min-width:640px){.vx-sum{padding:0 24px}}',
    '.vx-sum__card{margin-top:24px;border:1px solid #E2E8F0;border-radius:16px;background:#FFFFFF;box-shadow:0 1px 2px rgba(2,6,23,.06);overflow:hidden}',
    '.vx-sum__head{margin:0;padding:12px 20px;border-bottom:1px solid #E2E8F0;background:#F8FAFC;font-family:var(--font-mono,monospace);font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#0047FF}',
    '.vx-sum__grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}',
    '.vx-sum__item{position:relative;display:block;padding:16px 18px 16px 22px;min-width:0;color:inherit;text-decoration:none;border-left:1px solid #E2E8F0;transition:background .15s}',
    '.vx-sum__item:first-child{border-left:0}',
    '.vx-sum__item:hover{background:#F8FAFC}',
    '.vx-sum__item:focus-visible{outline:3px solid #93B4FF;outline-offset:-3px}',
    '.vx-sum__item::before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:4px;border-radius:0 4px 4px 0;background:#CBD5E1}',
    '.vx-tone--good::before{background:#059669}.vx-tone--info::before{background:#0047FF}.vx-tone--warn::before{background:#D97706}.vx-tone--bad::before{background:#DC2626}',
    '.vx-sum__label{margin:0;font-size:12px;font-weight:600;letter-spacing:.02em;color:#64748B}',
    '.vx-sum__value{margin:6px 0 0;font-family:var(--font-heading,sans-serif);font-size:22px;font-weight:800;line-height:1.15;color:#0F172A;overflow-wrap:anywhere}',
    '.vx-sum__value--text{font-size:17px;line-height:1.25}',
    '.vx-tone--good .vx-sum__value--text{color:#047857}.vx-tone--warn .vx-sum__value--text{color:#B45309}.vx-tone--bad .vx-sum__value--text{color:#B91C1C}',
    '.vx-tone--loading .vx-sum__value,.vx-tone--muted .vx-sum__value{font-family:var(--font-body,Inter,system-ui,sans-serif);font-size:15px;font-weight:600;color:#64748B}',
    '.vx-sum__chip{display:inline-flex;align-items:center;gap:6px;margin:8px 0 0;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:700;line-height:1.3;background:#EEF2FF;color:#1D4ED8}',
    '.vx-tone--good .vx-sum__chip{background:#ECFDF5;color:#047857}.vx-tone--warn .vx-sum__chip{background:#FFFBEB;color:#B45309}.vx-tone--bad .vx-sum__chip{background:#FEF2F2;color:#B91C1C}.vx-tone--muted .vx-sum__chip{background:#F1F5F9;color:#475569}',
    '.vx-sum__note{margin:6px 0 0;font-size:12.5px;line-height:1.4;color:#475569;overflow-wrap:anywhere}',
    '.vx-sum__more{display:inline-block;margin-top:8px;font-size:12px;font-weight:600;color:#0047FF}',
    '.vx-sum__item:hover .vx-sum__more{text-decoration:underline}',
    '.vx-sum__spin{display:inline-block;width:12px;height:12px;margin-right:6px;vertical-align:-1px;border:2px solid #CBD5E1;border-top-color:#0047FF;border-radius:50%;animation:vx-spin .8s linear infinite}',
    '@keyframes vx-spin{to{transform:rotate(360deg)}}',
    '@media (prefers-reduced-motion:reduce){.vx-sum__spin{animation:none}}',
    '@media (max-width:899px){.vx-sum__grid{grid-template-columns:repeat(2,minmax(0,1fr))}.vx-sum__item:nth-child(odd){border-left:0}.vx-sum__item:nth-child(n+3){border-top:1px solid #E2E8F0}}',
    '@media (max-width:420px){.vx-sum__item{padding:13px 12px 13px 16px}.vx-sum__value{font-size:19px}.vx-sum__value--text{font-size:15px}.vx-sum__more{display:none}}',
    '@media print{.vx-sum__card{box-shadow:none}.vx-sum__more{display:none}}',
    // Report polish: room under the sticky header for jumps, compact vehicle facts and table on phones.
    '[id^="report-"]{scroll-margin-top:88px}',
    '[id^="report-"]:focus{outline:none}',
    '@media (max-width:639px){#report-vehicle .grid{grid-template-columns:repeat(2,minmax(0,1fr))}#report-vehicle .grid > div{padding:10px 12px}}',
    '#report-history td span.block{display:inline}#report-history td span.block + span{margin-left:4px}',
    '#report-history td{white-space:nowrap}',
    // Recall card without enough decoded data: information, not a warning.
    '#report-recalls.vx-neutral > section{border-color:#E2E8F0;background:#F8FAFC}',
    '#report-recalls.vx-neutral > section .bg-amber-100{background:#E2E8F0;color:#475569}',
  ].join('\n');
  let styleAdded = false;
  function addStyle() {
    if (styleAdded) return;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    styleAdded = true;
  }

  const state = { vin: null, history: undefined, vehicle: undefined, insurance: undefined };
  let box = null;

  const fmtKm = (n, lang, T) => new Intl.NumberFormat(LOCALES[lang] || 'bg-BG').format(n).replace(/ | /g, ' ') + ' ' + T.km;
  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (m) return `${m[3]}.${m[2]}.${m[1]}`;
    const d = /(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(String(iso || ''));
    return d ? `${d[1].padStart(2, '0')}.${d[2].padStart(2, '0')}.${d[3]}` : '';
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function findReport() {
    const main = document.getElementById('main-content');
    if (!main) return null;
    for (const s of main.children) if (s.tagName === 'SECTION' && s.querySelector('.report-section')) return s;
    return null;
  }

  // "VOLKSWAGEN" reads better as "Volkswagen"; short brands (BMW, VW, MG) stay as they are.
  const niceName = (s) => String(s || '').trim().replace(/\b([A-ZÄÖÜ])([A-ZÄÖÜ]{3,})\b/g, (m, a, b) => a + b.toLowerCase());

  // Every tile: [tone, value, chip, note]; tone is good, info, warn, bad, muted or loading.
  function mileageTile(lang, T) {
    const h = state.history;
    if (h === undefined) return ['loading', T.loading, '', ''];
    if (!h || h.error) return ['muted', T.v_error, '', ''];
    if (h.found === false || !Array.isArray(h.inspections) || !h.inspections.length) return ['muted', T.v_none, '', ''];
    const km = Number.isFinite(h.lastMileage) ? h.lastMileage : h.inspections[0] && h.inspections[0].kmCovered;
    const latest = h.inspections.find((i) => i && i.kmCovered === km && i.date) || h.inspections.find((i) => i && i.date);
    const date = latest ? (latest.dateLabel || fmtDate(latest.date)) : '';
    const verdict = {
      clean: ['info', T.v_clean], rolled_back: ['bad', T.v_rolled_back], suspicious: ['warn', T.v_suspicious], insufficient_data: ['muted', T.v_insufficient],
    }[h.verdict] || ['muted', ''];
    const note = date ? `${T.inspectionOn} ${date}` : '';
    return Number.isFinite(km) ? [verdict[0], fmtKm(km, lang, T), verdict[1], note] : [verdict[0], verdict[1] || T.v_none, '', note];
  }
  function insuranceTile(T) {
    const i = state.insurance;
    if (i === undefined) return ['loading', T.loading, '', ''];
    if (!i || i.error) return ['muted', T.ins_error, '', ''];
    if (i.active === true) {
      const until = fmtDate(i.validTo);
      return ['good', T.ins_active, '', [until ? `${T.ins_until} ${until}` : '', niceName(i.insurer)].filter(Boolean).join(' · ')];
    }
    return ['warn', T.ins_none, '', ''];
  }
  function inspectionTile(T) {
    const h = state.history;
    if (h === undefined) return ['loading', T.loading, '', ''];
    if (!h || h.error || h.found === false || typeof h.techInspValid !== 'boolean') return ['muted', T.tech_none, '', ''];
    const note = h.nextInspectionLabel ? `${T.tech_note} ${h.nextInspectionLabel}` : '';
    return h.techInspValid ? ['good', T.tech_valid, '', note] : ['warn', T.tech_expired, '', note];
  }
  function vehicleName(v) {
    if (!v || v.error) return '';
    if (v.found && v.make) return niceName(`${v.make} ${v.model || ''}`);
    if (v.patternMake) return niceName(`${v.patternMake} ${v.patternModel || ''}`);
    return niceName(oneMake(v.wmi));
  }
  // The WMI register can list several brands for one code ("EAGLE, RENAULT"): show the one that
  // matches the manufacturer name, otherwise the last one.
  function oneMake(w) {
    const parts = String((w && w.make) || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2) return parts[0] || '';
    const m = String((w && w.manufacturer) || '').toUpperCase();
    return parts.find((x) => m.includes(x.toUpperCase())) || parts[parts.length - 1];
  }
  const vehicleYear = (v) => (v && !v.error ? String(v.modelYear || v.patternModelYear || '') : '');
  function vehicleTile(T) {
    const v = state.vehicle;
    if (v === undefined) return ['loading', T.loading, '', ''];
    const name = vehicleName(v);
    const year = vehicleYear(v);
    if (!name) return ['muted', T.veh_unknown, '', year ? `${year} · ${T.yearNote}` : ''];
    return ['info', name, '', year ? `${year} · ${T.yearNote}` : ''];
  }

  // Moves to a part of the report; the focus goes with it for keyboard and screen reader users.
  function jumpTo(target) {
    let reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { reduce = false; }
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    try { if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1'); target.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function tile(key, label, target, data, T) {
    const [tone, value, chip, note] = data;
    const a = el('a', 'vx-sum__item vx-tone--' + tone);
    a.href = '#' + target;
    a.dataset.tile = key;
    a.addEventListener('click', (e) => {
      const t = document.getElementById(target);
      if (!t) return;
      e.preventDefault();
      jumpTo(t);
      track('report_tile_click', { report_tile: key, tile_status: tone });
    });
    a.append(el('p', 'vx-sum__label', label));
    const v = el('p', 'vx-sum__value' + (key === 'mileage' && chip ? '' : ' vx-sum__value--text'));
    if (tone === 'loading') v.append(el('span', 'vx-sum__spin'));
    v.append(document.createTextNode(value));
    a.append(v);
    if (chip) a.append(el('p', 'vx-sum__chip', chip));
    if (note) a.append(el('p', 'vx-sum__note', note));
    if (tone !== 'loading') a.append(el('span', 'vx-sum__more', T.details + ' ↓'));
    return a;
  }

  // The report on screen, but only while it is the report for the VIN we have answers for.
  // (Switching language keeps the same report on screen without reloading the page.)
  function currentReport() {
    if (!state.vin) return null;
    const report = findReport();
    return report && (report.textContent || '').includes(state.vin) ? report : null;
  }

  // Puts the box right above the report, removes it when there is no report,
  // and redraws it when the visitor switches language.
  function place() {
    const report = currentReport();
    if (!report) {
      if (box) { box.remove(); box = null; }
      return;
    }
    if (!box || box.dataset.lang !== curLang()) render();
    else if (box.nextElementSibling !== report) report.before(box);
  }

  // Rebuilds the box content from the latest answers, in the current language.
  function render() {
    const report = currentReport();
    if (!report) return place();
    addStyle();
    const lang = curLang();
    const T = TEXTS[lang];
    if (!box) box = el('aside', 'vx-sum');
    box.dataset.lang = lang;
    box.setAttribute('aria-label', T.title);
    const card = el('div', 'vx-sum__card');
    const grid = el('div', 'vx-sum__grid');
    grid.append(
      tile('mileage', T.mileage, 'report-history', mileageTile(lang, T), T),
      tile('insurance', T.insurance, 'report-insurance', insuranceTile(T), T),
      tile('inspection', T.inspection, 'report-history', inspectionTile(T), T),
      tile('vehicle', T.vehicle, 'report-vehicle', vehicleTile(T), T),
    );
    card.append(el('p', 'vx-sum__head', T.title), grid);
    const parts = [card, shareRow(lang, state.vin)];
    const garage = garagePanel(lang, true);
    if (garage) parts.push(garage);
    box.replaceChildren(...parts);
    if (box.nextElementSibling !== report) report.before(box);
    recallTone();
    dockUpdate();
  }

  // Recall card: when the decoder gave too little for a recall lookup (the site then skips the
  // lookup), show the card as information rather than as a warning.
  function recallTone() {
    const card = document.getElementById('report-recalls');
    const v = state.vehicle;
    if (!card || !currentReport() || v === undefined) return;
    const decoded = !!(v && v.found === true && v.decodingStatus === 'decoded' && v.make && v.model && v.modelYear);
    if (card.classList.contains('vx-neutral') !== !decoded) card.classList.toggle('vx-neutral', !decoded);
  }

  // ---------- watching the site's own API requests ----------
  const origFetch = window.fetch.bind(window);
  const apiName = (url) => {
    try {
      const u = new URL(url, location.href);
      if (u.origin !== location.origin) return null;
      const m = u.pathname.match(/^\/api\/(check-vin|decode-vin|check-insurance|check-plate|check-recalls)\.php$/);
      return m ? m[1] : null;
    } catch (e) { return null; }
  };
  const bodyJson = (init) => {
    try { return init && typeof init.body === 'string' ? JSON.parse(init.body) : null; } catch (e) { return null; }
  };

  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || String(input);
    const name = apiName(url);
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    const p = origFetch(input, init);
    if (!name || method !== 'POST') return p;
    const sent = bodyJson(init) || {};
    if (name === 'check-vin' && sent.vin && sent.vin !== state.vin) {
      state.vin = String(sent.vin); state.history = undefined; state.vehicle = undefined; state.insurance = undefined;
      if (box) { box.remove(); box = null; }
    }
    const t0 = Date.now();
    p.then((res) => { sourceTiming(name, sent, Date.now() - t0, res.ok); return res.clone().json().then((data) => onAnswer(name, sent, data, res.ok, res.status)).catch(() => onAnswer(name, sent, null, false, res.status)); })
      .catch(() => { sourceTiming(name, sent, Date.now() - t0, false); onAnswer(name, sent, null, false, 0); });
    return p;
  };

  // Which request failed and how; error texts in Bulgarian are replaced by the HTTP status.
  function trackFailure(name, sent, data, ok, status) {
    const code = data && typeof data.error === 'string' && /^[a-z][a-z0-9_]{1,39}$/.test(data.error) ? data.error : null;
    if (ok && data && !data.error) return;
    let api = name;
    if (name === 'check-plate') api += '_' + String(sent.country || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) + (sent.source === 'rta' ? '_rta' : '');
    track('source_error', { failed_api: api, failure: code || (status ? 'http_' + status : 'network') });
  }

  function onAnswer(name, sent, data, ok, status) {
    try {
      trackFailure(name, sent, data, ok, status);
      if (name === 'check-vin' && sent.vin === state.vin) { state.history = ok && data ? data : { error: true }; garRecord(); render(); setTimeout(ndPlace, 0); }
      if (name === 'decode-vin' && sent.vin === state.vin) { state.vehicle = ok && data ? data : { error: true }; garRecord(); render(); }
      if (name === 'check-insurance' && sent.vin === state.vin) { state.insurance = ok && data && !data.error ? data : { error: true }; garRecord(); render(); }
      if (name === 'check-insurance' && ok && data && !data.error) {
        track('vin_insurance_result', {
          insurance_status: data.active === true ? 'active' : data.found === false ? 'not_found' : 'inactive',
          insurer: data.active === true ? data.insurer : undefined,
        });
      }
      if (name === 'check-plate' && data) {
        const country = String(sent.country || data.country || '').toUpperCase();
        const params = { plate_country: country, plate_status: data.status || (ok ? 'unknown' : 'error') };
        if (country === 'BG') {
          const region = plateRegion(sent.plate);
          params.plate_region = region.name;
          params.plate_region_code = region.code;
          const ins = data.checks && data.checks.insurance;
          const vig = data.checks && data.checks.vignette;
          if (ins) params.insurance_status = ins.status;
          if (ins && ins.status === 'active' && ins.insurer) params.insurer = ins.insurer;
          if (vig) params.vignette_status = vig.status;
          if (ok && !data.error) { gtpOnPlate(sent.plate); remOnPlate(sent.plate, data.checks); setTimeout(() => { gtpPlace(); remPlace(); }, 0); }
        }
        if (country === 'NL') {
          nlt.plate = data.status === 'found' ? String(data.plate || sent.plate || '').toUpperCase().replace(/[\s-]/g, '') : null;
          nlt.exported = data.vehicle && typeof data.vehicle.exported === 'boolean' ? data.vehicle.exported : null;
          if (nlt.card) { nlt.card.remove(); nlt.card = null; }
          setTimeout(nltPlace, 0);
        }
        track('plate_check', params);
      }
    } catch (e) { /* never break the page */ }
  }

  // ---------- Bulgarian plate: technical inspection and ECO group ----------
  // Source: public check of ИА „Автомобилна администрация“, through /api/check-plate.php
  // (source "rta"). The visitor types the register's own security code; it is never read
  // automatically. The register shows only the last 4 characters of the VIN (*************1234),
  // so the mileage history needs the full VIN, which the visitor may type from the registration
  // certificate (талон, field E). It must end in the characters the register shows.
  const GTP_TEXTS = {
    bg: {
      title: 'Технически преглед и ЕКО група',
      source: 'Източник: ИА „Автомобилна администрация“',
      intro: 'Провери валидността на техническия преглед и ЕКО групата. Регистърът изисква код от изображение.',
      start: 'Провери', codeLabel: 'Код от изображението', codeHelp: '4 знака, както са на картинката', submit: 'Продължи',
      refresh: 'Нов код', rejected: 'Кодът не съвпада или е изтекъл. Въведи новия код.', codeRequired: 'Въведи 4-те знака от изображението.',
      loading: 'Проверява се…', inspection: 'Технически преглед', validUntil: 'валиден до', expired: 'изтекъл на',
      valid: 'Валиден', invalid: 'Няма валиден преглед', initial: 'първоначален', eco: 'ЕКО група', noEco: 'Няма данни',
      vin: 'VIN (рама)', mileage: 'Последен отчетен пробег', inspectionOn: 'преглед', records: (n) => `${n} ${n === 1 ? 'запис' : 'записа'} от прегледи`,
      noMileage: 'Няма записи за пробег от прегледи', rollback: 'Има спад в отчетения пробег — провери пълния отчет.',
      mileageError: 'Пробегът не можа да се провери сега.', fullReport: 'Пълен отчет по VIN →',
      notFound: 'Няма данни за извършен технически преглед за този номер.', invalidPlate: 'Регистърът не прие този номер.',
      error: 'Регистърът не отговори. Опитай отново след малко.', again: 'Опитай отново', km: 'км',
      note: 'Данните са от публичния регистър към момента на проверката. Номерът не се записва във VINTRAX.',
      addVinTitle: 'Записан пробег от прегледите',
      addVinHelp: (end) => end ? `Регистърът показва само края на VIN (…${end}). Въведи пълния VIN от талона (поле E), за да видиш пробега.` : 'Въведи пълния VIN от талона (поле E), за да видиш пробега.',
      addVinLabel: 'VIN от талона', addVinSubmit: 'Покажи пробега', vinTyped: 'въведен от теб',
      vinInvalid: 'VIN е точно 17 знака: латински букви и цифри, без I, O и Q.',
      vinMismatch: (end) => `Този VIN не завършва на ${end}, както в регистъра. Провери талона.`,
    },
    en: {
      title: 'Technical inspection and ECO group',
      source: 'Source: Road Transport Administration (IAAA)',
      intro: 'Check whether the technical inspection is valid and the ECO group. The register asks for a code from an image.',
      start: 'Check', codeLabel: 'Code from the image', codeHelp: '4 characters, as shown in the picture', submit: 'Continue',
      refresh: 'New code', rejected: 'The code did not match or has expired. Type the new code.', codeRequired: 'Type the 4 characters from the image.',
      loading: 'Checking…', inspection: 'Technical inspection', validUntil: 'valid until', expired: 'expired on',
      valid: 'Valid', invalid: 'No valid inspection', initial: 'initial', eco: 'ECO group', noEco: 'No data',
      vin: 'VIN', mileage: 'Latest recorded mileage', inspectionOn: 'inspection', records: (n) => `${n} inspection record${n === 1 ? '' : 's'}`,
      noMileage: 'No inspection mileage records', rollback: 'A lower reading was recorded later — check the full report.',
      mileageError: 'Mileage could not be checked right now.', fullReport: 'Full VIN report →',
      notFound: 'No technical inspection data for this plate.', invalidPlate: 'The register did not accept this plate.',
      error: 'The register did not respond. Try again shortly.', again: 'Try again', km: 'km',
      note: 'Data from the public register at the time of the check. VINTRAX does not store the plate.',
      addVinTitle: 'Mileage recorded at inspections',
      addVinHelp: (end) => end ? `The register shows only the end of the VIN (…${end}). Enter the full VIN from the registration certificate (field E) to see the mileage.` : 'Enter the full VIN from the registration certificate (field E) to see the mileage.',
      addVinLabel: 'VIN from the certificate', addVinSubmit: 'Show mileage', vinTyped: 'entered by you',
      vinInvalid: 'A VIN has exactly 17 characters: Latin letters and digits, no I, O or Q.',
      vinMismatch: (end) => `This VIN does not end in ${end}, as the register shows. Check the certificate.`,
    },
    it: {
      title: 'Revisione tecnica e gruppo ECO',
      source: 'Fonte: Agenzia bulgara per il trasporto stradale (IAAA)',
      intro: "Verifica se la revisione tecnica è valida e il gruppo ECO. Il registro chiede un codice da un'immagine.",
      start: 'Verifica', codeLabel: "Codice dell'immagine", codeHelp: "4 caratteri, come nell'immagine", submit: 'Continua',
      refresh: 'Nuovo codice', rejected: 'Il codice non corrisponde o è scaduto. Digita il nuovo codice.', codeRequired: "Digita i 4 caratteri dell'immagine.",
      loading: 'Verifica in corso…', inspection: 'Revisione tecnica', validUntil: 'valida fino al', expired: 'scaduta il',
      valid: 'Valida', invalid: 'Nessuna revisione valida', initial: 'iniziale', eco: 'Gruppo ECO', noEco: 'Nessun dato',
      vin: 'VIN', mileage: 'Ultimo chilometraggio registrato', inspectionOn: 'revisione', records: (n) => `${n} ${n === 1 ? 'revisione registrata' : 'revisioni registrate'}`,
      noMileage: 'Nessun chilometraggio registrato alle revisioni', rollback: 'In seguito è stata registrata una lettura più bassa: controlla il report completo.',
      mileageError: 'Al momento non è stato possibile verificare i chilometri.', fullReport: 'Report VIN completo →',
      notFound: 'Nessun dato sulla revisione tecnica per questa targa.', invalidPlate: 'Il registro non ha accettato questa targa.',
      error: 'Il registro non ha risposto. Riprova tra poco.', again: 'Riprova', km: 'km',
      note: 'Dati del registro pubblico al momento della verifica. VINTRAX non conserva la targa.',
      addVinTitle: 'Chilometri registrati alle revisioni',
      addVinHelp: (end) => end ? `Il registro mostra solo la parte finale del VIN (…${end}). Inserisci il VIN completo dal libretto di circolazione (campo E) per vedere i chilometri.` : 'Inserisci il VIN completo dal libretto di circolazione (campo E) per vedere i chilometri.',
      addVinLabel: 'VIN dal libretto', addVinSubmit: 'Mostra i chilometri', vinTyped: 'inserito da te',
      vinInvalid: 'Un VIN ha esattamente 17 caratteri: lettere latine e cifre, senza I, O o Q.',
      vinMismatch: (end) => `Questo VIN non finisce con ${end}, come mostra il registro. Controlla il libretto.`,
    },
    de: {
      title: 'Technische Prüfung und ECO-Gruppe',
      source: 'Quelle: Bulgarische Straßenverkehrsbehörde (IAAA)',
      intro: 'Prüfen Sie, ob die technische Prüfung gültig ist, und die ECO-Gruppe. Das Register verlangt einen Code aus einem Bild.',
      start: 'Abfragen', codeLabel: 'Code aus dem Bild', codeHelp: '4 Zeichen, wie im Bild', submit: 'Weiter',
      refresh: 'Neuer Code', rejected: 'Der Code passt nicht oder ist abgelaufen. Geben Sie den neuen Code ein.', codeRequired: 'Geben Sie die 4 Zeichen aus dem Bild ein.',
      loading: 'Wird geprüft…', inspection: 'Technische Prüfung', validUntil: 'gültig bis', expired: 'abgelaufen am',
      valid: 'Gültig', invalid: 'Keine gültige Prüfung', initial: 'Erstprüfung', eco: 'ECO-Gruppe', noEco: 'Keine Daten',
      vin: 'FIN', mileage: 'Zuletzt erfasster Kilometerstand', inspectionOn: 'Prüfung', records: (n) => `${n} ${n === 1 ? 'Prüfeintrag' : 'Prüfeinträge'}`,
      noMileage: 'Keine Kilometerstände aus Prüfungen', rollback: 'Später wurde ein niedrigerer Stand erfasst – prüfen Sie den vollständigen Bericht.',
      mileageError: 'Der Kilometerstand konnte gerade nicht geprüft werden.', fullReport: 'Vollständiger FIN-Bericht →',
      notFound: 'Keine Daten zur technischen Prüfung für dieses Kennzeichen.', invalidPlate: 'Das Register hat dieses Kennzeichen nicht akzeptiert.',
      error: 'Das Register hat nicht geantwortet. Versuchen Sie es gleich noch einmal.', again: 'Erneut versuchen', km: 'km',
      note: 'Daten aus dem öffentlichen Register zum Zeitpunkt der Abfrage. VINTRAX speichert das Kennzeichen nicht.',
      addVinTitle: 'Bei Prüfungen erfasste Kilometerstände',
      addVinHelp: (end) => end ? `Das Register zeigt nur das Ende der FIN (…${end}). Geben Sie die vollständige FIN aus der Zulassungsbescheinigung (Feld E) ein, um den Kilometerstand zu sehen.` : 'Geben Sie die vollständige FIN aus der Zulassungsbescheinigung (Feld E) ein, um den Kilometerstand zu sehen.',
      addVinLabel: 'FIN aus der Zulassungsbescheinigung', addVinSubmit: 'Kilometerstand anzeigen', vinTyped: 'von Ihnen eingegeben',
      vinInvalid: 'Eine FIN hat genau 17 Zeichen: lateinische Buchstaben und Ziffern, ohne I, O oder Q.',
      vinMismatch: (end) => `Diese FIN endet nicht auf ${end}, wie das Register zeigt. Prüfen Sie die Zulassungsbescheinigung.`,
    },
    nl: {
      title: 'Technische keuring en ECO-groep',
      source: 'Bron: Bulgaarse wegtransportautoriteit (IAAA)',
      intro: 'Controleer of de technische keuring geldig is en wat de ECO-groep is. Het register vraagt om een code uit een afbeelding.',
      start: 'Controleren', codeLabel: 'Code uit de afbeelding', codeHelp: '4 tekens, zoals in de afbeelding', submit: 'Verder',
      refresh: 'Nieuwe code', rejected: 'De code klopte niet of is verlopen. Typ de nieuwe code.', codeRequired: 'Typ de 4 tekens uit de afbeelding.',
      loading: 'Bezig met controleren…', inspection: 'Technische keuring', validUntil: 'geldig tot', expired: 'verlopen op',
      valid: 'Geldig', invalid: 'Geen geldige keuring', initial: 'eerste keuring', eco: 'ECO-groep', noEco: 'Geen gegevens',
      vin: 'VIN', mileage: 'Laatst geregistreerde kilometerstand', inspectionOn: 'keuring', records: (n) => `${n} ${n === 1 ? 'keuringsregistratie' : 'keuringsregistraties'}`,
      noMileage: 'Geen kilometerstanden van keuringen', rollback: 'Later is een lagere stand geregistreerd – bekijk het volledige rapport.',
      mileageError: 'De kilometerstand kon nu niet worden gecontroleerd.', fullReport: 'Volledig VIN-rapport →',
      notFound: 'Geen gegevens over de technische keuring voor dit kenteken.', invalidPlate: 'Het register accepteerde dit kenteken niet.',
      error: 'Het register reageerde niet. Probeer het zo opnieuw.', again: 'Opnieuw proberen', km: 'km',
      note: 'Gegevens uit het openbare register op het moment van de check. VINTRAX bewaart het kenteken niet.',
      addVinTitle: 'Bij keuringen geregistreerde kilometerstanden',
      addVinHelp: (end) => end ? `Het register toont alleen het einde van het VIN (…${end}). Vul het volledige VIN uit het kentekenbewijs (veld E) in om de kilometerstand te zien.` : 'Vul het volledige VIN uit het kentekenbewijs (veld E) in om de kilometerstand te zien.',
      addVinLabel: 'VIN uit het kentekenbewijs', addVinSubmit: 'Kilometerstand tonen', vinTyped: 'door jou ingevuld',
      vinInvalid: 'Een VIN heeft precies 17 tekens: Latijnse letters en cijfers, zonder I, O of Q.',
      vinMismatch: (end) => `Dit VIN eindigt niet op ${end}, zoals het register laat zien. Controleer het kentekenbewijs.`,
    },
  };
  const GTP_CSS = [
    '.vx-gtp{margin-top:20px;border:1px solid #E2E8F0;border-radius:16px;background:#FFFFFF;box-shadow:0 1px 2px rgba(2,6,23,.06);overflow:hidden;font-family:var(--font-body,Inter,system-ui,sans-serif);color:#0F172A}',
    '.vx-gtp__head{padding:14px 20px;border-bottom:1px solid #E2E8F0;background:#F8FAFC}',
    '.vx-gtp__title{margin:0;font-family:var(--font-heading,sans-serif);font-size:18px;font-weight:800;line-height:1.3}',
    '.vx-gtp__source{margin:2px 0 0;font-size:12px;color:#64748B}',
    '.vx-gtp__body{padding:18px 20px}',
    '.vx-gtp__p{margin:0;font-size:14px;line-height:1.55;color:#334155}',
    '.vx-gtp__btn{display:inline-flex;align-items:center;justify-content:center;height:44px;padding:0 18px;border-radius:9px;border:1.5px solid #0047FF;background:#0047FF;color:#fff;font:800 15px/1 var(--font-heading,Manrope,Inter,sans-serif);cursor:pointer;text-decoration:none}',
    '.vx-gtp__btn:disabled{opacity:.6;cursor:default}',
    '.vx-gtp__btn--ghost{background:#fff;color:#0047FF}',
    '.vx-gtp__btn:focus-visible,.vx-gtp__link:focus-visible,.vx-gtp__input:focus-visible{outline:3px solid #93B4FF;outline-offset:2px}',
    '.vx-gtp__actions{margin-top:14px;display:flex;flex-wrap:wrap;gap:10px;align-items:center}',
    '.vx-gtp__code{margin-top:14px;display:grid;grid-template-columns:auto minmax(0,1fr);gap:14px;align-items:end}',
    '.vx-gtp__img{display:block;height:56px;width:auto;max-width:200px;border:1px solid #E2E8F0;border-radius:8px;background:#fff}',
    '.vx-gtp__label{display:block;font-size:13px;font-weight:600;color:#334155}',
    '.vx-gtp__help{display:block;margin-top:2px;font-size:12px;color:#64748B}',
    '.vx-gtp__row{margin-top:6px;display:flex;gap:8px}',
    '.vx-gtp__input{height:44px;width:110px;min-width:0;padding:0 12px;border:1px solid #CBD5E1;border-radius:9px;font:600 18px/1 var(--font-mono,monospace);letter-spacing:.15em;text-transform:none}',
    '.vx-gtp__link{background:none;border:0;padding:0;color:#0047FF;font-size:14px;text-decoration:underline;text-underline-offset:2px;cursor:pointer}',
    '.vx-gtp__msg{margin:10px 0 0;font-size:14px;color:#92400E}',
    '.vx-gtp__grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;margin:-18px -20px 0;border-bottom:1px solid #E2E8F0}',
    '.vx-gtp__item{padding:16px 20px;min-width:0}',
    '.vx-gtp__item + .vx-gtp__item{border-left:1px solid #E2E8F0}',
    '.vx-gtp__k{margin:0;font-size:13px;color:#64748B}',
    '.vx-gtp__v{margin:6px 0 0;font-family:var(--font-heading,sans-serif);font-size:20px;font-weight:800;line-height:1.2;overflow-wrap:anywhere}',
    '.vx-gtp__v--mono{font-family:var(--font-mono,monospace);font-size:16px;letter-spacing:.02em}',
    '.vx-gtp__v--ok{color:#047857}',
    '.vx-gtp__v--warn{color:#B45309}',
    '.vx-gtp__v--muted{font-family:var(--font-body,Inter,system-ui,sans-serif);font-size:15px;font-weight:600;color:#64748B}',
    '.vx-gtp__n{margin:4px 0 0;font-size:13px;color:#475569}',
    '.vx-gtp__mileage{padding-top:16px}',
    '.vx-gtp__vin{padding-top:16px}',
    '.vx-gtp__vin-title{margin:0 0 4px;font-size:15px;font-weight:700;color:#0F172A}',
    '.vx-gtp__vinrow{margin-top:8px;display:flex;flex-wrap:wrap;gap:8px}',
    '.vx-gtp__input--vin{width:100%;max-width:300px;font-size:16px;letter-spacing:.04em;text-transform:uppercase}',
    '.vx-gtp__note{margin:14px 0 0;font-size:12px;color:#64748B}',
    '@media (max-width:639px){.vx-gtp__grid{grid-template-columns:1fr}.vx-gtp__item + .vx-gtp__item{border-left:0;border-top:1px solid #E2E8F0}.vx-gtp__code{grid-template-columns:1fr}}',
  ].join('\n');
  let gtpStyled = false;
  const gtp = { plate: null, phase: 'idle', captcha: null, rejected: false, codeError: false, result: null, mileage: undefined, card: null, lang: null, busy: false, vinTyped: null, vinError: null };

  function gtpStyle() {
    if (gtpStyled) return;
    const st = document.createElement('style');
    st.textContent = GTP_CSS;
    document.head.appendChild(st);
    gtpStyled = true;
  }

  // The plate's result block rendered by the app: the heading that starts with the plate,
  // and the grid with the insurance and vignette results under it.
  function gtpAnchor() {
    if (!gtp.plate) return null;
    const main = document.getElementById('main-content');
    if (!main) return null;
    const h = [...main.querySelectorAll('h2')].find((x) => (x.textContent || '').replace(/\s/g, '').toUpperCase().startsWith(gtp.plate));
    if (!h || !h.parentElement) return null;
    const grid = [...h.parentElement.children].find((c) => c.tagName === 'DIV' && /\bgrid\b/.test(c.className || ''));
    return grid || null;
  }

  function gtpPlace() {
    const anchor = gtpAnchor();
    if (!anchor) {
      if (gtp.card && !gtp.card.isConnected) gtp.card = null;
      if (gtp.card) { gtp.card.remove(); gtp.card = null; }
      return;
    }
    if (!gtp.card || gtp.lang !== curLang()) gtpRender();
    if (gtp.card.previousElementSibling !== anchor) anchor.after(gtp.card);
  }

  async function gtpCall(body) {
    const res = await origFetch('/api/check-plate.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ plate: gtp.plate, country: 'BG', source: 'rta', ...body }), cache: 'no-store',
    });
    const data = await res.json();
    if (!res.ok || !data || data.error) throw new Error('rta_unavailable');
    return data;
  }

  function gtpApply(data) {
    if (data.status === 'verification_required' && data.captcha) {
      gtp.phase = 'code'; gtp.captcha = data.captcha; gtp.rejected = !!data.verificationRejected; gtp.codeError = false;
    } else if (data.status === 'found' && data.inspection) {
      gtp.phase = 'done'; gtp.result = data.inspection; gtp.captcha = null; gtp.decode = undefined; gtp.vinTyped = null; gtp.vinError = null;
      // Analytics waits for the mileage and the VIN decoder (at most 20 s), so the ECO group
      // is recorded next to make, model, year and mileage band.
      const plate = gtp.plate;
      const timeout = new Promise((r) => setTimeout(r, 20000));
      Promise.race([Promise.all([gtpMileage(), gtpDecode()]), timeout]).then(() => { if (gtp.plate === plate) gtpTrack('found'); });
    } else if (data.status === 'not_found' || data.status === 'invalid_plate') {
      gtp.phase = data.status; gtp.captcha = null;
      gtpTrack(data.status);
    } else {
      throw new Error('rta_unrecognised');
    }
  }

  async function gtpStart() {
    if (gtp.busy) return;
    gtp.busy = true; gtp.phase = 'loading'; gtpRender();
    try { gtpApply(await gtpCall({})); } catch (e) { gtp.phase = 'error'; }
    gtp.busy = false; gtpRender(true);
  }

  async function gtpSubmit(answer) {
    if (gtp.busy || !gtp.captcha) return;
    if (!/^[a-zA-Z0-9]{4}$/.test(answer)) { gtp.codeError = true; gtpRender(true); return; }
    gtp.busy = true; gtp.phase = 'checking'; gtpRender();
    try { gtpApply(await gtpCall({ captcha: { id: gtp.captcha.id, answer } })); } catch (e) { gtp.phase = 'error'; }
    gtp.busy = false; gtpRender(true);
  }

  // The VIN to look up: the register's, when it is complete, otherwise the one the visitor typed.
  function gtpVin() {
    const r = gtp.result;
    if (!r) return null;
    if (r.vin && r.vinIsStandard) return r.vin;
    return gtp.vinTyped || null;
  }

  // Characters the register shows (the rest is '*') must match the typed VIN at the same places.
  function gtpVinEnd(shown) {
    return typeof shown === 'string' ? shown.replace(/^\*+/, '') : '';
  }
  function gtpVinMatches(shown, vin) {
    if (typeof shown !== 'string' || shown.length !== 17) return true;
    for (let i = 0; i < 17; i++) if (/[A-Z0-9]/.test(shown[i]) && shown[i] !== vin[i]) return false;
    return true;
  }

  async function gtpAddVin(value) {
    const r = gtp.result;
    if (!r || gtp.phase !== 'done') return;
    const vin = String(value || '').toUpperCase().replace(/[\s-]+/g, '');
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) { gtp.vinError = 'invalid'; gtpRender(true); return; }
    if (!gtpVinMatches(r.vin, vin)) { gtp.vinError = 'mismatch'; gtpRender(true); return; }
    gtp.vinError = null; gtp.vinTyped = vin; gtp.mileage = undefined; gtp.decode = undefined;
    gtpRender();
    const plate = gtp.plate;
    const timeout = new Promise((res) => setTimeout(res, 20000));
    await Promise.race([Promise.all([gtpMileage(), gtpDecode()]), timeout]);
    if (gtp.plate === plate && gtp.vinTyped === vin) gtpTrack('found', 'plate_inspection_vin');
  }

  async function gtpMileage() {
    const vin = gtpVin();
    if (!vin) { gtp.mileage = null; return; }
    gtp.mileage = undefined;
    const plate = gtp.plate;
    try {
      const res = await origFetch('/api/check-vin.php', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ vin }), cache: 'no-store',
      });
      const data = await res.json();
      if (gtp.plate !== plate) return;
      gtp.mileage = res.ok && data && !data.error ? data : { error: true };
    } catch (e) {
      if (gtp.plate !== plate) return;
      gtp.mileage = { error: true };
    }
    gtpRender();
  }

  // Make, model and year for analytics, from the site's VIN decoder (never the VIN itself).
  async function gtpDecode() {
    const vin = gtpVin();
    if (!vin) { gtp.decode = null; return; }
    const plate = gtp.plate;
    try {
      const res = await origFetch('/api/decode-vin.php', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ vin }), cache: 'no-store',
      });
      const data = await res.json();
      if (gtp.plate === plate) gtp.decode = res.ok && data && !data.error ? data : null;
    } catch (e) {
      if (gtp.plate === plate) gtp.decode = null;
    }
  }

  const titleCase = (s) => String(s).toLowerCase().replace(/(^|[\s-])([a-zа-я])/g, (m, a, b) => a + b.toUpperCase());
  const cleanText = (s) => (typeof s === 'string' && s.trim() && !/[A-HJ-NPR-Z0-9]{17}/i.test(s) && s.length <= 80 ? s.trim() : null);

  // Always returns make and year, so analytics never shows them as "(not set)". With a partly
  // hidden number, the make comes from its visible manufacturer code (wmiMake from the server).
  function gtpVehicle() {
    const r = gtp.result || {};
    const d = gtp.decode;
    const decoded = !!d && d.found === true && d.decodingStatus === 'decoded';
    const make = (d && (cleanText(decoded ? d.make : null) || cleanText(d.patternMake)
      || (d.wmi && d.wmi.status === 'found' && cleanText(d.wmi.make) ? titleCase(d.wmi.make) : null)))
      || (cleanText(r.wmiMake) ? titleCase(r.wmiMake) : null);
    const model = d ? cleanText(decoded ? d.model : null) || cleanText(d.patternModel) : null;
    const year = d ? String((decoded && d.modelYear) || d.patternModelYear || '') : '';
    return { vehicle_make: make || 'Unrecognized', vehicle_model: model || undefined, vehicle_year: /^(19|20)\d{2}$/.test(year) ? year : 'unknown' };
  }

  function mileageBand(km) {
    if (!Number.isFinite(km)) return 'unknown';
    return km < 50000 ? 'under_50k' : km < 100000 ? '50k_100k' : km < 150000 ? '100k_150k'
      : km < 200000 ? '150k_200k' : km < 300000 ? '200k_300k' : 'over_300k';
  }

  // Last recorded mileage, rounded down to a 1,000 km range (e.g. "187000" = 187,000-187,999 km).
  function mileageThousands(km) {
    return Number.isFinite(km) && km >= 0 && km < 3000000 ? String(Math.floor(km / 1000) * 1000) : 'unknown';
  }

  function gtpTrack(status, eventName) {
    const r = gtp.result || {};
    const region = plateRegion(gtp.plate);
    const params = {
      plate_region_code: region.code,
      plate_region: region.name,
      inspection_status: status === 'found' ? (r.valid === true ? 'valid' : r.valid === false ? 'expired' : 'unknown') : status,
      eco_group: status === 'found' ? (r.ecoGroup || 'none') : undefined,
    };
    if (status === 'found') {
      const h = gtp.mileage;
      const records = h && !h.error && Array.isArray(h.inspections) ? h.inspections : [];
      const km = records.length ? (Number.isFinite(h.lastMileage) ? h.lastMileage : records[0].kmCovered) : null;
      // Without a usable VIN there is no mileage history; say so instead of leaving it empty.
      const noVin = !gtpVin();
      const noRecords = !noVin && h && !h.error && records.length === 0;
      const mileageLabel = noVin ? 'no_full_vin' : noRecords ? 'no_records' : null;
      Object.assign(params, gtpVehicle(), {
        vin_format: typeof r.vinFormat === 'string' ? r.vinFormat : (r.vin ? (r.vinIsStandard ? 'full' : 'other') : 'missing'),
        mileage_bucket: mileageLabel || mileageBand(km),
        last_mileage: mileageLabel || mileageThousands(km),
        inspection_count: records.length || undefined,
        has_rollback: records.length ? (h.verdict === 'rolled_back' ? 1 : 0) : undefined,
      });
    }
    track(eventName || 'plate_inspection_check', params);
  }

  function gtpOpenReport(vin) {
    try { sessionStorage.setItem('vx_open_vin', vin); } catch (e) { /* ignore */ }
    location.href = homePath(curLang());
  }

  function gtpItem(label, value, cls, note) {
    const w = el('div', 'vx-gtp__item');
    w.append(el('p', 'vx-gtp__k', label), el('p', 'vx-gtp__v' + (cls ? ' ' + cls : ''), value));
    if (note) w.append(el('p', 'vx-gtp__n', note));
    return w;
  }

  function gtpButton(text, onClick, ghost) {
    const b = el('button', 'vx-gtp__btn' + (ghost ? ' vx-gtp__btn--ghost' : ''), text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function gtpRender(focus) {
    const lang = curLang();
    const T = GTP_TEXTS[lang];
    gtpStyle();
    gtp.lang = lang;
    if (!gtp.card) gtp.card = el('section', 'vx-gtp');
    gtp.card.setAttribute('aria-label', T.title);
    const head = el('div', 'vx-gtp__head');
    head.append(el('h3', 'vx-gtp__title', T.title), el('p', 'vx-gtp__source', T.source));
    const body = el('div', 'vx-gtp__body');
    body.setAttribute('aria-live', 'polite');
    let focusEl = null;

    if (gtp.phase === 'idle' || gtp.phase === 'loading') {
      body.append(el('p', 'vx-gtp__p', T.intro));
      const actions = el('div', 'vx-gtp__actions');
      const b = gtpButton(gtp.phase === 'loading' ? T.loading : T.start, gtpStart);
      b.disabled = gtp.phase === 'loading';
      actions.append(b);
      body.append(actions);
    } else if (gtp.phase === 'code' || gtp.phase === 'checking') {
      const form = el('form', 'vx-gtp__code');
      form.noValidate = true;
      const img = el('img', 'vx-gtp__img');
      img.src = gtp.captcha.image;
      img.alt = T.codeLabel;
      const right = el('div');
      const id = 'vx-gtp-code';
      const label = el('label', 'vx-gtp__label', T.codeLabel);
      label.htmlFor = id;
      const help = el('span', 'vx-gtp__help', T.codeHelp);
      const row = el('div', 'vx-gtp__row');
      const input = el('input', 'vx-gtp__input');
      Object.assign(input, { id, maxLength: 4, autocomplete: 'off', spellcheck: false, inputMode: 'text', disabled: gtp.phase === 'checking' });
      input.setAttribute('autocapitalize', 'none');
      if (gtp.codeError || gtp.rejected) input.setAttribute('aria-invalid', 'true');
      const go = el('button', 'vx-gtp__btn', gtp.phase === 'checking' ? T.loading : T.submit);
      go.type = 'submit';
      go.disabled = gtp.phase === 'checking';
      row.append(input, go);
      right.append(label, help, row);
      form.append(img, right);
      form.addEventListener('submit', (e) => { e.preventDefault(); gtpSubmit(input.value.trim()); });
      body.append(form);
      if (gtp.rejected || gtp.codeError) body.append(el('p', 'vx-gtp__msg', gtp.rejected ? T.rejected : T.codeRequired));
      const actions = el('div', 'vx-gtp__actions');
      const again = el('button', 'vx-gtp__link', T.refresh);
      again.type = 'button';
      again.disabled = gtp.phase === 'checking';
      again.addEventListener('click', gtpStart);
      actions.append(again);
      body.append(actions);
      focusEl = input;
    } else if (gtp.phase === 'done') {
      const r = gtp.result;
      const grid = el('div', 'vx-gtp__grid');
      const date = r.validUntil ? fmtDate(r.validUntil) : (r.validUntilText || '');
      let insp;
      if (r.valid === true) insp = gtpItem(T.inspection, T.valid, 'vx-gtp__v--ok', [date ? `${T.validUntil} ${date}` : '', r.periodic === false ? T.initial : ''].filter(Boolean).join(' · '));
      else if (r.valid === false) insp = gtpItem(T.inspection, T.invalid, 'vx-gtp__v--warn', date ? `${T.expired} ${date}` : '');
      else insp = gtpItem(T.inspection, date || T.noEco, date ? '' : 'vx-gtp__v--muted');
      const vin = gtpVin();
      const typed = !!vin && vin !== r.vin;
      grid.append(insp, gtpItem(T.eco, r.ecoGroup || T.noEco, r.ecoGroup ? '' : 'vx-gtp__v--muted'),
        gtpItem(T.vin, typed ? vin : (r.vin || T.noEco), (typed || r.vin) ? 'vx-gtp__v--mono' : 'vx-gtp__v--muted', typed ? T.vinTyped : ''));
      body.append(grid);
      if (!vin) {
        // The register hid most of the VIN: the visitor may type it from the registration certificate.
        const end = gtpVinEnd(r.vin);
        const box = el('form', 'vx-gtp__vin');
        box.noValidate = true;
        const id = 'vx-gtp-vin';
        const label = el('label', 'vx-gtp__label', T.addVinLabel);
        label.htmlFor = id;
        const input = el('input', 'vx-gtp__input vx-gtp__input--vin');
        Object.assign(input, { id, maxLength: 20, autocomplete: 'off', spellcheck: false, inputMode: 'text' });
        input.setAttribute('autocapitalize', 'characters');
        if (gtp.vinError) input.setAttribute('aria-invalid', 'true');
        const go = el('button', 'vx-gtp__btn', T.addVinSubmit);
        go.type = 'submit';
        const row = el('div', 'vx-gtp__vinrow');
        row.append(input, go);
        box.append(el('p', 'vx-gtp__vin-title', T.addVinTitle), el('p', 'vx-gtp__p', T.addVinHelp(end)), label, row);
        if (gtp.vinError) box.append(el('p', 'vx-gtp__msg', gtp.vinError === 'mismatch' ? T.vinMismatch(end) : T.vinInvalid));
        box.addEventListener('submit', (e) => { e.preventDefault(); gtpAddVin(input.value); });
        body.append(box);
        if (gtp.vinError) focusEl = input;
      } else {
        const m = el('div', 'vx-gtp__mileage');
        const h = gtp.mileage;
        if (h === undefined) m.append(el('p', 'vx-gtp__p', `${T.mileage}: ${T.loading}`));
        else if (!h || h.error) m.append(el('p', 'vx-gtp__p', T.mileageError));
        else if (h.found === false || !Array.isArray(h.inspections) || !h.inspections.length) m.append(el('p', 'vx-gtp__p', T.noMileage));
        else {
          const km = Number.isFinite(h.lastMileage) ? h.lastMileage : h.inspections[0].kmCovered;
          const latest = h.inspections.find((i) => i && i.kmCovered === km && i.date) || h.inspections.find((i) => i && i.date);
          const when = latest ? (latest.dateLabel || fmtDate(latest.date)) : '';
          const w = el('div', 'vx-gtp__item');
          w.style.padding = '0';
          w.append(el('p', 'vx-gtp__k', T.mileage),
            el('p', 'vx-gtp__v', Number.isFinite(km) ? fmtKm(km, lang, { km: T.km }) : T.noMileage),
            el('p', 'vx-gtp__n', [when ? `${T.inspectionOn} ${when}` : '', T.records(h.inspections.length)].filter(Boolean).join(' · ')));
          m.append(w);
          if (h.verdict === 'rolled_back') m.append(el('p', 'vx-gtp__msg', T.rollback));
        }
        const actions = el('div', 'vx-gtp__actions');
        actions.append(gtpButton(T.fullReport, () => gtpOpenReport(vin), true));
        m.append(actions);
        body.append(m);
      }
    } else {
      const msg = gtp.phase === 'not_found' ? T.notFound : gtp.phase === 'invalid_plate' ? T.invalidPlate : T.error;
      body.append(el('p', 'vx-gtp__p', msg));
      if (gtp.phase === 'error') {
        const actions = el('div', 'vx-gtp__actions');
        actions.append(gtpButton(T.again, gtpStart, true));
        body.append(actions);
      }
    }
    body.append(el('p', 'vx-gtp__note', T.note));
    gtp.card.replaceChildren(head, body);
    if (focus && focusEl) setTimeout(() => { try { focusEl.focus(); } catch (e) { /* ignore */ } }, 0);
  }

  // A new Bulgarian plate result: start a fresh card for that plate.
  function gtpOnPlate(plate) {
    const p = String(plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!p || p === gtp.plate) return;
    if (gtp.card) gtp.card.remove();
    Object.assign(gtp, { plate: p, phase: 'idle', captcha: null, rejected: false, codeError: false, result: null, mileage: undefined, decode: undefined, card: null, busy: false, vinTyped: null, vinError: null });
  }

  // "Full VIN report" from a plate result: fill the VIN form on the home page and run it.
  function openPendingVin() {
    let vin = null;
    try { vin = sessionStorage.getItem('vx_open_vin'); sessionStorage.removeItem('vx_open_vin'); } catch (e) { vin = null; }
    // A shared link: /?vin=... or /en/?vin=... on the home page.
    if (!vin && /^\/(?:(?:en|it|de|nl)\/?)?$/.test(location.pathname)) {
      try { vin = String(new URLSearchParams(location.search).get('vin') || '').toUpperCase().replace(/[\s-]/g, ''); } catch (e) { vin = null; }
    }
    if (!vin || !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return;
    let tries = 0;
    (function attempt() {
      const input = document.querySelector('form input[autocapitalize="characters"]');
      const form = input && input.form;
      const button = form && form.querySelector('button[type="submit"]');
      // On a fresh page load the form is first plain HTML; React clears a value typed in before it
      // takes the form over, so wait until it has (its props appear on the element).
      const live = input && Object.keys(input).some((key) => key.startsWith('__reactProps'));
      if (!input || !button || !live) { if (++tries < 80) setTimeout(attempt, 150); return; }
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, vin);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      setTimeout(() => button.click(), 50);
    })();
  }

  // ---------- 5. (2026-12-27) share the VIN check ----------
  // A row in the summary box: Viber, WhatsApp, Facebook and "copy link", or the phone's own share
  // sheet on touch screens. The link (/?vin=..., /en/?vin=...) opens the site and runs the check.
  // Analytics (consent only): share_click with the channel, never the VIN.
  const SHARE_TEXTS = {
    bg: { label: 'Сподели справката', share: 'Сподели', copy: 'Копирай линка', copied: 'Линкът е копиран', text: 'Провери тази кола във VINTRAX' },
    en: { label: 'Share this check', share: 'Share', copy: 'Copy link', copied: 'Link copied', text: 'Check this car on VINTRAX' },
    it: { label: 'Condividi questa verifica', share: 'Condividi', copy: 'Copia link', copied: 'Link copiato', text: 'Verifica questa auto su VINTRAX' },
    de: { label: 'Diese Abfrage teilen', share: 'Teilen', copy: 'Link kopieren', copied: 'Link kopiert', text: 'Dieses Auto auf VINTRAX prüfen' },
    nl: { label: 'Deel deze check', share: 'Delen', copy: 'Link kopiëren', copied: 'Link gekopieerd', text: 'Check deze auto op VINTRAX' },
  };
  const SHARE_CSS = [
    '.vx-share{margin-top:10px;display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
    '.vx-share__label{margin:0 6px 0 0;font-size:13px;font-weight:600;color:#475569}',
    '.vx-share__btn{display:inline-flex;align-items:center;min-height:36px;padding:0 12px;border:1px solid #CBD5E1;border-radius:999px;background:#fff;color:#0F172A;font:600 13px/1 var(--font-body,Inter,system-ui,sans-serif);text-decoration:none;cursor:pointer}',
    '.vx-share__btn:hover{border-color:#0047FF;color:#0047FF}',
    '.vx-share__btn:focus-visible{outline:3px solid #93B4FF;outline-offset:2px}',
    '.vx-share__ok{font-size:13px;color:#047857}',
    '@media print{.vx-share{display:none}}',
  ].join('\n');
  let shareStyled = false;
  function shareUrl(lang, vin) { return location.origin + homePath(lang) + '?vin=' + encodeURIComponent(vin); }
  function shareRow(lang, vin) {
    if (!shareStyled) { const st = document.createElement('style'); st.textContent = SHARE_CSS; document.head.appendChild(st); shareStyled = true; }
    const T = SHARE_TEXTS[lang];
    const url = shareUrl(lang, vin);
    const text = `${T.text} (VIN ${vin}): ${url}`;
    const row = el('div', 'vx-share');
    row.append(el('p', 'vx-share__label', T.label));
    const link = (channel, name, href) => {
      const a = el('a', 'vx-share__btn', name);
      a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.addEventListener('click', () => track('share_click', { share_channel: channel }));
      return a;
    };
    let native = false;
    try { native = typeof navigator.share === 'function' && window.matchMedia('(pointer:coarse)').matches; } catch (e) { native = false; }
    if (native) {
      const b = el('button', 'vx-share__btn', T.share);
      b.type = 'button';
      b.addEventListener('click', () => {
        track('share_click', { share_channel: 'native' });
        try { navigator.share({ title: 'VINTRAX', text: `${T.text} (VIN ${vin})`, url }).catch(() => {}); } catch (e) { /* ignore */ }
      });
      row.append(b);
    } else {
      row.append(
        link('viber', 'Viber', 'viber://forward?text=' + encodeURIComponent(text)),
        link('whatsapp', 'WhatsApp', 'https://wa.me/?text=' + encodeURIComponent(text)),
        link('facebook', 'Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url)),
      );
    }
    const copy = el('button', 'vx-share__btn', T.copy);
    copy.type = 'button';
    const ok = el('span', 'vx-share__ok');
    ok.setAttribute('aria-live', 'polite');
    copy.addEventListener('click', () => {
      track('share_click', { share_channel: 'copy' });
      const done = () => { ok.textContent = T.copied; setTimeout(() => { ok.textContent = ''; }, 2500); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url).then(done, () => window.prompt(T.copy, url)); return; }
      } catch (e) { /* fall through */ }
      window.prompt(T.copy, url);
    });
    row.append(copy, ok);
    return row;
  }

  // ---------- 4. (2026-12-27) VIN check without Bulgarian inspection records ----------
  // Most such cars were imported recently. Under the report's "no records" note the visitor picks
  // the country the car came from and gets the free official source there: our own plate checks
  // for Italy and the Netherlands, GOV.UK MOT history, the Belgian Car-Pass, the French HistoVec
  // report, NICB VINCheck for US cars, or which documents to ask the seller for.
  // Analytics (consent only): vin_no_data_help with the chosen country, never the VIN.
  const ND_CSS = [
    '.vx-nd__q{margin:16px 0 0;font-size:14px;font-weight:700;color:#0F172A}',
    '.vx-nd__chips{margin-top:10px;display:flex;flex-wrap:wrap;gap:8px}',
    '.vx-nd__chip{min-height:40px;padding:0 14px;border:1px solid #CBD5E1;border-radius:999px;background:#fff;color:#0F172A;font:600 14px/1 var(--font-body,Inter,system-ui,sans-serif);cursor:pointer}',
    '.vx-nd__chip:hover{border-color:#0047FF;color:#0047FF}',
    '.vx-nd__chip[aria-pressed="true"]{border-color:#0047FF;background:#0047FF;color:#fff}',
    '.vx-nd__chip:focus-visible{outline:3px solid #93B4FF;outline-offset:2px}',
    '.vx-nd__advice{margin-top:14px;padding:14px 16px;border-radius:12px;background:#F8FAFC;border:1px solid #E2E8F0}',
    '.vx-nd__advice .vx-gtp__actions{margin-top:12px}',
  ].join('\n');
  const ND_PLATE_PATH = { bg: '/proverka-registracionen-nomer/', en: '/en/plate-check/', it: '/it/controllo-targa/', de: '/de/kennzeichen-abfrage/', nl: '/nl/kentekencheck/' };
  const ND_TEXTS = {
    bg: {
      title: 'Няма записи от прегледи в България',
      source: 'Къде още да търсиш пробега',
      intro: 'Най-често това значи, че колата е внесена наскоро и още не е минала преглед у нас. Историята ѝ може да е в държавата, от която идва.',
      question: 'Откъде е внесена колата?',
      note: 'Външните връзки водят към официални източници в съответната държава. VINTRAX не им изпраща данни за колата.',
      countries: [
        ['DE', 'Германия', 'Германия няма безплатен публичен регистър с пробега. Поискай от продавача протоколите от прегледите (TÜV, DEKRA и др.), в които е записан пробегът, и сервизната история. Сравни датите и километрите с обявата. Ако колата е била регистрирана в Нидерландия след 3 февруари 2026 г., нидерландският доклад RDW-Voertuigrapport съдържа и германските ѝ показания.'],
        ['IT', 'Италия', 'Ако знаеш италианския номер (от документите или снимките в обявата), провери тук прегледите след 1 юни 2018 г. с километрите.', 'plate', 'Провери италианския номер'],
        ['FR', 'Франция', 'Поискай от продавача доклад HistoVec. Безплатен е, генерира го собственикът и го споделя с линк. Съдържа техническите прегледи и историята на пробега.', 'https://histovec.interieur.gouv.fr/', 'Към HistoVec'],
        ['BE', 'Белгия', 'В Белгия продавачът е длъжен да даде на купувача Car-Pass – документ с историята на пробега. Поискай го, преди да пътуваш за колата.', 'https://www.car-pass.be/en', 'Какво е Car-Pass'],
        ['NL', 'Нидерландия', 'Ако знаеш нидерландския номер, провери го тук: официални данни от RDW, включително оценка дали пробегът е логичен. Всички показания с дати са в RDW-Voertuigrapport — безплатен доклад, който собственикът или търговецът в Нидерландия изтегля от RDW. Поискай го от продавача или вносителя.', 'plate', 'Провери нидерландския номер'],
        ['GB', 'Великобритания', 'Провери безплатно историята на прегледите MOT в GOV.UK по британския номер. Показва пробега при всеки преглед.', 'https://www.gov.uk/check-mot-history', 'Към MOT историята'],
        ['US', 'САЩ', 'За коли от САЩ провери безплатно в NICB VINCheck дали колата е обявявана за открадната или за тотална щета от застраховател (до 5 проверки на ден).', 'https://www.nicb.org/vincheck', 'Към NICB VINCheck'],
        ['OTHER', 'Друга', 'Поискай документи с дати и километри: протоколи от прегледи, сервизни фактури или разпечатка на сервизната история от официален сервиз на марката.'],
      ],
    },
    en: {
      title: 'No Bulgarian inspection records',
      source: 'Where else to look for the mileage',
      intro: 'Most often this means the car was imported recently and has not had an inspection in Bulgaria yet. Its history may be in the country it came from.',
      question: 'Where was the car imported from?',
      note: 'External links go to official sources in that country. VINTRAX does not send them any data about the car.',
      countries: [
        ['DE', 'Germany', 'Germany has no free public mileage register. Ask the seller for the inspection reports (TÜV, DEKRA, etc.), which record the mileage, and the service history. Compare the dates and kilometres with the listing. If the car was registered in the Netherlands after 3 February 2026, the Dutch RDW-Voertuigrapport also lists its German readings.'],
        ['IT', 'Italy', 'If you know the Italian plate (from the documents or the listing photos), check its inspections since 1 June 2018 with the recorded kilometres here.', 'plate', 'Check the Italian plate'],
        ['FR', 'France', 'Ask the seller for a HistoVec report. It is free, the owner creates it and shares it by link. It lists the technical inspections and the mileage history.', 'https://histovec.interieur.gouv.fr/', 'Go to HistoVec'],
        ['BE', 'Belgium', 'In Belgium the seller must give the buyer a Car-Pass, a document with the mileage history. Ask for it before you travel to see the car.', 'https://www.car-pass.be/en', 'What is Car-Pass'],
        ['NL', 'Netherlands', 'If you know the Dutch plate, check it here: official RDW data, including a judgement of whether the mileage is logical. Every reading with its date is in the RDW-Voertuigrapport, a free report the owner or trader in the Netherlands downloads from RDW. Ask the seller or importer for it.', 'plate', 'Check the Dutch plate'],
        ['GB', 'United Kingdom', 'Check the MOT test history for free on GOV.UK with the British plate. It shows the mileage at each test.', 'https://www.gov.uk/check-mot-history', 'Go to MOT history'],
        ['US', 'USA', 'For cars from the USA, check for free on NICB VINCheck whether the car was reported stolen or declared a total loss by an insurer (up to 5 checks a day).', 'https://www.nicb.org/vincheck', 'Go to NICB VINCheck'],
        ['OTHER', 'Other', 'Ask for documents with dates and kilometres: inspection reports, service invoices or a service history printout from an official dealer of the brand.'],
      ],
    },
    it: {
      title: 'Nessuna revisione registrata in Bulgaria',
      source: 'Dove cercare ancora i chilometri',
      intro: "Di solito significa che l'auto è stata importata da poco e non ha ancora fatto una revisione in Bulgaria. La sua storia può trovarsi nel paese da cui proviene.",
      question: "Da quale paese è stata importata l'auto?",
      note: "I link esterni portano a fonti ufficiali di quel paese. VINTRAX non invia loro alcun dato sull'auto.",
      countries: [
        ['DE', 'Germania', "In Germania non esiste un registro pubblico gratuito dei chilometri. Chiedi al venditore i rapporti delle revisioni (TÜV, DEKRA, ecc.), che riportano i chilometri, e lo storico dei tagliandi. Confronta date e chilometri con l'annuncio. Se l'auto è stata immatricolata nei Paesi Bassi dopo il 3 febbraio 2026, il report olandese RDW-Voertuigrapport contiene anche le sue letture tedesche."],
        ['IT', 'Italia', "Se conosci la targa italiana (dai documenti o dalle foto dell'annuncio), qui puoi verificare le revisioni dal 1° giugno 2018 con i chilometri registrati.", 'plate', 'Verifica la targa italiana'],
        ['FR', 'Francia', 'Chiedi al venditore un rapporto HistoVec. È gratuito, lo crea il proprietario e lo condivide tramite link. Elenca le revisioni tecniche e lo storico dei chilometri.', 'https://histovec.interieur.gouv.fr/', 'Vai a HistoVec'],
        ['BE', 'Belgio', "In Belgio il venditore deve consegnare all'acquirente il Car-Pass, un documento con lo storico dei chilometri. Chiedilo prima di partire per vedere l'auto.", 'https://www.car-pass.be/en', "Cos'è il Car-Pass"],
        ['NL', 'Paesi Bassi', 'Se conosci la targa olandese, verificala qui: dati ufficiali RDW, compreso un giudizio sulla coerenza dei chilometri. Tutte le letture con le date sono nel RDW-Voertuigrapport, un report gratuito che il proprietario o il commerciante nei Paesi Bassi scarica dal sito RDW. Chiedilo al venditore o all’importatore.', 'plate', 'Verifica la targa olandese'],
        ['GB', 'Regno Unito', 'Verifica gratis lo storico dei test MOT su GOV.UK con la targa britannica. Mostra i chilometri a ogni test.', 'https://www.gov.uk/check-mot-history', 'Vai allo storico MOT'],
        ['US', 'USA', "Per le auto dagli USA, verifica gratis su NICB VINCheck se l'auto è stata segnalata come rubata o dichiarata perdita totale da un assicuratore (fino a 5 verifiche al giorno).", 'https://www.nicb.org/vincheck', 'Vai a NICB VINCheck'],
        ['OTHER', 'Altro', 'Chiedi documenti con date e chilometri: rapporti di revisione, fatture dei tagliandi o una stampa dello storico di manutenzione da un concessionario ufficiale del marchio.'],
      ],
    },
    de: {
      title: 'Keine bulgarischen Prüfeinträge',
      source: 'Wo Sie den Kilometerstand noch finden',
      intro: 'Meist heißt das, dass das Auto erst kürzlich importiert wurde und in Bulgarien noch keine Prüfung hatte. Seine Historie kann im Herkunftsland liegen.',
      question: 'Aus welchem Land wurde das Auto importiert?',
      note: 'Externe Links führen zu offiziellen Quellen im jeweiligen Land. VINTRAX sendet ihnen keine Daten zum Auto.',
      countries: [
        ['DE', 'Deutschland', 'In Deutschland gibt es kein kostenloses öffentliches Kilometerregister. Fragen Sie den Verkäufer nach den Prüfberichten (TÜV, DEKRA usw.), in denen der Kilometerstand steht, und nach dem Serviceheft. Vergleichen Sie Daten und Kilometer mit dem Inserat. Wurde das Auto nach dem 3. Februar 2026 in den Niederlanden zugelassen, enthält der niederländische RDW-Voertuigrapport auch seine deutschen Stände.'],
        ['IT', 'Italien', 'Wenn Sie das italienische Kennzeichen kennen (aus den Papieren oder den Fotos im Inserat), prüfen Sie hier die Prüfungen seit dem 1. Juni 2018 mit den erfassten Kilometerständen.', 'plate', 'Italienisches Kennzeichen prüfen'],
        ['FR', 'Frankreich', 'Bitten Sie den Verkäufer um einen HistoVec-Bericht. Er ist kostenlos, der Halter erstellt ihn und teilt ihn per Link. Er listet die technischen Prüfungen und die Kilometerhistorie.', 'https://histovec.interieur.gouv.fr/', 'Zu HistoVec'],
        ['BE', 'Belgien', 'In Belgien muss der Verkäufer dem Käufer einen Car-Pass übergeben, ein Dokument mit der Kilometerhistorie. Fragen Sie danach, bevor Sie zur Besichtigung fahren.', 'https://www.car-pass.be/en', 'Was ist der Car-Pass'],
        ['NL', 'Niederlande', 'Wenn Sie das niederländische Kennzeichen kennen, prüfen Sie es hier: offizielle RDW-Daten, einschließlich einer Bewertung, ob der Kilometerstand logisch ist. Alle Stände mit Datum stehen im RDW-Voertuigrapport, einem kostenlosen Bericht, den der Halter oder Händler in den Niederlanden bei der RDW herunterlädt. Fragen Sie den Verkäufer oder Importeur danach.', 'plate', 'Niederländisches Kennzeichen prüfen'],
        ['GB', 'Vereinigtes Königreich', 'Prüfen Sie die MOT-Historie kostenlos auf GOV.UK mit dem britischen Kennzeichen. Sie zeigt den Kilometerstand bei jeder Prüfung.', 'https://www.gov.uk/check-mot-history', 'Zur MOT-Historie'],
        ['US', 'USA', 'Bei Autos aus den USA prüfen Sie kostenlos bei NICB VINCheck, ob das Auto als gestohlen gemeldet oder von einer Versicherung als Totalschaden eingestuft wurde (bis zu 5 Abfragen pro Tag).', 'https://www.nicb.org/vincheck', 'Zu NICB VINCheck'],
        ['OTHER', 'Anderes Land', 'Fragen Sie nach Unterlagen mit Daten und Kilometerständen: Prüfberichte, Werkstattrechnungen oder ein Ausdruck der Servicehistorie von einem Vertragshändler der Marke.'],
      ],
    },
    nl: {
      title: 'Geen Bulgaarse keuringsgegevens',
      source: 'Waar je de kilometerstand nog kunt vinden',
      intro: 'Meestal betekent dit dat de auto pas kort geleden is geïmporteerd en nog niet in Bulgarije is gekeurd. De historie kan in het land van herkomst liggen.',
      question: 'Uit welk land is de auto geïmporteerd?',
      note: 'Externe links gaan naar officiële bronnen in dat land. VINTRAX stuurt ze geen gegevens over de auto.',
      countries: [
        ['DE', 'Duitsland', 'Duitsland heeft geen gratis openbaar kilometerregister. Vraag de verkoper om de keuringsrapporten (TÜV, DEKRA enz.), waarin de kilometerstand staat, en de onderhoudshistorie. Vergelijk de data en kilometers met de advertentie. Stond de auto na 3 februari 2026 in Nederland geregistreerd, dan staan de Duitse standen ook in het RDW-Voertuigrapport.'],
        ['IT', 'Italië', "Als je het Italiaanse kenteken kent (uit de papieren of de foto's in de advertentie), controleer hier de keuringen sinds 1 juni 2018 met de geregistreerde kilometerstanden.", 'plate', 'Italiaans kenteken controleren'],
        ['FR', 'Frankrijk', 'Vraag de verkoper om een HistoVec-rapport. Het is gratis, de eigenaar maakt het aan en deelt het via een link. Het toont de technische keuringen en de kilometerhistorie.', 'https://histovec.interieur.gouv.fr/', 'Naar HistoVec'],
        ['BE', 'België', 'In België moet de verkoper de koper een Car-Pass geven, een document met de kilometerhistorie. Vraag erom voordat je de auto gaat bekijken.', 'https://www.car-pass.be/nl', 'Wat is Car-Pass'],
        ['NL', 'Nederland', 'Als je het Nederlandse kenteken kent, controleer het hier: officiële RDW-gegevens, inclusief een oordeel of de kilometerstand logisch is. Alle standen met data staan in het RDW-Voertuigrapport, een gratis rapport dat de eigenaar of handelaar in Nederland bij de RDW downloadt. Vraag de verkoper of importeur erom.', 'plate', 'Nederlands kenteken controleren'],
        ['GB', 'Verenigd Koninkrijk', 'Bekijk gratis de MOT-historie op GOV.UK met het Britse kenteken. Die toont de kilometerstand bij elke keuring.', 'https://www.gov.uk/check-mot-history', 'Naar de MOT-historie'],
        ['US', 'VS', "Voor auto's uit de VS controleer je gratis op NICB VINCheck of de auto als gestolen is gemeld of door een verzekeraar total loss is verklaard (tot 5 checks per dag).", 'https://www.nicb.org/vincheck', 'Naar NICB VINCheck'],
        ['OTHER', 'Ander land', 'Vraag om documenten met data en kilometers: keuringsrapporten, onderhoudsfacturen of een uitdraai van de onderhoudshistorie van een officiële dealer van het merk.'],
      ],
    },
  };
  const nd = { vin: null, country: null, card: null, lang: null };
  let ndStyled = false;

  function ndAnchor() {
    const h = state.history;
    if (!h || h.error || h.found !== false) return null;
    const report = currentReport();
    if (!report) return null;
    const heading = [...report.querySelectorAll('h2')].find((x) => /История на прегледите|inspection history|Storico delle revisioni|Prüfhistorie|Keuringshistorie/i.test(x.textContent || ''));
    if (!heading) return null;
    const note = heading.nextElementSibling;
    return note && note.tagName === 'DIV' ? note : heading;
  }

  function ndPlace() {
    try {
      const anchor = ndAnchor();
      if (!anchor) { if (nd.card) { nd.card.remove(); nd.card = null; } return; }
      if (nd.vin !== state.vin) { nd.vin = state.vin; nd.country = null; if (nd.card) { nd.card.remove(); nd.card = null; } }
      if (!nd.card || nd.lang !== curLang()) ndRender();
      if (nd.card.previousElementSibling !== anchor) anchor.after(nd.card);
    } catch (e) { /* never break the page */ }
  }

  function ndRender(focusCode) {
    if (!ndStyled) {
      gtpStyle();
      const st = document.createElement('style');
      st.textContent = ND_CSS;
      document.head.appendChild(st);
      ndStyled = true;
    }
    const lang = curLang();
    const T = ND_TEXTS[lang];
    nd.lang = lang;
    if (!nd.card) { nd.card = el('aside', 'vx-gtp vx-nd'); nd.card.setAttribute('aria-labelledby', 'vx-nd-title'); }
    const head = el('div', 'vx-gtp__head');
    const title = el('p', 'vx-gtp__title', T.title);
    title.id = 'vx-nd-title';
    head.append(title, el('p', 'vx-gtp__source', T.source));
    const body = el('div', 'vx-gtp__body');
    body.append(el('p', 'vx-gtp__p', T.intro), el('p', 'vx-nd__q', T.question));
    const chips = el('div', 'vx-nd__chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', T.question);
    let focusEl = null;
    for (const [code, name] of T.countries) {
      const b = el('button', 'vx-nd__chip', name);
      b.type = 'button';
      b.setAttribute('aria-pressed', nd.country === code ? 'true' : 'false');
      b.addEventListener('click', () => {
        nd.country = code;
        track('vin_no_data_help', { help_country: code });
        ndRender(code);
      });
      if (code === focusCode) focusEl = b;
      chips.append(b);
    }
    body.append(chips);
    const pick = T.countries.find((c) => c[0] === nd.country);
    if (pick) {
      const advice = el('div', 'vx-nd__advice');
      advice.setAttribute('aria-live', 'polite');
      advice.append(el('p', 'vx-gtp__p', pick[2]));
      if (pick[3]) {
        const a = el('a', 'vx-gtp__btn', pick[4]);
        if (pick[3] === 'plate') {
          a.href = ND_PLATE_PATH[lang] + '?country=' + pick[0];
        } else {
          a.href = pick[3];
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        const actions = el('div', 'vx-gtp__actions');
        actions.append(a);
        advice.append(actions);
      }
      body.append(advice);
    }
    body.append(el('p', 'vx-gtp__note', T.note));
    nd.card.replaceChildren(head, body);
    if (focusEl) setTimeout(() => { try { focusEl.focus(); } catch (e) { /* ignore */ } }, 0);
  }

  // Plate check opened from that card (?country=IT or NL): choose the country once it is listed.
  function prefillPlateCountry() {
    let code = null;
    try { code = new URLSearchParams(location.search).get('country'); } catch (e) { return; }
    if (!code || !/^(IT|NL)$/.test(code)) return;
    let tries = 0;
    (function attempt() {
      const select = document.getElementById('plate-country');
      const option = select && [...select.options].find((o) => o.value === code);
      if (!option) { if (++tries < 60) setTimeout(attempt, 200); return; }
      if (select.value === code) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, code);
      select.dispatchEvent(new Event('change', { bubbles: true }));
      setTimeout(() => { const plate = document.getElementById('licence-plate'); if (plate) try { plate.focus(); } catch (e) { /* ignore */ } }, 50);
    })();
  }

  // ---------- 7. (2026-12-27) ГО / ГТП / vignette reminders ----------
  // Under a Bulgarian plate result (after the ИААА card): the end dates the checks found, an email
  // box and consent. /api/remind.php emails a confirmation link; once confirmed, reminders go out
  // 14 and 3 days before each date. Analytics (consent only): reminder_signup with which dates were
  // included, never the email or the plate.
  const REM_TEXTS = {
    bg: {
      title: 'Напомняне преди изтичане',
      intro: 'Ще ви пишем по имейл 14 и 3 дни преди тези дати:',
      go: 'Гражданска отговорност', gtp: 'Технически преглед', vignette: 'Винетка', until: 'до',
      gtpHint: 'Провери техническия преглед по-горе, за да добавиш и неговата дата.',
      email: 'Имейл',
      consent: 'Съгласен съм VINTRAX да пази имейла ми, номера и тези дати, за да ми изпрати напомнянията. Мога да ги спра от всяко писмо. ',
      privacy: 'Поверителност', privacyHref: '/poveritelnost/',
      submit: 'Напомни ми', sending: 'Изпраща се…',
      sent: (email) => `Изпратихме писмо за потвърждение до ${email}. Напомнянията започват, след като натиснете линка в него. Проверете и папка „Спам“.`,
      again: 'Друг имейл',
      errors: {
        invalid_email: 'Провери имейла.', consent_required: 'Отбележи съгласието, за да продължиш.',
        too_many: 'Твърде много заявки. Опитай отново по-късно.', no_dates: 'Няма предстоящи дати за напомняне.',
        too_fast: 'Опитай отново след секунда.', default: 'Заявката не можа да се изпрати. Опитай отново след малко.',
      },
    },
    en: {
      title: 'Reminder before expiry',
      intro: 'We will email you 14 and 3 days before these dates:',
      go: 'Third-party liability (GO)', gtp: 'Technical inspection', vignette: 'Vignette', until: 'until',
      gtpHint: 'Check the technical inspection above to add its date too.',
      email: 'Email',
      consent: 'I agree that VINTRAX keeps my email, the plate and these dates to send the reminders. I can stop them from any email. ',
      privacy: 'Privacy', privacyHref: '/en/privacy/',
      submit: 'Remind me', sending: 'Sending…',
      sent: (email) => `We sent a confirmation email to ${email}. Reminders start once you click the link in it. Check your Spam folder too.`,
      again: 'Use another email',
      errors: {
        invalid_email: 'Check the email address.', consent_required: 'Tick the consent box to continue.',
        too_many: 'Too many requests. Try again later.', no_dates: 'There are no upcoming dates to remind you of.',
        too_fast: 'Try again in a second.', default: 'The request could not be sent. Try again shortly.',
      },
    },
    it: {
      title: 'Promemoria prima della scadenza',
      intro: 'Ti scriveremo (in inglese) 14 e 3 giorni prima di queste date:',
      go: 'RC auto (GO)', gtp: 'Revisione tecnica', vignette: 'Vignetta', until: 'fino al',
      gtpHint: 'Verifica la revisione tecnica qui sopra per aggiungere anche la sua data.',
      email: 'Email',
      consent: 'Accetto che VINTRAX conservi la mia email, la targa e queste date per inviare i promemoria. Posso interromperli da qualsiasi email. ',
      privacy: 'Privacy', privacyHref: '/it/privacy/',
      submit: 'Avvisami', sending: 'Invio…',
      sent: (email) => `Abbiamo inviato un'email di conferma a ${email}. I promemoria partono quando clicchi il link al suo interno. Controlla anche la cartella Spam.`,
      again: "Usa un'altra email",
      errors: {
        invalid_email: "Controlla l'indirizzo email.", consent_required: 'Spunta la casella del consenso per continuare.',
        too_many: 'Troppe richieste. Riprova più tardi.', no_dates: 'Non ci sono date imminenti per cui avvisarti.',
        too_fast: 'Riprova tra un secondo.', default: 'Impossibile inviare la richiesta. Riprova tra poco.',
      },
    },
    de: {
      title: 'Erinnerung vor dem Ablauf',
      intro: 'Wir schreiben Ihnen (auf Englisch) 14 und 3 Tage vor diesen Daten:',
      go: 'Kfz-Haftpflicht (GO)', gtp: 'Technische Prüfung', vignette: 'Vignette', until: 'bis',
      gtpHint: 'Fragen Sie oben die technische Prüfung ab, um auch deren Datum hinzuzufügen.',
      email: 'E-Mail',
      consent: 'Ich bin einverstanden, dass VINTRAX meine E-Mail-Adresse, das Kennzeichen und diese Daten speichert, um die Erinnerungen zu senden. Ich kann sie aus jeder E-Mail heraus beenden. ',
      privacy: 'Datenschutz', privacyHref: '/de/datenschutz/',
      submit: 'Erinnern', sending: 'Wird gesendet…',
      sent: (email) => `Wir haben eine Bestätigungs-E-Mail an ${email} gesendet. Die Erinnerungen starten, sobald Sie auf den Link darin klicken. Sehen Sie auch im Spam-Ordner nach.`,
      again: 'Andere E-Mail-Adresse verwenden',
      errors: {
        invalid_email: 'Prüfen Sie die E-Mail-Adresse.', consent_required: 'Setzen Sie das Häkchen bei der Einwilligung, um fortzufahren.',
        too_many: 'Zu viele Anfragen. Versuchen Sie es später erneut.', no_dates: 'Es gibt keine bevorstehenden Daten für eine Erinnerung.',
        too_fast: 'Versuchen Sie es in einer Sekunde erneut.', default: 'Die Anfrage konnte nicht gesendet werden. Versuchen Sie es gleich noch einmal.',
      },
    },
    nl: {
      title: 'Herinnering voordat het verloopt',
      intro: 'We mailen je (in het Engels) 14 en 3 dagen voor deze data:',
      go: 'WA-verzekering (GO)', gtp: 'Technische keuring', vignette: 'Vignet', until: 'tot',
      gtpHint: 'Controleer hierboven de technische keuring om ook die datum toe te voegen.',
      email: 'E-mail',
      consent: 'Ik ga ermee akkoord dat VINTRAX mijn e-mailadres, het kenteken en deze data bewaart om de herinneringen te sturen. Ik kan ze vanuit elke e-mail stoppen. ',
      privacy: 'Privacy', privacyHref: '/nl/privacy/',
      submit: 'Herinner me', sending: 'Bezig met versturen…',
      sent: (email) => `We hebben een bevestigingsmail gestuurd naar ${email}. De herinneringen starten zodra je op de link erin klikt. Kijk ook in je spammap.`,
      again: 'Ander e-mailadres gebruiken',
      errors: {
        invalid_email: 'Controleer het e-mailadres.', consent_required: 'Vink het toestemmingsvakje aan om verder te gaan.',
        too_many: 'Te veel aanvragen. Probeer het later opnieuw.', no_dates: 'Er zijn geen komende data om je aan te herinneren.',
        too_fast: 'Probeer het over een seconde opnieuw.', default: 'De aanvraag kon niet worden verstuurd. Probeer het zo opnieuw.',
      },
    },
  };
  const REM_CSS = [
    '.vx-rem__list{margin:10px 0 0;padding:0;list-style:none;display:grid;gap:6px}',
    '.vx-rem__list li{font-size:14px;line-height:1.5;color:#0F172A}',
    '.vx-rem__list b{font-weight:700}',
    '.vx-rem__form{margin-top:16px;display:grid;gap:12px;max-width:520px}',
    '.vx-rem__input{display:block;margin-top:6px;width:100%;height:44px;box-sizing:border-box;padding:0 12px;border:1px solid #CBD5E1;border-radius:9px;font:500 16px/1 var(--font-body,Inter,system-ui,sans-serif);color:#0F172A;background:#fff}',
    '.vx-rem__input:focus-visible{outline:3px solid #93B4FF;outline-offset:2px}',
    '.vx-rem__check{display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.5;color:#334155;cursor:pointer}',
    '.vx-rem__check input{margin:2px 0 0;width:18px;height:18px;flex:none;accent-color:#0047FF}',
    '.vx-rem__check a{color:#0047FF}',
    '.vx-rem__hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}',
    '.vx-rem__ok{margin:14px 0 0;padding:12px 14px;border-radius:10px;background:#ECFDF5;color:#065F46;font-size:14px;line-height:1.5}',
    '.vx-rem .vx-gtp__actions{margin-top:0}',
  ].join('\n');
  let remStyled = false;
  const rem = { plate: null, dates: {}, card: null, lang: null, sig: '', phase: 'form', email: '', consent: false, error: null, busy: false, sentTo: '', shownAt: 0 };

  // The formats the sources use: 2027-03-01, 01.03.2027 (time parts ignored).
  function remIso(text) {
    const s = String(text || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(s);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
  }
  function remToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function remOnPlate(plate, checks) {
    const p = String(plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!p) return;
    if (p !== rem.plate) {
      if (rem.card) rem.card.remove();
      Object.assign(rem, { plate: p, dates: {}, card: null, sig: '', phase: 'form', error: null, busy: false, sentTo: '', shownAt: 0 });
    }
    const ins = checks && checks.insurance;
    const vig = checks && checks.vignette;
    rem.dates.go = ins && ins.status === 'active' ? remIso(ins.validTo) : null;
    rem.dates.vignette = vig && (vig.status === 'active' || vig.status === 'not_started') ? remIso(vig.validTo) : null;
  }

  // Upcoming dates known for the plate on screen; the inspection date once the ИААА check found one.
  function remKnown() {
    const today = remToday();
    const r = gtp.plate === rem.plate ? gtp.result : null;
    const dates = { go: rem.dates.go, gtp: r && r.valid === true ? remIso(r.validUntil) : null, vignette: rem.dates.vignette };
    for (const k of Object.keys(dates)) if (!dates[k] || dates[k] <= today) delete dates[k];
    return dates;
  }

  function remRender() {
    gtpStyle();
    if (!remStyled) { const st = document.createElement('style'); st.textContent = REM_CSS; document.head.appendChild(st); remStyled = true; }
    const lang = curLang();
    const T = REM_TEXTS[lang];
    const dates = remKnown();
    const card = el('section', 'vx-gtp vx-rem');
    card.setAttribute('aria-labelledby', 'vx-rem-title');
    const head = el('div', 'vx-gtp__head');
    const h = el('h3', 'vx-gtp__title', T.title);
    h.id = 'vx-rem-title';
    head.append(h);
    const body = el('div', 'vx-gtp__body');
    body.append(el('p', 'vx-gtp__p', T.intro));
    const list = el('ul', 'vx-rem__list');
    for (const k of ['go', 'gtp', 'vignette']) {
      if (!dates[k]) continue;
      const li = el('li');
      li.append(el('b', '', T[k]), document.createTextNode(` — ${T.until} ${fmtDate(dates[k])}`));
      list.append(li);
    }
    body.append(list);
    if (!dates.gtp && rem.phase !== 'sent') body.append(el('p', 'vx-gtp__note', T.gtpHint));
    if (rem.phase === 'sent') {
      const ok = el('p', 'vx-rem__ok', T.sent(rem.sentTo));
      ok.setAttribute('role', 'status');
      const again = el('button', 'vx-gtp__link', T.again);
      again.type = 'button';
      again.addEventListener('click', () => { rem.phase = 'form'; rem.email = ''; remRender(); remPlace(); });
      const row = el('div', 'vx-gtp__actions');
      row.style.marginTop = '12px';
      row.append(again);
      body.append(ok, row);
    } else {
      const form = el('form', 'vx-rem__form');
      form.noValidate = true;
      const field = el('div');
      const label = el('label', 'vx-gtp__label', T.email);
      label.htmlFor = 'vx-rem-email';
      const input = el('input', 'vx-rem__input');
      Object.assign(input, { id: 'vx-rem-email', type: 'email', name: 'email', autocomplete: 'email', inputMode: 'email', value: rem.email, required: true });
      input.addEventListener('input', () => { rem.email = input.value; });
      field.append(label, input);
      const hp = el('div', 'vx-rem__hp');
      hp.setAttribute('aria-hidden', 'true');
      const trap = el('input');
      Object.assign(trap, { type: 'text', name: 'website', tabIndex: -1, autocomplete: 'off' });
      hp.append(trap);
      const check = el('label', 'vx-rem__check');
      const tick = el('input');
      tick.type = 'checkbox';
      tick.checked = rem.consent;
      tick.addEventListener('change', () => { rem.consent = tick.checked; });
      const words = el('span', '', T.consent);
      const link = el('a', '', T.privacy);
      Object.assign(link, { href: T.privacyHref, target: '_blank', rel: 'noopener' });
      words.append(link);
      check.append(tick, words);
      const actions = el('div', 'vx-gtp__actions');
      const btn = el('button', 'vx-gtp__btn', rem.busy ? T.sending : T.submit);
      btn.type = 'submit';
      btn.disabled = rem.busy;
      actions.append(btn);
      form.append(field, hp, check, actions);
      if (rem.error) {
        const msg = el('p', 'vx-gtp__msg', rem.error);
        msg.setAttribute('role', 'alert');
        msg.style.margin = '0';
        form.append(msg);
      }
      form.addEventListener('submit', (e) => { e.preventDefault(); remSubmit(trap.value); });
      body.append(form);
    }
    card.append(head, body);
    if (rem.card && rem.card.isConnected) rem.card.replaceWith(card);
    rem.card = card;
    rem.lang = lang;
    rem.sig = JSON.stringify(dates);
    if (!rem.shownAt) rem.shownAt = Date.now();
  }

  function remPlace() {
    const anchor = gtpAnchor();
    const dates = rem.plate && gtp.plate === rem.plate ? remKnown() : {};
    if (!anchor || !Object.keys(dates).length) {
      if (rem.card) { rem.card.remove(); rem.card = null; }
      return;
    }
    if (!rem.card || rem.lang !== curLang() || (rem.phase === 'form' && !rem.busy && rem.sig !== JSON.stringify(dates))) remRender();
    const after = gtp.card && gtp.card.isConnected && gtp.card.previousElementSibling === anchor ? gtp.card : anchor;
    if (rem.card.previousElementSibling !== after) after.after(rem.card);
  }

  async function remSubmit(website) {
    if (rem.busy) return;
    const lang = curLang();
    const T = REM_TEXTS[lang];
    const email = rem.email.trim();
    const dates = remKnown();
    let error = null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = 'invalid_email';
    else if (!rem.consent) error = 'consent_required';
    else if (!Object.keys(dates).length) error = 'no_dates';
    if (!error) {
      rem.busy = true; rem.error = null; remRender(); remPlace();
      error = 'default';
      try {
        const res = await origFetch('/api/remind.php', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, cache: 'no-store',
          body: JSON.stringify({ email, plate: rem.plate, dates, lang: mailLang(lang), consent: true, website: website || '', elapsed: Date.now() - rem.shownAt }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.ok) {
          error = null;
          rem.phase = 'sent'; rem.sentTo = email;
          track('reminder_signup', { reminder_items: Object.keys(dates).join(',') });
        } else if (data && typeof data.error === 'string') error = data.error;
      } catch (e) { /* network: default message */ }
      rem.busy = false;
    }
    rem.error = error ? (T.errors[error] || T.errors.default) : null;
    remRender(); remPlace();
    if (error === 'invalid_email') { const i = rem.card && rem.card.querySelector('#vx-rem-email'); if (i) i.focus(); }
  }

  // ---------- 6. (2026-12-27) hourly check of the data sources ----------
  // InfinityFree has no scheduled jobs, so visitors' browsers start it: once per browser session, a
  // quiet request to /api/health.php with nothing in it. The server answers from its cache and asks
  // the sources again (and emails the owner if one is down) only when the last check is an hour old.
  function healthPing() {
    try {
      if (sessionStorage.getItem('vx_hc')) return;
      sessionStorage.setItem('vx_hc', '1');
    } catch (e) { return; }
    setTimeout(() => { origFetch('/api/health.php', { cache: 'no-store', credentials: 'same-origin' }).catch(() => {}); }, 5000);
  }

  // ---------- 8. (2026-12-27) link to the statistics page in the footer ----------
  // Added next to "За сайта" / "About" once React has taken over the footer (adding it earlier would
  // not match the page React expects). The statistics pages are plain HTML and already have it.
  function statsLink() {
    try {
      const lang = curLang();
      const href = lang === 'bg' ? '/statistika/' : '/en/statistics/';
      if (document.querySelector('footer a[href="' + href + '"]')) return;
      const ABOUT = { bg: '/za-saita/', en: '/en/about/', it: '/it/chi-siamo/', de: '/de/ueber-uns/', nl: '/nl/over-ons/' };
      const LABEL = { bg: 'Статистика', en: 'Statistics', it: 'Statistiche (EN)', de: 'Statistik (EN)', nl: 'Statistieken (EN)' };
      const about = document.querySelector('footer a[href="' + ABOUT[lang] + '"]');
      if (!about) return;
      const root = document.getElementById('root');
      const prerendered = root && root.getAttribute('data-prerendered') === 'true';
      if (prerendered && !Object.keys(about).some((key) => key.startsWith('__reactProps'))) return;
      const link = document.createElement('a');
      link.className = about.className;
      link.href = href;
      link.textContent = LABEL[lang];
      if (lang !== 'bg' && lang !== 'en') link.hreflang = 'en';
      about.insertAdjacentElement('afterend', link);
    } catch (e) { /* never break the page */ }
  }

  // ---------- 9. (2026-12-31) checked cars: compare and reopen ----------
  // Every VIN checked during the visit, with its main answers, so a buyer comparing listings can
  // switch between cars. Shown under the board after two checks, and on the home page under the
  // search once a check was closed. Kept only in this tab's memory unless the visitor ticks
  // "keep on this device" (then in this browser's localStorage, vx_garage). Nothing is sent anywhere.
  // Analytics (consent only): garage_open, garage_keep, garage_clear with the list size, never VINs.
  const GAR_TEXTS = {
    bg: {
      title: 'Сравни проверените коли', recent: 'Последните ти проверки', car: 'Автомобил', mileage: 'Пробег', insurance: 'ГО', inspection: 'Преглед',
      open: 'Отвори справката', current: 'на екрана', keep: 'Запомни ги на това устройство', clear: 'Изчисти списъка',
      memory: 'Списъкът е само в този раздел и изчезва, когато го затвориш.', stored: 'Списъкът е запазен в този браузър. Не се изпраща никъде.',
      unknownCar: 'Неразпознат автомобил', yes: 'валидна', no: 'няма', ok: 'валиден', late: 'изтекъл', none: 'няма записи', km: 'км',
    },
    en: {
      title: 'Compare the cars you checked', recent: 'Your recent checks', car: 'Car', mileage: 'Mileage', insurance: 'Liability', inspection: 'Inspection',
      open: 'Open the report', current: 'on screen', keep: 'Remember them on this device', clear: 'Clear the list',
      memory: 'The list stays only in this tab and disappears when you close it.', stored: 'The list is saved in this browser. It is not sent anywhere.',
      unknownCar: 'Unrecognised car', yes: 'valid', no: 'none', ok: 'valid', late: 'overdue', none: 'no records', km: 'km',
    },
    it: {
      title: 'Confronta le auto verificate', recent: 'Le tue ultime verifiche', car: 'Auto', mileage: 'Chilometri', insurance: 'RC', inspection: 'Revisione',
      open: 'Apri il report', current: 'sullo schermo', keep: 'Ricordale su questo dispositivo', clear: "Svuota l'elenco",
      memory: "L'elenco resta solo in questa scheda e sparisce quando la chiudi.", stored: "L'elenco è salvato in questo browser. Non viene inviato da nessuna parte.",
      unknownCar: 'Auto non riconosciuta', yes: 'valida', no: 'nessuna', ok: 'valida', late: 'scaduta', none: 'nessun dato', km: 'km',
    },
    de: {
      title: 'Geprüfte Autos vergleichen', recent: 'Ihre letzten Abfragen', car: 'Auto', mileage: 'Kilometer', insurance: 'Haftpflicht', inspection: 'Prüfung',
      open: 'Bericht öffnen', current: 'angezeigt', keep: 'Auf diesem Gerät merken', clear: 'Liste leeren',
      memory: 'Die Liste bleibt nur in diesem Tab und verschwindet, wenn Sie ihn schließen.', stored: 'Die Liste ist in diesem Browser gespeichert. Sie wird nirgendwohin gesendet.',
      unknownCar: 'Nicht erkanntes Auto', yes: 'gültig', no: 'keine', ok: 'gültig', late: 'abgelaufen', none: 'keine Einträge', km: 'km',
    },
    nl: {
      title: 'Vergelijk de gecheckte auto’s', recent: 'Je laatste checks', car: 'Auto', mileage: 'Kilometerstand', insurance: 'WA', inspection: 'Keuring',
      open: 'Rapport openen', current: 'op het scherm', keep: 'Onthoud ze op dit apparaat', clear: 'Lijst wissen',
      memory: 'De lijst blijft alleen in dit tabblad en verdwijnt als je het sluit.', stored: 'De lijst is opgeslagen in deze browser. Hij wordt nergens naartoe gestuurd.',
      unknownCar: 'Onbekende auto', yes: 'geldig', no: 'geen', ok: 'geldig', late: 'verlopen', none: 'geen gegevens', km: 'km',
    },
  };
  const GAR_CSS = [
    '.vx-gar{margin-top:14px;border:1px solid #E2E8F0;border-radius:14px;background:#fff;font-family:var(--font-body,Inter,system-ui,sans-serif);color:#0F172A}',
    '.vx-gar > summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;font-weight:700;font-size:15px}',
    '.vx-gar > summary::-webkit-details-marker{display:none}.vx-gar > summary::marker{content:""}',
    '.vx-gar > summary::after{content:"";width:9px;height:9px;border-right:2px solid #64748B;border-bottom:2px solid #64748B;transform:rotate(45deg);transition:transform .2s;flex:none;margin-right:4px}',
    '.vx-gar[open] > summary::after{transform:rotate(-135deg)}',
    '.vx-gar > summary:focus-visible{outline:3px solid #93B4FF;outline-offset:-3px;border-radius:14px}',
    '.vx-gar__count{display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;margin-left:8px;padding:0 7px;border-radius:999px;background:#EEF2FF;color:#0047FF;font-size:12px}',
    '.vx-gar__body{padding:0 16px 14px}',
    '.vx-gar--home{margin:28px auto 0;max-width:64rem;box-sizing:border-box}',
    '.vx-gar--home .vx-gar__title{margin:0;padding:14px 16px 4px;font-family:var(--font-heading,sans-serif);font-size:18px;font-weight:800}',
    '.vx-gar__wrap{padding:0 16px}@media (min-width:640px){.vx-gar__wrap{padding:0 24px}}',
    '.vx-gar__head,.vx-gar__row{display:grid;grid-template-columns:minmax(0,2.2fr) minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr);gap:10px;align-items:center}',
    '.vx-gar__head{padding:6px 10px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748B;border-bottom:1px solid #E2E8F0}',
    '.vx-gar__row{width:100%;box-sizing:border-box;margin:0;padding:10px;border:0;border-bottom:1px solid #F1F5F9;background:none;text-align:left;font:inherit;color:inherit;cursor:pointer;border-radius:10px}',
    'button.vx-gar__row:hover{background:#F8FAFC}',
    'button.vx-gar__row:focus-visible{outline:3px solid #93B4FF;outline-offset:-3px}',
    '.vx-gar__row.is-current{background:#F5F8FF;cursor:default}',
    '.vx-gar__car{display:flex;flex-direction:column;min-width:0}',
    '.vx-gar__name{font-weight:700;font-size:14px;line-height:1.35;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}',
    '.vx-gar__vin{margin-top:2px;font-family:var(--font-mono,monospace);font-size:11.5px;color:#64748B;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.vx-gar__tag{display:inline-block;white-space:nowrap;margin-left:6px;padding:1px 7px;border-radius:999px;background:#0047FF;color:#fff;font:700 10px/1.6 var(--font-body,Inter,system-ui,sans-serif);vertical-align:1px}',
    '.vx-gar__cell{display:flex;align-items:center;gap:7px;min-width:0;font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.vx-gar__k{display:none}',
    '.vx-dot{width:9px;height:9px;border-radius:50%;flex:none;background:#94A3B8}',
    '.vx-dot--good{background:#059669}.vx-dot--info{background:#0047FF}.vx-dot--warn{background:#D97706}.vx-dot--bad{background:#DC2626}',
    '.vx-gar__foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;margin-top:10px;font-size:12.5px;color:#475569}',
    '.vx-gar__keep{display:inline-flex;align-items:center;gap:8px;font-weight:600;color:#0F172A;cursor:pointer}',
    '.vx-gar__keep input{width:18px;height:18px;accent-color:#0047FF}',
    '.vx-gar__clear{border:0;background:none;padding:6px 0;font:600 12.5px/1 var(--font-body,Inter,system-ui,sans-serif);color:#B91C1C;cursor:pointer;text-decoration:underline}',
    '.vx-gar__note{flex-basis:100%;margin:0}',
    '@media (max-width:639px){.vx-gar__head{display:none}.vx-gar__row{grid-template-columns:1fr 1fr;gap:6px 12px;padding:12px 8px}.vx-gar__car{grid-column:1/-1}.vx-gar__k{display:inline;font-weight:500;color:#64748B}.vx-gar__cell{display:block;white-space:normal;line-height:1.4}.vx-gar__cell .vx-dot{display:inline-block;margin-right:7px;vertical-align:1px}}',
    '@media print{.vx-gar{display:none}}',
  ].join('\n');
  let garStyled = false;
  const gar = { items: [], keep: false, loaded: false, open: false };
  const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
  function garLoad() {
    if (gar.loaded) return;
    gar.loaded = true;
    try {
      gar.keep = localStorage.getItem('vx_garage_keep') === '1';
      if (!gar.keep) return;
      const list = JSON.parse(localStorage.getItem('vx_garage') || '[]');
      if (Array.isArray(list)) gar.items = list.filter((x) => x && typeof x === 'object' && VIN_RE.test(String(x.vin))).slice(0, 12);
    } catch (e) { gar.keep = false; }
  }
  function garSave() {
    if (!gar.keep) return;
    try { localStorage.setItem('vx_garage', JSON.stringify(gar.items.slice(0, 12))); } catch (e) { /* ignore */ }
  }
  function garSetKeep(on) {
    gar.keep = on;
    try {
      if (on) { localStorage.setItem('vx_garage_keep', '1'); garSave(); } else { localStorage.removeItem('vx_garage_keep'); localStorage.removeItem('vx_garage'); }
    } catch (e) { /* ignore */ }
  }
  // Updates the entry for the VIN on screen from whatever answers have arrived.
  function garRecord() {
    if (!state.vin) return;
    garLoad();
    const h = state.history, v = state.vehicle, i = state.insurance;
    let item = gar.items.find((x) => x.vin === state.vin);
    if (!item) { item = { vin: state.vin }; gar.items.unshift(item); }
    item.at = Date.now();
    if (v !== undefined) { item.name = vehicleName(v); item.year = vehicleYear(v); }
    if (h !== undefined) {
      const has = h && !h.error && h.found !== false && Array.isArray(h.inspections) && h.inspections.length;
      item.km = has ? (Number.isFinite(h.lastMileage) ? h.lastMileage : (h.inspections[0].kmCovered ?? null)) : null;
      item.verdict = has ? h.verdict : (h && h.found === false ? 'none' : 'error');
      item.tech = h && typeof h.techInspValid === 'boolean' ? h.techInspValid : null;
    }
    if (i !== undefined) {
      item.ins = i && !i.error ? (i.active === true ? 'yes' : 'no') : 'error';
      item.insTo = i && i.active === true ? fmtDate(i.validTo) : '';
    }
    gar.items.sort((a, b) => (b.at || 0) - (a.at || 0));
    gar.items = gar.items.slice(0, 12);
    garSave();
  }
  const verdictTone = (v) => ({ clean: 'info', rolled_back: 'bad', suspicious: 'warn' }[v] || 'muted');
  function garCell(key, text, tone) {
    const c = el('span', 'vx-gar__cell');
    c.append(el('span', 'vx-dot vx-dot--' + tone), el('span', 'vx-gar__k', key + ': '), document.createTextNode(text));
    return c;
  }
  // Opens another checked car: on the home page the VIN form runs it in place, elsewhere it goes home.
  function openVin(vin) {
    const home = /^\/(?:(?:en|it|de|nl)\/?)?$/.test(location.pathname);
    const input = document.querySelector('form input[autocapitalize="characters"]');
    const form = input && input.form;
    const button = form && form.querySelector('button[type="submit"]');
    if (home && input && button) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, vin);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      setTimeout(() => button.click(), 50);
      return;
    }
    gtpOpenReport(vin);
  }
  function garagePanel(lang, inReport) {
    garLoad();
    const n = gar.items.length;
    if (inReport ? n < 2 : n < 1) return null;
    if (!garStyled) { const st = document.createElement('style'); st.textContent = GAR_CSS; document.head.appendChild(st); garStyled = true; }
    const T = GAR_TEXTS[lang];
    const list = el('div', 'vx-gar__list');
    const head = el('div', 'vx-gar__head');
    head.setAttribute('aria-hidden', 'true');
    head.append(el('span', '', T.car), el('span', '', T.mileage), el('span', '', T.insurance), el('span', '', T.inspection));
    list.append(head);
    for (const item of gar.items) {
      const current = inReport && item.vin === state.vin;
      const row = el(current ? 'div' : 'button', 'vx-gar__row' + (current ? ' is-current' : ''));
      if (!current) {
        row.type = 'button';
        row.setAttribute('aria-label', `${T.open}: ${item.name || T.unknownCar}, VIN ${item.vin}`);
        row.addEventListener('click', () => { track('garage_open', { garage_size: gar.items.length, garage_place: inReport ? 'report' : 'home' }); openVin(item.vin); });
      }
      const car = el('span', 'vx-gar__car');
      const name = el('span', 'vx-gar__name', item.name || T.unknownCar);
      if (current) name.append(el('span', 'vx-gar__tag', T.current));
      car.append(name, el('span', 'vx-gar__vin', (item.year ? item.year + ' · ' : '') + item.vin));
      const km = Number.isFinite(item.km) ? fmtKm(item.km, lang, { km: T.km }) : (item.verdict === 'none' ? T.none : '—');
      const ins = item.ins === 'yes' ? T.yes + (item.insTo ? ' · ' + item.insTo : '') : item.ins === 'no' ? T.no : '—';
      const tech = item.tech === true ? T.ok : item.tech === false ? T.late : '—';
      row.append(car,
        garCell(T.mileage, km, verdictTone(item.verdict)),
        garCell(T.insurance, ins, item.ins === 'yes' ? 'good' : item.ins === 'no' ? 'warn' : 'muted'),
        garCell(T.inspection, tech, item.tech === true ? 'good' : item.tech === false ? 'warn' : 'muted'));
      list.append(row);
    }
    const foot = el('div', 'vx-gar__foot');
    const keepLabel = el('label', 'vx-gar__keep');
    const keep = el('input');
    keep.type = 'checkbox';
    keep.checked = gar.keep;
    keep.addEventListener('change', () => {
      garSetKeep(keep.checked);
      note.textContent = keep.checked ? T.stored : T.memory;
      track('garage_keep', { garage_keep: keep.checked ? 'on' : 'off', garage_size: gar.items.length });
    });
    keepLabel.append(keep, document.createTextNode(T.keep));
    const clear = el('button', 'vx-gar__clear', T.clear);
    clear.type = 'button';
    clear.addEventListener('click', () => {
      track('garage_clear', { garage_size: gar.items.length });
      gar.items = state.vin && inReport ? gar.items.filter((x) => x.vin === state.vin) : [];
      garSetKeep(false);
      render();
      garPlaceHome(true);
    });
    const note = el('p', 'vx-gar__note', gar.keep ? T.stored : T.memory);
    foot.append(keepLabel, clear, note);
    if (inReport) {
      const d = el('details', 'vx-gar');
      d.open = gar.open;
      d.addEventListener('toggle', () => { gar.open = d.open; if (d.open) track('garage_view', { garage_size: gar.items.length }); });
      const s = el('summary');
      const count = el('span', 'vx-gar__count', String(n));
      const label = el('span');
      label.append(document.createTextNode(T.title), count);
      s.replaceChildren(label);
      const body = el('div', 'vx-gar__body');
      body.append(list, foot);
      d.append(s, body);
      return d;
    }
    const wrap = el('div', 'vx-gar__wrap');
    wrap.dataset.lang = lang;
    wrap.dataset.n = String(n);
    const panel = el('section', 'vx-gar vx-gar--home');
    panel.setAttribute('aria-labelledby', 'vx-gar-title');
    const h = el('h2', 'vx-gar__title', T.recent);
    h.id = 'vx-gar-title';
    const body = el('div', 'vx-gar__body');
    body.append(list, foot);
    panel.append(h, body);
    wrap.append(panel);
    return wrap;
  }
  // Home page without a report: the list under the search, once React has taken over the page.
  let garHome = null;
  function garPlaceHome(force) {
    try {
      garLoad();
      const home = /^\/(?:(?:en|it|de|nl)\/?)?$/.test(location.pathname);
      const main = document.getElementById('main-content');
      const hero = main && main.firstElementChild;
      // Added only after React has hydrated the whole page (the footer comes last), so the page
      // still matches the prerendered HTML React expects.
      const foot = document.querySelector('footer a');
      const live = foot && Object.keys(foot).some((k) => k.startsWith('__reactProps'));
      if (!home || !hero || !live || findReport() || !gar.items.length) { if (garHome) { garHome.remove(); garHome = null; } return; }
      if (force || !garHome || garHome.dataset.lang !== curLang() || garHome.dataset.n !== String(gar.items.length)) {
        const p = garagePanel(curLang(), false);
        if (!p) { if (garHome) { garHome.remove(); garHome = null; } return; }
        if (garHome) garHome.replaceWith(p);
        garHome = p;
      }
      if (garHome.previousElementSibling !== hero) hero.after(garHome);
    } catch (e) { /* never break the page */ }
  }

  // ---------- 10. (2026-12-31) report action bar ----------
  // Once the visitor scrolls past the board, a slim bar keeps the answer and the main actions in
  // reach: back to the summary, share, new check. At the bottom of the screen, within thumb reach.
  // Analytics (consent only): report_dock with the action.
  const DOCK_TEXTS = {
    bg: { label: 'Действия за справката', top: 'Накратко', share: 'Сподели', copied: 'Линкът е копиран', again: 'Нова проверка' },
    en: { label: 'Report actions', top: 'Summary', share: 'Share', copied: 'Link copied', again: 'New check' },
    it: { label: 'Azioni del report', top: 'Riepilogo', share: 'Condividi', copied: 'Link copiato', again: 'Nuova verifica' },
    de: { label: 'Aktionen zum Bericht', top: 'Übersicht', share: 'Teilen', copied: 'Link kopiert', again: 'Neue Abfrage' },
    nl: { label: 'Acties voor het rapport', top: 'Overzicht', share: 'Delen', copied: 'Link gekopieerd', again: 'Nieuwe check' },
  };
  const DOCK_CSS = [
    '.vx-dock{position:fixed;z-index:45;left:50%;bottom:16px;display:flex;align-items:center;gap:6px;max-width:calc(100vw - 24px);box-sizing:border-box;padding:6px 6px 6px 14px;border:1px solid #E2E8F0;border-radius:999px;background:rgba(255,255,255,.97);box-shadow:0 10px 30px rgba(15,23,42,.18);font-family:var(--font-body,Inter,system-ui,sans-serif);transform:translate(-50%,160%);opacity:0;pointer-events:none;transition:transform .25s ease,opacity .25s ease}',
    '.vx-dock.is-on{transform:translate(-50%,0);opacity:1;pointer-events:auto}',
    '.vx-dock__state{display:flex;align-items:center;gap:8px;min-width:0;margin-right:4px;font-size:14px;font-weight:700;color:#0F172A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.vx-dock__btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 13px;border:0;border-radius:999px;background:#F1F5F9;color:#0F172A;font:600 13px/1 var(--font-body,Inter,system-ui,sans-serif);cursor:pointer;white-space:nowrap}',
    '.vx-dock__btn:hover{background:#E2E8F0}',
    '.vx-dock__btn--main{background:#0047FF;color:#fff}.vx-dock__btn--main:hover{background:#0039CC}',
    '.vx-dock__btn:focus-visible{outline:3px solid #93B4FF;outline-offset:2px}',
    '.vx-dock__btn svg{width:16px;height:16px;flex:none}',
    '.vx-dock__toast{position:absolute;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%);padding:6px 12px;border-radius:999px;background:#0F172A;color:#fff;font-size:12.5px;font-weight:600;white-space:nowrap}',
    '.vx-dock__toast:empty{display:none}',
    '@media (max-width:639px){.vx-dock{left:62px;right:10px;bottom:calc(12px + env(safe-area-inset-bottom,0px));max-width:none;justify-content:space-between;transform:translateY(160%)}.vx-dock.is-on{transform:none}.vx-dock__btn{width:42px;padding:0}.vx-dock__btn span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}}',
    '@media (prefers-reduced-motion:reduce){.vx-dock{transition:none}}',
    '@media print{.vx-dock{display:none}}',
  ].join('\n');
  const ICONS = {
    top: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>',
    again: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  };
  let dock = null, dockLang = null, dockTick = false, dockToastTimer = 0;
  function dockButton(kind, text, main, onClick) {
    const b = el('button', 'vx-dock__btn' + (main ? ' vx-dock__btn--main' : ''));
    b.type = 'button';
    b.innerHTML = ICONS[kind];
    b.append(el('span', '', text));
    b.setAttribute('aria-label', text);
    b.addEventListener('click', onClick);
    return b;
  }
  function dockBuild() {
    const lang = curLang();
    const T = DOCK_TEXTS[lang];
    const S = SHARE_TEXTS[lang];
    if (!dock) {
      const st = document.createElement('style');
      st.textContent = DOCK_CSS;
      document.head.appendChild(st);
      dock = el('div', 'vx-dock');
      dock.setAttribute('role', 'region');
      window.addEventListener('scroll', dockSchedule, { passive: true });
      window.addEventListener('resize', dockSchedule, { passive: true });
      document.body.appendChild(dock);
    }
    dockLang = lang;
    dock.setAttribute('aria-label', T.label);
    const stateEl = el('span', 'vx-dock__state');
    const toast = el('span', 'vx-dock__toast');
    toast.setAttribute('aria-live', 'polite');
    const top = dockButton('top', T.top, false, () => { track('report_dock', { dock_action: 'summary' }); if (box) jumpTo(box); });
    const share = dockButton('share', T.share, false, () => {
      track('report_dock', { dock_action: 'share' });
      const url = shareUrl(curLang(), state.vin);
      let native = false;
      try { native = typeof navigator.share === 'function' && window.matchMedia('(pointer:coarse)').matches; } catch (e) { native = false; }
      if (native) { try { navigator.share({ title: 'VINTRAX', text: `${S.text} (VIN ${state.vin})`, url }).catch(() => {}); } catch (e) { /* ignore */ } return; }
      const done = () => { toast.textContent = T.copied; clearTimeout(dockToastTimer); dockToastTimer = setTimeout(() => { toast.textContent = ''; }, 2200); };
      try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url).then(done, () => window.prompt(S.copy, url)); return; } } catch (e) { /* fall through */ }
      window.prompt(S.copy, url);
    });
    const again = dockButton('again', T.again, true, () => {
      track('report_dock', { dock_action: 'new_check' });
      const report = findReport();
      const header = report && report.querySelector('.report-section');
      const buttons = header ? header.querySelectorAll('.no-print button') : [];
      const reset = buttons[buttons.length - 1];
      if (reset) reset.click(); else window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    dock.replaceChildren(stateEl, top, share, again, toast);
    dockFill();
  }
  // The answer in the bar: the latest mileage with the verdict colour, or the verdict itself.
  function dockFill() {
    if (!dock) return;
    const lang = curLang();
    const T = TEXTS[lang];
    const [tone, value] = mileageTile(lang, T);
    const s = dock.querySelector('.vx-dock__state');
    if (!s) return;
    const name = vehicleName(state.vehicle);
    s.replaceChildren(el('span', 'vx-dot vx-dot--' + tone), document.createTextNode(value + (name && window.innerWidth >= 640 ? ' · ' + name : '')));
  }
  function consentOpen() {
    const host = document.getElementById('vx-consent');
    const card = host && host.shadowRoot && host.shadowRoot.querySelector('.card');
    return !!(card && card.isConnected && card.getClientRects().length);
  }
  function dockRefresh() {
    dockTick = false;
    if (!dock) return;
    const report = currentReport();
    let on = false;
    if (report && box && box.isConnected) {
      const b = box.getBoundingClientRect();
      const r = report.getBoundingClientRect();
      on = b.bottom < 0 && r.bottom > 160 && !consentOpen();
    }
    if (on && dockLang !== curLang()) dockBuild();
    dock.classList.toggle('is-on', on);
    dock.setAttribute('aria-hidden', on ? 'false' : 'true');
    dock.inert = !on;
  }
  function dockSchedule() {
    if (dockTick) return;
    dockTick = true;
    requestAnimationFrame(dockRefresh);
  }
  function dockUpdate() {
    try {
      if (!currentReport()) { if (dock) dockSchedule(); return; }
      if (!dock || dockLang !== curLang()) dockBuild(); else dockFill();
      dockSchedule();
    } catch (e) { /* never break the page */ }
  }

  // ---------- 11. (2026-12-31) easier VIN entry ----------
  // Pasting a whole line ("Рама: WVWZZZ1KZ8W123456, Golf") keeps just the VIN, and Cyrillic letters
  // that look like Latin ones (А, В, Е, К, М, Н, О, Р, С, Т, У, Х) become Latin while typing.
  // The site's own form then checks the VIN as usual. Analytics (consent only): vin_paste_cleaned.
  const isVinInput = (t) => t instanceof HTMLInputElement && t.getAttribute('autocapitalize') === 'characters'
    && t.id !== 'licence-plate' && !t.closest('.vx-gtp, .vx-gar, .vx-rem');
  const toLatin = (s) => String(s).toUpperCase().replace(/[АВЕКМНОРСТУХ]/g, (ch) => CYR[ch] || ch);
  function findVin(text) {
    const t = toLatin(text);
    const compact = t.replace(/[\s\-.]/g, '');
    if (/^[A-Z0-9]{17}$/.test(compact)) return compact;
    const single = t.match(/(?:^|[^A-Z0-9])([A-Z0-9]{17})(?![A-Z0-9])/);
    if (single) return single[1];
    for (const g of t.match(/(?:^|[^A-Z0-9])([A-Z0-9](?:[ -]?[A-Z0-9]){16})(?![A-Z0-9])/g) || []) {
      const c = g.replace(/[^A-Z0-9]/g, '');
      if (c.length === 17) return c;
    }
    return null;
  }
  const setValue = (input, v) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v);
  window.addEventListener('paste', (e) => {
    try {
      const input = e.target;
      if (!isVinInput(input) || !e.clipboardData) return;
      const text = e.clipboardData.getData('text') || '';
      const vin = findVin(text);
      if (!vin) return;
      if (text.toUpperCase().replace(/[\s-]/g, '') === vin) return; // the site handles a plain VIN itself
      e.preventDefault();
      setValue(input, vin);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      track('vin_paste_cleaned', {});
    } catch (err) { /* never break the page */ }
  }, true);
  window.addEventListener('input', (e) => {
    try {
      const input = e.target;
      if (!isVinInput(input) || !/[А-Яа-я]/.test(input.value)) return;
      const fixed = toLatin(input.value);
      if (fixed !== input.value.toUpperCase()) setValue(input, fixed);
    } catch (err) { /* never break the page */ }
  }, true);

  // ---------- 12. (2026-12-31) Dutch plates: where the full mileage readings are ----------
  // RDW's open data has only its verdict on the readings. Under a Dutch plate result: the free
  // RDW vehicle report (Voertuigrapport, for the owner or the trader) lists every reading, and for
  // cars registered in the Netherlands after import from Belgium (since 13 Jan 2025) or Germany
  // (since 3 Feb 2026) also the Belgian or German ones. While the car is still registered there,
  // RDW's own check tells whether today's reading fits. Analytics (consent only): rdw_tip_click.
  const NLT_TEXTS = {
    bg: {
      title: 'Къде са пълните показания на километража',
      p1: 'Публичните данни на RDW дават само оценка дали записите са последователни. Списъкът с всички показания и дати е в RDW-Voertuigrapport — безплатен доклад, който собственикът или търговецът в Нидерландия изтегля от сайта на RDW. Поискай го от продавача или вносителя.',
      p2: 'За коли, внесени в Нидерландия от Белгия след 13 януари 2025 г. или от Германия след 3 февруари 2026 г., докладът съдържа и белгийските или германските показания.',
      p3: 'Колата още е регистрирана в Нидерландия: на сайта на RDW можеш да провериш дали сегашният пробег се вписва в историята (въвеждаш номера и точния пробег, резултатът идва по имейл).',
      btn: 'Проверка на пробега в RDW', note: 'Външен сайт на нидерландски. VINTRAX не изпраща данни към него.',
    },
    en: {
      title: 'Where the full odometer readings are',
      p1: 'RDW’s public data only says whether the readings are consistent. The list of every reading with its date is in the RDW-Voertuigrapport, a free report the owner or the trader in the Netherlands downloads from the RDW website. Ask the seller or importer for it.',
      p2: 'For cars imported into the Netherlands from Belgium after 13 January 2025 or from Germany after 3 February 2026, the report also lists the Belgian or German readings.',
      p3: 'The car is still registered in the Netherlands: on the RDW website you can check whether today’s reading fits the history (enter the plate and the exact reading; the result comes by email).',
      btn: 'RDW odometer check', note: 'External website in Dutch. VINTRAX sends it no data.',
    },
    it: {
      title: 'Dove sono tutte le letture del contachilometri',
      p1: 'I dati pubblici RDW dicono solo se le letture sono coerenti. L’elenco di tutte le letture con le date è nel RDW-Voertuigrapport, un report gratuito che il proprietario o il commerciante nei Paesi Bassi scarica dal sito RDW. Chiedilo al venditore o all’importatore.',
      p2: 'Per le auto importate nei Paesi Bassi dal Belgio dopo il 13 gennaio 2025 o dalla Germania dopo il 3 febbraio 2026, il report contiene anche le letture belghe o tedesche.',
      p3: 'L’auto è ancora immatricolata nei Paesi Bassi: sul sito RDW puoi verificare se la lettura attuale è coerente con lo storico (inserisci targa e chilometri esatti; il risultato arriva via email).',
      btn: 'Verifica chilometri RDW', note: 'Sito esterno in olandese. VINTRAX non gli invia dati.',
    },
    de: {
      title: 'Wo die vollständigen Kilometerstände stehen',
      p1: 'Die öffentlichen RDW-Daten sagen nur, ob die Stände schlüssig sind. Die Liste aller Stände mit Datum steht im RDW-Voertuigrapport, einem kostenlosen Bericht, den der Halter oder der Händler in den Niederlanden auf der RDW-Website herunterlädt. Fragen Sie den Verkäufer oder Importeur danach.',
      p2: 'Bei Autos, die nach dem 13. Januar 2025 aus Belgien oder nach dem 3. Februar 2026 aus Deutschland in die Niederlande eingeführt wurden, enthält der Bericht auch die belgischen oder deutschen Stände.',
      p3: 'Das Auto ist noch in den Niederlanden zugelassen: Auf der RDW-Website können Sie prüfen, ob der heutige Stand zur Historie passt (Kennzeichen und genauen Stand eingeben, das Ergebnis kommt per E-Mail).',
      btn: 'RDW-Kilometerprüfung', note: 'Externe Website auf Niederländisch. VINTRAX sendet ihr keine Daten.',
    },
    nl: {
      title: 'Waar alle tellerstanden staan',
      p1: 'De openbare RDW-gegevens zeggen alleen of de standen logisch zijn. De lijst met alle standen en data staat in het RDW-Voertuigrapport, een gratis rapport dat de eigenaar of de handelaar in Nederland van de RDW-website downloadt. Vraag de verkoper of importeur erom.',
      p2: 'Bij auto’s die na 13 januari 2025 uit België of na 3 februari 2026 uit Duitsland in Nederland zijn ingevoerd, staan ook de Belgische of Duitse standen in het rapport.',
      p3: 'De auto staat nog in Nederland geregistreerd: op de RDW-website kun je controleren of de huidige stand in de historie past (kenteken en exacte stand invullen; de uitslag komt per e-mail).',
      btn: 'Tellerstand controleren bij de RDW', note: 'Externe website. VINTRAX stuurt er geen gegevens naartoe.',
    },
  };
  const nlt = { plate: null, exported: null, card: null, lang: null, styled: false };
  function nltAnchor() {
    if (!nlt.plate) return null;
    const main = document.querySelector('main.check-tool') || document.getElementById('main-content');
    if (!main) return null;
    const tag = [...main.querySelectorAll('span.font-mono')].find((s) => (s.textContent || '').replace(/\s/g, '') === nlt.plate + '·NL');
    return tag ? tag.closest('section') : null;
  }
  function nltRender() {
    gtpStyle();
    if (!nlt.styled) { const st = document.createElement('style'); st.textContent = '.vx-nlt .vx-gtp__p + .vx-gtp__p{margin-top:10px}'; document.head.appendChild(st); nlt.styled = true; }
    const lang = curLang();
    const T = NLT_TEXTS[lang];
    nlt.lang = lang;
    if (!nlt.card) { nlt.card = el('aside', 'vx-gtp vx-nlt'); nlt.card.setAttribute('aria-labelledby', 'vx-nlt-title'); }
    const head = el('div', 'vx-gtp__head');
    const title = el('p', 'vx-gtp__title', T.title);
    title.id = 'vx-nlt-title';
    head.append(title, el('p', 'vx-gtp__source', 'RDW · Nederland'));
    const body = el('div', 'vx-gtp__body');
    body.append(el('p', 'vx-gtp__p', T.p1), el('p', 'vx-gtp__p', T.p2));
    if (nlt.exported === false) {
      body.append(el('p', 'vx-gtp__p', T.p3));
      const a = el('a', 'vx-gtp__btn', T.btn);
      a.href = 'https://tellerstandcontroleren.rdw.nl/';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.addEventListener('click', () => track('rdw_tip_click', { rdw_link: 'odometer_check' }));
      const actions = el('div', 'vx-gtp__actions');
      actions.append(a);
      body.append(actions, el('p', 'vx-gtp__note', T.note));
    }
    nlt.card.replaceChildren(head, body);
  }
  function nltPlace() {
    try {
      const anchor = nltAnchor();
      if (!anchor) { if (nlt.card) { nlt.card.remove(); nlt.card = null; } return; }
      if (!nlt.card || nlt.lang !== curLang()) nltRender();
      if (nlt.card.previousElementSibling !== anchor) anchor.after(nlt.card);
    } catch (e) { /* never break the page */ }
  }

  // ---------- 13. (2026-12-31) more usage statistics (Analytics, consent only) ----------
  // What visitors use and where they get stuck; never a VIN, plate, email or typed number:
  //   report_section_view  which parts of a VIN report come into view (once per part and VIN);
  //   source_timing        how long each data source took and whether it answered;
  //   section_expand       which questions and fold-outs are opened (their label);
  //   language_switch      from and to which language;
  //   vin_input_invalid    a VIN form sent with a wrong VIN: its length and the kind of mistake;
  //   listing_compare_submit  the "does the listing mileage match" form is used (unit only);
  //   report_print / page_print, scroll_depth (25/50/75/100 % of a page),
  //   page_not_found (the missing address) and js_error (message and file, at most 3 per page).
  const pagePath = () => location.pathname.slice(0, 120);
  const seenSections = new Set();
  let sectionObserver = null;
  const watchedSections = new WeakSet();
  function sectionWatch() {
    try {
      if (!('IntersectionObserver' in window) || !currentReport()) return;
      if (!sectionObserver) {
        sectionObserver = new IntersectionObserver((entries) => {
          for (const e of entries) {
            if (!e.isIntersecting || !state.vin) continue;
            const part = e.target.id.replace(/^report-/, '');
            const key = state.vin + '|' + part;
            if (seenSections.has(key)) continue;
            seenSections.add(key);
            track('report_section_view', { report_section: part, site_language: curLang() });
          }
        }, { threshold: 0.35 });
      }
      for (const id of ['report-vehicle', 'report-history', 'report-insurance', 'report-recalls']) {
        const node = document.getElementById(id);
        if (node && !watchedSections.has(node)) { watchedSections.add(node); sectionObserver.observe(node); }
      }
    } catch (e) { /* never break the page */ }
  }

  function sourceTiming(name, sent, ms, ok) {
    let api = name;
    if (name === 'check-plate') api += '_' + String(sent.country || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) + (sent.source === 'rta' ? '_rta' : '');
    track('source_timing', { source_api: api, duration_ms: Math.max(0, Math.round(ms)), source_ok: ok ? 1 : 0 });
  }

  document.addEventListener('toggle', (e) => {
    try {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.open || d.closest('.vx-gar, .vx-lang, .vx-gtp')) return;
      const s = d.querySelector('summary');
      const label = s ? (s.textContent || '').replace(/\s+/g, ' ').trim() : '';
      if (label) track('section_expand', { expand_label: label, page_path: pagePath(), site_language: curLang() });
    } catch (err) { /* ignore */ }
  }, true);

  document.addEventListener('click', (e) => {
    try {
      const a = e.target instanceof Element ? e.target.closest('a.vx-lang-item') : null;
      if (!a || a.getAttribute('aria-current') === 'true') return;
      track('language_switch', { language_from: curLang(), language_to: a.getAttribute('hreflang') || a.getAttribute('lang') || '', page_path: pagePath() });
    } catch (err) { /* ignore */ }
  }, true);

  document.addEventListener('submit', (e) => {
    try {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      const vinInput = [...form.querySelectorAll('input')].find(isVinInput);
      if (vinInput) {
        const v = toLatin(vinInput.value).replace(/[\s-]/g, '').replace(/I/g, '1').replace(/[OQ]/g, '0');
        if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(v)) {
          track('vin_input_invalid', { vin_length: v.length, invalid_reason: v.length === 0 ? 'empty' : v.length !== 17 ? 'length' : 'characters', site_language: curLang() });
        }
        return;
      }
      if (form.closest('#report-history')) {
        const unit = form.querySelector('select');
        track('listing_compare_submit', { mileage_unit: unit ? unit.value : '', site_language: curLang() });
      }
    } catch (err) { /* ignore */ }
  }, true);

  window.addEventListener('beforeprint', () => {
    if (currentReport()) track('report_print', { site_language: curLang() });
    else track('page_print', { page_path: pagePath() });
  });

  const scroll = { path: null, marks: new Set(), tick: false };
  function scrollDepth() {
    scroll.tick = false;
    try {
      if (scroll.path !== location.pathname) { scroll.path = location.pathname; scroll.marks = new Set(); }
      const doc = document.documentElement;
      const total = doc.scrollHeight - window.innerHeight;
      if (total < 400) return;
      const pct = (window.scrollY / total) * 100;
      for (const mark of [25, 50, 75, 100]) {
        if (pct + (mark === 100 ? 2 : 0) >= mark && !scroll.marks.has(mark)) {
          scroll.marks.add(mark);
          track('scroll_depth', { percent_scrolled: mark, page_path: pagePath() });
        }
      }
    } catch (e) { /* ignore */ }
  }
  window.addEventListener('scroll', () => { if (!scroll.tick) { scroll.tick = true; setTimeout(scrollDepth, 400); } }, { passive: true });

  let notFoundPath = null;
  function notFoundCheck() {
    if (/^404\b/.test(document.title || '') && notFoundPath !== location.pathname) {
      notFoundPath = location.pathname;
      track('page_not_found', { missing_path: pagePath(), page_referrer_host: (() => { try { return document.referrer ? new URL(document.referrer).host : ''; } catch (e) { return ''; } })() });
    }
  }

  let jsErrors = 0;
  window.addEventListener('error', (e) => {
    try {
      if (jsErrors >= 3 || !e || !e.message) return;
      const file = String(e.filename || '');
      if (file && !file.startsWith(location.origin)) return; // browser extensions and other sites
      if (/ResizeObserver loop/.test(e.message)) return;
      jsErrors += 1;
      track('js_error', { error_message: String(e.message).slice(0, 100), error_file: file.split('/').pop().split('?')[0].slice(0, 60), error_line: e.lineno || 0, page_path: pagePath() });
    } catch (err) { /* ignore */ }
  });

  // Keep the box next to the report as the app re-renders, and remove it when the report goes away.
  const start = () => {
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; place(); gtpPlace(); ndPlace(); remPlace(); statsLink(); nltPlace(); garPlaceHome(); recallTone(); dockUpdate(); sectionWatch(); notFoundCheck(); }, 300);
    }).observe(document.body, { childList: true, subtree: true });
    openPendingVin();
    prefillPlateCountry();
    setTimeout(notFoundCheck, 1500);
    healthPing();
    statsLink();
    [1500, 4000, 8000].forEach((ms) => setTimeout(statsLink, ms));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
