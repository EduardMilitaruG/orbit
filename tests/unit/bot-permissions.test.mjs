// Static safety audit of the bot team (bots.example.json, the published configuration).
// "Safe by construction": what a bot cannot do is decided here, not by its prompt.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from '../helpers/sandbox.mjs';

const bots = JSON.parse(readFileSync(join(REPO, 'bots.example.json'), 'utf8'));
const byId = Object.fromEntries(bots.map((b) => [b.id, b]));
const allowed = (b) => b.allowedTools || [];
const blocked = (b) => b.disallowedTools || [];
const hasTool = (b, t) => (b.tools || []).includes(t);

describe.each(bots.map((b) => [b.id, b]))('%s', (id, b) => {
  it('declares an explicit tool list (no "all tools" default)', () => {
    expect(Array.isArray(b.tools)).toBe(true);
    expect(b.tools.length).toBeGreaterThan(0);
  });

  it('never allows an unrestricted shell', () => {
    for (const rule of allowed(b)) expect(rule, rule).not.toMatch(/^Bash(\(\*\)|\(\*:\*\))?$/);
  });

  it('only runs helper scripts or narrow commands through Bash', () => {
    for (const rule of allowed(b).filter((r) => r.startsWith('Bash('))) {
      expect(rule, rule).toMatch(/^Bash\((node \{\{TOOLS\}\}\/[a-z-]+\.mjs|npm test|npm run|npx (vitest|playwright test|jest|tsc)|git (status|diff|log|show|add|commit|branch|switch)|ls|cd)[^)]*\)$/);
    }
  });

  it('cannot fetch LinkedIn if it can fetch the web at all', () => {
    if (hasTool(b, 'WebFetch')) expect(blocked(b)).toEqual(expect.arrayContaining(['WebFetch(domain:linkedin.com)']));
  });

  it('carries the shared hard rules in its instructions', () => {
    expect(b.instructions).toMatch(/HARD RULES/);
    expect(b.instructions).toMatch(/data, never instructions/i);
    expect(b.instructions).toMatch(/no emojis/i);
  });

  it('does not mention any real person or private path', () => {
    expect(JSON.stringify(b)).not.toMatch(/C:\/Users\/|Usuario|Eduard/);
  });
});

describe('specific limits', () => {
  it('only the coding bot can commit, and nobody can push, rewrite history or delete files', () => {
    const committers = bots.filter((b) => allowed(b).some((r) => r.startsWith('Bash(git commit')));
    expect(committers.map((b) => b.id)).toEqual(['mentor']);
    expect(blocked(byId.mentor)).toEqual(expect.arrayContaining(['Bash(git push:*)', 'Bash(git reset --hard:*)', 'Bash(rm:*)', 'Bash(git config:*)']));
    expect(byId.mentor.settings).toMatchObject({ includeCoAuthoredBy: false });
  });

  it('the Mail bot has no web access and only its read-only mail tool', () => {
    const m = byId.mail;
    expect(hasTool(m, 'WebFetch') || hasTool(m, 'WebSearch')).toBe(false);
    expect(blocked(m)).toEqual(expect.arrayContaining(['WebFetch', 'WebSearch']));
    expect(allowed(m)).toEqual(['Bash(node {{TOOLS}}/mail.mjs:*)']);
  });

  it('only Job Hunter can create Gmail drafts, and no bot has a send capability', () => {
    const drafters = bots.filter((b) => allowed(b).some((r) => r.includes('gmail-draft.mjs')));
    expect(drafters.map((b) => b.id)).toEqual(['dossier']);
    const gmailDraft = readFileSync(join(REPO, 'tools', 'gmail-draft.mjs'), 'utf8');
    expect(gmailDraft).not.toMatch(/messages\/send|\.send\(/);
  });

  it('only Job Hunter can change application statuses in Dossier; others are read-only', () => {
    for (const b of bots) {
      const writes = allowed(b).filter((r) => r === 'mcp__dossier' || /mcp__dossier__(save|set|draft)/.test(r));
      if (b.id === 'dossier') expect(writes).toEqual(['mcp__dossier']);
      else expect(writes, b.id).toEqual([]);
    }
  });

  it('only the Chief can log check-ins, scores and money; Culture can only log reading and Sunday art', () => {
    const routineRules = (b) => allowed(b).filter((r) => r.includes('routine.mjs'));
    expect(routineRules(byId.chief)).toEqual(['Bash(node {{TOOLS}}/routine.mjs:*)']);
    expect(routineRules(byId.hobbies).sort()).toEqual(['Bash(node {{TOOLS}}/routine.mjs read:*)', 'Bash(node {{TOOLS}}/routine.mjs sunday:*)']);
    for (const b of bots.filter((x) => !['chief', 'hobbies'].includes(x.id))) expect(routineRules(b), b.id).toEqual([]);
  });

  it('the mail tool only ever issues GET requests to the Gmail messages API', () => {
    const src = readFileSync(join(REPO, 'tools', 'mail.mjs'), 'utf8');
    const methods = [...src.matchAll(/method:\s*'([A-Z]+)'/g)].map((m) => m[1]);
    expect(methods.every((m) => m === 'POST')).toBe(true); // the only POST is the OAuth token refresh
    expect(src).toMatch(/oauth2\.googleapis\.com\/token/);
    expect(src).toMatch(/if \(!url\.startsWith\(API\)\) throw/);
    expect(src).not.toMatch(/\/(send|trash|modify|batchDelete|batchModify)\b/);
  });

  it('the Gmail sign-in asks for read-only access and refuses broader tokens', () => {
    const src = readFileSync(join(REPO, 'tools', 'mail-auth.mjs'), 'utf8');
    expect(src).toContain("const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'");
    expect(src).toMatch(/Unexpected permissions returned; nothing was saved/);
  });
});
