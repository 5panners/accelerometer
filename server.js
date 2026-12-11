// Phone Motion dev server. Serves the same static files twice:
//   http://localhost:PORT          the dashboard on the Mac
//   https://<lan-ip>:PORT+1        the phone page (iOS only gives motion sensors to HTTPS pages)
// The HTTPS side uses a self-signed certificate made with openssl on first run (certs/, regenerated when the
// Mac's LAN address changes). The phone and the dashboard talk directly over WebRTC (PeerJS); this server
// only hands out files and /info (the LAN addresses, so the dashboard can show a QR code).
//   node server.js [port]
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const port = +(process.env.PORT || process.argv[2] || 8120);
const securePort = port + 1;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

const lanIps = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);

async function certificate() {
  const dir = join(root, 'certs'), key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem'), stamp = join(dir, 'ips.txt');
  const ips = lanIps().sort().join(',');
  if (!existsSync(key) || !existsSync(cert) || !existsSync(stamp) || readFileSync(stamp, 'utf8') !== ips) {
    await mkdir(dir, { recursive: true });
    const san = ['DNS:localhost', 'IP:127.0.0.1', ...lanIps().map((ip) => `IP:${ip}`)].join(',');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '825',
      '-subj', '/CN=Phone Motion dev', '-addext', `subjectAltName=${san}`], { stdio: 'ignore' });
    writeFileSync(stamp, ips);
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

async function handle(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/info') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ips: lanIps(), httpsPort: securePort }));
    return;
  }
  if (p === '/') p = '/index.html';
  const ok = p === '/index.html' || p === '/phone.html' || p === '/styles.css' || p.startsWith('/src/');
  const file = normalize(join(root, p));
  if (!ok || !file.startsWith(root + sep)) { res.writeHead(404).end('Not found'); return; }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404).end('Not found'); }
}

http.createServer(handle).listen(port, () => console.log(`Phone Motion dashboard: http://localhost:${port}`));
https.createServer(await certificate(), handle).listen(securePort, () => {
  for (const ip of lanIps()) console.log(`  phone page:  https://${ip}:${securePort}/phone.html`);
});
