// The founder sign-in page (served by /treasury/login). Plain text only is written into the page with textContent.
export const PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>FinPi · Founder access</title>
<style>
:root{--bg:#f4f6fa;--c:#fff;--t:#0f172a;--m:#64748b;--b:#d9e0ea;--p:#2f3fb8;--e:#b42318}
@media(prefers-color-scheme:dark){:root{--bg:#0b1020;--c:#141b2f;--t:#e8ecf5;--m:#93a0b8;--b:#25304a;--p:#7b8cff;--e:#ff8a80}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--t);font:16px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:16px}
.card{width:100%;max-width:400px;background:var(--c);border:1px solid var(--b);border-radius:14px;padding:22px}
h1{font-size:19px;margin:0 0 4px}p{margin:6px 0 14px;color:var(--m);font-size:14px}
label{display:block;font-size:13px;color:var(--m);margin:12px 0 4px}
input{width:100%;padding:12px;border:1px solid var(--b);border-radius:9px;background:transparent;color:var(--t);font-size:16px}
button{width:100%;margin-top:16px;padding:13px;border:0;border-radius:9px;background:var(--p);color:#fff;font-size:16px;font-weight:600;cursor:pointer}
button[disabled]{opacity:.55}a{color:var(--p);font-size:14px;cursor:pointer;text-decoration:underline}.links{display:flex;gap:16px;margin-top:16px;flex-wrap:wrap}
.err{color:var(--e);font-size:14px;margin-top:12px;min-height:18px}.box{font-family:ui-monospace,Menlo,monospace;word-break:break-all;background:var(--bg);border:1px solid var(--b);border-radius:9px;padding:10px;font-size:14px;margin:6px 0}
.hide{display:none}
</style></head><body><div class="card">
<h1 id="ttl">Founder sign-in</h1><p id="sub">Password and authenticator code.</p>

<form id="fLogin" autocomplete="on"><label for="lp">Password</label><input id="lp" type="password" autocomplete="current-password" required><label for="lc">Authenticator code</label><input id="lc" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required><button id="bL">Sign in</button></form>

<form id="fSetup" class="hide"><label for="st">Setup token</label><input id="st" type="password" autocomplete="off" required><label for="sp">New password (14+ characters)</label><input id="sp" type="password" autocomplete="new-password" minlength="14" required><button id="bS">Continue</button></form>

<form id="fRec" class="hide"><label for="rc">Recovery code</label><input id="rc" autocomplete="off" required><label for="rp">New password (14+ characters)</label><input id="rp" type="password" autocomplete="new-password" minlength="14" required><button id="bR">Continue</button></form>

<form id="fCon" class="hide"><p>Add this key to your authenticator app (time-based, 6 digits), then enter the code it shows.</p><div class="box" id="key"></div>
<p>Recovery code. Write it down and keep it offline. It is shown once and is not stored anywhere readable.</p><div class="box" id="rec"></div>
<label for="cc">Code from the app</label><input id="cc" inputmode="numeric" autocomplete="off" maxlength="7" required><button id="bC">Confirm</button></form>

<div class="err" id="err" role="alert"></div>
<div class="links" id="lk"><a id="aS">First-time setup</a><a id="aR">Use recovery code</a><a id="aL" class="hide">Back to sign-in</a></div>
</div><script>
(function(){
var $=function(i){return document.getElementById(i)},ticket='';
function show(f,t,s){['fLogin','fSetup','fRec','fCon'].forEach(function(x){$(x).classList.toggle('hide',x!==f)});$('ttl').textContent=t;$('sub').textContent=s||'';$('err').textContent='';$('aS').classList.toggle('hide',f!=='fLogin');$('aR').classList.toggle('hide',f!=='fLogin');$('aL').classList.toggle('hide',f==='fLogin'||f==='fCon')}
function post(path,body,btn){btn.disabled=true;$('err').textContent='';return fetch('/treasury/'+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return{ok:false,error:'Unexpected reply'}}).then(function(d){btn.disabled=false;if(!d.ok)$('err').textContent=d.error||'Not accepted';return d})}).catch(function(){btn.disabled=false;$('err').textContent='No connection. Try again.';return{ok:false}})}
var nx=new URLSearchParams(location.search).get('next');
$('fLogin').onsubmit=function(e){e.preventDefault();post('login',{password:$('lp').value,code:$('lc').value},$('bL')).then(function(d){if(d.ok){$('lp').value='';location.replace(nx==='simulator'?'/simulator.html':nx==='transparency'?'/transparency.html':'/token.html')}})};
function staged(d){if(!d.ok)return;ticket=d.ticket;$('key').textContent=d.totp.replace(/(.{4})/g,'$1 ').trim();$('rec').textContent=d.recovery;$('sp').value='';$('rp').value='';$('st').value='';$('rc').value='';show('fCon','Set up your second factor','You have '+d.minutes+' minutes.')}
$('fSetup').onsubmit=function(e){e.preventDefault();post('setup',{setupToken:$('st').value,password:$('sp').value},$('bS')).then(staged)};
$('fRec').onsubmit=function(e){e.preventDefault();post('recover',{recoveryCode:$('rc').value,password:$('rp').value},$('bR')).then(staged)};
$('fCon').onsubmit=function(e){e.preventDefault();post('confirm',{ticket:ticket,code:$('cc').value},$('bC')).then(function(d){if(d.ok){$('rec').textContent='';$('key').textContent='';ticket='';show('fLogin','Founder sign-in','Saved. Sign in with your new password and code.'+(d.approvalsBlockedHours?' Approvals stay blocked for '+d.approvalsBlockedHours+' hours after a recovery.':''))}})};
$('aS').onclick=function(){show('fSetup','First-time setup','Needs the one-time setup token.')};
$('aR').onclick=function(){show('fRec','Recovery','Ends every session and sets a new password and second factor.')};
$('aL').onclick=function(){show('fLogin','Founder sign-in','Password and authenticator code.')};
var p=location.pathname.replace(/\\/+$/,'');if(/setup$/.test(p))$('aS').onclick();else if(/recover$/.test(p))$('aR').onclick();
})();
</script></body></html>`;
