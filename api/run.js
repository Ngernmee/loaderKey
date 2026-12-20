// endpoint สาธารณะ ให้สคริปต์ใน Roblox เรียกแทนการ HttpGet ลิงก์ Pastefy ตรงๆ
// GET /api/run?api=<API_ID>&key=<KEY>
// - ตรวจคีย์ซ้ำฝั่งเซิร์ฟเวอร์ก่อนทุกครั้ง (กันคนเอา URL นี้ไปเรียกลอยๆ โดยไม่มีคีย์)
// - ถ้าคีย์ถูกต้อง: ไปดึงสคริปต์จริงจาก Pastefy มาเอง แล้วส่งเนื้อสคริปต์กลับไป
//   -> ผู้เล่น (และคนที่ดักจับ/ถอดสคริปต์ loader) จะไม่เห็นลิงก์ Pastefy จริงเลย เห็นแต่โดเมนของเราเอง
const { wrap, checkKey } = require('../lib/common');

module.exports = wrap(async (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  const r = await checkKey(req.query.api, req.query.key);
  if (!r.found || !r.valid) {
    res.statusCode = 403;
    return res.end('-- key rejected: ' + (r.message || 'invalid'));
  }
  const url = (r.api && r.api.scriptUrl) || 'https://pastefy.app/XPMBIf8N/raw';
  let body;
  try {
    const sr = await fetch(url);
    if (!sr.ok) throw new Error('upstream ' + sr.status);
    body = await sr.text();
  } catch (e) {
    res.statusCode = 502;
    return res.end('-- โหลดสคริปต์จริงไม่สำเร็จ: ' + e.message);
  }
  res.statusCode = 200;
  res.end(body);
});
