import type { Item, ItemLink } from './types.js';

// Links you've put on a tune or exercise: backing tracks in Dropbox, iReal Pro charts, videos,
// lessons, PDFs. Each has a name of its own on that item, which is how it's referred to.

const MAX_URL = 20000; // (an iReal Pro link holds the whole chart)
// Only links that open a page or iReal Pro: never one that runs as code (javascript:, data:).
const LINK = /(?<![\w:])(?:https?|irealb|irealbook):\/\/[^\s<>"]+/i;

/** The link in what was pasted (there may be words around it, as apps share them), or null. */
export function readLink(text: string): string | null {
  const s = text.trim();
  // (One typed without its https://.)
  const url = s.match(LINK)?.[0] ?? (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s) ? `https://${s}` : null);
  if (!url || url.length > MAX_URL) return null;
  if (/^irealb/i.test(url)) return url;
  try { return new URL(url.replace(/[.,;]+$/, '')).href; } catch { return null; } // (a sentence's end isn't the link's)
}

const SITES: [RegExp, string][] = [
  [/(^|\.)dropbox\.com$/, 'Dropbox'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)spotify\.com$/, 'Spotify'],
  [/(^|\.)music\.apple\.com$/, 'Apple Music'], [/(^|\.)icloud\.com$/, 'iCloud'], [/(^|\.)drive\.google\.com$/, 'Google Drive'],
  [/(^|\.)soundcloud\.com$/, 'SoundCloud'],
];
/** Where a link goes: "Dropbox", "iReal Pro", or the site's address. */
export function linkSite(url: string): string {
  if (/^irealb/i.test(url)) return 'iReal Pro';
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return SITES.find(([re]) => re.test(host))?.[1] ?? host;
  } catch { return ''; }
}

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/** A name for a link that wasn't given one: its file's or song's, if the link says; otherwise its site's. */
export function linkName(url: string): string {
  let name = '';
  // (An iReal Pro link starts with the song's title: "Girl From Ipanema, The=Jobim…".)
  if (/^irealb/i.test(url)) name = decode(url.replace(/^\w+:\/\//, '')).replace(/^search\?/, '').split('=')[0];
  else {
    try { name = decode(new URL(url).pathname.split('/').pop() || '').match(/^(.+)\.(mp3|m4a|wav|aiff?|flac|aac|ogg|mp4|mov|pdf)$/i)?.[1] ?? ''; } catch { /* its site's */ }
    name = name.replace(/[+_]/g, ' ');
  }
  return name.replace(/\s+/g, ' ').trim().slice(0, 100) || linkSite(url);
}

/** A name no other of its links has ("YouTube", then "YouTube 2"). */
export function freeName(item: Item, name: string): string {
  const taken = new Set((item.links || []).map((l) => l.name.toLowerCase()));
  let out = name;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${name} ${n}`;
  return out;
}

/** Saved or imported ones, checked: only links it would have taken, each with a name of its own. */
export function readLinks(x: unknown): ItemLink[] {
  const item = { links: [] as ItemLink[] };
  for (const l of Array.isArray(x) ? x : []) {
    const url = typeof l?.url === 'string' ? readLink(l.url) : null;
    if (!url || item.links.length >= 50) continue;
    item.links.push({ url, name: freeName(item as unknown as Item, (typeof l.name === 'string' && l.name.trim().slice(0, 100)) || linkName(url)) });
  }
  return item.links;
}
