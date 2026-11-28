/* 机器人连跑：模拟"普通玩家"完成一次搜打撤（搜 3 个容器 → 呼叫撤离 → 坚守），
   统计各图撤离成功率，用于难度曲线校准（目标 55%~75%）。
   用法：node tools/bot_run.js [每图局数，默认 8]
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const GAME_HTML = path.join(__dirname, '..', 'DeadExtraction.html');
const html = fs.readFileSync(GAME_HTML, 'utf8');
const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const code = scripts.join('\n;\n');

function makeCtx() {
  const noop = () => {};
  const ctx = {
    canvas: { width: 1380, height: 860 },
    save: noop, restore: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    arc: noop, rect: noop, fill: noop, stroke: noop, fillRect: noop, strokeRect: noop,
    clearRect: noop, translate: noop, rotate: noop, scale: noop, setTransform: noop,
    fillText: noop, strokeText: noop, drawImage: noop, clip: noop, setLineDash: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    measureText: () => ({ width: 10 }),
    createPattern: () => null, putImageData: noop, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };
  return new Proxy(ctx, { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => (t[k] = v, true) });
}
function makeEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(), style: {}, dataset: {}, children: [],
    width: 1380, height: 860, innerHTML: '', textContent: '', value: '',
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    getContext: () => makeCtx(),
    addEventListener: () => {}, removeEventListener: () => {}, appendChild(c) { this.children.push(c); return c; },
    removeChild: () => {}, insertBefore: c => c, setAttribute: () => {}, getAttribute: () => null,
    querySelector: () => makeEl('div'), querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1380, height: 860, right: 1380, bottom: 860 }),
    focus: () => {}, remove: () => {}, cloneNode: () => makeEl(tag), closest: () => null,
  };
  return el;
}
const listeners = {};
const documentStub = {
  createElement: makeEl,
  createElementNS: (ns, t) => makeEl(t),
  getElementById: () => makeEl('div'),
  querySelector: () => makeEl('div'),
  querySelectorAll: () => [],
  body: makeEl('body'), head: makeEl('head'), documentElement: makeEl('html'),
  addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); },
  removeEventListener: () => {},
  get hidden() { return false; },
};

/* 可复现 RNG：同一种子下地图与掉落一致，便于不同难度参数做配对比较 */
let RNG_STATE = 1;
function seedRng(v) { RNG_STATE = (v >>> 0) || 1; }
const seededMath = {};
for (const k of Object.getOwnPropertyNames(Math)) seededMath[k] = Math[k];
seededMath.random = function () {
  RNG_STATE = (RNG_STATE * 1664525 + 1013904223) >>> 0;
  return RNG_STATE / 4294967296;
};

const sandbox = {
  console: { log: () => {}, warn: () => {}, error: () => {} },
  Math: seededMath, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Error, parseInt, parseFloat, isNaN,
  setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
  requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
  performance: { now: () => Date.now() },
  devicePixelRatio: 1,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  navigator: { userAgent: 'node', maxTouchPoints: 0, vibrate: () => {} },
  document: documentStub,
  addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); },
  removeEventListener: () => {},
  Audio: function () { return { play: () => Promise.resolve(), pause: () => {}, volume: 1 }; },
  AudioContext: function () {
    return {
      state: 'running', currentTime: 0, sampleRate: 44100, destination: {},
      resume: () => Promise.resolve(),
      createOscillator: () => ({ type: '', frequency: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} }, connect: () => {}, start: () => {}, stop: () => {}, onended: null }),
      createGain: () => ({ gain: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} }, connect: () => {} }),
      createBiquadFilter: () => ({ type: '', frequency: { value: 0, setValueAtTime: () => {} }, Q: { value: 0 }, connect: () => {} }),
      createBufferSource: () => ({ buffer: null, connect: () => {}, start: () => {}, stop: () => {} }),
      createBuffer: (ch, len, sr) => ({ getChannelData: () => new Float32Array(len), length: len, numberOfChannels: ch, sampleRate: sr }),
      createDynamicsCompressor: () => ({ threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect: () => {} }),
    };
  },
  Image: function () { return { onload: null, src: '', width: 0, height: 0 }; },
  innerWidth: 1380, innerHeight: 860,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.self = sandbox;

const ctx = vm.createContext(sandbox);
try {
  vm.runInContext(code, ctx, { filename: 'DeadExtraction.html' });
} catch (e) {
  console.log('LOAD ERR:', e.message);
  process.exit(1);
}
const GAME = sandbox.GAME || (sandbox.window && sandbox.window.GAME);
if (!GAME) { console.log('NO GAME INTERFACE'); process.exit(1); }

