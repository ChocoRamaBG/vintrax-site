/* VINTRAX email sign-up card (2026-12-10).
   Shows a small subscribe card under the VIN report once all checks have
   finished. It lives outside the site's app code: it only adds its own card
   next to the report and removes it when the report goes away. The card only
   appears when /api/subscribe.php reports that sign-up is switched on. */
(() => {
  'use strict';

  const STORE_KEY = 'vx_signup';
  const SNOOZE_DAYS = 30;
  // The site switches language without reloading the page, so the language is read
  // from the address each time it is needed (/en/... is English).
  // /it/, /de/ and /nl/ (2026-12-27): the card is translated, the e-mails stay in English.
  const curLang = () => { const m = location.pathname.match(/^\/(en|it|de|nl)(?:\/|$)/); return m ? m[1] : 'bg'; };
  const mailLang = (lang) => (lang === 'bg' ? 'bg' : 'en');

  const TEXTS = {
    bg: {
      eyebrow: 'Безплатно',
      title: 'Съвети преди да купиш кола',
      body: 'Кратки имейли за триковете на продавачите, на какво да внимаваш при оглед и новите безплатни проверки във VINTRAX. Без спам, отписваш се с един клик.',
      label: 'Имейл адрес',
      placeholder: 'твоят@имейл.bg',
      button: 'Абонирай ме',
      sending: 'Изпращане…',
      fine: 'Ще получиш имейл за потвърждение. Подробности в ',
      privacy: 'Политиката за поверителност',
      privacyUrl: '/poveritelnost/',
      success: 'Почти готово! Отвори имейла, който ти изпратихме, и потвърди абонамента.',
      badEmail: 'Провери имейл адреса.',
      failed: 'Нещо се обърка. Опитай отново след малко.',
      close: 'Затвори',
      confirmed: 'Абонаментът е потвърден. Благодарим!'
    },
    en: {
      eyebrow: 'Free',
      title: 'Car-buying tips by email',
      body: 'Short emails on tricks sellers use, what to look for at a viewing, and new free checks on VINTRAX. No spam, unsubscribe in one click.',
      label: 'Email address',
      placeholder: 'you@example.com',
      button: 'Subscribe',
      sending: 'Sending…',
      fine: "We'll send you a confirmation email. Details in our ",
      privacy: 'Privacy policy',
      privacyUrl: '/en/privacy/',
      success: 'Almost done! Open the email we just sent and confirm your subscription.',
      badEmail: 'Please check the email address.',
      failed: 'Something went wrong. Please try again in a moment.',
      close: 'Close',
      confirmed: 'Your subscription is confirmed. Thank you!'
    },
    it: {
      eyebrow: 'Gratis',
      title: "Consigli per comprare un'auto via email",
      body: "Brevi email (in inglese) sui trucchi dei venditori, cosa controllare quando vedi l'auto e le nuove verifiche gratuite su VINTRAX. Niente spam, ti disiscrivi con un clic.",
      label: 'Indirizzo email',
      placeholder: 'tu@esempio.it',
      button: 'Iscrivimi',
      sending: 'Invio…',
      fine: "Ti invieremo un'email di conferma. Dettagli nella nostra ",
      privacy: 'Informativa sulla privacy',
      privacyUrl: '/it/privacy/',
      success: "Quasi fatto! Apri l'email che ti abbiamo appena inviato e conferma l'iscrizione.",
      badEmail: "Controlla l'indirizzo email.",
      failed: 'Qualcosa è andato storto. Riprova tra poco.',
      close: 'Chiudi',
      confirmed: "L'iscrizione è confermata. Grazie!"
    },
    de: {
      eyebrow: 'Kostenlos',
      title: 'Tipps zum Autokauf per E-Mail',
      body: 'Kurze E-Mails (auf Englisch) zu Tricks von Verkäufern, worauf Sie bei der Besichtigung achten sollten, und neuen kostenlosen Abfragen bei VINTRAX. Kein Spam, Abmeldung mit einem Klick.',
      label: 'E-Mail-Adresse',
      placeholder: 'sie@beispiel.de',
      button: 'Abonnieren',
      sending: 'Wird gesendet…',
      fine: 'Wir senden Ihnen eine Bestätigungs-E-Mail. Details in unserer ',
      privacy: 'Datenschutzerklärung',
      privacyUrl: '/de/datenschutz/',
      success: 'Fast geschafft! Öffnen Sie die E-Mail, die wir gerade gesendet haben, und bestätigen Sie das Abo.',
      badEmail: 'Bitte prüfen Sie die E-Mail-Adresse.',
      failed: 'Etwas ist schiefgelaufen. Versuchen Sie es gleich noch einmal.',
      close: 'Schließen',
      confirmed: 'Ihr Abo ist bestätigt. Vielen Dank!'
    },
    nl: {
      eyebrow: 'Gratis',
      title: 'Tips voor het kopen van een auto per e-mail',
      body: 'Korte e-mails (in het Engels) over trucs van verkopers, waar je op let bij een bezichtiging en nieuwe gratis checks op VINTRAX. Geen spam, afmelden met één klik.',
      label: 'E-mailadres',
      placeholder: 'jij@voorbeeld.nl',
      button: 'Aanmelden',
      sending: 'Bezig met versturen…',
      fine: 'We sturen je een bevestigingsmail. Details in ons ',
      privacy: 'privacybeleid',
      privacyUrl: '/nl/privacy/',
      success: 'Bijna klaar! Open de e-mail die we net hebben gestuurd en bevestig je aanmelding.',
      badEmail: 'Controleer het e-mailadres.',
      failed: 'Er ging iets mis. Probeer het zo opnieuw.',
      close: 'Sluiten',
      confirmed: 'Je aanmelding is bevestigd. Bedankt!'
    }
  };

  const CSS = [
    '.vx-su{margin:8px auto 0;max-width:1180px;padding:0 24px;box-sizing:border-box}',
    '.vx-su__card{position:relative;display:flex;flex-wrap:wrap;gap:20px 32px;align-items:center;padding:28px 32px;border-radius:20px;background:#0F172A;color:#fff;font-family:var(--font-body,Inter,system-ui,sans-serif)}',
    '.vx-su__text{flex:1 1 320px;min-width:0}',
    '.vx-su__eyebrow{margin:0;font-family:var(--font-mono,monospace);font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#5EEAD4}',
    '.vx-su__title{margin:8px 0 0;font-family:var(--font-heading,sans-serif);font-size:24px;font-weight:800;line-height:1.2;color:#fff}',
    '.vx-su__body{margin:8px 0 0;font-size:15px;line-height:1.6;color:#CBD5E1}',
    '.vx-su__form{flex:1 1 340px;min-width:0}',
    '.vx-su__row{display:flex;flex-wrap:wrap;gap:10px}',
    '.vx-su__input{flex:1 1 200px;min-width:0;height:50px;box-sizing:border-box;padding:0 16px;border:2px solid #334155;border-radius:12px;background:#fff;color:#0F172A;font-size:16px}',
    '.vx-su__input:focus{outline:none;border-color:#5B8CFF}',
    '.vx-su__btn{flex:0 0 auto;height:50px;padding:0 22px;border:0;border-radius:12px;background:#0047FF;color:#fff;font-family:var(--font-heading,sans-serif);font-size:15px;font-weight:800;cursor:pointer}',
    '.vx-su__btn:hover{background:#0036C2}',
    '.vx-su__btn:disabled{opacity:.7;cursor:wait}',
    '.vx-su__fine{margin:10px 0 0;font-size:12.5px;line-height:1.5;color:#94A3B8}',
    '.vx-su__fine a{color:#93B4FF}',
    '.vx-su__msg{margin:10px 0 0;font-size:14px;line-height:1.5;color:#FCA5A5}',
    '.vx-su__ok{margin:0;font-size:16px;line-height:1.6;color:#5EEAD4;font-weight:600}',
    '.vx-su__close{position:absolute;top:10px;right:10px;width:40px;height:40px;border:0;border-radius:999px;background:transparent;color:#94A3B8;font-size:22px;line-height:1;cursor:pointer}',
    '.vx-su__close:hover{background:rgba(255,255,255,.08);color:#fff}',
    '.vx-su__hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}',
    '.vx-su__sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
    '.vx-su-toast{position:fixed;left:50%;bottom:24px;z-index:60;transform:translateX(-50%);max-width:calc(100% - 32px);padding:14px 20px;border-radius:14px;background:#0F172A;color:#5EEAD4;font-weight:600;box-shadow:0 12px 32px rgba(2,6,23,.35);font-family:var(--font-body,Inter,system-ui,sans-serif)}',
    '@media (max-width:639px){.vx-su{padding:0 16px}.vx-su__card{padding:24px 20px}.vx-su__title{font-size:21px;padding-right:28px}}'
  ].join('\n');

  const readState = () => { try { return localStorage.getItem(STORE_KEY) || ''; } catch (e) { return ''; } };
  const writeState = (v) => { try { localStorage.setItem(STORE_KEY, v); } catch (e) { /* storage blocked */ } };
  const snoozed = () => {
    const s = readState();
    if (s === 'done') return true;
    const t = Number(s);
    return t > 0 && Date.now() - t < SNOOZE_DAYS * 864e5;
  };

  let styleAdded = false;
  const addStyle = () => {
    if (styleAdded) return;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    styleAdded = true;
  };

  const el = (tag, attrs, children) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
    }
    for (const c of children || []) n.append(c);
    return n;
  };

  let enabled = null;
  const isEnabled = async () => {
    if (enabled !== null) return enabled;
    try {
      const r = await fetch('/api/subscribe.php', { cache: 'no-store', headers: { Accept: 'application/json' } });
      const j = await r.json();
      enabled = j && j.enabled === true;
    } catch (e) {
      enabled = false;
    }
    return enabled;
  };

  const track = (name, params) => {
    // Only after the visitor allowed analytics in Google's consent banner (vintrax-consent.js).
    try { if (typeof window.gtag === 'function' && typeof window.vxAnalyticsAllowed === 'function' && window.vxAnalyticsAllowed()) window.gtag('event', name, params || {}); } catch (e) { /* ignore */ }
  };

  let card = null;
  let shownAt = 0;

  const buildCard = () => {
    const lang = curLang();
    const TEXT = TEXTS[lang];
    const input = el('input', { class: 'vx-su__input', type: 'email', name: 'email', id: 'vx-su-email', autocomplete: 'email', inputmode: 'email', required: '', placeholder: TEXT.placeholder });
    const hp = el('input', { class: 'vx-su__hp', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    const btn = el('button', { class: 'vx-su__btn', type: 'submit', text: TEXT.button });
    const msg = el('p', { class: 'vx-su__msg', role: 'status', 'aria-live': 'polite' });
    msg.hidden = true;
    const link = el('a', { href: TEXT.privacyUrl, text: TEXT.privacy });
    const fine = el('p', { class: 'vx-su__fine' }, [TEXT.fine, link, '.']);
    const form = el('form', { class: 'vx-su__form', novalidate: '' }, [
      el('label', { class: 'vx-su__sr', for: 'vx-su-email', text: TEXT.label }),
      el('div', { class: 'vx-su__row' }, [input, btn]),
      hp, msg, fine
    ]);
    const close = el('button', { class: 'vx-su__close', type: 'button', 'aria-label': TEXT.close, text: '×' });
    const text = el('div', { class: 'vx-su__text' }, [
      el('p', { class: 'vx-su__eyebrow', text: TEXT.eyebrow }),
      el('h2', { class: 'vx-su__title', text: TEXT.title }),
      el('p', { class: 'vx-su__body', text: TEXT.body })
    ]);
    const inner = el('div', { class: 'vx-su__card' }, [text, form, close]);
    const wrap = el('aside', { class: 'vx-su no-print', 'aria-label': TEXT.title }, [inner]);
    wrap.dataset.lang = lang;

    close.addEventListener('click', () => {
      writeState(String(Date.now()));
      track('newsletter_dismiss');
      wrap.remove();
      card = null;
    });

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const email = input.value.trim();
      msg.hidden = true;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
        msg.textContent = TEXT.badEmail;
        msg.hidden = false;
        input.focus();
        return;
      }
      btn.disabled = true;
      btn.textContent = TEXT.sending;
      try {
        const r = await fetch('/api/subscribe.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ email, lang: mailLang(lang), website: hp.value, elapsed: Date.now() - shownAt, page: location.pathname })
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) {
          writeState('done');
          track('newsletter_signup', { method: 'results_card', language: lang });
          inner.replaceChildren(el('p', { class: 'vx-su__ok', role: 'status', text: TEXT.success }));
          return;
        }
        msg.textContent = j.error === 'email' ? TEXT.badEmail : TEXT.failed;
      } catch (e) {
        msg.textContent = TEXT.failed;
      }
      msg.hidden = false;
      btn.disabled = false;
      btn.textContent = TEXT.button;
    });

    return wrap;
  };

  const findReport = () => {
    const main = document.getElementById('main-content');
    if (!main) return null;
    for (const s of main.children) {
      if (s.tagName === 'SECTION' && s.querySelector('.report-section')) return s;
    }
    return null;
  };
  const checksDone = (sec) => /Проверките приключиха|Checks finished|Verifiche completate|Abfragen abgeschlossen|Checks voltooid/.test(sec.textContent || '');

  let busy = false;
  let replacing = false;
  const update = async () => {
    if (busy) return;
    busy = true;
    try {
      const sec = findReport();
      if (!sec) {
        if (card) { card.remove(); card = null; }
        return;
      }
      if (card && card.isConnected) {
        if (card.dataset.lang === curLang()) return;
        // Visitor switched language: replace the card with one in the new language.
        card.remove();
        card = null;
        replacing = true;
      }
      if (!checksDone(sec) || snoozed()) return;
      if (!(await isEnabled())) return;
      const now = findReport();
      if (!now || (card && card.isConnected)) return;
      addStyle();
      card = buildCard();
      now.after(card);
      shownAt = Date.now();
      if (!replacing) track('newsletter_card_shown', { language: card.dataset.lang });
      replacing = false;
    } finally {
      busy = false;
    }
  };

  const showConfirmed = () => {
    if (!/[?&]subscribed=1(?:&|$)/.test(location.search)) return;
    writeState('done');
    addStyle();
    const toast = el('div', { class: 'vx-su-toast', role: 'status', text: TEXTS[curLang()].confirmed });
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 7000);
  };

  const start = () => {
    showConfirmed();
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; update(); }, 400);
    }).observe(document.body, { childList: true, subtree: true });
    update();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
