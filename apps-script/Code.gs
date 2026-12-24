/**
 * Crew Job Board — Google Apps Script backend
 * Ridgeway Aluminum · Railings
 *
 * What it does:
 *  - Reads the "Ridgeway Schedule" Google Calendar and turns each event into a site card
 *    (blue = Install, red = Measure, green = Fab, pink = Pickup/Delivery, purple/orange = Other,
 *    grey "Away" events are skipped; the calendar's own default colour = Deficiency).
 *  - Keeps the jobsite list, crew list and everything you type on a card (crew, leave-offs,
 *    to-dos, measures, notes) in one file in your Google Drive.
 *  - The crew app (GitHub Pages) reads from here. Phones need the crew code to see it; only the manager PIN can save.
 *
 * Setup: see README in the repo. Deploy as a Web app → Execute as: Me → Who has access: Anyone.
 */

// ===== Settings you can change =====
// Manager PIN: set it in Project Settings → Script properties as ADMIN_PIN (kept out of this public code).
// If it isn't set, nothing can unlock (a random value is used).
const ADMIN_PIN = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN') || Utilities.getUuid();
// Crew code: set it in Script properties as CREW_CODE. Phones need it to see the board (entered once, or via a link
// like https://mlieuwen-code.github.io/crew-board/?code=XXXX). If CREW_CODE isn't set, the board stays open.
const CREW_CODE = PropertiesService.getScriptProperties().getProperty('CREW_CODE') || '';
const PIN_MAX_TRIES = 5, PIN_LOCK_MIN = 15;     // 5 wrong manager PINs → PIN locked for 15 minutes
const CALENDAR_ID = 'm.lieuwen@gmail.com';     // the Ridgeway Schedule calendar (shared with matt@ridgewayaluminum.com)
const CALENDAR_NAME = 'Ridgeway Schedule';     // used if the ID can't be opened
const DATA_FILE_NAME = 'Crew Job Board - data.json';
const NOTIFY_EMAIL = 'matt@ridgewayaluminum.com';  // time-off requests are emailed here
const APP_URL = 'https://mlieuwen-code.github.io/crew-board/';
const DAYS_BACK = 7;                           // calendar days to read before this week's Monday
const DAYS_AHEAD = 42;                         // and how far ahead
// ===================================

const COLOR_TYPE = { '9': 'install', '11': 'measure', '10': 'fab', '4': 'pickup', '3': 'other', '6': 'other' };
const SEED = { crew: [], jobs: [], days: {}, weeks: {} };   // empty starter; the real list lives in the Drive file

/* ---- security checks ---- */
function norm_(c) { return String(c || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }   // capitals and spaces don't matter
const CODE_MAX_TRIES = 10, CODE_LOCK_MIN = 15;  // 10 different wrong crew codes → new phones wait 15 minutes
// Checks the crew code. '' = fine, 'code' = wrong or missing, 'codelocked' = too many wrong guesses lately.
// The same wrong code sent again (a phone with an old code saved) counts once. A phone that has already been in
// carries a pass (dev), so a stranger guessing codes can't shut the crew out.
function codeErr_(p) {
  if (!CREW_CODE) return '';
  const c = norm_(p && p.code).slice(0, 60);
  if (!c) return 'code';
  const cache = CacheService.getScriptCache(), known = devOk_(p.dev);
  if (!known && cache.get('codeLock')) return 'codelocked';
  if (c === norm_(CREW_CODE)) return '';
  if (known) return 'code';
  const lock = LockService.getScriptLock(), got = lock.tryLock(5000);
  try {
    let bad = []; try { bad = JSON.parse(cache.get('codeBad') || '[]'); } catch (x) {}
    if (bad.indexOf(c) < 0) bad.push(c);
    if (bad.length >= CODE_MAX_TRIES) { cache.put('codeLock', '1', CODE_LOCK_MIN * 60); cache.remove('codeBad'); }
    else cache.put('codeBad', JSON.stringify(bad), CODE_LOCK_MIN * 60);
  } finally { if (got) lock.releaseLock(); }
  return 'code';
}
// A phone's pass: a random id signed with a key only this script knows. Changing the crew code cancels every pass.
function devSign_(id) {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('DEV_KEY');
  if (!key) { key = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('DEV_KEY', key); }
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(id + '|' + norm_(CREW_CODE), key)).replace(/=+$/, '');
}
function devOk_(dev) { const m = /^([a-f0-9-]{36})\.([\w-]{20,60})$/.exec(String(dev || '')); return !!m && devSign_(m[1]) === m[2]; }
function devNew_() { const id = Utilities.getUuid(); return id + '.' + devSign_(id); }
function pinLocked_() { return !!CacheService.getScriptCache().get('pinLock'); }
// true only for the right PIN while not locked out; wrong tries are counted and lock the PIN for a while
function pinOk_(p) {
  const cache = CacheService.getScriptCache();
  if (cache.get('pinLock')) return false;
  if (String(p || '') === String(ADMIN_PIN)) return true;
  const n = Number(cache.get('pinFails') || 0) + 1;
  if (n >= PIN_MAX_TRIES) { cache.put('pinLock', '1', PIN_LOCK_MIN * 60); cache.remove('pinFails'); }
  else cache.put('pinFails', String(n), PIN_LOCK_MIN * 60);
  return false;
}
function pinErr_() { return json_({ ok: false, error: pinLocked_() ? 'locked' : 'wrong pin' }); }