const TILE = GAME.TILE, MAPW = GAME.MAPW, MAPH = GAME.MAPH;
const DT = 1 / 60;

/* 格级 BFS 寻路：非墙格可走（瓦片 2 = 墙） */
function findPath(m, sx, sy, gx, gy) {
  if (sx === gx && sy === gy) return [];
  const walk = (x, y) => x >= 0 && y >= 0 && x < MAPW && y < MAPH && m.tiles[y * MAPW + x] !== 2;
  if (!walk(gx, gy)) return null;
  const prev = new Int32Array(MAPW * MAPH).fill(-1);
  const seen = new Uint8Array(MAPW * MAPH);
  const q = [sy * MAPW + sx];
  seen[sy * MAPW + sx] = 1;
  let head = 0;
  const goal = gy * MAPW + gx;
  while (head < q.length) {
    const cur = q[head++];
    if (cur === goal) break;
    const cx = cur % MAPW, cy = (cur - cx) / MAPW;
    const nb = [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]];
    for (const [nx, ny] of nb) {
      if (!walk(nx, ny)) continue;
      const k = ny * MAPW + nx;
      if (seen[k]) continue;
      seen[k] = 1; prev[k] = cur; q.push(k);
    }
  }
  if (!seen[goal]) return null;
  const out = [];
  let cur = goal;
  while (cur !== sy * MAPW + sx && cur >= 0) {
    const cx = cur % MAPW, cy = (cur - cx) / MAPW;
    out.push([cx, cy]);
    cur = prev[cur];
  }
  out.reverse();
  return out;
}


const SPEED = 132;   /* 机器人按基础步行速度移动（px/s） */

/* 机器人：有活僵尸靠近就瞄准开火（持枪时），弹药打空自动换弹 */
function botThink(raid) {
  const p = raid.p;
  let near = null, nd = Infinity;
  for (const z of raid.zombies) {
    if (z.dead || z.hp <= 0) continue;
    const d = Math.hypot(z.x - p.x, z.y - p.y);
    if (d < nd) { nd = d; near = z; }
  }
  if (!near) return;
  p.ang = Math.atan2(near.y - p.y, near.x - p.x);
  const w = GAME.curWeapon();
  if (!w) return;
  if (nd < 420) {
    if (!w.melee && p.mag <= 0 && p.reloading <= 0) { GAME.startReload(); return; }
    if (nd < 300) GAME.tryFire();
  }
}

function botStep(raid) { botThink(raid); GAME.step(DT); }

/* 朝目标格中心移动，返回 {ok, used}；ok 表示已到达 */
function teleStep(raid, tx, ty, budget) {
  const cx = (tx + 0.5) * TILE, cy = (ty + 0.5) * TILE;
  let n = 0;
  while (n < budget) {
    const dx = cx - raid.p.x, dy = cy - raid.p.y;
    const d = Math.hypot(dx, dy);
    if (d < 6) return { ok: true, used: n };
    const stepLen = Math.min(d, SPEED * DT);
    raid.p.x += dx / d * stepLen;
    raid.p.y += dy / d * stepLen;
    botStep(raid);
    n++;
    if (raid.phase === 'dead' || raid.result || GAME.getScreen() === 'result') return { ok: false, used: n };
  }
  return { ok: false, used: n };
}

/* 沿 BFS 路径走，返回 {ok, used} */
function walkTo(raid, gx, gy, maxFrames) {
  const path = findPath(raid.map, Math.floor(raid.p.x / TILE), Math.floor(raid.p.y / TILE), gx, gy);
  if (!path) return { ok: false, used: 0 };
  let used = 0;
  for (const [px, py] of path) {
    if (used >= maxFrames) return { ok: false, used };
    const r = teleStep(raid, px, py, Math.min(400, maxFrames - used));
    used += r.used;
    if (!r.ok) return { ok: false, used };
    if (raid.phase === 'dead' || raid.result || GAME.getScreen() === 'result') return { ok: false, used };
  }
  return { ok: true, used };
}

