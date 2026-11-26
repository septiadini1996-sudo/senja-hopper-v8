// shots.mjs — captures the four staged judge screenshots (see shots.json / shots.js).
// Run: node tools/shots.mjs   (writes screenshots/*.jpg, JPEG q82, 1280x720)

import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const { chromium } = await import(new URL('../../tools-env/node_modules/playwright-core/index.mjs', import.meta.url).href);
const exe = join(homedir(), '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell');
const PORT = 8129;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', ['serve.ts'], { cwd: repoRoot, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* gone */ } });
for (let i = 0; i < 40; i++) {
  try { const r = await fetch(`http://localhost:${PORT}`); if (r.ok) break; } catch { /* not up */ }
  await sleep(250);
}
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const shots = [
  ['cover', '1-cover.jpg'],
  ['receipt', '2-receipt.jpg'],
  ['board', '3-board.jpg'],
  ['controls', '4-controls.jpg'],
];
for (const [name, file] of shots) {
  await page.goto(`http://localhost:${PORT}/?shot=${name}`);
  await page.waitForFunction(() => !!globalThis.__senja, null, { timeout: 10000 });
  await sleep(700); // let a few frames paint (prop blur, glitter, stamp)
  await page.screenshot({ path: join(repoRoot, 'screenshots', file), type: 'jpeg', quality: 82 });
  console.log('captured', file);
}
await browser.close();
server.kill();
