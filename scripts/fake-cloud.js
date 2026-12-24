'use strict';
// Nachgebauter Nextcloud- und WebDAV-Server für die Tests. Merkt sich, was ankommt (seen), und lässt sich über answer(req) stören.
const http = require('http');
const os = require('os');

const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// Eine Adresse dieses Rechners, die nicht Loopback ist: Sie gilt als internes Netz
const ownAddress = () => Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address || null;

/** users: { Anmeldename: { password, home, files: { 'Ordner/Datei': Buffer } } } */
async function fakeCloud({ users, host = '127.0.0.1', prefix = '' }) {
  const seen = [], pending = new Map();
  const cloud = { seen, users, pending, answer: null, revoked: [] };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString(), path = req.url.split('?')[0].slice(prefix.length);
    seen.push({ method: req.method, url: req.url, headers: req.headers, body });
    if (cloud.answer && await cloud.answer(req, res, path)) return undefined;
    const send = (status, data, type = 'application/json') => {
      const b = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data));
      res.writeHead(status, { 'Content-Type': type, 'Content-Length': b.length });
      res.end(b);
    };
    if (path === '/status.php') return send(200, { installed: true, versionstring: '31.0.0' });
    if (path === '/index.php/login/v2') {
      const token = 'ablauf' + 'x'.repeat(30) + pending.size;
      pending.set(token, null);
      return send(200, { poll: { token, endpoint: `${cloud.url}/index.php/login/v2/poll` }, login: `${cloud.url}/index.php/login/v2/flow/${pending.size}` });
    }
    if (path === '/index.php/login/v2/poll') {
      const token = new URLSearchParams(body).get('token'), got = pending.get(token);
      if (!got) return send(404, []);
      pending.delete(token);
      return send(200, { server: 'http://127.0.0.1:1/', loginName: got.login, appPassword: got.password });
    }
    if (path.startsWith('/index.php/login/v2/flow/')) return send(200, '<title>Anmelden</title>', 'text/html');
    const [login, password] = Buffer.from(String(req.headers.authorization || '').slice(6), 'base64').toString().split(/:(.*)/s);
    const user = Object.hasOwn(users, login) && users[login].password === password ? users[login] : null;
    if (!user) return send(401, '');
    if (path === '/ocs/v2.php/cloud/user') return send(200, { ocs: { data: { id: user.home } } });
    if (path === '/ocs/v2.php/core/apppassword' && req.method === 'DELETE') {
      cloud.revoked.push(login);
      return send(200, {});
    }
    const root = path.startsWith('/remote.php/dav/files/') ? `/remote.php/dav/files/${encodeURIComponent(user.home)}` : '';
    if (!path.startsWith(root + '/')) return send(404, '');
    const inner = decodeURIComponent(path.slice(root.length + 1)).replace(/\/$/, '');
    if (req.method === 'GET') return Object.hasOwn(user.files, inner) ? send(200, user.files[inner], 'application/octet-stream') : send(404, '');
    if (req.method !== 'PROPFIND') return send(405, '');
    const kids = new Map();
    for (const f of Object.keys(user.files)) {
      if (inner && !f.startsWith(inner + '/')) continue;
      const [first, ...rest] = f.slice(inner ? inner.length + 1 : 0).split('/');
      kids.set(first, rest.length ? null : user.files[f].length);
    }
    if (!kids.size && inner) return send(404, '');
    const at = `${prefix}${root}/${inner ? inner.split('/').map(encodeURIComponent).join('/') + '/' : ''}`;
    const row = (href, size) => `<d:response><d:href>${x(href)}</d:href><d:propstat><d:prop>${size === null ? '<d:resourcetype><d:collection/></d:resourcetype>' : `<d:resourcetype/><d:getcontentlength>${size}</d:getcontentlength>`}<d:getlastmodified>Tue, 22 Dec 2026 10:00:00 GMT</d:getlastmodified></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
    return send(207, `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">${row(at, null)}${[...kids].map(([n, size]) => row(at + encodeURIComponent(n) + (size === null ? '/' : ''), size)).join('')}</d:multistatus>`, 'application/xml; charset=utf-8');
  });
  await new Promise((r) => server.listen(0, host, r));
  cloud.port = server.address().port;
  cloud.url = `http://${host}:${cloud.port}${prefix}`;
  cloud.close = () => new Promise((r) => {
    server.closeAllConnections();
    server.close(r);
  });
  return cloud;
}

module.exports = { fakeCloud, ownAddress };
