// node --test itineraire/tests/*.test.js
const test = require('node:test'), assert = require('node:assert');
const M = require('../moteur.js');
const C = { vehicule: 'my25', temperature: 23, charge: 100, correction: 1, socDepart: 90, socMin: 10, socArrivee: 15, socMax: 80,
  vitesses: { autoroute: 120, nationale: 85, departementale: 65, ville: 30 } };
const entre = (x, a, b) => assert.ok(x >= a && x <= b, `${x} hors de [${a}, ${b}]`);

test('consommation proche des valeurs publiées (Wh/km)', () => {
  entre(M.consommation('autoroute', 110, C), 180, 205);                        // ev-database : 195 par temps doux
  entre(M.consommation('autoroute', 110, { ...C, temperature: -10 }), 235, 265); // ev-database : 255 par grand froid
  entre(M.consommation('autoroute', 130, C), 215, 250);                        // essais : 215 à 258
});
test('durée 10-80 % proche des données constructeur', () => {
  entre(M.tempsCharge(10, 80, 500, C), 11, 14);
  entre(M.tempsCharge(10, 80, 500, { ...C, vehicule: 'my24' }), 18, 23);
  assert.ok(M.tempsCharge(10, 80, 150, C) > 20);
});
function ligne(n) { // n km d'autoroute plein nord
  const pts = [], km = [], types = [];
  for (let i = 0; i <= n; i++) { pts.push([2, 44 + i / 111.195]); km.push(i); types.push(i ? 'autoroute' : null); }
  return { pts, km, types };
}
test('projection et relief', () => {
  const tr = ligne(100), p = M.projeter(tr, [2.01, 44.5]);
  entre(p.km, 55, 56); entre(p.ecart, 700, 900);
  const plat = M.profil(tr, null, C), haut = M.profil(tr, [{ km: 0, alt: 0 }, { km: 100, alt: 1000 }], C);
  entre(haut.energie.at(-1) - plat.energie.at(-1), 6.5, 8.5);
});
test('trajet court : aucun arrêt', () => {
  const pr = M.profil(ligne(100), null, C);
  assert.deepEqual(M.planAuto(pr, [], C), []);
  assert.ok(M.simuler(pr, [], C).ok);
});
test('trajet long : plan faisable, au moins aussi rapide que toute autre combinaison', () => {
  const pr = M.profil(ligne(600), null, C);
  assert.equal(M.planAuto(pr, [], C), null);
  const b = [100, 180, 240, 290, 380, 450, 520].map((km, i) => ({ id: i, km, kw: i % 2 ? 150 : 300, detourKm: i, detourMin: i * 2 }));
  const plan = M.planAuto(pr, b, C), s = M.simuler(pr, plan, C);
  assert.ok(s.ok); entre(s.socFinal, 14.9, 80);
  let min = Infinity;
  for (let m = 0; m < 128; m++) { const r = M.simuler(pr, b.filter((_, i) => m >> i & 1), C); if (r.ok) min = Math.min(min, r.minutes); }
  entre(s.minutes, min - 0.01, min + 1.5);
  assert.ok(!M.simuler(pr, [b[0]], C).ok);
});
test('lecture du trajet OSRM', () => {
  const route = { legs: [{ annotation: { speed: [10, 30, 30] }, steps: [
    { ref: 'A 6', distance: 3, duration: 1, geometry: { coordinates: [[2, 45], [2, 45.01], [2, 45.02], [2, 45.03]] },
      intersections: [{ location: [2, 45] }, { location: [2, 45.01], classes: ['toll', 'motorway'] }], maneuver: { type: 'depart' } },
    { distance: 0, duration: 0, geometry: { coordinates: [[2, 45.03], [2, 45.03]] }, intersections: [{ location: [2, 45.03] }], maneuver: { type: 'arrive' } }] }] };
  const tr = M.lireTrajet(route);
  assert.deepEqual(tr.types, [null, 'ville', 'autoroute', 'autoroute']);
  assert.equal(tr.pts.length, 4); entre(tr.km[3], 3.3, 3.4);
});
test('bornes OSM : opérateur, puissance, regroupement', () => {
  const el = (id, tags, lat = 45) => ({ type: 'node', id, lat, lon: 2, tags });
  const b = M.lireBornes([
    el(1, { operator: 'Electra', 'socket:type2_combo': '4', 'socket:type2_combo:output': '300 kW' }),
    el(2, { brand: 'Electra', capacity: '2' }, 45.0005), el(3, { network: 'Atlante' }, 46),
    el(4, { operator: 'Ionity' }, 47), el(5, { operator: 'Electra', 'socket:type2': '2' }, 48),
    el(6, { operator: 'Electra', access: 'private' }, 49)], ['electra', 'atlante']);
  assert.deepEqual(b.map(x => [x.op, x.kw, x.nb, x.suppose]), [['electra', 300, 6, false], ['atlante', 150, 0, true]]);
  assert.equal(M.kilowatts('22 kW;150 kW'), 150); assert.equal(M.kilowatts('50000'), 50);
});
test('autoroute reconnue sans classe (réponse réelle du serveur OSRM public)', () => {
  assert.equal(M.typeRoute([], 'A 6', 102), 'autoroute');
  assert.equal(M.typeRoute([], 'A 6b', 60), 'nationale');
  assert.equal(M.typeRoute([], 'N 7', 64), 'nationale');
  assert.equal(M.typeRoute([], 'D 906', 64), 'departementale');
  assert.equal(M.typeRoute([], 'D 906', 38), 'ville');
});
