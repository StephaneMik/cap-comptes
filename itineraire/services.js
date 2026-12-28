/* Services en ligne gratuits, sans clé : adresses, itinéraires, altitudes, bornes. */
window.Services = (() => {
'use strict';
const M = window.Moteur;
const OSRM = ['https://router.project-osrm.org', 'https://routing.openstreetmap.de/routed-car'];
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const pause = ms => new Promise(r => setTimeout(r, ms));

async function json(url, opt = {}, delai = 20000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), delai);
  try {
    const r = await fetch(url, { ...opt, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
/* Essaie chaque serveur, puis refait un tour après une pause : ces services gratuits sont parfois saturés. */
async function premier(bases, fn) {
  let err;
  for (let tour = 0; tour < 2; tour++) {
    if (tour) await pause(3000);
    for (const b of bases) { try { return await fn(b); } catch (e) { err = e; } }
  }
  throw err;
}

/* France : Géoplateforme (IGN). Étranger : Photon (OpenStreetMap). */
async function chercher(q) {
  const [fr, monde] = await Promise.allSettled([
    json('https://data.geopf.fr/geocodage/search?limit=5&q=' + encodeURIComponent(q), {}, 8000),
    json('https://photon.komoot.io/api?limit=6&lang=fr&q=' + encodeURIComponent(q), {}, 8000)]);
  if (fr.status === 'rejected' && monde.status === 'rejected') throw new Error('recherche d’adresse indisponible');
  const a = ((fr.value && fr.value.features) || []).map(f => ({
    nom: f.properties.label, detail: (f.properties.context || '').split(', ').slice(0, 2).join(', '), p: f.geometry.coordinates }));
  const frKo = !a.length;
  const b = ((monde.value && monde.value.features) || []).filter(f => frKo || f.properties.countrycode !== 'FR').map(f => {
    const x = f.properties;
    return { nom: [x.name || [x.housenumber, x.street].filter(Boolean).join(' '), x.city !== x.name && x.city].filter(Boolean).join(', '),
      detail: [x.state, x.country].filter(Boolean).join(', '), p: f.geometry.coordinates, ville: x.type === 'city' };
  });
  // Une ville étrangère (Turin, Bruxelles) passe avant les rues françaises approchantes,
  // sauf si le texte saisi est le début d'une commune française ou contient un numéro.
  const nu = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), debut = nu(q.split(',')[0]).trim();
  const commune = ((fr.value && fr.value.features) || []).some(f => f.properties.type === 'municipality' && nu(f.properties.name).startsWith(debut));
  const res = commune || /\d/.test(q) ? [...a, ...b] : [...b.filter(x => x.ville), ...a, ...b.filter(x => !x.ville)];
  const vus = new Set();
  return res.filter(x => { const k = x.nom + '|' + x.detail; return !vus.has(k) && vus.add(k); }).slice(0, 8);
}

function itineraires(points) {
  const c = points.map(p => p.map(x => x.toFixed(6)).join(',')).join(';');
  const q = '?overview=false&steps=true&geometries=geojson&annotations=speed' + (points.length === 2 ? '&alternatives=2' : '');
  return premier(OSRM, async b => {
    const r = await json(`${b}/route/v1/driving/${c}${q}`, {}, 40000);
    if (r.code !== 'Ok') throw new Error(r.message || r.code);
    return r.routes;
  });
}

/* Relief IGN ; null si indisponible (le calcul se fait alors à plat). */
async function altitudes(ech) {
  try {
    const z = [];
    for (let i = 0; i < ech.length; i += 120) {
      const lot = ech.slice(i, i + 120), l = k => lot.map(e => e.p[k].toFixed(5)).join('|');
      const r = await json(`https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?resource=ign_rge_alti_wld&zonly=true&delimiter=${encodeURIComponent('|')}&lon=${encodeURIComponent(l(0))}&lat=${encodeURIComponent(l(1))}`);
      z.push(...r.elevations); await pause(220);
    }
    const connu = z.filter(v => v > -1000).length;
    if (z.length !== ech.length || connu < z.length / 2) return null;
    let der = z.find(v => v > -1000);
    const alt = z.map(v => (der = v > -1000 ? v : der));
    return { points: ech.map((e, i) => ({ km: e.km, alt: alt[i] })), part: connu / z.length };
  } catch { return null; }
}

/* France : liste issue de la base nationale, livrée avec l'application. */
let liste = null;
async function bornesFrance() {
  if (!liste) liste = await json('bornes-france.json', {}, 30000);
  return liste;
}

/* État en direct de toute la France (environ 2 Mo), réutilisé pendant `age` ms. */
const DIRECT = 'https://proxy.transport.data.gouv.fr/resource/consolidation-nationale-irve-dynamique';
let flux = null;
async function direct(voulus, age) {
  if (!flux || Date.now() - flux.lu > age) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 40000);
    try {
      const r = await fetch(DIRECT, { signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      flux = { lu: Date.now(), csv: await r.text() };
    } finally { clearTimeout(t); }
  }
  return { lu: flux.lu, points: M.lireDirect(flux.csv, voulus) };
}

/* Hors de France : OpenStreetMap, sans état en direct. */
const memo = new Map();
async function bornesOSM(bbox, ids) {
  const [o, s, e, n] = bbox.map((v, i) => (i < 2 ? Math.floor : Math.ceil)(v * 2) / 2);
  const cle = [o, s, e, n, ...ids].join('_');
  if (memo.has(cle)) return memo.get(cle);
  // Même filtre que le tri fin de lireBornes, dans la syntaxe d'Overpass.
  const mots = M.OPERATEURS.filter(x => ids.includes(x.id)).map(x => x.re.source.replace(/\\b/g, '').replace(/\\s/g, ' ')).join('|');
  const q = `[out:json][timeout:60][bbox:${s},${o},${n},${e}];nwr[amenity=charging_station][~"^(operator|network|brand|name)$"~"${mots}",i];out center tags;`;
  const res = await premier(OVERPASS, async u => {
    const r = await json(u, { method: 'POST', body: new URLSearchParams({ data: q }) }, 70000);
    if (r.remark && /error/i.test(r.remark)) throw new Error('réponse incomplète');
    return M.lireBornes(r.elements, ids);
  });
  memo.set(cle, res);
  return res;
}

/* Détour réel par la route : (avant -> borne -> après) - (avant -> après). */
async function detours(tr, liste, suivi) {
  const total = tr.km[tr.km.length - 1], F = 15, LOT = 30;
  for (let i = 0; i < liste.length; i += LOT) {
    const lot = liste.slice(i, i + LOT), n = lot.length;
    suivi && suivi(i, liste.length);
    const pts = [...lot.map(b => M.pointAu(tr, Math.max(0, b.km - F))), ...lot.map(b => b.p),
      ...lot.map(b => M.pointAu(tr, Math.min(total, b.km + F)))];
    const c = pts.map(p => p[0].toFixed(6) + ',' + p[1].toFixed(6)).join(';');
    const suite = (a, z) => Array.from({ length: z - a }, (_, k) => k + a).join(';');
    try {
      const r = await premier(OSRM, async b => {
        const x = await json(`${b}/table/v1/driving/${c}?annotations=distance,duration&sources=${suite(0, 2 * n)}&destinations=${suite(n, 3 * n)}`);
        if (x.code !== 'Ok' || !x.distances) throw new Error(x.code);
        return x;
      });
      lot.forEach((b, k) => {
        const f = m => (m[k][k] == null || m[n + k][n + k] == null || m[k][n + k] == null) ? null : m[k][k] + m[n + k][n + k] - m[k][n + k];
        const d = f(r.distances), t = f(r.durations);
        if (d != null && t != null) { b.detourKm = Math.max(0, d / 1000); b.detourMin = Math.max(0, t / 60); b.estime = false; }
      });
    } catch { /* on garde l'estimation à vol d'oiseau */ }
    await pause(1000);
  }
}
return { chercher, itineraires, altitudes, bornesFrance, bornesOSM, direct, detours };
})();
