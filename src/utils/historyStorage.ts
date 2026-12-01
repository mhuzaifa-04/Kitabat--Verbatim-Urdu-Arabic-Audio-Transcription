import type { TranscriptHistoryEntry, TranscriptWindow } from '../types/transcription';

const DB_NAME = 'kitabat-transcript-history';
const STORE_NAME = 'transcripts';
const DB_VERSION = 1;
export const HISTORY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // 3 months (90 days)

function openHistoryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('expiresAt', 'expiresAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open history store.'));
  });
}

export async function purgeExpiredHistory(): Promise<void> {
  try {
    const db = await openHistoryDb();
    const now = Date.now();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const entry = cursor.value as TranscriptHistoryEntry;
        if (!entry.expiresAt || entry.expiresAt <= now) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to purge expired history.'));
      };
    });
  } catch {
    // Ignore storage unavailability gracefully
  }
}

export async function listHistoryEntries(): Promise<TranscriptHistoryEntry[]> {
  await purgeExpiredHistory();
  try {
    const db = await openHistoryDb();
    return await new Promise<TranscriptHistoryEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as TranscriptHistoryEntry[])
          .filter((item) => item.expiresAt > Date.now())
          .sort((a, b) => b.createdAt - a.createdAt);
        db.close();
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to read history.'));
      };
    });
  } catch {
    return [];
  }
}

export async function saveTranscriptHistory(params: {
  id: string;
  fileName: string;
  durationSeconds: number;
  sizeBytes: number;
  createdAt: number;
  windows: TranscriptWindow[];
}): Promise<void> {
  const completedWindows = params.windows
    .filter((w) => w.paragraphs.length > 0)
    .map((w) => ({
      index: w.index,
      startSeconds: w.startSeconds,
      endSeconds: w.endSeconds,
      paragraphs: w.paragraphs,
      hadDevanagari: w.hadDevanagari,
      strippedDevanagariCount: w.strippedDevanagariCount,
    }));

  if (completedWindows.length === 0) return;

  await purgeExpiredHistory();

  const entry: TranscriptHistoryEntry = {
    id: params.id,
    fileName: params.fileName,
    durationSeconds: params.durationSeconds,
    sizeBytes: params.sizeBytes,
    createdAt: params.createdAt,
    expiresAt: params.createdAt + HISTORY_RETENTION_MS,
    windows: completedWindows,
  };

  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to save transcript history.'));
      };
    });
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function deleteHistoryEntry(id: string): Promise<void> {
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to delete history item.'));
      };
    });
  } catch {
    // Ignore
  }
}

export async function clearAllHistory(): Promise<void> {
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to clear history.'));
      };
    });
  } catch {
    // Ignore
  }
}
