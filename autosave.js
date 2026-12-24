/* Cap Comptes — sauvegarde automatique dans un dossier du PC (Chrome / Edge sur ordinateur).
   Le dossier est choisi une fois ; l'autorisation est mémorisée par le navigateur.
   Un fichier par jour (cap-comptes-auto-AAAA-MM-JJ.json), réécrit à chaque modification
   et à la fermeture ; les 30 derniers jours sont conservés. */
const AutoSave = (() => {
  const OK = typeof window.showDirectoryPicker === 'function';
  const KEEP = 30;
  const PATTERN = /^cap-comptes-auto-\d{4}-\d\d-\d\d\.json$/;
  let st = {};
  let timer = null, busy = false, again = false, needPerm = false;

  async function perm(ask) {
    if (!st.dir) return false;
    const o = { mode: 'readwrite' };
    let p = await st.dir.queryPermission(o);
    if (p !== 'granted' && ask) p = await st.dir.requestPermission(o);
    needPerm = p !== 'granted';
    return !needPerm;
  }

  async function save(force) {
    if (!st.dir || typeof D === 'undefined') return;
    if (!force && st.savedFor === D.updatedAt) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      if (!(await perm(false))) return;
      const name = `cap-comptes-auto-${todayISO()}.json`;
      const savedFor = D.updatedAt;
      const fh = await st.dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(D));
      await w.close();
      st.last = new Date().toISOString(); st.savedFor = savedFor; st.file = name; st.err = '';
      await IDB.set('autosave', st);
      prune();
    } catch (e) {
      st.err = e.message || String(e);
    } finally {
      busy = false; paint();
      if (again) { again = false; save(); }
    }
  }

  async function prune() {
    try {
      const names = [];
      for await (const [n, h] of st.dir.entries()) if (h.kind === 'file' && PATTERN.test(n)) names.push(n);
      names.sort();
      for (const n of names.slice(0, Math.max(0, names.length - KEEP))) await st.dir.removeEntry(n);
    } catch (e) { /* sans gravité */ }
  }

  function changed() {
    if (!st.dir) return;
    clearTimeout(timer);
    timer = setTimeout(save, 15000);
  }

  async function choose() {
    let dir;
    try { dir = await window.showDirectoryPicker({ id: 'cap-autosave', mode: 'readwrite', startIn: 'documents' }); }
    catch (e) { return; } // fenêtre fermée sans choix
    st = { dir, folder: dir.name };
    needPerm = false;
    await IDB.set('autosave', st);
    await save(true);
    toast(st.err ? 'Sauvegarde impossible : ' + st.err : `Sauvegarde automatique activée dans « ${dir.name} ».`);
    render();
  }

  async function allow() {
    if (await perm(true)) { await save(true); toast('Sauvegarde automatique réactivée.'); }
    paint(); if (location.hash.startsWith('#/outils')) render();
  }

  async function off() {
    st = {}; needPerm = false;
    await IDB.set('autosave', null);
    paint(); render();
  }

  const fmt = iso => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

  function cardHTML() {
    const head = '<div class="card" id="autosave-card"><h3>Sauvegarde automatique dans un dossier</h3>';
    if (!OK) return head + '<p class="small muted">Disponible sur le PC, avec Chrome ou Edge. Sur ce téléphone, tes données sont protégées par la synchronisation Dropbox.</p></div>';
    if (!st.dir) return head + `<p class="small">Cap Comptes enregistre une copie de tes données dans un dossier de ton PC (par exemple dans OneDrive) à chaque modification et à la fermeture. Un fichier par jour, les 30 derniers jours sont conservés.</p>
      <button class="primary" data-as="choose">Choisir le dossier…</button></div>`;
    return head + `<p class="small">Dossier : <b>${esc(st.folder || st.dir.name)}</b></p>
      <p class="small ${needPerm || st.err ? 'neg' : 'muted'}">${needPerm ? 'Le navigateur demande de réautoriser l’accès au dossier.'
        : st.err ? 'Dernière tentative échouée : ' + esc(st.err)
        : st.last ? `Dernière sauvegarde automatique : ${fmt(st.last)} (${esc(st.file)})` : 'Pas encore de sauvegarde.'}</p>
      <div class="row-btns">${needPerm ? '<button class="primary" data-as="allow">Autoriser l’accès</button>' : '<button data-as="now">Sauvegarder maintenant</button>'}
      <button data-as="choose">Changer de dossier…</button><button class="danger" data-as="off">Désactiver</button></div></div>`;
  }

  function onCardClick(e) {
    const b = e.target.closest('[data-as]');
    if (!b) return false;
    const a = b.dataset.as;
    if (a === 'choose') choose();
    if (a === 'allow') allow();
    if (a === 'now') save(true).then(() => { toast(st.err ? 'Sauvegarde impossible : ' + st.err : 'Sauvegarde enregistrée dans le dossier.'); render(); });
    if (a === 'off') off();
    return true;
  }

  function paint() {
    const pill = document.getElementById('autosave-pill');
    if (pill) pill.hidden = !(st.dir && needPerm);
  }

  async function init() {
    if (!OK) return;
    st = (await IDB.get('autosave')) || {};
    const pill = document.getElementById('autosave-pill');
    if (pill) pill.onclick = allow;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });
    window.addEventListener('pagehide', () => save());
    if (st.dir) { await perm(false); paint(); save(); }
  }

  return { init, changed, save, cardHTML, onCardClick, get last() { return st.last || null; } };
})();
