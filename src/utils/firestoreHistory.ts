import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type {
  HistoryWindowSnapshot,
  TranscriptHistoryEntry,
  TranscriptWindow,
} from '../types/transcription';

export const HISTORY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // 3 months (90 days)
const MAX_WINDOWS = 150;
const MAX_DOC_UTF8_BYTES = 900_000; // Safe margin under Firestore's 1 MB document ceiling

const createdTranscriptDocKeys = new Set<string>();

function sanitizeSafeId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || crypto.randomUUID();
}

function clampTranscriptPayload(
  id: string,
  userId: string,
  fileName: string,
  durationSeconds: number,
  sizeBytes: number,
  createdAtMs: number,
  windows: HistoryWindowSnapshot[]
): {
  safeId: string;
  safeFileName: string;
  safeDuration: number;
  safeSize: number;
  safeWindows: HistoryWindowSnapshot[];
} {
  const safeId = sanitizeSafeId(id);
  const safeFileName = (fileName.trim() || 'audio-transcript').slice(0, 255);
  const safeDuration = Math.max(0, Math.min(86400, Number.isFinite(durationSeconds) ? durationSeconds : 0));
  const safeSize = Math.max(0, Math.min(314572800, Number.isFinite(sizeBytes) ? sizeBytes : 0));

  let safeWindows = windows.slice(0, MAX_WINDOWS).map((w) => ({
    index: Math.max(0, Math.floor(w.index)),
    startSeconds: Math.max(0, w.startSeconds),
    endSeconds: Math.max(w.startSeconds, w.endSeconds),
    paragraphs: w.paragraphs.map((p) => p.trim()).filter(Boolean),
    hadDevanagari: Boolean(w.hadDevanagari),
    strippedDevanagariCount: Math.max(0, Math.floor(w.strippedDevanagariCount || 0)),
  }));

  // Guarantee total serialized size stays safely below Firestore's 1 MB document limit
  const encoder = new TextEncoder();
  const baseApproxSize = encoder.encode(
    JSON.stringify({ id: safeId, userId, fileName: safeFileName, createdAtMs })
  ).length;

  let currentBytes = baseApproxSize + encoder.encode(JSON.stringify(safeWindows)).length;
  if (currentBytes > MAX_DOC_UTF8_BYTES) {
    const trimmed: HistoryWindowSnapshot[] = [];
    let runningBytes = baseApproxSize;
    for (const win of safeWindows) {
      const winBytes = encoder.encode(JSON.stringify(win)).length;
      if (runningBytes + winBytes <= MAX_DOC_UTF8_BYTES) {
        trimmed.push(win);
        runningBytes += winBytes;
      } else {
        break;
      }
    }
    safeWindows = trimmed.length > 0 ? trimmed : safeWindows.slice(0, 1);
  }

  return {
    safeId,
    safeFileName,
    safeDuration,
    safeSize,
    safeWindows,
  };
}

export async function listUserTranscripts(userId: string): Promise<TranscriptHistoryEntry[]> {
  if (!userId) return [];
  const colPath = `users/${userId}/transcripts`;

  try {
    const q = query(collection(db, colPath), where('userId', '==', userId));
    const snap = await getDocs(q);
    const now = Date.now();
    const activeEntries: TranscriptHistoryEntry[] = [];
    const expiredRefs: ReturnType<typeof doc>[] = [];

    snap.forEach((docSnap) => {
      const data = docSnap.data() as {
        id?: string;
        userId?: string;
        fileName?: string;
        durationSeconds?: number;
        sizeBytes?: number;
        windows?: HistoryWindowSnapshot[];
        createdAtMs?: number;
        expiresAtMs?: number;
      };

      const expiresAt = typeof data.expiresAtMs === 'number' ? data.expiresAtMs : 0;
      if (!expiresAt || expiresAt <= now) {
        expiredRefs.push(docSnap.ref);
        return;
      }

      createdTranscriptDocKeys.add(`${userId}/${docSnap.id}`);

      activeEntries.push({
        id: data.id || docSnap.id,
        userId: data.userId || userId,
        fileName: data.fileName || 'Untitled audio',
        durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
        sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : 0,
        createdAt: typeof data.createdAtMs === 'number' ? data.createdAtMs : now,
        expiresAt,
        windows: Array.isArray(data.windows) ? data.windows : [],
      });
    });

    if (expiredRefs.length > 0) {
      const batch = writeBatch(db);
      for (const ref of expiredRefs.slice(0, 400)) {
        batch.delete(ref);
      }
      batch.commit().catch(() => {});
    }

    return activeEntries.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function saveUserTranscript(params: {
  userId: string;
  id: string;
  fileName: string;
  durationSeconds: number;
  sizeBytes: number;
  createdAt: number;
  windows: TranscriptWindow[];
}): Promise<void> {
  const completedWindows: HistoryWindowSnapshot[] = params.windows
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

  const { safeId, safeFileName, safeDuration, safeSize, safeWindows } = clampTranscriptPayload(
    params.id,
    params.userId,
    params.fileName,
    params.durationSeconds,
    params.sizeBytes,
    params.createdAt,
    completedWindows
  );

  const docPath = `users/${params.userId}/transcripts/${safeId}`;
  const docRef = doc(db, 'users', params.userId, 'transcripts', safeId);
  const cacheKey = `${params.userId}/${safeId}`;

  try {
    let existsOnServer = createdTranscriptDocKeys.has(cacheKey);
    if (!existsOnServer) {
      const existingSnap = await getDoc(docRef);
      existsOnServer = existingSnap.exists();
      if (existsOnServer) {
        createdTranscriptDocKeys.add(cacheKey);
      }
    }

    if (existsOnServer) {
      await updateDoc(docRef, {
        windows: safeWindows,
        windowCount: safeWindows.length,
        updatedAt: serverTimestamp(),
      });
    } else {
      const createdAtMs = Math.max(1, params.createdAt);
      await setDoc(docRef, {
        id: safeId,
        userId: params.userId,
        fileName: safeFileName,
        durationSeconds: safeDuration,
        sizeBytes: safeSize,
        windowCount: safeWindows.length,
        windows: safeWindows,
        createdAtMs,
        expiresAtMs: createdAtMs + HISTORY_RETENTION_MS,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdTranscriptDocKeys.add(cacheKey);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}

export async function deleteUserTranscript(userId: string, id: string): Promise<void> {
  const safeId = sanitizeSafeId(id);
  const docPath = `users/${userId}/transcripts/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'transcripts', safeId));
    createdTranscriptDocKeys.delete(`${userId}/${safeId}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function clearUserTranscripts(userId: string): Promise<void> {
  const colPath = `users/${userId}/transcripts`;
  try {
    const q = query(collection(db, colPath), where('userId', '==', userId));
    const snap = await getDocs(q);
    if (snap.empty) return;

    const batch = writeBatch(db);
    snap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
      createdTranscriptDocKeys.delete(`${userId}/${docSnap.id}`);
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, colPath);
  }
}
