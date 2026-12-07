// Construit docs/index.html : une petite page « code du groupe » qui contient
// le vrai site (src/app.html) chiffré en AES-GCM avec une clé dérivée du code.
//
//   SITE_CODE=noel2026 SUPABASE_URL=… SUPABASE_ANON_KEY=… node scripts/build.mjs
//   SITE_CODE=noel2026 node scripts/build.mjs --decrypt   # recrée src/app.html depuis docs/index.html
//
// src/app.html n'est pas versionné (il contient l'adresse en clair) : la source de vérité
// publiée est le fichier chiffré, d'où l'option --decrypt.
import { webcrypto as crypto } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'src/app.html');
const OUT = join(root, 'docs/index.html');
const ITER = 250000;
const norm = (c) => c.normalize('NFC').toLowerCase().replace(/\s+/g, '');
const code = norm(process.env.SITE_CODE || '');
if (!code) { console.error('SITE_CODE manquant'); process.exit(1); }

const b64 = (u8) => Buffer.from(u8).toString('base64');
const unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
async function key(salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

if (process.argv.includes('--decrypt')) {
  const html = readFileSync(OUT, 'utf8');
  const j = JSON.parse(html.match(/<script id="payload" type="application\/json">(.*?)<\/script>/s)[1]);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.iv) }, await key(unb64(j.salt)), unb64(j.ct));
  let s = new TextDecoder().decode(pt);
  writeFileSync(SRC, s);
  console.log('src/app.html recréé');
  process.exit(0);
}

if (!existsSync(SRC)) { console.error('src/app.html introuvable (utiliser --decrypt d’abord)'); process.exit(1); }
let app = readFileSync(SRC, 'utf8');
const url = process.env.SUPABASE_URL || '';
const anon = process.env.SUPABASE_ANON_KEY || '';
const q = (s) => s.replace(/[\\']/g, '\\$&');
// Sans variables d'environnement, on garde ce qui est déjà dans src/app.html.
if (url && anon) app = app.replace(/const SB_URL='[^']*', SB_KEY='[^']*';/, `const SB_URL='${q(url)}', SB_KEY='${q(anon)}';`);
const chatOn = /const SB_URL='https:/.test(app);

const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(salt), new TextEncoder().encode(app)));
const pub = JSON.stringify({ v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) });

const shell = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0d3528">
<meta name="robots" content="noindex,nofollow">
<title>Strasbourg, plan pratique</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230d3528'/%3E%3Cpath d='M16 4l2 8 2 2v14h-8V14l2-2z' fill='%23f3b61f'/%3E%3C/svg%3E">
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;background:radial-gradient(120% 80% at 80% 0%,#165040 0%,#0d3528 45%,#06201a 100%);color:#f1f5f2;font:17px/1.45 Barlow,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:24px 18px}
.c{width:100%;max-width:380px}
.k{color:#f3b61f;font-weight:600;font-size:15px}
h1{font:600 34px/1.1 Fraunces,Georgia,serif;margin:2px 0 6px}
p{margin:0 0 18px;opacity:.9;font-size:16px}
label{display:block;font-weight:600;font-size:15px;margin-bottom:6px}
input{width:100%;font:600 20px system-ui,sans-serif;padding:12px 14px;min-height:52px;border-radius:14px;border:2px solid rgba(255,255,255,.3);background:rgba(255,255,255,.1);color:#fff;letter-spacing:.04em}
input:focus{outline:none;border-color:#f3b61f}
button{width:100%;margin-top:12px;min-height:54px;border:0;border-radius:14px;background:#f3b61f;color:#06201a;font:700 17px system-ui,sans-serif;cursor:pointer}
button:disabled{opacity:.6}
.e{min-height:24px;margin-top:10px;color:#ffb3ba;font-weight:600;font-size:15px}
</style>
</head>
<body>
<form class="c" id="f" autocomplete="off">
  <button type="button" id="lg" style="width:auto;min-height:44px;margin:0 0 14px;padding:0 14px;background:transparent;border:1px solid rgba(255,255,255,.3);color:#fff;font:600 15px system-ui,sans-serif;border-radius:999px">English</button>
  <div class="k">Week-end au marché de Noël</div>
  <h1>Strasbourg</h1>
  <p>Ce site est réservé au groupe. Tape le code qu'on t'a donné.</p>
  <label for="code">Code du groupe</label>
  <input id="code" name="code" type="text" inputmode="text" autocapitalize="none" autocorrect="off" spellcheck="false" required>
  <button id="b" type="submit">Entrer</button>
  <div class="e" id="e" role="alert"></div>
</form>
<script id="payload" type="application/json">${pub}</script>
<script>
(async()=>{
 const P=JSON.parse(document.getElementById('payload').textContent);
 const u=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const norm=c=>c.normalize('NFC').toLowerCase().replace(/\\s+/g,'');
 const st={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
 async function open(code){
  const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(norm(code)),'PBKDF2',false,['deriveKey']);
  const k=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:u(P.salt),iterations:P.iter},base,{name:'AES-GCM',length:256},false,['decrypt']);
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:u(P.iv)},k,u(P.ct));
  st.set('sxb-code',norm(code));
  document.open();document.write(new TextDecoder().decode(pt));document.close();
 }
 // Lien avec le code inclus : …/#k=noel2026 (ou #k=noel2026&samedi)
 let h=location.hash.slice(1),fromLink=null;
 const m=h.match(/(?:^|&)k=([^&]*)/);
 if(m){fromLink=decodeURIComponent(m[1]);h=h.replace(m[0],'').replace(/^&/,'');try{history.replaceState(null,'',location.pathname+location.search+(h?'#'+h:''))}catch(e){}}
 // Dans un artefact claude.ai, seule une ancre simple passe : …#noel2026
 const TABS=/^(ven|sam|dim|info|infos|chat|vendredi|samedi|dimanche)$/i;
 if(!fromLink&&h&&!TABS.test(h)){fromLink=decodeURIComponent(h);try{history.replaceState(null,'',location.pathname+location.search)}catch(e){}}
 for(const c of [fromLink,st.get('sxb-code')]){if(c){try{await open(c);return}catch(e){}}}
 const f=document.getElementById('f'),b=document.getElementById('b'),e=document.getElementById('e');
 const EN=st.get('sxb-lang')==='en',$q=s=>document.querySelector(s);
 if(EN){document.documentElement.lang='en';$q('.k').textContent='Christmas market weekend';$q('p').textContent='This site is just for the group. Type the code you were given.';$q('label').textContent='Group code';b.textContent='Enter'}
 $q('#lg').textContent=EN?'Français':'English';$q('#lg').onclick=()=>{st.set('sxb-lang',EN?'fr':'en');location.reload()};
 if(!(window.crypto&&crypto.subtle)){e.textContent='Ce navigateur est trop ancien. Essaie avec Chrome ou Safari à jour.';b.disabled=true;return}
 f.onsubmit=async ev=>{ev.preventDefault();b.disabled=true;e.textContent='';b.textContent=EN?'Opening…':'Ouverture…';
  try{await open(document.getElementById('code').value)}catch(x){e.textContent=EN?'This code doesn’t work. Check it and try again.':'Ce code ne marche pas. Vérifie et réessaie.';b.disabled=false;b.textContent=EN?'Enter':'Entrer'}};
 document.getElementById('code').focus();
})();
</script>
</body>
</html>
`;
writeFileSync(OUT, shell);
console.log(`docs/index.html écrit (${(shell.length / 1024).toFixed(0)} Ko), chat ${chatOn ? 'branché' : 'non branché'}`);
