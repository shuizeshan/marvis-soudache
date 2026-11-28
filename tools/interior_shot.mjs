/* 室内陈设真实渲染截图：无头 Edge + CDP，进到 home / hospital 建筑内部各截一张 */
import fs from "fs";
import http from "http";
import { spawn } from "child_process";
import path from "path";
import os from "os";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./browser.mjs";

const PORT = 9457;
const PROJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GAME_URL = "file:///" + path.join(PROJ, "DeadExtraction.html").replace(/\\/g, "/");
const OUT = path.join(PROJ, "screenshots");
const PROFILE = path.join(os.tmpdir(), "marvis-edge", "interior_shot-" + process.pid + "-" + Date.now());

const EDGE = findBrowser();
const child = spawn(EDGE, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE,
  "--no-first-run", "--no-default-browser-check", "--disable-gpu",
  "--disable-sync", "--disable-features=msEdgeIdentityFRE,msEdgeSync,msEdgeSigninPrompt",
  "--no-service-autorun", "--disable-background-networking",
  "--window-size=1380,860", "--allow-file-access-from-files", "about:blank"],
  { detached: true, stdio: "ignore" });
child.unref();

const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = p => new Promise((res, rej) => {
  http.get({ host: "127.0.0.1", port: PORT, path: p }, r => {
    let d = ""; r.on("data", c => d += c); r.on("end", () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
  }).on("error", rej);
});

let tabs = null;
for (let i = 0; i < 40; i++) {
  try { tabs = await getJSON("/json/list"); if (tabs && tabs.length) break; } catch (e) { }
  await sleep(300);
}
const page = tabs.find(t => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
const pend = new Map(); let mid = 0;
ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
await new Promise(r => ws.addEventListener("open", r));
const send = (method, params = {}) => new Promise(res => { const i = ++mid; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJS = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) console.log("EVAL ERR:", JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1380, height: 860, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: GAME_URL });
await sleep(2600);

async function shoot(name) {
  const shot = await send("Page.captureScreenshot", { format: "png" });
  const p = path.join(OUT, name);
  if (shot.result?.data) { fs.writeFileSync(p, Buffer.from(shot.result.data, "base64")); console.log("saved " + name); }
  else console.log("FAIL " + name);
}

console.log("screen=", await evalJS("window.GAME ? GAME.getScreen() : 'NO_GAME'"));
await evalJS("GAME.newGame(); GAME.startRaid(Object.keys(GAME.MAPS)[0]); 'ok'");
await sleep(200);

/* 依次把玩家放进指定类型建筑中心并标记已进入，等渲染稳定后截图 */
async function inside(type, file) {
  const r = await evalJS(`(function(){
    var raid=GAME.raid, m=raid.map, p=raid.p, T=GAME.TILE, i;
    var b=null;
    for(i=0;i<m.buildings.length;i++){ if(m.buildings[i].type==='${type}' && m.buildings[i].props.length>=6){ b=m.buildings[i]; break; } }
    if(!b) for(i=0;i<m.buildings.length;i++){ if(m.buildings[i].type==='${type}'){ b=m.buildings[i]; break; } }
    if(!b) return 'no-${type}';
    b.visited = true;
    p.x = (b.x + b.w/2) * T; p.y = (b.y + b.h/2) * T;
    GAME.cam.x = p.x; GAME.cam.y = p.y;
    for(i=0;i<12;i++) GAME.step(1/60);
    return JSON.stringify({type:b.type, props:b.props.length, stains:b.stains.length, w:b.w, h:b.h,
      kinds:b.props.map(function(x){return x.k;}).join('/') });
  })()`);
  console.log(type + ":", r);
  await sleep(600);
  await shoot(file);
}

await inside("home", "10_interior_home.png");
await inside("hospital", "11_interior_hospital.png");

/* 未进入的建筑应仍被屋顶遮挡，不应透出家具 */
const cover = await evalJS(`(function(){
  var m=GAME.raid.map, i, n=0;
  for(i=0;i<m.buildings.length;i++) if(m.buildings[i].props.length>0 && !m.buildings[i].visited) n++;
  return '未进入且有陈设的建筑=' + n;
})()`);
console.log(cover);

ws.close();
try { process.kill(-child.pid); } catch (e) { try { child.kill(); } catch (e2) { } }
console.log("done");
