import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.resolve(process.env.DATA_DIR || ROOT_DIR);
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const OWNER_PIN = (process.env.OWNER_PIN || '').trim();
const MAX_WS_PER_IP = Number(process.env.MAX_WS_PER_IP || 25);
const MAX_WS_PAYLOAD = 256 * 1024; // 256 KB

fs.mkdirSync(DATA_DIR, { recursive: true });

const KNOWN_ABILITIES = new Set([
  'bigblue', 'invisible', 'speed', 'health', 'stamina', 'tokens',
  'giant', 'tiny', 'glow', 'scare', 'shield', 'nightvision',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
};

const COMPRESSIBLE_EXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg']);

function cleanName(n) {
  let out = '';
  for (const ch of String(n || '').trim()) {
    const code = ch.charCodeAt(0);
    if (code >= 32 && !'|\"\\<>'.includes(ch)) out += ch;
  }
  return out.trim().slice(0, 16);
}

function cleanCostume(c) {
  return String(c || '').replace(/[^a-z0-9]/g, '').slice(0, 30);
}

function sameCI(a, b) {
  return String(a || '').toLowerCase() === String(b || '').toLowerCase();
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function isOwnerAuthorized(params) {
  const owner = (params.get('owner') || '').trim().toUpperCase();
  if (owner !== 'KEEVE') return { isOwner: false, denied: false };
  if (OWNER_PIN) {
    const pin = (params.get('pin') || '').trim();
    if (pin !== OWNER_PIN) return { isOwner: false, denied: true };
  }
  return { isOwner: true, denied: false };
}

// ── Persistent Data Stores (100% file-format compatible with serve.ps1) ──

const creators = [];
const abilities = new Map(); // lowerName -> { displayName, list: [] }

function creatorsFile() { return path.join(DATA_DIR, 'creators.txt'); }

function addAbility(name, rawAb) {
  let ab = String(rawAb || '').trim();
  if (ab.toLowerCase().startsWith('c:')) {
    const parts = ab.split(':');
    if (parts.length < 3) return false;
    const power = parts[1].trim().toLowerCase();
    if (!KNOWN_ABILITIES.has(power)) return false;
    let label = '';
    for (const ch of parts.slice(2).join(':')) {
      if (ch.charCodeAt(0) >= 32 && !'|,"\\<>:'.includes(ch)) label += ch;
    }
    label = label.trim().slice(0, 24);
    if (!label) return false;
    ab = `c:${power}:${label}`;
  } else {
    ab = ab.toLowerCase();
    if (!KNOWN_ABILITIES.has(ab)) return false;
  }
  const key = name.toLowerCase();
  let entry = abilities.get(key);
  if (!entry) {
    entry = { name, list: [] };
    abilities.set(key, entry);
  }
  if (!entry.list.includes(ab)) {
    entry.list.push(ab);
    return true;
  }
  return false;
}

function loadCreators() {
  creators.length = 0;
  abilities.clear();
  try {
    if (!fs.existsSync(creatorsFile())) return;
    for (const line of fs.readFileSync(creatorsFile(), 'utf8').split(/\r?\n/)) {
      const p = line.split('|');
      const n = cleanName(p[0]);
      if (!n) continue;
      creators.push(n);
      if (p.length > 1) {
        for (const a of p[1].split(',')) addAbility(n, a);
      }
    }
  } catch {}
}

function saveCreators() {
  try {
    const lines = creators.map((c) => {
      const entry = abilities.get(c.toLowerCase());
      return entry && entry.list.length > 0 ? `${c}|${entry.list.join(',')}` : c;
    });
    fs.writeFileSync(creatorsFile(), lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
  } catch {}
}

// Mini Keevy Statues
const statueIds = new Map(); // lowerName -> { name, ids: Set }
const statueCostumes = new Map(); // lowerName -> costume

function statuesFile() { return path.join(DATA_DIR, 'statues.txt'); }
function prizesFile() { return path.join(DATA_DIR, 'prizes.txt'); }
function updateFile() { return path.join(DATA_DIR, 'update.txt'); }
function friendsFile() { return path.join(DATA_DIR, 'friends.txt'); }

function loadStatues() {
  statueIds.clear();
  statueCostumes.clear();
  try {
    if (!fs.existsSync(statuesFile())) return;
    for (const line of fs.readFileSync(statuesFile(), 'utf8').split(/\r?\n/)) {
      const p = line.split('|');
      if (p.length < 3) continue;
      const n = cleanName(p[0]);
      if (!n) continue;
      const k = n.toLowerCase();
      statueCostumes.set(k, cleanCostume(p[1]));
      const s = new Set();
      for (const id of p[2].split(',')) if (id.trim()) s.add(id.trim());
      statueIds.set(k, { name: n, ids: s });
    }
  } catch {}
}

function saveStatues() {
  try {
    const lines = [];
    for (const [k, v] of statueIds.entries()) {
      lines.push(`${v.name}|${statueCostumes.get(k) || ''}|${[...v.ids].join(',')}`);
    }
    fs.writeFileSync(statuesFile(), lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
  } catch {}
}

function topStatuesList(max) {
  return [...statueIds.entries()]
    .filter(([, v]) => v.ids.size > 0)
    .sort((a, b) => b[1].ids.size - a[1].ids.size)
    .slice(0, max)
    .map(([k, v]) => ({ name: v.name, n: v.ids.size, costume: statueCostumes.get(k) || '' }));
}

function loadPrizes() {
  try {
    if (!fs.existsSync(prizesFile())) return [];
    return fs.readFileSync(prizesFile(), 'utf8')
      .split(/\r?\n/)
      .map((l) => l.split('|'))
      .filter((p) => p.length >= 3);
  } catch {
    return [];
  }
}

function awardPrizes() {
  const top = topStatuesList(3);
  const prizeNames = ['rocket', 'plush', 'cave'];
  const all = loadPrizes();
  const dayLater = Date.now() + 24 * 3600 * 1000;
  top.forEach((entry, i) => {
    all.push([entry.name, prizeNames[i], i === 2 ? String(dayLater) : '0']);
    console.log(`  * ${entry.name} won ${prizeNames[i]}`);
  });
  try {
    fs.writeFileSync(prizesFile(), all.map((p) => p.join('|')).join('\n') + (all.length ? '\n' : ''), 'utf8');
  } catch {}
}

function loadFriends() {
  try {
    if (!fs.existsSync(friendsFile())) return [];
    return fs.readFileSync(friendsFile(), 'utf8')
      .split(/\r?\n/)
      .map((l) => l.split('|'))
      .filter((p) => p.length === 3);
  } catch {
    return [];
  }
}

function saveFriends(list) {
  try {
    fs.writeFileSync(friendsFile(), list.map((p) => p.join('|')).join('\n') + (list.length ? '\n' : ''), 'utf8');
  } catch {}
}

// Woods Tycoon & Story Mode saves (compatible with serve.ps1)
function storyProgress(jsonStr) {
  try {
    const o = JSON.parse(jsonStr);
    const cap = Number(o.carryCap) || 10;
    return (Number(o.level) || 0) * 1e9 +
      (o.cashier === true ? 1e8 : 0) +
      (Number(o.stocker) || 0) * 5e7 +
      (Number(o.sign) || 0) * 2e7 +
      cap * 1e5 +
      (Number(o.money) || 0);
  } catch {
    return 0;
  }
}

function handleWoodsSave(params, name) {
  const file = path.join(DATA_DIR, `${name}.txt`);
  const put = params.get('put');
  try {
    if (put !== null) {
      if (!put.startsWith('{') || put.length > 20000) return '{"ok":false}';
      if (name === 'story-best' && fs.existsSync(file)) {
        const cur = fs.readFileSync(file, 'utf8');
        let startOver = false;
        try {
          const po = JSON.parse(put);
          const co = JSON.parse(cur);
          startOver = Number(po.fresh) > 0 && Number(po.fresh) > (Number(co.t) || 0);
        } catch {}
        if (!startOver && storyProgress(put) < storyProgress(cur)) {
          return '{"ok":false,"kept":true}';
        }
      }
      const old = path.join(DATA_DIR, `${name}-old.txt`);
      if (fs.existsSync(file)) {
        const needBackup = !fs.existsSync(old) || (Date.now() - fs.statSync(old).mtimeMs) > 10 * 60 * 1000;
        if (needBackup) fs.copyFileSync(file, old);
      }
      fs.writeFileSync(file, put, 'utf8');
      return '{"ok":true}';
    }
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  } catch (e) {
    console.warn(`  ! couldn't use ${name}:`, e.message);
  }
  return 'null';
}

loadCreators();
loadStatues();

// ── Multiplayer WebSocket State ──

const clients = new Map(); // id -> clientObj
const roomMembers = new Map(); // roomName -> Set<clientObj>
const ipConnections = new Map(); // ip -> count
let nextClientId = 1;

function sendWs(client, text) {
  if (client && client.ws && client.ws.readyState === 1) {
    try { client.ws.send(text); } catch {}
  }
}

function getHostsList() {
  const out = [];
  for (const c of clients.values()) {
    if (!c.id || !c.id.startsWith('keevys-')) continue;
    out.push({
      id: c.id,
      name: c.name,
      players: c.links.size + 1,
      status: c.status,
    });
  }
  return out;
}

function handleWsMessage(me, m) {
  // Simple per-socket rate limiter (max 150 msgs/sec)
  const now = Date.now();
  if (now - me.rateWindow > 1000) {
    me.rateWindow = now;
    me.rateCount = 0;
  }
  if (++me.rateCount > 150) return;

  const firstPipe = m.indexOf('|');
  const cmd = firstPipe < 0 ? m : m.slice(0, firstPipe);
  const rest = firstPipe < 0 ? '' : m.slice(firstPipe + 1);

  if (cmd === 'hello') {
    if (me.id) return;
    const p1 = rest.indexOf('|');
    const want = p1 < 0 ? rest : rest.slice(0, p1);
    const r2 = p1 < 0 ? '' : rest.slice(p1 + 1);
    const p2 = r2.indexOf('|');
    const token = p2 < 0 ? r2 : r2.slice(0, p2);
    const rawName = p2 < 0 ? '' : r2.slice(p2 + 1);

    let old = null;
    let rejoin = false;
    if (want && clients.has(want)) {
      old = clients.get(want);
      if (!token || old.token !== token) {
        sendWs(me, 'taken');
        return;
      }
      clients.delete(want);
      rejoin = true;
    }

    me.id = want || `p${nextClientId++}`;
    me.token = token;
    me.name = rawName.slice(0, 24);
    if (old) {
      for (const l of old.links) me.links.add(l);
      old.links.clear();
      old.id = null;
      try { old.ws.terminate(); } catch {}
    }
    clients.set(me.id, me);
    sendWs(me, `welcome|${me.id}`);
    console.log(`  + ${me.id} [${me.name} @ ${me.ip}]${rejoin ? ' reconnected' : me.id.startsWith('keevys-') ? ' is HOSTING' : ' connected'}`);
    return;
  }

  if (!me.id) return;

  if (cmd === 'connect') {
    const targetId = rest.split('|')[0];
    const target = clients.get(targetId);
    if (!target || target === me) {
      sendWs(me, `nopeer|${targetId}`);
      return;
    }
    me.links.add(target.id);
    target.links.add(me.id);
    sendWs(target, `conn|${me.id}`);
    sendWs(me, `accepted|${target.id}`);
    return;
  }

  if (cmd === 'msg') {
    const i = rest.indexOf('|');
    if (i < 0) return;
    const targetId = rest.slice(0, i);
    const payload = rest.slice(i + 1);
    if (!me.links.has(targetId)) return;
    const target = clients.get(targetId);
    if (target) sendWs(target, `msg|${me.id}|${payload}`);
    return;
  }

  if (cmd === 'room') {
    const i = rest.indexOf('|');
    if (i < 0) return;
    const action = rest.slice(0, i);
    const rn = rest.slice(i + 1);
    if (!rn || rn.length > 16) return;
    let set = roomMembers.get(rn);
    if (!set) {
      set = new Set();
      roomMembers.set(rn, set);
    }
    if (action === 'join') {
      if (!set.has(me)) {
        set.add(me);
        me.rooms.add(rn);
      }
    } else if (action === 'leave' && set.delete(me)) {
      me.rooms.delete(rn);
      for (const o of set) sendWs(o, `rleave|${rn}|${me.id}`);
      if (set.size === 0) roomMembers.delete(rn);
    }
    return;
  }

  if (cmd === 'rmsg') {
    const i = rest.indexOf('|');
    if (i < 0) return;
    const rn = rest.slice(0, i);
    const payload = rest.slice(i + 1);
    const set = roomMembers.get(rn);
    if (!set || !set.has(me)) return;
    const fwd = `rmsg|${rn}|${me.id}|${payload}`;
    for (const o of set) if (o !== me) sendWs(o, fwd);
    return;
  }

  if (cmd === 'meta') {
    const st = rest.split('|')[0];
    if (st === 'lobby' || st === 'playing') me.status = st;
    return;
  }

  if (cmd === 'leave') {
    const targetId = rest.split('|')[0];
    if (me.links.delete(targetId)) {
      const target = clients.get(targetId);
      if (target) {
        target.links.delete(me.id);
        sendWs(target, `leave|${me.id}`);
      }
    }
  }
}

function dropClient(me) {
  const curIp = ipConnections.get(me.ip) || 0;
  if (curIp <= 1) ipConnections.delete(me.ip);
  else ipConnections.set(me.ip, curIp - 1);

  for (const rn of me.rooms) {
    const set = roomMembers.get(rn);
    if (set && set.delete(me) && me.id) {
      for (const o of set) sendWs(o, `rleave|${rn}|${me.id}`);
      if (set.size === 0) roomMembers.delete(rn);
    }
  }
  me.rooms.clear();

  if (me.id) {
    if (clients.get(me.id) === me) clients.delete(me.id);
    for (const id of me.links) {
      const o = clients.get(id);
      if (o) {
        o.links.delete(me.id);
        sendWs(o, `leave|${me.id}`);
      }
    }
    me.links.clear();
    console.log(`  - ${me.id} left`);
    me.id = null;
  }
}

// ── HTTP Server ──

function sendJson(res, obj, status = 200) {
  const body = typeof obj === 'string' ? obj : JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

const compressedCache = new Map(); // key -> Buffer

function serveStaticFile(req, res, filePath, isHashedAsset) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = {
      'Content-Type': mime,
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'no-referrer',
    };

    const ae = String(req.headers['accept-encoding'] || '');
    if (COMPRESSIBLE_EXT.has(ext) && stat.size > 1024) {
      const enc = ae.includes('br') ? 'br' : ae.includes('gzip') ? 'gzip' : null;
      if (enc) {
        headers['Content-Encoding'] = enc;
        headers['Vary'] = 'Accept-Encoding';
        const cacheKey = isHashedAsset ? `${filePath}:${enc}` : null;
        if (cacheKey && compressedCache.has(cacheKey)) {
          const buf = compressedCache.get(cacheKey);
          headers['Content-Length'] = buf.length;
          res.writeHead(200, headers);
          res.end(buf);
          return;
        }
        fs.readFile(filePath, (rErr, raw) => {
          if (rErr) { res.writeHead(500); res.end('Error'); return; }
          const done = (cErr, out) => {
            if (cErr) { res.writeHead(500); res.end('Error'); return; }
            if (cacheKey && compressedCache.size < 64) compressedCache.set(cacheKey, out);
            headers['Content-Length'] = out.length;
            res.writeHead(200, headers);
            res.end(out);
          };
          if (enc === 'br') {
            zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }, done);
          } else {
            zlib.gzip(raw, { level: 6 }, done);
          }
        });
        return;
      }
    }
    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  const params = url.searchParams;
  const ip = getClientIp(req);

  if (pathname === '/health') {
    return sendJson(res, {
      ok: true,
      uptime: Math.floor(process.uptime()),
      clients: clients.size,
      hosts: getHostsList().length,
      rooms: roomMembers.size,
    });
  }

  if (pathname === '/lan-hosts') {
    return sendJson(res, getHostsList());
  }

  if (pathname === '/lan-version') {
    let v = '0';
    const idx = fs.existsSync(path.join(DIST_DIR, 'index.html'))
      ? path.join(DIST_DIR, 'index.html')
      : path.join(ROOT_DIR, 'index.html');
    try { v = String(Math.floor(fs.statSync(idx).mtimeMs)); } catch {}
    return sendJson(res, { v });
  }

  if (pathname === '/lan-stats') {
    const clean = (k, max) => String(params.get(k) || '?').replace(/[^\x20-\x7e]/g, '').trim().slice(0, max);
    console.log(
      `  [perf] ${clean('name', 16)} @ ${ip}: ${clean('fps', 4)} fps (${clean('where', 8)}) | ${clean('gpu', 60)}` +
      ` | ${clean('browser', 16)} | ${clean('w', 5)}x${clean('h', 5)} pr ${clean('pr', 4)}x | ${clean('mode', 6)} L${clean('level', 2)}`
    );
    res.writeHead(204);
    res.end();
    return;
  }

  if (pathname === '/lan-creators') {
    const auth = isOwnerAuthorized(params);
    if (auth.denied && (params.has('add') || params.has('remove'))) {
      return sendJson(res, { error: 'Owner PIN required' }, 403);
    }
    let changed = false;
    if (auth.isOwner && params.has('add')) {
      const nm = cleanName(params.get('add'));
      if (nm && nm.toUpperCase() !== 'KEEVE') {
        let existing = creators.find((x) => sameCI(x, nm));
        if (!existing) {
          creators.push(nm);
          existing = nm;
          changed = true;
        }
        const abs = params.get('abilities');
        if (abs) {
          for (const a of abs.split(',')) {
            if (addAbility(existing, a)) changed = true;
          }
        }
      }
    }
    if (auth.isOwner && params.has('remove')) {
      const nm = (params.get('remove') || '').trim();
      const before = creators.length;
      for (let i = creators.length - 1; i >= 0; i--) {
        if (sameCI(creators[i], nm)) creators.splice(i, 1);
      }
      if (creators.length !== before) {
        abilities.delete(nm.toLowerCase());
        changed = true;
      }
    }
    if (changed) saveCreators();
    const abObj = {};
    for (const c of creators) {
      const entry = abilities.get(c.toLowerCase());
      if (entry && entry.list.length > 0) abObj[c] = entry.list;
    }
    return sendJson(res, { list: creators, abilities: abObj });
  }

  if (pathname === '/lan-update') {
    const auth = isOwnerAuthorized(params);
    const takeDown = params.has('clear') || (params.has('set') && (params.get('set') || '').trim() === '');
    if (auth.denied && (params.has('set') || params.has('clear'))) {
      return sendJson(res, { error: 'Owner PIN required' }, 403);
    }
    const f = updateFile();
    let cur0 = [];
    try { if (fs.existsSync(f)) cur0 = fs.readFileSync(f, 'utf8').split(/\r?\n/); } catch {}
    const live = cur0.length > 1 && cur0[0].trim() === 'R';

    if (auth.isOwner && !takeDown && params.has('set')) {
      const name = String(params.get('set') || '').replace(/[\r\n\x00-\x1f]/g, '').trim().slice(0, 60);
      const costume = cleanCostume(params.get('costume') || '');
      try { fs.writeFileSync(f, `R\n${name}\n${costume}`, 'utf8'); } catch {}
      statueIds.clear();
      statueCostumes.clear();
      saveStatues();
      console.log(`  * The owner made an update: ${name}`);
    } else if (auth.isOwner && takeDown) {
      if (live) {
        const costume = params.has('costume') ? cleanCostume(params.get('costume')) : (cur0[2] || '').trim();
        try { fs.writeFileSync(f, `E\n${(cur0[1] || '').trim()}\n${costume}\n${JSON.stringify(topStatuesList(3))}`, 'utf8'); } catch {}
        awardPrizes();
      } else {
        try { fs.unlinkSync(f); } catch {}
      }
      console.log('  * The owner took the update down');
    }

    let mode = '', nm = '', cos = '', top = [], ver = '0';
    try {
      if (fs.existsSync(f)) {
        const l = fs.readFileSync(f, 'utf8').split(/\r?\n/);
        if (l[0].trim() === 'R' || l[0].trim() === 'E') {
          mode = l[0].trim();
          nm = (l[1] || '').trim();
          cos = (l[2] || '').trim();
          if (l[3] && l[3].trim().startsWith('[')) {
            try { top = JSON.parse(l[3].trim()); } catch {}
          }
        } else {
          mode = 'R';
          nm = (l[0] || '').trim();
          cos = (l[1] || '').trim();
        }
        ver = String(Math.floor(fs.statSync(f).mtimeMs));
      }
    } catch {}
    return sendJson(res, {
      name: mode === 'R' ? nm : '',
      ended: mode === 'E' ? nm : '',
      costume: cos,
      v: ver,
      top: mode === 'E' ? top : [],
    });
  }

  if (pathname === '/lan-prizes') {
    const n = cleanName(params.get('name') || '');
    let rocket = false, plush = false, caveUntil = 0;
    if (n) {
      for (const p of loadPrizes()) {
        if (!sameCI(p[0], n)) continue;
        if (p[1] === 'rocket') rocket = true;
        else if (p[1] === 'plush') plush = true;
        else if (p[1] === 'cave') {
          const u = Number(p[2]) || 0;
          if (u > caveUntil) caveUntil = u;
        }
      }
    }
    return sendJson(res, { rocket, plush, caveUntil });
  }

  if (pathname === '/lan-statues') {
    const n = cleanName(params.get('name') || '');
    let mine = 0;
    if (n) {
      const k = n.toLowerCase();
      const got = (params.get('got') || '').trim();
      if (got && got.length < 12) {
        let entry = statueIds.get(k);
        if (!entry) {
          entry = { name: n, ids: new Set() };
          statueIds.set(k, entry);
        }
        if (!entry.ids.has(got)) {
          entry.ids.add(got);
          if (params.has('costume')) statueCostumes.set(k, cleanCostume(params.get('costume')));
          saveStatues();
        }
      }
      const ms = statueIds.get(k);
      if (ms) mine = ms.ids.size;
    }
    return sendJson(res, { mine, top: topStatuesList(10) });
  }

  if (pathname === '/lan-friends') {
    const me = cleanName(params.get('name') || '');
    if (!me || sameCI(me, 'Guard')) {
      return sendJson(res, { friends: [], incoming: [], outgoing: [] });
    }
    const list = loadFriends();
    const areFriends = (a, b) => list.some((p) => p[0] === 'F' && ((sameCI(p[1], a) && sameCI(p[2], b)) || (sameCI(p[1], b) && sameCI(p[2], a))));
    let changed = false;
    let msg = '';

    const inviteWho = cleanName(params.get('invite') || '');
    if (inviteWho && !sameCI(inviteWho, me) && !sameCI(inviteWho, 'Guard')) {
      if (areFriends(me, inviteWho)) msg = 'already';
      else if (list.some((p) => p[0] === 'I' && sameCI(p[1], inviteWho) && sameCI(p[2], me))) {
        for (let i = list.length - 1; i >= 0; i--) {
          const p = list[i];
          if (p[0] === 'I' && ((sameCI(p[1], inviteWho) && sameCI(p[2], me)) || (sameCI(p[1], me) && sameCI(p[2], inviteWho)))) list.splice(i, 1);
        }
        list.push(['F', me, inviteWho]);
        changed = true;
        msg = 'friends';
      } else if (!list.some((p) => p[0] === 'I' && sameCI(p[1], me) && sameCI(p[2], inviteWho))) {
        list.push(['I', me, inviteWho]);
        changed = true;
        msg = 'sent';
      } else {
        msg = 'sent';
      }
    }

    const acceptWho = cleanName(params.get('accept') || '');
    if (acceptWho && list.some((p) => p[0] === 'I' && sameCI(p[1], acceptWho) && sameCI(p[2], me))) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (p[0] === 'I' && ((sameCI(p[1], acceptWho) && sameCI(p[2], me)) || (sameCI(p[1], me) && sameCI(p[2], acceptWho)))) list.splice(i, 1);
      }
      if (!areFriends(me, acceptWho)) list.push(['F', acceptWho, me]);
      changed = true;
      msg = 'friends';
    }

    const declineWho = cleanName(params.get('decline') || '');
    if (declineWho) {
      const before = list.length;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i][0] === 'I' && sameCI(list[i][1], declineWho) && sameCI(list[i][2], me)) list.splice(i, 1);
      }
      if (list.length !== before) changed = true;
    }

    const removeWho = cleanName(params.get('remove') || '');
    if (removeWho) {
      const before = list.length;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (p[0] === 'F' && ((sameCI(p[1], removeWho) && sameCI(p[2], me)) || (sameCI(p[1], me) && sameCI(p[2], removeWho)))) list.splice(i, 1);
      }
      if (list.length !== before) changed = true;
    }

    if (changed) saveFriends(list);

    const friends = [], incoming = [], outgoing = [];
    for (const p of list) {
      if (p[0] === 'F') {
        if (sameCI(p[1], me)) friends.push(p[2]);
        else if (sameCI(p[2], me)) friends.push(p[1]);
      } else if (p[0] === 'I') {
        if (sameCI(p[2], me)) incoming.push(p[1]);
        else if (sameCI(p[1], me)) outgoing.push(p[2]);
      }
    }

    const friendStatuses = friends.map((f) => {
      let host = '', hostName = '', status = 'offline';
      for (const c of clients.values()) {
        if (!c.id || !sameCI(c.name, f)) continue;
        if (status === 'offline') status = 'online';
        if (c.id.startsWith('keevys-')) {
          host = c.id.slice(7);
          hostName = c.name;
          status = c.status === 'playing' ? 'playing' : 'hosting';
          break;
        }
        for (const lk of c.links) {
          if (lk.startsWith('keevys-')) {
            const h = clients.get(lk);
            if (h) {
              host = lk.slice(7);
              hostName = h.name;
              status = h.status === 'playing' ? 'playing' : 'in a lobby';
            }
          }
        }
      }
      return { name: f, status, host, hostName };
    });

    return sendJson(res, { msg, friends: friendStatuses, incoming, outgoing });
  }

  if (pathname === '/woods-save') return sendJson(res, handleWoodsSave(params, 'woods-save'));
  if (pathname === '/story-save') return sendJson(res, handleWoodsSave(params, 'story-save'));
  if (pathname === '/story-best') return sendJson(res, handleWoodsSave(params, 'story-best'));

  // ── Static Files: prefer Vite dist/ for main game, also serve woods-tycoon/ & screenshots/ ──
  const reqPath = pathname === '/' ? '/index.html' : pathname;
  const rel = reqPath.replace(/^\/+/, '');

  // Serve woods-tycoon/ and screenshots/ directly from repo root
  if (rel.startsWith('woods-tycoon/') || rel.startsWith('screenshots/')) {
    const full = path.resolve(ROOT_DIR, rel);
    if (!full.startsWith(ROOT_DIR + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    return serveStaticFile(req, res, full, false);
  }

  const staticRoot = fs.existsSync(path.join(DIST_DIR, 'index.html')) ? DIST_DIR : ROOT_DIR;
  const full = path.resolve(staticRoot, rel);
  if (!full.startsWith(staticRoot + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const isHashed = rel.startsWith('assets/');
  return serveStaticFile(req, res, full, isHashed);
});

// ── WebSocket Server on /lan-ws ──

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_WS_PAYLOAD,
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname !== '/lan-ws') {
    socket.destroy();
    return;
  }
  const ip = getClientIp(req);
  const count = ipConnections.get(ip) || 0;
  if (count >= MAX_WS_PER_IP) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, ip);
  });
});

