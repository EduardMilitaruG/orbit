// Started by Playwright's webServer: a sandboxed copy of the app with the fake Claude on a fixed port.
import { makeSandbox, startServer } from '../helpers/sandbox.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const box = makeSandbox();
// A routine that started a week ago, so the check-in form and the score are live in the browser tests.
const cfg = JSON.parse(readFileSync(join(box.dir, 'routine.example.json'), 'utf8'));
const start = new Date(); start.setDate(start.getDate() - 7); cfg.startDate = start.toLocaleDateString('sv-SE');
mkdirSync(join(box.dir, 'data', 'routine'), { recursive: true });
writeFileSync(join(box.dir, 'data', 'routine', 'config.json'), JSON.stringify(cfg));
const port = Number(process.env.E2E_PORT || 4790);
const s = await startServer({ dir: box.dir, port });
console.log(`sandbox server on ${s.base}`);
const stop = async () => { await s.stop(); box.cleanup(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
