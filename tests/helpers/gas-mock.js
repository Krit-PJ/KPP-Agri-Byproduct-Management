// Minimal Google Apps Script runtime for running apps-script/*.gs in Node (ABM 1.0.0).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Sheet {
  constructor(name, rows) { this.name = name; this.rows = rows || []; }
  ensure(r, c) { while (this.rows.length < r) this.rows.push([]); while (this.rows[r - 1].length < c) this.rows[r - 1].push(''); }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return this.rows.length ? Math.max(...this.rows.map((r) => r.length)) : 0; }
  setFrozenRows(n) { this.frozen = n; }
  getFrozenRows() { return this.frozen || 0; }
  getName() { return this.name; }
  setName(n) { const ss = this.ss; if (ss) { delete ss[this.name]; ss[n] = this; } this.name = n; return this; }
  copyTo(book) { const c = new Sheet('Copy of ' + this.name, this.rows.map((r) => r.slice())); c.ss = book.__sheets; book.__sheets[c.name] = c; return c; }
  appendRow(r) { this.rows.push(r.slice()); }
  getRange(row, col, nr = 1, nc = 1) {
    if (typeof row === 'string') return { setNumberFormat() { return this; } };
    const sh = this;
    return {
      getValue() { return ((sh.rows[row - 1] || [])[col - 1] ?? ''); },
      getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => ((sh.rows[row - 1 + i] || [])[col - 1 + j] ?? ''))); },
      getDisplayValues() { return this.getValues().map((r) => r.map((v) => String(v ?? ''))); },
      setValues(v) { v.forEach((r, i) => r.forEach((x, j) => { sh.ensure(row + i, col + j); sh.rows[row - 1 + i][col - 1 + j] = x; })); return this; },
      setValue(x) { sh.ensure(row, col); sh.rows[row - 1][col - 1] = x; return this; },
      setNumberFormat() { return this; },
      setFormula(x) { return this.setValue(x); }
    };
  }
}

const HEADERS = {
  users: ['Telephone', 'Password', 'Status', 'Name', 'System', 'Consent', 'Consent_Timestamp', 'Created_At', 'Updated_At'],
  farmers: ['ID', 'Timestamp', 'Name', 'Surname', 'Phone', 'Crop', 'Plant_Date', 'Havest_Date', 'Area (ไร่-งาน-ตร.ว.)', 'Lat', 'Lng', 'Stasus', 'Owner_Telephone', 'Material_Type', 'Material_Other', 'Map_Expire_Date', 'Map_Visible', 'Updated_At'],
  buyers: ['ID', 'Timestamp', 'Name', 'Surname', 'Phone', 'Lat', 'Lng', 'Material', 'Quality', 'Price', 'Capacity', 'Status', 'Owner_Telephone', 'Material_Type', 'Material_Other', 'Updated_At', 'Purchase_After_Harvest_Days'],
  Config: ['Parameter', 'Value', 'Unit', 'Description']
};

