'use strict';
/* Cap Comptes — gestion de comptes personnels. Données stockées uniquement sur l'appareil. */

/* ================= Utilitaires ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const clone = o => JSON.parse(JSON.stringify(o));
const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const NUM = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = c => EUR.format((c || 0) / 100);
const amt = c => NUM.format((c || 0) / 100);
const amtInput = c => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));

/** Montant saisi (« 1 234,56 », « -12.5 », « 1,234.56 ») → centimes, ou null. */
function parseAmount(input) {
  let s = String(input ?? '').trim().replace(/[\s\u00a0\u202f€]/g, '');
  if (!s) return null;
  // Petit calcul : 12,50+3,20 · 3*4,99 · (10+5)/3 (+ − × ÷ et parenthèses)
  if (/[\d)][+\-*/×÷xX]/.test(s)) { const v = calcAmount(s); return v === null ? null : Math.round(v * 100); }
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s[0] === '-') { neg = !neg; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
  const commas = (s.match(/,/g) || []).length, dots = (s.match(/\./g) || []).length;
  if (commas && dots) {
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    s = s.split(dec === ',' ? '.' : ',').join('').replace(dec, '.');
  } else if (commas) {
    s = commas > 1 ? s.split(',').join('') : s.replace(',', '.');
  } else if (dots > 1) s = s.split('.').join('');
  if (!/^\d*\.?\d*$/.test(s) || s === '' || s === '.') return null;
  const v = Math.round(parseFloat(s) * 100);
  return neg ? -v : v;
}

/** Évalue une expression (sans eval) ; nombres au format français ou anglais. Renvoie des euros, ou null. */
function calcAmount(src) {
  const toks = src.replace(/[×xX]/g, '*').replace(/÷/g, '/').match(/\d[\d.,]*|[+\-*/()]/g);
  if (!toks || toks.join('') !== src.replace(/[×xX]/g, '*').replace(/÷/g, '/')) return null;
  let i = 0;
  const num = t => { const c = parseAmount(t); return c === null ? NaN : c / 100; };
  function factor() {
    const t = toks[i++];
    if (t === '-') return -factor();
    if (t === '+') return factor();
    if (t === '(') { const v = expr(); if (toks[i++] !== ')') return NaN; return v; }
    return t ? num(t) : NaN;
  }
  function term() {
    let v = factor();
    while (toks[i] === '*' || toks[i] === '/') { const op = toks[i++], r = factor(); v = op === '*' ? v * r : v / r; }
    return v;
  }
  function expr() {
    let v = term();
    while (toks[i] === '+' || toks[i] === '-') { const op = toks[i++], r = term(); v = op === '+' ? v + r : v - r; }
    return v;
  }
  const v = expr();
  return i === toks.length && Number.isFinite(v) ? v : null;
}
/** À la sortie d'un champ de montant contenant un calcul, affiche le résultat. */
document.addEventListener('focusout', e => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || el.inputMode !== 'decimal') return;
  const s = el.value.replace(/[\s\u00a0\u202f€]/g, '');
  if (!/[\d)][+\-*/×÷xX]/.test(s)) return;
  const c = parseAmount(s);
  if (c === null) return;
  el.value = amtInput(c);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, true);