function pushSubs_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('pushSubs') || '[]'); } catch (e) { return []; } }
function savePushSubs_(subs) { PropertiesService.getScriptProperties().setProperty('pushSubs', JSON.stringify(subs.slice(-60))); }
// Run once from the editor after adding push: asks Google for permission to send to the phones' push services.
function authorizePush() { UrlFetchApp.fetch('https://www.google.com', { muteHttpExceptions: true }); Logger.log('push ready, ' + pushSubs_().length + ' phones'); }

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'board';
  try {
    if (action === 'board') {
      const bad = codeErr_(e.parameter);
      if (bad) return json_({ ok: false, error: bad });
      const out = { ok: true, state: boardWithCalendar_() };
      if (CREW_CODE && !devOk_(e.parameter.dev)) out.dev = devNew_();   // the phone keeps this pass
      return json_(out);
    }
    if (action === 'ping') return json_({ ok: true });
    if (action === 'welded') {
      const bad = codeErr_(e.parameter);
      if (bad) return json_({ ok: false, error: bad });
      return json_(weldedList_());
    }
    if (action === 'vapid') return json_({ ok: true, key: PropertiesService.getScriptProperties().getProperty('vapidPublic') || '' });
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (x) { return json_({ ok: false, error: 'bad request' }); }
  try {
    if (body.action === 'checkPin') {
      if (!pinOk_(body.pin)) return pinErr_();
      return json_({ ok: true, crewCode: CREW_CODE });   // the manager's phone also gets the crew code
    }
    // everything below needs the crew code (manager actions also need the PIN)
    const badCode = body.action === 'unsubscribe' ? '' : codeErr_(body);
    if (badCode) return json_({ ok: false, error: badCode });
    // ---- push notifications (phones that turned them on; manager sends) ----
    if (body.action === 'subscribe') return withLock_(() => {
      const sub = body.sub || {}, k = sub.keys || {};
      if (!/^https:\/\//.test(String(sub.endpoint || '')) || !k.p256dh || !k.auth) return json_({ ok: false, error: 'bad subscription' });
      const subs = pushSubs_().filter(x => x.endpoint !== sub.endpoint);
      subs.push({ endpoint: String(sub.endpoint), keys: { p256dh: String(k.p256dh), auth: String(k.auth) }, name: String(body.name || '').slice(0, 40), at: Date.now() });
      savePushSubs_(subs); return json_({ ok: true });
    });
    if (body.action === 'unsubscribe') return withLock_(() => { savePushSubs_(pushSubs_().filter(x => x.endpoint !== String(body.endpoint || ''))); return json_({ ok: true }); });
    if (body.action === 'pushInfo') {
      if (!pinOk_(body.pin)) return pinErr_();
      const pr = PropertiesService.getScriptProperties();
      return json_({ ok: true, subs: pushSubs_(), vapidPublic: pr.getProperty('vapidPublic') || '', vapidPrivate: pr.getProperty('vapidPrivate') || '' });
    }
    if (body.action === 'setVapid') {
      if (!pinOk_(body.pin)) return pinErr_();
      const pr = PropertiesService.getScriptProperties();
      if (pr.getProperty('vapidPublic') && !body.replace) return json_({ ok: false, error: 'keys already set' });
      pr.setProperties({ vapidPublic: String(body.publicKey || ''), vapidPrivate: JSON.stringify(body.privateJwk || {}) });
      return json_({ ok: true });
    }
    if (body.action === 'pushSend') {
      // the manager's app builds each signed + encrypted message; this just delivers them (push services don't allow browsers to post directly)
      if (!pinOk_(body.pin)) return pinErr_();
      const msgs = (body.msgs || []).filter(m => /^https:\/\//.test(String(m.endpoint || ''))).slice(0, 100);
      const res = msgs.length ? UrlFetchApp.fetchAll(msgs.map(m => ({ url: m.endpoint, method: 'post', muteHttpExceptions: true, contentType: 'application/octet-stream', headers: m.headers || {}, payload: Utilities.base64Decode(m.body || '') }))) : [];
      const codes = res.map(r => r.getResponseCode());
      const dead = msgs.filter((m, i) => codes[i] === 404 || codes[i] === 410).map(m => m.endpoint);
      if (dead.length) withLock_(() => savePushSubs_(pushSubs_().filter(x => dead.indexOf(x.endpoint) < 0)));
      return json_({ ok: true, codes: codes, sent: codes.filter(c => c >= 200 && c < 300).length, removed: dead.length });
    }
    // delivery crew: say a cover sheet's rails are at a paint shop, or back / done (hides it), or undo
    if (body.action === 'coverMark') return withLock_(() => {
      const id = String(body.id || ''), s = String(body.status || '');
      if (!/^[\w-]{10,80}$/.test(id) || ['paint', 'done', 'ready'].indexOf(s) < 0) return json_({ ok: false, error: 'bad request' });
      const m = coverMarks_(), now = Date.now(), at = Math.min(Number(body.at) || now, now);   // when it was tapped: a phone with no signal sends it later
      if (m[id] && m[id].at > at) return json_({ ok: true, newer: true, mark: m[id].s === 'ready' ? null : m[id] });   // marked again since, from another phone
      if (s === 'ready') m[id] = { s: 'ready', at: at };
      else m[id] = { s: s, shop: String(body.shop || (m[id] && m[id].shop) || '').trim().slice(0, 40), by: String(body.by || '').trim().slice(0, 40), at: at };
      saveCoverMarks_(m);
      return json_({ ok: true, mark: s === 'ready' ? null : m[id] });
    });
    if (body.action === 'requestOff') return withLock_(() => {
      const r = body.request || {};
      const name = String(r.name || '').trim().slice(0, 60), from = String(r.from || ''), to = String(r.to || r.from || '');
      if (!name || !/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(to) || to < from) return json_({ ok: false, error: 'Fill in your name and the dates' });
      const st = readState_(), rid = String(r.id || '').replace(/[^\w-]/g, '').slice(0, 20);
      if (rid && st.timeOff.some(t => t.id === rid)) return json_({ ok: true });   // the same request sent twice (weak signal)
      const item = { id: rid || Utilities.getUuid().slice(0, 8), name: name, from: from, to: to, note: String(r.note || '').slice(0, 300), status: 'pending', created: Date.now() };
      st.timeOff.push(item); writeState_(st);
      try { emailRequest_(item); } catch (err) { console.warn('email failed: ' + err); }
      return json_({ ok: true });
    });
    if (body.action === 'listOff') {
      if (!pinOk_(body.pin)) return pinErr_();
      return json_({ ok: true, timeOff: readState_().timeOff });
    }
    if (body.action === 'offStatus') {
      if (!pinOk_(body.pin)) return pinErr_();
      return withLock_(() => {
        const st = readState_();
        const x = st.timeOff.find(t => t.id === body.id);
        if (!x) return json_({ ok: false, error: 'not found' });
        let calNote = '';
        if (body.status === 'approved') {
          x.status = 'approved'; x.decided = Date.now();
          if (!x.calEventId) { try { x.calEventId = addAwayEvent_(x); } catch (err) { calNote = String(err && err.message || err); } }
        } else {
          if (x.calEventId) { try { removeAwayEvent_(x.calEventId); x.calEventId = ''; } catch (err) { calNote = String(err && err.message || err); } }
          if (body.status === 'delete') st.timeOff = st.timeOff.filter(t => t.id !== body.id);
          else { x.status = 'declined'; x.decided = Date.now(); }
        }
        writeState_(st);
        return json_({ ok: true, timeOff: st.timeOff, calNote: calNote });
      });
    }
    if (body.action === 'save') {
      if (!pinOk_(body.pin)) return pinErr_();
      const lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        const st = body.state, now = readState_();
        if (!st || !Array.isArray(st.crew) || !Array.isArray(st.jobs) || !st.days || typeof st.days !== 'object' || !st.weeks) return json_({ ok: false, error: 'bad request' });
        if (now.jobs.length > 2 && !st.jobs.length) return json_({ ok: false, error: 'That would empty the board, so it was not saved' });
        // the app says which board it added its changes to; if someone saved since, it reads that one first and tries again
        if (body.was != null && now.updatedAt && Number(body.was) !== now.updatedAt) return json_({ ok: false, error: 'changed' });
        st.timeOff = now.timeOff;   // time-off requests are only changed by their own actions
        delete st.calAway; delete st.calError;
        st.updatedAt = Date.now();
        writeState_(st);
        return json_({ ok: true, updatedAt: st.updatedAt });
      } finally { lock.releaseLock(); }
    }
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

/* ---------- Welded: cut sheets Ian has signed off in Shop Welds, with each one's Cover sheet ---------- */
// Shop Welds moves a finished sheet into this folder and writes {"at":…,"by":…} in the file's description.
const WELDED_FOLDER_ID = '1jTdXUWhfMQjjw9BntZrSkpUSpcLk-sMv';   // Ridgeway › Departments › Railings › Completed
const WELDED_DAYS = 50;                                         // same window Shop Cuts / Shop Welds show
const COVER_PER_CALL = 6;                                       // Cover sheets read per request (each workbook is ~1 MB); the app asks again for the rest
function weldedList_() {
  const cut = Date.now() - WELDED_DAYS * 864e5, out = [];
  const files = DriveApp.getFolderById(WELDED_FOLDER_ID).getFiles();
  while (files.hasNext()) {
    const f = files.next(), name = f.getName();
    if (!/\.xls[xm]$/i.test(name) || /^~\$/.test(name)) continue;
    let done = {}; try { done = JSON.parse(String(f.getDescription() || '').replace(/^[^{]*/, '') || '{}'); } catch (x) {}
    const at = Number(done.at) || f.getLastUpdated().getTime();
    if (at < cut) continue;
    out.push({ id: f.getId(), name: name.replace(/\.xls[xm]$/i, ''), at: at, by: String(done.by || ''), updated: f.getLastUpdated().getTime(), f: f });
  }
  out.sort((a, b) => b.at - a.at);
  const store = coverStore_(), keep = {}; let read = 0, more = 0, dirty = false;
  out.forEach(x => {
    const c = store[x.id];
    if (c && c.u === x.updated && c.v === 4) x.cover = c.cover;
    else if (read < COVER_PER_CALL) { try { x.cover = readCover_(x.f); } catch (err) { x.cover = { error: String(err && err.message || err) }; } store[x.id] = { u: x.updated, v: 4, cover: x.cover }; read++; dirty = true; }
    else more++;
    keep[x.id] = 1; delete x.f;
  });
  Object.keys(store).forEach(k => { if (!keep[k]) { delete store[k]; dirty = true; } });
  if (dirty) withLock_(() => saveCoverStore_(store));
  const marks = coverMarks_();
  out.forEach(x => { if (marks[x.id] && marks[x.id].s !== 'ready') x.mark = marks[x.id]; });
  return { ok: true, sheets: out, more: more };
}
// Cover sheets already read, kept in a small JSON file next to the board data so each workbook is only opened once
function coverFile_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('COVER_FILE_ID');
  if (id) return openFile_(id);
  const f = DriveApp.createFile('Crew Job Board - cover sheets.json', '{}', 'application/json');
  props.setProperty('COVER_FILE_ID', f.getId()); return f;
}
// where each cover sheet's rails are (at a paint shop / done), in a small JSON file next to the board data
function marksFile_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('MARKS_FILE_ID');
  if (id) return openFile_(id);
  const f = DriveApp.createFile('Crew Job Board - cover sheet status.json', '{}', 'application/json');
  props.setProperty('MARKS_FILE_ID', f.getId()); return f;
}
// If the file can't be read this stops with an error (nothing is saved), instead of carrying on with an empty list and saving that.
function coverMarks_() { return readJson_(marksFile_()); }
function saveCoverMarks_(m) {
  const cut = Date.now() - 120 * 864e5; Object.keys(m).forEach(k => { if (!m[k] || m[k].at < cut) delete m[k]; });   // forget marks after ~4 months
  marksFile_().setContent(JSON.stringify(m));
}
function coverStore_() { try { return JSON.parse(coverFile_().getBlob().getDataAsString() || '{}'); } catch (x) { return {}; } }
function saveCoverStore_(st) { coverFile_().setContent(JSON.stringify(st)); }
// Reads the COVER tab straight out of the .xlsx (values Excel saved), columns A–E
function readCover_(file) {
  const parts = Utilities.unzip(file.getBlob().setContentType('application/zip')), byName = {};
  parts.forEach(b => { byName[b.getName()] = b; });
  const txt = n => byName[n] ? byName[n].getDataAsString('UTF-8') : '';
  const wb = txt('xl/workbook.xml'), rel = txt('xl/_rels/workbook.xml.rels');
  const sheetPath = nm => {
    const m = wb.match(new RegExp('<sheet\\b[^>]*name="' + nm + '"[^>]*r:id="([^"]+)"', 'i')) || wb.match(new RegExp('<sheet\\b[^>]*r:id="([^"]+)"[^>]*name="' + nm + '"', 'i'));   // COVER or Cover (screens)
    if (!m) return '';
    const t = (rel.match(new RegExp('Id="' + m[1] + '"[^>]*Target="([^"]+)"')) || rel.match(new RegExp('Target="([^"]+)"[^>]*Id="' + m[1] + '"')) || [])[1];
    return t ? (t.indexOf('/') === 0 ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '')) : '';
  };
  const path = sheetPath('COVER');
  if (!path) throw new Error('no COVER tab');
  const ss = [], sst = txt('xl/sharedStrings.xml');
  (sst.match(/<si>[\s\S]*?<\/si>/g) || []).forEach(si => { ss.push((si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join('')); });
  const un = v => String(v).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const rows = [], sx = txt(path);
  (sx.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).forEach(c => {
    const ref = (c.match(/\br="([A-Z]+)(\d+)"/) || []); if (!ref[1]) return;
    const col = ref[1].charCodeAt(0) - 65, row = +ref[2]; if (ref[1].length > 1 || col > 4 || row > 40) return;
    const type = (c.match(/\bt="([^"]+)"/) || [])[1] || '', v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1], is = (c.match(/<is>[\s\S]*?<\/is>/) || [])[0];
    let val = null;
    if (type === 's' && v != null) val = ss[+v];
    else if (type === 'inlineStr' && is) val = (is.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join('');
    else if (type === 'b' && v != null) val = v === '1' ? 'Yes' : 'No';
    else if (v != null) val = type === 'str' || type === 'e' ? v : Number(v);
    if (val === null || val === '') return;
    if (typeof val === 'string') val = un(val).trim(); if (val === '') return;
    (rows[row - 1] = rows[row - 1] || [])[col] = val;
  });
  const grid = rows.map(r => r ? Array.from({ length: 5 }, (_, i) => r[i] == null ? '' : r[i]) : null);
  // total rails = rail tags typed on the INPUT tab (rows 20–119, column A)
  let rails = 0; const ip = sheetPath('INPUT'), ix = ip ? txt(ip) : '';
  (ix.match(/<c\b[^>]*?\br="A(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).forEach(c => { const r = +(c.match(/\br="A(\d+)"/) || [])[1]; if (r >= 20 && r <= 119 && /<v>[\s\S]*?\S[\s\S]*?<\/v>|<t[^>]*>\s*\S/.test(c)) rails++; });
  // angled corners: the SLEEVES tab lists each one (A "322.1 Left/322.2 Right", B angle, C saw cut) from row 4
  const angles = {}; let angled = 0; const sp2 = sheetPath('SLEEVES'), sx2 = sp2 ? txt(sp2) : '', cells = {};
  (sx2.match(/<c\b[^>]*?\br="[ABC]\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).forEach(c => {
    const ref = c.match(/\br="([ABC])(\d+)"/), row = +ref[2]; if (row < 4 || row > 200) return;
    const type = (c.match(/\bt="([^"]+)"/) || [])[1] || '', v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
    if (v == null) return;
    (cells[row] = cells[row] || {})[ref[1]] = type === 's' ? ss[+v] : type === 'str' ? un(v) : Number(v);
  });
  Object.keys(cells).forEach(r => { const c = cells[r]; if (typeof c.A !== 'string' || c.A.indexOf('/') < 0 || typeof c.B !== 'number') return;
    angled++; const k = String(Math.round(c.B * 100) / 100); (angles[k] = angles[k] || { angle: c.B, saw: typeof c.C === 'number' ? c.C : null, n: 0 }).n++; });
  const lab = (l) => { for (let r = 0; r < grid.length; r++) if (grid[r]) for (let c = 0; c < 4; c++) if (String(grid[r][c]).toLowerCase().replace(/:\s*$/, '').trim() === l) return grid[r][c + 1]; return ''; };
  // privacy screens cover: labels in B, Rail to Wall / Wall to Wall / Total in C–E; screens counted from "Number of Screens", small parts listed under SMALL PARTS
  if (grid.some(r => r && r.some(v => /privacy screens/i.test(String(v))))) {
    let screens = null, inParts = false; const parts = [];
    grid.forEach(r => { if (!r) return; const t = String(r[1] || '').trim(), tot = r[4];
      if (/^number of screens$/i.test(t)) screens = typeof tot === 'number' ? tot : null;
      if (/^small parts$/i.test(t)) { inParts = true; return; }
      if (inParts && t && !/^total/i.test(t) && typeof tot === 'number') parts.push([t, tot]); });
    return { kind: 'screens', colour: String(lab('colour') || ''), job: String(lab('job name') || lab('job') || ''), screens: screens, parts: parts, rows: grid };
  }
  return { colour: String(lab('colour') || ''), job: String(lab('job') || ''), rails: rails, angled: angled, angles: Object.keys(angles).map(k => angles[k]).sort((a, b) => a.angle - b.angle), rows: grid };
}

/* ---------- storage (one JSON file in your Drive) ---------- */
function dataFile_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('DATA_FILE_ID');
  if (id) return openFile_(id);
  const found = DriveApp.getFilesByName(DATA_FILE_NAME);
  const f = found.hasNext() ? found.next() : DriveApp.createFile(DATA_FILE_NAME, JSON.stringify(SEED), 'application/json');
  props.setProperty('DATA_FILE_ID', f.getId());
  return f;
}
// Opens a data file, trying again when Google has a hiccup. Never makes a new one in its place: that would start an empty board.
function openFile_(id) {
  for (let i = 0; ; i++) { try { return DriveApp.getFileById(id); } catch (x) { if (i >= 2) throw new Error('Google Drive didn\'t answer, try again'); Utilities.sleep(400 * (i + 1)); } }
}
function readJson_(file) {
  const t = file.getBlob().getDataAsString();
  if (!t) throw new Error('The data file came back empty, nothing was changed');
  return JSON.parse(t);
}
function readState_() {
  const st = readJson_(dataFile_());
  st.crew = st.crew || []; st.jobs = st.jobs || []; st.days = st.days || {}; st.weeks = st.weeks || {}; st.timeOff = st.timeOff || [];
  return st;
}
function writeState_(st) {
  try { backupDaily_(); } catch (err) { console.warn('backup failed: ' + err); }   // a backup problem never stops a save
  dataFile_().setContent(JSON.stringify(st));
}

/* ---------- daily backup ---------- */
// Before the first change of each day, the board as it stands is copied into this Drive folder. The newest 30 are kept.
// To go back: set Script property RESTORE_DAY to a date (2026-12-24), or leave it out for the newest, then run restoreBackup here in the editor.
const BACKUP_FOLDER_NAME = 'Crew Job Board - backups', BACKUP_KEEP = 30;
const BACKUP_RE = /^Crew Job Board (\d{4}-\d\d-\d\d)\.json$/;
function backupFolder_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('BACKUP_FOLDER_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (x) {} }
  const f = DriveApp.createFolder(BACKUP_FOLDER_NAME);
  props.setProperty('BACKUP_FOLDER_ID', f.getId()); return f;
}
function backupList_() {   // newest first
  const it = backupFolder_().getFiles(), out = [];
  while (it.hasNext()) { const f = it.next(), m = BACKUP_RE.exec(f.getName()); if (m) out.push({ day: m[1], f: f }); }
  return out.sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : 0);
}
function boardText_() {   // the saved board, only if it really is one
  const text = dataFile_().getBlob().getDataAsString(), st = JSON.parse(text);
  if (!(st.jobs || []).length && !(st.crew || []).length) throw new Error('the board is empty, not backed up');
  return text;
}
function backupDaily_() {
  const props = PropertiesService.getScriptProperties(), day = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (props.getProperty('BACKUP_DAY') === day) return;
  backupFolder_().createFile('Crew Job Board ' + day + '.json', boardText_(), 'application/json');
  props.setProperty('BACKUP_DAY', day);
  backupList_().slice(BACKUP_KEEP).forEach(b => b.f.setTrashed(true));
}
// Run from the editor. The board as it is now is kept first, as "Before restore …", so this can be undone too.
function restoreBackup() {
  return withLock_(() => {
    const want = PropertiesService.getScriptProperties().getProperty('RESTORE_DAY') || '', all = backupList_();
    const b = want ? all.find(x => x.day === want.trim()) : all[0];
    if (!b) throw new Error('No backup for ' + (want || 'any day') + '. There are: ' + (all.map(x => x.day).join(', ') || 'none'));
    const st = JSON.parse(b.f.getBlob().getDataAsString());
    if (!(st.jobs || []).length && !(st.crew || []).length) throw new Error('That backup is empty');
    const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH.mm');
    backupFolder_().createFile('Before restore ' + stamp + '.json', dataFile_().getBlob().getDataAsString(), 'application/json');
    st.updatedAt = Date.now();
    dataFile_().setContent(JSON.stringify(st));
    Logger.log('Board put back to ' + b.day + ': ' + (st.jobs || []).length + ' jobsites, ' + (st.crew || []).length + ' crew');
    return b.day;
  });
}

/* ---------- calendar ---------- */
function calendar_() {
  let cal = null;
  try { cal = CalendarApp.getCalendarById(CALENDAR_ID); } catch (x) {}
  if (!cal) { try { cal = CalendarApp.subscribeToCalendar(CALENDAR_ID, { hidden: true }); } catch (x) {} }
  if (!cal) { const named = CalendarApp.getCalendarsByName(CALENDAR_NAME); if (named.length) cal = named[0]; }
  if (!cal) throw new Error('Can\'t open the Ridgeway Schedule calendar from this Google account');
  return cal;
}
function boardWithCalendar_() {
  const st = readState_();
  const tz = Session.getScriptTimeZone();
  const today = new Date();
  const mon = new Date(today); mon.setDate(today.getDate() - ((today.getDay() + 6) % 7)); mon.setHours(0, 0, 0, 0);
  const from = new Date(mon); from.setDate(from.getDate() - DAYS_BACK);
  const to = new Date(mon); to.setDate(to.getDate() + DAYS_AHEAD);
  const fmt = d => Utilities.formatDate(d, tz, 'yyyy-MM-dd');
  try {
    const events = calendar_().getEvents(from, to).map(ev => {
      const allDay = ev.isAllDayEvent();
      return {
        id: ev.getId(),
        summary: ev.getTitle(),
        colorId: String(ev.getColor() || ''),
        start: allDay ? { date: fmt(ev.getAllDayStartDate()) } : { dateTime: Utilities.formatDate(ev.getStartTime(), tz, "yyyy-MM-dd'T'HH:mm") },
        end: allDay ? { date: fmt(ev.getAllDayEndDate()) } : {}
      };
    });
    applyCalendar_(st, events, fmt(from), fmt(to));
    const booked = {}; st.timeOff.forEach(t => { if (t.calEventId) booked[t.calEventId] = 1; });
    st.calAway = events.filter(ev => ev.colorId === '8' && ev.summary && !booked[ev.id]).map(ev => {
      const f = ev.start.date || ev.start.dateTime.slice(0, 10);
      const t = ev.end.date ? addDays_(ev.end.date, -1) : f;
      return { title: ev.summary.trim(), from: f, to: t < f ? f : t };
    });
    st.calSync = Date.now();
  } catch (err) {
    st.calError = String(err && err.message || err);
  }
  st.timeOff = st.timeOff.filter(t => t.status === 'approved').map(t => ({ name: t.name, from: t.from, to: t.to, status: 'approved' }));
  return st;
}

/* same matching rules the board uses: jobsite name in the event title, or a builder with only one job */
function wordIn_(t, w) { return new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test(t); }
function matchJob_(st, title) {
  const t = title.toLowerCase(); let best = null;
  st.jobs.forEach(j => {
    // the jobsite name, plus any other names it goes by on the calendar ("Vara" for Vara Apartments)
    [j.name].concat(String(j.aka || '').split(',')).forEach(x => { const n = String(x || '').trim().toLowerCase(); if (n && wordIn_(t, n) && (!best || n.length > best.n.length)) best = { j: j, n: n }; });
  });
  if (best) best = best.j;
  if (best) return best;
  const hits = st.jobs.filter(j => { const b = (j.builder || '').toLowerCase(); return b && wordIn_(t, b); });
  return hits.length === 1 ? hits[0] : null;
}
function addDays_(k, n) { const p = k.split('-'); const d = new Date(+p[0], +p[1] - 1, +p[2] + n); return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function weekday_(k) { const p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).getDay(); }
function eventDays_(ev) {
  const out = [], s = ev.start || {}, e = ev.end || {};
  if (s.date) {
    const all = []; let k = s.date; const end = e.date || addDays_(k, 1);
    while (k < end) { const w = weekday_(k); all.push(k); if (w !== 0 && w !== 6) out.push(k); k = addDays_(k, 1); }
    if (!out.length) return all;   // booked only on a Saturday / Sunday: that's weekend work, show it
  }
  else if (s.dateTime) out.push(s.dateTime.slice(0, 10));
  return out;
}
function newItem_() { return { id: Utilities.getUuid().slice(0, 8), jobId: '', type: 'install', start: '', area: '', crew: [], lead: '', leaveOff: '', tasks: '', measure: '', bring: '', notes: '' }; }
function applyCalendar_(st, events, from, to) {
  const keep = {}, have = {};
  Object.keys(st.days).forEach(k => { if (k < from || k >= to) return; (st.days[k].items || []).forEach(it => { if (it.calId) have[it.calId] = it; }); });
  // an event moved to another day keeps what was typed on its card (crew, notes, leave-offs)
  const live = {}, loose = {};
  events.forEach(ev => { if (ev.colorId !== '8' && (ev.summary || '').trim()) eventDays_(ev).forEach(k => { live[ev.id + '@' + k] = 1; }); });
  Object.keys(have).sort().forEach(cid => { if (!live[cid]) { const id = cid.slice(0, cid.lastIndexOf('@')); (loose[id] = loose[id] || []).push(cid); } });
  events.forEach(ev => {
    if (ev.colorId === '8') return;
    const title = (ev.summary || '').trim(); if (!title) return;
    eventDays_(ev).forEach(k => {
      if (k < from || k >= to) return;
      const cid = ev.id + '@' + k; let it = have[cid];
      const j = matchJob_(st, title), type = ev.colorId ? (COLOR_TYPE[ev.colorId] || 'other') : (/\baway\b/i.test(title) ? 'other' : 'deficiency');   // calendar's default colour = deficiency
      if (!it) {
        const old = (loose[ev.id] || []).shift();
        if (old) { it = have[old]; const ok = old.slice(old.lastIndexOf('@') + 1); st.days[ok].items = st.days[ok].items.filter(x => x !== it); if (!st.days[ok].items.length && !st.days[ok].note) delete st.days[ok]; }
        else it = newItem_();
        it.calId = cid; if (!st.days[k]) st.days[k] = { note: '', items: [] }; st.days[k].items.push(it); have[cid] = it;
      }
      it.jobId = j ? j.id : ''; it.jobName = j ? '' : title; it.type = type; it.calTitle = title;
      if (ev.start && ev.start.dateTime) { const hm = ev.start.dateTime.slice(11, 16).split(':'); let h = +hm[0]; const t = ((h + 11) % 12 + 1) + ':' + hm[1] + (h < 12 ? ' a.m.' : ' p.m.');
        if (!it.start || it.start === it.calStart) it.start = t;   // follows the calendar unless a time was typed on the card
        it.calStart = t; }
      keep[cid] = 1;
    });
  });
  Object.keys(st.days).forEach(k => {
    if (k < from || k >= to) return;
    st.days[k].items = (st.days[k].items || []).filter(it => !it.calId || keep[it.calId]);
    if (!st.days[k].items.length && !st.days[k].note) delete st.days[k];
  });
}

/* approved time off goes on the Ridgeway Schedule as a grey all-day AWAY event */
function ymdDate_(k) { const p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function addAwayEvent_(x) {
  const ev = calendar_().createAllDayEvent('AWAY - ' + x.name, ymdDate_(x.from), ymdDate_(addDays_(x.to, 1)), { description: (x.note ? x.note + '\n' : '') + 'Booked through the Crew Job Board' });
  ev.setColor('8');
  return ev.getId();
}
function removeAwayEvent_(id) {
  const ev = calendar_().getEventById(id);
  if (ev) ev.deleteEvent();
}
function emailRequest_(x) {
  const fmtD = k => Utilities.formatDate(ymdDate_(k), Session.getScriptTimeZone(), 'EEE MMM d');
  const when = x.from === x.to ? fmtD(x.from) : fmtD(x.from) + ' – ' + fmtD(x.to);
  MailApp.sendEmail({
    to: NOTIFY_EMAIL,
    name: 'Time Off Request Line',
    subject: 'Time off request: ' + x.name + ' · ' + when,
    htmlBody: '<p><b>' + h_(x.name) + '</b> has asked for time off.</p>' +
      '<p><b>When:</b> ' + when + '<br><b>Reason:</b> ' + (x.note ? h_(x.note) : '—') + '</p>' +
      '<p><a href="' + APP_URL + '#off">Open the Time Off tab</a> (tap the logo 5 times to unlock) to approve or decline.</p>'
  });
}
function h_(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function withLock_(fn) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Run this once from the editor to grant calendar + Drive access and check everything works. */
function testSetup() {
  const st = boardWithCalendar_();
  const n = Object.keys(st.days).reduce((a, k) => a + st.days[k].items.length, 0);
  Logger.log('Calendar: ' + calendar_().getName() + ' · ' + n + ' site cards · ' + st.jobs.length + ' jobsites' + (st.calError ? ' · ERROR ' + st.calError : ''));
}
