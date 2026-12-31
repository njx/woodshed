import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releaseOf } from '../scripts/release.js';

describe('release.json, for the iPhone app', () => {
  it('has each file the app needs, with its checksum and size', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-'));
    mkdirSync(join(dir, 'assets/deep'), { recursive: true });
    for (const [f, text] of Object.entries({ 'index.html': 'hello', 'assets/deep/a.js': '♭', 'sw.js': 'x', 'release.json': '{}', '.DS_Store': 'x' })) writeFileSync(join(dir, f), text);
    expect(releaseOf(dir, { built: 5, commit: 'abc' })).toEqual({
      built: 5,
      commit: 'abc',
      files: {
        'index.html': { sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824', size: 5 },
        'assets/deep/a.js': { sha256: expect.stringMatching(/^[0-9a-f]{64}$/), size: 3 },
      },
    });
  });
});