const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayISO = () => isoOf(new Date());
const frDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
function addDaysISO(iso, n) { const [y, m, d] = iso.split('-').map(Number); return isoOf(new Date(y, m - 1, d + n)); }
function addMonthsISO(iso, n, day) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = (m - 1) + n, ny = y + Math.floor(total / 12), nm = ((total % 12) + 12) % 12;
  const last = new Date(ny, nm + 1, 0).getDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(day || d, last)).padStart(2, '0')}`;
}
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq || 0) - (b.seq || 0));

function download(filename, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3200);
}

function openDialog(html, cls = '') {
  const d = document.createElement('dialog');
  d.className = cls;
  d.innerHTML = html;
  document.body.appendChild(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { if (e.target.closest('[data-close]')) d.close(); });
  d.showModal();
  return d;
}

/* ================= Constantes ================= */
const APP_VERSION = '26';
const ACC_TYPES = { courant: 'Compte courant', epargne: 'Épargne', carte: 'Carte de crédit', especes: 'Espèces', autre: 'Autre' };
const FREQS = { week: 'Hebdomadaire', '2week': 'Toutes les 2 semaines', month: 'Mensuelle', '2month': 'Tous les 2 mois', quarter: 'Trimestrielle', semester: 'Semestrielle', year: 'Annuelle' };
const FREQ_MONTHS = { month: 1, '2month': 2, quarter: 3, semester: 6, year: 12 };
const DEFAULT_CATS = {
  'Alimentation': ['Courses', 'Restaurant'],
  'Logement': ['Loyer ou crédit', 'Électricité', 'Gaz', 'Eau', 'Entretien', 'Équipement'],
  'Assurances': ['Habitation', 'Automobile', 'Santé'],
  'Automobile': ['Carburant', 'Entretien', 'Péage et parking'],
  'Santé': ['Médecin', 'Pharmacie', 'Mutuelle'],
  'Télécom': ['Internet', 'Mobile'],
  'Impôts': ['Impôt sur le revenu', 'Taxe foncière'],
  'Loisirs': ['Sorties', 'Vacances'],
  'Habillement': [],
  'Frais bancaires': [],
  'Cadeaux': [],
  'Divers': [],
  'Salaire': [],
  'Revenus divers': ['Remboursements', 'Intérêts'],
};

/* ================= Données ================= */
let D = null;
const UI = { view: 'home', accountId: null, period: '12m', search: '', rec: null, lastDate: null, showClosed: false };

function emptyData() {
  return { app: 'cap-comptes', schema: 1, seq: 0, accounts: [], categories: [], transactions: [], schedules: [], settings: { lastBackup: null }, updatedAt: null };
}

const IDB = {
  _db: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('cap-comptes', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this._db = r.result; res(r.result); };
      r.onerror = () => rej(r.error);
    });
  },
  async get(k) {
    const db = await this.open();
    return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  },
  async set(k, v) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(v, k);
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  },
};

let saving = Promise.resolve();
function persist(fromRemote) {
  if (!fromRemote) D.updatedAt = new Date().toISOString();
  const snapshot = clone(D);
  saving = saving.then(() => IDB.set('data', snapshot)).catch(e => alert("Erreur d'enregistrement : " + e.message));
  if (!fromRemote && typeof Sync !== 'undefined') Sync.changed();
  if (typeof AutoSave !== 'undefined') AutoSave.changed();
  return saving;
}

/** Met à niveau des données (locales, restaurées ou reçues de la synchronisation). */
function migrate(d) {
  d.settings = d.settings || {};
  d.schedules = d.schedules || [];
  d.accounts.forEach((a, i) => { if (!a.group) a.group = defaultGroup(a); if (a.order == null) a.order = i; });
  return d;
}

async function loadData() {
  try { D = await IDB.get('data'); } catch (e) { console.error(e); }
  if (!D) {
    D = emptyData();
    for (const [p, subs] of Object.entries(DEFAULT_CATS)) {
      const pc = findCategory(p, true);
      subs.forEach(s => findCategory(p + ' : ' + s, true));
      void pc;
    }
    await persist();
  }
  migrate(D);
}

const acc = id => D.accounts.find(a => a.id === id);
const GROUPS = { courant: 'Comptes courants', epargne: 'Épargne' };
function defaultGroup(a) {
  return a.type === 'epargne' || /\b(livret|ldds|lep|pel|cel|per|parts?|epargne|assurance vie)\b/.test(normName(a.name)) ? 'epargne' : 'courant';
}
const sortedAccounts = () => [...D.accounts].sort((x, y) => (x.order ?? 0) - (y.order ?? 0));
const nextOrder = () => D.accounts.reduce((m, a) => Math.max(m, a.order ?? 0), -1) + 1;
/** Comptes ouverts classés : { courant: [...], epargne: [...], tiers: [...] } */
function accountGroups(includeClosed) {
  const g = { courant: [], epargne: [], tiers: [] };
  for (const a of sortedAccounts()) {
    if (a.closed && !includeClosed) continue;
    g[a.excluded ? 'tiers' : (a.group === 'epargne' ? 'epargne' : 'courant')].push(a);
  }
  return g;
}
const cat = id => D.categories.find(c => c.id === id);
const txn = id => D.transactions.find(t => t.id === id);
const sched = id => D.schedules.find(s => s.id === id);
const normName = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
// Money ajoute parfois le type du compte entre parenthèses : « PARTS BPVF (Caisse) »
const MONEY_SUFFIX = /\s*\((caisse|liquidites|especes|actif|passif|carte de credit|bancaire|epargne|placement)\)\s*$/;
const baseName = n => normName(n).replace(MONEY_SUFFIX, '');
const stripMoneySuffix = n => String(n || '').replace(/\s*\((caisse|liquidit[ée]s|esp[èe]ces|actif|passif|carte de cr[ée]dit|bancaire|[ée]pargne|placement)\)\s*$/i, '').trim();
const accByName = n => D.accounts.find(a => normName(a.name) === normName(n)) || D.accounts.find(a => a.qifName && normName(a.qifName) === normName(n))
  || D.accounts.find(a => baseName(a.name) === baseName(n) || (a.qifName && baseName(a.qifName) === baseName(n)));

function catPath(id) {
  const c = cat(id);
  if (!c) return '';
  const p = c.parentId && cat(c.parentId);
  return p ? `${p.name} : ${c.name}` : c.name;
}

/** Trouve (ou crée) une catégorie à partir de « Parent : Sous-catégorie ». */
function findCategory(path, create) {
  let parts = String(path).split(':').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length > 2) parts = [parts[0], parts.slice(1).join(' - ')];
  let parent = null;
  for (const name of parts) {
    const pid = parent ? parent.id : null;
    let c = D.categories.find(x => (x.parentId || null) === pid && x.name.toLowerCase() === name.toLowerCase());
    if (!c) {
      if (!create) return null;
      c = { id: uid(), name, parentId: pid };
      D.categories.push(c);
    }
    parent = c;
  }
  return parent;
}

function sortedCategories() {
  const parents = D.categories.filter(c => !c.parentId).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const out = [];
  for (const p of parents) {
    out.push(p);
    D.categories.filter(c => c.parentId === p.id).sort((a, b) => a.name.localeCompare(b.name, 'fr')).forEach(c => out.push(c));
  }
  return out;
}

function txnCatLabel(t) {
  if (t.transfer) {
    const a = acc(t.transfer.accountId);
    return (t.amount < 0 ? 'Virement vers ' : 'Virement de ') + (a ? a.name : '?') + (t.transfer.split ? ' (ventilée)' : '');
  }
  if (t.splits && t.splits.length > 1) return `Ventilée (${t.splits.length} lignes)`;
  if (t.splits && t.splits[0]) return splitLabel(t.splits[0]);
  return '';
}

/** Libellé d'une ligne de ventilation : catégorie, ou [Compte] pour un virement. */
/** Info-bulle de la colonne Catégorie : détail de la ventilation. */
function splitTip(t) {
  if (!t.splits || t.splits.length < 2) return txnCatLabel(t);
  return 'Ventilation :\n' + t.splits.map(s => `${splitLabel(s) || '(sans catégorie)'} : ${money(s.amount)}${s.memo ? ' — ' + s.memo : ''}`).join('\n');
}
function splitLabel(s) {
  if (s.xfer) { const a = acc(s.xfer); return `[${a ? a.name : '?'}]`; }
  return s.cat ? catPath(s.cat) : '';
}

function accountStats(a) {
  const td = todayISO();
  let cur = a.opening || 0, fin = cur, rec = cur, cleared = cur;
  for (const t of D.transactions) {
    if (t.accountId !== a.id) continue;
    fin += t.amount;
    if (t.date <= td) cur += t.amount;
    if (t.status === 'R') rec += t.amount;
    if (t.status) cleared += t.amount;
  }
  return { cur, fin, rec, cleared };
}

/** Crée ou met à jour une opération, avec sa contrepartie s'il s'agit d'un virement. */
function saveTxn(base, existing) {
  let t = existing;
  if (!t) { t = { id: uid(), seq: ++D.seq, status: '' }; D.transactions.push(t); }
  const oldLink = t.transfer && t.transfer.linkId;
  const oldSplitLinks = (t.splits || []).map(x => x.linkId).filter(Boolean);
  Object.assign(t, base);
  if (t.transfer) {
    let cp = oldLink && txn(oldLink);
    if (!cp) { cp = { id: uid(), seq: ++D.seq, status: '', num: '' }; D.transactions.push(cp); }
    Object.assign(cp, { accountId: t.transfer.accountId, date: t.date, payee: t.payee, memo: t.memo, amount: -t.amount, splits: [], transfer: { accountId: t.accountId, linkId: t.id } });
    t.transfer = { accountId: t.transfer.accountId, linkId: cp.id };
  } else if (oldLink) removeTxns([oldLink]);
  // Lignes de ventilation qui sont des virements : une contrepartie par ligne dans l'autre compte
  const keep = new Set();
  for (const sp of t.splits || []) {
    if (!sp.xfer) { delete sp.linkId; continue; }
    let cp = sp.linkId && txn(sp.linkId);
    if (!cp) { cp = { id: uid(), seq: ++D.seq, status: '', num: '' }; D.transactions.push(cp); }
    Object.assign(cp, { accountId: sp.xfer, date: t.date, payee: t.payee, memo: sp.memo || t.memo, amount: -sp.amount, splits: [], transfer: { accountId: t.accountId, linkId: t.id, split: true } });
    sp.linkId = cp.id; keep.add(cp.id);
  }
  const drop = oldSplitLinks.filter(id => !keep.has(id));
  if (drop.length) removeTxns(drop);
  return t;
}
function removeTxns(ids) { const s = new Set(ids); D.transactions = D.transactions.filter(t => !s.has(t.id)); }
/** Une contrepartie de ventilation perd son lien : la ligne d'origine devient « sans catégorie ». */
function detachSplitCounterpart(cp) {
  const parent = txn(cp.transfer.linkId);
  const sp = parent && (parent.splits || []).find(x => x.linkId === cp.id);
  if (sp) { delete sp.xfer; delete sp.linkId; sp.cat = null; }
}
function deleteTxn(t) {
  const ids = [t.id, ...(t.splits || []).map(x => x.linkId).filter(Boolean)];
  if (t.transfer && t.transfer.split) detachSplitCounterpart(t);
  else if (t.transfer) ids.push(t.transfer.linkId);
  removeTxns(ids);
}
/** Comptes vers lesquels une opération ne peut pas être déplacée (le sien, et l'autre côté de ses virements). */
function moveForbidden(t) {
  const no = new Set([t.accountId]);
  if (t.transfer && t.transfer.split) { const p = txn(t.transfer.linkId); if (p) no.add(p.accountId); }
  else if (t.transfer) no.add(t.transfer.accountId);
  for (const sp of t.splits || []) if (sp.xfer) no.add(sp.xfer);
  return no;
}
/** Déplace une opération (et met à jour les virements qui la relient) vers un autre compte. */
function moveTxn(t, to) {
  if (moveForbidden(t).has(to)) return false;
  const from = t.accountId;
  if (t.transfer && t.transfer.split) {
    const p = txn(t.transfer.linkId);
    const sp = p && (p.splits || []).find(x => x.linkId === t.id);
    if (sp) sp.xfer = to;
  } else if (t.transfer) {
    const cp = txn(t.transfer.linkId);
    if (cp && cp.transfer) cp.transfer.accountId = to;
  }
  for (const sp of t.splits || []) {
    const cp = sp.linkId && txn(sp.linkId);
    if (cp && cp.transfer) cp.transfer.accountId = to;
  }
  t.accountId = to;
  t.status = '';                     // à pointer à nouveau dans le bon compte
  t.seq = ++D.seq;
  return from !== to;
}
function moveTxnDialog(t, after) {
  const no = moveForbidden(t), g = accountGroups();
  const opts = [['Comptes courants', g.courant], ['Épargne', g.epargne], ['Comptes de tiers', g.tiers]]
    .map(([lbl, l]) => l.filter(a => !no.has(a.id)).map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join(''))
    .map((h, i) => h ? `<optgroup label="${['Comptes courants', 'Épargne', 'Comptes de tiers'][i]}">${h}</optgroup>` : '').join('');
  if (!opts) { alert('Aucun autre compte disponible.'); return; }
  const d = openDialog(`<div class="dlg-form"><h3>Déplacer vers un autre compte</h3>
    <p>${frDate(t.date)} · <b>${esc(t.payee || txnCatLabel(t))}</b> · ${money(t.amount)}<br><span class="muted small">Actuellement dans « ${esc(acc(t.accountId).name)} »</span></p>
    <label>Nouveau compte<select id="mv-to">${opts}</select></label>
    ${t.status === 'R' ? '<p class="notice warn small">Cette opération est rapprochée : elle sera « non pointée » dans le nouveau compte, et le solde rapproché de l’ancien compte va changer.</p>' : ''}
    ${t.transfer ? '<p class="muted small">C’est un virement : sa contrepartie dans l’autre compte est mise à jour automatiquement.</p>' : ''}
    <div class="dlg-actions"><button type="button" data-close>Annuler</button><span class="spacer"></span>
      <button type="button" data-mv="stay">Déplacer</button><button type="button" class="primary" data-mv="go">Déplacer et ouvrir ce compte</button></div></div>`);
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-mv]');
    if (!b) return;
    const to = $('#mv-to', d).value;
    if (!moveTxn(t, to)) return;
    persist(); d.close();
    toast(`Opération déplacée vers « ${acc(to).name} ».`);
    if (after) after();
    if (b.dataset.mv === 'go') { UI.pendingFocus = t.id; UI.period = 'all'; go('#/compte/' + to); }
    else render();
  });
}
const stripLinks = splits => (splits || []).map(x => { const y = { ...x }; delete y.linkId; return y; });

/* ---- Opérations périodiques ---- */
function nextDateOf(s) {
  if (s.freq === 'week') return addDaysISO(s.nextDate, 7);
  if (s.freq === '2week') return addDaysISO(s.nextDate, 14);
  return addMonthsISO(s.nextDate, FREQ_MONTHS[s.freq] || 1, s.day);
}
function advanceSchedule(s) {
  s.nextDate = nextDateOf(s);
  if (s.endDate && s.nextDate > s.endDate) s.active = false;
}
function scheduleBase(s) {
  return { accountId: s.accountId, date: s.nextDate, num: s.num || '', payee: s.payee || '', memo: s.memo || '', amount: s.amount, splits: stripLinks(s.splits), transfer: s.transfer ? { accountId: s.transfer.accountId } : null };
}
function postSchedule(s) { saveTxn(scheduleBase(s), null); advanceSchedule(s); }
const dueSchedules = () => D.schedules.filter(s => s.active !== false && s.nextDate <= todayISO()).sort((a, b) => a.nextDate.localeCompare(b.nextDate));

/* ================= Navigation ================= */
function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
function route() {
  const [v, id] = location.hash.replace(/^#\/?/, '').split('/');
  UI.view = { compte: 'register', echeancier: 'schedules', categories: 'categories', categorie: 'catdetail', beneficiaires: 'payees', beneficiaire: 'payeedetail', outils: 'tools', recherche: 'search', aide: 'help' }[v] || 'home';
  UI.accountId = v === 'compte' ? id : null;
  UI.catId = v === 'categorie' ? id : null;
  UI.payee = v === 'beneficiaire' ? decodeURIComponent(id || '') : null;
  if (UI.view === 'catdetail' && !cat(UI.catId)) UI.view = 'categories';
  if (UI.view === 'register' && !acc(UI.accountId)) UI.view = 'home';
  if (UI.rec && UI.rec.accountId !== UI.accountId) UI.rec = null;
  // « Vue précédente » : proposée seulement quand on arrive d'une autre page de l'application
  UI.canBack = !!UI.prevHash && UI.prevHash !== location.hash;
  closeCtxMenu();
  document.body.classList.remove('nav-open');
  render();
}

function render() {
  refreshLists();
  renderSidebar();
  const m = $('#main');
  m.scrollTop = 0;
  m.onclick = null; m.oncontextmenu = null;
  if (UI.view === 'register') viewRegister(m, acc(UI.accountId));
  else if (UI.view === 'schedules') viewSchedules(m);
  else if (UI.view === 'categories') viewCategories(m);
  else if (UI.view === 'catdetail') viewCatDetail(m, cat(UI.catId));
  else if (UI.view === 'payees') viewPayees(m);
  else if (UI.view === 'payeedetail') viewPayeeDetail(m, UI.payee);
  else if (UI.view === 'tools') viewTools(m);
  else if (UI.view === 'search') viewSearch(m);
  else if (UI.view === 'help') viewHelp(m);
  else viewHome(m);
  $('#top-title').textContent = UI.view === 'register' ? acc(UI.accountId).name : { home: 'Accueil', schedules: 'Échéancier', categories: 'Catégories', catdetail: 'Catégorie', payees: 'Bénéficiaires', payeedetail: 'Bénéficiaire', tools: 'Import et sauvegarde', search: 'Recherche', help: 'Comment ça marche ?' }[UI.view];
}

let PAYEES = [];
function refreshLists() {
  const payees = new Set();
  for (const t of D.transactions) if (t.payee) payees.add(t.payee);
  PAYEES = [...payees].sort((a, b) => a.localeCompare(b, 'fr')).map(p => ({ p, k: normName(p) }));
  $('#dl-payees').innerHTML = PAYEES.map(x => `<option value="${esc(x.p)}">`).join('');
  $('#dl-cats').innerHTML = sortedCategories().map(c => `<option value="${esc(catPath(c.id))}">`).join('') +
    D.accounts.filter(a => !a.closed).map(a => `<option value="[${esc(a.name)}]">`).join('');
}

function renderSidebar() {
  const due = dueSchedules().length;
  const link = a => {
    const s = accountStats(a);
    return `<a href="#/compte/${a.id}" class="side-acc ${UI.accountId === a.id ? 'active' : ''}" title="${esc(a.name)}"><span>${esc(a.name)}</span><span class="${s.fin < 0 ? 'neg' : ''}">${money(s.fin)}</span></a>`;
  };
  const g = accountGroups();
  const sec = (title, list) => {
    if (!list.length) return '';
    const tot = list.reduce((t, a) => t + accountStats(a).fin, 0);
    return `<div class="side-block"><div class="side-block-title">${title}</div>${list.map(link).join('')}
      <div class="side-total"><span>Total</span><span class="${tot < 0 ? 'neg' : ''}">${money(tot)}</span></div></div>`;
  };
  $('#acc-list').innerHTML = (sec(GROUPS.courant, g.courant) + sec(GROUPS.epargne, g.epargne) + sec('Comptes de tiers', g.tiers)) || '<p class="muted small pad">Aucun compte</p>';
  $$('#sidebar [data-view]').forEach(el => el.classList.toggle('active', el.dataset.view === ({ catdetail: 'categories', payeedetail: 'payees' }[UI.view] || UI.view)));
  $('#due-badge').textContent = due || '';
  $('#due-badge').hidden = !due;
}

/* ================= Accueil ================= */
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return isoOf(new Date(y, m, 0)); };
const HOME_PERIODS = { month: 'Ce mois', prevmonth: 'Mois précédent', '3m': '3 derniers mois', year: 'Cette année', prevyear: 'Année précédente', '12m': '12 derniers mois', custom: 'Personnalisée' };
function homeRange(p) {
  const td = todayISO(), ym = td.slice(0, 7), y = Number(td.slice(0, 4));
  const first = ym + '-01';
  switch (p.k) {
    case 'month': return [first, monthEnd(ym)];
    case 'prevmonth': { const f = addMonthsISO(first, -1); return [f, monthEnd(f.slice(0, 7))]; }
    case '3m': return [addMonthsISO(first, -2), monthEnd(ym)];
    case '12m': return [addMonthsISO(first, -11), monthEnd(ym)];
    case 'prevyear': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case 'custom': return [p.from || first, p.to || monthEnd(ym)];
    default: return [`${y}-01-01`, `${y}-12-31`];
  }
}
/** Agrège les opérations (hors virements et comptes de tiers) par catégorie principale et sous-catégorie. */
function aggregateCats(from, to) {
  const skip = new Set(D.accounts.filter(a => a.excluded).map(a => a.id));
  const tops = new Map();
  for (const t of D.transactions) {
    if (t.date < from || t.date > to || t.transfer || skip.has(t.accountId)) continue;
    for (const sp of t.splits || []) {
      if (sp.xfer) continue;
      const c = sp.cat ? cat(sp.cat) : null;
      const topId = c ? (c.parentId || c.id) : '';
      const e = tops.get(topId) || { id: topId, total: 0, n: 0, subs: new Map() };
      e.total += sp.amount; e.n++;
      const subId = c && c.parentId ? c.id : '';
      e.subs.set(subId, (e.subs.get(subId) || 0) + sp.amount);
      tops.set(topId, e);
    }
  }
  const list = [...tops.values()].filter(e => e.total !== 0);
  const inc = list.filter(e => e.total > 0).sort((x, y) => y.total - x.total);
  const exp = list.filter(e => e.total < 0).sort((x, y) => x.total - y.total);
  return { inc, exp, totInc: inc.reduce((s, e) => s + e.total, 0), totExp: exp.reduce((s, e) => s + e.total, 0) };
}

function viewHome(m) {
  const due = dueSchedules();
  const groups = accountGroups(false);
  if (!D.accounts.length) {
    m.innerHTML = `<div class="page"><div class="card empty"><h3>Bienvenue dans Cap Comptes</h3><p>Pour commencer, crée un compte ou importe tes comptes depuis Money (fichiers QIF).</p>
      <div class="row-btns"><button data-act="new-acc" class="primary">Créer un compte</button><a class="btn" href="#/outils">Importer depuis Money</a></div></div></div>`;
    m.onclick = e => { if (e.target.closest('[data-act=new-acc]')) accountDialog(null); };
    return;
  }
  const sumG = (list, k) => list.filter(a => !a.closed).reduce((t, a) => t + accountStats(a)[k], 0);
  const totFin = sumG(groups.courant, 'fin') + sumG(groups.epargne, 'fin'), totCur = sumG(groups.courant, 'cur') + sumG(groups.epargne, 'cur');
  const P = D.settings.homePer || (D.settings.homePer = { k: 'year' });
  const [from, to] = homeRange(P);
  const ag = aggregateCats(from, to);
  const net = ag.totInc + ag.totExp;
  const lb = lastBackupAt();
  const backupOld = D.transactions.length && (!lb || (Date.now() - new Date(lb)) > 14 * 864e5);
  const kpi = (label, val, sub, cls = '') => `<div class="kpi ${cls}"><div class="l">${label}</div><div class="v ${val < 0 ? 'neg' : ''}">${money(val)}</div><div class="d">${sub || '&nbsp;'}</div></div>`;
  const catName = id => (id ? (cat(id) || { name: '?' }).name : '(Non catégorisé)');
  const block = (title, list, total, kind) => `<div class="card dash-cat ${kind}">
      <div class="dc-head"><h3>${title}</h3><span class="dc-tot ${total < 0 ? 'neg' : 'pos'}">${money(total)}</span></div>
      ${list.length ? list.map(e => {
        const pct = total ? Math.round(e.total / total * 1000) / 10 : 0;
        const subs = [...e.subs.entries()].filter(([, v]) => v !== 0).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
        const hasSubs = subs.length > 1 || (subs.length === 1 && subs[0][0] !== '');
        return `<div class="dc-row ${hasSubs ? 'has-subs' : ''}" data-top="${e.id}">
          <span class="dc-name">${hasSubs ? '<span class="car">▸</span>' : '<span class="car"></span>'}${esc(catName(e.id))}</span>
          <span class="dc-bar"><i style="width:${Math.max(1, Math.min(100, pct))}%"></i></span>
          <span class="dc-pct">${String(pct).replace('.', ',')} %</span>
          <span class="dc-amt">${money(e.total)}</span>
          ${e.id ? `<a class="dc-go" href="#/categorie/${e.id}" title="Voir les opérations">›</a>` : '<span></span>'}</div>
          ${hasSubs ? `<div class="dc-subs" hidden>${subs.map(([sid, v]) => `<div class="dc-sub"><span>${sid ? esc(cat(sid).name) : '(sans sous-catégorie)'}</span><span class="dc-amt ${v < 0 ? 'neg' : 'pos'}">${money(v)}</span>${sid ? `<a class="dc-go" href="#/categorie/${sid}" title="Voir les opérations">›</a>` : '<span></span>'}</div>`).join('')}</div>` : ''}`;
      }).join('') : '<p class="muted small">Aucune opération sur la période.</p>'}
    </div>`;
  // Évolution sur 12 mois
  const td = todayISO(), months = [];
  for (let i = 11; i >= 0; i--) months.push(addMonthsISO(td.slice(0, 7) + '-01', -i).slice(0, 7));
  const mStats = months.map(ym => { const r = aggregateCats(ym + '-01', monthEnd(ym)); return { ym, inc: r.totInc, exp: -r.totExp }; });
  const maxV = Math.max(1, ...mStats.map(x => Math.max(x.inc, x.exp)));
  const W = Math.max(320, Math.min(1600, (m.clientWidth || 1200) - 70)), H = W < 600 ? 140 : 210, pad = W < 600 ? 4 : 24, bw = (W - pad * 2) / 12;
  const chart = `<svg class="dash-chart" viewBox="0 0 ${W} ${H + 26}" role="img" aria-label="Revenus et dépenses des 12 derniers mois">
    <line x1="${pad}" x2="${W - pad}" y1="${H}" y2="${H}" class="axis"/>
    ${mStats.map((x, i) => {
      const x0 = pad + i * bw, hI = x.inc / maxV * (H - 14), hE = x.exp / maxV * (H - 14), on = from === x.ym + '-01' && to === monthEnd(x.ym);
      return `<g class="mo ${on ? 'on' : ''}" data-ym="${x.ym}"><title>${MONTHS[Number(x.ym.slice(5)) - 1]} ${x.ym.slice(0, 4)} — revenus ${money(x.inc)}, dépenses ${money(x.exp)}</title>
        <rect class="hit" x="${x0}" y="0" width="${bw}" height="${H + 26}"/>
        <rect class="inc" x="${x0 + bw * .18}" y="${H - hI}" width="${bw * .3}" height="${hI}" rx="3"/>
        <rect class="exp" x="${x0 + bw * .52}" y="${H - hE}" width="${bw * .3}" height="${hE}" rx="3"/>
        <text x="${x0 + bw / 2}" y="${H + 18}" text-anchor="middle">${W < 600 ? MONTHS[Number(x.ym.slice(5)) - 1].slice(0, 1).toUpperCase() : MONTHS[Number(x.ym.slice(5)) - 1]}</text></g>`;
    }).join('')}</svg>`;
  m.innerHTML = `<div class="page dash">
    ${backupOld ? `<div class="notice warn">Dernière sauvegarde : ${lb ? new Date(lb).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'jamais'}. <button data-act="backup" class="small-btn">Sauvegarder maintenant</button></div>` : ''}
    ${due.length ? `<div class="notice">${due.length} opération(s) périodique(s) à saisir. <a href="#/echeancier">Ouvrir l’échéancier</a></div>` : ''}
    <div class="kpis">
      ${kpi('Total des comptes', totFin, totFin !== totCur ? 'Solde à date : ' + money(totCur) : 'avec les opérations à venir', 'hero')}
      ${kpi('Comptes courants', sumG(groups.courant, 'fin'))}
      ${kpi('Épargne', sumG(groups.epargne, 'fin'))}
      ${kpi('Solde de la période', net, `<span class="pill ${net < 0 ? 'bad' : 'good'}">${net < 0 ? 'Dépenses > revenus' : 'Revenus > dépenses'}</span>`)}
    </div>
    <div class="card dash-per">
      <div class="chips">${Object.entries(HOME_PERIODS).map(([k, v]) => `<button class="chip ${P.k === k ? 'on' : ''}" data-per="${k}">${v}</button>`).join('')}</div>
      <div class="per-custom" ${P.k === 'custom' ? '' : 'hidden'}><label>Du<input type="date" id="per-from" value="${from}"></label><label>Au<input type="date" id="per-to" value="${to}"></label></div>
      <div class="per-lab">Période : <b>du ${frDate(from)} au ${frDate(to)}</b></div>
    </div>
    <div class="card"><div class="dc-head"><h3>Revenus et dépenses — 12 derniers mois</h3><span class="legend"><i class="inc"></i>Revenus <i class="exp"></i>Dépenses</span></div>${chart}
      <p class="muted small">Clique sur un mois pour afficher le détail de ses catégories.</p></div>
    <div class="dash-cols">
      ${block('Revenus', ag.inc, ag.totInc, 'inc')}
      ${block('Dépenses', ag.exp, ag.totExp, 'exp')}
    </div>
    <p class="muted small">Hors virements entre comptes et hors comptes de tiers. Une catégorie dont le total est positif sur la période est comptée en revenus.</p>
  </div>`;
  const setPer = p => { D.settings.homePer = p; persist(); viewHome(m); };
  m.onclick = e => {
    const b = e.target.closest('[data-act]');
    if (b && b.dataset.act === 'backup') { exportBackup(); return; }
    const pc = e.target.closest('[data-per]');
    if (pc) { const k = pc.dataset.per; setPer(k === 'custom' ? { k, from, to } : { k }); return; }
    const mo = e.target.closest('g.mo');
    if (mo) { const ym = mo.dataset.ym; setPer({ k: 'custom', from: ym + '-01', to: monthEnd(ym) }); return; }
    const row = e.target.closest('.dc-row.has-subs');
    if (row && !e.target.closest('.dc-go')) { const sub = row.nextElementSibling; sub.hidden = !sub.hidden; row.classList.toggle('open', !sub.hidden); }
  };
  const pf = $('#per-from'), pt = $('#per-to');
  if (pf) [pf, pt].forEach(i => i.onchange = () => { if (pf.value && pt.value) setPer({ k: 'custom', from: pf.value, to: pt.value }); });
}

/* ================= Comptes ================= */
function accountDialog(a) {
  const isNew = !a;
  const hasTx = a && D.transactions.some(t => t.accountId === a.id);
  const d = openDialog(`<form method="dialog" class="dlg-form">
    <h3>${isNew ? 'Nouveau compte' : 'Modifier le compte'}</h3>
    <label>Nom<input name="name" required value="${esc(a ? a.name : '')}"></label>
    <label>Type<select name="type">${Object.entries(ACC_TYPES).map(([k, v]) => `<option value="${k}" ${a && a.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>Groupe dans la liste<select name="group">${Object.entries(GROUPS).map(([k, v]) => `<option value="${k}" ${a && a.group === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>Solde initial<input name="opening" inputmode="decimal" value="${a ? amtInput(a.opening || 0) : '0,00'}"></label>
    <label>Date du solde initial<input type="date" name="openingDate" value="${a && a.openingDate || todayISO()}"></label>
    <label class="check"><input type="checkbox" name="excluded" ${a && a.excluded ? 'checked' : ''}> Compte d’un tiers (ex. compte d’un enfant) : ne pas l’inclure dans mon total</label>
    ${isNew ? '' : `<label class="check"><input type="checkbox" name="closed" ${a.closed ? 'checked' : ''}> Compte clos (masqué dans la liste)</label>`}
    <div class="dlg-actions">
      ${isNew ? '' : '<button type="button" class="danger" data-act="del">Supprimer…</button>'}
      <span class="spacer"></span>
      <button type="button" data-close>Annuler</button>
      <button type="submit" class="primary">Enregistrer</button>
    </div></form>`);
  const f = $('form', d);
  f.onsubmit = e => {
    e.preventDefault();
    const name = f.name.value.trim();
    if (!name) return;
    const other = accByName(name);
    if (other && other !== a) { alert('Un compte porte déjà ce nom.'); return; }
    const opening = parseAmount(f.opening.value);
    if (opening === null) { alert('Solde initial invalide.'); return; }
    const target = a || { id: uid() };
    if (isNew) target.order = nextOrder();
    Object.assign(target, { name, type: f.type.value, group: f.group.value, opening, openingDate: f.openingDate.value || null, closed: f.closed ? f.closed.checked : false, excluded: f.excluded.checked });
    if (isNew) D.accounts.push(target);
    persist(); d.close();
    if (isNew) go('#/compte/' + target.id); else render();
  };
  const del = $('[data-act=del]', d);
  if (del) del.onclick = () => {
    if (hasTx) {
      const n = D.transactions.filter(t => t.accountId === a.id).length;
      if (!confirm(`Supprimer le compte « ${a.name} » et ses ${n} opération(s) ?\nLes virements correspondants seront aussi supprimés des autres comptes.\n\nCette action est définitive (pense à faire une sauvegarde avant).`)) return;
      const ids = [];
      D.transactions.forEach(t => {
        if (t.accountId !== a.id) return;
        ids.push(t.id, ...(t.splits || []).map(x => x.linkId).filter(Boolean));
        if (t.transfer && t.transfer.split) detachSplitCounterpart(t);
        else if (t.transfer) ids.push(t.transfer.linkId);
      });
      removeTxns(ids);
    } else if (!confirm(`Supprimer le compte « ${a.name} » ?`)) return;
    D.accounts = D.accounts.filter(x => x !== a);
    D.schedules = D.schedules.filter(s => !(s.transfer && s.transfer.accountId === a.id));
    D.schedules = D.schedules.filter(s => s.accountId !== a.id);
    persist(); d.close(); go('#/');
  };
}

/* ---- Organiser les comptes : ordre et groupe ---- */
function organizeDialog() {
  const list = sortedAccounts().filter(a => !a.closed);
  const d = openDialog(`<div class="dlg-form"><h3>Organiser les comptes</h3>
    <p class="muted small">Fais glisser un compte (ou utilise les flèches) pour changer sa place, et choisis son groupe. Les comptes clos n’apparaissent pas ici.</p>
    <div class="org-list"></div>
    <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button><button type="button" class="primary" data-o="ok">Enregistrer</button></div></div>`, 'wide');
  const box = $('.org-list', d);
  const groupOf = a => a.excluded ? 'tiers' : (a._g || a.group);
  const draw = () => {
    let html = '';
    for (const [k, title] of [['courant', GROUPS.courant], ['epargne', GROUPS.epargne], ['tiers', 'Comptes de tiers']]) {
      const rows = list.filter(a => groupOf(a) === k);
      if (!rows.length) continue;
      html += `<div class="org-grp">${title}</div>` + rows.map(a => `<div class="org-row" draggable="true" data-id="${a.id}">
        <span class="grip" title="Faire glisser">⠿</span><span>${esc(a.name)}</span>
        ${a.excluded ? '<span class="muted small">compte de tiers</span>' : `<select data-o="grp">${Object.entries(GROUPS).map(([gk, gv]) => `<option value="${gk}" ${groupOf(a) === gk ? 'selected' : ''}>${gv}</option>`).join('')}</select>`}
        <span class="arrows"><button type="button" data-o="up" title="Monter">↑</button><button type="button" data-o="down" title="Descendre">↓</button></span></div>`).join('');
    }
    box.innerHTML = html;
  };
  const move = (id, dir) => {
    const a = list.find(x => x.id === id), same = list.filter(x => groupOf(x) === groupOf(a));
    const j = same.indexOf(a) + dir;
    if (j < 0 || j >= same.length) return;
    const i1 = list.indexOf(a), i2 = list.indexOf(same[j]);
    [list[i1], list[i2]] = [list[i2], list[i1]];
    draw();
  };
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-o]');
    if (!b) return;
    if (b.dataset.o === 'up' || b.dataset.o === 'down') move(b.closest('.org-row').dataset.id, b.dataset.o === 'up' ? -1 : 1);
    if (b.dataset.o === 'ok') {
      list.forEach((a, i) => { a.order = i; if (a._g) { a.group = a._g; } delete a._g; });
      // les comptes clos gardent leur place après les autres
      D.accounts.filter(a => a.closed).forEach((a, i) => { a.order = list.length + i; });
      persist(); d.close(); render(); toast('Ordre des comptes enregistré.');
    }
  });
  d.addEventListener('close', () => list.forEach(a => delete a._g));
  box.addEventListener('change', e => {
    if (e.target.dataset.o !== 'grp') return;
    const a = list.find(x => x.id === e.target.closest('.org-row').dataset.id);
    a._g = e.target.value;
    // placé à la fin de son nouveau groupe
    list.splice(list.indexOf(a), 1); list.push(a);
    draw();
  });
  let dragId = null;
  box.addEventListener('dragstart', e => { const r = e.target.closest('.org-row'); if (!r) return; dragId = r.dataset.id; r.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
  box.addEventListener('dragend', () => { dragId = null; $$('.org-row', box).forEach(r => r.classList.remove('dragging', 'over')); });
  box.addEventListener('dragover', e => { const r = e.target.closest('.org-row'); if (!r || !dragId) return; e.preventDefault(); $$('.org-row.over', box).forEach(x => x.classList.remove('over')); r.classList.add('over'); });
  box.addEventListener('drop', e => {
    const r = e.target.closest('.org-row');
    if (!r || !dragId || r.dataset.id === dragId) return;
    e.preventDefault();
    const a = list.find(x => x.id === dragId), target = list.find(x => x.id === r.dataset.id);
    if (!a.excluded && !target.excluded && groupOf(target) !== groupOf(a)) a._g = groupOf(target);
    if (a.excluded !== target.excluded) return;
    list.splice(list.indexOf(a), 1);
    list.splice(list.indexOf(target), 0, a);
    draw();
  });
  draw();
}

/* ================= Bénéficiaires ================= */
function payeeStats() {
  const m = new Map();
  for (const t of D.transactions) {
    if (!t.payee || (t.transfer && t.transfer.split)) continue;
    const e = m.get(t.payee) || { name: t.payee, n: 0, last: '' };
    e.n++; if (t.date > e.last) e.last = t.date;
    m.set(t.payee, e);
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
}

function renamePayee(oldName, newName) {
  let n = 0;
  for (const t of D.transactions) if (t.payee === oldName) { t.payee = newName; n++; }
  for (const s of D.schedules) if (s.payee === oldName) s.payee = newName;
  return n;
}

function viewPayees(m) {
  const list = payeeStats();
  // Repère les doublons probables : même nom à la casse, aux accents, aux espaces ou à un « s » final près
  const key = n => normName(n).replace(/s$/, '');
  const groups = {};
  list.forEach(p => { (groups[key(p.name)] = groups[key(p.name)] || []).push(p.name); });
  m.innerHTML = `<div class="page">
    <div class="home-head"><div><h2>Bénéficiaires</h2><p class="muted small">${list.length} bénéficiaires. Renommer un bénéficiaire avec le nom d’un autre les fusionne. <span class="tag warn">doublon ?</span> signale des noms presque identiques.</p></div>
      <label class="check small"><input type="checkbox" id="pay-dup" ${UI.payDup ? 'checked' : ''}> Afficher seulement les doublons probables</label></div>
    <div class="cat-search"><input type="search" id="pay-search" placeholder="Rechercher un bénéficiaire…" value="${esc(UI.paySearch || '')}"></div>
    <div class="card cat-list" id="pay-list"></div></div>`;
  const draw = () => {
    const q = normName(UI.paySearch || '');
    const shown = list.filter(p => (!q || normName(p.name).includes(q)) && (!UI.payDup || groups[key(p.name)].length > 1));
    $('#pay-list').innerHTML = shown.slice(0, 1500).map(p => `<div class="payee-item" data-name="${esc(p.name)}">
      <span><a href="#/beneficiaire/${encodeURIComponent(p.name)}">${esc(p.name)}</a>${groups[key(p.name)].length > 1 ? ' <span class="tag warn">doublon ?</span>' : ''}</span>
      <span class="muted small cnt">${p.n} op.</span><span class="muted small last">${frDate(p.last)}</span>
      <span class="acts"><button class="small-btn" data-a="ren">Renommer / fusionner</button></span></div>`).join('') +
      (shown.length > 1500 ? '<p class="muted small pad">Affine la recherche pour voir les autres.</p>' : '') +
      (!shown.length ? '<p class="muted small pad">Aucun bénéficiaire ne correspond.</p>' : '');
  };
  const ps = $('#pay-search');
  ps.oninput = () => { UI.paySearch = ps.value; draw(); };
  $('#pay-dup').onchange = e => { UI.payDup = e.target.checked; draw(); };
  m.onclick = e => {
    const b = e.target.closest('[data-a=ren]');
    if (!b) return;
    payeeRenameDialog(b.closest('[data-name]').dataset.name);
  };
  draw();
  if (!matchMedia('(max-width: 820px)').matches) ps.focus();
}

function payeeRenameDialog(name) {
  const others = payeeStats().filter(p => p.name !== name);
  const d = openDialog(`<form method="dialog" class="dlg-form"><h3>Renommer « ${esc(name)} »</h3>
    <label>Nouveau nom<input name="n" list="dl-payees" value="${esc(name)}" required></label>
    <p class="muted small">Si tu choisis le nom d’un bénéficiaire existant, les deux seront fusionnés.</p>
    <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button><button class="primary">Enregistrer</button></div></form>`);
  const f = $('form', d);
  f.n.select();
  f.onsubmit = e => {
    e.preventDefault();
    const nn = f.n.value.trim();
    if (!nn || nn === name) { d.close(); return; }
    const exist = others.find(p => p.name === nn) || others.find(p => normName(p.name) === normName(nn));
    const target = exist ? exist.name : nn;
    if (exist && !confirm(`« ${target} » existe déjà (${exist.n} opérations). Fusionner « ${name} » avec « ${target} » ?`)) return;
    const n = renamePayee(name, target);
    persist(); d.close(); refreshLists();
    toast(`${n} opération(s) mise(s) à jour.`);
    if (UI.view === 'payeedetail') go('#/beneficiaire/' + encodeURIComponent(target)); else render();
  };
}

function viewPayeeDetail(m, name) {
  const lines = D.transactions.filter(t => t.payee === name && !(t.transfer && t.transfer.split)).sort((a, b) => byDate(b, a));
  const total = lines.reduce((s, t) => s + t.amount, 0);
  m.innerHTML = `<div class="page">
    <div class="home-head"><div>${backBtn()}<a href="#/beneficiaires" class="small">← Tous les bénéficiaires</a><h2>${esc(name)}</h2></div>
      <div class="row-btns"><button data-a="ren">Renommer / fusionner</button></div></div>
    <div class="card cd-sum"><div><div class="muted small">${lines.length} opération(s)</div><div class="big ${total < 0 ? 'neg' : 'pos'}">${money(total)}</div></div></div>
    <div class="card table-card"><table class="list"><thead><tr><th>Date</th><th>Compte</th><th>Catégorie</th><th>Note</th><th class="num">Montant</th></tr></thead><tbody id="pd-body">
    ${lines.slice(0, 3000).map(t => `<tr data-id="${t.id}" class="clickable"><td data-l="Date">${frDate(t.date)}</td><td data-l="Compte">${esc((acc(t.accountId) || {}).name || '?')}</td>
      <td data-l="Catégorie">${esc(txnCatLabel(t))}</td><td data-l="Note">${esc(t.memo)}</td><td data-l="Montant" class="num ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Aucune opération.</td></tr>'}
    </tbody></table></div></div>`;
  m.onclick = e => {
    if (backClick(e)) return;
    if (e.target.closest('[data-a=ren]')) { payeeRenameDialog(name); return; }
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const t = txn(tr.dataset.id);
    openTxnInRegister(t);
  };
}

/* ---- Navigation entre pages ---- */
function backBtn() { return UI.canBack ? '<button class="back-btn" data-a="back">← Vue précédente</button>' : ''; }
function backClick(e) { if (!e.target.closest('[data-a=back]')) return false; history.back(); return true; }
function openTxnInRegister(t) { UI.regBack = true; UI.pendingEdit = t.id; UI.period = 'all'; UI.search = ''; UI.unrec = false; go('#/compte/' + t.accountId); }

/* ---- Menu du clic droit dans le registre ---- */
function closeCtxMenu() { $$('.ctx-menu').forEach(x => x.remove()); }
function regContextMenu(e, t) {
  const items = [];
  if (t.payee) items.push({ label: `Historique du bénéficiaire « ${t.payee} »`, hash: '#/beneficiaire/' + encodeURIComponent(t.payee) });
  const cats = [...new Set((t.splits || []).map(s => s.cat).filter(Boolean))];
  for (const id of cats.slice(0, 6)) {
    const c = cat(id);
    if (!c) continue;
    if (c.parentId) items.push({ label: `Historique de la sous-catégorie « ${catPath(id)} »`, hash: '#/categorie/' + id });
    const top = c.parentId || c.id;
    if (!items.some(i => i.hash === '#/categorie/' + top)) items.push({ label: `Historique de la catégorie « ${cat(top).name} »`, hash: '#/categorie/' + top });
  }
  const other = t.transfer ? acc(t.transfer.accountId) : null;
  if (other) items.push({ label: `Ouvrir le compte « ${other.name} »`, hash: '#/compte/' + other.id, focus: t.transfer.linkId });
  items.push({ label: 'Déplacer vers un autre compte…', run: () => moveTxnDialog(t, () => { if (REG.form) REG.form.load(null); }) });
  e.preventDefault();
  closeCtxMenu();
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.innerHTML = items.map((it, i) => `<button data-i="${i}">${esc(it.label)}</button>`).join('');
  document.body.appendChild(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(e.clientX, innerWidth - r.width - 8)) + 'px';
  menu.style.top = Math.max(4, Math.min(e.clientY, innerHeight - r.height - 8)) + 'px';
  menu.onclick = ev => {
    const b = ev.target.closest('[data-i]');
    if (!b) return;
    const it = items[b.dataset.i];
    closeCtxMenu();
    if (it.run) { it.run(); return; }
    UI.focusTxn = t.id;               // pour retrouver la ligne au retour
    if (it.focus) { UI.pendingFocus = it.focus; UI.period = 'all'; }
    go(it.hash);
  };
}

/** Confirmation en 2 temps pour les suppressions : « Annuler » est le choix par défaut. */
function confirmDanger(message, okLabel = 'Supprimer définitivement') {
  return new Promise(resolve => {
    const d = openDialog(`<div class="dlg-form"><h3>Confirmer la suppression</h3><p>${esc(message)}</p>
      <p class="muted small">Cette action est définitive.</p>
      <div class="dlg-actions"><button type="button" class="danger-solid" data-ok>${esc(okLabel)}</button><span class="spacer"></span><button type="button" data-close autofocus>Annuler</button></div></div>`);
    let ok = false;
    $('[data-ok]', d).onclick = () => { ok = true; d.close(); };
    d.addEventListener('close', () => resolve(ok));
    $('[data-close]', d).focus();
  });
}

/* ================= Recherche dans tous les comptes ================= */
function viewSearch(m) {
  const S = UI.gs || (UI.gs = { q: '', acc: '', per: 'all' });
  const years = [...new Set(D.transactions.map(t => t.date.slice(0, 4)))].sort().reverse();
  m.innerHTML = `<div class="page">
    <div class="home-head"><div>${backBtn()}<h2>Rechercher dans tous les comptes</h2>
      <p class="muted small">Bénéficiaire, catégorie, note, n°, montant (ex. <b>380,98</b> ou <b>380</b>), date (ex. <b>12/2024</b>)… Plusieurs mots = toutes les conditions.</p></div></div>
    <div class="cat-search gs-bar"><input type="search" id="gs-q" placeholder="Rechercher…" value="${esc(S.q)}">
      <select id="gs-acc"><option value="">Tous les comptes</option>${sortedAccounts().map(a => `<option value="${a.id}">${esc(a.name)}${a.closed ? ' (clos)' : ''}</option>`).join('')}</select>
      <select id="gs-per"><option value="all">Toutes les dates</option><option value="12m">12 derniers mois</option>${years.map(y => `<option value="${y}">${y}</option>`).join('')}</select></div>
    <div id="gs-sum"></div>
    <div class="card table-card"><table class="list gs-tbl"><thead><tr><th>Date</th><th>Compte</th><th>N°</th><th>Bénéficiaire</th><th>Catégorie</th><th>Note</th><th class="num">Montant</th></tr></thead><tbody id="gs-body"></tbody></table></div></div>`;
  $('#gs-acc').value = S.acc; $('#gs-per').value = years.includes(S.per) || S.per === '12m' ? S.per : 'all';
  const numRe = /^\d+([,.]\d{0,2})?$/;
  const amtStr = c => (Math.abs(c) / 100).toFixed(2).replace('.', ',');
  const draw = () => {
    const words = normName(S.q).split(' ').filter(Boolean);
    const body = $('#gs-body'), sum = $('#gs-sum');
    if (!words.length && !S.acc) { sum.innerHTML = ''; body.innerHTML = '<tr><td colspan="7" class="muted">Saisis un ou plusieurs mots.</td></tr>'; return; }
    const from = S.per === '12m' ? addMonthsISO(todayISO(), -12) : null;
    const res = [];
    for (const t of D.transactions) {
      if (t.transfer && t.transfer.split) continue;
      if (S.acc && t.accountId !== S.acc) continue;
      if (S.per !== 'all' && (from ? t.date < from : !t.date.startsWith(S.per))) continue;
      const a = acc(t.accountId);
      const hay = normName([t.payee, t.memo, t.num, txnCatLabel(t), frDate(t.date), a ? a.name : '',
        ...(t.splits || []).map(sp => (sp.cat ? catPath(sp.cat) : '') + ' ' + (sp.memo || '') + ' ' + (sp.xfer && acc(sp.xfer) ? acc(sp.xfer).name : '')),
        t.transfer && acc(t.transfer.accountId) ? acc(t.transfer.accountId).name : ''].join(' | '));
      const amts = [t.amount, ...(t.splits || []).map(sp => sp.amount)].map(amtStr);
      if (words.every(w => hay.includes(w) || (numRe.test(w) && amts.some(x => x.startsWith(w.replace('.', ',')))))) res.push(t);
    }
    res.sort((x, y) => byDate(y, x));
    const tot = res.reduce((s2, t) => s2 + t.amount, 0);
    sum.innerHTML = `<p class="small gs-count"><b>${res.length}</b> opération(s) trouvée(s) — total <b class="${tot < 0 ? 'neg' : 'pos'}">${money(tot)}</b>${res.length > 2000 ? ' — seules les 2 000 plus récentes sont affichées' : ''}</p>`;
    body.innerHTML = res.slice(0, 2000).map(t => `<tr data-id="${t.id}" class="clickable">
      <td data-l="Date">${frDate(t.date)}</td><td data-l="Compte">${esc((acc(t.accountId) || {}).name || '?')}</td><td data-l="N°">${esc(t.num)}</td>
      <td data-l="Bénéficiaire">${payeeHTML(t)}</td><td data-l="Catégorie">${esc(txnCatLabel(t))}</td><td data-l="Note">${esc(t.memo)}</td>
      <td data-l="Montant" class="num ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Aucune opération ne correspond.</td></tr>';
  };
  let tm;
  $('#gs-q').oninput = e => { clearTimeout(tm); tm = setTimeout(() => { S.q = e.target.value; draw(); }, 200); };
  $('#gs-acc').onchange = e => { S.acc = e.target.value; draw(); };
  $('#gs-per').onchange = e => { S.per = e.target.value; draw(); };
  m.onclick = e => {
    if (backClick(e)) return;
    const tr = e.target.closest('tr[data-id]');
    if (tr) openTxnInRegister(txn(tr.dataset.id));
  };
  draw();
  if (!matchMedia('(max-width: 820px)').matches) $('#gs-q').focus();
}

/* ================= Registre d'un compte ================= */
const REG = { form: null, selected: null };

function periodStart(p) {
  const td = todayISO();
  if (p === '3m') return addMonthsISO(td, -3);
  if (p === '12m') return addMonthsISO(td, -12);
  if (p === 'year') return td.slice(0, 4) + '-01-01';
  if (p === 'prev') return (Number(td.slice(0, 4)) - 1) + '-01-01';
  return null;
}

function viewRegister(m, a) {
  m.innerHTML = `<div class="register">
    <div class="reg-head">
      <div class="reg-title">${UI.regBack && UI.canBack ? '<button class="back-btn" data-a="back">← Vue précédente</button>' : ''}<h2>${esc(a.name)} <button class="icon" data-act="edit-acc" title="Modifier le compte">⚙</button></h2><div class="reg-bal" id="reg-bal"></div></div>
      <div class="reg-tools">
        <input type="search" id="reg-search" placeholder="Rechercher (toutes dates)" value="${esc(UI.search)}">
        <select id="reg-period">
          <option value="3m">3 derniers mois</option><option value="12m">12 derniers mois</option>
          <option value="year">Année en cours</option><option value="prev">Depuis l’an dernier</option><option value="all">Tout</option>
        </select>
        <div class="unrec-box"><span id="unrec-tot" class="unrec-tot"></span><button id="btn-unrec" class="toggle ${UI.unrec ? 'on' : ''}" title="Afficher uniquement les opérations non rapprochées, toutes dates">Non rapprochées</button></div>
        <button id="btn-unrec-csv" title="Exporter la liste des opérations non rapprochées (Excel / CSV)" hidden>Exporter la liste</button>
        <button id="btn-rec" class="primary">Rapprocher…</button>
      </div>
    </div>
    <div class="rec-bar" id="rec-bar" hidden></div>
    <div class="notice" id="due-bar" hidden></div>
    <div class="reg-wrap" id="reg-wrap">
      <table class="reg"><thead><tr><th class="c-num">N°</th><th class="c-date">Date</th><th class="c-payee">Bénéficiaire</th><th class="c-cat">Catégorie</th><th class="c-st" title="Pointage / rapprochement">P</th><th class="c-deb">Débit</th><th class="c-cre">Crédit</th><th class="c-bal">Solde</th><th class="c-memo">Note</th><th class="c-amt"></th></tr></thead>
      <tbody id="reg-body"></tbody></table>
      <div class="reg-empty muted" id="reg-empty" hidden></div>
    </div>
    <section class="entry" id="entry"></section>
    <button class="fab" id="fab" title="Nouvelle opération">+</button>
  </div>`;
  $('#reg-period').value = UI.period;
  $('#reg-period').onchange = e => { UI.period = e.target.value; refreshRegister(true); };
  let st;
  $('#reg-search').oninput = e => { clearTimeout(st); st = setTimeout(() => { UI.search = e.target.value; refreshRegister(true); }, 200); };
  $('#btn-rec').onclick = () => startReconcile(a);
  $('#btn-unrec').onclick = e => { UI.unrec = !UI.unrec; e.currentTarget.classList.toggle('on', UI.unrec); refreshRegister(true); };
  $('#btn-unrec-csv').onclick = () => exportCSV(a, true);
  $('#reg-body').oncontextmenu = e => {
    const tr = e.target.closest('tr[data-id]');
    if (tr) regContextMenu(e, txn(tr.dataset.id));
  };
  $('#reg-body').ondblclick = e => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr || !UI.rec || e.target.closest('[data-act=status]')) return;
    const t = txn(tr.dataset.id);
    if (t.transfer && t.transfer.split) return;
    REG.selected = t.id; tr.classList.add('sel'); REG.form.load(t); openEntryMobile();
  };
  UI.regBack = false;
  $('[data-act=edit-acc]').onclick = () => accountDialog(a);
  const bb = $('.reg-title [data-a=back]');
  if (bb) bb.onclick = () => history.back();
  $('#fab').onclick = () => { REG.form.load(null); openEntryMobile(); };
  REG.form = mountEntryForm($('#entry'), {
    mode: 'txn', accountId: a.id,
    onSaved: () => { refreshRegister(true); renderSidebar(); refreshLists(); closeEntryMobile(); },
    onClose: () => closeEntryMobile(),
  });
  $('#reg-body').onclick = e => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const t = txn(tr.dataset.id);
    if (e.target.closest('[data-act=status]')) { toggleStatus(t); return; }
    // Pendant un rapprochement, un clic sur la ligne la coche / décoche (double-clic pour la modifier)
    if (UI.rec) { if (t.status !== 'R') toggleStatus(t); return; }
    if (t.transfer && t.transfer.split) {
      const parent = txn(t.transfer.linkId), pa = parent && acc(parent.accountId);
      if (parent && confirm(`Ce virement fait partie d’une opération ventilée du compte « ${pa ? pa.name : '?'} ».\nOuvrir cette opération pour la modifier ?`)) {
        UI.pendingEdit = parent.id; go('#/compte/' + parent.accountId);
      }
      return;
    }
    REG.selected = t.id;
    $$('#reg-body tr.sel').forEach(x => x.classList.remove('sel'));
    tr.classList.add('sel');
    REG.form.load(t);
    openEntryMobile();
  };
  REG.selected = null;
  refreshRegister(true);
  const focusId = UI.pendingFocus || UI.focusTxn;
  UI.pendingFocus = null; UI.focusTxn = null;
  if (focusId && !UI.pendingEdit) {
    const tr = $(`#reg-body tr[data-id="${focusId}"]`);
    if (tr) { REG.selected = focusId; tr.classList.add('sel', 'flash'); tr.scrollIntoView({ block: 'center' }); }
  }
  if (UI.pendingEdit) {
    const t = txn(UI.pendingEdit); UI.pendingEdit = null;
    if (t && t.accountId === a.id) {
      REG.selected = t.id; REG.form.load(t); openEntryMobile();
      const tr = $(`#reg-body tr[data-id="${t.id}"]`);
      if (tr) { tr.classList.add('sel', 'flash'); tr.scrollIntoView({ block: 'center' }); }
    }
  }
}

/** Bénéficiaire affiché : jamais de blanc. */
function payeeHTML(t) {
  if (t.payee) return `<div class="payee">${esc(t.payee)}</div>`;
  if (t.transfer) return '<div class="payee xfer">Virement interne</div>';
  return '<div class="payee none">(sans bénéficiaire)</div>';
}

function openEntryMobile() { $('#entry').classList.add('open'); document.body.classList.add('entry-open'); }
function closeEntryMobile() { const e = $('#entry'); if (e) e.classList.remove('open'); document.body.classList.remove('entry-open'); }

function toggleStatus(t) {
  if (t.status === 'R') {
    if (!confirm('Cette opération est rapprochée. Annuler son rapprochement ?')) return;
    t.status = '';
  } else t.status = t.status === 'c' ? '' : 'c';
  persist();
  refreshRegister(false);
}

function refreshRegister(toBottom) {
  const a = acc(UI.accountId);
  if (!a || !$('#reg-body')) return;
  const wrap = $('#reg-wrap'), keep = wrap.scrollTop;
  const rec = UI.rec;
  const list = D.transactions.filter(t => t.accountId === a.id).sort(byDate);
  let bal = a.opening || 0;
  const rows = list.map(t => ({ t, bal: (bal += t.amount) }));
  let shown = rows;
  const q = UI.search.trim().toLowerCase();
  if (rec || UI.unrec) shown = rows.filter(r => r.t.status !== 'R');
  if (rec) { /* toutes les opérations non rapprochées */ }
  else if (q) {
    const qa = parseAmount(q);
    shown = shown.filter(({ t }) => (t.payee || '').toLowerCase().includes(q) || (t.memo || '').toLowerCase().includes(q) ||
      txnCatLabel(t).toLowerCase().includes(q) || (t.num || '').toLowerCase() === q ||
      (t.splits || []).some(s => s.cat && catPath(s.cat).toLowerCase().includes(q)) || (qa !== null && Math.abs(t.amount) === Math.abs(qa)));
  } else if (!UI.unrec) {
    const from = periodStart(UI.period);
    if (from) shown = rows.filter(r => r.t.date >= from);
  }
  const td = todayISO();
  $('#reg-body').innerHTML = shown.map(({ t, bal }) => {
    const cls = [t.date > td ? 'future' : '', REG.selected === t.id ? 'sel' : '', rec && t.date > rec.date ? 'after' : ''].join(' ');
    const stTxt = t.status === 'R' ? 'R' : t.status === 'c' ? '✓' : '';
    return `<tr data-id="${t.id}" class="${cls}">
      <td class="c-num" title="${esc(t.num)}">${esc(t.num)}</td>
      <td class="c-date">${frDate(t.date)}</td>
      <td class="c-payee" title="${esc(t.payee)}">${payeeHTML(t)}${t.memo ? `<div class="memo">${esc(t.memo)}</div>` : ''}</td>
      <td class="c-cat" title="${esc(splitTip(t))}">${esc(txnCatLabel(t))}</td>
      <td class="c-st"><button type="button" class="st st-${t.status || 'n'}" data-act="status" title="Pointer / dépointer">${stTxt}</button></td>
      <td class="c-deb">${t.amount < 0 ? amt(-t.amount) : ''}</td>
      <td class="c-cre">${t.amount >= 0 ? amt(t.amount) : ''}</td>
      <td class="c-bal ${bal < 0 ? 'neg' : ''}">${amt(bal)}</td>
      <td class="c-memo" title="${esc(t.memo)}">${esc(t.memo)}</td>
      <td class="c-amt ${t.amount < 0 ? 'neg' : 'pos'}">${t.amount > 0 ? '+' : ''}${amt(t.amount)}</td>
    </tr>`;
  }).join('');
  const empty = $('#reg-empty');
  empty.hidden = shown.length > 0;
  empty.textContent = UI.unrec && rows.length ? 'Toutes les opérations de ce compte sont rapprochées.' : rows.length ? 'Aucune opération pour cette période ou cette recherche.' : 'Aucune opération. Saisis ta première opération ci-dessous.';
  const s = accountStats(a);
  $('#reg-bal').innerHTML = `<span class="main">Solde final <b class="${s.fin < 0 ? 'neg' : ''}">${money(s.fin)}</b></span>
    ${s.fin !== s.cur ? `<span class="main">Solde à date <b class="${s.cur < 0 ? 'neg' : ''}">${money(s.cur)}</b></span>` : ''}
    <span>Pointé <b>${money(s.cleared)}</b></span><span>Rapproché <b>${money(s.rec)}</b></span>`;
  const due = dueSchedules().filter(x => x.accountId === a.id || (x.transfer && x.transfer.accountId === a.id));
  const db = $('#due-bar');
  db.hidden = !due.length || !!rec;
  db.innerHTML = `${due.length} opération(s) périodique(s) à saisir. <a href="#/echeancier">Voir l’échéancier</a>`;
  renderRecBar(a);
  const un = list.filter(t => t.status !== 'R'), unTot = un.reduce((x, t) => x + t.amount, 0);
  const ut = $('#unrec-tot');
  ut.innerHTML = un.length ? `<b class="${unTot < 0 ? 'neg' : ''}">${money(unTot)}</b> · ${un.length} op.` : 'Tout est rapproché';
  ut.title = 'Total des opérations non rapprochées (toutes dates)';
  $('#btn-unrec-csv').hidden = !UI.unrec || !un.length;
  $('#reg-period').disabled = !!(UI.unrec || rec);
  wrap.scrollTop = toBottom ? wrap.scrollHeight : keep;
}

/* ---- Rapprochement (comme dans Money) ---- */
function startReconcile(a) {
  if (UI.rec) { toast('Un rapprochement est déjà en cours.'); return; }
  const s = accountStats(a);
  const pend = a.pendingRec;
  const unrecN = D.transactions.filter(t => t.accountId === a.id && t.status !== 'R').length;
  const d = openDialog(`<form method="dialog" class="dlg-form rec-dlg">
    <h3>Rapprocher le compte « ${esc(a.name)} »</h3>
    <p class="muted small">Saisis les informations de ton relevé bancaire.${pend ? ' <b>Un rapprochement commencé a été repris.</b>' : ''}</p>
    <div class="rec-start"><span>Solde de départ<small>${a.lastRec ? `dernier relevé rapproché, au ${frDate(a.lastRec.date)}` : 'opérations déjà rapprochées'}</small></span><b class="${s.rec < 0 ? 'neg' : ''}">${money(s.rec)}</b></div>
    <label>Date du relevé<input type="date" name="date" value="${pend ? pend.date : todayISO()}" required></label>
    <label>Solde final du relevé<input name="end" inputmode="decimal" required placeholder="ex. 1 234,56" value="${pend ? amtInput(pend.end) : ''}"></label>
    <div class="rec-start"><span>Variation à retrouver<small>solde final − solde de départ</small></span><b id="rec-var">—</b></div>
    <p class="muted small">${unrecN} opération(s) non rapprochée(s) seront affichées : coche celles qui figurent sur le relevé.</p>
    <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button><button type="submit" class="primary">Commencer le pointage</button></div>
  </form>`);
  const f = $('form', d);
  const upd = () => { const e = parseAmount(f.end.value); const v = $('#rec-var', d); v.textContent = e === null ? '—' : money(e - s.rec); v.className = e !== null && e - s.rec < 0 ? 'neg' : ''; };
  f.end.oninput = upd; upd();
  setTimeout(() => (pend ? f.end : f.end).focus(), 0);
  f.onsubmit = e => {
    e.preventDefault();
    const end = parseAmount(f.end.value);
    if (end === null) { alert('Solde invalide.'); return; }
    const initialCleared = D.transactions.filter(t => t.accountId === a.id && t.status === 'c').map(t => t.id);
    a.pendingRec = { date: f.date.value, end };
    persist();
    UI.rec = { accountId: a.id, date: f.date.value, end, initialCleared };
    UI.search = ''; const rs = $('#reg-search'); if (rs) rs.value = '';
    d.close();
    refreshRegister(false);
    $('#reg-wrap').scrollTop = 0;
  };
}

function renderRecBar(a) {
  const bar = $('#rec-bar');
  const rec = UI.rec;
  bar.hidden = !rec;
  document.body.classList.toggle('reconciling', !!rec);
  if (!rec) return;
  const s = accountStats(a);
  const diff = rec.end - s.cleared;
  const nChecked = D.transactions.filter(t => t.accountId === a.id && t.status === 'c').length;
  bar.innerHTML = `<div class="rec-info"><b>Rapprochement en cours</b> — relevé du ${frDate(rec.date)}. Clique sur une ligne (ou dans la colonne P) pour la cocher ; double-clic pour la modifier.</div>
    <div class="rec-nums">
      <span>Solde de départ <b>${money(s.rec)}</b></span>
      <span>Solde du relevé <b>${money(rec.end)}</b></span>
      <span>Variation du relevé <b>${money(rec.end - s.rec)}</b></span>
      <span>Opérations cochées (${nChecked}) <b>${money(s.cleared - s.rec)}</b></span>
      <span class="rec-diff ${diff === 0 ? 'ok' : 'ko'}">${diff === 0 ? 'Équilibré ✓' : 'Écart'} <b>${money(diff)}</b></span></div>
    <div class="rec-btns">
      <button data-r="finish" class="primary" ${diff === 0 ? '' : 'disabled'}>Terminer le rapprochement</button>
      ${diff !== 0 ? '<button data-r="adjust">Ajuster l’écart…</button>' : ''}
      <button data-r="later">Finir plus tard</button>
      <button data-r="cancel">Abandonner</button></div>`;
  bar.onclick = e => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    const r = b.dataset.r;
    if (r === 'finish') {
      D.transactions.forEach(t => { if (t.accountId === a.id && t.status === 'c') t.status = 'R'; });
      a.lastRec = { date: rec.date, balance: rec.end };
      delete a.pendingRec;
      UI.rec = null; persist(); refreshRegister(true);
      toast('Rapprochement terminé.');
    } else if (r === 'adjust') {
      if (!confirm(`Créer une opération d’ajustement de ${money(diff)} pour équilibrer le rapprochement ?`)) return;
      const t = saveTxn({ accountId: a.id, date: rec.date, num: '', payee: 'Ajustement de rapprochement', memo: '', amount: diff, splits: [{ cat: null, amount: diff, memo: '' }], transfer: null }, null);
      t.status = 'c'; persist(); refreshRegister(false);
    } else if (r === 'later') { UI.rec = null; persist(); refreshRegister(true); toast('Pointage conservé. Clique sur « Rapprocher… » pour reprendre.'); }
    else if (r === 'cancel') {
      if (!confirm('Abandonner le rapprochement et revenir au pointage d’origine ?')) return;
      const init = new Set(rec.initialCleared);
      D.transactions.forEach(t => { if (t.accountId === a.id && t.status !== 'R') t.status = init.has(t.id) ? 'c' : ''; });
      delete a.pendingRec;
      UI.rec = null; persist(); refreshRegister(true);
    }
  };
}

/* ================= Formulaire de saisie (opération ou échéance) ================= */
function mountEntryForm(container, o) {
  const isSched = o.mode === 'schedule';
  const accOpts = (() => { const g = accountGroups(); return [...g.courant, ...g.epargne, ...g.tiers]; })().map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
  container.innerHTML = `<form class="ef" novalidate autocomplete="off">
    <div class="ef-head">
      <div class="ef-tabs"><button type="button" data-kind="debit">Débit</button><button type="button" data-kind="credit">Crédit</button><button type="button" data-kind="transfer">Virement</button></div>
      <span class="ef-title"></span>
      <span class="spacer"></span>
      <button type="button" class="ef-move">Déplacer…</button>
      <button type="button" class="ef-del danger">Supprimer…</button>
      <button type="button" class="icon ef-close" title="Fermer">✕</button>
    </div>
    <div class="ef-grid">
      ${isSched ? `<label class="g-acc">Compte<select name="account">${accOpts}</select></label>` : ''}
      <label class="g-date">${isSched ? 'Prochaine échéance' : 'Date'}<span class="date-row"><input name="date" class="dtxt" inputmode="numeric" placeholder="jj/mm/aaaa" autocomplete="off" title="Saisis le jour et le mois (ex. 0512 ou 5/12) : l’année en cours est ajoutée. Touches + et − : jour suivant / précédent."><button type="button" class="date-pick" tabindex="-1" title="Calendrier">📅</button><input type="date" class="date-hidden" tabindex="-1" aria-hidden="true"></span></label>
      <label class="g-num">N°<input name="num" maxlength="20"></label>
      <label class="g-payee">Bénéficiaire<input name="payee" list="dl-pf-${o.mode}" autocomplete="off"><datalist id="dl-pf-${o.mode}"></datalist></label>
      <label class="g-cat only-cat">Catégorie<span class="cat-row"><input name="cat" list="dl-cats" placeholder="Catégorie : Sous-catégorie"><button type="button" class="ef-split">Ventiler…</button></span></label>
      <label class="g-cat only-xfer">Virement<span class="cat-row"><select name="xdir"><option value="to">vers</option><option value="from">depuis</option></select><select name="xacc"></select></span></label>
      <label class="g-amt">Montant<input name="amount" inputmode="decimal" placeholder="0,00"></label>
      <label class="g-memo">Mémo<input name="memo"></label>
      ${isSched ? `<label class="g-freq">Fréquence<select name="freq">${Object.entries(FREQS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="g-end">Dernière échéance (facultatif)<input type="date" name="end"></label>` : ''}
    </div>
    <div class="ef-msg" aria-live="polite"></div>
    <div class="ef-actions">
      <button type="submit" class="primary">Enregistrer</button>
      <button type="button" class="ef-new" title="Tout effacer sans enregistrer (Échap dans un champ vide)">Annuler</button>
      ${isSched ? '' : '<button type="button" class="ef-mksched" title="Créer une opération périodique à partir de celle-ci">Rendre périodique…</button>'}
    </div>
  </form>`;
  const f = $('form', container);
  const st = { kind: 'debit', splits: null, item: null };
  const msg = t => { $('.ef-msg', f).textContent = t || ''; return null; };
  const curAcc = () => (f.account ? f.account.value : o.accountId);

  function refreshXacc() {
    const cur = curAcc(), v = f.xacc.value;
    f.xacc.innerHTML = sortedAccounts().filter(a => a.id !== cur && (!a.closed || a.id === v)).map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
    if (v) f.xacc.value = v;
  }
  function applyKind() {
    $$('.ef-tabs button', f).forEach(b => b.classList.toggle('on', b.dataset.kind === st.kind));
    f.classList.toggle('k-xfer', st.kind === 'transfer');
    f.classList.toggle('k-credit', st.kind === 'credit');
    const pd = $(`#dl-pf-${o.mode}`, f); if (pd) pd.innerHTML = '';
  }
  function applySplitUI() {
    const n = st.splits ? st.splits.length : 0;
    f.cat.disabled = !!st.splits;
    if (st.splits) f.cat.value = `Ventilée en ${n} lignes`;
    $('.ef-split', f).textContent = st.splits ? 'Ventilation…' : 'Ventiler…';
  }

  function load(item, prefill) {
    st.item = item || null;
    f.date.classList.remove('invalid');
    const pd = $(`#dl-pf-${o.mode}`, f); if (pd) pd.innerHTML = '';
    const src = item || prefill || null;
    st.splits = null; msg('');
    f.reset();
    if (f.account) f.account.value = (src && src.accountId) || o.accountId || mainAccountId();
    refreshXacc();
    if (!src) {
      st.kind = 'debit';
      f.date.value = frDate(isSched ? todayISO() : (UI.lastDate || todayISO()));
      if (isSched) f.freq.value = 'month';
    } else {
      st.kind = src.transfer ? 'transfer' : src.amount > 0 ? 'credit' : 'debit';
      const sign = src.amount < 0 ? -1 : 1;
      f.date.value = frDate(isSched ? (src.nextDate || src.date) : src.date);
      f.num.value = src.num || ''; f.payee.value = src.payee || ''; f.memo.value = src.memo || '';
      f.amount.value = amtInput(Math.abs(src.amount));
      if (src.transfer) { f.xdir.value = src.amount < 0 ? 'to' : 'from'; f.xacc.value = src.transfer.accountId; }
      else if (src.splits && src.splits.length > 1) st.splits = src.splits.map(s => ({ cat: s.cat, xfer: s.xfer, linkId: item ? s.linkId : undefined, memo: s.memo || '', amount: s.amount * sign }));
      else if (src.splits && src.splits[0] && src.splits[0].xfer) st.splits = [{ cat: null, xfer: src.splits[0].xfer, linkId: item ? src.splits[0].linkId : undefined, memo: src.splits[0].memo || '', amount: src.splits[0].amount * sign }];
      else f.cat.value = src.splits && src.splits[0] && src.splits[0].cat ? catPath(src.splits[0].cat) : '';
      if (isSched) { f.freq.value = src.freq || 'month'; f.end.value = src.endDate || ''; }
    }
    applyKind(); applySplitUI();
    $('.ef-title', f).textContent = item
      ? (isSched ? 'Modifier l’échéance' : 'Modifier l’opération' + (item.status === 'R' ? ' (rapprochée)' : ''))
      : (isSched ? 'Nouvelle échéance' : 'Nouvelle opération');
    $('.ef-del', f).hidden = !item;
    $('.ef-move', f).hidden = !item || isSched;
    f.classList.toggle('editing', !!item);
    st.touched = false;
  }
  f.addEventListener('input', () => { st.touched = true; });
  /** Une saisie est en cours et n'est pas enregistrée. */
  function isDirty() {
    if (!st.touched) return false;
    if (st.item) return true;
    return !!(f.payee.value.trim() || f.amount.value.trim() || f.memo.value.trim() || f.num.value.trim() || (f.cat.value.trim() && !st.splits) || st.splits);
  }

  function collect() {
    const accountId = curAcc();
    if (!accountId) return msg('Choisis un compte.');
    const dateISO = parseFrDate(f.date.value);
    if (!dateISO) return msg('Date invalide : saisis-la sous la forme jj/mm/aaaa (ex. 05/12/2026), ou seulement jj/mm.');
    const a = parseAmount(f.amount.value);
    if (a === null) return msg('Montant invalide.');
    const sign = st.kind === 'debit' ? -1 : st.kind === 'credit' ? 1 : (f.xdir.value === 'to' ? -1 : 1);
    const amount = sign * a;
    const base = { accountId, date: dateISO, num: f.num.value.trim(), payee: f.payee.value.trim(), memo: f.memo.value.trim(), amount, splits: [], transfer: null };
    if (st.kind === 'transfer') {
      if (!f.xacc.value || f.xacc.value === accountId) return msg('Choisis le compte du virement.');
      base.transfer = { accountId: f.xacc.value };
    } else if (st.splits) {
      const total = st.splits.reduce((s, x) => s + x.amount, 0);
      if (total !== a) return msg(`La ventilation (${amt(total)}) ne correspond pas au montant (${amt(a)}).`);
      if (st.splits.some(s => s.xfer === accountId)) return msg('Une ligne de ventilation ne peut pas être un virement vers le compte lui-même.');
      base.splits = st.splits.map(s => { const o = { cat: s.xfer ? null : s.cat, memo: s.memo, amount: sign * s.amount }; if (s.xfer) { o.xfer = s.xfer; if (s.linkId) o.linkId = s.linkId; } return o; });
    } else {
      const txt = f.cat.value.trim();
      let c = null;
      const xm = /^\[(.*)\]$/.exec(txt);
      if (xm) {
        // « [Compte] » dans la catégorie = virement, comme dans Money
        const xa = accByName(xm[1]);
        if (!xa || xa.id === accountId) return msg(`Compte « ${xm[1]} » introuvable pour le virement.`);
        base.transfer = { accountId: xa.id };
        return base;
      }
      if (txt) {
        c = findCategory(txt, false);
        if (!c) {
          if (!confirm(`La catégorie « ${txt} » n’existe pas. La créer ?`)) return msg('Catégorie inconnue.');
          c = findCategory(txt, true);
        }
      }
      base.splits = [{ cat: c ? c.id : null, amount, memo: '' }];
    }
    return base;
  }

  f.onsubmit = e => {
    e.preventDefault();
    const base = collect();
    if (!base) return;
    if (isSched) {
      const s = st.item || { id: uid() };
      if (!st.item) D.schedules.push(s);
      Object.assign(s, { accountId: base.accountId, payee: base.payee, memo: base.memo, num: base.num, amount: base.amount, splits: stripLinks(base.splits),
        transfer: base.transfer, freq: f.freq.value, nextDate: base.date, day: Number(base.date.slice(8)), endDate: f.end.value || null, active: true });
      if (s.endDate && s.nextDate > s.endDate) s.active = false;
    } else {
      if (st.item && st.item.status === 'R' && st.item.amount !== base.amount &&
        !confirm('Cette opération est rapprochée : modifier son montant faussera le rapprochement. Continuer ?')) return;
      saveTxn(base, st.item);
      UI.lastDate = base.date;
    }
    persist();
    if (o.onSaved) o.onSaved(base);
    if (!o.keepAfterSave) { REG.selected = null; load(null); if (!isSched) focusDate(); }
  };

  f.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.kind) {
      st.kind = b.dataset.kind; applyKind();
      // Passage en Virement : un bénéficiaire qui n'est pas un compte est retiré
      if (st.kind === 'transfer' && f.payee.value && !accByName(f.payee.value.trim())) f.payee.value = '';
      return;
    }
    if (b.classList.contains('ef-split')) { splitDialog(f, st, () => { st.touched = true; applySplitUI(); }); return; }
    if (b.classList.contains('ef-new')) { if (isSched && o.onClose) { o.onClose(); return; } REG.selected = null; $$('#reg-body tr.sel').forEach(x => x.classList.remove('sel')); load(null); focusDate(); return; }
    if (b.classList.contains('ef-close')) { if (o.onClose) o.onClose(); return; }
    if (b.classList.contains('ef-mksched')) {
      const base = collect();
      if (!base) return;
      scheduleDialog(null, Object.assign(base, { nextDate: addMonthsISO(base.date, 1), freq: 'month' }));
      return;
    }
    if (b.classList.contains('ef-move') && st.item && !isSched) {
      const item = st.item;
      moveTxnDialog(item, () => { if (o.onSaved) o.onSaved(null); load(null); });
      return;
    }
    if (b.classList.contains('ef-del') && st.item) {
      const item = st.item;
      const what = isSched ? `l’opération périodique « ${item.payee || txnCatLabel(item)} »`
        : `${item.transfer ? 'le virement (et sa contrepartie dans l’autre compte)' : 'l’opération'} du ${frDate(item.date)} « ${item.payee || txnCatLabel(item)} » de ${money(item.amount)}`;
      confirmDanger(`Supprimer ${what} ?`).then(ok => {
        if (!ok || st.item !== item) return;
        if (isSched) D.schedules = D.schedules.filter(s => s !== item);
        else deleteTxn(item);
        persist();
        if (o.onSaved) o.onSaved(null);
        load(null);
        toast('Supprimé.');
      });
    }
  };
  f.addEventListener('keydown', e => {
    // Échap : efface le champ en cours ; dans un champ vide, abandonne la saisie (ferme le formulaire sur mobile)
    if (e.key === 'Escape') {
      const el = e.target;
      if (el.matches('input:not([type=checkbox]):not([type=date])') && el.value && !el.disabled) { e.preventDefault(); el.value = ''; el.classList.remove('invalid'); msg(''); return; }
      if (o.onClose && matchMedia('(max-width: 820px)').matches) o.onClose();
      else if (!isSched) { REG.selected = null; $$('#reg-body tr.sel').forEach(x => x.classList.remove('sel')); load(null); focusDate(); }
      return;
    }
    // Ctrl+Tab : champ précédent (comme Maj+Tab), quand le navigateur laisse passer ce raccourci
    if (e.key === 'Tab' && e.ctrlKey) {
      const els = $$('input:not([type=hidden]):not([tabindex="-1"]), select, button:not([tabindex="-1"])', f).filter(x => x.offsetParent && !x.disabled);
      const i = els.indexOf(document.activeElement);
      if (i > 0) { e.preventDefault(); els[i - 1].focus(); }
    }
  });
  // ---- Date : saisie au clavier, année en cours ajoutée d'office, + / − pour changer de jour
  function focusDate() { if (matchMedia('(max-width: 820px)').matches) return; f.date.focus({ preventScroll: true }); f.date.select(); }
  const normDate = () => {
    const iso = parseFrDate(f.date.value);
    if (iso) { f.date.value = frDate(iso); f.date.classList.remove('invalid'); if (/^Date/.test($('.ef-msg', f).textContent)) msg(''); }
    else { f.date.classList.add('invalid'); msg('Date invalide : saisis jj/mm (ex. 0512 ou 5/12) ou jj/mm/aaaa.'); }
    return iso;
  };
  f.date.addEventListener('blur', normDate);
  // Toute frappe remplace la date proposée : le champ est entièrement sélectionné quand on y entre
  f.date.addEventListener('focus', () => { const v = f.date.value; f.date.select(); setTimeout(() => { if (document.activeElement === f.date && f.date.value === v) f.date.select(); }, 0); });
  f.date.addEventListener('mouseup', e => { if (f.date.selectionStart === f.date.selectionEnd && f.date.dataset.sel !== '1') { e.preventDefault(); f.date.select(); f.date.dataset.sel = '1'; } });
  f.date.addEventListener('blur', () => { f.date.dataset.sel = ''; });
  f.date.addEventListener('keydown', e => {
    if (e.key === '+' || e.key === '-' || e.key === 'Add' || e.key === 'Subtract') {
      e.preventDefault();
      const iso = parseFrDate(f.date.value) || todayISO();
      f.date.value = frDate(addDaysISO(iso, e.key === '+' || e.key === 'Add' ? 1 : -1));
    } else if (e.key === 'Enter') normDate();
    else if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !normDate()) { e.preventDefault(); f.date.select(); }
  });
  const dh = $('.date-hidden', f);
  $('.date-pick', f).onclick = () => {
    dh.value = parseFrDate(f.date.value) || todayISO();
    try { dh.showPicker(); } catch (err) { dh.focus(); dh.click(); }
  };
  dh.onchange = () => { if (dh.value) { f.date.value = frDate(dh.value); f.num.focus(); } };
  // ---- Tab complète le bénéficiaire et la catégorie avec la première proposition
  // Bénéficiaire : seules les propositions qui COMMENCENT par le texte saisi
  const pdl = $(`#dl-pf-${o.mode}`, f);
  // En mode Virement, seuls tes comptes sont proposés (un virement va de compte à compte)
  const xferAccounts = () => sortedAccounts().filter(a => !a.closed && a.id !== curAcc()).map(a => a.name);
  const prefixPayees = () => {
    const v = normName(f.payee.value);
    if (st.kind === 'transfer') return xferAccounts().filter(n => !v || normName(n).startsWith(v));
    return v ? PAYEES.filter(x => x.k.startsWith(v)).map(x => x.p) : [];
  };
  const fillPayeeList = () => { pdl.innerHTML = prefixPayees().slice(0, 60).map(p => `<option value="${esc(p)}">`).join(''); };
  f.payee.addEventListener('input', fillPayeeList);
  f.payee.addEventListener('focus', () => { if (st.kind === 'transfer') fillPayeeList(); });
  completeOnTab(f.payee, prefixPayees);
  completeOnTab(f.cat, () => $$('#dl-cats option').map(o => o.value));
  if (f.account) f.account.onchange = refreshXacc;

  // Bénéficiaire connu : reprise de la dernière opération (catégorie, montant…)
  f.payee.addEventListener('change', () => {
    if (st.kind === 'transfer') {
      // Nom d'un compte choisi comme bénéficiaire : il devient le compte du virement
      const xa = accByName(f.payee.value.trim());
      if (xa && xa.id !== curAcc()) { refreshXacc(); f.xacc.value = xa.id; }
      return;
    }
    if (st.item || f.amount.value.trim()) return;
    const p = f.payee.value.trim().toLowerCase();
    if (!p) return;
    const cands = D.transactions.filter(t => (t.payee || '').toLowerCase() === p).sort(byDate);
    if (!cands.length) return;
    const last = cands.filter(t => t.accountId === curAcc()).pop() || cands.pop();
    const date = f.date.value, num = f.num.value, payee = f.payee.value;
    if (last.transfer && last.transfer.accountId === curAcc()) return;
    load(null, last);
    st.touched = true;
    f.date.value = date; f.num.value = num; f.payee.value = payee; f.memo.value = '';
    if (st.splits) $('.ef-split', f).focus();
    else if (st.kind !== 'transfer' && !f.cat.disabled) f.cat.select(); else f.amount.select();
  });

  load(o.item || null, o.prefill || null);
  return { load, form: f, isDirty, save: () => { f.onsubmit({ preventDefault() {} }); return !isDirty(); } };
}

/** Date saisie librement (05/12/2026, 5/12, 0512, 05.12.26…) → AAAA-MM-JJ. Sans année : l’année en cours. */
function parseFrDate(txt) {
  const v = String(txt || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  let parts = v.split(/[^0-9]+/).filter(Boolean);
  if (parts.length === 1) {
    const d = parts[0];
    if (d.length <= 2) parts = [d];
    else if (d.length <= 4) parts = [d.slice(0, d.length - 2), d.slice(-2)];
    else if (d.length === 6) parts = [d.slice(0, 2), d.slice(2, 4), d.slice(4)];
    else if (d.length === 8) parts = [d.slice(0, 2), d.slice(2, 4), d.slice(4)];
    else return null;
  }
  if (!parts.length || parts.length > 3) return null;
  const now = new Date();
  const day = Number(parts[0]), month = parts[1] ? Number(parts[1]) : now.getMonth() + 1;
  let year = parts[2] ? Number(parts[2]) : now.getFullYear();
  if (parts[2] && parts[2].length <= 2) year += year > 60 ? 1900 : 2000;
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
  return isoOf(dt);
}

/** Touche Tab dans un champ à liste de propositions : reprend la première proposition qui correspond. */
function completeOnTab(input, options) {
  input.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey) return;
    const v = normName(input.value);
    if (!v) return;
    const list = options();
    const exact = list.find(o => normName(o) === v);
    if (exact) { input.value = exact; return; }
    const pick = list.find(o => normName(o).startsWith(v))
      || list.find(o => normName(o).split(/\s*:\s*/).some(seg => seg.startsWith(v)))
      || list.find(o => normName(o).includes(v));
    if (pick) input.value = pick;
  });
}

/** Compte principal = le premier compte courant ouvert, dans l'ordre choisi avec « Organiser les comptes ». */
function mainAccountId() {
  const g = accountGroups();
  return ((g.courant[0] || g.epargne[0] || D.accounts.find(a => !a.closed)) || {}).id || '';
}

/* ---- Ventilation ---- */
function splitDialog(f, st, after) {
  const total = parseAmount(f.amount.value);
  let rows = st.splits
    ? st.splits.map(s => ({ cat: splitLabel(s), memo: s.memo || '', amount: s.amount, xfer: s.xfer, linkId: s.linkId }))
    : [{ cat: f.cat.value.trim(), memo: '', amount: total }];
  rows.push({ cat: '', memo: '', amount: null });
  const d = openDialog(`<div class="dlg-form split-dlg">
    <h3>Ventilation de l’opération</h3>
    <p class="muted small">Répartis le montant entre plusieurs catégories. Un montant négatif réduit le total (ex. remise). Pour un virement vers un autre compte, choisis le compte entre crochets, ex. « [Livret A] ».</p>
    <div class="split-rows"></div>
    <button type="button" class="small-btn" data-s="add">+ Ajouter une ligne</button>
    <div class="split-tot"></div>
    <div class="dlg-actions"><button type="button" class="danger" data-s="clear">Supprimer la ventilation</button><span class="spacer"></span>
      <button type="button" data-close>Annuler</button><button type="button" class="primary" data-s="ok">Valider</button></div>
  </div>`, 'wide');
  const box = $('.split-rows', d);
  const sum = () => rows.reduce((s, r) => s + (r.amount || 0), 0);
  function totals() {
    const s = sum(), base = total == null ? s : total;
    $('.split-tot', d).innerHTML = `<span>Montant de l’opération <b>${total == null ? '—' : amt(total)}</b></span><span>Total ventilé <b>${amt(s)}</b></span>
      <span class="${base - s === 0 ? 'ok' : 'ko'}">Reste à ventiler <b>${amt(base - s)}</b></span>`;
  }
  function draw() {
    box.innerHTML = rows.map((r, i) => `<div class="split-row" data-i="${i}">
      <input data-f="cat" list="dl-cats" placeholder="Catégorie : Sous-catégorie" value="${esc(r.cat)}">
      <input data-f="memo" placeholder="Mémo" value="${esc(r.memo)}">
      <input data-f="amount" inputmode="decimal" placeholder="0,00" value="${amtInput(r.amount)}">
      <button type="button" class="icon" data-s="del" title="Supprimer la ligne">✕</button></div>`).join('');
    totals();
  }
  box.addEventListener('input', e => {
    const i = +e.target.closest('.split-row').dataset.i, fld = e.target.dataset.f;
    rows[i][fld] = fld === 'amount' ? parseAmount(e.target.value) : e.target.value;
    totals();
  });
  // Entrer dans un champ : la première lettre tapée remplace la proposition
  // (flèches, Retour arrière, Début/Fin permettent au contraire de la corriger)
  box.addEventListener('focusin', e => {
    const el = e.target;
    if (el.tagName !== 'INPUT') return;
    el.dataset.fresh = '1'; el.select();
  });
  box.addEventListener('keydown', e => {
    const el = e.target;
    if (el.tagName !== 'INPUT' || el.dataset.fresh !== '1') return;
    const len = el.value.length, a = el.selectionStart, b = el.selectionEnd;
    const partial = a !== b && !(a === 0 && b === len);   // l'utilisateur a sélectionné un morceau : on le respecte
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { if (!partial) el.value = ''; el.dataset.fresh = ''; }
    else if (!['Tab', 'Shift', 'Enter', 'Escape'].includes(e.key)) el.dataset.fresh = '';
  });
  // Sélection à la souris d'une partie du texte : la frappe ne remplace que cette partie
  box.addEventListener('mouseup', e => {
    const el = e.target;
    if (el.tagName === 'INPUT' && el.selectionStart !== el.selectionEnd && !(el.selectionStart === 0 && el.selectionEnd === el.value.length)) el.dataset.fresh = '';
  });
  // Flèches haut / bas dans un montant ou un mémo : montant de la ligne du dessus / du dessous
  box.addEventListener('keydown', e => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.altKey || e.ctrlKey) return;
    const el = e.target;
    if (el.dataset.f !== 'amount' && el.dataset.f !== 'memo') return;
    const amts = $$('.split-row input[data-f=amount]', box);
    const i = +el.closest('.split-row').dataset.i + (e.key === 'ArrowDown' ? 1 : -1);
    if (i < 0 || i >= amts.length) return;
    e.preventDefault();
    amts[i].focus();
  });
  // Tab dans une catégorie : complète avec la première proposition
  box.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.shiftKey || e.target.dataset.f !== 'cat') return;
    const el = e.target, v = normName(el.value);
    if (!v) return;
    const list = $$('#dl-cats option').map(o => o.value);
    const pick = list.find(o => normName(o) === v) || list.find(o => normName(o).startsWith(v))
      || list.find(o => normName(o).split(/\s*:\s*/).some(seg => seg.startsWith(v))) || list.find(o => normName(o).includes(v));
    if (pick && pick !== el.value) { el.value = pick; el.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  box.addEventListener('focusin', e => {
    // Ligne vide : propose automatiquement le reste à ventiler
    if (e.target.dataset.f !== 'amount') return;
    const i = +e.target.closest('.split-row').dataset.i;
    if (rows[i].amount == null && total != null) {
      const rest = total - sum();
      if (rest) { rows[i].amount = rest; e.target.value = amtInput(rest); e.target.select(); totals(); }
    }
  });
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    const s = b.dataset.s;
    if (s === 'add') { rows.push({ cat: '', memo: '', amount: null }); draw(); $$('.split-row input[data-f=cat]', d).pop().focus(); }
    if (s === 'del') { rows.splice(+b.closest('.split-row').dataset.i, 1); if (!rows.length) rows.push({ cat: '', memo: '', amount: null }); draw(); }
    if (s === 'clear') { st.splits = null; f.cat.value = ''; after(); d.close(); }
    if (s === 'ok') {
      const used = rows.filter(r => r.cat.trim() || r.memo.trim() || r.amount != null);
      if (!used.length) { st.splits = null; f.cat.value = ''; after(); d.close(); return; }
      if (used.some(r => r.amount == null)) { alert('Chaque ligne doit avoir un montant.'); return; }
      const out = [];
      const curId = f.account ? f.account.value : UI.accountId;
      for (const r of used) {
        let c = null;
        const xm = /^\[(.*)\]$/.exec(r.cat.trim());
        if (xm) {
          const xa = accByName(xm[1]);
          if (!xa) { alert(`Compte « ${xm[1]} » introuvable.`); return; }
          if (xa.id === curId) { alert('Une ligne ne peut pas être un virement vers le compte lui-même.'); return; }
          const o = { cat: null, xfer: xa.id, memo: r.memo.trim(), amount: r.amount };
          if (r.linkId && r.xfer === xa.id) o.linkId = r.linkId;
          out.push(o);
          continue;
        }
        if (r.cat.trim()) {
          c = findCategory(r.cat, false);
          if (!c) { if (!confirm(`La catégorie « ${r.cat.trim()} » n’existe pas. La créer ?`)) return; c = findCategory(r.cat, true); }
        }
        out.push({ cat: c ? c.id : null, memo: r.memo.trim(), amount: r.amount });
      }
      const s2 = out.reduce((s, r) => s + r.amount, 0);
      if (total == null) f.amount.value = amtInput(s2);
      else if (s2 !== total) {
        if (!confirm(`Le total ventilé (${amt(s2)}) diffère du montant de l’opération (${amt(total)}).\nRemplacer le montant de l’opération par ${amt(s2)} ?`)) return;
        f.amount.value = amtInput(s2);
      }
      if (out.length === 1 && !out[0].xfer) { st.splits = null; after(); f.cat.value = out[0].cat ? catPath(out[0].cat) : ''; }
      else { st.splits = out; after(); }
      refreshLists();
      d.close();
    }
  });
  draw();
  setTimeout(() => { const i = $$('.split-row input[data-f=cat]', d)[0]; if (i) i.focus(); }, 50);
}

