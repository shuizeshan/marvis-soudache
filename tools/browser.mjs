/* 跨平台浏览器定位：给截图/验证脚本统一使用
   优先级：环境变量 > 系统常见安装路径 > PATH 中可执行的浏览器
   支持 KEY: CHROME_PATH / CHROMIUM_PATH / EDGE_PATH / BROWSER_PATH */
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

function envCandidates() {
  const out = [];
  for (const key of ['CHROME_PATH', 'CHROMIUM_PATH', 'EDGE_PATH', 'BROWSER_PATH']) {
    const v = process.env[key];
    if (v && v.trim()) out.push(v.trim());
  }
  return out;
}

function installCandidates() {
  const out = [];
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
    out.push(
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    );
  } else if (process.platform === 'darwin') {
    out.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else {
    out.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
      '/snap/bin/chromium'
    );
  }
  return out;
}

function pathCandidates() {
  const out = [];
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'msedge', 'chrome'];
  const finder = process.platform === 'win32' ? 'where' : 'which';
  for (const name of names) {
    try {
      const r = spawnSync(finder, [name], { encoding: 'utf8', windowsHide: true });
      if (r.status !== 0) continue;
      for (const line of String(r.stdout || '').split(/\r?\n/)) {
        const p = line.trim();
        if (p) out.push(p);
      }
    } catch (e) { /* 忽略不可用的查找命令 */ }
  }
  return out;
}

export function findBrowser() {
  const found = [...envCandidates(), ...installCandidates(), ...pathCandidates()]
    .find(p => p && existsSync(p));
  if (found) return found;
  throw new Error(
    '未找到 Chrome / Edge / Chromium。请安装其中一个，或设置环境变量 CHROME_PATH 指向浏览器可执行文件。'
  );
}

export default findBrowser;
