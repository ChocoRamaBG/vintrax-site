/* VINTRAX consent (2026-12-16). Replaces CookieYes.
   - Loads the AdSense tag for ca-pub-8952322399290626. That tag brings Google's certified consent
     banner (AdSense "Privacy & messaging"), which Google shows once the site is approved for ads.
   - Until Google's banner shows (site not approved yet, or Google's script blocked by an ad blocker),
     the site shows its own small banner, in the page's language (bg, en, it, de, nl), for Google Analytics only.
     Its choice is kept in the first-party cookie "vx_consent" for 6 months.
   - Google's choice (IAB TCF API, __tcfapi) always wins when there is one. Ads only ever use Google's
     choice: TCF Purpose 1 and Google (vendor 755). Analytics: TCF Purpose 1, or our banner's choice.
     Outside the EEA, UK and Switzerland Google reports gdprApplies false: no banner is needed.
   - Keeps the site's existing consent hooks working: window.getCkyConsent() and the
     "cookieyes_consent_update" event that the site's code already listens for. */
(() => {
  'use strict';

  const CLIENT = 'ca-pub-8952322399290626';
  const GOOGLE_VENDOR = 755; // Google Advertising Products in the IAB vendor list
  const COOKIE = 'vx_consent';
  const MAX_AGE = 60 * 60 * 24 * 182; // about 6 months, then ask again
  const WAIT_FOR_GOOGLE_MS = 2500;
  const nonce = (document.currentScript && document.currentScript.nonce) ||
    ((document.querySelector('script[nonce]') || {}).nonce) || '';

  // ---------- Google's banner (comes with the AdSense tag) ----------
  if (!document.querySelector('script[src*="adsbygoogle.js"]')) {
    const tag = document.createElement('script');
    tag.async = true;
    tag.crossOrigin = 'anonymous';
    if (nonce) tag.nonce = nonce;
    tag.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + CLIENT;
    (document.head || document.documentElement).appendChild(tag);
  }

  // ---------- state ----------
  const tcf = { seen: false, gdprApplies: null, decided: false, analytics: false, advertisement: false, uiShown: false };
  let own = readOwn(); // 'yes' | 'no' | null

  function readOwn() {
    try {
      const m = document.cookie.match(/(?:^|;\s*)vx_consent=([^;]+)/);
      const v = m && decodeURIComponent(m[1]);
      return v === 'analytics:yes' ? 'yes' : v === 'analytics:no' ? 'no' : null;
    } catch (e) { return null; }
  }
  function writeOwn(choice) {
    own = choice;
    try {
      document.cookie = COOKIE + '=' + encodeURIComponent('analytics:' + choice) + '; Max-Age=' + MAX_AGE +
        '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    } catch (e) { /* ignore */ }
  }
  function clearAnalyticsCookies() {
    try {
      const host = location.hostname.replace(/^www\./, '');
      document.cookie.split(';').map(c => c.trim().split('=')[0]).filter(n => /^_ga/.test(n)).forEach(n => {
        ['', '; Domain=' + host, '; Domain=.' + host].forEach(d => {
          document.cookie = n + '=; Max-Age=0; Path=/' + d;
        });
      });
    } catch (e) { /* ignore */ }
  }

  function current() {
    if (tcf.gdprApplies === false) return { decided: true, analytics: true, advertisement: true, source: 'outside-eea' };
    if (tcf.decided) return { decided: true, analytics: tcf.analytics, advertisement: tcf.advertisement, source: 'google' };
    if (own) return { decided: true, analytics: own === 'yes', advertisement: false, source: 'vintrax' };
    return { decided: false, analytics: false, advertisement: false, source: null };
  }

  function notify() {
    try {
      document.dispatchEvent(new Event('cookieyes_consent_update'));
      document.dispatchEvent(new CustomEvent('vx-consent', { detail: current() }));
    } catch (e) { /* old browsers */ }
  }

  function applyTcf(tcData) {
    if (!tcData || tcData.cmpStatus === 'error') return;
    tcf.seen = true;
    if (tcData.eventStatus === 'cmpuishown') { tcf.uiShown = true; hideBanner(); }
    if (tcData.gdprApplies === false) {
      tcf.gdprApplies = false; hideBanner(); hideButton();
    } else {
      tcf.gdprApplies = !!tcData.gdprApplies;
      const ready = tcData.eventStatus === 'tcloaded' || tcData.eventStatus === 'useractioncomplete';
      if (ready && tcData.tcString) {
        const purposes = (tcData.purpose && tcData.purpose.consents) || {};
        const vendors = (tcData.vendor && tcData.vendor.consents) || {};
        tcf.decided = true;
        tcf.analytics = purposes[1] === true;
        tcf.advertisement = purposes[1] === true && vendors[GOOGLE_VENDOR] === true;
        hideBanner(); showButton();
      }
    }
    notify();
  }

  // Same shape as CookieYes' getCkyConsent(), which the site's code reads.
  window.getCkyConsent = () => {
    const c = current();
    return { isUserActionCompleted: c.decided, categories: { necessary: true, analytics: c.analytics, advertisement: c.advertisement } };
  };
  window.vxAnalyticsAllowed = () => { const c = current(); return c.decided && c.analytics; };
  // Re-open the choice: Google's banner once it is in use, otherwise ours.
  window.vxOpenConsent = () => {
    if (tcf.decided || tcf.uiShown) {
      try {
        window.googlefc = window.googlefc || {};
        window.googlefc.callbackQueue = window.googlefc.callbackQueue || [];
        window.googlefc.callbackQueue.push(() => window.googlefc.showRevocationMessage());
        return;
      } catch (e) { /* fall back to ours */ }
    }
    showBanner(true);
  };

  // ---------- our banner ----------
  const TEXT = {
    bg: {
      title: 'Бисквитки',
      body: 'Използваме Google Analytics, за да виждаме кои проверки се ползват и да подобряваме сайта. Включва се само ако се съгласите. Бисквитките, нужни за работата на сайта, са винаги включени.',
      link: 'Политика за поверителност', href: '/poveritelnost/',
      no: 'Отказвам', yes: 'Приемам', settings: 'Настройки за бисквитки',
    },
    en: {
      title: 'Cookies',
      body: 'We use Google Analytics to see which checks people use and to improve the site. It only runs if you agree. Cookies the site needs to work are always on.',
      link: 'Privacy policy', href: '/en/privacy/',
      no: 'Decline', yes: 'Accept', settings: 'Cookie settings',
    },
    it: {
      title: 'Cookie',
      body: 'Usiamo Google Analytics per capire quali verifiche vengono usate e per migliorare il sito. Si attiva solo se acconsenti. I cookie necessari al funzionamento del sito sono sempre attivi.',
      link: 'Informativa sulla privacy', href: '/it/privacy/',
      no: 'Rifiuta', yes: 'Accetta', settings: 'Impostazioni dei cookie',
    },
    de: {
      title: 'Cookies',
      body: 'Wir nutzen Google Analytics, um zu sehen, welche Abfragen genutzt werden, und um die Website zu verbessern. Das läuft nur, wenn Sie zustimmen. Cookies, die für den Betrieb der Website nötig sind, sind immer aktiv.',
      link: 'Datenschutzerklärung', href: '/de/datenschutz/',
      no: 'Ablehnen', yes: 'Akzeptieren', settings: 'Cookie-Einstellungen',
    },
    nl: {
      title: 'Cookies',
      body: 'We gebruiken Google Analytics om te zien welke checks worden gebruikt en om de site te verbeteren. Dit staat alleen aan als je akkoord gaat. Cookies die de site nodig heeft om te werken, staan altijd aan.',
      link: 'Privacybeleid', href: '/nl/privacy/',
      no: 'Weigeren', yes: 'Accepteren', settings: 'Cookie-instellingen',
    },
  };
  const lang = () => { const m = location.pathname.match(/^\/(en|it|de|nl)(?:\/|$)/); return m ? m[1] : 'bg'; };

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .card { position: fixed; z-index: 2147483000; left: 16px; bottom: 16px; width: min(420px, calc(100vw - 32px));
      background: #fff; color: #0a0a0a; border: 1px solid #e2e8f0; border-radius: 14px;
      box-shadow: 0 12px 40px rgba(15, 23, 42, .18); padding: 18px 18px 16px;
      font: 400 14px/1.5 Inter, ui-sans-serif, system-ui, sans-serif; }
    h2 { margin: 0 0 6px; font: 800 16px/1.3 Manrope, Inter, ui-sans-serif, system-ui, sans-serif; color: #0a0a0a; }
    p { margin: 0 0 14px; color: #334155; }
    a { color: #0047ff; text-decoration: underline; text-underline-offset: 2px; }
    .row { display: flex; gap: 10px; }
    .row button { flex: 1; height: 44px; border-radius: 9px; cursor: pointer;
      font: 800 15px/1 Manrope, Inter, ui-sans-serif, system-ui, sans-serif; }
    .no { background: #fff; color: #0a0a0a; border: 1.5px solid #0a0a0a; }
    .yes { background: #0047ff; color: #fff; border: 1.5px solid #0047ff; }
    button:focus-visible, a:focus-visible { outline: 3px solid #93b4ff; outline-offset: 2px; }
    .fab { position: fixed; z-index: 2147482999; left: 14px; bottom: 14px; width: 40px; height: 40px; padding: 0;
      border-radius: 50%; border: 1px solid #e2e8f0; background: #fff; color: #0a0a0a; cursor: pointer;
      box-shadow: 0 4px 14px rgba(15, 23, 42, .16); display: flex; align-items: center; justify-content: center; }
    .fab svg { width: 22px; height: 22px; }
    @media (max-width: 520px) { .card { left: 8px; right: 8px; bottom: 8px; width: auto; } }
    @media print { .card, .fab { display: none; } }
  `;
  const COOKIE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9 3 3 0 0 1-3.5-3A3 3 0 0 1 14 5.5 3 3 0 0 1 12 3z"/><circle cx="8.5" cy="10.5" r=".9" fill="currentColor"/><circle cx="11" cy="15.5" r=".9" fill="currentColor"/><circle cx="15.5" cy="14" r=".9" fill="currentColor"/></svg>';

  let host = null, root = null, card = null, fab = null, shownLang = null, langTimer = null;

  function ensureRoot() {
    if (root) return root;
    if (!document.body) return null;
    host = document.createElement('div');
    host.id = 'vx-consent';
    document.body.appendChild(host);
    root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    const style = document.createElement('style');
    if (nonce) style.nonce = nonce;
    style.textContent = CSS;
    root.appendChild(style);
    return root;
  }

  function el(tag, attrs, text) {
    const e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(k => e.setAttribute(k, attrs[k]));
    if (text != null) e.textContent = text;
    return e;
  }

  function renderCard() {
    const t = TEXT[lang()];
    shownLang = lang();
    card.textContent = '';
    const h = el('h2', { id: 'vx-consent-title' }, t.title);
    const p = el('p', {}, t.body + ' ');
    p.appendChild(el('a', { href: t.href }, t.link));
    const row = el('div', { class: 'row' });
    const no = el('button', { type: 'button', class: 'no' }, t.no);
    const yes = el('button', { type: 'button', class: 'yes' }, t.yes);
    no.addEventListener('click', () => choose('no'));
    yes.addEventListener('click', () => choose('yes'));
    row.append(no, yes);
    card.append(h, p, row);
  }

  function showBanner(force) {
    if (!force && (current().decided || tcf.uiShown)) return;
    if (!ensureRoot()) { document.addEventListener('DOMContentLoaded', () => showBanner(force), { once: true }); return; }
    if (!card) {
      card = el('div', { class: 'card', role: 'region', 'aria-labelledby': 'vx-consent-title' });
      root.appendChild(card);
    }
    renderCard();
    card.hidden = false;
    hideButton();
    // Follow the site's language switch while the banner is open.
    clearInterval(langTimer);
    langTimer = setInterval(() => { if (card && !card.hidden && shownLang !== lang()) renderCard(); }, 500);
  }

  function hideBanner() {
    if (card) card.hidden = true;
    clearInterval(langTimer);
  }

  function showButton() {
    if (tcf.gdprApplies === false || !ensureRoot()) return;
    if (!fab) {
      fab = el('button', { type: 'button', class: 'fab' });
      fab.innerHTML = COOKIE_ICON;
      fab.addEventListener('click', () => window.vxOpenConsent());
      root.appendChild(fab);
    }
    const t = TEXT[lang()];
    fab.setAttribute('aria-label', t.settings);
    fab.title = t.settings;
    fab.hidden = !!(card && !card.hidden);
  }
  function hideButton() { if (fab) fab.hidden = true; }

  function choose(choice) {
    const before = current().analytics;
    writeOwn(choice);
    hideBanner();
    showButton();
    if (before && choice === 'no') clearAnalyticsCookies();
    notify();
  }

  // ---------- start ----------
  let tries = 0;
  (function listen() {
    if (typeof window.__tcfapi === 'function') {
      try { window.__tcfapi('addEventListener', 2, (tcData, success) => { if (success) applyTcf(tcData); }); } catch (e) { /* ignore */ }
      return;
    }
    if (++tries < 100) setTimeout(listen, 100); // up to ~10 s for Google's script
  })();

  function start() {
    if (own) { showButton(); return; }
    // Give Google's banner the first chance; show ours if it does not appear.
    setTimeout(() => {
      if (current().decided || tcf.uiShown) return;
      if (typeof window.__tcfapi === 'function') {
        try {
          window.__tcfapi('ping', 2, (p) => {
            if (p && p.displayStatus === 'visible') { tcf.uiShown = true; return; }
            if (p && p.gdprApplies === false) return;
            showBanner(false);
          });
          return;
        } catch (e) { /* fall through */ }
      }
      showBanner(false);
    }, WAIT_FOR_GOOGLE_MS);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
