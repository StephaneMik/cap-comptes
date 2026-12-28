(() => {
'use strict';
const M = window.Moteur, S = window.Services, $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nb = (x, d = 0) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const duree = m => { m = Math.round(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
const NOMS = { autoroute: 'Autoroute', nationale: 'Nationale, voie rapide', departementale: 'Départementale', ville: 'Ville' };

/* ---- Réglages, gardés sur l'appareil ---- */
const DEFAUT = { lieux: [null, null], vitesses: { autoroute: 120, nationale: 85, departementale: 65, ville: 30 }, temperature: 15, charge: 100,
  pluie: false, socDepart: 90, socArrivee: 15, socMin: 10, socMax: 80, ops: ['electra', 'atlante'], kwMin: 100, rayon: 5, vehicule: 'my25', correction: 0 };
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
  if (Array.isArray(x.ops)) r.ops = M.OPERATEURS.map(o => o.id).filter(i => x.ops.includes(i));
  if (Array.isArray(x.lieux) && x.lieux.length >= 2) r.lieux = x.lieux.slice(0, 8).map(l =>
    l && Array.isArray(l.p) && l.p.length === 2 && l.p.every(v => typeof v === 'number' && Math.abs(v) <= 180) ? { nom: String(l.nom).slice(0, 200), p: l.p } : null);
  return r;
}
let R, arretsLien = null;
const lire = t => { try { return JSON.parse(t); } catch { return null; } };
const garder = () => { try { localStorage.setItem(CLE, JSON.stringify(R)); } catch { /* navigation privée */ } };
const conditions = () => ({ ...R, correction: 1 + R.correction / 100 });

/* ---- Carte ---- */
const carte = L.map('carte', { zoomControl: false }).setView([46.6, 2.4], 6);
L.control.zoom({ position: 'topright' }).addTo(carte);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© contributeurs OpenStreetMap' }).addTo(carte);
const calque = L.layerGroup().addTo(carte), calqueBornes = L.layerGroup().addTo(carte);
const ll = p => [p[1], p[0]];

/* ---- Résultats en cours ---- */
let routes = [], actif = -1, jeton = 0;
const choix = new Map(); // id de borne -> cible en % (null = automatique)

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
  $('operateurs').innerHTML = M.OPERATEURS.map(o => `<label><input type="checkbox" value="${o.id}" ${R.ops.includes(o.id) ? 'checked' : ''}>${esc(o.nom)}</label>`).join('');
  $('vehicule').innerHTML = Object.entries(M.VEHICULES).map(([k, v]) => `<option value="${k}">${esc(v.nom)}</option>`).join('');
  for (const k of [...NUM, 'kwMin', 'rayon', 'vehicule']) $(k).value = R[k];
  $('pluie').checked = R.pluie;
  majConso();
}
let attente;
$('form').addEventListener('change', e => {
  const id = e.target.id;
  if (id.startsWith('lieu') || id.startsWith('mes')) return;
  const borner = (el, d) => { const v = el.value === '' || isNaN(+el.value) ? d : Math.min(+el.max, Math.max(+el.min, +el.value)); el.value = v; return v; };
  if (id.startsWith('v-')) { const t = id.slice(2); R.vitesses[t] = borner(e.target, R.vitesses[t]); }
  else if (NUM.includes(id)) R[id] = borner(e.target, R[id]);
  else if (id === 'pluie') R.pluie = e.target.checked;
  else if (id === 'vehicule') R.vehicule = e.target.value;
  else if (id === 'kwMin' || id === 'rayon') R[id] = +e.target.value;
  else R.ops = [...$('operateurs').querySelectorAll(':checked')].map(x => x.value);
  garder(); majConso();
  if (actif < 0) return;
  // Opérateurs et distance changent la liste ; les autres réglages ne demandent qu'un recalcul.
  clearTimeout(attente);
  if (id === 'rayon' || id === 'kwMin' || e.target.closest('#operateurs')) attente = setTimeout(() => ouvrir(actif), 900);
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
  if (R.ops.length) try {
    etat('Recherche des bornes…');
    const x = r.tr.pts.map(p => p[0]), y = r.tr.pts.map(p => p[1]), mn = t => t.reduce((a, b) => Math.min(a, b)), mx = t => t.reduce((a, b) => Math.max(a, b));
    const m = R.rayon / 70;
    const tout = await S.bornes([mn(x) - m, mn(y) - m, mx(x) + m, mx(y) + m], R.ops);
    if (moi !== jeton) return;
    r.bornes = tout.map(b => ({ ...b, ...M.projeter(r.tr, b.p) })).filter(b => b.ecart <= R.rayon * 1000).sort((a, b) => a.km - b.km);
    // Estimation en attendant la distance par la route
    r.bornes.forEach(b => { b.detourKm = b.ecart * 2.6 / 1000; b.detourMin = b.detourKm * 1.3; b.estime = true; });
    afficher();
    const lot = r.bornes.filter(b => b.kw >= R.kwMin);
    if (lot.length) await S.detours(r.tr, lot, (a, n) => moi === jeton && etat(`Calcul des détours… ${a} sur ${n}`));
  } catch { souci = 'La liste des bornes n’a pas pu être chargée. Réessaie dans une minute.'; }
  if (moi !== jeton) return;
  $('auto').disabled = false; etat(souci, true);
  if (arretsLien) { arretsLien.forEach(([id, c]) => r.bornes.some(b => b.id === id) && choix.set(id, c)); arretsLien = null; afficher(); }
  else if (!souci && ![...choix.keys()].some(id => r.bornes.some(b => b.id === id))) proposer();
  else afficher();
}
const visibles = r => r.bornes.filter(b => b.kw >= R.kwMin || choix.has(b.id));
const profil = r => (r.pr = r.pr || M.profil(r.tr, r.relief && r.relief.points, conditions()));
const choisies = r => r.bornes.filter(b => choix.has(b.id)).map(b => ({ ...b, cible: choix.get(b.id) }));

function proposer() {
  const r = routes[actif], plan = M.planAuto(profil(r), r.bornes.filter(b => b.kw >= R.kwMin), conditions());
  choix.clear();
  if (plan) plan.forEach(b => choix.set(b.id, null));
  afficher();
  if (!plan) etat('Aucun enchaînement de bornes ne permet ce trajet avec ces réglages. Ajoute un opérateur, élargis la distance ou augmente la recharge maximale.', true);
  else etat('');
}
$('auto').onclick = proposer;
$('vider').onclick = () => { choix.clear(); afficher(); };
function basculer(id) { choix.has(id) ? choix.delete(id) : choix.set(id, null); etat(''); afficher(); }

/* ---- Affichage ---- */
function dessinerTrace() {
  calque.clearLayers();
  routes.forEach((r, i) => { if (i !== actif) L.polyline(r.tr.pts.map(ll), { color: '#7C8A88', weight: 4, opacity: .7 }).on('click', () => ouvrir(i)).addTo(calque); });
  const t = L.polyline(routes[actif].tr.pts.map(ll), { color: '#0F6E6E', weight: 6, opacity: .85 }).addTo(calque);
  R.lieux.forEach(l => l && L.circleMarker(ll(l.p), { radius: 7, color: '#1E2B2B', weight: 3, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(esc(l.nom)).addTo(calque));
  carte.fitBounds(t.getBounds(), { padding: [30, 30] });
}
const txtDetour = b => b.detourKm < 0.3 && b.detourMin < 1 ? 'sans détour' : `${b.estime ? '≈ ' : ''}+${nb(b.detourKm, 1)} km, +${Math.round(b.detourMin)} min`;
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
  const fail = s.arrets.find(a => a.arrivee < R.socMin - 0.05);
  if (!s.ok) $('synthese').innerHTML += `<p class="alerte">${fail ? `Batterie trop basse en arrivant à ${esc(fail.borne.opNom)} ${esc(fail.borne.nom)} (${fail.arrivee < 0 ? 'panne avant la borne' : nb(fail.arrivee) + ' %'}).`
    : s.socFinal < 0 ? 'Panne avant l’arrivée.' : `Arrivée à ${nb(s.socFinal)} %, sous les ${R.socArrivee} % demandés.`} Ajoute un arrêt ou recharge davantage.</p>`;

  const ol = document.createElement('ol'), pct = x => Math.max(0, Math.min(100, x));
  const li = h => { const e = document.createElement('li'); e.innerHTML = h; ol.append(e); return e; };
  li(`<b>${esc(R.lieux[0]?.nom ?? 'Départ')}</b><p class="note">Départ à ${R.socDepart} %</p>`);
  s.arrets.forEach((a, i) => {
    const b = a.borne, opts = [40, 50, 60, 70, 80, 90, 100].map(v => `<option ${b.cible === v ? 'selected' : ''} value="${v}">${v} %</option>`).join('');
    const e = li(`<b>${i + 1}. ${esc(b.opNom)}${b.nom !== b.opNom ? ', ' + esc(b.nom) : ''}</b>
      <p class="note">Au km ${nb(b.km)}, après ${duree(a.a)}. ${txtPoints(b)}, ${txtDetour(b)}</p>
      <div class="jauge"><i class="reste" style="left:0;width:${pct(a.arrivee)}%"></i><i class="plus" style="left:${pct(a.arrivee)}%;width:${pct(a.depart) - pct(a.arrivee)}%"></i></div>
      <p>${a.arrivee < 0 ? '<span class="rouge">Batterie vide avant la borne</span>' : `De ${nb(a.arrivee)} à <b>${nb(a.depart)} %</b> en ${duree(a.minutes)}`} (${nb(a.kwh)} kWh)</p>
      <label class="cible">Repartir avec <select><option value="">le nécessaire</option>${opts}</select></label>
      <p><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${b.p[1]},${b.p[0]}">Y aller avec Google Maps</a></p>`);
    e.querySelector('select').onchange = ev => { choix.set(b.id, ev.target.value ? +ev.target.value : null); afficher(); };
  });
  li(`<b>${esc(R.lieux[R.lieux.length - 1]?.nom ?? 'Arrivée')}</b><p class="note">Arrivée à ${nb(Math.max(0, s.socFinal))} %, après ${duree(s.minutes)}</p>`);
  $('deroule').replaceChildren(ol);
  afficherBornes(r, pr, c); lienMaps(r, s);
  $('sources').textContent = (r.relief ? (r.relief.part < 0.98 ? 'Relief pris en compte sur la partie française seulement. ' : '') : r.relief === null ? 'Relief indisponible : consommation calculée à plat. ' : '') +
    `Durées calculées avec tes vitesses moyennes, plus ${M.ARRET_FIXE} min par arrêt, sans trafic. Bornes OpenStreetMap : ni occupation ni pannes en direct, vérifie dans l’application de l’opérateur.`;
}
function afficherBornes(r, pr, c) {
  const v = visibles(r); calqueBornes.clearLayers();
  $('bornes').innerHTML = v.length ? '' : `<p class="note">${R.ops.length ? 'Aucune borne trouvée avec ces critères.' : 'Coche au moins un opérateur.'}</p>`;
  v.forEach(b => {
    const on = choix.has(b.id);
    // Niveau à l'arrivée compte tenu des arrêts choisis avant cette borne
    const avant = choisies(r).filter(x => x.km < b.km), k = avant.length;
    const s = M.simuler(pr, [...avant, { ...b, cible: null }], c), soc = s.arrets[k].arrivee;
    const l = document.createElement('label'); l.className = 'borne' + (soc < 0 ? ' loin' : '');
    l.innerHTML = `<input type="checkbox" ${on ? 'checked' : ''}><span>${esc(b.opNom)}${b.nom !== b.opNom ? ', ' + esc(b.nom) : ''}<small>km ${nb(b.km)}, ${txtPoints(b)}</small></span>
      <span class="det">${txtDetour(b)}<small class="${soc < R.socMin ? 'rouge' : ''}">${soc < 0 ? 'hors de portée' : 'arrivée à ' + nb(soc) + ' %'}</small></span>`;
    l.querySelector('input').onchange = () => basculer(b.id);
    $('bornes').append(l);
    const t = on ? 20 : 14;
    const m = L.marker(ll(b.p), { icon: L.divIcon({ className: 'pin' + (on ? ' on' : ''), iconSize: [t, t] }), zIndexOffset: on ? 500 : 0, title: b.opNom + ' ' + b.nom }).addTo(calqueBornes);
    m.bindPopup(() => {
      const d = document.createElement('div');
      d.innerHTML = `<b>${esc(b.opNom)}</b><br>${esc(b.nom)}<br>${txtPoints(b)}<br>${txtDetour(b)}<br><button type="button">${on ? 'Retirer cet arrêt' : 'M’arrêter ici'}</button>`;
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
  const t = JSON.stringify({ r: R, a: [...choix] });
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
    if (Array.isArray(x.a)) arretsLien = x.a.filter(a => Array.isArray(a) && typeof a[0] === 'string').map(a => [a[0], typeof a[1] === 'number' ? Math.min(100, Math.max(0, a[1])) : null]);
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
