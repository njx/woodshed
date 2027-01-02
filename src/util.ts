export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c as '&']);
export const clone = <T>(o: T): T => structuredClone(o);

export function weightedPick<T>(items: T[], weightFn: (x: T) => number): T | null {
  const weights = items.map(weightFn);
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total) return null;
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}
export function randomOf<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
// Loose title match: case, punctuation, curly quotes and a leading "The"/"A" don't matter.
export function normTitle(s: string): string {
  return s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^(the|a) /, '')
    .replace(/[^a-z0-9]/g, '');
}
// A name as it's alphabetized: without a leading "The", "A" or "An", or quote marks and the like.
export function sortName(name: string): string {
  const bare = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '');
  return bare(bare(name).replace(/^(the|an?)\s+(?=.*[\p{L}\p{N}])/iu, '')) || name;
}
export const alphabetical = (a: { name: string }, b: { name: string }): number => sortName(a.name).localeCompare(sortName(b.name)) || a.name.localeCompare(b.name);

/** The same things in a random order (a new list). */
export function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** What a promise comes to, unless it takes longer than ms: then it fails (an iPhone can leave one unanswered for good). */
export function within<T>(ms: number, what: Promise<T>): Promise<T> {
  return new Promise((done, fail) => {
    const late = setTimeout(() => fail(new Error('timeout')), ms);
    what.then(done, fail).finally(() => clearTimeout(late));
  });
}
