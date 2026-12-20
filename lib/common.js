const crypto = require('crypto');

const DB_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const DB_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const DAY = 86400000;

// รหัสผ่านเข้าหน้าเว็บ (แก้ตรงนี้ได้ หรือตั้ง ADMIN_PASSWORD ใน Vercel เพื่อใช้แทน)
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Bosswing56';

/* ---------- ฐานข้อมูลจำลองสำหรับรันในเครื่อง (ไม่ต้องมี Redis) ---------- */
// ถ้าไม่ได้ตั้ง KV_REST_API_URL และไม่ได้รันบน Vercel จะเก็บข้อมูลลงไฟล์ .dev-db.json แทน
const LOCAL = !DB_URL && !process.env.VERCEL;
const fs = require('fs'), DB_FILE = require('path').join(__dirname, '..', '.dev-db.json');
let db = {}; try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch {}
function local([op, ...a]) {
  let out;
  switch (op.toUpperCase()) {
    case 'GET': out = db[a[0]] ?? null; break;
    case 'SET': db[a[0]] = a[1]; out = 'OK'; break;
    case 'MGET': out = a.map((k) => db[k] ?? null); break;
    case 'SADD': db[a[0]] = db[a[0]] || []; a.slice(1).forEach((m) => db[a[0]].includes(m) || db[a[0]].push(m)); out = 1; break;
    case 'SREM': db[a[0]] = (db[a[0]] || []).filter((m) => !a.slice(1).includes(m)); out = 1; break;
    case 'SMEMBERS': out = db[a[0]] || []; break;
    case 'SCARD': out = (db[a[0]] || []).length; break;
    case 'DEL': a.forEach((k) => delete db[k]); out = a.length; break;
    default: throw new Error('local db ไม่รองรับคำสั่ง ' + op);
  }
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch {}
  return out;
}

/* ---------- Redis (Upstash REST) ---------- */
async function call(path, body) {
  if (!DB_URL || !DB_TOKEN) throw new Error('ยังไม่ได้ตั้งค่าฐานข้อมูล (UPSTASH_REDIS_REST_URL / TOKEN)');
  const r = await fetch(DB_URL + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + DB_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok || (j && j.error)) throw new Error((j && j.error) || 'database error');
  return j;
}
async function redis(cmd) { return LOCAL ? local(cmd) : (await call('', cmd)).result; }
async function pipeline(cmds) {
  if (!cmds.length) return [];
  if (LOCAL) return cmds.map(local);
  const res = await call('/pipeline', cmds);
  return res.map((x) => {
    if (x.error) throw new Error(x.error);
    return x.result;
  });
}
const parse = (v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };

/* ---------- Response helpers ---------- */
function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(JSON.stringify(obj));
}
function wrap(fn) {
  return async (req, res) => {
    try { await fn(req, res); }
    catch (e) { json(res, 500, { error: e.message || 'server error' }); }
  };
}

/* ---------- Auth (admin cookie) ---------- */
const secret = () => process.env.SESSION_SECRET || ADMIN_PASSWORD + '::key-vault';
const sign = (v) => crypto.createHmac('sha256', secret()).update(v).digest('hex');
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();

function checkPassword(input) {
  return crypto.timingSafeEqual(sha(input), sha(ADMIN_PASSWORD));
}
function makeSession() {
  const exp = String(Date.now() + 7 * DAY);
  return exp + '.' + sign(exp);
}
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function isAuthed(req) {
  if (!secret()) return false;
  const c = cookies(req).session;
  if (!c) return false;
  const [exp, sig] = c.split('.');
  if (!exp || !sig) return false;
  const good = sign(exp);
  if (sig.length !== good.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return false;
  return Number(exp) > Date.now();
}
function requireAuth(req, res) {
  if (isAuthed(req)) return true;
  json(res, 401, { error: 'กรุณาเข้าสู่ระบบ' });
  return false;
}

/* ---------- Keys ---------- */
function genKey() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = () => Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('');
  return [part(), part(), part(), part()].join('-');
}
const genId = () => crypto.randomBytes(5).toString('hex');

// สถานะของคีย์: ยังไม่ใช้ (ยังไม่เริ่มนับ) / ใช้งานอยู่ / หมดอายุ
function timeInfo(k, now = Date.now()) {
  if (!k.expiresAt) return { state: 'unused', days_left: k.days, hours_left: k.days * 24 };
  const ms = k.expiresAt - now;
  if (ms <= 0) return { state: 'expired', days_left: 0, hours_left: 0 };
  return { state: 'active', days_left: Math.ceil(ms / DAY), hours_left: Math.ceil(ms / 3600000) };
}

/* ---------- โดเมนสาธารณะของเว็บ (ใช้ฝังในสคริปต์ที่แจกให้ผู้เล่น) ---------- */
// ห้ามใช้ req.headers.host ตรงๆ เพราะถ้าแอดมินเปิดเว็บผ่าน URL เฉพาะของ deployment
// รอบใดรอบหนึ่ง (เช่น "ชื่อ-xxxxxxx-ทีม.vercel.app" ที่ Vercel มักล็อกด้วยระบบ Authentication)
// ลิงก์นั้นจะหลุดไปฝังอยู่ในสคริปต์ที่ Roblox เรียกไม่ได้เลย
// ลำดับความสำคัญ: PUBLIC_SITE_URL ที่ตั้งเอง > โดเมนหลักถาวรของ Vercel > host จาก request (รันในเครื่อง)
function publicHost(req) {
  if (process.env.PUBLIC_SITE_URL) return process.env.PUBLIC_SITE_URL.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return req.headers['x-forwarded-host'] || req.headers.host;
}

/* ---------- ตรวจคีย์ (ใช้ร่วมกันระหว่าง verify และ run) ---------- */
async function checkKey(apiIdRaw, keyRaw) {
  const apiId = String(apiIdRaw || '').toLowerCase();
  const key = String(keyRaw || '').trim().toUpperCase();
  if (!/^[a-f0-9]{10}$/.test(apiId)) return { found: false, valid: false, message: 'API ID ไม่ถูกต้อง' };
  const api = parse(await redis(['GET', 'api:' + apiId]));
  if (!api) return { found: false, valid: false, message: 'ไม่พบ API นี้' };

  const base = { found: true, api_name: api.name, api };
  if (!key) return base;
  if (!/^[A-Z0-9-]{10,30}$/.test(key)) return { ...base, valid: false, message: 'รูปแบบคีย์ไม่ถูกต้อง' };
  const k = parse(await redis(['GET', 'key:' + key]));
  if (!k || k.apiId !== apiId) return { ...base, valid: false, message: 'ไม่พบคีย์นี้ใน API นี้' };

  if (!k.expiresAt) {
    const now = Date.now();
    k.activatedAt = now;
    k.expiresAt = now + k.days * DAY;
    await redis(['SET', 'key:' + key, JSON.stringify(k)]);
  }
  const t = timeInfo(k);
  if (t.state === 'expired') return { ...base, valid: false, message: 'คีย์นี้หมดอายุแล้ว' };
  return { ...base, valid: true, ...t, expires_at: new Date(k.expiresAt).toISOString(), message: 'คีย์ถูกต้อง', key: k };
}

module.exports = {
  DAY, redis, pipeline, parse, json, wrap, checkPassword, makeSession,
  isAuthed, requireAuth, genKey, genId, timeInfo, checkKey, publicHost,
};
