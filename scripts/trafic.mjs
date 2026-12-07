// Vérifie les infos trafic et écrit docs/trafic.json. Lancé toutes les heures par GitHub Actions.
// Chaque source est indépendante : si une clé manque ou si une API répond mal,
// la ligne affiche « pas vérifié » au lieu de faire échouer le reste.
//
// Clés (secrets GitHub, toutes facultatives) :
//   CTS_TOKEN   jeton de l'API CTS (https://www.cts-strasbourg.eu/fr/portail-open-data/)
//   SNCF_TOKEN  jeton de l'API SNCF (https://numerique.sncf.com/startup/api/)
//   PRIM_KEY    clé de l'API PRIM Île-de-France Mobilités (https://prim.iledefrance-mobilites.fr/)
// Sans clé : vigilance météo (MeteoAlarm, source Météo-France) et message manuel (trafic-manuel.json).
//
// FORCE=1 pour lancer hors de la période du week-end (test). NOW=2026-12-11T10:00:00+01:00 pour simuler une heure.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'docs/trafic.json');
const MANUAL = join(root, 'trafic-manuel.json');
const now = process.env.NOW ? new Date(process.env.NOW) : new Date();
const START = new Date('2026-12-11T07:00:00+01:00');
const END = new Date('2026-12-13T15:00:00+01:00');
const FORCE = process.env.FORCE === '1';

const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
if (!FORCE && now < START) { console.log('Avant le week-end : rien à faire.'); process.exit(0); }
if (!FORCE && now > END) {
  if (!prev.final) {
    writeFileSync(OUT, JSON.stringify({ ...prev, active: false, final: true }, null, 1));
    console.log('Fin du week-end : dernière mise à jour marquée.');
  }
  process.exit(0);
}

// Heure de Paris
const P = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', hour: 'numeric', minute: 'numeric', hour12: false })
  .formatToParts(now).filter((p) => p.type !== 'literal').map((p) => [p.type, +p.value]));
const day = P.day, mins = P.hour * 60 + P.minute; // 11, 12 ou 13 décembre

const TIMEOUT = 20000;
async function get(url, opts = {}) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(TIMEOUT), headers: { 'User-Agent': 'sxb-weekend-trafic/1.0', ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`HTTP ${r.status} sur ${new URL(url).host}`);
  return r;
}
const basic = (tok) => 'Basic ' + Buffer.from(tok + ':').toString('base64');
const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const cut = (s, n = 220) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const none = (src, why) => ({ src, level: 'none', text: why });

/* ---------- Tram A (CTS) ---------- */
async function cts() {
  const SRC = 'Tram A';
  const tok = process.env.CTS_TOKEN;
  if (!tok) return none(SRC, 'pas vérifié (clé CTS manquante). Voir cts-strasbourg.eu.');
  const j = await (await get('https://api.cts-strasbourg.eu/v1/siri/2.0/general-message', { headers: { Authorization: basic(tok), Accept: 'application/json' } })).json();
  // Réponse SIRI-Lite : ServiceDelivery.GeneralMessageDelivery[].InfoMessage[]
  const deliveries = [].concat(j?.ServiceDelivery?.GeneralMessageDelivery || j?.GeneralMessageDelivery || []);
  const msgs = deliveries.flatMap((d) => [].concat(d?.InfoMessage || []));
  const texts = (o) => { const out = []; const walk = (x) => { if (!x) return; if (typeof x === 'string') return; if (Array.isArray(x)) return x.forEach(walk); if (typeof x === 'object') { if (typeof x.Value === 'string') out.push(x.Value); for (const [k, v] of Object.entries(x)) if (k !== 'Value') walk(v); } }; walk(o); return out; };
  const valid = (m) => { const until = m?.ValidUntilTime && new Date(m.ValidUntilTime); return !until || isNaN(until) || until > now; };
  const hits = msgs.filter(valid).filter((m) => {
    const lines = [].concat(m?.Content?.ImpactedLineRef || m?.Content?.LineRef || []).map(String);
    const txt = texts(m.Content).join(' ');
    return lines.some((l) => /^(A|TRAM[_ -]?A)$/i.test(l.trim())) || /\b(tram|ligne)\s*A\b/i.test(txt) || /émile mathis|homme de fer|porte de l.h[ôo]pital|gare centrale/i.test(txt);
  });
  if (!hits.length) return { src: SRC, level: 'ok', text: 'circule normalement.' };
  const t = hits.map((m) => clean(texts(m.Content).sort((a, b) => b.length - a.length)[0] || '')).filter(Boolean);
  const blocking = t.some((s) => /interrompu|interruption|ne circule pas|aucun tram|suspendu|coupé/i.test(s));
  const onlyMarket = t.every((s) => /langstross|broglie|alt winm[äa]rik|march[ée] de no[ëe]l/i.test(s) && !blocking);
  return { src: SRC, level: blocking ? 'bad' : onlyMarket ? 'ok' : 'warn', text: cut([...new Set(t)].slice(0, 2).join(' · ')) || 'message en cours, voir cts-strasbourg.eu.' };
}

