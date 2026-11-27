#!/usr/bin/env node
// Records the demo walkthrough (fictional data) to docs/media/orbit-demo.mp4 and .gif.
// Frames are screenshots stitched by ffmpeg (must be on PATH), so it works with any Playwright install.
//   node demo/record.mjs   (CHROME_PATH=<chrome.exe> to use an already-installed Chromium)
import { chromium } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'docs', 'media');
const port = 4801;
mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, [join(import.meta.dirname, 'start.mjs')], { env: { ...process.env, DEMO_PORT: String(port) }, stdio: 'ignore' });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/api/bots')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 150)); }

const size = { width: 1280, height: 760 };
// CHROME_PATH: use an already-installed Chromium instead of Playwright's bundled one.
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext({ viewport: size, colorScheme: 'dark' });
const page = await ctx.newPage();
const RAW = join(OUT, 'raw'); rmSync(RAW, { recursive: true, force: true }); mkdirSync(RAW);
const FPS = 10; let frame = 0; let recording = true;
const recorder = (async () => { // one frame every 100 ms; a slow screenshot repeats the last frame to keep timing real
  const t0 = Date.now(); let last = null;
  while (recording) {
    const due = Math.floor((Date.now() - t0) / (1000 / FPS));
    if (frame <= due) { last = await page.screenshot({ type: 'jpeg', quality: 85 }).catch(() => last); while (last && frame <= Math.floor((Date.now() - t0) / (1000 / FPS))) writeFileSync(join(RAW, `f${String(frame++).padStart(5, '0')}.jpg`), last); }
    else await new Promise((r) => setTimeout(r, 15));
  }
})();
const pause = (ms) => page.waitForTimeout(ms);
const sidebar = (name) => page.locator('aside .row').filter({ hasText: name }).first();
const typeAndSend = async (sel, text) => { const box = page.locator(sel); await box.click(); await box.pressSequentially(text, { delay: 45 }); await pause(350); await page.keyboard.press('Enter'); };

await page.goto(base, { waitUntil: 'load' });
await pause(2600);
await page.mouse.move(700, 520); await page.mouse.wheel(0, 420); await pause(1800); await page.mouse.wheel(0, -420); await pause(700);

await typeAndSend('#homeInput', 'What should I do today?'); // home composer -> Chief of Staff
await pause(7200);

await sidebar('Mail').click(); await pause(1100);
await typeAndSend('#input', 'Triage my new emails');
await pause(6600);
await page.locator('.card .ch').last().click(); await pause(1400); // expand the steps line

await sidebar('Settings').click(); await pause(2200);
await sidebar('Today').click(); await pause(2400);

recording = false; await recorder;
await ctx.close(); await browser.close(); server.kill();
const frames = join(RAW, 'f%05d.jpg');
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', frames, ...a], { stdio: 'inherit' }); if (r.status !== 0) throw new Error('ffmpeg failed (is it on PATH?)'); };
ff('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', join(OUT, 'orbit-demo.mp4'));
ff('-vf', 'scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', join(OUT, 'orbit-demo.gif'));
rmSync(RAW, { recursive: true, force: true });
console.log(`${frame} frames -> ${readdirSync(OUT).join(', ')}`);
