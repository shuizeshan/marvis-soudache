/* 桩测试：检查建筑门格是否为 3、门洞是否 2 格宽、是否能从外走进内部 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* 自定位：游戏本体在项目根目录，本脚本在 tools/ 下，可直接 node tools/door_check.js */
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

const sandbox = {
  console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Error, parseInt, parseFloat, isNaN,
  setTimeout: (f) => 0, clearTimeout: () => {}, setInterval: (f) => 0, clearInterval: () => {},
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
  console.log(e.stack.split('\n').slice(0, 4).join('\n'));
  process.exit(1);
}
const GAME = sandbox.GAME || (sandbox.window && sandbox.window.GAME);
if (!GAME) { console.log('NO GAME INTERFACE'); process.exit(1); }

const MAPID = Object.keys(GAME.MAPS)[0];
try { GAME.newGame(); } catch (e) { console.log('newGame err', e.message); }
if (!GAME.base) { console.log('NO BASE'); process.exit(1); }
console.log('mapId=', MAPID, 'base ok');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; }
  else { fail++; console.log('FAIL: ' + name + (extra ? ' | ' + extra : '')); }
}

const POOL = GAME.PROP_POOL, SIZE = GAME.PROP_SIZE;
if (!POOL) { console.log('NO PROP_POOL'); process.exit(1); }
ok('陈设表覆盖 6 类建筑', Object.keys(POOL).length === 6, Object.keys(POOL).join(','));
for (const t of Object.keys(POOL)) {
  const uniq = Array.from(new Set(POOL[t]));
  ok('[' + t + '] 陈设种类 >= 5', uniq.length >= 5, '种类=' + uniq.length);
  ok('[' + t + '] 陈设尺寸均已定义', uniq.every(k => Array.isArray(SIZE[k])), uniq.filter(k => !Array.isArray(SIZE[k])).join(','));
}
ok('decorateMap 已导出', typeof GAME.decorateMap === 'function');
ok('propSlowAt 已导出', typeof GAME.propSlowAt === 'function');

const RUNS = 8;
let blds = 0, propTotal = 0, minPerBld = 99, bad = 0, onDoor = 0, onContainer = 0, stainTotal = 0;
const typeSeen = {};
for (let run = 0; run < RUNS; run++) {
  GAME.startRaid(MAPID);
  const m = GAME.raid.map;
  const TILE = GAME.TILE, MAPW = GAME.MAPW;
  const tget = (x, y) => m.tiles[y * MAPW + x];
  const contSet = new Set(m.containers.map(c => c.tx + ',' + c.ty));
  ok('map 有 tileBld 索引', !!m.tileBld && m.tileBld.length === m.tiles.length);
  ok('propTotal 与实例总数一致', m.propTotal === m.buildings.reduce((a, b) => a + (b.props ? b.props.length : 0), 0), 'propTotal=' + m.propTotal);
  for (const b of m.buildings) {
    blds++;
    const n = b.props ? b.props.length : 0;
    propTotal += n;
    minPerBld = Math.min(minPerBld, n);
    stainTotal += (b.stains || []).length;
    typeSeen[b.type] = typeSeen[b.type] || new Set();
    const doorSet = new Set();
    for (const d of b.doors) {
      const sp = d.span || { x1: d.x, x2: d.x, y1: d.y, y2: d.y };
      for (let x = sp.x1; x <= sp.x2; x++) for (let y = sp.y1; y <= sp.y2; y++) doorSet.add(x + ',' + y);
    }
    for (const pr of b.props) {
      typeSeen[b.type].add(pr.k);
      if (!POOL[b.type] || POOL[b.type].indexOf(pr.k) < 0) { bad++; console.log('  非本类型陈设:', b.type, pr.k); }
      for (let y = pr.ty; y < pr.ty + pr.h; y++) {
        for (let x = pr.tx; x < pr.tx + pr.w; x++) {
          if (tget(x, y) !== 4) { bad++; console.log('  陈设压在非地板格:', pr.k, x, y, 'tile=' + tget(x, y)); }
          if (doorSet.has(x + ',' + y)) onDoor++;
          if (contSet.has(x + ',' + y)) onContainer++;
          if (x < b.x || x >= b.x + b.w || y < b.y || y >= b.y + b.h) { bad++; console.log('  陈设越界:', pr.k, x, y); }
        }
      }
    }
    for (const s of (b.stains || [])) {
      const tx = Math.floor(s.x / TILE), ty = Math.floor(s.y / TILE);
      if (tget(tx, ty) !== 4) { bad++; console.log('  污渍落在非地板格:', tx, ty); }
    }
  }
}
console.log(`建筑总数=${blds} 陈设总数=${propTotal} 单栋最少=${minPerBld} 平均=${(propTotal / blds).toFixed(2)} 污渍=${stainTotal}`);
console.log('类型覆盖:', Object.keys(typeSeen).map(t => t + ':' + typeSeen[t].size).join(' '));
ok('每栋至少 3 件陈设', minPerBld >= 3, '单栋最少=' + minPerBld);
ok('平均每栋 >= 4 件', propTotal / blds >= 4, '平均=' + (propTotal / blds).toFixed(2));
ok('陈设全部落在地板格', bad === 0, '异常=' + bad);
ok('陈设不压门洞', onDoor === 0, '压门格=' + onDoor);
ok('陈设不与容器重叠', onContainer === 0, '重叠=' + onContainer);
ok('每类建筑至少 3 种陈设出现', Object.keys(typeSeen).every(t => typeSeen[t].size >= 3),
  Object.keys(typeSeen).map(t => t + ':' + typeSeen[t].size).join(' '));

