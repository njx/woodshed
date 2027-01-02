import { defineConfig } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { filesIn, releaseOf } from './scripts/release.js';

// Emits sw.js with the full list of built files to precache, and a version that changes
// whenever any of them change (so phones pick up new releases).
function serviceWorker() {
  return {
    name: 'woodshed-service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      // Instrument samples are cached when first used (see sw.js), not at install.
      const publicFiles = filesIn('public').filter((f) => !f.startsWith('samples'));
      const assets = ['./', ...Object.keys(bundle), ...publicFiles];
      const hash = createHash('sha256');
      for (const out of Object.values(bundle)) hash.update(out.code ?? out.source ?? '');
      for (const f of publicFiles) hash.update(readFileSync(join('public', f)));
      const version = hash.digest('hex').slice(0, 10);
      const source = readFileSync('src/sw.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('__ASSETS__', JSON.stringify(assets));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// Writes release.json: what's in this version, for the iPhone app to fetch it by (see scripts/release.js).
function release() {
  return {
    name: 'woodshed-release',
    apply: 'build',
    writeBundle({ dir }) { // (once everything's written)
      let commit = 'unknown';
      try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a checkout */ }
      writeFileSync(join(dir, 'release.json'), JSON.stringify(releaseOf(dir, { built: Math.floor(Date.now() / 1000), commit })));
    },
  };
}

// What the page may load and connect to (a Content-Security-Policy, in the built page): the app's own
// files, Anthropic's API, and Google's text to speech and Gemini (googlevoice.ts, gemini.ts). It stops the usual ways something that got into the page could run a script,
// or quietly send the API key or the practice data elsewhere. Another service has to be added here.
const ALLOWED = {
  'default-src': "'self'",
  'script-src': "'self' 'wasm-unsafe-eval'", // (the app's own only; some of it compiled: see src/slow.ts)
  'style-src': "'self' 'unsafe-inline'", // (styles set on elements)
  'img-src': "'self' data: blob:",
  'media-src': "'self' data: blob:",
  'connect-src': "'self' data: blob: https://api.anthropic.com https://texttospeech.googleapis.com https://generativelanguage.googleapis.com",
  'object-src': "'none'",
  'base-uri': "'none'",
  'form-action': "'none'",
};
function contentPolicy() {
  const content = Object.entries(ALLOWED).map(([k, x]) => `${k} ${x}`).join('; ');
  return {
    name: 'woodshed-content-policy',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' }],
  };
}

// virtual:seed-charts — chord charts for the starting tune list, from the JazzStandards git
// submodule (vendor/JazzStandards), matched by title and converted at build time. They seed
// each tune's chart; after that the chart is the tune's own.
function seedCharts() {
  const id = 'virtual:seed-charts';
  const file = 'vendor/JazzStandards/JazzStandards.json';
  return {
    name: 'woodshed-seed-charts',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    async load(resolved) {
      if (resolved !== `\0${id}`) return null;
      if (!existsSync(file)) this.error(`Chord charts are missing (${file}). Run: git submodule update --init`);
      this.addWatchFile(file);
      const { SEED_TUNES } = await import('./src/data/tunes.ts');
      const { indexStandards, findStandard } = await import('./src/standards.ts');
      const { chartFromStandard } = await import('./src/chords.ts');
      const index = indexStandards(JSON.parse(readFileSync(file, 'utf8')));
      const charts = {};
      for (const t of SEED_TUNES) {
        const x = findStandard(index, t.name);
        if (x) charts[t.name] = chartFromStandard(x);
      }
      return `export default ${JSON.stringify(charts)};`;
    },
  };
}

export default defineConfig({
  base: './',
  // abcjs (notation) is ~500 KB, loaded separately and only when notation is shown.
  build: { target: 'es2020', chunkSizeWarningLimit: 600 },
  plugins: [seedCharts(), contentPolicy(), serviceWorker(), release()],
  test: { environment: 'node', include: ['test/**/*.test.js'], setupFiles: ['test/seed.js'] },
});
