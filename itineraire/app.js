(() => {
'use strict';
const M = window.Moteur, S = window.Services, $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nb = (x, d = 0) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const duree = m => { m = Math.round(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
const NOMS = { autoroute: 'Autoroute', nationale: 'Nationale, voie rapide', departementale: 'Départementale', ville: 'Ville' };

/* ---- Réglages, gardés sur l'appareil ---- */
const DEFAUT = { lieux: [null, null], vitesses: { autoroute: 120, nationale: 85, departementale: 65, ville: 30 }, temperature: 15, charge: 100,
  pluie: false, socDepart: 90, socArrivee: 15, socMin: 10, socMax: 80, pref: ['electra', 'atlante'], appoint: ['ionity', 'fastned', 'powerdot'], kwMin: 100, rayon: 5, vehicule: 'my25', correction: 0 };
const CLE = 'itineraire-reglages', NUM = ['temperature', 'charge', 'socDepart', 'socArrivee', 'socMin', 'socMax', 'correction'];
/* Sert aussi aux liens partagés : on ne reprend que des valeurs du type attendu. */
function valider(x) {
  const r = structuredClone(DEFAUT);
  if (!x || typeof x !== 'object') return r;
  const n = (v, a, b, d) => (typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
  for (const k of NUM) { const e = $(k); r[k] = n(x[k], +e.min, +e.max, r[k]); }
  for (const t of M.TYPES) r.vitesses[t] = n(x.vitesses && x.vitesses[t], 10, 150, r.vitesses[t]);
  r.pluie = x.pluie === true;
  for (const k of ['kwMin', 'rayon']) if ([...$(k).options].some(o => +o.value === x[k])) r[k] = x[k];
  if (Object.hasOwn(M.VEHICULES, x.vehicule)) r.vehicule = x.vehicule;
  if (Array.isArray(x.pref) && Array.isArray(x.appoint)) {
    r.pref = M.OPERATEURS.map(o => o.id).filter(i => x.pref.includes(i));
    r.appoint = M.OPERATEURS.map(o => o.id).filter(i => x.appoint.includes(i) && !r.pref.includes(i));
  }
  if (Array.isArray(x.lieux) && x.lieux.length >= 2) r.lieux = x.lieux.slice(0, 8).map(l =>
    l && Array.isArray(l.p) && l.p.length === 2 && l.p.every(v => typeof v === 'number' && Math.abs(v) <= 180) ? { nom: String(l.nom).slice(0, 200), p: l.p } : null);
  return r;
}
let R, arretsLien = null;
const lire = t => { try { return JSON.parse(t); } catch { return null; } };
const garder = () => { try { localStorage.setItem(CLE, JSON.stringify(R)); } catch { /* navigation privée */ } };
const reseaux = () => [...R.pref, ...R.appoint];
const conditions = () => ({ ...R, correction: 1 + R.correction / 100 });

/* ---- Carte ---- */
const carte = L.map('carte', { zoomControl: false }).setView([46.6, 2.4], 6);
L.control.zoom({ position: 'topright' }).addTo(carte);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© contributeurs OpenStreetMap' }).addTo(carte);
const calque = L.layerGroup().addTo(carte), calqueBornes = L.layerGroup().addTo(carte);
const ll = p => [p[1], p[0]];

/* ---- Résultats en cours ---- */
let routes = [], actif = -1, jeton = 0;
const choix = new Map(); // id de borne -> { cible, min } en % (null = automatique)
const AUTO = () => ({ cible: null, min: null }), MALUS = 15;
let direct = null; // { lu, points } : état des bornes, ou { erreur: true }

function etat(txt, err) { $('etat').hidden = !txt; $('etat').textContent = txt || ''; $('etat').classList.toggle('err', !!err); }

/* ---- Formulaire ---- */
function dessinerLieux() {
  const z = $('lieux'); z.replaceChildren();
  R.lieux.forEach((l, i) => {
    const fin = i === R.lieux.length - 1, etape = i > 0 && !fin, nom = i === 0 ? 'Départ' : fin ? 'Arrivée' : 'Étape';
    const d = document.createElement('div'); d.className = 'lieu';
    d.innerHTML = `<label for="lieu${i}">${nom}</label><input id="lieu${i}" placeholder="Ville ou adresse" value="${esc(l ? l.nom : '')}">` +
      (etape ? '<button type="button" aria-label="Retirer cette étape">✕</button>' : '') + '<div class="sugg" hidden></div>';
    const inp = d.querySelector('input'), sg = d.querySelector('.sugg'); let t, n = 0;
    inp.oninput = () => {
      R.lieux[i] = null; clearTimeout(t); const q = inp.value.trim(), moi = ++n;
      if (q.length < 3) { sg.hidden = true; return; }
      t = setTimeout(async () => {
        let r; try { r = await S.chercher(q); } catch { r = null; }
        if (moi !== n) return;
        sg.innerHTML = r && r.length ? '' : `<p class="note" style="padding:0 12px">${r ? 'Aucun lieu trouvé.' : 'Recherche impossible, vérifie ta connexion.'}</p>`;
        (r || []).forEach(x => {
          const b = document.createElement('button'); b.type = 'button';
          b.innerHTML = `${esc(x.nom)}<small>${esc(x.detail)}</small>`;
          b.onclick = () => { n++; R.lieux[i] = { nom: x.nom, p: x.p }; inp.value = x.nom; sg.hidden = true; garder(); };
          sg.append(b);
        });
        sg.hidden = false;
      }, 350);
    };
    inp.onkeydown = e => {
      if (e.key === 'Escape') sg.hidden = true;
      if (e.key === 'Enter' && !sg.hidden) { e.preventDefault(); const b = sg.querySelector('button'); b && b.click(); }
    };
    d.addEventListener('focusout', e => { if (!d.contains(e.relatedTarget)) setTimeout(() => { sg.hidden = true; }, 200); });
    if (etape) d.querySelector('button').onclick = () => { R.lieux.splice(i, 1); garder(); dessinerLieux(); };
    z.append(d);
  });
}
function majConso() {
  const c = conditions();
  for (const t of M.TYPES) $('c-' + t).textContent = nb(M.consommation(t, R.vitesses[t], c) / 10, 1) + ' kWh/100';
}
function remplir() {
  dessinerLieux();
  $('vitesses').innerHTML = M.TYPES.map(t => `<tr><td><label for="v-${t}">${NOMS[t]}</label></td><td><span class="u"><input id="v-${t}" type="number" min="10" max="150" value="${R.vitesses[t]}"> km/h</span></td><td id="c-${t}"></td></tr>`).join('');
  dessinerReseaux();
  $('vehicule').innerHTML = Object.entries(M.VEHICULES).map(([k, v]) => `<option value="${k}">${esc(v.nom)}</option>`).join('');
  for (const k of [...NUM, 'kwMin', 'rayon', 'vehicule']) $(k).value = R[k];
  $('pluie').checked = R.pluie;
  majConso();
}
let attente;
function dessinerReseaux() {
  $('operateurs').replaceChildren(...M.OPERATEURS.map(o => {
    const b = document.createElement('button'), role = R.pref.includes(o.id) ? 'pref' : R.appoint.includes(o.id) ? 'appoint' : '';
    b.type = 'button'; b.className = role; b.textContent = (role === 'pref' ? '★ ' : role ? '+ ' : '') + o.nom;
    b.setAttribute('aria-label', `${o.nom} : ${role === 'pref' ? 'préféré' : role ? 'en appoint' : 'ignoré'}`);
    b.onclick = () => {
      R.pref = R.pref.filter(i => i !== o.id); R.appoint = R.appoint.filter(i => i !== o.id);
      if (role === '') R.pref.push(o.id); else if (role === 'pref') R.appoint.push(o.id);
      garder(); dessinerReseaux(); [...$('operateurs').children][M.OPERATEURS.indexOf(o)].focus();
      if (actif >= 0) { clearTimeout(attente); attente = setTimeout(() => ouvrir(actif), 1200); }
    };
    return b;
  }));
}
$('form').addEventListener('change', e => {
  const id = e.target.id;
  if (id.startsWith('lieu') || id.startsWith('mes')) return;
  const borner = (el, d) => { const v = el.value === '' || isNaN(+el.value) ? d : Math.min(+el.max, Math.max(+el.min, +el.value)); el.value = v; return v; };
  if (id.startsWith('v-')) { const t = id.slice(2); R.vitesses[t] = borner(e.target, R.vitesses[t]); }
  else if (NUM.includes(id)) R[id] = borner(e.target, R[id]);
  else if (id === 'pluie') R.pluie = e.target.checked;
  else if (id === 'vehicule') R.vehicule = e.target.value;
  else if (id === 'kwMin' || id === 'rayon') R[id] = +e.target.value;
  else return;
  garder(); majConso();
  if (actif < 0) return;
  // Distance et puissance changent la liste ; les autres réglages ne demandent qu'un recalcul.
  clearTimeout(attente);
  if (id === 'rayon' || id === 'kwMin') attente = setTimeout(() => ouvrir(actif), 900);
  else { routes[actif].pr = null; afficher(); }
});
$('ajout-etape').onclick = () => { if (R.lieux.length < 8) { R.lieux.splice(R.lieux.length - 1, 0, null); dessinerLieux(); $('lieu' + (R.lieux.length - 2)).focus(); } };
$('inverser').onclick = () => { R.lieux.reverse(); garder(); dessinerLieux(); };
$('position').onclick = () => {
  if (!navigator.geolocation) return etat('La position n’est pas disponible sur cet appareil.', true);
  etat('Recherche de ta position…');
  navigator.geolocation.getCurrentPosition(p => { etat(''); R.lieux[0] = { nom: 'Ma position', p: [p.coords.longitude, p.coords.latitude] }; garder(); dessinerLieux(); },
    () => etat('Position introuvable. Autorise la localisation pour ce site, ou saisis une adresse.', true), { timeout: 15000, enableHighAccuracy: true });
};
$('caler').onclick = () => {
  const v = +$('mesV').value, m = +$('mesC').value;
  if (!(v >= 60 && m >= 8)) return etat('Saisis la vitesse et la consommation lues dans la voiture.', true);
  const x = Math.round((m * 10 / M.consommation('autoroute', v, { ...conditions(), correction: 1 }) - 1) * 100);
  $('correction').value = x; $('correction').dispatchEvent(new Event('change', { bubbles: true }));
  etat(`Correction réglée à ${R.correction > 0 ? '+' : ''}${R.correction} %.`);
};

/* ---- Calcul ---- */
$('form').onsubmit = async e => {
  e.preventDefault();
  const i = R.lieux.findIndex(l => !l);
  if (i >= 0) { etat('Choisis chaque lieu dans la liste proposée pendant la saisie.', true); $('lieu' + i).focus(); return; }
  garder(); await calculer();
};
async function calculer() {
  const moi = ++jeton;
  $('calculer').disabled = true; $('resultats').hidden = true; actif = -1; choix.clear();
  etat('Calcul de l’itinéraire…');
  try {
    const brut = await S.itineraires(R.lieux.map(l => l.p));
    if (moi !== jeton) return;
    routes = brut.map(r => ({ tr: M.lireTrajet(r), noms: [...new Set(r.legs.flatMap(l => [...l.steps].sort((a, b) => b.distance - a.distance).slice(0, 3).map(s => s.ref ? s.ref.split(';')[0] : s.name)).filter(Boolean))].slice(0, 3).join(', ') }));
    const pret = ouvrir(0);
    $('resultats').scrollIntoView({ behavior: 'smooth' });
    await pret;
  } catch (err) {
    if (moi === jeton) etat(`Itinéraire impossible à calculer (${err.name === 'AbortError' ? 'le service ne répond pas' : err.message}). Vérifie ta connexion et réessaie.`, true);
  } finally { $('calculer').disabled = false; }
}
async function ouvrir(i) {
  const moi = ++jeton, r = routes[i]; actif = i;
  r.bornes = r.bornes || []; $('resultats').hidden = false; $('auto').disabled = true;
  dessinerTrace(); afficher();
  if (r.relief === undefined) {
    etat('Lecture du relief…');
    const a = await S.altitudes(M.echantillon(r.tr, 900));
    r.relief = a; r.pr = null;
    if (moi !== jeton) return;
    afficher();
  }
  let souci = '';
  r.bornes = [];
  if (reseaux().length) try {
    etat('Recherche des bornes…');
    const x = r.tr.pts.map(p => p[0]), y = r.tr.pts.map(p => p[1]), mn = t => t.reduce((a, b) => Math.min(a, b)), mx = t => t.reduce((a, b) => Math.max(a, b));
    const m = R.rayon / 70;
    const [o, s, e, n] = [mn(x) - m, mn(y) - m, mx(x) + m, mx(y) + m];
    const brut = await S.bornesFrance();
    let tout = M.lireStations(brut.filter(l => l[2] > o && l[2] < e && l[3] > s && l[3] < n), reseaux(), R.kwMin);
    // Aucune station française à 45 km (cela n'arrive nulle part en France) : le trajet passe à l'étranger, on complète avec OpenStreetMap.
    const dehors = M.echantillon(r.tr, 60).some(q => !brut.some(l => Math.abs(l[3] - q.p[1]) < 0.45 && M.distance([l[2], l[3]], q.p) < 45000));
    if (dehors) {
      etat('Recherche des bornes hors de France…');
      try { const osm = await S.bornesOSM([o, s, e, n], reseaux()); tout = [...tout, ...osm.filter(b => !tout.some(f => f.op === b.op && M.distance(f.p, b.p) < 500))]; }
      catch { souci = 'Les bornes hors de France n’ont pas pu être chargées. Réessaie dans une minute.'; }
    }
    if (moi !== jeton) return;
    r.bornes = tout.map(b => ({ ...b, ...M.projeter(r.tr, b.p) })).filter(b => b.ecart <= R.rayon * 1000).sort((a, b) => a.km - b.km);
    etat('Lecture de l’état des bornes…'); await lireEtat(r, 60000);
    if (moi !== jeton) return;
    // Estimation en attendant la distance par la route
    r.bornes.forEach(b => { b.detourKm = b.ecart * 2.6 / 1000; b.detourMin = b.detourKm * 1.3; b.estime = true; });
    afficher();
    const lot = r.bornes.filter(b => b.kw >= R.kwMin);
    if (lot.length) await S.detours(r.tr, lot, (a, n) => moi === jeton && etat(`Calcul des détours… ${a} sur ${n}`));
  } catch { souci = 'La liste des bornes n’a pas pu être chargée. Réessaie dans une minute.'; }
  if (moi !== jeton) return;
  $('auto').disabled = false; etat(souci, true);
  if (arretsLien) { arretsLien.forEach(([id, c, m]) => r.bornes.some(b => b.id === id) && choix.set(id, { cible: c, min: m })); arretsLien = null; afficher(); }
  else if (r.bornes.length && ![...choix.keys()].some(id => r.bornes.some(b => b.id === id))) proposer(souci);
  else afficher();
}
const DETOUR_MAX = 20; // min : au-delà, c'est souvent l'aire du sens opposé
const visibles = r => r.bornes.filter(b => choix.has(b.id) || (b.kw >= R.kwMin && b.detourMin <= DETOUR_MAX));
const profil = r => (r.pr = r.pr || M.profil(r.tr, r.relief && r.relief.points, conditions()));
const choisies = r => r.bornes.filter(b => choix.has(b.id)).map(b => ({ ...b, ...choix.get(b.id) }));

/* ---- État en direct ---- */
async function lireEtat(r, age) {
  try { direct = await S.direct(new Set(r.bornes.flatMap(b => b.pdc || [])), age); }
  catch { direct = { erreur: true }; }
  r.bornes.forEach(b => { b.etat = direct.points ? M.etatStation(b, direct.points) : null; });
}
const heure = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
function txtEtat(b) {
  const e = b.etat;
  if (!e) return '<small>état non communiqué</small>';
  const j = (Date.now() - e.maj) / 864e5, vieux = j > 1 ? ` (donnée d’il y a ${Math.round(j)} j)` : '';
  if (e.enPanne) return `<small class="rouge">station hors service${vieux}</small>`;
  const l = [];
  if (e.libres || e.occupes) l.push(`${e.libres} libre${e.libres > 1 ? 's' : ''} sur ${e.total}`);
  if (e.hs) l.push(`${e.hs} HS`);
  if (e.inconnus) l.push(`${e.inconnus} sans info`);
  return `<small class="${e.libres ? 'vert' : 'orange'}">${l.join(', ')}${vieux}</small>`;
}
async function actualiser(age) {
  const r = routes[actif]; if (!r || !r.bornes || !r.bornes.length) return;
  $('actualiser').disabled = true;
  await lireEtat(r, age);
  $('actualiser').disabled = false;
  if (r === routes[actif]) afficher();
}
$('actualiser').onclick = () => actualiser(15000);
// Toutes les 5 min quand l'application est à l'écran, et à son retour au premier plan
setInterval(() => { if (!document.hidden) actualiser(240000); }, 300000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) actualiser(240000); });

function proposer(souci) {
  const r = routes[actif], pr = profil(r);
  // Stations en panne écartées. Réseau d'appoint, station pleine atteinte dans les 2 h ou points HS : retenus seulement si le gain dépasse le malus.
  const cand = visibles(r).filter(b => b.kw >= R.kwMin && !(b.etat && b.etat.enPanne)).map(b => ({ ...b,
    malus: (R.appoint.includes(b.op) ? MALUS : 0) + (b.etat && b.etat.occupes && !b.etat.libres && M.interp(pr.km, pr.heures, b.km) < 2 ? MALUS : 0) + (b.etat ? 10 * b.etat.hs / b.etat.total : 0) }));
  const plan = M.planAuto(pr, cand, conditions());
  choix.clear();
  if (plan) plan.forEach(b => choix.set(b.id, AUTO()));
  afficher();
  if (!plan) etat('Aucun enchaînement de bornes ne permet ce trajet avec ces réglages. Ajoute un opérateur, élargis la distance ou augmente la recharge maximale.', true);
  else etat(souci || '', true);
}
$('auto').onclick = () => proposer();
$('vider').onclick = () => { choix.clear(); afficher(); };
function basculer(id) { choix.has(id) ? choix.delete(id) : choix.set(id, AUTO()); etat(''); afficher(); }

/* ---- Affichage ---- */
function dessinerTrace() {
  calque.clearLayers();
  routes.forEach((r, i) => { if (i !== actif) L.polyline(r.tr.pts.map(ll), { color: '#7C8A88', weight: 4, opacity: .7 }).on('click', () => ouvrir(i)).addTo(calque); });
  const t = L.polyline(routes[actif].tr.pts.map(ll), { color: '#0F6E6E', weight: 6, opacity: .85 }).addTo(calque);
  R.lieux.forEach(l => l && L.circleMarker(ll(l.p), { radius: 7, color: '#1E2B2B', weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(esc(l.nom)).addTo(calque));
  carte.fitBounds(t.getBounds(), { padding: [30, 30] });
}
const txtDetour = b => b.detourKm < 0.3 && b.detourMin < 1 ? 'sans détour' : `${b.estime ? '≈ ' : ''}+${nb(b.detourKm, 1)} km, +${Math.round(b.detourMin)} min`;
// Beaucoup de stations portent déjà le nom du réseau (« Electra L'Isle-Adam »)
const titre = b => esc(b.nom.toLowerCase().includes(b.op === 'total' ? 'total' : b.op) ? b.nom : `${b.opNom}, ${b.nom}`);
const txtPoints = b => (b.nb ? `${b.nb} point${b.nb > 1 ? 's' : ''}, ` : '') + `${nb(b.kw)} kW${b.suppose ? ' (supposé)' : ''}`;

function afficher() {
  const r = routes[actif]; if (!r) return;
  const c = conditions(), pr = profil(r), s = M.simuler(pr, choisies(r), c), conso = pr.energie[pr.energie.length - 1];
  $('variantes').hidden = routes.length < 2; $('variantes').replaceChildren(...routes.map((x, i) => {
    const p = profil(x), b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', i === actif);
    b.innerHTML = `<span>${esc(x.noms || 'Trajet ' + (i + 1))}</span><span>${nb(p.total)} km, ${duree(p.heures[p.heures.length - 1] * 60)}</span>`;
    b.onclick = () => { if (i !== actif) { choix.clear(); ouvrir(i); } }; return b;
  }));
  const parts = M.TYPES.filter(t => pr.parType[t] >= 0.5).map(t => `${NOMS[t].split(',')[0].toLowerCase()} ${nb(pr.parType[t])} km`).join(', ');
  const chiffre = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  $('synthese').innerHTML = `<div class="chiffres">${chiffre(duree(s.minutes), 'durée totale')}${chiffre(nb(pr.total + s.kmDetour) + ' km', 'distance')}${chiffre(nb(conso / pr.total * 100, 1), 'kWh/100 km')}
    ${chiffre(duree(s.charge), `de recharge, ${s.arrets.length} arrêt${s.arrets.length > 1 ? 's' : ''}`)}${chiffre(s.detour < 1 ? 'aucun' : duree(s.detour), 'de détour')}${chiffre(s.socFinal < 0 ? '0 %' : nb(s.socFinal) + ' %', 'à l’arrivée')}</div>
    <p class="note">${parts}${r.relief ? `, ${nb(pr.montee)} m de montée` : ''}.</p>`;
  const fail = s.arrets.find(a => a.bas), panne = s.arrets.find(a => a.borne.etat && a.borne.etat.enPanne);
  if (!s.ok) $('synthese').innerHTML += `<p class="alerte">${fail ? `Batterie trop basse en arrivant à ${titre(fail.borne)} (${fail.arrivee < 0 ? 'panne avant la borne' : nb(fail.arrivee) + ' %'}).`
    : s.socFinal < 0 ? 'Panne avant l’arrivée.' : `Arrivée à ${nb(s.socFinal)} %, sous les ${R.socArrivee} % demandés.`} Ajoute un arrêt ou recharge davantage.</p>`;

  if (panne) $('synthese').innerHTML += `<p class="alerte">${titre(panne.borne)} est signalée hors service. Choisis une autre borne ou touche « Proposer les arrêts ».</p>`;

  const ol = document.createElement('ol'), pct = x => Math.max(0, Math.min(100, x));
  const li = h => { const e = document.createElement('li'); e.innerHTML = h; ol.append(e); return e; };
  li(`<b>${esc(R.lieux[0]?.nom ?? 'Départ')}</b><p class="note">Départ à ${R.socDepart} %</p>`);
  s.arrets.forEach((a, i) => {
    const b = a.borne, opts = (l, x) => l.map(v => `<option ${x === v ? 'selected' : ''} value="${v}">${v} %</option>`).join('');
    const e = li(`<b>${i + 1}. ${titre(b)}</b>
      <p class="note">Au km ${nb(b.km)}, après ${duree(a.a)}. ${txtPoints(b)}, ${txtDetour(b)}</p>
      <p>${txtEtat(b)}</p>
      <div class="jauge"><i class="reste" style="left:0;width:${pct(a.arrivee)}%"></i><i class="plus" style="left:${pct(a.arrivee)}%;width:${pct(a.depart) - pct(a.arrivee)}%"></i></div>
      <p>${a.arrivee < 0 ? '<span class="rouge">Batterie vide avant la borne</span>' : `De ${nb(a.arrivee)} à <b>${nb(a.depart)} %</b> en ${duree(a.minutes)}`} (${nb(a.kwh)} kWh)</p>
      <div class="cibles"><label class="cible">Arriver avec au moins <select data-k="min"><option value="">${R.socMin} % (réglage)</option>${opts([5, 10, 15, 20, 25, 30, 40, 50], b.min)}</select></label>
      <label class="cible">Repartir avec <select data-k="cible"><option value="">le nécessaire</option>${opts([30, 40, 50, 60, 70, 80, 90, 100], b.cible)}</select></label></div>
      <p><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${b.p[1]},${b.p[0]}">Y aller avec Google Maps</a></p>`);
    e.querySelectorAll('select').forEach(x => { x.onchange = () => { choix.get(b.id)[x.dataset.k] = x.value ? +x.value : null; afficher(); }; });
  });
  li(`<b>${esc(R.lieux[R.lieux.length - 1]?.nom ?? 'Arrivée')}</b><p class="note">Arrivée à ${nb(Math.max(0, s.socFinal))} %, après ${duree(s.minutes)}</p>`);
  $('deroule').replaceChildren(ol);
  afficherBornes(r, pr, c); lienMaps(r, s);
  $('sources').textContent = (r.relief ? (r.relief.part < 0.98 ? 'Relief pris en compte sur la partie française seulement. ' : '') : r.relief === null ? 'Relief indisponible : consommation calculée à plat. ' : '') +
    `État des bornes : base nationale transport.data.gouv.fr, tel que publié par les opérateurs. Il décrit l’instant présent, pas l’heure de ton passage. Durées calculées avec tes vitesses moyennes, plus ${M.ARRET_FIXE} min par arrêt, sans trafic.`;
}
function afficherBornes(r, pr, c) {
  const v = visibles(r); calqueBornes.clearLayers();
  const caches = r.bornes.filter(b => b.kw >= R.kwMin).length - v.filter(b => b.kw >= R.kwMin).length;
  $('direct').textContent = !direct ? '' : direct.erreur ? 'État en direct indisponible pour le moment.' : `État relevé à ${heure(direct.lu)}`;
  if (caches) $('direct').textContent += ` ${caches} station${caches > 1 ? 's' : ''} à plus de ${DETOUR_MAX} min de détour masquée${caches > 1 ? 's' : ''}.`;
  $('bornes').innerHTML = v.length ? '' : `<p class="note">${reseaux().length ? 'Aucune borne trouvée avec ces critères.' : 'Choisis au moins un réseau.'}</p>`;
  v.forEach(b => {
    const on = choix.has(b.id);
    // Niveau à l'arrivée compte tenu des arrêts choisis avant cette borne
    const avant = choisies(r).filter(x => x.km < b.km), k = avant.length;
    const s = M.simuler(pr, [...avant, { ...b, ...AUTO() }], c), soc = s.arrets[k].arrivee;
    const l = document.createElement('label'); l.className = 'borne' + (soc < 0 ? ' loin' : '');
    l.innerHTML = `<input type="checkbox" ${on ? 'checked' : ''}><span>${R.pref.includes(b.op) ? '★ ' : ''}${titre(b)}<small>km ${nb(b.km)}, ${txtPoints(b)}</small>${txtEtat(b)}</span>
      <span class="det">${txtDetour(b)}<small class="${soc < R.socMin ? 'rouge' : ''}">${soc < 0 ? 'hors de portée' : 'arrivée à ' + nb(soc) + ' %'}</small></span>`;
    l.querySelector('input').onchange = () => basculer(b.id);
    $('bornes').append(l);
    const t = on ? 20 : 14;
    const m = L.marker(ll(b.p), { icon: L.divIcon({ className: 'pin' + (on ? ' on' : '') + (b.etat && b.etat.enPanne ? ' hs' : b.etat && b.etat.occupes && !b.etat.libres ? ' plein' : ''), iconSize: [t, t] }), zIndexOffset: on ? 500 : 0, title: b.opNom + ' ' + b.nom }).addTo(calqueBornes);
    m.bindPopup(() => {
      const d = document.createElement('div');
      d.innerHTML = `<b>${esc(b.opNom)}</b><br>${esc(b.nom)}<br>${txtPoints(b)}<br>${txtDetour(b)}<br>${txtEtat(b)}<br><button type="button">${on ? 'Retirer cet arrêt' : 'M’arrêter ici'}</button>`;
      d.querySelector('button').onclick = () => { carte.closePopup(); basculer(b.id); }; return d;
    });
  });
}
function lienMaps(r, s) {
  const f = p => p[1].toFixed(6) + ',' + p[0].toFixed(6), L0 = R.lieux.filter(Boolean);
  if (L0.length < 2) return;
  const via = [...L0.slice(1, -1).map(l => ({ km: M.projeter(r.tr, l.p).km, p: l.p })), ...s.arrets.map(a => ({ km: a.borne.km, p: a.borne.p }))].sort((a, b) => a.km - b.km);
  $('gmaps').href = `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${f(L0[0].p)}&destination=${f(L0[L0.length - 1].p)}` + (via.length ? '&waypoints=' + encodeURIComponent(via.map(v => f(v.p)).join('|')) : '');
}

/* ---- Passage du PC au téléphone : tout est dans le lien, rien n'est envoyé à un serveur ---- */
$('partager').onclick = async () => {
  const t = JSON.stringify({ r: R, a: [...choix].map(([id, v]) => [id, v.cible, v.min]) });
  const url = location.href.split('#')[0] + '#t=' + btoa(String.fromCharCode(...new TextEncoder().encode(t))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Trajet Cap Itinéraire', url });
    else { await navigator.clipboard.writeText(url); etat('Lien copié. Envoie-le-toi par mail ou messagerie, puis ouvre-le sur l’autre appareil.'); }
  } catch (e) { if (e.name !== 'AbortError') prompt('Copie ce lien :', url); }
};
function lienRecu() {
  if (!location.hash.startsWith('#t=')) return null;
  try {
    const b = atob(location.hash.slice(3).replace(/-/g, '+').replace(/_/g, '/'));
    const x = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, c => c.charCodeAt(0))));
    history.replaceState(null, '', location.pathname);
    if (Array.isArray(x.a)) arretsLien = x.a.filter(a => Array.isArray(a) && typeof a[0] === 'string').map(a => [a[0], ...[a[1], a[2]].map(v => (typeof v === 'number' ? Math.min(100, Math.max(0, v)) : null))]);
    return x.r;
  } catch { return null; }
}
function demarrer() {
  const recu = lienRecu();
  R = valider(recu || lire(localStorage.getItem(CLE)));
  remplir();
  if (recu && R.lieux.every(Boolean)) { garder(); calculer(); }
}
demarrer();
addEventListener('hashchange', () => { if (location.hash.startsWith('#t=')) demarrer(); });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
})();