/* ================= Échéancier ================= */
function scheduleDialog(s, prefill) {
  const d = openDialog('<div class="dlg-entry"></div>', 'wide');
  mountEntryForm($('.dlg-entry', d), {
    mode: 'schedule', item: s, prefill, keepAfterSave: true,
    onSaved: () => { d.close(); render(); toast(s ? 'Échéance modifiée.' : 'Échéance créée.'); },
    onClose: () => d.close(),
  });
}

/** Saisie d'une échéance avec possibilité d'ajuster (montant variable, date…). */
function postScheduleDialog(s) {
  const d = openDialog('<div class="dlg-entry"></div>', 'wide');
  const base = scheduleBase(s);
  mountEntryForm($('.dlg-entry', d), {
    mode: 'txn', accountId: s.accountId, prefill: base, keepAfterSave: true,
    onSaved: () => { advanceSchedule(s); persist(); d.close(); render(); toast('Opération saisie.'); },
    onClose: () => d.close(),
  });
  $('.ef-title', d).textContent = 'Saisir l’échéance — ' + (acc(s.accountId) || {}).name;
  $('.ef-mksched', d).hidden = true;
}

function viewSchedules(m) {
  const td = todayISO();
  const list = [...D.schedules].sort((a, b) => (a.active === false) - (b.active === false) || a.nextDate.localeCompare(b.nextDate));
  const due = dueSchedules();
  m.innerHTML = `<div class="page">
    <div class="home-head"><div><h2>Opérations périodiques</h2><p class="muted small">Les échéances arrivées à date sont signalées. « Saisir » crée l’opération (modifiable avant validation) et passe à l’échéance suivante.</p></div>
      <div class="row-btns">${due.length ? `<button data-a="all">Tout saisir (${due.length})</button>` : ''}<button class="primary" data-a="new" ${D.accounts.length ? '' : 'disabled'}>+ Nouvelle échéance</button></div></div>
    ${due.length ? (() => {
      const eff = new Map();
      const addE = (id, v) => { if (id) eff.set(id, (eff.get(id) || 0) + v); };
      for (const x of due) {
        addE(x.accountId, x.amount);
        if (x.transfer) addE(x.transfer.accountId, -x.amount);
        for (const sp of x.splits || []) if (sp.xfer) addE(sp.xfer, -sp.amount);
      }
      const rows = sortedAccounts().filter(a => eff.get(a.id));
      const tot = rows.filter(a => !a.excluded).reduce((t, a) => t + eff.get(a.id), 0);
      return `<div class="card due-sum"><div class="ds-main"><div class="muted small">${due.length} opération(s) en attente de saisie</div>
        <div class="big ${tot < 0 ? 'neg' : 'pos'}">${money(tot)}</div><div class="muted small">effet total sur tes comptes (virements internes compensés)</div></div>
        <div class="ds-acc">${rows.map(a => `<div><span>${esc(a.name)}</span><b class="${eff.get(a.id) < 0 ? 'neg' : 'pos'}">${money(eff.get(a.id))}</b></div>`).join('')}</div></div>`;
    })() : ''}
    ${list.length ? `<div class="card table-card"><table class="list sched-tbl"><thead><tr><th>Prochaine</th><th>Compte</th><th>Bénéficiaire</th><th>Catégorie</th><th class="num">Montant</th><th>Fréquence</th><th></th></tr></thead><tbody>
    ${list.map(s => {
      const off = s.active === false;
      const isDue = !off && s.nextDate <= td;
      return `<tr data-id="${s.id}" class="${off ? 'off' : ''} ${isDue ? 'due' : ''}">
        <td data-l="Prochaine">${off ? 'Terminée' : frDate(s.nextDate)}${isDue ? ' <span class="tag warn">à saisir</span>' : ''}</td>
        <td data-l="Compte">${esc((acc(s.accountId) || {}).name || '?')}</td>
        <td data-l="Bénéficiaire">${esc(s.payee)}${s.memo ? `<div class="memo">${esc(s.memo)}</div>` : ''}</td>
        <td data-l="Catégorie">${esc(txnCatLabel(s))}</td>
        <td data-l="Montant" class="num ${s.amount < 0 ? 'neg' : 'pos'}">${money(s.amount)}</td>
        <td data-l="Fréquence">${FREQS[s.freq] || ''}${s.endDate ? `<div class="memo">jusqu’au ${frDate(s.endDate)}</div>` : ''}</td>
        <td class="acts">${off ? '' : '<button data-a="post" class="small-btn primary">Saisir…</button><button data-a="skip" class="small-btn">Passer</button>'}<button data-a="edit" class="small-btn">Modifier</button></td>
      </tr>`;
    }).join('')}</tbody></table></div>` : `<div class="card empty"><p>Aucune opération périodique. Crée-en une avec « Nouvelle échéance », ou depuis une opération existante avec le bouton « Rendre périodique… ».</p></div>`}
  </div>`;
  m.onclick = e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const s = b.closest('tr') && sched(b.closest('tr').dataset.id);
    const a = b.dataset.a;
    if (a === 'new') scheduleDialog(null, null);
    if (a === 'edit') scheduleDialog(s, null);
    if (a === 'post') postScheduleDialog(s);
    if (a === 'skip') { if (!confirm(`Passer l’échéance du ${frDate(s.nextDate)} sans la saisir ?`)) return; advanceSchedule(s); persist(); render(); }
    if (a === 'all') {
      if (!confirm(`Saisir les ${due.length} échéances arrivées à date, telles quelles ?`)) return;
      let n = 0;
      for (const s2 of D.schedules) {
        let guard = 0;
        while (s2.active !== false && s2.nextDate <= todayISO() && guard++ < 400) { postSchedule(s2); n++; }
      }
      persist(); render(); toast(`${n} opération(s) saisie(s).`);
    }
  };
}