/* ---------- Trains Ouigo (API SNCF, Navitia) ---------- */
async function train(num, date, label, watchStop) {
  const SRC = `Train ${num} (${label})`;
  const tok = process.env.SNCF_TOKEN;
  if (!tok) return none(SRC, 'pas vérifié (clé SNCF manquante). Voir l\'appli Ouigo.');
  const url = `https://api.sncf.com/v1/coverage/sncf/vehicle_journeys?headsign=${num}&since=${date}T000000&until=${date}T235959&count=5&depth=1`;
  let j;
  try { j = await (await get(url, { headers: { Authorization: tok } })).json(); }
  catch (e) { if (/HTTP 404/.test(e.message)) return { src: SRC, level: 'none', text: 'pas encore dans les données SNCF.' }; throw e; }
  const vjs = j.vehicle_journeys || [];
  if (!vjs.length) return { src: SRC, level: 'none', text: 'pas encore dans les données SNCF.' };
  const ids = new Set(vjs.flatMap((v) => (v.disruptions || []).map((d) => d.id)));
  const ds = (j.disruptions || []).filter((d) => ids.has(d.id) && d.status !== 'past');
  if (!ds.length) return { src: SRC, level: 'ok', text: 'à l\'heure.' };
  const d = ds[0];
  const effect = d.severity?.effect || '';
  const msg = clean((d.messages || []).map((m) => m.text).join(' '));
  if (effect === 'NO_SERVICE') return { src: SRC, level: 'bad', text: 'SUPPRIMÉ. ' + cut(msg || 'Voir l\'appli Ouigo.') };
  // retard à l'arrêt surveillé
  const stops = (d.impacted_objects || []).flatMap((o) => o.impacted_stops || []);
  const st = stops.find((s) => new RegExp(watchStop, 'i').test(s.stop_point?.name || '')) || stops[stops.length - 1];
  const toMin = (h) => (h && h.length >= 4 ? +h.slice(0, 2) * 60 + +h.slice(2, 4) : null);
  const base = toMin(st?.base_arrival_time), amended = toMin(st?.amended_arrival_time);
  const late = base != null && amended != null ? (amended - base + 1440) % 1440 : null;
  if (late != null && late > 0) {
    const hh = `${String(Math.floor(amended / 60)).padStart(2, '0')}h${String(amended % 60).padStart(2, '0')}`;
    return { src: SRC, level: late >= 30 ? 'bad' : 'warn', text: `retard d'environ ${late} min, arrivée prévue ${hh}.${msg ? ' ' + cut(msg, 140) : ''}` };
  }
  if (effect === 'SIGNIFICANT_DELAYS' || effect === 'REDUCED_SERVICE' || effect === 'MODIFIED_SERVICE' || effect === 'DETOUR')
    return { src: SRC, level: 'warn', text: cut(msg || 'service modifié, voir l\'appli Ouigo.') };
  return { src: SRC, level: 'ok', text: msg ? 'à l\'heure. ' + cut(msg, 140) : 'à l\'heure.' };
}

