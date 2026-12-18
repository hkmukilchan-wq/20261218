'use strict';
/* Beat Box Battle - multiplayer server
 * Zero dependencies: Node.js built-ins only (includes a tiny WebSocket implementation).
 * Run:  node server.js     then open http://localhost:3000
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { generateChart, evaluate } = require('./public/shared.js');

const PORT = process.env.PORT || 3000;
const GAME_MS = 60000;      // 60-second round
const COUNTDOWN_MS = 3000;  // 3-2-1 before start
const BPM = 120;
const MAX_PLAYERS = 8;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon'
};

/* ---------------- Static file server ---------------- */
const server = http.createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent((req.url || '/').split('?')[0]); } catch { urlPath = '/'; }
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

/* ---------------- Minimal WebSocket (RFC 6455, text frames) ---------------- */
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MSG = 64 * 1024;

class WSConn extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.fragments = [];
    this.open = true;
    this.alive = true;
    socket.setNoDelay(true);
    socket.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this._parse(); });
    socket.on('close', () => this._closed());
    socket.on('error', () => this._closed());
  }
  _parse() {
    while (this.open) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0, op = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) {
        if (this.buf.length < 10) return;
        const big = this.buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_MSG)) return this.close();
        len = Number(big); off = 10;
      }
      if (len > MAX_MSG) return this.close();
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < off + maskLen + len) return;
      let payload = Buffer.from(this.buf.subarray(off + maskLen, off + maskLen + len));
      if (masked) {
        const mask = this.buf.subarray(off, off + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = this.buf.subarray(off + maskLen + len);
      if (op === 0x8) return this.close();                 // close
      if (op === 0x9) { this._frame(0xA, payload); continue; } // ping -> pong
      if (op === 0xA) { this.alive = true; continue; }      // pong
      if (op === 0x1 || op === 0x0) {                       // text / continuation
        this.fragments.push(payload);
        if (fin) {
          const msg = Buffer.concat(this.fragments).toString('utf8');
          this.fragments = [];
          this.emit('message', msg);
        }
      }
    }
  }
  _frame(op, payload) {
    if (!this.open) return;
    const len = payload.length;
    let header;
    if (len < 126) { header = Buffer.from([0x80 | op, len]); }
    else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | op; header[1] = 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x80 | op; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
    try { this.socket.write(Buffer.concat([header, payload])); } catch { this._closed(); }
  }
  send(str) { this._frame(0x1, Buffer.from(str, 'utf8')); }
  ping() { this._frame(0x9, Buffer.alloc(0)); }
  close() {
    if (!this.open) return;
    this._frame(0x8, Buffer.alloc(0));
    try { this.socket.end(); } catch {}
    this._closed();
  }
  _closed() {
    if (!this.open) return;
    this.open = false;
    try { this.socket.destroy(); } catch {}
    this.emit('close');
  }
}

const connections = new Set();
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  onConnection(new WSConn(socket));
});

// Heartbeat: drop dead connections
setInterval(() => {
  for (const c of connections) {
    if (!c.alive) { c.close(); continue; }
    c.alive = false; c.ping();
  }
}, 30000).unref();

/* ---------------- Rooms & game logic ---------------- */
const rooms = new Map();
let nextId = 1;

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = ''; for (let i = 0; i < 5; i++) c += chars[crypto.randomInt(chars.length)]; } while (rooms.has(c));
  return c;
}
const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Player';
const send = (conn, msg) => { if (conn.open) conn.send(JSON.stringify(msg)); };
const broadcast = (room, msg) => { for (const p of room.players.values()) send(p.conn, msg); };

function publicPlayers(room) {
  return [...room.players.values()].map((p) => ({
    id: p.id, name: p.name, isHost: p.id === room.hostId,
    score: p.live.score, combo: p.live.combo, accuracy: p.live.accuracy, finished: !!p.final
  }));
}
function sendLobby(room) {
  broadcast(room, { type: 'lobby', code: room.code, hostId: room.hostId, state: room.state, players: publicPlayers(room) });
}
function scheduleLive(room) {
  if (room.liveTimer) return;
  room.liveTimer = setTimeout(() => {
    room.liveTimer = null;
    if (room.state === 'playing') broadcast(room, { type: 'live', players: publicPlayers(room) });
  }, 250);
}

