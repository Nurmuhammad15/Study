// Railway uchun server: index.html va api/*.js (Vercel buni ishlatmaydi)
import http from 'node:http';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('./index.html', import.meta.url));
const { headers } = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url))).headers[0];
const api = {};
for (const n of ['lesson', 'room', 'signal', 'ice']) api['/api/' + n] = (await import(`./api/${n}.js`)).default;

http.createServer(async (req, res) => {
  headers.forEach(h => res.setHeader(h.key, h.value));
  const url = new URL(req.url, 'http://localhost');
  const handler = api[url.pathname];
  if (!handler) {
    if (url.pathname.startsWith('/api/')) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(page);
  }
  req.query = Object.fromEntries(url.searchParams);
  res.status = c => { res.statusCode = c; return res; };
  res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  try {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 100_000) { res.statusCode = 413; return res.end(); }
    }
    req.body = raw ? JSON.parse(raw) : {};
    await handler(req, res);
  } catch (e) {
    console.error(e);
    if (!res.writableEnded) { res.statusCode = 500; res.end(); }
  }
}).listen(process.env.PORT || 3000, '0.0.0.0');