/* 单局：搜 3 个容器 → 撤离点呼叫 → 坚守 */
function runOne(mapId, seed) {
  seedRng(seed);
  GAME.newGame();
  GAME.startRaid(mapId);
  const raid = GAME.raid;
  const m = raid.map;
  const p = raid.p;
  const totalFrames = Math.ceil((raid.timeLimit + 20) / DT);
  let used = 0;

  const targets = [];
  const pool = m.containers.map((c) => ({ x: c.tx, y: c.ty, c }));
  let curX = p.x, curY = p.y;
  for (let pick = 0; pick < 3 && pool.length; pick++) {
    let bestAt = 0, bestD = Infinity;
    for (let k = 0; k < pool.length; k++) {
      const d = Math.hypot(pool[k].x * TILE - curX, pool[k].y * TILE - curY);
      if (d < bestD) { bestD = d; bestAt = k; }
    }
    const t = pool.splice(bestAt, 1)[0];
    targets.push(t);
    curX = t.x * TILE; curY = t.y * TILE;
  }

  let searched = 0;
  for (const t of targets) {
    if (used > totalFrames * 0.5) break;
    const r = walkTo(raid, t.x, t.y, 1600);
    used += r.used;
    if (raid.phase === 'dead' || raid.result || GAME.getScreen() === 'result') break;
    let guard = 0;
    while (guard++ < 300) {
      GAME.keys.e = true;
      botStep(raid); used++;
      if (GAME.pendingLoot || raid.phase === 'dead' || GAME.getScreen() === 'result') break;
    }
    GAME.keys.e = false;
    if (GAME.pendingLoot) { GAME.confirmLoot(); searched++; }
    if (raid.phase === 'dead' || raid.result || GAME.getScreen() === 'result') break;
  }

  if (raid.phase !== 'dead' && !raid.result) {
    let best = m.exits[0], bd = Infinity;
    for (const e of m.exits) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd) { bd = d; best = e; }
    }
    const gx = Math.floor(best.x / TILE), gy = Math.floor(best.y / TILE);
    const r = walkTo(raid, gx, gy, 2400);
    used += r.used;
    let guard = 0;
    while (guard++ < 60 * 15 && raid.phase === 'explore') {
      if (Math.hypot(best.x - p.x, best.y - p.y) > 72) walkTo(raid, gx, gy, 300);
      GAME.keys.e = true;
      botStep(raid); used++;
      if (raid.phase === 'dead' || raid.result || GAME.getScreen() === 'result') break;
    }
    GAME.keys.e = false;
    if (raid.phase === 'extracting') {
      let g2 = 0;
      while (g2++ < 60 * 40) {
        botStep(raid); used++;
        if (raid.phase === 'dead' || raid.result || GAME.getScreen() === 'result') break;
      }
    }
  }

  const res = raid.result || {};
  const hpField = p.hp !== undefined ? p.hp : (p.health !== undefined ? p.health : 0);
  return {
    mapId,
    success: !!res.success,
    time: Math.round(raid.time),
    timeLimit: raid.timeLimit,
    searched,
    kills: raid.kills || 0,
    hp: Math.max(0, Math.round(hpField)),
    reason: res.success ? 'extract' : (raid.phase === 'dead' ? 'dead' : (raid.timeout ? 'timeout' : 'other')),
    deathPhase: raid.phase === 'dead' ? (raid.extracting ? 'extract' : 'explore') : ''
  };
}

const perMap = parseInt(process.argv[2] || '8', 10);
const mapIds = Object.keys(GAME.MAPS);
const all = [];
for (const id of mapIds) {
  const rows = [];
  for (let i = 0; i < perMap; i++) rows.push(runOne(id, 20261121 + i * 7919 + mapIds.indexOf(id) * 104729));
  const okN = rows.filter(r => r.success).length;
  const avgTime = Math.round(rows.reduce((a, r) => a + r.time, 0) / rows.length);
  const avgSearch = (rows.reduce((a, r) => a + r.searched, 0) / rows.length).toFixed(2);
  const avgKill = (rows.reduce((a, r) => a + r.kills, 0) / rows.length).toFixed(1);
  const dead = rows.filter(r => r.reason === 'dead').length;
  const dExplore = rows.filter(r => r.deathPhase === 'explore').length;
  const dExtract = rows.filter(r => r.deathPhase === 'extract').length;
  const to = rows.filter(r => r.reason === 'timeout').length;
  console.log(`${id.padEnd(9)} 局数=${rows.length} 撤离=${okN} 撤离率=${(okN / rows.length * 100).toFixed(1)}% 死亡=${dead} 超时=${to} 平均用时=${avgTime}s/${rows[0].timeLimit}s 平均搜刮=${avgSearch} 平均击杀=${avgKill} 死于搜刮=${dExplore} 死于坚守=${dExtract}`);
  all.push(...rows);
}
const total = all.length, okAll = all.filter(r => r.success).length;
console.log(`合计 ${total} 局：撤离 ${okAll} 局，撤离率 ${(okAll / total * 100).toFixed(1)}%（目标 55%~75%）`);
const pass = okAll / total >= 0.55 && okAll / total <= 0.75;
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(pass ? 0 : 1);
