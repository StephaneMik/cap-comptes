/* Calculs purs (sans réseau ni écran) : consommation, bornes sur le trajet, recharge. */
(function (root) {
'use strict';
const R = 6371008.8, RAD = Math.PI / 180, G = 9.81;

/* Batterie utile (kWh) et courbe de recharge approchée [niveau %, kW].
   Courbes calées sur les durées 10-80 % annoncées (environ 12 et 20 min). */
const VEHICULES = {
  my25: { nom: 'G6 Performance 2025 et après (80,8 kWh)', batterie: 80, masse: 2300,
    courbe: [[0, 250], [8, 400], [15, 440], [35, 390], [50, 310], [65, 230], [80, 140], [90, 70], [100, 12]] },
  my24: { nom: 'G6 Performance 2024 (87,5 kWh)', batterie: 87.5, masse: 2220,
    courbe: [[0, 180], [8, 270], [20, 275], [35, 235], [50, 190], [65, 150], [80, 105], [90, 50], [100, 10]] },
};
const TYPES = ['autoroute', 'nationale', 'departementale', 'ville'];
const CDA = 0.657, CRR = 0.009, RENDEMENT = 0.86, REGEN = 0.7;
const ARRETS = { autoroute: 0, nationale: 5, departementale: 12, ville: 35 }; // Wh/km perdus en relances

function distance(a, b) { // [lon, lat], en mètres
  const s = Math.sin((b[1] - a[1]) * RAD / 2) ** 2 +
    Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/* Consommation à plat, en Wh/km. c : { vehicule, temperature, charge (kg), pluie, correction } */
function consommation(type, vitesse, c) {
  const v = Math.max(5, vitesse) / 3.6, t = c.temperature;
  const masse = VEHICULES[c.vehicule].masse + (c.charge || 0);
  const air = 353 / (273.15 + t);
  const roul = masse * G * CRR * (1 + 0.006 * Math.max(0, 20 - t)) * (c.pluie ? 1.15 : 1);
  const aero = 0.5 * air * CDA * v * v;
  const aux = t < 20 ? Math.min(4.5, 0.4 + 0.11 * (20 - t)) : 0.4 + 0.08 * Math.max(0, t - 24);
  return ((aero + roul) / 3.6 / RENDEMENT + ARRETS[type] + aux * 1000 / (v * 3.6)) * (c.correction || 1);
}

/* vitesse : vitesse libre estimée par le service d'itinéraire, en km/h */
function typeRoute(classes, ref, vitesse) {
  // Les serveurs publics n'envoient pas toujours les classes : la référence « A 6 » ou une vitesse
  // libre de 95 km/h et plus suffisent. Les portions limitées à 90 comptent comme voie rapide.
  if (classes.includes('motorway') || vitesse >= 95) return 'autoroute';
  if (vitesse < 45) return 'ville';
  if (/(^|;)\s*A\s?\d/.test(ref || '')) return vitesse >= 75 ? 'autoroute' : 'nationale';
  if (/(^|;)\s*N\s?\d/.test(ref || '') || vitesse >= 80) return 'nationale';
  return 'departementale';
}

/* Réponse OSRM -> { pts, km[], types[], arrets[] } ; types[i] concerne le tronçon i-1 -> i */
function lireTrajet(route) {
  const pts = [], km = [], types = [];
  for (const leg of route.legs) {
    const vit = (leg.annotation && leg.annotation.speed) || [];
    let n = 0;
    for (const s of leg.steps) {
      const g = s.geometry.coordinates;
      const dernier = s.maneuver && s.maneuver.type === 'arrive';
      const moy = s.duration > 0 ? s.distance / s.duration * 3.6 : 50;
      // Une étape peut mêler plusieurs classes : on suit les intersections le long du tracé.
      const inter = s.intersections || [];
      let k = 0, classes = (inter[0] && inter[0].classes) || [];
      for (let i = 0; i < g.length; i++) {
        while (k + 1 < inter.length && inter[k + 1].location[0] === g[i][0] && inter[k + 1].location[1] === g[i][1]) k++;
        if (!pts.length) { pts.push(g[i]); km.push(0); types.push(null); }
        else if (i > 0 && !dernier) {
          const v = vit[n] != null ? vit[n] * 3.6 : moy; n++;
          pts.push(g[i]); km.push(km[km.length - 1] + distance(g[i - 1], g[i]) / 1000);
          types.push(typeRoute(classes, s.ref, v));
        }
        classes = (inter[k] && inter[k].classes) || [];
      }
    }
  }
  return { pts, km, types };
}

/* Points régulièrement espacés, pour demander les altitudes. */
function echantillon(tr, max) {
  const total = tr.km[tr.km.length - 1], n = Math.max(2, Math.min(max, Math.ceil(total) + 1));
  return Array.from({ length: n }, (_, i) => { const k = total * i / (n - 1); return { km: k, p: pointAu(tr, k) }; });
}
function indiceAu(km, x) { // plus petit i avec km[i] >= x
  let a = 0, b = km.length - 1;
  while (a < b) { const m = (a + b) >> 1; if (km[m] < x) a = m + 1; else b = m; }
  return a;
}
function interp(xs, ys, x) {
  const i = indiceAu(xs, x);
  if (i === 0) return ys[0];
  if (x >= xs[i]) return ys[i];
  const d = xs[i] - xs[i - 1];
  return d ? ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / d : ys[i];
}
function pointAu(tr, x) { return tr.pts[indiceAu(tr.km, x)]; }

/* Cumuls d'énergie (kWh) et de durée (h) le long du trajet.
   relief : [{ km, alt }] ou null ; c.vitesses : km/h par type de route */
function profil(tr, relief, c) {
  const wh = {}, parType = {};
  TYPES.forEach(t => { wh[t] = consommation(t, c.vitesses[t], c); parType[t] = 0; });
  const masse = VEHICULES[c.vehicule].masse + (c.charge || 0);
  const kr = [0], er = [0];
  let montee = 0;
  if (relief) for (let i = 1; i < relief.length; i++) {
    const dh = relief[i].alt - relief[i - 1].alt, pot = masse * G * dh / 3.6e6;
    montee += Math.max(0, dh);
    kr.push(relief[i].km); er.push(er[i - 1] + (dh > 0 ? pot / RENDEMENT : pot * REGEN));
  }
  const energie = [0], heures = [0];
  let e = 0, h = 0;
  for (let i = 1; i < tr.km.length; i++) {
    const d = tr.km[i] - tr.km[i - 1], t = tr.types[i];
    e += d * wh[t] / 1000; h += d / c.vitesses[t]; parType[t] += d;
    energie.push(e + interp(kr, er, tr.km[i])); heures.push(h);
  }
  return { energie, heures, parType, wh, montee, km: tr.km, total: tr.km[tr.km.length - 1] };
}

/* Position la plus proche sur le trajet : { km, ecart (m) } */
function projeter(tr, p) {
  const kx = Math.cos(p[1] * RAD) * RAD * R, ky = RAD * R;
  let best = Infinity, km = 0;
  for (let i = 1; i < tr.pts.length; i++) {
    const ax = (tr.pts[i - 1][0] - p[0]) * kx, ay = (tr.pts[i - 1][1] - p[1]) * ky;
    const dx = (tr.pts[i][0] - p[0]) * kx - ax, dy = (tr.pts[i][1] - p[1]) * ky - ay;
    const l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
    const q = (ax + u * dx) ** 2 + (ay + u * dy) ** 2;
    if (q < best) { best = q; km = tr.km[i - 1] + u * (tr.km[i] - tr.km[i - 1]); }
  }
  return { km, ecart: Math.sqrt(best) };
}

/* Minutes pour passer de a % à b % sur une borne de `kw` */
function tempsCharge(a, b, kw, c) {
  const v = VEHICULES[c.vehicule], xs = v.courbe.map(x => x[0]), ys = v.courbe.map(x => x[1]);
  const froid = c.temperature < 10 ? Math.max(0.65, 1 - 0.0175 * (10 - c.temperature)) : 1;
  let h = 0;
  for (let s = a; s < b - 1e-9; s += 1) {
    const pas = Math.min(1, b - s);
    h += v.batterie * pas / 100 / (Math.min(interp(xs, ys, s + pas / 2) * froid, kw) * 0.95);
  }
  return h * 60;
}

const ARRET_FIXE = 5; // min : se garer, brancher, payer

/* Énergie en % entre deux arrêts (null = départ ou arrivée), demi-détours compris */
function besoin(pr, c, a, b) {
  const E = x => interp(pr.km, pr.energie, x);
  const demi = s => (s ? Math.max(0, s.detourKm || 0) / 2 * pr.wh.departementale / 1000 : 0);
  return (E(b ? b.km : pr.total) - E(a ? a.km : 0) + demi(a) + demi(b)) / VEHICULES[c.vehicule].batterie * 100;
}

/* Déroulé du trajet avec les bornes choisies. c : socDepart, socMin, socArrivee, socMax ;
   borne.cible (facultatif) : % voulu en repartant ; borne.min (facultatif) : % voulu en y arrivant. */
const seuil = (s, c) => (s ? (s.min != null ? s.min : c.socMin) : c.socArrivee);
function simuler(pr, choisies, c) {
  const st = [...choisies].sort((x, y) => x.km - y.km);
  const H = x => interp(pr.km, pr.heures, x) * 60;
  let soc = c.socDepart, prev = null, minutes = 0, charge = 0, detour = 0, kwh = 0, kmDetour = 0, ok = true;
  const arrets = [];
  for (let i = 0; i <= st.length; i++) {
    const s = st[i] || null;
    minutes += H(s ? s.km : pr.total) - H(prev ? prev.km : 0);
    soc -= besoin(pr, c, prev, s);
    if (!s) break;
    const suivant = st[i + 1] || null;
    const requis = besoin(pr, c, s, suivant) + seuil(suivant, c);
    const arrivee = soc;
    const cible = Math.max(arrivee, 0, s.cible != null ? s.cible : Math.min(c.socMax, requis));
    const tps = tempsCharge(Math.max(0, arrivee), cible, s.kw, c);
    const e = (cible - Math.max(0, arrivee)) / 100 * VEHICULES[c.vehicule].batterie;
    const bas = arrivee < seuil(s, c) - 0.05;
    if (bas) ok = false;
    minutes += (s.detourMin || 0) / 2;
    arrets.push({ borne: s, arrivee, bas, depart: cible, minutes: tps, kwh: e, a: minutes });
    minutes += tps + ARRET_FIXE + (s.detourMin || 0) / 2;
    charge += tps; detour += s.detourMin || 0; kmDetour += Math.max(0, s.detourKm || 0); kwh += e;
    soc = cible; prev = s;
  }
  if (soc < c.socArrivee - 0.05) ok = false;
  return { arrets, socFinal: soc, minutes, charge, detour, kmDetour, kwh, ok };
}

/* Meilleure suite d'arrêts (durée totale minimale), ou null si aucune ne convient.
   borne.malus (facultatif) : minutes fictives, pour ne retenir un réseau d'appoint que s'il fait gagner davantage. */
function planAuto(pr, bornes, c) {
  const st = [...bornes].sort((x, y) => x.km - y.km), n = st.length;
  if (c.socDepart - besoin(pr, c, null, null) >= c.socArrivee) return [];
  const lab = st.map(() => null);
  let fin = null;
  st.forEach((s, j) => {
    const a = c.socDepart - besoin(pr, c, null, s);
    if (a >= c.socMin) lab[j] = { cout: (s.detourMin || 0) + (s.malus || 0), soc: a, prec: -1 };
  });
  for (let i = 0; i < n; i++) {
    if (!lab[i]) continue;
    const fixe = lab[i].cout + ARRET_FIXE;
    for (let j = i + 1; j <= n; j++) {
      const s = st[j] || null, requis = besoin(pr, c, st[i], s) + (s ? c.socMin : c.socArrivee);
      if (requis > c.socMax) continue;
      const dep = Math.max(lab[i].soc, requis);
      const cout = fixe + tempsCharge(lab[i].soc, dep, st[i].kw, c) + (s ? (s.detourMin || 0) + (s.malus || 0) : 0);
      if (!s) { if (!fin || cout < fin.cout) fin = { cout, prec: i }; }
      else if (!lab[j] || cout < lab[j].cout) lab[j] = { cout, soc: dep - requis + c.socMin, prec: i };
    }
  }
  if (!fin) return null;
  const res = [];
  for (let i = fin.prec; i >= 0; i = lab[i].prec) res.unshift(st[i]);
  return res;
}

/* ---- Bornes OpenStreetMap ---- */
const OPERATEURS = [
  ['electra', 'Electra', /\belectra\b/i, 300], ['atlante', 'Atlante', /\batlante\b/i, 150],
  ['ionity', 'Ionity', /\bionity\b/i, 350], ['fastned', 'Fastned', /\bfastned\b/i, 300],
  ['powerdot', 'Powerdot', /power\s?dot/i, 150], ['bump', 'Bump', /\bbump\b/i, 150],
  ['tesla', 'Tesla', /\btesla\b/i, 150], ['total', 'TotalEnergies', /total\s?energies/i, 150],
  ['allego', 'Allego', /\ballego\b/i, 150],
  ['engie', 'Engie Vianeo', /\b(engie|vianeo)\b/i, 150], ['izivia', 'Izivia', /\bizivia\b/i, 100],
  ['driveco', 'Driveco', /\bdriveco\b/i, 150], ['zunder', 'Zunder', /\bzunder\b/i, 150],
  ['lidl', 'Lidl', /\blidl\b/i, 100], ['leclerc', 'E.Leclerc', /leclerc/i, 100],
].map(([id, nom, re, kw]) => ({ id, nom, re, kw }));

function kilowatts(txt) {
  const v = String(txt || '').split(/[;,/]/).map(x => {
    const m = /(\d+(?:\.\d+)?)\s*(kw|kva|w)?/i.exec(x);
    return m ? (/^w$/i.test(m[2] || '') || +m[1] > 2000 ? m[1] / 1000 : +m[1]) : 0;
  });
  return Math.max(0, ...v);
}
function lireBornes(elements, ids) {
  const ops = OPERATEURS.filter(o => ids.includes(o.id)), res = [];
  for (const el of elements) {
    const t = el.tags || {}, lon = el.lon ?? (el.center && el.center.lon), lat = el.lat ?? (el.center && el.center.lat);
    if (lon == null || t.motorcar === 'no' || /^(private|no)$/.test(t.access || '')) continue;
    const op = ops.find(o => [t.operator, t.network, t.brand, t.name].some(x => x && o.re.test(x)));
    if (!op) continue;
    const prises = Object.keys(t).filter(k => /^socket:[^:]+$/.test(k) && t[k] !== 'no');
    if (prises.length && !prises.some(k => /combo/.test(k) || (op.id === 'tesla' && /tesla/.test(k)))) continue;
    const lu = kilowatts(t['socket:type2_combo:output']) || kilowatts(t['charging_station:output']) ||
      kilowatts(t['maxpower']) || kilowatts(t['socket:tesla_supercharger:output']);
    const nb = parseInt(t.capacity, 10) || parseInt(t['socket:type2_combo'], 10) || 0;
    const proche = res.find(b => b.op === op.id && distance(b.p, [lon, lat]) < 150);
    if (proche) { // même station cartographiée en plusieurs points
      proche.nb += nb || 1;
      if (lu && (proche.suppose || lu > proche.kw)) { proche.kw = lu; proche.suppose = false; }
      continue;
    }
    res.push({ id: el.type[0] + el.id, op: op.id, opNom: op.nom, nom: t.name || t.branch || t['addr:city'] || op.nom,
      p: [lon, lat], kw: lu || op.kw, suppose: !lu, nb });
  }
  return res;
}

/* ---- Base nationale : liste des stations et état en direct ---- */
/* lignes de bornes-france.json : [réseau, nom, lon, lat, [[kW, "point point…"], …]]
   Seuls les points d'au moins kwMin comptent, pour la puissance comme pour les places libres. */
function lireStations(lignes, ids, kwMin = 0) {
  const res = [];
  for (const [op, nom, lon, lat, groupes] of lignes) {
    if (!ids.includes(op)) continue;
    const g = groupes.filter(x => x[0] >= kwMin); if (!g.length) continue;
    const opNom = OPERATEURS.find(o => o.id === op).nom, pdc = g.flatMap(x => x[1].split(' '));
    res.push({ id: 'n' + groupes[0][1].split(' ')[0], op, opNom, nom: nom || opNom, p: [lon, lat], kw: g[0][0], suppose: false, nb: pdc.length, pdc });
  }
  return res;
}
/* CSV national « IRVE dynamique » -> Map(point -> { t, etat, occ }), pour les seuls points voulus */
function lireDirect(csv, voulus) {
  const res = new Map(), lignes = csv.split('\n'), tete = lignes[0].trim().split(',');
  const [iId, iEtat, iOcc, iH] = ['id_pdc_itinerance', 'etat_pdc', 'occupation_pdc', 'horodatage'].map(c => tete.indexOf(c));
  if (Math.min(iId, iEtat, iOcc, iH) < 0) throw new Error('format inattendu');
  for (let i = 1; i < lignes.length; i++) {
    const c = lignes[i].split(','); if (c.length < tete.length) continue;
    const id = c[iId].replace(/[\s*"]/g, '').toUpperCase(); if (!voulus.has(id)) continue;
    const t = Date.parse(c[iH].replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')); if (isNaN(t)) continue;
    const vu = res.get(id); if (!vu || t > vu.t) res.set(id, { t, etat: c[iEtat], occ: c[iOcc] });
  }
  return res;
}
/* Résumé d'une station : null si rien n'est publié pour elle. */
function etatStation(b, direct) {
  const l = (b.pdc || []).map(id => direct.get(id)).filter(Boolean);
  if (!l.length) return null;
  const n = f => l.filter(f).length;
  const hs = n(x => x.etat === 'hors_service'), marche = x => x.etat === 'en_service';
  const r = { total: b.pdc.length, hs, libres: n(x => marche(x) && x.occ === 'libre'), occupes: n(x => marche(x) && /^(occupe|reserve)$/.test(x.occ)),
    maj: Math.max(...l.map(x => x.t)) };
  r.inconnus = r.total - hs - r.libres - r.occupes;
  r.enPanne = hs === r.total;
  return r;
}

root.Moteur = { VEHICULES, TYPES, OPERATEURS, ARRET_FIXE, distance, consommation, typeRoute, lireTrajet, echantillon,
  pointAu, indiceAu, interp, profil, projeter, tempsCharge, besoin, simuler, planAuto, kilowatts, lireBornes, lireStations, lireDirect, etatStation };
if (typeof module !== 'undefined') module.exports = root.Moteur;
})(typeof window !== 'undefined' ? window : globalThis);
