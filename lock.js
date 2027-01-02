/* Cap Comptes — code d'accès à l'ouverture (propre à chaque appareil).
   Le code n'est jamais stocké : seule une empreinte (PBKDF2-SHA256, sel aléatoire) est gardée.
   C'est une barrière contre les curieux, pas un chiffrement des données de l'appareil.
   Code oublié : on le débloque avec le mot de passe de synchronisation. */
const Lock = (() => {
  const ITER = 150000;
  const DELAYS = { 0: 'Dès que l’application passe en arrière-plan', 5: 'Après 5 minutes en arrière-plan', 15: 'Après 15 minutes en arrière-plan', 60: 'Après 1 heure en arrière-plan' };
  let cfg = null;             // { salt, hash, iter, after }
  let locked = false, hiddenAt = 0, fails = 0, waitUntil = 0, onUnlock = null;

  const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function digest(pin, salt, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, 256));
  }
  async function check(pin) { return !!cfg && (await digest(pin, unb64(cfg.salt), cfg.iter)) === cfg.hash; }
  async function setPin(pin, after) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    cfg = { salt: b64(salt), hash: await digest(pin, salt, ITER), iter: ITER, after: after ?? (cfg ? cfg.after : 15) };
    await IDB.set('pin', cfg);
  }
  const validPin = p => /^\d{4,8}$/.test(p);

  /* ---------- écran verrouillé ---------- */
  function show() {
    locked = true;
    document.body.classList.add('locked');
    let el = document.getElementById('lock-screen');
    if (!el) { el = document.createElement('div'); el.id = 'lock-screen'; document.body.appendChild(el); }
    el.innerHTML = `<form class="lock-box" autocomplete="off">
      <img src="icon.svg" alt="" class="lock-logo"><h2>Cap Comptes</h2>
      <p class="muted">Saisis ton code d’accès</p>
      <input type="password" name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" aria-label="Code d’accès">
      <p class="lock-msg" role="alert"></p>
      <button type="submit" class="primary">Déverrouiller</button>
      <button type="button" class="linkish" data-l="forgot">Code oublié ?</button></form>`;
    const f = el.querySelector('form'), msg = el.querySelector('.lock-msg');
    setTimeout(() => f.pin.focus(), 50);
    f.onsubmit = async e => {
      e.preventDefault();
      if (Date.now() < waitUntil) { msg.textContent = `Trop d’essais : patiente ${Math.ceil((waitUntil - Date.now()) / 1000)} s.`; return; }
      if (await check(f.pin.value)) { fails = 0; hide(); return; }
      fails++; f.pin.value = '';
      if (fails >= 5) { waitUntil = Date.now() + 30000 * 2 ** Math.min(fails - 5, 5); msg.textContent = 'Code incorrect. Trop d’essais : patiente avant de réessayer.'; }
      else msg.textContent = 'Code incorrect.';
    };
    el.querySelector('[data-l=forgot]').onclick = () => forgot(el);
  }
  function hide() {
    locked = false;
    document.body.classList.remove('locked');
    const el = document.getElementById('lock-screen');
    if (el) el.remove();
    if (onUnlock) { const f = onUnlock; onUnlock = null; f(); }
  }
  function forgot(el) {
    const box = el.querySelector('.lock-box');
    if (!Sync.canEncryptBackup()) {
      box.innerHTML = `<h2>Code oublié</h2>
        <p class="small">La synchronisation n’est pas configurée sur cet appareil : le code ne peut pas être débloqué par mot de passe.</p>
        <p class="small">Solution : effacer les données de <b>cet appareil</b>, puis les récupérer depuis Dropbox (ou une sauvegarde) en reconnectant la synchronisation.</p>
        <button type="button" class="danger" data-l="wipe">Effacer les données de cet appareil…</button>
        <button type="button" data-l="back">Retour</button>`;
    } else {
      box.innerHTML = `<h2>Code oublié</h2>
        <p class="small">Saisis ton <b>mot de passe de synchronisation</b> : le code d’accès sera supprimé et tu pourras en choisir un nouveau.</p>
        <input type="password" name="pw" autocomplete="current-password" aria-label="Mot de passe de synchronisation">
        <p class="lock-msg" role="alert"></p>
        <button type="button" class="primary" data-l="pw">Débloquer</button>
        <button type="button" data-l="back">Retour</button>`;
      setTimeout(() => box.querySelector('[name=pw]').focus(), 50);
    }
    box.onclick = async e => {
      const b = e.target.closest('[data-l]');
      if (!b) return;
      if (b.dataset.l === 'back') show();
      if (b.dataset.l === 'pw') {
        const m = box.querySelector('.lock-msg'); m.textContent = 'Vérification…';
        if (await Sync.checkPassword(box.querySelector('[name=pw]').value)) {
          cfg = null; await IDB.set('pin', null); hide();
          setTimeout(() => { toast('Code d’accès supprimé. Choisis-en un nouveau dans « Import et sauvegarde ».'); location.hash = '#/outils'; }, 100);
        } else m.textContent = 'Mot de passe incorrect.';
      }
      if (b.dataset.l === 'wipe') {
        if (!confirm('Effacer TOUTES les données Cap Comptes de cet appareil ?\nElles ne pourront être récupérées que depuis Dropbox ou une sauvegarde.')) return;
        if (prompt('Pour confirmer, tape EFFACER') !== 'EFFACER') return;
        indexedDB.deleteDatabase('cap-comptes');
        setTimeout(() => location.reload(), 300);
      }
    };
    box.onkeydown = e => { if (e.key === 'Enter' && e.target.name === 'pw') { e.preventDefault(); box.querySelector('[data-l=pw]').click(); } };
  }

  /* ---------- démarrage et arrière-plan ---------- */
  /** À l'ouverture : attend le bon code avant de continuer. */
  async function gate() {
    cfg = (await IDB.get('pin')) || null;
    document.addEventListener('visibilitychange', () => {
      if (!cfg) return;
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); if (!cfg.after) lockNow(); }
      else if (!locked && hiddenAt && Date.now() - hiddenAt >= (cfg.after || 0) * 60000) lockNow();
    });
    if (!cfg) return;
    await new Promise(res => { onUnlock = res; show(); });
  }
  function lockNow() { if (cfg && !locked) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); show(); } }

  /* ---------- réglage (page Import et sauvegarde) ---------- */
  function cardHTML() {
    return `<div class="card" id="pin-card"><h3>Code d’accès à l’ouverture</h3>
      <p class="small">Un code (4 à 8 chiffres) est demandé à l’ouverture de Cap Comptes sur <b>cet appareil</b>${cfg ? ', et après un passage en arrière-plan' : ''}. Chaque appareil a son propre code.</p>
      ${cfg ? `<p class="small">🔒 <b>Actif.</b> Verrouillage : <select id="pin-after">${Object.entries(DELAYS).map(([k, v]) => `<option value="${k}" ${+k === +cfg.after ? 'selected' : ''}>${v}</option>`).join('')}</select></p>
        <div class="row-btns"><button data-pin="lock">Verrouiller maintenant</button><button data-pin="change">Changer le code…</button><button class="danger" data-pin="off">Désactiver…</button></div>`
      : `<button class="primary" data-pin="set">Choisir un code…</button>`}
      <p class="small muted">Code oublié : il se débloque avec ton mot de passe de synchronisation.</p></div>`;
  }
  function pinDialog(title, needOld) {
    return new Promise(resolve => {
      const d = openDialog(`<form method="dialog" class="dlg-form"><h3>${title}</h3>
        ${needOld ? '<label>Code actuel<input type="password" name="old" inputmode="numeric" maxlength="8" autocomplete="off"></label>' : ''}
        ${title.startsWith('Désactiver') ? '' : `<label>Nouveau code (4 à 8 chiffres)<input type="password" name="p1" inputmode="numeric" maxlength="8" autocomplete="off"></label>
        <label>Confirme le code<input type="password" name="p2" inputmode="numeric" maxlength="8" autocomplete="off"></label>`}
        <p class="ef-msg"></p>
        <div class="dlg-actions"><span class="spacer"></span><button type="button" data-close>Annuler</button><button type="submit" class="primary">Valider</button></div></form>`);
      const f = d.querySelector('form'), msg = d.querySelector('.ef-msg');
      setTimeout(() => (f.old || f.p1).focus(), 50);
      let out = null;
      f.onsubmit = async e => {
        e.preventDefault();
        if (needOld && !(await check(f.old.value))) { msg.textContent = 'Code actuel incorrect.'; return; }
        if (f.p1) {
          if (!validPin(f.p1.value)) { msg.textContent = 'Le code doit faire de 4 à 8 chiffres.'; return; }
          if (f.p1.value !== f.p2.value) { msg.textContent = 'Les deux codes sont différents.'; return; }
          out = f.p1.value;
        } else out = true;
        d.close();
      };
      d.addEventListener('close', () => resolve(out));
    });
  }
  function bindCard() {
    const sel = document.getElementById('pin-after');
    if (sel) sel.onchange = async () => { cfg.after = +sel.value; await IDB.set('pin', cfg); toast('Réglage enregistré.'); };
  }
  function onCardClick(e) {
    if (e.target.closest('#pin-after')) return true;
    const b = e.target.closest('[data-pin]');
    if (!b) return false;
    act(b.dataset.pin);
    return true;
  }
  async function act(a) {
    if (a === 'lock') lockNow();
    if (a === 'set') { const p = await pinDialog('Choisir un code d’accès', false); if (p) { await setPin(p, 15); toast('Code d’accès activé sur cet appareil.'); render(); } }
    if (a === 'change') { const p = await pinDialog('Changer le code d’accès', true); if (p) { await setPin(p); toast('Code d’accès modifié.'); render(); } }
    if (a === 'off') { const ok = await pinDialog('Désactiver le code d’accès', true); if (ok) { cfg = null; await IDB.set('pin', null); toast('Code d’accès désactivé.'); render(); } }
  }

  return { gate, lockNow, cardHTML, onCardClick, bindCard, get active() { return !!cfg; } };
})();