/* ================= Catégories ================= */
function catUsage() {
  const u = {};
  const add = list => list.forEach(x => (x.splits || []).forEach(s => { if (s.cat) u[s.cat] = (u[s.cat] || 0) + 1; }));
  add(D.transactions); add(D.schedules);
  return u;
}

function viewCategories(m) {
  const u = catUsage();
  const cats = sortedCategories();
  m.innerHTML = `<div class="page">
    <div class="home-head"><div><h2>Catégories</h2><p class="muted small">Deux niveaux : catégorie et sous-catégorie. Le nombre indique les opérations qui l’utilisent.</p></div>
      <div class="row-btns"><button data-a="clean">Supprimer les inutilisées</button><button class="primary" data-a="new">+ Nouvelle catégorie</button></div></div>
    <div class="cat-search"><input type="search" id="cat-search" placeholder="Rechercher une catégorie ou sous-catégorie…" value="${esc(UI.catSearch || '')}"></div>
    <div class="card cat-list">${cats.map(c => `<div class="cat-item ${c.parentId ? 'sub' : 'parent'}" data-id="${c.id}" data-parent="${c.parentId || ''}">
      <a class="cat-name" href="#/categorie/${c.id}" title="Voir les opérations">${esc(c.name)}</a><span class="muted small">${u[c.id] || ''}</span>
      <span class="acts">${c.parentId ? '' : '<button data-a="sub" class="small-btn" title="Ajouter une sous-catégorie">+ Sous-cat.</button>'}<button data-a="ren" class="small-btn">Renommer</button><button data-a="move" class="small-btn">Déplacer</button><button data-a="del" class="small-btn danger">Supprimer</button></span>
    </div>`).join('')}<p class="muted small pad" id="cat-none" hidden>Aucune catégorie ne correspond.</p></div></div>`;
  const filter = () => {
    const q = normName(UI.catSearch || '');
    const items = $$('.cat-item', m);
    const hit = new Set();
    for (const el of items) {
      const c = cat(el.dataset.id);
      if (!q || normName(c.name).includes(q)) { hit.add(c.id); if (c.parentId) hit.add(c.parentId); }
    }
    // Une catégorie principale trouvée affiche aussi ses sous-catégories
    if (q) for (const el of items) { const pid = el.dataset.parent; if (pid && hit.has(pid) && normName(cat(pid).name).includes(q)) hit.add(el.dataset.id); }
    items.forEach(el => { el.hidden = !hit.has(el.dataset.id); });
    $('#cat-none').hidden = hit.size > 0;
  };
  const cs = $('#cat-search');
  cs.oninput = () => { UI.catSearch = cs.value; filter(); };
  filter();
  if (!matchMedia('(max-width: 820px)').matches) cs.focus();
  m.onclick = e => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    const c = b.closest('[data-id]') && cat(b.closest('[data-id]').dataset.id);
    if (a === 'new') {
      const n = prompt('Nom de la nouvelle catégorie (ou « Catégorie : Sous-catégorie ») :');
      if (n && n.trim()) { findCategory(n, true); persist(); render(); }
    }
    if (a === 'sub') {
      const n = prompt(`Nouvelle sous-catégorie de « ${c.name} » :`);
      if (n && n.trim()) { findCategory(c.name + ' : ' + n.replace(/:/g, '-'), true); persist(); render(); }
    }
    if (a === 'ren') {
      const n = prompt('Nouveau nom :', c.name);
      if (!n || !n.trim()) return;
      if (D.categories.some(x => x !== c && (x.parentId || null) === (c.parentId || null) && x.name.toLowerCase() === n.trim().toLowerCase())) { alert('Ce nom existe déjà à ce niveau.'); return; }
      c.name = n.trim().replace(/:/g, '-'); persist(); render();
    }
    if (a === 'move') moveCategoryDialog(c);
    if (a === 'del') deleteCategoryDialog(c, u);
    if (a === 'clean') {
      const unused = D.categories.filter(x => !u[x.id] && !D.categories.some(ch => ch.parentId === x.id && u[ch.id]));
      if (!unused.length) { toast('Aucune catégorie inutilisée.'); return; }
      if (!confirm(`Supprimer ${unused.length} catégorie(s) jamais utilisée(s) ?`)) return;
      const ids = new Set(unused.map(x => x.id));
      D.categories = D.categories.filter(x => !ids.has(x.id));
      persist(); render();
    }
  };
}