/** Installs globals and loads the .gs files. Returns { api, sheets, props, cache, out() }. */
function load(options) {
  options = options || {};
  const sheets = Object.assign({
    users: new Sheet('users', [HEADERS.users]),
    farmers: new Sheet('farmers', [HEADERS.farmers]),
    buyers: new Sheet('buyers', [HEADERS.buyers]),
    Config: new Sheet('Config', [HEADERS.Config]),
    Research_Refs: new Sheet('Research_Refs', [['ID', 'Type', 'SubType', 'BioRate', 'PriceMin', 'PriceMax', 'PriceAvg', 'Source']])
  }, options.sheets || {});
  // ABM 1.0.0: the farmers / buyers sheets stand for Green Gain Hub's data, served by a simulated feed (UrlFetchApp below).
  // 1.2.0: ABM defaults to SSO required; most tests run the old phone path (SSO_MODE off) — sso.test.js sets required itself.
  // 1.8.0: tests written for the fixed ตัน/ไร่ values skip the one-time switch to the สกว. values; biomass.test.js runs it (migrateBiomass: true)
  const props = Object.assign(options.unlinked ? {} : { GGH_FEED_KEY: 'test-feed-key' }, { SSO_MODE: 'off' }, options.migrateBiomass ? {} : { GHG_BIOMASS_V180: 'skipped-in-test' }, options.props || {});
  const feed = { calls: 0, down: false, key: 'test-feed-key', posts: [], market: null };   // key = what Green Gain Hub accepts
  const cache = new Map();
  let last = null;
  const signed = (b) => [...b].map((x) => (x > 127 ? x - 256 : x));
  // ABM 1.0.0: options.gghSheets = a separate Green Gain Hub database (for the migration test); otherwise one shared set.
  const book = (id, set) => ({ __sheets: set, getId: () => id, getSheetByName: (n) => set[n] || null, insertSheet: (n) => { const sh = new Sheet(n); sh.ss = set; return (set[n] = sh); },
    getSheets: () => Object.values(set), deleteSheet: (sh) => { delete set[sh.name]; } });
  global.SpreadsheetApp = { openById: (id) => (options.gghSheets && id === '1TU2kC7kzJbb9JZzo4m7D3eOmcW8Ra_osic33rolE-Hw' ? book(id, options.gghSheets) : book('SS', sheets)) };
  // Drive: one parent folder holding the database, folders and files kept in memory.
  const drive = { files: {}, folders: {}, n: 0 };
  const iter = (list) => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
  const makeFolder = (name) => {
    const id = 'fo' + (++drive.n);
    const f = { id, name, children: [], getId: () => id, getName: () => name,
      getFoldersByName: (n) => iter(f.children.filter((c) => c.name === n)),
      createFolder: (n) => { const c = makeFolder(n); f.children.push(c); return c; },
      createFile: (blob) => { const fid = 'fi' + (++drive.n); drive.files[fid] = { id: fid, blob, trashed: false, folder: id }; return { getId: () => fid }; } };
    drive.folders[id] = f; return f;
  };
  const root = makeFolder('7. Green Gain Hub');
  global.DriveApp = {
    getFileById: (id) => {
      if (id === 'SS') return { getParents: () => iter([root]) };
      const f = drive.files[id]; if (!f) throw new Error('No item with the given ID could be found');
      return { getBlob: () => ({ getContentType: () => f.blob.mime, getBytes: () => f.blob.bytes }), setTrashed: (t) => { f.trashed = !!t; } };
    },
    getFolderById: (id) => { if (!drive.folders[id]) throw new Error('No folder'); return drive.folders[id]; },
    getRootFolder: () => root
  };
  global.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; } }) };
  global.CacheService = { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k), removeAll: (ks) => ks.forEach((k) => cache.delete(k)),
    putAll: (o) => Object.keys(o).forEach((k) => cache.set(k, o[k])), getAll: (ks) => { const o = {}; ks.forEach((k) => { if (cache.has(k)) o[k] = cache.get(k); }); return o; } }) };
  global.LockService = { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) };
  global.Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (a, s) => signed(crypto.createHash(a).update(String(s), 'utf8').digest()),
    base64EncodeWebSafe: (b) => (typeof b === 'string' ? Buffer.from(b, 'utf8') : Buffer.from(b.map((x) => x & 255))).toString('base64url'),
    computeHmacSha256Signature: (v, k) => signed(crypto.createHmac('sha256', String(k)).update(String(v), 'utf8').digest()),
    getUuid: () => crypto.randomUUID(),
    base64Decode: (s) => [...Buffer.from(s, 'base64')].map((x) => (x > 127 ? x - 256 : x)),
    base64Encode: (b) => Buffer.from(b.map((x) => x & 255)).toString('base64'),
    newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
    formatDate: (d, tz, f) => {
      const x = new Date(d), p = (n) => String(n).padStart(2, '0');
      if (f === 'yyyyMMddHHmmss') return `${x.getFullYear()}${p(x.getMonth() + 1)}${p(x.getDate())}${p(x.getHours())}${p(x.getMinutes())}${p(x.getSeconds())}`;
      if (f === 'yyyy-MM') return `${x.getFullYear()}-${p(x.getMonth() + 1)}`;
      if (f === 'yyyyMMddHHmmss') return '';
      const date = `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
      return f === 'yyyy-MM-dd' ? date : `${date} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
    }
  };
  global.Session = { getScriptTimeZone: () => 'Asia/Bangkok' };
  global.ScriptApp = { getProjectTriggers: () => [], deleteTrigger() {} };
  global.ContentService = { MimeType: { JSON: 'json', JAVASCRIPT: 'js' }, createTextOutput: (b) => (last = { body: b, setMimeType(m) { this.mime = m; return this; } }) };
  const rows = (sh) => (sh && sh.rows.length > 1 ? sh.rows.slice(1) : []);
  const feedReply = (opts) => {
    const body = JSON.parse((opts && opts.payload) || '{}');
    feed.calls++;
    let out;
    if (feed.down) return { getResponseCode: () => 503, getContentText: () => 'down' };
    if (body.key !== feed.key || ['abm_feed', 'abm_config', 'abm_report'].indexOf(body.action) < 0) out = { ok: false, error: 'Invalid feed key' };
    else if (body.action === 'abm_report') {
      // 1.3.0: Green Gain Hub 3.2.0 executive report (simulated: feed.report(body), set by the test)
      feed.posts.push(body);
      out = feed.report ? { ok: true, data: feed.report(body) } : { ok: false, error: 'Invalid action' };
    }
    else if (body.action === 'abm_config') {
      // 1.1.0: Green Gain Hub 2.8.0 market listing rule (simulated: feed.market, set by the test)
      feed.posts.push(body);
      if (body.hideAfterHarvestDays !== undefined) feed.market = Object.assign({}, feed.market || {}, { hideAfterHarvestDays: body.hideAfterHarvestDays });
      out = { ok: true, data: Object.assign({ hideAfterHarvestDays: 20, startDate: '2026-11-21', listedPlots: 0, hiddenPlots: 0, hidden: [] }, feed.market || {}) };
    }
    else {
      // 1.4.0: the feed is per province — this office's sheets are province 62; others come from feed.provinces[code]
      feed.feedProvinces = (feed.feedProvinces || []).concat([body.province || '']);
      const other = body.province && body.province !== '62' ? ((feed.provinces || {})[body.province] || { farmers: [], buyers: [] }) : null;
      out = { ok: true, data: Object.assign({ apiVersion: '2.6.0', generatedAt: new Date().toISOString(), province: body.province || '62',
      farmers: { headers: HEADERS.farmers, rows: other ? other.farmers : rows(sheets.farmers) }, buyers: { headers: HEADERS.buyers, rows: other ? other.buyers : rows(sheets.buyers) } },
      feed.market ? { market: feed.market } : {},
      // 1.2.0: SHA-256 of Green Gain Hub user phones (farmers/buyers), as GGH 2.9.0 sends them
      { marketPhones: (feed.marketUsers || []).map((ph) => crypto.createHash('sha256').update(ph, 'utf8').digest('hex')) }) };
    }
    const text = JSON.stringify(out);
    return { getResponseCode: () => 200, getContentText: () => text };
  };
  global.UrlFetchApp = options.urlFetch || { fetch: (url, opts) => feedReply(opts), fetchAll: () => { throw new Error('no network in tests'); } };
  const dir = path.join(__dirname, '..', '..', 'apps-script');
  const files = options.files || ['Districts.gs', 'Code.gs', 'Ggh.gs', 'Migrate.gs', 'Admin.gs', 'Crops.gs', 'Counter.gs', 'Reports.gs', 'Ghg.gs', 'Residue.gs', 'Staff.gs', 'Balance.gs', 'Sso.gs'];
  const src = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const names = options.expose || [];
  // __newExecution resets per-execution globals (Apps Script starts every request with a fresh global scope).
  const api = new Function(src + '; return { doGet, doPost, setupSystem, __newExecution: function () { GGH_FEED_MEMO_ = {}; GGH_FEED_STATUS_ = null; }' + names.map((n) => ', ' + n).join('') + ' };')();
  const fresh = () => api.__newExecution();
  return {
    api, sheets, props, cache, Sheet, drive, feed,
    out: () => last,
    /** Market data changed in Green Gain Hub: drop the 5-minute feed cache (as if 5 minutes passed). */
    marketChanged() { fresh(); ['fresh', 'stale'].forEach((k) => cache.delete('gghfeed:v2:62:' + k + ':n')); cache.delete('ggh_mp:v1:n'); },
    post(method, args, token) { fresh(); api.doPost({ postData: { contents: JSON.stringify({ method, args: args || [], token }) } }); return JSON.parse(last.body); },
    /** 1.2.0: officer self-registration waits for approval — register, approve (as a Mini/Super would), then sign in by phone. */
    officer(input) {
      const post = (m, a, t) => { fresh(); api.doPost({ postData: { contents: JSON.stringify({ method: m, args: a || [], token: t }) } }); return JSON.parse(last.body); };
      const r = post('staffRegisterServer', [input]);
      if (!r.ok) return r;
      const row = sheets.admins.rows.find((x, i) => i > 0 && String(x[10]).replace(/\D/g, '') === String(input.phone).replace(/\D/g, ''));
      if (row) row[3] = 'active';
      return post('staffLoginServer', [{ phone: input.phone }]);
    },
    get(params) { fresh(); api.doGet({ parameter: params }); return last.mime === 'json' ? JSON.parse(last.body) : last.body; }
  };
}

module.exports = { load, Sheet, HEADERS };
