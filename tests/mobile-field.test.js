/* ABM 1.9.0 — field use on a phone: a record resent after a weak-signal timeout is not saved twice, requests never hang,
   the form survives a tab reload (draft), photos are smaller, printing keeps its styling on phones, and the officer page
   can be added to the home screen. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const { load, Sheet, HEADERS } = require('./helpers/gas-mock');
function assert(v, m) { if (!v) throw new Error(m); }
let n = 0; const check = (v, m) => { n++; assert(v, m); };
const env = load({ sheets: { Config: new Sheet('Config', [HEADERS.Config]) }, props: { SUPER_ADMIN_USERNAME: 'krit', SUPER_ADMIN_PASSWORD: 'Super12345' } });
const { post, sheets } = env;
const ok = (r, m) => { assert(r.ok, m + ': ' + r.error); return r.result; };
console.log = () => {};
env.api.setupSystem();

/* 1. same request key → one record (the first answer was lost on the way back) */
env.officer({ name: 'วิชัย เกษตรอำเภอ', phone: '0833333333', officeType: 'district', district: '6204', province: 'กำแพงเพชร' });
const D = ok(post('staffLoginServer', [{ phone: '0833333333' }]), 'officer').token;
const photo = [{ name: 'a.jpg', mime: 'image/jpeg', data: '/9j/4AAQ' }];
const rec = { date: '2026-11-10', photos: photo, confirmed: true, subdistrict: '620403', crop: 'rice', method: 'อัดฟางก้อน', area: 12, requestId: 'mabc123-x1y2z3' };
const count = () => sheets.residue_records.rows.filter((r) => r[27] === 'active').length;
const before = count();
const a = ok(post('residueSaveServer', [rec], D), 'first send');
const b = ok(post('residueSaveServer', [rec], D), 'resend');
check(count() === before + 1 && a.id === b.id && b.duplicate === true && /ไม่บันทึกซ้ำ/.test(b.message), 'resend returns the first record, nothing added');
ok(post('residueSaveServer', [{ ...rec, requestId: 'mabc123-other1' }], D), 'a new key is a new record');
ok(post('residueSaveServer', [{ ...rec, requestId: undefined }], D), 'no key (older page) still saves');
check(count() === before + 3, 'two more records');
check(sheets.admin_log.rows.filter((r) => r[4] === 'residue_create').length === 3, 'the resend is not logged as a new record');

/* 2. pages */
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', 'frontend', f), 'utf8');
const aj = rd('assets/admin.js'), adm = rd('admin.html'), idx = rd('index.html');
new vm.Script(aj, { filename: 'admin.js' });
check(/new AbortController\(\)/.test(aj) && /SLOW_METHODS\[method\] \? 120000 : 45000/.test(aj) && /navigator\.onLine === false/.test(aj), 'requests time out (45 s / 120 s) with a plain message; offline is said at once');
check(/requestId: res\.editing \? undefined : \(res\.requestId \|\| \(res\.requestId = newRequestId\(\)\)\)/.test(aj) && /res\.requestId = ''; clearDraft\(\);/.test(aj), 'one request key per record being filled in');
check(/const DRAFT_KEY = 'abm_rec_draft'/.test(aj) && /restoreDraft\(\);/.test(aj) && /d\.user !== state\.me\.username/.test(aj) && /localStorage\.removeItem\('abm_rec_draft'\)/.test(aj), 'draft kept on the device, per officer, cleared on sign-out');
check(/let max = 1280, q = 0\.78/.test(aj) && /out\.length < 550000/.test(aj), 'photos ≤ 1280 px, about 400 KB');
check(/addEventListener\('afterprint', done\)/.test(aj), 'print styling stays until the print dialog closes (phones)');
check(/id="recPhotoInput" accept="image\/\*" multiple>/.test(adm) && !/capture="environment"/.test(adm), 'camera or gallery (photos taken earlier without signal)');
check([adm, idx].every((h) => /font-awesome[^"]+" media="print" onload="this\.media='all'"/.test(h) && /<noscript>/.test(h)), 'icon and font CSS do not block the first paint');
const man = JSON.parse(rd('assets/abm-staff.webmanifest'));
check(adm.includes('rel="manifest" href="assets/abm-staff.webmanifest"') && adm.includes('rel="apple-touch-icon" href="assets/abm-icon-180.png"') && man.start_url.startsWith('../admin.html') && man.display === 'standalone' &&
  man.icons.every((i) => fs.existsSync(path.join(__dirname, '..', 'frontend', 'assets', i.src))), 'add to home screen opens the officer page');

console.info('PASS: ' + n + ' checks — ABM 1.9.0 field use on a phone');