/* ---- Détail d'une catégorie : toutes ses opérations, tous comptes confondus ---- */
function viewCatDetail(m, c) {
  const ids = new Set([c.id, ...D.categories.filter(x => x.parentId === c.id).map(x => x.id)]);
  const lines = [];
  for (const t of D.transactions) for (const sp of t.splits || []) if (sp.cat && ids.has(sp.cat) && sp.amount !== 0) lines.push({ t, sp });
  lines.sort((a, b) => byDate(b.t, a.t));
  const years = [...new Set(lines.map(l => l.t.date.slice(0, 4)))].sort().reverse();
  const P = UI.catPeriod || 'all';
  const usedAcc = [...new Set(lines.map(l => l.t.accountId))].map(acc).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  m.innerHTML = `<div class="page">
    <div class="home-head"><div>${backBtn()}<a href="#/categories" class="small">← Toutes les catégories</a><h2>${esc(catPath(c.id))}</h2>
      ${ids.size > 1 ? `<p class="muted small">Y compris ses ${ids.size - 1} sous-catégorie(s).</p>` : ''}</div>
      <div class="row-btns">
        <select id="cd-period"><option value="all">Toutes les dates</option><option value="12m">12 derniers mois</option>${years.map(y => `<option value="${y}">${y}</option>`).join('')}</select>
        <select id="cd-acc"><option value="">Tous les comptes</option>${usedAcc.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>
      </div></div>
    <div id="cd-sum"></div>
    <div class="card table-card"><table class="list cd-tbl"><thead><tr><th>Date</th><th>Compte</th><th>Bénéficiaire</th>${ids.size > 1 ? '<th>Sous-catégorie</th>' : ''}<th class="num">Montant</th></tr></thead><tbody id="cd-body"></tbody></table></div>
  </div>`;
  $('#cd-period').value = years.includes(P) || P === '12m' ? P : 'all';
  $('#cd-acc').value = UI.catAcc && usedAcc.some(a => a.id === UI.catAcc) ? UI.catAcc : '';
  const draw = () => {
    const per = $('#cd-period').value, ac = $('#cd-acc').value;
    const from = per === '12m' ? addMonthsISO(todayISO(), -12) : null;
    const shown = lines.filter(({ t }) => (per === 'all' || (per === '12m' ? t.date >= from : t.date.startsWith(per))) && (!ac || t.accountId === ac));
    const total = shown.reduce((s, l) => s + l.sp.amount, 0);
    const bySub = {};
    if (ids.size > 1) shown.forEach(l => { bySub[l.sp.cat] = (bySub[l.sp.cat] || 0) + l.sp.amount; });
    $('#cd-sum').innerHTML = `<div class="card cd-sum"><div><div class="muted small">${shown.length} opération(s)</div><div class="big ${total < 0 ? 'neg' : 'pos'}">${money(total)}</div></div>
      ${ids.size > 1 ? `<div class="cd-subs">${Object.entries(bySub).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([k, v]) => `<div><span>${esc(k === c.id ? '(sans sous-catégorie)' : cat(k).name)}</span><b class="${v < 0 ? 'neg' : 'pos'}">${money(v)}</b></div>`).join('')}</div>` : ''}</div>`;
    $('#cd-body').innerHTML = shown.slice(0, 3000).map(({ t, sp }) => `<tr data-id="${t.id}" class="clickable">
      <td data-l="Date">${frDate(t.date)}</td><td data-l="Compte">${esc((acc(t.accountId) || {}).name || '?')}</td>
      <td data-l="Bénéficiaire">${esc(t.payee)}${sp.memo || t.memo ? `<div class="memo">${esc(sp.memo || t.memo)}</div>` : ''}${t.splits.length > 1 ? '<div class="memo">(ligne d’une opération ventilée)</div>' : ''}</td>
      ${ids.size > 1 ? `<td data-l="Sous-catégorie">${sp.cat === c.id ? '' : esc(cat(sp.cat).name)}</td>` : ''}
      <td data-l="Montant" class="num ${sp.amount < 0 ? 'neg' : 'pos'}">${money(sp.amount)}</td></tr>`).join('') +
      (shown.length > 3000 ? `<tr><td colspan="5" class="muted small">Seules les 3 000 opérations les plus récentes sont affichées : choisis une année pour voir les autres.</td></tr>` : '') +
      (!shown.length ? '<tr><td colspan="5" class="muted">Aucune opération.</td></tr>' : '');
  };
  $('#cd-period').onchange = e => { UI.catPeriod = e.target.value; draw(); };
  $('#cd-acc').onchange = e => { UI.catAcc = e.target.value; draw(); };
  $('#cd-body').onclick = e => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const t = txn(tr.dataset.id);
    openTxnInRegister(t);
  };
  m.onclick = backClick;
  draw();
}

