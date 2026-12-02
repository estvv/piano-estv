import { pieceDuration, renderScore, trimSilence, type Piece, type PieceDifficulty, type PieceNote, type Score } from '@piano/shared';
import { api } from '../../lib/api';
import type { Best, Practice } from './api';
import type { PieceCopy } from './pieceCopy';
import type { PieceFolder, PieceMeta, PieceSummary, StoredPiece } from './types';

// Pieces of a guest (no account): kept in this browser, in IndexedDB, never
// sent. They do what the server does for an account (backend/src/routes/pieces.ts),
// and are offered to an account when one logs in (GuestImport.tsx).

const DB = 'piano-guest';
const PIECES = 'pieces';
const FOLDERS = 'folders';
const TAKES = 'takes';
const TIME = 'time';

interface LocalPiece extends StoredPiece {
  note_count: number;
  duration: number;
  created_at: number;
}
interface LocalTake { id?: number; piece_id: number; level: string; part: string; score: number; at: number }
interface LocalTime { piece_id: number; day: string; seconds: number }

export type CreateBody = Partial<Omit<PieceCopy, 'piece'>> & { piece: Piece; folder_id?: number | null; difficulty?: PieceDifficulty | null; description?: string | null };
export type UpdateBody = Partial<PieceMeta> & Partial<Pick<StoredPiece, 'cover' | 'level' | 'sections' | 'edits' | 'numbers' | 'lyrics' | 'numbering' | 'whole' | 'sequence'>> & { tracks_enabled?: boolean[] };
export type NotesBody = Partial<Pick<StoredPiece, 'sections' | 'edits' | 'lyrics'>> & { bpm?: number; notes: PieceNote[] };

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('Ce navigateur ne peut pas garder de morceaux'));
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(PIECES, { keyPath: 'id', autoIncrement: true });
      db.createObjectStore(FOLDERS, { keyPath: 'id', autoIncrement: true });
      db.createObjectStore(TAKES, { keyPath: 'id', autoIncrement: true }).createIndex('piece', 'piece_id');
      db.createObjectStore(TIME, { keyPath: ['piece_id', 'day'] }).createIndex('piece', 'piece_id');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Ce navigateur refuse de garder des morceaux (navigation privée ?)'));
  }).catch((e) => {
    opening = null;
    throw e;
  });
  return opening;
}

const done = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error ?? new Error('Stockage du navigateur indisponible'));
});

async function store(name: string, mode: IDBTransactionMode = 'readonly') {
  return (await open()).transaction(name, mode).objectStore(name);
}
const all = async <T>(name: string) => done((await store(name)).getAll()) as Promise<T[]>;
const one = async <T>(name: string, key: IDBValidKey) => done((await store(name)).get(key)) as Promise<T | undefined>;
const put = async (name: string, value: unknown) => Number(await done((await store(name, 'readwrite')).put(value)));
const remove = async (name: string, key: IDBValidKey) => void await done((await store(name, 'readwrite')).delete(key));
async function removeOf(name: string, pieceId: number) {
  const s = await store(name, 'readwrite');
  const keys = await done(s.index('piece').getAllKeys(pieceId));
  await Promise.all(keys.map((k) => done(s.delete(k))));
}

const notFound = () => new Error('Morceau introuvable');
async function piece(id: number) {
  const p = await one<LocalPiece>(PIECES, id);
  if (!p) throw notFound();
  return p;
}

// Covers are searched by the server (open to guests, a few a minute).
async function searchCover(title: string, artist: string | null): Promise<string> {
  const found = await api<{ cover: string | null }>(`/pieces/cover?${new URLSearchParams({ title, ...(artist ? { artist } : {}) })}`).catch(() => null);
  return found?.cover ?? '';
}
// That of an account's piece cannot be read here.
const keptCover = (c: string | null | undefined) => (c && !c.startsWith('/api/') ? c : null);

const text = (s: string | null | undefined) => s?.trim() || null;
const byTime = (notes: PieceNote[]) => [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);
const shape = (notes: PieceNote[]) => ({ notes, note_count: notes.length, duration: pieceDuration(notes) });

async function hasFolder(id: number | null | undefined) {
  if (id != null && !(await one(FOLDERS, id))) throw new Error('Dossier introuvable');
}

