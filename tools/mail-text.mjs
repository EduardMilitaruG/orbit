// Turning raw Gmail payloads into safe plain text for the Mail bot (pure functions, unit-tested).
// Hidden text and zero-width characters are removed because they are a common way to smuggle
// instructions to an AI that the human reader never sees.

/** Removes zero-width and bidi-control characters, and collapses spaces. */
export const clean = (s) => String(s || '').replace(/[​-‏‪-‮⁠-⁤﻿]/g, '').replace(/[ \t]+/g, ' ').trim();

/** Gmail's base64url body data to UTF-8 text. */
export const b64 = (d) => Buffer.from(String(d || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

/** HTML email to readable text: drops comments, styles, scripts and visually hidden elements; keeps link targets. */
export function htmlToText(h) {
  return String(h || '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, '')
    .replace(/<([a-z0-9]+)[^>]*(display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, t) => `${t} [link: ${href.slice(0, 120)}]`)
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

/** The readable body of a Gmail message payload: text/plain if present, otherwise cleaned HTML. Attachments are skipped. */
export function bodyText(part) {
  let plain = ''; let html = '';
  const walk = (p) => {
    if (!p) return;
    if (p.mimeType === 'text/plain' && p.body?.data && !p.filename) plain += b64(p.body.data);
    else if (p.mimeType === 'text/html' && p.body?.data && !p.filename) html += b64(p.body.data);
    for (const c of p.parts || []) walk(c);
  };
  walk(part);
  return clean((plain || htmlToText(html)).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n'));
}