function catOptions(excludeId) {
  return sortedCategories().filter(c => c.id !== excludeId && c.parentId !== excludeId)
    .map(c => `<option value="${c.id}">${c.parentId ? '\u00a0\u00a0\u00a0' : ''}${esc(c.name)}</option>`).join('');
}

function moveCategoryDialog(c) {
  const hasChildren = D.categories.some(x => x.parentId === c.id);
  if (hasChildren) { alert('Une catégorie qui a des sous-catégories ne peut pas devenir elle-même une sous-catégorie.'); return; }
  const parents = D.categories.filter(x => !x.parentId && x.id !== c.id).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const d = openDialog(`<form method="dialog" class="dlg-form"><h3>Déplacer « ${esc(c.name)} »</h3>
    <label>Nouvelle catégorie parente<select name="p"><option value="">(aucune — catégorie principale)</option>${parents.map(p => `<option value="${p.id}" ${p.id === c.parentId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button><button class="primary">Déplacer</button></div></form>`);
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const p = $('select', d).value || null;
    if (D.categories.some(x => x !== c && (x.parentId || null) === p && x.name.toLowerCase() === c.name.toLowerCase())) { alert('Une catégorie de ce nom existe déjà à cet endroit.'); return; }
    c.parentId = p; persist(); d.close(); render();
  };
}

function deleteCategoryDialog(c, u) {
  const children = D.categories.filter(x => x.parentId === c.id);
  if (children.length) { alert('Supprime ou déplace d’abord ses sous-catégories.'); return; }
  if (!u[c.id]) {
    if (!confirm(`Supprimer la catégorie « ${catPath(c.id)} » ?`)) return;
    D.categories = D.categories.filter(x => x !== c); persist(); render(); return;
  }
  const d = openDialog(`<form method="dialog" class="dlg-form"><h3>Supprimer « ${esc(catPath(c.id))} »</h3>
    <p>${u[c.id]} opération(s) utilisent cette catégorie. Par quelle catégorie la remplacer ?</p>
    <label>Remplacer par<select name="r"><option value="">(sans catégorie)</option>${catOptions(c.id)}</select></label>
    <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button><button class="danger">Supprimer et remplacer</button></div></form>`);
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const r = $('select', d).value || null;
    [...D.transactions, ...D.schedules].forEach(t => (t.splits || []).forEach(s => { if (s.cat === c.id) s.cat = r; }));
    D.categories = D.categories.filter(x => x !== c);
    persist(); d.close(); render();
  };
}

/* ================= Aide : comment ça marche ================= */
function viewHelp(m) {
  const lb = lastBackupAt(), lbKind = lb && lb === (typeof AutoSave !== 'undefined' && AutoSave.last) ? ' (automatique)' : lb ? ' (téléchargée)' : '';
  m.innerHTML = `<div class="page help">
    <div><h2>Comment ça marche ?</h2>
      <p class="lead">Cap Comptes fonctionne comme Money : <b>l’application et tes données sont chez toi</b>, sur ton PC et sur ton téléphone. Deux services gratuits l’accompagnent : <b>GitHub</b> livre l’application, <b>Dropbox</b> transporte une copie <b>chiffrée</b> de tes comptes d’un appareil à l’autre.</p></div>

    <div class="card"><h3>Le schéma en une image</h3>
      <div class="help-schema">
        <div class="hs-box gh"><div class="hs-ico">📦</div><b>GitHub</b><span>Le « magasin » qui fournit l’application (le programme).</span><span class="hs-tag">Aucune donnée personnelle</span></div>
        <div class="hs-arrow"><span>livre l’application<br>(et ses mises à jour)</span>➜</div>
        <div class="hs-box dev"><div class="hs-ico">💻 📱</div><b>Ton PC et ton téléphone</b><span>L’application tourne dans le navigateur. <b>Tes comptes y sont enregistrés</b>, comme le fichier .mny de Money.</span><span class="hs-tag ok">Tes données, en clair, chez toi</span></div>
        <div class="hs-arrow"><span>copie chiffrée<br>dans les 2 sens</span>⇄</div>
        <div class="hs-box db"><div class="hs-ico">🔒</div><b>Dropbox</b><span>La « boîte aux lettres » qui fait passer tes comptes du PC au téléphone et inversement.</span><span class="hs-tag">Un fichier chiffré, illisible sans ton mot de passe</span></div>
      </div></div>

    <div class="card"><h3>Où sont mes données ?</h3>
      <table class="list help-tbl"><thead><tr><th>Endroit</th><th>Ce qui s’y trouve</th><th>Qui peut le lire ?</th></tr></thead><tbody>
        <tr><td data-l="Endroit"><b>Ton PC</b> (dans le navigateur, rattaché à l’adresse de l’application)</td><td data-l="Contenu">Tous tes comptes et opérations</td><td data-l="Lisible par">Toute personne qui utilise ta session Windows</td></tr>
        <tr><td data-l="Endroit"><b>Ton téléphone</b> (idem)</td><td data-l="Contenu">Une copie identique, tenue à jour par la synchronisation</td><td data-l="Lisible par">Toute personne qui a ton téléphone déverrouillé</td></tr>
        <tr><td data-l="Endroit"><b>Dropbox</b> (dossier « Applications »)</td><td data-l="Contenu">Un seul fichier <code>cap-comptes.ccx</code>, chiffré</td><td data-l="Lisible par">Personne sans ton mot de passe de synchronisation, ni Dropbox, ni GitHub, ni Claude</td></tr>
        <tr><td data-l="Endroit"><b>Tes sauvegardes</b> (fichiers <code>cap-comptes-sauvegarde-…</code>, et <code>cap-comptes-auto-…</code> dans le dossier de sauvegarde automatique du PC)</td><td data-l="Contenu">Une copie complète à une date donnée</td><td data-l="Lisible par">Personne sans ton mot de passe de synchronisation : les fichiers <code>.ccx</code> sont <b>chiffrés</b> (les anciens <code>.json</code> ne l’étaient pas)</td></tr>
        <tr><td data-l="Endroit"><b>GitHub</b></td><td data-l="Contenu">Uniquement le programme (le même pour tout le monde)</td><td data-l="Lisible par">Tout le monde, mais il ne contient <b>rien</b> de personnel</td></tr>
      </tbody></table></div>

    <div class="card"><h3>Le niveau de sécurité</h3>
      <ul class="help-list">
        <li><b>Pas de serveur intermédiaire.</b> Aucun service ne reçoit tes comptes en clair : ni GitHub, ni Dropbox, ni Anthropic (Claude), ni moi. Les échanges passent en HTTPS.</li>
        <li><b>Chiffrement fort sur Dropbox.</b> AES-256-GCM (le standard des banques), avec une clé tirée de ton mot de passe par 600 000 calculs PBKDF2. Ce réglage suit les recommandations actuelles et rend chaque essai de mot de passe très coûteux pour un pirate.</li>
        <li><b>Accès Dropbox limité.</b> L’application ne voit que son propre dossier, jamais le reste de ton Dropbox. Tu peux lui retirer l’accès à tout moment dans les réglages Dropbox (« Applications connectées »).</li>
        <li><b>Le point faible, ce sont les appareils.</b> Sur le PC et le téléphone, les données ne sont pas chiffrées, comme dans Money. Leur protection repose sur le mot de passe de ta session Windows et sur le verrouillage de ton téléphone.</li>
        <li><b>La solidité dépend de ton mot de passe de synchronisation.</b> Préfère une phrase de 4 ou 5 mots (ex. : « cheval-bleu-marche-lentement »). <b>S’il est perdu, le fichier Dropbox est illisible</b>, mais tes données restent sur tes appareils et dans tes sauvegardes.</li>
      </ul>
      <p class="small"><b>Conseils :</b> active la <b>validation en deux étapes</b> sur tes comptes GitHub et Dropbox, garde un code de verrouillage sur ton téléphone, et range tes fichiers de sauvegarde en lieu sûr.</p></div>

    <div class="card"><h3>Que se passe-t-il si… ?</h3>
      <dl class="help-faq">
        <dt>Je saisis une opération sur le téléphone</dt><dd>Elle est envoyée chiffrée sur Dropbox quelques secondes après. Le PC la récupère à sa prochaine ouverture, ou dès que tu reviens dessus.</dd>
        <dt>Je n’ai pas de réseau</dt><dd>L’application fonctionne normalement. Le badge en haut indique « Hors ligne », et l’envoi se fait au retour du réseau.</dd>
        <dt>J’ai modifié sur les deux appareils sans réseau</dt><dd>L’application te demande quelle version garder. L’autre est gardée en copie de secours sur l’appareil.</dd>
        <dt>Je perds ou je change de téléphone</dt><dd>Sur le nouveau : ouvre l’application, « Connecter Dropbox », saisis ton mot de passe, et tes comptes reviennent. Pour l’ancien, retire-lui l’accès dans Dropbox (« Applications connectées »).</dd>
        <dt>GitHub ou Dropbox disparaissent un jour</dt><dd>Tes données restent sur tes appareils et dans tes sauvegardes. L’application installée continue de fonctionner hors ligne. On pourra la déplacer chez un autre hébergeur sans rien perdre.</dd>
        <dt>Je vide les données de navigation du navigateur</dt><dd>Les comptes de cet appareil sont effacés. Il suffit de reconnecter Dropbox, ou de restaurer une sauvegarde. Pour éviter que le navigateur fasse le ménage tout seul, installe l’application (menu du navigateur → « Installer »).</dd>
      </dl></div>

    <div class="card"><h3>Sur cet appareil, maintenant</h3>
      <p class="small">Synchronisation : <b>${Sync.ready ? 'active' : 'non activée'}</b> · Dernière sauvegarde : <b>${lb ? new Date(lb).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'jamais'}</b>${lbKind} · Stockage : <b id="help-persist">…</b><br>
      ${D.accounts.length} comptes, ${D.transactions.length} opérations · Version ${APP_VERSION} de l’application</p>
      <a class="btn" href="#/outils">Ouvrir « Import et sauvegarde »</a></div>
  </div>`;
  if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(p => { const e = $('#help-persist'); if (e) e.textContent = p ? 'protégé' : 'non protégé (installe l’application)'; });
  else $('#help-persist').textContent = 'inconnu';
}

/* ================= Import / sauvegarde ================= */
function viewTools(m) {
  const lb = D.settings.lastBackup;
  m.innerHTML = `<div class="page">
    ${Sync.cardHTML()}
    ${AutoSave.cardHTML()}
    ${Lock.cardHTML()}
    <div class="card"><h3>Importer depuis Microsoft Money (QIF)</h3>
      <p class="small">Dans Money 2005 : <b>Fichier → Exporter</b>, choisis le format <b>QIF</b>, puis exporte chaque compte. Sélectionne ensuite ici un ou plusieurs fichiers.</p>
      <p class="small muted">Les virements entre comptes sont reliés automatiquement. Une opération déjà présente n’est pas importée deux fois.</p>
      <input type="file" id="qif-file" accept=".qif,.QIF,text/plain" multiple>
      <div id="qif-preview"></div></div>
    <div class="card" id="undo-import-card" hidden><h3>Annuler le dernier import</h3>
      <p class="small">Revient exactement à l’état d’avant le dernier import (<span id="undo-import-date"></span>). Pratique pour recommencer un import avec d’autres réglages.</p>
      <button class="danger" data-a="undo-import">Annuler le dernier import</button></div>
    <div class="card"><h3>Sauvegarde</h3>
      <p class="small">Tes données sont enregistrées uniquement sur cet appareil. Télécharge régulièrement une sauvegarde et range-la en lieu sûr (clé USB, OneDrive…).</p>
      <p class="small ${Sync.canEncryptBackup() ? '' : 'neg'}">${Sync.canEncryptBackup() ? '🔒 Les sauvegardes sont <b>chiffrées</b> avec ton mot de passe de synchronisation : il sera demandé pour les restaurer sur un autre appareil.' : 'Les sauvegardes ne sont <b>pas chiffrées</b> : configure la synchronisation pour qu’elles le soient.'}</p>
      <p class="small muted">Dernière sauvegarde téléchargée : ${lb ? new Date(lb).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'jamais'}</p>
      <div class="row-btns"><button class="primary" data-a="backup">Télécharger une sauvegarde</button>
      <label class="btn">Restaurer une sauvegarde…<input type="file" id="restore-file" accept=".json,.ccx,application/json" hidden></label></div></div>
    <div class="card"><h3>Exporter un compte (Excel / CSV)</h3>
      <div class="row-btns"><select id="csv-acc">${D.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select><button data-a="csv" ${D.accounts.length ? '' : 'disabled'}>Exporter</button></div></div>
    <div class="card"><h3>Informations</h3>
      <p class="small">${D.accounts.length} compte(s), ${D.transactions.length} opération(s), ${D.categories.length} catégorie(s), ${D.schedules.length} échéance(s).</p>
      <p class="small" id="persist-info"></p>
      <button class="danger small-btn" data-a="wipe">Effacer toutes les données…</button></div>
  </div>`;
  if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(p => {
    const el = $('#persist-info');
    if (el) el.textContent = p ? 'Stockage protégé : le navigateur ne supprimera pas tes données.' : 'Stockage non protégé : installe l’application pour que le navigateur conserve tes données à coup sûr.';
  });
  IDB.get('avant-import').then(prev => {
    const card = $('#undo-import-card');
    if (!prev || !card) return;
    card.hidden = false;
    $('#undo-import-date').textContent = 'import du ' + new Date(D.settings.lastImport || prev.updatedAt).toLocaleString('fr-FR');
  });
  $('#qif-file').onchange = e => prepareImport([...e.target.files]);
  $('#restore-file').onchange = e => restoreBackup(e.target.files[0]);
  Lock.bindCard();
  m.onclick = e => {
    if (Sync.onCardClick(e)) return;
    if (AutoSave.onCardClick(e)) return;
    if (Lock.onCardClick(e)) return;
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'backup') exportBackup();
    if (b.dataset.a === 'csv') exportCSV(acc($('#csv-acc').value));
    if (b.dataset.a === 'undo-import') {
      IDB.get('avant-import').then(async prev => {
        if (!prev) return;
        if (!confirm('Revenir à l’état d’avant le dernier import ? Les saisies faites depuis cet import seront perdues.')) return;
        D = prev; await persist(); await IDB.set('avant-import', null);
        toast('Import annulé.'); render();
      });
    }
    if (b.dataset.a === 'wipe') {
      if (!confirm('Effacer TOUTES les données de cet appareil ? Pense à faire une sauvegarde avant.')) return;
      if (prompt('Pour confirmer, tape EFFACER') !== 'EFFACER') return;
      D = emptyData(); persist(); go('#/');
    }
  };
}

/** Date de la dernière sauvegarde : téléchargée, ou automatique dans le dossier du PC. */
function lastBackupAt() {
  const a = D.settings.lastBackup, b = typeof AutoSave !== 'undefined' ? AutoSave.last : null;
  return !a ? b : !b ? a : (a > b ? a : b);
}

/** Contenu d'un fichier de sauvegarde : chiffré avec le mot de passe de synchronisation si possible. */
async function backupPayload() {
  const enc = await Sync.backupEncrypt(D);
  return enc ? { text: enc, ext: 'ccx', enc: true } : { text: JSON.stringify(D), ext: 'json', enc: false };
}
async function exportBackup() {
  D.settings.lastBackup = new Date().toISOString();
  persist();
  const n = new Date(), hm = `${String(n.getHours()).padStart(2, '0')}h${String(n.getMinutes()).padStart(2, '0')}`;
  const b = await backupPayload();
  download(`cap-comptes-sauvegarde-${todayISO()}_${hm}.${b.ext}`, b.text, 'application/octet-stream');
  toast(b.enc ? 'Sauvegarde chiffrée téléchargée.' : 'Sauvegarde téléchargée (non chiffrée : la synchronisation n’est pas configurée sur cet appareil).');
  render();
}
function askBackupPw(err) {
  return new Promise(resolve => {
    const d = openDialog(`<form method="dialog" class="dlg-form"><h3>Sauvegarde chiffrée</h3>
      <p class="small">Cette sauvegarde est protégée par le <b>mot de passe de synchronisation</b> en vigueur au moment où elle a été faite.</p>
      <label>Mot de passe<input type="password" name="pw" autocomplete="current-password" required autofocus></label>
      <p class="ef-msg">${esc(err || '')}</p>
      <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button><button type="submit" class="primary">Déchiffrer</button></div></form>`);
    let v = null;
    $('form', d).onsubmit = () => { v = $('form', d).pw.value; };
    d.addEventListener('close', () => resolve(v));
  });
}

async function restoreBackup(file) {
  if (!file) return;
  try {
    let data = JSON.parse(await file.text());
    if (Sync.isEncrypted(data)) {
      data = await Sync.backupDecrypt(data, askBackupPw);
      if (!data) return;
    }
    if (data.app !== 'cap-comptes' || !Array.isArray(data.transactions)) throw new Error('Ce fichier n’est pas une sauvegarde Cap Comptes.');
    if (!confirm(`Remplacer les données actuelles par cette sauvegarde (${data.accounts.length} comptes, ${data.transactions.length} opérations, du ${new Date(data.updatedAt).toLocaleString('fr-FR')}) ?`)) return;
    await IDB.set('avant-restauration', clone(D));
    D = migrate(data);
    await persist();
    toast('Sauvegarde restaurée.');
    go('#/');
  } catch (e) { alert('Restauration impossible : ' + e.message); }
}

function exportCSV(a, onlyUnrec) {
  if (!a) return;
  if (onlyUnrec) return exportUnrecCSV(a);
  const list = D.transactions.filter(t => t.accountId === a.id).sort(byDate);
  let bal = a.opening || 0;
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const n = c => (c / 100).toFixed(2).replace('.', ',');
  const lines = [['Date', 'N°', 'Bénéficiaire', 'Catégorie', 'Mémo', 'Débit', 'Crédit', 'Solde', 'Pointage'].join(';')];
  lines.push([frDate(a.openingDate), '', 'Solde initial', '', '', '', '', n(bal), ''].map(q).join(';'));
  for (const t of list) {
    bal += t.amount;
    const catTxt = t.splits && t.splits.length > 1 ? t.splits.map(s => `${splitLabel(s) || '(sans)'} = ${n(Math.abs(s.amount))}`).join(' | ') : txnCatLabel(t);
    lines.push([frDate(t.date), t.num, t.payee, catTxt, t.memo, t.amount < 0 ? n(-t.amount) : '', t.amount > 0 ? n(t.amount) : '', n(bal), t.status === 'R' ? 'R' : t.status === 'c' ? 'P' : ''].map(q).join(';'));
  }
  download(`${a.name.replace(/[^\w\-éèàêç ]/gi, '_')}-${todayISO()}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
}

/** Liste des opérations non rapprochées d'un compte, avec leur total (pour pointer un relevé de carte, etc.). */
function exportUnrecCSV(a) {
  const list = D.transactions.filter(t => t.accountId === a.id && t.status !== 'R').sort(byDate);
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const n = c => (c / 100).toFixed(2).replace('.', ',');
  const lines = [['Date', 'N°', 'Bénéficiaire', 'Catégorie', 'Mémo', 'Débit', 'Crédit', 'Montant', 'Pointée'].join(';')];
  let tot = 0;
  for (const t of list) {
    tot += t.amount;
    const catTxt = t.splits && t.splits.length > 1 ? t.splits.map(s => `${splitLabel(s) || '(sans)'} = ${n(s.amount)}`).join(' | ') : txnCatLabel(t);
    lines.push([frDate(t.date), t.num, t.payee, catTxt, t.memo, t.amount < 0 ? n(-t.amount) : '', t.amount >= 0 ? n(t.amount) : '', n(t.amount), t.status === 'c' ? 'oui' : ''].map(q).join(';'));
  }
  lines.push(['', '', `Total (${list.length} opérations)`, '', '', '', '', n(tot), ''].map(q).join(';'));
  download(`${a.name.replace(/[^\w\-éèàêç ]/gi, '_')}-non-rapprochees-${todayISO()}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
}

/* ---- Import QIF ---- */
async function prepareImport(files) {
  const items = [];
  for (const file of files) {
    const text = QIF.decode(await file.arrayBuffer());
    const sections = QIF.parse(text);
    sections.forEach((sec, i) => {
      const name = sec.name || file.name.replace(/\.qif$/i, '') + (sections.length > 1 ? ` ${i + 1}` : '');
      const f0 = sec.records[0], m0 = f0 && /^\[(.*)\]$/.exec((f0.cat || '').trim());
      items.push({ file: file.name, sec, name, cand: m0 ? m0[1].trim() : '', payee0: f0 ? f0.payee || '' : '', type: QIF.accountType(sec.type), order: QIF.detectOrder(sec.records.map(r => r.date)) });
    });
  }
  // La 1re opération d'un export Money est le solde d'ouverture, avec le nom du compte lui-même entre crochets.
  // Ce n'en est pas un si ce nom est celui d'un autre fichier de l'import (vrai virement).
  items.forEach(it => {
    const unique = it.cand && !items.some(o => o !== it && normName(o.cand) === normName(it.cand));
    if (it.cand && (OPENING_RE.test(it.payee0) || !it.payee0 || unique)) { it.moneyName = it.cand; it.name = stripMoneySuffix(it.cand); }
  });
  const box = $('#qif-preview');
  if (!items.length) { box.innerHTML = '<p class="notice warn">Aucune opération trouvée dans ce fichier.</p>'; return; }
  box.innerHTML = items.map((it, i) => {
    const dates = it.sec.records.map(r => QIF.parseDate(r.date, it.order)).filter(Boolean).sort();
    const existing = accByName(it.name);
    if (it.type === 'invest') return `<div class="imp-item"><b>${esc(it.name)}</b> — compte de placement : non pris en charge pour l’instant, ignoré.</div>`;
    return `<div class="imp-item" data-i="${i}">
      <div><b>${esc(it.file)}</b>${it.moneyName ? ` → compte Money « <b>${esc(it.moneyName)}</b> »` : ''} — ${it.sec.records.length} opérations${dates.length ? `, du ${frDate(dates[0])} au ${frDate(dates[dates.length - 1])}` : ''}</div>
      ${dates.length && dates[0] < '2002-01-01' ? `<div class="small muted">${dates[dates.length - 1] < '2002-01-01' ? 'Compte entièrement antérieur à l’euro' : 'Historique antérieur à 2002'} : si Money affiche ce compte en francs (F ou FRF), coche la conversion ci-dessous.</div>` : ''}
      <div class="imp-grid">
        <label>Importer dans<select data-f="target"><option value="new">Nouveau compte…</option>${D.accounts.map(a => `<option value="${a.id}" ${existing === a ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label data-newonly ${existing ? 'hidden' : ''}>Nom du nouveau compte<input data-f="name" value="${esc(it.name)}"></label>
        <label data-newonly ${existing ? 'hidden' : ''}>Type<select data-f="type">${Object.entries(ACC_TYPES).map(([k, v]) => `<option value="${k}" ${k === it.type ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" data-f="frf"> Montants en francs : convertir en euros (÷ 6,55957)</label>
        <label class="check" data-newonly ${existing ? 'hidden' : ''}><input type="checkbox" data-f="excl"> Compte d’un tiers (hors total)</label>
        <label>Format des dates<select data-f="order"><option value="dmy" ${it.order === 'dmy' ? 'selected' : ''}>jour/mois/année</option><option value="mdy" ${it.order === 'mdy' ? 'selected' : ''}>mois/jour/année</option></select></label>
      </div></div>`;
  }).join('') + `<div class="row-btns"><button class="primary" id="do-import">Importer</button></div><div id="imp-result"></div>`;
  box.onchange = e => {
    if (e.target.dataset.f !== 'target') return;
    $$('[data-newonly]', e.target.closest('.imp-item')).forEach(el => { el.hidden = e.target.value !== 'new'; });
  };
  $('#do-import').onclick = async () => {
    const stats = { added: 0, dup: 0, errors: 0, newAccounts: [], placeholders: [], splitXfers: 0, notes: [] };
    await IDB.set('avant-import', clone(D));
    const jobs = [];
    for (const el of $$('.imp-item[data-i]', box)) {
      const it = items[+el.dataset.i];
      const g = f => $(`[data-f=${f}]`, el).value;
      const chk = f => $(`[data-f=${f}]`, el).checked;
      let target;
      if (g('target') === 'new') {
        const name = g('name').trim() || it.name;
        target = accByName(name);
        if (!target) { target = { id: uid(), name, type: g('type'), opening: 0, openingDate: null, closed: false, excluded: chk('excl'), order: nextOrder() }; target.group = defaultGroup(target); D.accounts.push(target); stats.newAccounts.push(name); }
        else if (chk('excl')) target.excluded = true;
      } else target = acc(g('target'));
      if (it.moneyName && normName(it.moneyName) !== normName(target.name)) target.qifName = it.moneyName;
      if (chk('frf')) target.frf = true;
      jobs.push([it, target, g('order'), chk('frf')]);
    }
    for (const [it, target, order, frf] of jobs) importSection(it.sec, target, order, stats, frf, it.moneyName);
    const ph = stats.placeholders.filter(n => { const a = accByName(n); return a && !jobs.some(j => j[1] === a); });
    D.settings.lastImport = new Date().toISOString();
    await persist();
    render();
    // Le rendu a remplacé la page : on réaffiche le résultat
    $('#qif-preview').innerHTML = `<div class="notice ok"><b>Import terminé.</b> ${stats.added} opération(s) importée(s)${stats.dup ? `, ${stats.dup} déjà présente(s) ignorée(s) ou rapprochée(s) avec un virement existant` : ''}${stats.errors ? `, ${stats.errors} ligne(s) illisible(s)` : ''}.
      ${stats.newAccounts.length ? `<br>Comptes créés : ${stats.newAccounts.map(esc).join(', ')}.` : ''}
      ${ph.length ? `</div><div class="notice warn"><b>Comptes créés uniquement à partir de virements</b> (ils n’étaient pas dans les fichiers importés) : ${ph.map(esc).join(', ')}.<br>
        Leur solde n’est pas fiable. Si ce sont des comptes à toi (par exemple des comptes clos dans Money), exporte-les aussi depuis Money et importe-les ; sinon, marque-les comme clos (bouton ⚙ du compte).` : ''}
      ${stats.notes.map(n => '<br>' + esc(n)).join('')}
      <br>Vérifie les soldes de chaque compte par rapport à Money.</div>`;
  };
}

const OPENING_RE = /^(opening balance|solde (d['’] ?)?ouverture|solde initial|solde de d[ée]part)/i;

const FRF = 6.55957;
function importSection(sec, target, order, stats, frf, moneyName) {
  const conv = v => (v === null || !frf ? v : Math.round(v / FRF));
  // Opérations déjà présentes dans le compte cible (pour éviter les doublons et relier les virements)
  const keyOf = (date, amount, xAcc, payee) => xAcc ? `${date}|${amount}|x:${xAcc}` : `${date}|${amount}|p:${String(payee || '').trim().toLowerCase()}`;
  const pool = new Map();
  for (const t of D.transactions) {
    if (t.accountId !== target.id) continue;
    const k = keyOf(t.date, t.amount, t.transfer && t.transfer.accountId, t.payee);
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(t);
  }
  // Cherche une contrepartie de virement déjà présente (tolérance d'arrondi de 2 centimes francs/euros)
  const takeXfer = (date, amount, xId) => {
    for (const d of [0, 1, -1, 2, -2]) {
      const f = pool.get(keyOf(date, amount + d, xId));
      if (f && f.length) return f.shift();
    }
    return null;
  };
  let first = true;
  for (const r of sec.records) {
    const date = QIF.parseDate(r.date, order);
    const raw = parseAmount(r.amount);
    if (!date || raw === null) { stats.errors++; continue; }
    let amount = conv(raw);
    const L = (r.cat || '').trim();
    const xm = /^\[(.*)\]$/.exec(L);
    const selfRef = xm && [target.name, target.qifName, moneyName].some(n => n && baseName(n) === baseName(xm[1]));
    if (first && (OPENING_RE.test(r.payee || '') || selfRef)) {
      first = false;
      if (!target.opening) { target.opening = amount; target.openingDate = date; }
      else stats.notes.push(`Solde d’ouverture de « ${target.name} » déjà défini : celui du fichier (${money(amount)}) est ignoré.`);
      continue;
    }
    first = false;
    const status = QIF.status(r.status);
    let xAcc = null;
    if (xm && !(r.splits && r.splits.length)) {
      const nm = xm[1].trim();
      if (!selfRef) {
        xAcc = accByName(nm);
        if (!xAcc) { xAcc = { id: uid(), name: nm, type: 'courant', opening: 0, openingDate: null, closed: false, order: nextOrder() }; xAcc.group = defaultGroup(xAcc); D.accounts.push(xAcc); stats.newAccounts.push(nm); stats.placeholders.push(nm); }
      }
    }
    // Compte en francs : Money enregistre les virements vers un compte en euros directement en euros
    if (frf && xAcc && !xAcc.frf) amount = raw;
    let t0 = null;
    if (xAcc) t0 = takeXfer(date, amount, xAcc.id);
    else { const f0 = pool.get(keyOf(date, amount, null, r.payee)); if (f0 && f0.length) t0 = f0.shift(); }
    if (t0) {
      const t = t0;
      if (t.transfer) { if (status) t.status = status; if (!t.num && r.num) t.num = r.num; if (!t.memo && r.memo) t.memo = r.memo; }
      stats.dup++;
      continue;
    }
    const base = { accountId: target.id, date, num: r.num || '', payee: r.payee || '', memo: r.memo || '', amount, splits: [], transfer: null };
    if (xAcc) base.transfer = { accountId: xAcc.id };
    else if (r.splits && r.splits.length) {
      const strays = [];
      base.splits = r.splits.map(s => {
        const sc = (s.cat || '').trim();
        const sx = /^\[(.*)\]$/.exec(sc);
        const rawS = parseAmount(s.amount) || 0;
        if (sx && ![target.name, target.qifName, moneyName].some(n => n && baseName(n) === baseName(sx[1]))) {
          let xa = accByName(sx[1]);
          if (!xa) { xa = { id: uid(), name: sx[1].trim(), type: 'courant', opening: 0, openingDate: null, closed: false, order: nextOrder() }; xa.group = defaultGroup(xa); D.accounts.push(xa); stats.newAccounts.push(xa.name); stats.placeholders.push(xa.name); }
          const sp = { cat: null, xfer: xa.id, memo: s.memo || '', amount: frf && !xa.frf ? rawS : conv(rawS) };
          // L'autre compte, importé avant, a déjà créé sa contrepartie ici : on la reprend au lieu de la doubler
          const stray = takeXfer(date, sp.amount, xa.id);
          if (stray && !stray.transfer.split) { sp.linkId = stray.transfer.linkId; strays.push(stray.id); stats.dup++; }
          return sp;
        }
        const c = sc ? findCategory(sc, true) : null;
        return { cat: c ? c.id : null, memo: s.memo || '', amount: conv(rawS) };
      });
      if (strays.length) removeTxns(strays);
      const diff = amount - base.splits.reduce((s, x) => s + x.amount, 0);
      if (diff && frf && Math.abs(diff) <= base.splits.length) {
        // Écart d'arrondi de la conversion : reporté sur la plus grosse ligne
        base.splits.reduce((m, x) => (Math.abs(x.amount) > Math.abs(m.amount) ? x : m)).amount += diff;
      } else if (diff) base.splits.push({ cat: null, memo: 'Écart à l’import', amount: diff });
    } else {
      const c = L && !xm && L !== '--Split--' ? findCategory(L, true) : null;
      base.splits = [{ cat: c ? c.id : null, amount, memo: '' }];
    }
    const t = saveTxn(base, null);
    t.status = status;
    stats.added++;
  }
}

/* ---- Saisie en cours non enregistrée : on prévient avant de la perdre ---- */
function entryDirty() { return UI.view === 'register' && REG.form && $('#entry') && REG.form.form.isConnected && REG.form.isDirty(); }
function unsavedDialog() {
  return new Promise(resolve => {
    const d = openDialog(`<div class="dlg-form"><h3>Saisie non enregistrée</h3>
      <p>L’opération en cours de saisie n’a pas été enregistrée.</p>
      <div class="dlg-actions"><button type="button" class="danger" data-u="drop">Abandonner la saisie</button><span class="spacer"></span>
        <button type="button" data-u="keep" autofocus>Continuer la saisie</button><button type="button" class="primary" data-u="save">Enregistrer</button></div></div>`);
    let r = 'keep';
    d.addEventListener('click', e => { const b = e.target.closest('[data-u]'); if (b) { r = b.dataset.u; d.close(); } });
    d.addEventListener('close', () => resolve(r));
  });
}
function guardUnsavedEntry() {
  document.addEventListener('click', e => {
    if (!entryDirty()) return;
    const el = e.target;
    if (el.closest('#entry') || el.closest('dialog')) return;
    const row = el.closest('#reg-body tr[data-id]');
    const hit = el.closest('a[href], .back-btn, .ctx-menu button') || (row && !UI.rec && !el.closest('[data-act=status]') ? row : null);
    if (!hit) return;
    e.preventDefault(); e.stopPropagation();
    unsavedDialog().then(r => {
      if (r === 'keep') { const x = $('#entry input[name=amount]'); if (x) x.focus(); return; }
      if (r === 'save' && !REG.form.save()) return;
      if (r === 'drop') REG.form.load(null);
      el.click();
    });
  }, true);
  window.addEventListener('beforeunload', e => { if (entryDirty()) { e.preventDefault(); e.returnValue = ''; } });
}

/* ================= Démarrage ================= */
async function start() {
  await loadData();
  const syncFresh = await Sync.init();
  AutoSave.init();
  await Lock.gate();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  $('#app-version').textContent = APP_VERSION;
  $('#menu-btn').onclick = () => document.body.classList.toggle('nav-open');
  $('#scrim').onclick = () => document.body.classList.remove('nav-open');
  $('#add-account').onclick = () => { document.body.classList.remove('nav-open'); accountDialog(null); };
  $('#org-accounts').onclick = () => { document.body.classList.remove('nav-open'); organizeDialog(); };
  window.addEventListener('hashchange', e => { UI.prevHash = new URL(e.oldURL).hash || '#/'; route(); });
  document.addEventListener('click', e => { if (!e.target.closest('.ctx-menu')) closeCtxMenu(); });
  window.addEventListener('blur', closeCtxMenu);
  guardUnsavedEntry();
  route();
  Sync.afterStart(syncFresh);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