// Days in the time zone of this device.
const dayFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = (ms: number) => dayFormat.format(new Date(ms));
function shiftDay(day: string, delta: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
const DAYS = 13 * 7;
const TOP = 8;

function bestsOf(takes: LocalTake[]): Best[] {
  const by = new Map<string, Best>();
  for (const t of takes) {
    const key = `${t.level}\n${t.part}`;
    const b = by.get(key) ?? { level: t.level as Best['level'], part: t.part, best: 0, count: 0 };
    by.set(key, { ...b, best: Math.max(b.best, t.score), count: b.count + 1 });
  }
  return [...by.values()];
}

export const localPieces = {
  async list(): Promise<PieceSummary[]> {
    const rows = await all<LocalPiece>(PIECES);
    return rows
      .map((p) => ({ id: p.id, title: p.title, artist: p.artist ?? null, description: p.description ?? null, cover: p.cover || null, folder_id: p.folder_id ?? null, difficulty: p.difficulty ?? null, source: p.source, bpm: p.bpm ?? null, note_count: p.note_count, duration: p.duration, created_at: p.created_at }))
      .sort((a, b) => b.created_at - a.created_at);
  },

  async get(id: number): Promise<StoredPiece> {
    const { note_count: _n, duration: _d, created_at: _c, ...p } = await piece(id);
    return { ...p, cover: p.cover || null, level: p.level ?? 'original', numbering: p.numbering ?? 'order', whole: !!p.whole };
  },

  async create(b: CreateBody): Promise<{ id: number }> {
    await hasFolder(b.folder_id);
    const { piece: sent, score } = b;
    const { notes, sections, edits, lyrics } = score
      ? { notes: renderScore(score).notes, sections: null, edits: null, lyrics: b.lyrics ?? null }
      : trimSilence({ notes: sent.notes, sections: b.sections ?? null, edits: b.edits ?? null, lyrics: b.lyrics ?? null });
    const artist = text(sent.artist);
    const cover = (b.cover !== undefined ? keptCover(b.cover) : null) ?? (await searchCover(sent.title, artist));
    const row: Omit<LocalPiece, 'id'> = {
      title: sent.title,
      artist,
      description: text(b.description),
      cover,
      folder_id: b.folder_id ?? null,
      difficulty: b.difficulty ?? null,
      source: score ? 'manual' : sent.source,
      bpm: score ? score.bpm : sent.bpm,
      ...(!score && sent.tracks?.length ? { tracks: sent.tracks } : {}),
      score: score ?? null,
      level: b.level ?? 'original',
      sections,
      edits,
      numbers: b.numbers ?? null,
      lyrics: lyrics?.length ? lyrics : null,
      numbering: b.numbering ?? 'order',
      whole: !!b.whole,
      sequence: b.sequence && (b.sequence.left || b.sequence.right) ? b.sequence : null,
      ...shape(byTime(notes)),
      created_at: Date.now(),
    };
    return { id: await put(PIECES, row) };
  },

  async update(id: number, b: UpdateBody): Promise<{ cover: string | null }> {
    await hasFolder(b.folder_id);
    const old = await piece(id);
    const next: LocalPiece = { ...old };
    for (const key of ['title', 'folder_id', 'difficulty', 'level', 'sections', 'numbers', 'numbering', 'whole', 'edits'] as const) {
      if (b[key] !== undefined) (next as unknown as Record<string, unknown>)[key] = b[key];
    }
    if (b.artist !== undefined) next.artist = text(b.artist);
    if (b.description !== undefined) next.description = text(b.description);
    if (b.lyrics !== undefined) next.lyrics = b.lyrics?.length ? b.lyrics : null;
    if (b.sequence !== undefined) next.sequence = b.sequence && (b.sequence.left || b.sequence.right) ? b.sequence : null;
    if (b.tracks_enabled !== undefined) {
      const tracks = old.tracks ?? [];
      if (b.tracks_enabled.length !== tracks.length) throw new Error('Pistes invalides');
      next.tracks = tracks.map((t, i) => ({ ...t, enabled: b.tracks_enabled![i] }));
    }
    if (b.cover !== undefined) next.cover = keptCover(b.cover) ?? '';
    else if (next.title !== old.title || next.artist !== old.artist) next.cover = await searchCover(next.title, next.artist ?? null);
    await put(PIECES, next);
    return { cover: next.cover || null };
  },

  async saveNotes(id: number, change: NotesBody) {
    const old = await piece(id);
    if (old.score) throw new Error('Ce morceau se modifie par ses chiffres');
    const next: LocalPiece = { ...old, ...shape(byTime(change.notes)) };
    if (change.bpm !== undefined) next.bpm = change.bpm;
    if (change.sections !== undefined) next.sections = change.sections;
    if (change.edits !== undefined) next.edits = change.edits;
    if (change.lyrics !== undefined) next.lyrics = change.lyrics;
    await put(PIECES, next);
  },

  async saveScore(id: number, score: Score) {
    const old = await piece(id);
    if (!old.score) throw new Error('Ce morceau est importé');
    await put(PIECES, { ...old, score, bpm: score.bpm, sections: null, ...shape(renderScore(score).notes) });
  },

  async remove(id: number) {
    await remove(PIECES, id);
    await removeOf(TAKES, id);
    await removeOf(TIME, id);
  },

  async practice(now = Date.now()): Promise<Practice> {
    const [times, pieces, takes] = await Promise.all([all<LocalTime>(TIME), all<LocalPiece>(PIECES), all<LocalTake>(TAKES)]);
    const today = dayKey(now);
    const perDay = new Map<string, number>();
    const perPiece = new Map<number, { seconds: number; last: string }>();
    for (const t of times) {
      perDay.set(t.day, (perDay.get(t.day) ?? 0) + t.seconds);
      const p = perPiece.get(t.piece_id) ?? { seconds: 0, last: t.day };
      perPiece.set(t.piece_id, { seconds: p.seconds + t.seconds, last: t.day > p.last ? t.day : p.last });
    }
    const byId = new Map(pieces.map((p) => [p.id, p]));
    const best = (id: number) => takes.filter((t) => t.piece_id === id).reduce<number | null>((m, t) => Math.max(m ?? 0, t.score), null);
    return {
      today: perDay.get(today) ?? 0,
      days: Array.from({ length: DAYS }, (_, i) => {
        const day = shiftDay(today, i - DAYS + 1);
        return { day, seconds: perDay.get(day) ?? 0 };
      }),
      pieces: [...perPiece]
        .filter(([id]) => byId.has(id))
        .sort((a, b) => b[1].seconds - a[1].seconds)
        .slice(0, TOP)
        .map(([id, t]) => {
          const p = byId.get(id)!;
          return { id, title: p.title, artist: p.artist ?? null, cover: p.cover || null, seconds: t.seconds, last: t.last, best: best(id) };
        }),
    };
  },

  async addTime(id: number, seconds: number) {
    await piece(id);
    const day = dayKey(Date.now());
    const old = await one<LocalTime>(TIME, [id, day]);
    await put(TIME, { piece_id: id, day, seconds: (old?.seconds ?? 0) + Math.round(seconds) });
  },

  async takes(id: number): Promise<Best[]> {
    await piece(id);
    return bestsOf(await done((await store(TAKES)).index('piece').getAll(id)));
  },

  async addTake(id: number, take: { level: string; part: string; score: number }): Promise<Best[]> {
    await piece(id);
    await put(TAKES, { piece_id: id, level: take.level, part: take.part, score: take.score, at: Date.now() });
    return localPieces.takes(id);
  },
};

// The folders, a tree in each parent's order of priority (as on the server).
async function nextPosition(parent: number | null) {
  const siblings = (await all<PieceFolder>(FOLDERS)).filter((f) => f.parent_id === parent);
  return siblings.reduce((m, f) => Math.max(m, f.position), -1) + 1;
}

export const localFolders = {
  async list(): Promise<PieceFolder[]> {
    return (await all<PieceFolder>(FOLDERS)).sort((a, b) => a.position - b.position || a.id - b.id);
  },

  async create(name: string, parent_id: number | null = null): Promise<{ id: number }> {
    if (parent_id !== null && !(await one(FOLDERS, parent_id))) throw new Error('Dossier parent introuvable');
    return { id: await put(FOLDERS, { name: name.trim(), parent_id, position: await nextPosition(parent_id) }) };
  },

  async update(id: number, change: { name?: string; parent_id?: number | null }) {
    const folders = await all<PieceFolder>(FOLDERS);
    const byId = new Map(folders.map((f) => [f.id, f]));
    const current = byId.get(id);
    if (!current) throw new Error('Dossier introuvable');
    const next = { ...current };
    if (change.parent_id !== undefined && change.parent_id !== current.parent_id) {
      if (change.parent_id !== null && !byId.has(change.parent_id)) throw new Error('Dossier parent introuvable');
      for (let at: number | null = change.parent_id; at !== null; at = byId.get(at)?.parent_id ?? null) {
        if (at === id) throw new Error('Un dossier ne peut pas aller dans un de ses sous-dossiers');
      }
      next.parent_id = change.parent_id;
      next.position = await nextPosition(change.parent_id);
    }
    if (change.name !== undefined) next.name = change.name.trim();
    await put(FOLDERS, next);
  },

  async reorder(ids: number[]) {
    const byId = new Map((await all<PieceFolder>(FOLDERS)).map((f) => [f.id, f]));
    for (const [position, id] of ids.entries()) {
      const f = byId.get(id);
      if (f) await put(FOLDERS, { ...f, position });
    }
  },

  // Nothing is lost: the folder's pieces and subfolders move up to its parent.
  async remove(id: number) {
    const current = await one<PieceFolder>(FOLDERS, id);
    if (!current) return;
    for (const p of await all<LocalPiece>(PIECES)) if (p.folder_id === id) await put(PIECES, { ...p, folder_id: current.parent_id });
    let at = await nextPosition(current.parent_id);
    const children = (await localFolders.list()).filter((f) => f.parent_id === id);
    for (const c of children) await put(FOLDERS, { ...c, parent_id: current.parent_id, position: at++ });
    await remove(FOLDERS, id);
  },
};

// What a guest has here, for the account that logs in on this device.
export async function localContent() {
  const [pieces, folders] = await Promise.all([all<LocalPiece>(PIECES), localFolders.list()]).catch(() => [[], []] as [LocalPiece[], PieceFolder[]]);
  return { pieces, folders };
}

export async function clearLocal() {
  const db = await open();
  const t = db.transaction([PIECES, FOLDERS, TAKES, TIME], 'readwrite');
  for (const name of [PIECES, FOLDERS, TAKES, TIME]) t.objectStore(name).clear();
  await new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
