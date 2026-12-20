'use strict';
/* Lecture des fichiers QIF exportés par Microsoft Money (et Quicken). */
const QIF = {
  /** Décode le fichier : UTF-8 si valide, sinon Windows-1252 (cas de Money 2005). */
  decode(buffer) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch (e) { text = new TextDecoder('windows-1252').decode(buffer); }
    return text.replace(/^\uFEFF/, '');
  },

  /** Découpe le fichier en sections (une par compte) contenant des enregistrements bruts. */
  parse(text) {
    const sections = [];
    let cur = null, mode = null, accHdr = null, rec = {};
    const flush = () => { if (cur && Object.keys(rec).length) cur.records.push(rec); rec = {}; };
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/\s+$/, '');
      if (!line) continue;
      if (line[0] === '!') {
        flush();
        const h = line.slice(1).trim(), hl = h.toLowerCase();
        if (hl === 'account') { mode = 'account'; accHdr = {}; continue; }
        if (hl.startsWith('type:')) {
          const t = h.slice(5).trim();
          if (/^(cat|class|memorized|prices|security)/i.test(t)) { mode = 'skip'; continue; }
          cur = { type: t, name: accHdr && accHdr.name || '', accType: accHdr && accHdr.type || '', records: [] };
          sections.push(cur);
          accHdr = null; mode = 'txn';
          continue;
        }
        if (hl.startsWith('option') || hl.startsWith('clear')) continue;
        mode = 'skip';
        continue;
      }
      if (mode === 'account') {
        if (line === '^') { mode = null; continue; }
        const c = line[0], v = line.slice(1).trim();
        if (c === 'N') accHdr.name = v;
        if (c === 'T') accHdr.type = v;
        continue;
      }
      if (mode !== 'txn') continue;
      if (line === '^') { flush(); continue; }
      const c = line[0], v = line.slice(1).trim();
      const lastSplit = rec.splits && rec.splits[rec.splits.length - 1];
      switch (c) {
        case 'D': rec.date = v; break;
        case 'T': case 'U': rec.amount = v; break;
        case 'N': rec.num = v; break;
        case 'P': rec.payee = v; break;
        case 'M': rec.memo = v; break;
        case 'L': rec.cat = v; break;
        case 'C': rec.status = v; break;
        case 'S': (rec.splits = rec.splits || []).push({ cat: v }); break;
        case 'E': if (lastSplit) lastSplit.memo = v; break;
        case '$': if (lastSplit) lastSplit.amount = v; break;
      }
    }
    flush();
    return sections;
  },

  _dateRe: /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-'](\d{1,4})$/,

  /** Devine l'ordre jour/mois : 'dmy' (français) ou 'mdy' (américain). */
  detectOrder(dates) {
    let dmy = false, mdy = false;
    for (const s of dates) {
      const m = this._dateRe.exec(String(s || '').replace(/\s/g, ''));
      if (!m) continue;
      if (+m[1] > 12) dmy = true;
      if (+m[2] > 12) mdy = true;
    }
    if (mdy && !dmy) return 'mdy';
    return 'dmy';
  },

  /** Convertit une date QIF en AAAA-MM-JJ. */
  parseDate(s, order) {
    s = String(s || '').replace(/\s/g, '');
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    let y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else {
      m = this._dateRe.exec(s);
      if (!m) return null;
      y = +m[3];
      if (m[3].length <= 2) y = y < 70 ? 2000 + y : 1900 + y;
      if (order === 'mdy') { mo = +m[1]; d = +m[2]; } else { d = +m[1]; mo = +m[2]; }
    }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  },

  /** Type de compte de l'application à partir du type QIF. */
  accountType(t) {
    t = String(t || '').toLowerCase();
    if (t.startsWith('ccard')) return 'carte';
    if (t.startsWith('cash')) return 'especes';
    if (t.startsWith('oth')) return 'autre';
    if (t.startsWith('invst')) return 'invest';
    return 'courant';
  },

  /** Statut de pointage : 'R' rapproché, 'c' pointé, '' non pointé. */
  status(c) {
    c = String(c || '').trim();
    if (c === 'X' || c === 'R') return 'R';
    if (c === '*' || c.toLowerCase() === 'c') return 'c';
    return '';
  },
};
