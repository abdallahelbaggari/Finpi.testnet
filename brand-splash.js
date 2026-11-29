/* FinPi opening screen: logo, name and tagline while the app loads. Once per session. */
(function () {
  'use strict';
  try { if (window.top !== window) return; if (sessionStorage.getItem('fp_bsp') === '1') return; sessionStorage.setItem('fp_bsp', '1'); } catch (e) { return; }
  var C = {"name": "FinPi", "tag": "Send, Receive and Pay with Pi", "logo": "/icons/logo-256.png", "accent": "#1556F0", "ink": "#0B1B3F", "glow": "rgba(21,86,240,.45)", "font": "'DM Sans',Poppins,system-ui,sans-serif", "nameFont": "Poppins,'DM Sans',system-ui,sans-serif", "min": 1300, "max": 3200, "langKey": "fp_v1_lang", "tags": {"en": "Send, Receive and Pay with Pi", "ar": "\u0623\u0631\u0633\u0644 \u0648\u0627\u0633\u062a\u0644\u0645 \u0648\u0627\u062f\u0641\u0639 \u0628\u0640 Pi", "ha": "Aika, kar\u0253a kuma biya da Pi", "fr": "Envoyez, recevez et payez en Pi", "es": "Env\u00eda, recibe y paga con Pi", "pt": "Envie, receba e pague com Pi"}}, t0 = Date.now(), done = false;
  window.BSP = { active: true };
  var L = ''; try { var r = localStorage.getItem(C.langKey) || ''; try { L = JSON.parse(r); } catch (e) { L = r; } } catch (e) {}
  if (!C.tags[L]) { var nl = String((navigator.languages && navigator.languages[0]) || navigator.language || '').slice(0, 2).toLowerCase(); L = C.tags[nl] ? nl : 'en'; }
  var TAG = C.tags[L] || C.tag, RTL = L === 'ar' || L === 'ur';
  var css = '#bsp{position:fixed;inset:0;z-index:2147483600;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-family:' + C.font + ';transition:opacity .45s ease,visibility .45s;padding:24px}' +
    '#bsp.out{opacity:0;visibility:hidden}' +
    '#bsp img{width:112px;height:112px;border-radius:30px;box-shadow:0 18px 40px -16px ' + C.glow + ';animation:bspIn .6s cubic-bezier(.2,.8,.2,1) both}' +
    '#bsp b{display:block;margin-top:22px;font:700 36px/1.1 ' + C.nameFont + ';color:' + C.ink + ';letter-spacing:.005em;animation:bspIn .6s .08s cubic-bezier(.2,.8,.2,1) both}' +
    '#bsp span{display:block;margin-top:8px;font-size:15.5px;font-weight:600;letter-spacing:.02em;color:' + C.accent + ';animation:bspIn .6s .16s cubic-bezier(.2,.8,.2,1) both}' +
    '#bsp i{position:absolute;bottom:calc(88px + env(safe-area-inset-bottom));display:flex;gap:8px}' +
    '#bsp i u{width:8px;height:8px;border-radius:50%;background:' + C.accent + ';opacity:.3;animation:bspD 1s ease-in-out infinite}' +
    '#bsp i u:nth-child(2){animation-delay:.15s}#bsp i u:nth-child(3){animation-delay:.3s}' +
    '#bsp small{position:absolute;bottom:calc(30px + env(safe-area-inset-bottom));font-size:12.5px;font-weight:600;letter-spacing:.04em;color:#7A8A82}' +
    '@keyframes bspIn{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}' +
    '@keyframes bspD{0%,100%{opacity:.25;transform:scale(.85)}50%{opacity:1;transform:scale(1)}}' +
    '@media (prefers-reduced-motion:reduce){#bsp img,#bsp b,#bsp span,#bsp i u{animation:none}}';
  var st = document.createElement('style'); st.id = 'bsp-css'; st.textContent = css;
  var el = document.createElement('div'); el.id = 'bsp'; el.setAttribute('aria-hidden', 'true'); el.className = 'notranslate'; el.setAttribute('data-noi18n', '');
  el.innerHTML = '<img src="' + C.logo + '" alt=""><b>' + C.name + '</b><span dir="' + (RTL ? 'rtl' : 'ltr') + '">' + TAG + '</span><i><u></u><u></u><u></u></i><small>© 2026 ' + C.name + '</small>';
  function mount() { (document.head || document.documentElement).appendChild(st); document.body.appendChild(el); }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
  function hide() {
    if (done) return; done = true; el.classList.add('out'); window.BSP.active = false;
    try { window.dispatchEvent(new Event('bsp:done')); } catch (e) {}
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); if (st.parentNode) st.parentNode.removeChild(st); }, 500);
  }
  function ready() { setTimeout(hide, Math.max(0, C.min - (Date.now() - t0))); }
  if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready);
  setTimeout(hide, C.max);
  el.addEventListener('click', function () { if (Date.now() - t0 > 600) hide(); });
})();
