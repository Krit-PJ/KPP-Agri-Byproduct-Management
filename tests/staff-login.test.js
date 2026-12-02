/* ABM 1.9.0 — officer sign-in separated from the central identity (Agri-Risk Map).
   Officers register and sign in with the phone number at ABM only (one call); approval, lockout, admin_log,
   remembered device (30 days) and the Green Gain Hub farmer/buyer block stay. Mini/Super keep username + password. */
const { load, Sheet, HEADERS } = require('./helpers/gas-mock');
function assert(v, m) { if (!v) throw new Error(m); }
let n = 0; const check = (v, m) => { n++; assert(v, m); };

const calls = [];
const marketUsers = [];
const urlFetch = { fetch: (url, opts) => {
  const b = JSON.parse(opts.payload); calls.push(b.action);
  let out;
  if (b.action === 'abm_feed') {
    out = { ok: true, data: { apiVersion: '2.9.0', farmers: { headers: HEADERS.farmers, rows: [] }, buyers: { headers: HEADERS.buyers, rows: [] },
      marketPhones: marketUsers.map((ph) => require('crypto').createHash('sha256').update(ph, 'utf8').digest('hex')) } };
  } else out = { ok: false, error: 'unknown' };
  return { getContentText: () => JSON.stringify(out), getResponseCode: () => 200 };
} };

// SSO_MODE left over in Script Properties must not matter any more
const env = load({ urlFetch, sheets: { Config: new Sheet('Config', [HEADERS.Config]) }, props: { SUPER_ADMIN_USERNAME: 'krit', SUPER_ADMIN_PASSWORD: 'Super12345', SSO_MODE: 'required' } });
const { post, sheets, api, props } = env;
console.log = () => {};
api.setupSystem();
const ok = (r, m) => { assert(r.ok, m + ': ' + r.error); return r.result; };
const bad = (r, re, m) => { n++; assert(!r.ok && re.test(r.error), m + ': ' + JSON.stringify(r)); };
const T = ok(post('adminLoginServer', [{ username: 'krit', password: 'Super12345' }]), 'super password login').token;

/* 1. register → pending → approve → sign in by phone (no ticket, no call to Agri-Risk) */
const reg = { name: 'มานี ใหม่ใจ', phone: '087-777-7777', officeType: 'district', district: '6204', province: 'กำแพงเพชร' };
let r = post('staffRegisterServer', [reg]);
check(r.ok && r.result.status === 'pending' && !r.result.token, 'registration without a ticket waits for approval: ' + JSON.stringify(r));
check(sheets.admins.rows.some((x) => x[10] === '0877777777' && x[3] === 'pending' && x[15] === 'self'), 'stored as pending');
check(sheets.admin_log.rows.some((x) => x[4] === 'staff_register' && /รออนุมัติ/.test(x[5]) && !/ตัวตนกลาง/.test(x[5])), 'registration logged');
bad(post('staffRegisterServer', [reg]), /ลงทะเบียนแล้ว/, 'one account per phone');
bad(post('staffLoginServer', [{ phone: '0877777777' }]), /รอผู้ดูแลระบบ/, 'pending: cannot sign in yet (even with SSO_MODE=required left in properties)');
const me = ok(post('adminsListServer', [], T), 'list').find((a) => a.phone === '0877777777');
ok(post('adminSaveServer', [{ username: me.username, name: me.name, phone: me.phone, role: 'admin', status: 'active', officeType: 'district', district: '6204' }], T), 'approve');
r = post('staffLoginServer', [{ phone: '0877777777' }]);
check(r.ok && /^[0-9a-f]{64}$/.test(r.result.token) && r.result.role === 'admin' && r.result.district === '6204' && !r.result.device, 'approved officer signs in by phone, no device key unless asked');
check(sheets.admin_log.rows.some((x) => /เข้าสู่ระบบด้วยหมายเลขโทรศัพท์/.test(x.join(' '))), 'sign-in written to admin_log');
check(!calls.some((a) => /^id_/.test(a)), 'nothing sent to the central identity: ' + calls.join(','));