/* ---------- Métro et RER vers Paris Gare de l'Est (PRIM) ---------- */
const PARIS_LINES = [
  { mode: /metro/i, name: '4' }, { mode: /metro/i, name: '5' }, { mode: /metro/i, name: '7' },
  { mode: /rer|rapidtransit/i, name: 'B' }, { mode: /rer|rapidtransit/i, name: 'D' }, { mode: /rer|rapidtransit/i, name: 'E' },
];
async function paris() {
  const SRC = 'Paris, vers la gare de l\'Est (métro 4, 5, 7, RER B, D, E)';
  const key = process.env.PRIM_KEY;
  if (!key) return none(SRC, 'pas vérifié (clé PRIM manquante). Voir l\'appli Bonjour RATP ou IDF Mobilités.');
  const j = await (await get('https://prim.iledefrance-mobilites.fr/marketplace/disruptions_bulk/disruptions/v2', { headers: { apikey: key, Accept: 'application/json' } })).json();
  const byId = new Map((j.disruptions || []).map((d) => [d.id, d]));
  const t = (s) => { const m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/); return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+01:00`) : null; };
  const active = (d) => !(d.applicationPeriods || []).length || d.applicationPeriods.some((p) => { const a = t(p.begin), b = t(p.end); return (!a || a <= new Date(now.getTime() + 3 * 36e5)) && (!b || b >= now); });
  const out = [];
  let worst = 'ok';
  for (const L of PARIS_LINES) {
    const line = (j.lines || []).find((l) => String(l.shortName || l.name).toUpperCase() === L.name && L.mode.test(l.mode || ''));
    if (!line) continue;
    const dIds = new Set((line.impactedObjects || []).flatMap((o) => o.disruptionIds || []));
    const ds = [...dIds].map((id) => byId.get(id)).filter(Boolean).filter(active)
      .filter((d) => (d.cause || '').toUpperCase() !== 'TRAVAUX' || (d.severity || '').toUpperCase() === 'BLOQUANTE');
    const sev = ds.map((d) => (d.severity || '').toUpperCase());
    const lvl = sev.includes('BLOQUANTE') ? 'bad' : sev.includes('PERTURBEE') ? 'warn' : 'ok';
    if (lvl === 'ok') continue;
    if (lvl === 'bad' || worst === 'ok') worst = lvl;
    const label = (/metro/i.test(line.mode) ? 'Métro ' : 'RER ') + L.name;
    out.push(`${label} : ${cut(clean(ds.find((d) => (d.severity || '').toUpperCase() === (lvl === 'bad' ? 'BLOQUANTE' : 'PERTURBEE'))?.title || 'perturbé'), 90)}`);
  }
  if (!out.length) return { src: SRC, level: 'ok', text: 'pas de problème signalé.' };
  return { src: SRC, level: worst, text: out.join(' · ') };
}

/* ---------- Vigilance météo Bas-Rhin (MeteoAlarm, source Météo-France) ---------- */
async function meteo() {
  const SRC = 'Météo (Bas-Rhin)';
  const xml = await (await get('https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-france')).text();
  const entries = xml.split(/<entry[\s>]/).slice(1);
  const tag = (e, n) => clean((e.match(new RegExp(`<(?:cap:)?${n}[^>]*>([\\s\\S]*?)</(?:cap:)?${n}>`, 'i')) || [])[1]);
  const hits = entries.filter((e) => /Bas-Rhin/i.test(tag(e, 'areaDesc'))).map((e) => ({
    sev: tag(e, 'severity'), event: tag(e, 'event'), expires: new Date(tag(e, 'expires') || 0), onset: new Date(tag(e, 'onset') || tag(e, 'effective') || 0),
  })).filter((h) => !/minor|unknown/i.test(h.sev) && (isNaN(h.expires) || h.expires > now) && (isNaN(h.onset) || h.onset < END));
  if (!hits.length) return { src: SRC, level: 'ok', text: 'pas de vigilance.' };
  const fr = { Moderate: 'jaune', Severe: 'orange', Extreme: 'rouge' };
  const ev = (s) => s.replace(/^(yellow|orange|red|moderate|severe|extreme)\s*/i, '').replace(/\s*warning$/i, '').trim()
    .replace(/^wind$/i, 'vent').replace(/^snow[- ]?ice$/i, 'neige-verglas').replace(/^rain$/i, 'pluie').replace(/^thunderstorms?$/i, 'orages')
    .replace(/^flooding$/i, 'crues').replace(/^low[- ]temperature$/i, 'grand froid').replace(/^fog$/i, 'brouillard').replace(/^rain[- ]flood$/i, 'pluie-inondation');
  const worst = hits.some((h) => /severe|extreme/i.test(h.sev)) ? 'bad' : 'warn';
  const txt = [...new Set(hits.map((h) => `vigilance ${fr[h.sev] || h.sev.toLowerCase()} ${ev(h.event)}`.trim()))].join(', ');
  return { src: SRC, level: worst, text: txt + '. Détails sur vigilance.meteofrance.fr.' };
}

/* ---------- Message manuel (marché, etc.) ---------- */
function manuel() {
  if (!existsSync(MANUAL)) return [];
  try {
    const m = JSON.parse(readFileSync(MANUAL, 'utf8'));
    return [].concat(m).filter((x) => x && x.text && (!x.until || new Date(x.until) > now))
      .map((x) => ({ src: x.src || 'Marché de Noël', level: ['ok', 'warn', 'bad'].includes(x.level) ? x.level : 'warn', text: String(x.text) }));
  } catch { return [none('Message manuel', 'fichier trafic-manuel.json illisible.')]; }
}

/* ---------- Assemblage ---------- */
const jobs = [['Tram A', cts]];
if (day === 11 && mins < 16 * 60 + 30) jobs.push(['Paris', paris]);
if (day === 11 && mins < 19 * 60 + 30) jobs.push(['Train 7693 (aller)', () => train('7693', '20261211', 'aller', 'strasbourg')]);
if (day >= 12 || (day === 11 && mins >= 19 * 60 + 30)) jobs.push(['Train 7692 (retour)', () => train('7692', '20261213', 'retour dimanche', 'paris')]);
jobs.push(['Météo', meteo]);

const items = [];
for (const [name, fn] of jobs) {
  try { items.push(await fn()); }
  catch (e) { console.error(name, e.message); items.push(none(name, 'pas vérifié (source indisponible).')); }
}
items.push(...manuel());

const order = { ok: 0, none: 0, warn: 1, bad: 2 };
const level = items.reduce((w, i) => (order[i.level] > order[w] ? i.level : w), 'ok');
const checked = items.some((i) => i.level !== 'none');
const title = !checked ? 'Infos trafic : sources indisponibles, vérifiez vous-mêmes' : { ok: 'Rien à signaler', warn: 'Quelques gênes à prévoir', bad: 'Problème : lire avant de partir' }[level];
const out = { active: true, final: false, updated: now.toISOString(), level: checked ? level : 'warn', title, items };
writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
