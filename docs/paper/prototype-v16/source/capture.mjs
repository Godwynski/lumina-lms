// Prototype screenshots, read-only (navigates, scrolls and opens dialogs; never submits a form).
// Usage: node capture.mjs OUTDIR [key ...]      needs a local Chromium (Playwright cache) and Node 22+.
// Signs in through the site's own one-click evaluation accounts; nothing is typed. People's details are masked before every capture.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SHOTS, ACCOUNTS, MASK } from './shots.mjs';

const BASE = process.env.BASE || 'https://stilumina.vercel.app';
const [out, ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const pw = join(process.env.LOCALAPPDATA, 'ms-playwright');
const dir = readdirSync(pw).find(d => d.startsWith('chromium-'));
const sub = readdirSync(join(pw, dir)).find(d => d.startsWith('chrome-win'));
const W = 1280, H = 800, port = 9377;
const chrome = spawn(join(pw, dir, sub, 'chrome.exe'), ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'lum-'))}`, '--hide-scrollbars', '--no-first-run', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const wait = new Map();
async function connect() {
  for (let i = 0; i < 60; i++) {
    try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find(x => x.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {}
    await sleep(250);
  }
  await new Promise(r => ws.addEventListener('open', r));
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } });
}
const cdp = (method, params = {}) => new Promise((res, rej) => { const n = ++id; const t = setTimeout(() => rej(new Error('timeout ' + method)), 45000); wait.set(n, m => { clearTimeout(t); m.error ? rej(new Error(method + ' ' + m.error.message)) : res(m.result); }); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async expr => { const r = await cdp('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
async function go(path) {
  await cdp('Page.navigate', { url: BASE + path }); await sleep(1500);
  for (let i = 0; i < 40; i++) { if (await js(`return document.readyState==='complete' && !document.querySelector('[class*=animate-pulse],[class*=skeleton]')`).catch(() => false)) break; await sleep(400); }
  await sleep(1800);
}
let who = null;
async function signIn(role) {
  if (who === role) return;
  await cdp('Network.clearBrowserCookies'); await go('/');
  if (role) { const st = await js(`const r=await fetch('/api/demo-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:${JSON.stringify(ACCOUNTS[role])}})});return r.status`); if (st !== 200) throw new Error('sign-in ' + role + ' ' + st); }
  who = role;
}
try {
  await connect();
  for (const d of ['Page', 'Runtime', 'Network']) await cdp(d + '.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: "prefers-reduced-motion", value: "no-preference" }] });
  for (const s of SHOTS) {
    if (only.length && !only.includes(s.key)) continue;
    try {
      await signIn(s.role); await go(s.path);
      for (const a of s.steps || []) { const v = await js(a); if (v) console.log('  ', v); await sleep(2200); }
      await js(MASK); await sleep(300);
      const shot = await cdp('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, s.key + '.png'), Buffer.from(shot.data, 'base64'));
      console.log(s.key, await js('return location.pathname'));
    } catch (e) { console.log(s.key, 'FAILED', e.message.slice(0, 200)); }
  }
} finally { try { await cdp('Browser.close'); } catch {} chrome.kill(); }
process.exit(0);