/* 2. remembered device: one call, signed, voided by "sign out everywhere" and by suspension */
r = post('staffLoginServer', [{ phone: '0877777777', remember: true }]);
const dev = r.result.device, uname = r.result.username;
check(/^v1\|[a-z0-9._-]+\|\d+\|\d+\|[A-Za-z0-9_-]+$/.test(dev) && r.result.deviceDays === 30, 'device key issued: ' + dev);
r = post('deviceResumeServer', [{ device: dev }]);
check(r.ok && /^[0-9a-f]{64}$/.test(r.result.token) && r.result.role === 'admin', 'resume in one call');
bad(post('deviceResumeServer', [{ device: dev.replace('|' + uname + '|', '|krit|') }]), /DEVICE_EXPIRED/, 'a key edited to another account is refused');
ok(post('deviceForgetAllServer', [], r.result.token), 'sign out everywhere');
bad(post('deviceResumeServer', [{ device: dev }]), /DEVICE_EXPIRED/, 'old keys void after sign out everywhere');
const dev2 = ok(post('staffLoginServer', [{ phone: '0877777777', remember: true }]), 'sign in again').device;
const row = sheets.admins.rows.find((x) => x[0] === uname); row[3] = 'disabled';
bad(post('deviceResumeServer', [{ device: dev2 }]), /ระงับ/, 'a suspended account cannot resume');
bad(post('staffLoginServer', [{ phone: '0877777777' }]), /ระงับ/, 'a suspended account cannot sign in');
row[3] = 'active';

/* 3. farmers and buyers of Green Gain Hub cannot register or sign in here */
marketUsers.push('0822222222'); env.marketChanged();
bad(post('staffRegisterServer', [{ ...reg, phone: '0822222222' }]), /^MARKET_ACCOUNT:/, 'GGH user cannot register as an officer');
bad(post('staffLoginServer', [{ phone: '0822222222' }]), /^MARKET_ACCOUNT:/, 'GGH user is pointed to Green Gain Hub at sign-in');
bad(post('staffLoginServer', [{ phone: '0899999999' }]), /ลงทะเบียนเจ้าหน้าที่ก่อน/, 'unknown number: register first');

/* 3b. 1.9.1: speed — a number not in Green Gain Hub is answered from the cache, never a forced refetch of the whole feed */
let feeds = calls.filter((a) => a === 'abm_feed').length;
r = post('staffRegisterServer', [{ ...reg, phone: '0844444444' }]);
check(r.ok && r.result.status === 'pending' && calls.filter((a) => a === 'abm_feed').length === feeds, 'genuine registration: no feed fetch (cached list)');
bad(post('staffLoginServer', [{ phone: '0812340000' }]), /ลงทะเบียนเจ้าหน้าที่ก่อน/, 'typo number answered');
check(calls.filter((a) => a === 'abm_feed').length === feeds, 'typo number: no feed fetch');
bad(post('staffRegisterServer', [{ ...reg, name: 'x', phone: '0844444445' }]), /ชื่อและนามสกุล/, 'a form error is answered before the Green Gain Hub check');

/* 4. Mini / Super keep username + password and cannot sign in by phone */
ok(post('adminSaveServer', [{ username: 'mini1', name: 'มินิ หนึ่ง', role: 'mini', password: 'Mini12345', phone: '0866666666' }], T), 'mini created');
bad(post('staffLoginServer', [{ phone: '0866666666' }]), /ชื่อผู้ใช้และรหัสผ่าน/, 'Mini cannot sign in by phone');
ok(post('adminLoginServer', [{ username: 'mini1', password: 'Mini12345' }]), 'mini password login unchanged');

/* 5. lockout after repeated unknown numbers */
for (let i = 0; i < 8; i++) post('staffLoginServer', [{ phone: '0811110000' }]);
bad(post('staffLoginServer', [{ phone: '0811110000' }]), /15 นาที/, 'repeated failures are locked for 15 minutes');

/* 6. the old SSO methods are gone */
['ssoStaffLoginServer', 'ssoProvisionServer', 'ssoLoginServer'].forEach((m) => bad(post(m, [{ ticket: 'a.b' }]), /Method not allowed/, 'removed: ' + m));
const h = JSON.parse((api.doGet({ parameter: { api: 'v1', endpoint: 'health' } }), env.out().body));
check(h.system === 'ABM' && h.apiVersion === '1.9.1', 'health shows ABM 1.9.1: ' + h.apiVersion);

/* 7. pages: one call, no central-identity scripts */
const fs = require('fs'), path = require('path');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', 'frontend', f), 'utf8');
const sa = rd('assets/staff-auth.js'), idx = rd('index.html'), adm = rd('admin.html'), aj = rd('assets/admin.js');
check(/call\('staffLoginServer', \{ phone: p, remember \}\)/.test(sa) && !/ABM_SSO|KPP_ID|ticket/.test(sa), 'staff-auth: phone sign-in in one call');
check(![idx, adm].some((h) => /kpp-id\.js|sso-client\.js/.test(h)) && !fs.existsSync(path.join(__dirname, '..', 'frontend', 'assets', 'sso-client.js')), 'pages load no central-identity scripts');
check(!/ABM_SSO|KPP_ID|ssoAuto|SsoPrev/.test(aj + idx), 'no SSO calls left in the pages');

console.info('PASS: ' + n + ' checks — ABM 1.9.0 officer phone sign-in (separated from the central identity)');
