/**
 * Local-only progress store (brief: IndexedDB, never leaves the device).
 * Hometown, fog circles, conquests, quests, and cards live here.
 * Save failures surface to the caller — views must show a visible warning.
 */
import { emptyProgress, type GameProgress } from "./types.js";

const DB_NAME = "plaque-torch";
const DB_VERSION = 1;
const STORE = "progress";
const KEY = "save-v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest,
): Promise<unknown> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadProgress(): Promise<GameProgress> {
  try {
    const raw = (await withStore("readonly", (s) =>
      s.get(KEY),
    )) as GameProgress | undefined;
    if (!raw || typeof raw !== "object") return emptyProgress();
    return { ...emptyProgress(), ...raw };
  } catch {
    return emptyProgress();
  }
}

/** Rejects on failure — the caller shows the warning, never drops it. */
export async function saveProgress(p: GameProgress): Promise<void> {
  const snap: GameProgress = { ...p, updatedAt: Date.now() };
  await withStore("readwrite", (s) => s.put(snap, KEY));
}

export async function resetProgress(): Promise<void> {
  await withStore("readwrite", (s) => s.delete(KEY));
}
