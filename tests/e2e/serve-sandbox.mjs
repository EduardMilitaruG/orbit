// Started by Playwright's webServer: a sandboxed copy of the app with the fake Claude on a fixed port.
import { makeSandbox, startServer } from '../helpers/sandbox.mjs';

const box = makeSandbox();
const port = Number(process.env.E2E_PORT || 4790);
const s = await startServer({ dir: box.dir, port });
console.log(`sandbox server on ${s.base}`);
const stop = async () => { await s.stop(); box.cleanup(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
