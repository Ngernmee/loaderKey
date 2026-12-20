// endpoint สาธารณะ ให้สคริปต์ใน Roblox เรียก
// GET /api/verify?api=<API_ID>            -> คืนชื่อ API
// GET /api/verify?api=<API_ID>&key=<KEY>  -> ตรวจคีย์ + เหลือกี่วัน
const { json, wrap, checkKey } = require('../lib/common');

module.exports = wrap(async (req, res) => {
  const r = await checkKey(req.query.api, req.query.key);
  const { api, key, ...pub } = r; // ไม่ส่ง object ภายใน (api, key) ออกไปให้ผู้เล่นเห็น
  json(res, 200, pub);
});