function joinRoom(me, room) {
  if (room.state === 'playing') return send(me.conn, { type: 'error', message: 'Game in progress. Please wait for the round to finish.' });
  if (room.players.size >= MAX_PLAYERS) return send(me.conn, { type: 'error', message: 'Room is full (max ' + MAX_PLAYERS + ' players).' });
  me.room = room;
  me.final = null;
  me.live = { score: 0, combo: 0, accuracy: 100 };
  room.players.set(me.id, me);
  send(me.conn, { type: 'joined', code: room.code, you: me.id });
  sendLobby(room);
}

function leaveRoom(me) {
  const room = me.room;
  if (!room) return;
  room.players.delete(me.id);
  me.room = null;
  if (room.players.size === 0) {
    clearTimeout(room.timer); clearTimeout(room.liveTimer);
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === me.id) room.hostId = room.players.keys().next().value; // pass host on
  sendLobby(room);
  maybeFinish(room);
}

function startGame(room) {
  room.state = 'playing';
  room.seed = crypto.randomInt(2 ** 31);
  room.noteCount = generateChart(room.seed, GAME_MS, BPM).length;
  for (const p of room.players.values()) { p.final = null; p.live = { score: 0, combo: 0, accuracy: 100 }; }
  broadcast(room, { type: 'start', seed: room.seed, bpm: BPM, durationMs: GAME_MS, countdownMs: COUNTDOWN_MS });
  sendLobby(room);
  clearTimeout(room.timer);
  // Safety net: end the round even if a client never reports back.
  room.timer = setTimeout(() => finishGame(room), COUNTDOWN_MS + GAME_MS + 5000);
}

function maybeFinish(room) {
  if (room.state === 'playing' && [...room.players.values()].every((p) => p.final)) finishGame(room);
}

function finishGame(room) {
  if (room.state !== 'playing') return;
  clearTimeout(room.timer);
  room.state = 'results';
  const ranking = [...room.players.values()]
    .map((p) => {
      const r = evaluate(p.final ? p.final.counts : {}, p.final ? p.final.maxCombo : 0, room.noteCount);
      return Object.assign({ id: p.id, name: p.name, finished: !!p.final }, r);
    })
    .sort((a, b) => b.score - a.score || b.accuracy - a.accuracy || b.maxCombo - a.maxCombo);
  let rank = 0;
  ranking.forEach((r, i) => {
    const prev = ranking[i - 1];
    if (!prev || prev.score !== r.score || prev.accuracy !== r.accuracy) rank = i + 1;
    r.rank = rank;
  });
  broadcast(room, { type: 'results', noteCount: room.noteCount, ranking });
  sendLobby(room);
}

function onConnection(conn) {
  connections.add(conn);
  const me = { id: String(nextId++), name: 'Player', conn, room: null, live: { score: 0, combo: 0, accuracy: 100 }, final: null };
  send(conn, { type: 'welcome', id: me.id });

  conn.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;
    const room = me.room;

    switch (msg.type) {
      case 'create': {
        leaveRoom(me);
        me.name = cleanName(msg.name);
        const r = { code: makeCode(), hostId: me.id, players: new Map(), state: 'lobby', timer: null, liveTimer: null, noteCount: 0 };
        rooms.set(r.code, r);
        joinRoom(me, r);
        break;
      }
      case 'join': {
        const code = String(msg.code || '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) return send(conn, { type: 'error', message: 'Room "' + code + '" not found. Check the invite code.' });
        if (me.room === r) return;
        leaveRoom(me);
        me.name = cleanName(msg.name);
        joinRoom(me, r);
        break;
      }
      case 'start':
        if (!room) return;
        if (room.hostId !== me.id) return send(conn, { type: 'error', message: 'Only the host can start the game.' });
        if (room.state === 'playing') return;
        startGame(room);
        break;
      case 'progress':
        if (!room || room.state !== 'playing' || me.final) return;
        me.live = {
          score: Math.max(0, Math.floor(Number(msg.score) || 0)),
          combo: Math.max(0, Math.floor(Number(msg.combo) || 0)),
          accuracy: Math.max(0, Math.min(100, Number(msg.accuracy) || 0))
        };
        scheduleLive(room);
        break;
      case 'finish':
        if (!room || room.state !== 'playing' || me.final) return;
        me.final = { counts: msg.counts || {}, maxCombo: msg.maxCombo || 0 };
        me.live.score = evaluate(me.final.counts, me.final.maxCombo, room.noteCount).score;
        scheduleLive(room);
        maybeFinish(room);
        break;
      case 'leave':
        leaveRoom(me);
        break;
    }
  });

  conn.on('close', () => { connections.delete(conn); leaveRoom(me); });
}

server.listen(PORT, () => {
  console.log('Beat Box Battle running on http://localhost:' + PORT);
});
