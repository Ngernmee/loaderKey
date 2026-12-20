// เซิร์ฟเวอร์สำหรับรันในเครื่อง:  node dev-server.js   แล้วเปิด http://localhost:3000
// ทำหน้าที่เหมือน Vercel: /api/xxx -> เรียกไฟล์ api/xxx.js, นอกนั้นส่งไฟล์ในโฟลเดอร์ public/
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + req.headers.host);

  // 1) เส้นทาง API: อ่าน body (JSON) + query แล้วส่งต่อให้ handler
  const m = url.pathname.match(/^\/api\/([a-z]+)$/);
  if (m) {
    const file = path.join(__dirname, 'api', m[1] + '.js');
    if (!fs.existsSync(file)) { res.statusCode = 404; return res.end('not found'); }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
      req.query = Object.fromEntries(url.searchParams);
      require(file)(req, res);
    });
    return;
  }

  // 2) ไฟล์หน้าเว็บ (กันการเข้าถึงนอกโฟลเดอร์ public)
  const f = path.join(PUBLIC, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log('เซิร์ฟเวอร์รันที่ http://localhost:' + PORT));
