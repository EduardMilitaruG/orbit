#!/usr/bin/env node
// One-time Gmail sign-in for the Mail bot, READ-ONLY (scope gmail.readonly: it cannot send, delete,
// archive, label or mark anything). Installed-app OAuth with PKCE and a loopback redirect: you approve
// it yourself in your browser; this script never sees your password.
// Uses the Google OAuth client already set up for job-hunter (GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET in
// its .env). The token is stored in agent-army/data/secrets/gmail-read-token.json (git-ignored).
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { exec } from 'node:child_process';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const TOKEN_FILE = resolve(ROOT, 'data', 'secrets', 'gmail-read-token.json');
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const env = {};
try {
  for (const line of readFileSync(resolve(ROOT, '..', 'jobfy-qa', 'job-hunter', '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env */ }
const clientId = process.env.GMAIL_CLIENT_ID || env.GMAIL_CLIENT_ID;
const clientSecret = process.env.GMAIL_CLIENT_SECRET || env.GMAIL_CLIENT_SECRET;
if (!clientId || !clientSecret) { console.error('No Google OAuth client found (GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET).'); process.exit(1); }

const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = randomBytes(16).toString('hex');
let redirectUri = '';

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.searchParams.get('error')) { res.writeHead(400).end(`Google said: ${url.searchParams.get('error')}. You can close this tab.`); console.error('Cancelled.'); server.close(); return; }
  if (url.searchParams.get('state') !== state || !url.searchParams.get('code')) { res.writeHead(400).end('Unexpected request.'); return; }
  const token = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: url.searchParams.get('code'), client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier }).toString(),
  }).then((r) => r.json());
  if (!token.refresh_token) {
    res.writeHead(500).end('No refresh token returned. Remove the app in your Google account permissions and try again.');
    console.error('No refresh token returned.');
  } else if (!String(token.scope || '').split(' ').includes(SCOPE) || String(token.scope).split(' ').some((s) => s.includes('gmail') && s !== SCOPE)) {
    res.writeHead(500).end('Unexpected permissions returned; nothing was saved.');
    console.error(`Unexpected scopes: ${token.scope}`);
  } else {
    mkdirSync(dirname(TOKEN_FILE), { recursive: true });
    writeFileSync(TOKEN_FILE, JSON.stringify({ refresh_token: token.refresh_token, scope: token.scope, created: new Date().toISOString() }), { mode: 0o600 });
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('Gmail connected for the Mail bot (read-only). You can close this tab.');
    console.log('Connected: read-only Gmail token saved for the Mail bot.');
  }
  server.close();
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
redirectUri = `http://127.0.0.1:${server.address().port}`;
const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
auth.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256', state }).toString();
console.log('Opening Google in your browser. Approve "Read your email" (read-only). If it does not open, use this link:\n');
console.log(auth.toString());
exec(`start "" "${auth.toString()}"`); // Windows: open the default browser
setTimeout(() => { console.error('Timed out after 5 minutes.'); process.exit(1); }, 5 * 60_000).unref();
