/* FinPi offline screen. A small banner while the phone is offline; the full screen appears only when
   something the user tapped needs the internet. Closes by itself when the connection returns. */
(function () {
  'use strict';
  if (window.OFFL) return;
  var C = {"name": "FinPi", "logo": "data:image/png;base64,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", "font": "'Inter','Segoe UI',Arial,sans-serif", "bg": "radial-gradient(420px 360px at 50% 36%,#E3EBFF,#F4F7FD 72%)", "bgDark": "radial-gradient(420px 360px at 50% 36%,#13224A,#060D1F 72%)", "ink": "#0B1533", "mut": "#4B5878", "a1": "#2F6BFF", "a2": "#1543E0", "acc": "#F5B83D", "head": "#1543E0", "deco": "<g transform=\"translate(28 62)\"><path d=\"M18 0l16 6v12c0 10-7 17-16 21C9 35 2 28 2 18V6z\" fill=\"#F5B83D\"/><polyline points=\"11 19 16 24 25 13\" fill=\"none\" stroke=\"#fff\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></g><g transform=\"translate(182 60)\"><rect width=\"34\" height=\"44\" rx=\"6\" fill=\"#fff\" stroke=\"#2F6BFF\" stroke-width=\"2\"/><path d=\"M8 12h18M8 20h18M8 28h12\" stroke=\"#2F6BFF\" stroke-width=\"2.5\" stroke-linecap=\"round\"/></g>", "lang": function () { return JSON.parse(localStorage.getItem('fp_v1_lang') || 'null') || 'en'; }, "dark": function () { return document.documentElement.classList.contains('dk'); }};
  var T = {"en": {"off": "Offline", "pill": "Offline · saved content available", "title": "You're offline", "try": "Try again", "auto": "Reconnects automatically", "cont": "Continue offline", "avail": "Available offline", "back": "Back online ✓", "msg": "Check your internet connection. Your receipts and records are saved on this phone.", "list": "Receipts · Records · Contacts · Last known rate"}, "fr": {"off": "Hors ligne", "pill": "Hors ligne · contenu enregistré disponible", "title": "Vous êtes hors ligne", "try": "Réessayer", "auto": "Reconnexion automatique", "cont": "Continuer hors ligne", "avail": "Disponible hors ligne", "back": "De nouveau en ligne ✓", "msg": "Vérifiez votre connexion internet. Vos reçus et relevés sont enregistrés sur ce téléphone.", "list": "Reçus · Relevés · Contacts · Dernier taux connu"}, "es": {"off": "Sin conexión", "pill": "Sin conexión · contenido guardado disponible", "title": "Estás sin conexión", "try": "Reintentar", "auto": "Se reconecta automáticamente", "cont": "Continuar sin conexión", "avail": "Disponible sin conexión", "back": "Conexión restablecida ✓", "msg": "Revisa tu conexión a internet. Tus recibos y registros están guardados en este teléfono.", "list": "Recibos · Registros · Contactos · Última tasa conocida"}, "pt": {"off": "Offline", "pill": "Offline · conteúdo salvo disponível", "title": "Você está offline", "try": "Tentar novamente", "auto": "Reconecta automaticamente", "cont": "Continuar offline", "avail": "Disponível offline", "back": "Online novamente ✓", "msg": "Verifique sua conexão com a internet. Seus recibos e registros estão salvos neste telefone.", "list": "Recibos · Registros · Contatos · Última taxa conhecida"}, "ar": {"off": "غير متصل", "pill": "غير متصل · المحتوى المحفوظ متاح", "title": "أنت غير متصل", "try": "حاول مجددًا", "auto": "يعاد الاتصال تلقائيًا", "cont": "المتابعة دون اتصال", "avail": "متاح دون اتصال", "back": "عاد الاتصال ✓", "msg": "تحقق من اتصالك بالإنترنت. إيصالاتك وسجلاتك محفوظة على هذا الهاتف.", "list": "الإيصالات · السجلات · جهات الاتصال · آخر سعر معروف"}, "ha": {"off": "Babu intanet", "pill": "Babu intanet · abubuwan da aka ajiye suna nan", "title": "Babu intanet", "try": "Sake gwadawa", "auto": "Zai sake haɗawa da kansa", "cont": "Ci gaba ba tare da intanet ba", "avail": "Ana samu ba tare da intanet ba", "back": "Intanet ya dawo ✓", "msg": "Duba haɗin intanet ɗinka. Rasit da bayananka an ajiye su a wannan waya.", "list": "Rasit · Bayanai · Lambobi · Farashin ƙarshe da aka sani"}};
  var inFrame = false; try { inFrame = window.parent !== window && !!window.parent.OFFL; } catch (e) {}
  function lang() { var l = 'en'; try { l = C.lang(); } catch (e) {} return T[l] ? l : 'en'; }
  function t(k) { var L = T[lang()]; return (L && L[k]) || T.en[k]; }
  function dark() { try { return C.dark(); } catch (e) { return false; } }
  var lastTap = 0, shown = false, wasOff = false, dismissedAt = 0, poll = 0, el = null, pill = null;

  function css() {
    if (document.getElementById('offl-css')) return;
    var s = document.createElement('style'); s.id = 'offl-css';
    s.textContent =
      '#offl{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px 28px calc(24px + env(safe-area-inset-bottom));font-family:' + C.font + ';background:' + C.bg + ';color:' + C.ink + ';opacity:0;transition:opacity .3s ease}' +
      '#offl.on{opacity:1}#offl.dk{background:' + C.bgDark + ';color:#E8F0EC}' +
      '#offl .o-top{position:absolute;top:calc(14px + env(safe-area-inset-top));left:18px;right:18px;display:flex;align-items:center;justify-content:space-between}' +
      '#offl .o-b{display:flex;gap:10px;align-items:center;font-weight:700;font-size:19px}#offl .o-b img{width:38px;height:38px;border-radius:11px}' +
      '#offl .o-pill,#offl-pill{font-size:12px;font-weight:700;padding:6px 12px;border-radius:99px;display:inline-flex;gap:6px;align-items:center;background:#FDECEC;color:#B42318}' +
      '#offl .o-pill i,#offl-pill i{width:8px;height:8px;border-radius:50%;background:currentColor;animation:offlP 1.4s ease-in-out infinite}' +
      '@keyframes offlP{50%{opacity:.25}}' +
      '#offl svg.o-ill{width:min(62vw,250px);height:auto}' +
      '#offl .o-w{animation:offlW 2.2s ease-in-out infinite}#offl .o-w2{animation-delay:.35s}' +
      '@keyframes offlW{0%,100%{opacity:.35}50%{opacity:1}}' +
      '#offl .o-sw{transform-origin:14px 0;animation:offlS 3.2s ease-in-out infinite}@keyframes offlS{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}}' +
      '#offl h2{font-family:Lora,Georgia,"Times New Roman",serif;font-size:28px;margin:14px 0 0;font-weight:700;color:inherit}' +
      '#offl p{margin:10px auto 0;font-size:15px;line-height:1.55;max-width:30ch;color:' + C.mut + '}#offl.dk p{color:#BFD3C8}' +
      '#offl .o-try{margin-top:24px;width:100%;max-width:300px;height:52px;border-radius:16px;border:0;color:#fff;font:inherit;font-weight:700;font-size:16px;display:flex;align-items:center;justify-content:center;gap:10px;cursor:pointer;background:linear-gradient(135deg,' + C.a1 + ',' + C.a2 + ');box-shadow:0 12px 24px -12px ' + C.a2 + '}' +
      '#offl .o-try.busy span{display:inline-block;animation:offlR .8s linear infinite}@keyframes offlR{to{transform:rotate(360deg)}}' +
      '#offl .o-auto{margin-top:12px;font-size:12.5px;display:flex;align-items:center;gap:8px;color:' + C.mut + '}#offl.dk .o-auto{color:#BFD3C8}#offl .o-auto i{width:8px;height:8px;border-radius:50%;background:' + C.acc + '}' +
      '#offl .o-cont{margin-top:14px;background:none;border:0;font:inherit;font-size:14px;font-weight:600;color:' + C.a2 + ';text-decoration:underline;cursor:pointer}#offl.dk .o-cont{color:' + C.a1 + '}' +
      '#offl .o-saved{position:absolute;left:18px;right:18px;bottom:calc(20px + env(safe-area-inset-bottom));max-width:480px;margin:0 auto;border-radius:18px;padding:14px 16px;display:flex;gap:12px;align-items:center;text-align:start;font-size:13px;background:#fff;box-shadow:0 10px 30px rgba(0,0,0,.08);color:' + C.mut + '}' +
      '#offl.dk .o-saved{background:rgba(255,255,255,.06);box-shadow:none;color:#BFD3C8}#offl .o-saved b{display:block;font-size:14px;color:' + C.ink + '}#offl.dk .o-saved b{color:#E8F0EC}' +
      '#offl .o-shake{animation:offlK .4s}@keyframes offlK{25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}' +
      '@media (max-height:640px){#offl .o-saved{display:none}#offl svg.o-ill{width:170px}}' +
      '#offl-pill{position:fixed;left:50%;top:calc(70px + env(safe-area-inset-top));transform:translateX(-50%);z-index:2147482999;box-shadow:0 6px 18px rgba(0,0,0,.15);font-family:' + C.font + ';pointer-events:none}' +
      '#offl-toast{position:fixed;left:50%;bottom:calc(90px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483001;background:' + C.a2 + ';color:#fff;font:600 14px ' + C.font + ';padding:12px 18px;border-radius:14px;box-shadow:0 12px 30px rgba(0,0,0,.25);transition:opacity .3s}' +
      (C.extraCss || '');
    document.head.appendChild(s);
  }

  function ill() {
    var w = dark() ? '#2B3B35' : '#CBD5D0';
    return '<svg class="o-ill" viewBox="0 0 240 240" aria-hidden="true"><circle cx="120" cy="120" r="104" fill="' + (dark() ? 'rgba(255,255,255,.05)' : '#fff') + '" stroke="' + C.acc + '" stroke-opacity=".45" stroke-width="2" stroke-dasharray="4 7"/>' +
      '<g transform="translate(70 40)"><rect width="100" height="168" rx="18" fill="#0E1714"/><rect x="6" y="8" width="88" height="152" rx="13" fill="' + (dark() ? '#16231E' : '#F3F7F5') + '"/><rect x="6" y="8" width="88" height="40" rx="13" fill="' + C.head + '"/><rect x="6" y="34" width="88" height="14" fill="' + C.head + '"/>' +
      '<image href="' + C.logo + '" x="16" y="16" width="22" height="22"/><rect x="44" y="22" width="40" height="6" rx="3" fill="#fff" opacity=".7"/>' +
      '<g transform="translate(50 104)" fill="none" stroke-linecap="round" stroke-width="6"><path class="o-w" d="M-30 -10a42 42 0 0 1 60 0" stroke="' + w + '"/><path class="o-w o-w2" d="M-19 1a27 27 0 0 1 38 0" stroke="' + w + '"/><circle cx="0" cy="14" r="5" fill="' + w + '" stroke="none"/><line x1="-26" y1="-24" x2="26" y2="28" stroke="' + C.acc + '"/></g>' +
      '<rect x="22" y="138" width="56" height="8" rx="4" fill="' + (dark() ? '#24332D' : '#DDE6E2') + '"/></g>' + C.deco + '</svg>';
  }

  function build() {
    css();
    el = document.createElement('div'); el.id = 'offl'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-live', 'polite');
    el.setAttribute('data-noi18n', ''); el.className = 'notranslate' + (dark() ? ' dk' : '');
    var rtl = lang() === 'ar' || lang() === 'ur'; el.dir = rtl ? 'rtl' : 'ltr';
    el.innerHTML = '<div class="o-top"><div class="o-b"><img src="' + C.logo + '" alt="">' + C.name + '</div><span class="o-pill"><i></i>' + t('off') + '</span></div>' +
      ill() + '<h2>' + t('title') + '</h2><p>' + t('msg') + '</p>' +
      '<button type="button" class="o-try"><span>↻</span>' + t('try') + '</button>' +
      '<div class="o-auto"><i></i>' + t('auto') + '</div>' +
      '<button type="button" class="o-cont">' + t('cont') + '</button>' +
      '<div class="o-saved"><span style="font-size:22px">📥</span><div><b>' + t('avail') + '</b>' + t('list') + '</div></div>';
    document.body.appendChild(el);
    el.querySelector('.o-try').onclick = function () { check(true); };
    el.querySelector('.o-cont').onclick = function () { dismissedAt = Date.now(); hide(); };
    requestAnimationFrame(function () { el.classList.add('on'); });
  }

  function show() {
    if (inFrame) { try { window.parent.OFFL.show(); } catch (e) {} return; }
    if (shown || Date.now() - dismissedAt < 30000) return;
    shown = true; build();
    clearInterval(poll); poll = setInterval(function () { check(false); }, 5000);
  }
  function hide() {
    if (!el) return; clearInterval(poll); shown = false;
    var e = el; el = null; e.classList.remove('on'); setTimeout(function () { e.remove(); }, 320);
  }
  function toast(msg) {
    css(); var d = document.createElement('div'); d.id = 'offl-toast'; d.setAttribute('data-noi18n', ''); d.className = 'notranslate'; d.textContent = msg;
    var old = document.getElementById('offl-toast'); if (old) old.remove();
    document.body.appendChild(d); setTimeout(function () { d.style.opacity = '0'; setTimeout(function () { d.remove(); }, 320); }, 2400);
  }
  function probe() {
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 5000);
    return realFetch(location.origin + '/__online?' + Date.now(), { method: 'HEAD', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function () { clearTimeout(to); return true; }, function () { clearTimeout(to); return false; });
  }
  function check(byUser) {
    var b = el && el.querySelector('.o-try'); if (byUser && b) b.classList.add('busy');
    probe().then(function (ok) {
      if (b) b.classList.remove('busy');
      if (ok) { online(); }
      else if (byUser && el) { var h = el.querySelector('h2'); h.classList.remove('o-shake'); void h.offsetWidth; h.classList.add('o-shake'); }
    });
  }
  function setPill(on) {
    if (inFrame) return;
    if (on && !pill) { css(); pill = document.createElement('div'); pill.id = 'offl-pill'; pill.setAttribute('data-noi18n', ''); pill.className = 'notranslate'; pill.innerHTML = '<i></i>' + t('off'); pill.title = t('pill'); document.body.appendChild(pill); }
    if (!on && pill) { pill.remove(); pill = null; }
  }
  function online() {
    setPill(false); var was = shown || wasOff; hide(); wasOff = false; dismissedAt = 0;
    if (was && !inFrame) toast(t('back'));
  }
  function offline() { wasOff = true; setPill(true); }

  // a failed request soon after a tap means the user asked for something that needs the internet
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  document.addEventListener('pointerdown', function () { lastTap = Date.now(); }, true);
  document.addEventListener('click', function () { lastTap = Date.now(); }, true);
  if (realFetch) {
    window.fetch = function () {
      var p = realFetch.apply(window, arguments);
      p.catch(function (err) {
        if (err && err.name === 'AbortError') return;
        if (Date.now() - lastTap > 4000) return;
        if (navigator.onLine === false) { offline(); show(); return; }
        probe().then(function (ok) { if (!ok) { offline(); show(); } });
      });
      return p;
    };
  }
  window.addEventListener('offline', offline);
  window.addEventListener('online', function () { check(false); });
  function init() { if (navigator.onLine === false) offline(); }
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);

  window.OFFL = { show: show, hide: hide, check: function () { check(true); } };
})();
