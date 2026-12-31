import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Lists every file in a directory, as paths relative to it.
export function filesIn(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? filesIn(p).map((f) => `${name}/${f}`) : [name];
  });
}

// What's in a built version of the web app, for the iPhone app, which keeps its own copy and fetches
// newer ones (ios/Woodshed/Updates.swift): when it was built (seconds; the newest is the one to have),
// the commit, and each file with its checksum and size.
export function releaseOf(dir, { built, commit }) {
  const files = {};
  for (const f of filesIn(dir).sort()) {
    if (f === 'sw.js' || f === 'release.json' || /(^|\/)\./.test(f)) continue; // (the app has no service worker)
    const data = readFileSync(join(dir, f));
    files[f] = { sha256: createHash('sha256').update(data).digest('hex'), size: data.length };
  }
  return { built, commit, files };
}
