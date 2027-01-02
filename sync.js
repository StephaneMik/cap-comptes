/* Cap Comptes — synchronisation chiffrée entre appareils via Dropbox.
 *
 * - Les données sont chiffrées sur l'appareil (AES-256-GCM, clé tirée du mot de passe par PBKDF2-SHA256)
 *   avant d'être envoyées : Dropbox ne stocke qu'un fichier illisible sans le mot de passe.
 * - L'application n'a accès qu'à son propre dossier « Applications/<nom de l'appli> » dans Dropbox.
 * - Connexion OAuth 2 « PKCE » : aucun secret dans le code ; le jeton reste sur l'appareil.
 */
const Sync = (() => {
  const APP_KEY = '84a71gw0mymtn4g';  // clé de l'application Dropbox (App key) — publique par nature
  const FILE = '/cap-comptes.ccx';    // fichier dans le dossier de l'application
  const ITER = 600000;                // itérations PBKDF2
  const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
  const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';

  let st = null;                      // { refresh, access, exp, key, salt, iter, rev, dirty, seq, lastSync, account }
  let status = 'off', detail = '';
  let timer = null, running = null, again = false;

  /* ---------- utilitaires ---------- */
  const b64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const b64url = buf => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const save = () => IDB.set('sync', st);
  const ready = () => !!(APP_KEY && st && st.refresh && st.key);
  const fmtTime = iso => iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  class AuthError extends Error {}

  /* ---------- chiffrement ---------- */
  async function deriveKey(pw, salt, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter || ITER, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function gzip(bytes, compress) {
    const S = compress ? window.CompressionStream : window.DecompressionStream;
    if (!S) return null;
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new S('gzip'))).arrayBuffer());
  }
  async function encrypt(data) {
    let bytes = new TextEncoder().encode(JSON.stringify(data)), gz = false;
    const z = await gzip(bytes, true);
    if (z) { bytes = z; gz = true; }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, st.key, bytes);
    return JSON.stringify({ app: 'cap-comptes-sync', fmt: 1, kdf: 'PBKDF2-SHA256', iter: st.iter || ITER, salt: st.salt, iv: b64(iv), gz, data: b64(ct) });
  }
  function parseFile(text) {
    let f;
    try { f = JSON.parse(text); } catch (e) { f = null; }
    if (!f || f.app !== 'cap-comptes-sync') throw new Error('Le fichier Dropbox n’est pas un fichier de synchronisation Cap Comptes.');
    return f;
  }
  async function decrypt(f, key) {
    let bytes;
    try { bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) }, key, unb64(f.data))); }
    catch (e) { throw new Error('BADPW'); }
    if (f.gz) {
      bytes = await gzip(bytes, false);
      if (!bytes) throw new Error('Ce navigateur est trop ancien pour lire le fichier de synchronisation.');
    }
    const d = JSON.parse(new TextDecoder().decode(bytes));
    if (d.app !== 'cap-comptes' || !Array.isArray(d.transactions)) throw new Error('Contenu de synchronisation invalide.');
    return d;
  }

  /* ---------- connexion Dropbox (OAuth 2 PKCE) ---------- */
  async function connect() {
    const v = b64url(crypto.getRandomValues(new Uint8Array(48)));
    const c = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
    const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
    localStorage.setItem('cc-pkce', JSON.stringify({ v, state, hash: location.hash || '#/outils' }));
    location.href = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({
      client_id: APP_KEY, response_type: 'code', code_challenge: c, code_challenge_method: 'S256',
      token_access_type: 'offline', redirect_uri: REDIRECT, state,
    });
  }
  /** Retour de Dropbox après connexion : échange du code contre les jetons. */
  async function handleRedirect() {
    const q = new URLSearchParams(location.search);
    if (!q.has('code') && !q.has('error')) return false;
    const saved = JSON.parse(localStorage.getItem('cc-pkce') || 'null');
    localStorage.removeItem('cc-pkce');
    history.replaceState(null, '', REDIRECT + ((saved && saved.hash) || '#/outils'));
    if (q.has('error')) { toast('Connexion à Dropbox annulée.'); return false; }
    if (!saved || saved.state !== q.get('state')) { alert('Réponse de Dropbox inattendue. Recommence la connexion.'); return false; }
    const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({
      code: q.get('code'), grant_type: 'authorization_code', code_verifier: saved.v, client_id: APP_KEY, redirect_uri: REDIRECT }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.refresh_token) { alert('Connexion à Dropbox impossible : ' + (j.error_description || r.status)); return false; }
    st = { refresh: j.refresh_token, access: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000,
      key: null, salt: null, iter: ITER, rev: null, dirty: false, seq: 0, lastSync: null, account: null };
    await save();
    return true;
  }
  async function token() {
    if (st.access && Date.now() < st.exp) return st.access;
    const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: st.refresh, client_id: APP_KEY }) });
    if (r.status === 400 || r.status === 401) throw new AuthError('Autorisation Dropbox expirée ou retirée.');
    if (!r.ok) throw new Error('Dropbox ' + r.status);
    const j = await r.json();
    st.access = j.access_token; st.exp = Date.now() + (j.expires_in - 120) * 1000;
    await save();
    return st.access;
  }
  async function api(url, opt = {}, retry = true) {
    const t = await token();
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
    if (r.status === 401) { if (retry) { st.exp = 0; return api(url, opt, false); } throw new AuthError('Autorisation Dropbox refusée.'); }
    return r;
  }
  async function meta() {
    const r = await api('https://api.dropboxapi.com/2/files/get_metadata', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: FILE }) });
    if (r.status === 409) {
      const j = await r.json().catch(() => ({}));
      if (/not_found/.test(j.error_summary || '')) return null;
      throw new Error('Dropbox : ' + (j.error_summary || 'erreur 409'));
    }
    if (!r.ok) throw new Error('Dropbox ' + r.status);
    return r.json();
  }
  async function download() {
    const r = await api('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { 'Dropbox-API-Arg': JSON.stringify({ path: FILE }) } });
    if (!r.ok) throw new Error('Téléchargement Dropbox impossible (' + r.status + ').');
    let rev = null;
    try { rev = JSON.parse(r.headers.get('Dropbox-API-Result')).rev; } catch (e) { /* rev lue ensuite */ }
    return { text: await r.text(), rev };
  }
  async function upload(text, rev) {
    const mode = rev ? { '.tag': 'update', update: rev } : { '.tag': 'add' };
    const r = await api('https://content.dropboxapi.com/2/files/upload', { method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path: FILE, mode, autorename: false, mute: true, strict_conflict: true }) },
      body: new Blob([text]) });
    if (r.status === 409) return { conflict: true };
    if (!r.ok) throw new Error('Envoi vers Dropbox impossible (' + r.status + ').');
    return r.json();
  }
  async function fetchAccount() {
    try {
      const r = await api('https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST' });
      if (r.ok) { const j = await r.json(); st.account = (j.name && j.name.display_name) || j.email || null; await save(); }
    } catch (e) { /* facultatif */ }
  }

  /* ---------- synchronisation ---------- */
  function setStatus(s, d = '') { status = s; detail = d; paint(); }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(() => syncNow(), ms); }

  /** Appelé à chaque enregistrement local. */
  function changed() {
    if (!ready()) return;
    st.seq = (st.seq || 0) + 1; st.dirty = true; save();
    if (status !== 'busy') setStatus('pending');
    schedule(3000);
  }

  async function applyRemote(remote, rev) {
    await IDB.set('avant-synchro', clone(D));
    D = migrate(remote);
    await persist(true);
    st.rev = rev; st.dirty = false;
    await save();
    UI.rec = null;
    render();
  }
  async function push(rev) {
    const seq = st.seq;
    const r = await upload(await encrypt(D), rev);
    if (r.conflict) { again = true; return false; }   // modifié ailleurs entre-temps : on recommence
    st.rev = r.rev;
    st.dirty = st.seq !== seq;                        // modifié pendant l'envoi ?
    await save();
    return true;
  }

  async function run() {
    if (!navigator.onLine) { setStatus('offline'); return; }
    setStatus('busy');
    const m = await meta();
    if (!m) await push(null);                                   // fichier absent : on le (re)crée
    else if (m.rev === st.rev) { if (st.dirty) await push(m.rev); }
    else {
      const dl = await download();
      const remote = await decrypt(parseFile(dl.text), st.key);
      const rev = dl.rev || m.rev;
      if (!st.dirty) await applyRemote(remote, rev);
      else if ((await conflictDialog(remote)) === 'local') await push(rev);
      else await applyRemote(remote, rev);
    }
    st.lastSync = new Date().toISOString();
    await save();
    setStatus(st.dirty ? 'pending' : 'ok');
  }

  async function syncNow() {
    if (!ready()) { paint(); return; }
    if (running) { again = true; return running; }
    clearTimeout(timer);
    running = run().catch(e => {
      if (e instanceof AuthError) setStatus('auth', e.message);
      else if (e.message === 'BADPW') setStatus('error', 'Le mot de passe de synchronisation ne correspond plus (changé sur un autre appareil ?). Déconnecte puis reconnecte cet appareil.');
      else if (e instanceof TypeError || !navigator.onLine) setStatus('offline');
      else setStatus('error', e.message);
    });
    await running;
    running = null;
    if (again) { again = false; schedule(500); }
  }

  /* ---------- dialogues ---------- */
  function conflictDialog(remote) {
    return new Promise(resolve => {
      const info = d => `${d.accounts.length} comptes, ${d.transactions.length} opérations<br><span class="muted small">dernière modification : ${fmtTime(d.updatedAt)}</span>`;
      const dlg = openDialog(`<div class="dlg-form"><h3>Modifications des deux côtés</h3>
        <p>Les comptes ont été modifiés <b>sur un autre appareil</b> et <b>sur celui-ci</b> depuis la dernière synchronisation. Quelle version garder ?</p>
        <div class="sync-choice"><button type="button" data-c="remote"><b>Version Dropbox</b><span>${info(remote)}</span></button>
        <button type="button" data-c="local"><b>Version de cet appareil</b><span>${info(D)}</span></button></div>
        <p class="muted small">L’autre version est conservée en copie de secours sur cet appareil.</p></div>`);
      let choice = null;
      dlg.addEventListener('cancel', e => e.preventDefault());
      dlg.onclick = e => { const b = e.target.closest('[data-c]'); if (b) { choice = b.dataset.c; dlg.close(); } };
      dlg.addEventListener('close', async () => {
        if (choice === 'local') await IDB.set('conflit-dropbox', remote);
        resolve(choice || 'remote');
      });
    });
  }
  function passwordDialog(isNew, errMsg) {
    return new Promise(resolve => {
      const dlg = openDialog(`<form method="dialog" class="dlg-form">
        <h3>${isNew ? 'Choisis ton mot de passe de synchronisation' : 'Mot de passe de synchronisation'}</h3>
        ${isNew ? `<p class="small">Il chiffre tes comptes avant leur envoi sur Dropbox. Il te sera demandé <b>une seule fois sur chaque appareil</b> (téléphone, autre PC).</p>
          <p class="notice warn small">Note-le en lieu sûr : <b>sans lui, le fichier Dropbox est illisible</b>, y compris pour moi. Tes données restent malgré tout sur tes appareils et dans tes sauvegardes.</p>`
        : '<p class="small">Saisis le mot de passe choisi lors de la mise en place de la synchronisation sur ton premier appareil.</p>'}
        <label>Mot de passe<input type="password" name="p1" autocomplete="new-password" required minlength="${isNew ? 8 : 1}"></label>
        ${isNew ? '<label>Confirme le mot de passe<input type="password" name="p2" autocomplete="new-password" required></label>' : ''}
        <label class="check"><input type="checkbox" name="show"> Afficher</label>
        <div class="ef-msg">${errMsg ? esc(errMsg) : ''}</div>
        <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button><button class="primary">Valider</button></div></form>`);
      const f = $('form', dlg);
      let val = null;
      f.show.onchange = () => $$('input[type=password],input[data-pw]', f).forEach(i => { i.dataset.pw = 1; i.type = f.show.checked ? 'text' : 'password'; });
      f.onsubmit = e => {
        e.preventDefault();
        const p = f.p1.value;
        if (isNew && p.length < 8) { $('.ef-msg', f).textContent = 'Au moins 8 caractères.'; return; }
        if (isNew && p !== f.p2.value) { $('.ef-msg', f).textContent = 'Les deux mots de passe sont différents.'; return; }
        val = p; dlg.close();
      };
      dlg.addEventListener('close', () => resolve(val));
      setTimeout(() => f.p1.focus(), 0);
    });
  }
  function choiceDialog(remote) {
    return new Promise(resolve => {
      const dlg = openDialog(`<div class="dlg-form"><h3>Des données existent déjà sur cet appareil</h3>
        <p>Dropbox contient : <b>${remote.accounts.length} comptes, ${remote.transactions.length} opérations</b> (modifiées le ${fmtTime(remote.updatedAt)}).<br>
        Cet appareil contient : <b>${D.accounts.length} comptes, ${D.transactions.length} opérations</b>.</p>
        <div class="sync-choice"><button type="button" data-c="remote"><b>Utiliser les données Dropbox</b><span>Cas habituel pour un nouvel appareil (téléphone). Les données actuelles de cet appareil sont gardées en copie de secours.</span></button>
        <button type="button" data-c="local"><b>Garder les données de cet appareil</b><span>Elles remplaceront celles de Dropbox, puis seront envoyées aux autres appareils.</span></button></div>
        <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button></div></div>`);
      let choice = null;
      dlg.onclick = e => { const b = e.target.closest('[data-c]'); if (b) { choice = b.dataset.c; dlg.close(); } };
      dlg.addEventListener('close', () => resolve(choice));
    });
  }

  /** Première mise en place sur cet appareil (après la connexion à Dropbox). */
  async function setup() {
    try {
      setStatus('busy');
      fetchAccount();
      const m = await meta();
      if (!m) {
        const pw = await passwordDialog(true);
        if (!pw) { setStatus('setup'); return; }
        toast('Chiffrement en cours…');
        const salt = crypto.getRandomValues(new Uint8Array(16));
        st.key = await deriveKey(pw, salt, ITER); st.salt = b64(salt); st.iter = ITER;
        st.rev = null; st.dirty = true; st.seq = (st.seq || 0) + 1;
        await save();
        await push(null);
      } else {
        const dl = await download();
        const f = parseFile(dl.text);
        let remote = null, key = null, err = '';
        while (!remote) {
          const pw = await passwordDialog(false, err);
          if (!pw) { setStatus('setup'); return; }
          key = await deriveKey(pw, unb64(f.salt), f.iter);
          try { remote = await decrypt(f, key); }
          catch (e) { if (e.message === 'BADPW') err = 'Mot de passe incorrect.'; else throw e; }
        }
        let choice = 'remote';
        if (D.transactions.length || D.accounts.length) choice = await choiceDialog(remote);
        if (!choice) { setStatus('setup'); return; }
        st.key = key; st.salt = f.salt; st.iter = f.iter || ITER;
        await save();
        if (choice === 'remote') await applyRemote(remote, dl.rev || m.rev);
        else { st.dirty = true; st.seq = (st.seq || 0) + 1; await push(dl.rev || m.rev); }
      }
      st.lastSync = new Date().toISOString();
      await save();
      setStatus(st.dirty ? 'pending' : 'ok');
      toast('Synchronisation Dropbox en place.');
      if (UI.view === 'tools') render();
    } catch (e) {
      setStatus(e instanceof AuthError ? 'auth' : 'error', e.message);
      alert('Mise en place de la synchronisation impossible : ' + e.message);
    }
  }

  async function disconnect() {
    if (!confirm('Arrêter la synchronisation sur cet appareil ?\nTes données restent sur cet appareil et sur Dropbox.')) return;
    try { if (st && st.access && Date.now() < st.exp) fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + st.access } }); } catch (e) { /* sans importance */ }
    st = null; await IDB.set('sync', null);
    setStatus('off');
    render();
  }

  /* ---------- affichage ---------- */
  const LABELS = {
    ok: ['☁', 'Synchronisé', 'ok'], pending: ['☁', 'À envoyer…', 'pending'], busy: ['⟳', 'Synchronisation…', 'busy'],
    offline: ['☁', 'Hors ligne', 'warn'], error: ['⚠', 'Erreur de synchro', 'err'], auth: ['⚠', 'Reconnecter Dropbox', 'err'],
    setup: ['⚠', 'Synchro à terminer', 'err'],
  };
  function paint() {
    const el = document.getElementById('sync-pill');
    if (!el) return;
    if (!APP_KEY || !st) { el.hidden = true; return; }
    const s = !st.key && status !== 'busy' ? 'setup' : status === 'off' ? 'ok' : status;
    const [ico, txt, cls] = LABELS[s] || LABELS.ok;
    el.hidden = false;
    el.className = 'sync-pill ' + cls;
    el.innerHTML = `<span class="ico">${ico}</span><span class="txt">${txt}</span>`;
    el.title = (detail ? detail + '\n' : '') + 'Dernière synchronisation : ' + fmtTime(st.lastSync);
    const card = document.getElementById('sync-card');
    if (card) card.innerHTML = cardInner();
  }
  function cardInner() {
    if (!APP_KEY) return `<h3>Synchronisation entre appareils</h3><p class="small muted">La synchronisation Dropbox n’est pas encore configurée (clé d’application manquante).</p>`;
    if (!st) return `<h3>Synchronisation entre appareils (Dropbox)</h3>
      <p class="small">Retrouve tes comptes sur ton PC et ton téléphone. Les données sont <b>chiffrées sur l’appareil</b> avec ton mot de passe avant l’envoi : Dropbox ne voit qu’un fichier illisible, rangé dans le dossier « Applications » de ton Dropbox.</p>
      <div class="row-btns"><button class="primary" data-sync="connect">Connecter Dropbox</button></div>`;
    const lab = LABELS[!st.key && status !== 'busy' ? 'setup' : status] || LABELS.ok;
    return `<h3>Synchronisation entre appareils (Dropbox)</h3>
      <p class="small">État : <b>${lab[1]}</b>${detail ? ` — <span class="neg">${esc(detail)}</span>` : ''}<br>
      Dernière synchronisation : ${fmtTime(st.lastSync)}${st.account ? `<br>Compte Dropbox : ${esc(st.account)}` : ''}</p>
      <div class="row-btns">
        ${!st.key ? '<button class="primary" data-sync="setup">Terminer la mise en place</button>' : status === 'auth' ? '<button class="primary" data-sync="connect">Reconnecter Dropbox</button>' : '<button class="primary" data-sync="now">Synchroniser maintenant</button>'}
        <button data-sync="off">Déconnecter cet appareil</button></div>
      <p class="small muted">La synchronisation est automatique : à l’ouverture de l’application, quand tu y reviens, et quelques secondes après chaque modification.</p>`;
  }
  function cardHTML() { return `<div class="card" id="sync-card">${cardInner()}</div>`; }
  function onCardClick(e) {
    const b = e.target.closest('[data-sync]');
    if (!b) return false;
    const a = b.dataset.sync;
    if (a === 'connect') connect();
    else if (a === 'setup') setup();
    else if (a === 'now') syncNow();
    else if (a === 'off') disconnect();
    return true;
  }

  /* ---------- démarrage ---------- */
  async function init() {
    if (!APP_KEY) return;
    try { st = await IDB.get('sync'); } catch (e) { st = null; }
    let fresh = false;
    try { fresh = await handleRedirect(); } catch (e) { alert('Connexion à Dropbox impossible : ' + e.message); }
    const pill = document.getElementById('sync-pill');
    if (pill) pill.onclick = () => { if (location.hash !== '#/outils') go('#/outils'); else if (ready()) syncNow(); };
    document.addEventListener('visibilitychange', () => { if (!ready()) return; if (document.visibilityState === 'visible') syncNow(); else if (st.dirty) syncNow(); });
    window.addEventListener('online', () => { if (ready()) syncNow(); });
    window.addEventListener('offline', () => { if (ready()) setStatus('offline'); });
    return fresh;
  }
  function afterStart(fresh) {
    paint();
    if (!APP_KEY || !st) return;
    if (fresh) setup();
    else if (!st.key) setStatus('setup');
    else syncNow();
  }

  /* ---------- sauvegardes chiffrées (même mot de passe que la synchronisation) ---------- */
  const canEncryptBackup = () => !!(st && st.key && st.salt);
  /** Sauvegarde chiffrée avec la clé de synchronisation de cet appareil, ou null si la synchronisation n'est pas configurée. */
  async function backupEncrypt(data) { return canEncryptBackup() ? encrypt(data) : null; }
  const isEncrypted = obj => !!(obj && obj.app === 'cap-comptes-sync' && obj.data && obj.salt);
  /** Déchiffre une sauvegarde : avec la clé de l'appareil si elle convient, sinon avec le mot de passe (demandé par askPw). */
  async function backupDecrypt(obj, askPw) {
    if (canEncryptBackup() && obj.salt === st.salt) {
      try { return await decrypt(obj, st.key); } catch (e) { if (e.message !== 'BADPW') throw e; }
    }
    let err = '';
    for (;;) {
      const pw = await askPw(err);
      if (pw == null) return null;
      const key = await deriveKey(pw, unb64(obj.salt), obj.iter);
      try { return await decrypt(obj, key); }
      catch (e) { if (e.message !== 'BADPW') throw e; err = 'Mot de passe incorrect.'; }
    }
  }
  /** Vérifie le mot de passe de synchronisation (pour débloquer le code d'accès oublié). */
  async function checkPassword(pw) {
    if (!canEncryptBackup()) return false;
    const probe = await encrypt({ app: 'cap-comptes', transactions: [] });
    const key = await deriveKey(pw, unb64(st.salt), st.iter);
    try { await decrypt(JSON.parse(probe), key); return true; } catch (e) { return false; }
  }

  return { init, afterStart, changed, syncNow, cardHTML, onCardClick, get ready() { return ready(); },
    canEncryptBackup, backupEncrypt, backupDecrypt, isEncrypted, checkPassword };
})();
