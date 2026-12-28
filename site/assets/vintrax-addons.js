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

  // ---------- summary box ----------
  const TEXTS = {
    bg: { title: 'Бързо обобщение', mileage: 'Последен записан пробег', inspection: 'преглед', year: 'Година на производство',
      yearNote: 'по VIN', none: 'няма записи от прегледи', unknown: 'не е разпозната', loading: 'проверява се…', km: 'км' },
    en: { title: 'Quick summary', mileage: 'Latest recorded mileage', inspection: 'inspection', year: 'Year of manufacture',
      yearNote: 'from the VIN', none: 'no inspection records', unknown: 'not recognised', loading: 'checking…', km: 'km' },
    it: { title: 'Riepilogo rapido', mileage: 'Ultimo chilometraggio registrato', inspection: 'revisione', year: 'Anno di produzione',
      yearNote: 'dal VIN', none: 'nessuna revisione registrata', unknown: 'non riconosciuto', loading: 'verifica in corso…', km: 'km' },
    de: { title: 'Kurzübersicht', mileage: 'Zuletzt erfasster Kilometerstand', inspection: 'Prüfung', year: 'Baujahr',
      yearNote: 'laut FIN', none: 'keine Prüfeinträge', unknown: 'nicht erkannt', loading: 'wird geprüft…', km: 'km' },
    nl: { title: 'Kort overzicht', mileage: 'Laatst geregistreerde kilometerstand', inspection: 'keuring', year: 'Bouwjaar',
      yearNote: 'volgens het VIN', none: 'geen keuringsgegevens', unknown: 'niet herkend', loading: 'bezig met controleren…', km: 'km' },
  };

  const CSS = [
    '.vx-sum{margin:0 auto;max-width:1180px;padding:0 24px;box-sizing:border-box}',
    '.vx-sum__card{margin-top:24px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0;border:1px solid #E2E8F0;border-radius:16px;background:#FFFFFF;box-shadow:0 1px 2px rgba(2,6,23,.06);overflow:hidden;font-family:var(--font-body,Inter,system-ui,sans-serif)}',
    '.vx-sum__head{grid-column:1/-1;padding:12px 20px;border-bottom:1px solid #E2E8F0;background:#F8FAFC;font-family:var(--font-mono,monospace);font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#0047FF}',
    '.vx-sum__item{padding:18px 20px;min-width:0}',
    '.vx-sum__item + .vx-sum__item{border-left:1px solid #E2E8F0}',
    '.vx-sum__label{margin:0;font-size:13px;color:#64748B}',
    '.vx-sum__value{margin:6px 0 0;font-family:var(--font-heading,sans-serif);font-size:26px;font-weight:800;line-height:1.15;color:#0F172A}',
    '.vx-sum__value--muted{font-family:var(--font-body,Inter,system-ui,sans-serif);font-size:16px;font-weight:600;color:#64748B}',
    '.vx-sum__note{margin:4px 0 0;font-size:13px;color:#475569}',
    '@media (max-width:639px){.vx-sum{padding:0 16px}.vx-sum__card{grid-template-columns:1fr}.vx-sum__item + .vx-sum__item{border-left:0;border-top:1px solid #E2E8F0}.vx-sum__value{font-size:22px}}',
    '@media print{.vx-sum__card{box-shadow:none}}',
  ].join('\n');
  let styleAdded = false;
  function addStyle() {
    if (styleAdded) return;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    styleAdded = true;
  }

  const state = { vin: null, history: undefined, vehicle: undefined };
  let box = null;

  const fmtKm = (n, lang, T) => new Intl.NumberFormat(LOCALES[lang] || 'bg-BG').format(n).replace(/ | /g, ' ') + ' ' + T.km;
  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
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

  function mileageValue(lang, T) {
    const h = state.history;
    if (h === undefined) return { value: T.loading, muted: true };
    if (!h || h.error || h.found === false || !Array.isArray(h.inspections) || !h.inspections.length) return { value: T.none, muted: true };
    const km = Number.isFinite(h.lastMileage) ? h.lastMileage : h.inspections[0].kmCovered;
    if (!Number.isFinite(km)) return { value: T.none, muted: true };
    const latest = h.inspections.find((i) => i && i.kmCovered === km && i.date) || h.inspections.find((i) => i && i.date);
    const date = latest ? (latest.dateLabel || fmtDate(latest.date)) : '';
    return { value: fmtKm(km, lang, T), note: date ? `${T.inspection} ${date}` : '' };
  }
  function yearValue(T) {
    const v = state.vehicle;
    if (v === undefined) return { value: T.loading, muted: true };
    // modelYear: full decoder; patternModelYear: read from the model code inside a European VIN.
    const y = v && !v.error ? String(v.modelYear || v.patternModelYear || '') : '';
    return y ? { value: y, note: T.yearNote } : { value: T.unknown, muted: true };
  }

  function item(label, data) {
    const wrap = el('div', 'vx-sum__item');
    wrap.append(el('p', 'vx-sum__label', label));
    wrap.append(el('p', 'vx-sum__value' + (data.muted ? ' vx-sum__value--muted' : ''), data.value));
    if (data.note) wrap.append(el('p', 'vx-sum__note', data.note));
    return wrap;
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
    card.append(el('p', 'vx-sum__head', T.title), item(T.mileage, mileageValue(lang, T)), item(T.year, yearValue(T)));
    box.replaceChildren(card, shareRow(lang, state.vin));
    if (box.nextElementSibling !== report) report.before(box);
  }

  // ---------- watching the site's own API requests ----------
  const origFetch = window.fetch.bind(window);
  const apiName = (url) => {
    try {
      const u = new URL(url, location.href);
      if (u.origin !== location.origin) return null;
      const m = u.pathname.match(/^\/api\/(check-vin|decode-vin|check-insurance|check-plate)\.php$/);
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
      state.vin = String(sent.vin); state.history = undefined; state.vehicle = undefined;
      if (box) { box.remove(); box = null; }
    }
    p.then((res) => res.clone().json().then((data) => onAnswer(name, sent, data, res.ok, res.status)).catch(() => onAnswer(name, sent, null, false, res.status)))
      .catch(() => onAnswer(name, sent, null, false, 0));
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
      if (name === 'check-vin' && sent.vin === state.vin) { state.history = ok && data ? data : { error: true }; render(); setTimeout(ndPlace, 0); }
      if (name === 'decode-vin' && sent.vin === state.vin) { state.vehicle = ok && data ? data : { error: true }; render(); }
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
        ['DE', 'Германия', 'Германия няма безплатен публичен регистър с пробега. Поискай от продавача протоколите от прегледите (TÜV, DEKRA и др.), в които е записан пробегът, и сервизната история. Сравни датите и километрите с обявата.'],
        ['IT', 'Италия', 'Ако знаеш италианския номер (от документите или снимките в обявата), провери тук прегледите след 1 юни 2018 г. с километрите.', 'plate', 'Провери италианския номер'],
        ['FR', 'Франция', 'Поискай от продавача доклад HistoVec. Безплатен е, генерира го собственикът и го споделя с линк. Съдържа техническите прегледи и историята на пробега.', 'https://histovec.interieur.gouv.fr/', 'Към HistoVec'],
        ['BE', 'Белгия', 'В Белгия продавачът е длъжен да даде на купувача Car-Pass – документ с историята на пробега. Поискай го, преди да пътуваш за колата.', 'https://www.car-pass.be/en', 'Какво е Car-Pass'],
        ['NL', 'Нидерландия', 'Ако знаеш нидерландския номер, провери го тук: официални данни от RDW, включително оценка дали пробегът е логичен.', 'plate', 'Провери нидерландския номер'],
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
        ['DE', 'Germany', 'Germany has no free public mileage register. Ask the seller for the inspection reports (TÜV, DEKRA, etc.), which record the mileage, and the service history. Compare the dates and kilometres with the listing.'],
        ['IT', 'Italy', 'If you know the Italian plate (from the documents or the listing photos), check its inspections since 1 June 2018 with the recorded kilometres here.', 'plate', 'Check the Italian plate'],
        ['FR', 'France', 'Ask the seller for a HistoVec report. It is free, the owner creates it and shares it by link. It lists the technical inspections and the mileage history.', 'https://histovec.interieur.gouv.fr/', 'Go to HistoVec'],
        ['BE', 'Belgium', 'In Belgium the seller must give the buyer a Car-Pass, a document with the mileage history. Ask for it before you travel to see the car.', 'https://www.car-pass.be/en', 'What is Car-Pass'],
        ['NL', 'Netherlands', 'If you know the Dutch plate, check it here: official RDW data, including a judgement of whether the mileage is logical.', 'plate', 'Check the Dutch plate'],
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
        ['DE', 'Germania', "In Germania non esiste un registro pubblico gratuito dei chilometri. Chiedi al venditore i rapporti delle revisioni (TÜV, DEKRA, ecc.), che riportano i chilometri, e lo storico dei tagliandi. Confronta date e chilometri con l'annuncio."],
        ['IT', 'Italia', "Se conosci la targa italiana (dai documenti o dalle foto dell'annuncio), qui puoi verificare le revisioni dal 1° giugno 2018 con i chilometri registrati.", 'plate', 'Verifica la targa italiana'],
        ['FR', 'Francia', 'Chiedi al venditore un rapporto HistoVec. È gratuito, lo crea il proprietario e lo condivide tramite link. Elenca le revisioni tecniche e lo storico dei chilometri.', 'https://histovec.interieur.gouv.fr/', 'Vai a HistoVec'],
        ['BE', 'Belgio', "In Belgio il venditore deve consegnare all'acquirente il Car-Pass, un documento con lo storico dei chilometri. Chiedilo prima di partire per vedere l'auto.", 'https://www.car-pass.be/en', "Cos'è il Car-Pass"],
        ['NL', 'Paesi Bassi', 'Se conosci la targa olandese, verificala qui: dati ufficiali RDW, compreso un giudizio sulla coerenza dei chilometri.', 'plate', 'Verifica la targa olandese'],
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
        ['DE', 'Deutschland', 'In Deutschland gibt es kein kostenloses öffentliches Kilometerregister. Fragen Sie den Verkäufer nach den Prüfberichten (TÜV, DEKRA usw.), in denen der Kilometerstand steht, und nach dem Serviceheft. Vergleichen Sie Daten und Kilometer mit dem Inserat.'],
        ['IT', 'Italien', 'Wenn Sie das italienische Kennzeichen kennen (aus den Papieren oder den Fotos im Inserat), prüfen Sie hier die Prüfungen seit dem 1. Juni 2018 mit den erfassten Kilometerständen.', 'plate', 'Italienisches Kennzeichen prüfen'],
        ['FR', 'Frankreich', 'Bitten Sie den Verkäufer um einen HistoVec-Bericht. Er ist kostenlos, der Halter erstellt ihn und teilt ihn per Link. Er listet die technischen Prüfungen und die Kilometerhistorie.', 'https://histovec.interieur.gouv.fr/', 'Zu HistoVec'],
        ['BE', 'Belgien', 'In Belgien muss der Verkäufer dem Käufer einen Car-Pass übergeben, ein Dokument mit der Kilometerhistorie. Fragen Sie danach, bevor Sie zur Besichtigung fahren.', 'https://www.car-pass.be/en', 'Was ist der Car-Pass'],
        ['NL', 'Niederlande', 'Wenn Sie das niederländische Kennzeichen kennen, prüfen Sie es hier: offizielle RDW-Daten, einschließlich einer Bewertung, ob der Kilometerstand logisch ist.', 'plate', 'Niederländisches Kennzeichen prüfen'],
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
        ['DE', 'Duitsland', 'Duitsland heeft geen gratis openbaar kilometerregister. Vraag de verkoper om de keuringsrapporten (TÜV, DEKRA enz.), waarin de kilometerstand staat, en de onderhoudshistorie. Vergelijk de data en kilometers met de advertentie.'],
        ['IT', 'Italië', "Als je het Italiaanse kenteken kent (uit de papieren of de foto's in de advertentie), controleer hier de keuringen sinds 1 juni 2018 met de geregistreerde kilometerstanden.", 'plate', 'Italiaans kenteken controleren'],
        ['FR', 'Frankrijk', 'Vraag de verkoper om een HistoVec-rapport. Het is gratis, de eigenaar maakt het aan en deelt het via een link. Het toont de technische keuringen en de kilometerhistorie.', 'https://histovec.interieur.gouv.fr/', 'Naar HistoVec'],
        ['BE', 'België', 'In België moet de verkoper de koper een Car-Pass geven, een document met de kilometerhistorie. Vraag erom voordat je de auto gaat bekijken.', 'https://www.car-pass.be/nl', 'Wat is Car-Pass'],
        ['NL', 'Nederland', 'Als je het Nederlandse kenteken kent, controleer het hier: officiële RDW-gegevens, inclusief een oordeel of de kilometerstand logisch is.', 'plate', 'Nederlands kenteken controleren'],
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

  // Keep the box next to the report as the app re-renders, and remove it when the report goes away.
  const start = () => {
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; place(); gtpPlace(); ndPlace(); remPlace(); statsLink(); }, 300);
    }).observe(document.body, { childList: true, subtree: true });
    openPendingVin();
    prefillPlateCountry();
    healthPing();
    statsLink();
    [1500, 4000, 8000].forEach((ms) => setTimeout(statsLink, ms));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