/* 减速：大件位置返回 0.74，空地返回 1 */
GAME.startRaid(MAPID);
{
  const m = GAME.raid.map, TILE = GAME.TILE;
  let hit = null;
  for (const b of m.buildings) for (const pr of b.props) if (!hit && GAME.PROP_BULKY[pr.k]) hit = pr;
  if (hit) {
    const cx = (hit.tx + hit.w / 2) * TILE, cy = (hit.ty + hit.h / 2) * TILE;
    ok('踩在大件陈设上减速 0.74', Math.abs(GAME.propSlowAt(m, cx, cy) - 0.74) < 1e-6, 'got=' + GAME.propSlowAt(m, cx, cy));
  } else { ok('存在大件陈设', false); }
  ok('空地不减速', GAME.propSlowAt(m, m.spawn.x, m.spawn.y) === 1, 'got=' + GAME.propSlowAt(m, m.spawn.x, m.spawn.y));
}

/* 渲染冒烟：未进入/已进入两种状态各渲染一次 */
{
  let renderErr = null;
  try {
    GAME.startRaid(MAPID);
    GAME.render();
    const m = GAME.raid.map;
    for (const b of m.buildings) b.visited = true;
    GAME.render();
    for (const b of m.buildings) b.visited = false;
    GAME.render();
  } catch (e) { renderErr = e; }
  ok('渲染含陈设场景不抛异常', !renderErr, renderErr && (renderErr.message + ' @ ' + String(renderErr.stack || '').split('\n')[1]));
}

/* 陈设生成后门仍可走进去 */
{
  const TILE = GAME.TILE;
  GAME.startRaid(MAPID);
  const raid = GAME.raid, m = raid.map, b = m.buildings[0], d = b.doors[0];
  const sp = d.span || { x1: d.x, x2: d.x, y1: d.y, y2: d.y };
  const vert = d.dir ? (d.dir.y !== 0) : (sp.y1 === sp.y2);
  const cx = (sp.x1 + sp.x2 + 1) / 2 * TILE, cy = (sp.y1 + sp.y2 + 1) / 2 * TILE;
  const dir = d.dir || { x: 0, y: 1 };
  const p = raid.p;
  if (vert) { p.x = cx; p.y = cy - dir.y * TILE * 2.5; } else { p.x = cx - dir.x * TILE * 2.5; p.y = cy; }
  const keys = GAME.keys;
  for (const k of Object.keys(keys)) keys[k] = false;
  if (vert) keys[dir.y > 0 ? 's' : 'w'] = true; else keys[dir.x > 0 ? 'd' : 'a'] = true;
  for (let i = 0; i < 150; i++) GAME.step(1 / 60);
  for (const k of Object.keys(keys)) keys[k] = false;
  ok('陈设生成后仍能走进建筑', !!b.visited, JSON.stringify({ px: Math.round(p.x), py: Math.round(p.y) }));
}

console.log(`\n结果: PASS=${pass} FAIL=${fail}`);
process.exit(fail ? 1 : 0);
