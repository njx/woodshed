import { store } from './store.js';
import { dateStr } from './dates.js';
import { chatToSave } from './assistant/chatstore.js';
import { mediaGet, mediaPut, mediaDelete, mediaKeys } from './db.js';
import { clipExt, whileSaving } from './media.js';

// Backups: the practice data, and the chat with the assistant, as a JSON file; or with the recordings too, as a tar archive (which any
// computer opens) of that file and each recording. A tar is only headers between the files, so neither
// making one nor reading it back needs all the recordings in memory at once.

const DATA = 'backup.json', BLOCK = 512;
/** The recordings in an archive, listed in its backup.json. */
interface Listed { id: string; file: string; type: string }
export interface Recording { id: string; blob: Blob }

const bytes = (s: string) => new TextEncoder().encode(s);

// A file's header in a tar (the "ustar" format): its fields are text at fixed places, numbers in octal.
function header(name: string, size: number): Uint8Array<ArrayBuffer> {
  const h = new Uint8Array(BLOCK), put = (at: number, s: string) => h.set(bytes(s), at);
  put(0, name);
  put(100, '0000644\0');
  put(108, '0000000\0');
  put(116, '0000000\0');
  put(124, `${size.toString(8).padStart(11, '0')}\0`);
  put(136, `${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`);
  put(148, '        '); // (the checksum, counted as spaces)
  put(156, '0');
  put(257, 'ustar\0' + '00');
  put(148, `${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `);
  return h;
}
const padding = (size: number) => new Uint8Array((BLOCK - (size % BLOCK)) % BLOCK);

/** A backup to save. missing: recordings in notes that aren't on this device, so not in it. */
export async function makeBackup(withRecordings = false): Promise<{ file: File; missing: number }> {
  const data = { app: 'woodshed', exported: new Date().toISOString(), ...store.state, chat: await chatToSave() };
  const name = `woodshed-backup-${dateStr()}`;
  if (!withRecordings) return { file: new File([JSON.stringify(data, null, 1)], `${name}.json`, { type: 'application/json' }), missing: 0 };
  const recordings: Listed[] = [], parts: BlobPart[] = [];
  let missing = 0;
  const dated = [...store.state.diary.flatMap((e) => (e.media || []).map((clip) => ({ clip, date: e.date }))), ...store.state.tracks.map((t) => ({ clip: t.clip, date: t.added }))];
  for (const [i, { clip, date }] of dated.entries()) {
    if (dated.findIndex((x) => x.clip.id === clip.id) < i) continue; // (a take that's also slowed down)
    const blob = await mediaGet(clip.id);
    if (!blob) { missing++; continue; }
    const file = `recordings/${date} ${recordings.length + 1}.${clipExt(clip, blob)}`;
    recordings.push({ id: clip.id, file, type: blob.type });
    parts.push(header(file, blob.size), blob, padding(blob.size));
  }
  const json = bytes(JSON.stringify({ ...data, recordings }, null, 1));
  return {
    file: new File([header(DATA, json.length), json, padding(json.length), ...parts, new Uint8Array(BLOCK * 2)], `${name}-with-recordings.tar`, { type: 'application/x-tar' }),
    missing,
  };
}

// The files in a tar: where each is.
async function filesIn(tar: Blob): Promise<Map<string, Blob>> {
  const files = new Map<string, Blob>();
  for (let at = 0; at + BLOCK <= tar.size;) {
    const h = new TextDecoder().decode(await tar.slice(at, at + BLOCK).arrayBuffer());
    const name = h.slice(0, 100).split('\0')[0], size = parseInt(h.slice(124, 136), 8);
    if (!name) break; // (the end)
    at += BLOCK;
    if (!(size >= 0) || at + size > tar.size) throw new Error('incomplete');
    files.set(name, tar.slice(at, at + size));
    at += size + padding(size).length;
  }
  return files;
}

/**
 * What's in a backup: its data (as it was written: to be checked, and brought up to date, by migrate)
 * and its recordings. Throws if it isn't one, or isn't all there.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readBackup(file: Blob): Promise<{ data: any; recordings: Recording[] }> {
  const tar = new TextDecoder().decode(await file.slice(257, 262).arrayBuffer()) === 'ustar';
  if (!tar) return { data: JSON.parse(await file.text()), recordings: [] };
  const files = await filesIn(file);
  const { recordings: listed, ...data } = JSON.parse(await files.get(DATA)!.text());
  return {
    data,
    recordings: ((Array.isArray(listed) ? listed : []) as Listed[]).map(({ id, file: name, type }) => {
      const blob = files.get(name);
      if (!blob || typeof id !== 'string') throw new Error('incomplete');
      return { id, blob: blob.slice(0, blob.size, /^(audio|video)\/[\w.+-]+(;.*)?$/.test(type) ? type : '') };
    }),
  };
}

/** Stores a backup's recordings, those that aren't here already: all of them, or (if it throws) none. */
export function storeRecordings(recordings: Recording[]): Promise<void> {
  return whileSaving(async () => {
    if (!recordings.length) return;
    const here = new Set(await mediaKeys()), added: string[] = [];
    try {
      for (const { id, blob } of recordings) {
        if (here.has(id)) continue;
        added.push(id);
        await mediaPut(id, new Blob([await blob.arrayBuffer()], { type: blob.type })); // (a copy: the file may go)
      }
    } catch (err) {
      for (const id of added) await mediaDelete(id).catch(() => {});
      throw err;
    }
  });
}
