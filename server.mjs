import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { homedir } from 'node:os';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import QRCode from 'qrcode';
import { selectNetwork, accepts } from './lib/network.mjs';
import { identity } from './lib/tls.mjs';
import { relay } from './lib/relay.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const types = {'.js':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.md':'text/plain', '.woff2':'font/woff2', '.svg':'image/svg+xml'};
const fonts = 'node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-';
const common = {
  '/style.css':'public/style.css', '/mark.svg':'public/mark.svg',
  '/fa.woff2': fonts+'arabic-wght-normal.woff2', '/en.woff2': fonts+'latin-wght-normal.woff2',
  '/docs':'docs/kb/guide.md', '/llms.txt':'docs/kb/guide.md'
};
const local = {...common, '/':'public/desk.html', '/obs':'public/obs.html',
  '/desk.js':'public/desk.js', '/viewer.js':'public/viewer.js', '/test.svg':'public/test.svg'};
const mobile = {...common, '/':'public/phone.html', '/phone.js':'public/phone.js', '/test.svg':'public/test.svg'};
const loop = {address: '127.0.0.1', netmask:'255.255.255.255'};
const defaults = {desktop:8765, phone:8443, install:8787};

export async function start({network = selectNetwork(), ports = defaults,
  folder = join(process.env.LOCALAPPDATA || homedir(), 'PhoneOBS', 'tls')} = {}) {
  const bundle = identity(folder, network.address);
  const ca = new X509Certificate(bundle.ca);
  const bridge = relay();
  const servers = [];
  let closing;
  const info = {fingerprint: ca.fingerprint256, name: ca.subject.slice(3)};
  function close() {
    if (closing) return closing;
    bridge.close();
    closing = Promise.all(servers.map(s => new Promise(resolve => {
      s.close(resolve);
      s.closeAllConnections();
    })));
    return closing;
  }

  async function listen(kind) {
    const phone = kind === 'phone', desktop = kind === 'desktop';
    const net = desktop ? loop : network;
    const server = phone ? https.createServer({key:bundle.key, cert:bundle.cert, minVersion:'TLSv1.2'})
      : http.createServer();
    servers.push(server);
    let host, origin;
    const valid = req => req.headers.host === host && accepts(net, req.socket.remoteAddress);
    server.on('request', (req, res) => {
      function reply(code, body = '', mime = 'text/plain') {
        res.writeHead(code, {
          'Content-Type': mime + (mime.startsWith('text/') ? '; charset=utf-8' : ''),
          'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
          'Cross-Origin-Resource-Policy':'same-origin',
          'Permissions-Policy':'microphone=(), geolocation=(), camera=' + (phone ? '(self)' : '()'),
          // WebKit's native select creates a text-overflow:inherit attribute.
          'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; " +
            (phone ? "style-src-attr 'unsafe-hashes' 'sha256-3oFxofzq3N//6J8H86e9ul4WT2OkJrtonB66gn/TLJw='; " : '') +
            "img-src 'self' blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' " +
            (phone ? 'wss://' : 'ws://') + host + "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        });
        res.end(body);
      }
      if (!valid(req)) return reply(403);
      if (desktop && req.url === '/api/shutdown' && req.method === 'POST') {
        if (req.headers.origin !== origin || req.headers['x-phone-obs'] !== 'stop') return reply(403);
        res.once('finish', () => setTimeout(close, 80));
        return reply(204);
      }
      if (!['GET','HEAD'].includes(req.method)) return reply(405);
      const path = req.url.split('?')[0];
      if (kind === 'install') {
        if (path === '/phone.cer') {
          res.setHeader('Content-Disposition', 'attachment; filename="phone-obs.cer"');
          return reply(200, ca.raw, 'application/x-x509-ca-cert');
        }
        if (path === '/') {
          res.setHeader('Location', info.phone);
          return reply(302);
        }
        return reply(404);
      }
      if (desktop) {
        if (path === '/api/info') return reply(200, JSON.stringify(info), 'application/json');
        if (path === '/api/status') return reply(200, JSON.stringify(bridge.status()), 'application/json');
        if (path === '/api/events') return reply(200, JSON.stringify(bridge.recent()), 'application/json');
        if (path === '/qr.svg' || path === '/setup.svg') {
          const url = path === '/qr.svg' ? info.phone : info.install + '/phone.cer';
          return QRCode.toString(url,{type:'svg',margin:3,errorCorrectionLevel:'M'})
            .then(svg => reply(200, svg, types['.svg'])).catch(() => reply(500));
        }
      }
      const routes = phone ? mobile : local;
      if (!Object.hasOwn(routes, path)) return reply(404);
      const file = routes[path];
      try { reply(200, readFileSync(join(root, file)), types[extname(file)]); }
      catch { reply(404); }
    });
    server.on('upgrade', (req, socket, head) => {
      const role = phone && req.url === '/send' ? 'phone' :
        desktop && req.url === '/watch' ? 'obs' : desktop && req.url === '/monitor' ? 'desk' : null;
      if (!valid(req) || req.headers.origin !== origin || !role) return socket.destroy();
      bridge.upgrade(req, socket, head, role);
    });
    server.listen(ports[kind], net.address);
    await once(server, 'listening');
    host = net.address + ':' + server.address().port;
    origin = (phone ? 'https://' : 'http://') + host;
    info[kind] = origin;
  }
  try {
    await listen('desktop');
    await listen('phone');
    await listen('install');
    return {info, close};
  } catch (error) {
    await close();
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const openPanel = process.argv.includes('--open') && process.platform === 'win32';
  const panel = 'http://127.0.0.1:' + defaults.desktop;
  function show() {
    const proc = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', panel], {windowsHide:true,stdio:'ignore'});
    proc.on('error', () => console.log(panel));
  }
  async function running() {
    try {
      const res = await fetch(panel+'/api/info', {redirect:'error',signal:AbortSignal.timeout(1500)});
      const info = await res.json();
      return info.desktop === panel && info.name?.startsWith('Phone OBS ');
    } catch { return false; }
  }
  try {
    const {info, close} = await start();
    console.log('پنل رایانه  ' + info.desktop + '\nگوشی  ' + info.phone + '\nOBS  ' + info.desktop + '/obs');
    console.log('برای پایان، پنجره را ببند یا Ctrl+C بزن.');
    if (openPanel) show();
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
  } catch (e) {
    if (e.code === 'EADDRINUSE' && openPanel && await running()) show();
    else {
      console.error(e.code === 'EADDRINUSE' ? 'یکی از پورت‌ها اشغال است. پنل در حال اجرا را بررسی کن.' : e.message);
      process.exitCode = 1;
    }
  }
}