wss.on('connection', (ws, req, ip) => {
  ipConnections.set(ip, (ipConnections.get(ip) || 0) + 1);
  const me = {
    id: null,
    token: '',
    name: '',
    ip,
    status: 'lobby',
    ws,
    links: new Set(),
    rooms: new Set(),
    lastSeen: Date.now(),
    rateWindow: Date.now(),
    rateCount: 0,
  };

  ws.on('pong', () => { me.lastSeen = Date.now(); });
  ws.on('message', (data) => {
    me.lastSeen = Date.now();
    handleWsMessage(me, data.toString('utf8'));
  });
  ws.on('close', () => dropClient(me));
  ws.on('error', () => dropClient(me));
});

// Heartbeat: ping every 5s, drop silent connections after 20s
const heartbeat = setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    try { ws.ping(); } catch {}
  }
  for (const c of clients.values()) {
    if (now - c.lastSeen > 20000) {
      console.log(`  ! ${c.id} stopped responding`);
      try { c.ws.terminate(); } catch {}
    }
  }
}, 5000);

function shutdown() {
  console.log('\nShutting down Five Nights at Keevy\'s server...');
  clearInterval(heartbeat);
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, HOST, () => {
  const hasDist = fs.existsSync(path.join(DIST_DIR, 'index.html'));
  console.log(`\n🐻 Five Nights at Keevy's Online/LAN Server`);
  console.log(`   Listening:  http://${HOST}:${PORT}`);
  console.log(`   Static dir: ${hasDist ? DIST_DIR : ROOT_DIR + ' (run "npm run build" for optimized bundle)'}`);
  console.log(`   Data dir:   ${DATA_DIR}`);
  console.log(`   Owner PIN:  ${OWNER_PIN ? 'ENABLED' : 'disabled (open LAN mode)'}\n`);
});
