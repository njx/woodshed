import { beforeEach } from 'vitest';

// The same random numbers each run (as the end-to-end tests have, see e2e/app.js): a test that
// counts how often something's picked doesn't fail now and then by bad luck.
beforeEach(() => {
  let s = Number(process.env.SEED) || 20261006;
  Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
});
