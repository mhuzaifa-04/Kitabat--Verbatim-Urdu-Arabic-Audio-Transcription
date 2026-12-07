import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Linkedin, LogIn, LogOut, Menu, Shield, X } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AudioDropzone } from './components/AudioDropzone';
import { FeedbackSection } from './components/FeedbackSection';
import { HistoryPanel } from './components/HistoryPanel';
import { MarketingHero, MarketingShowcase } from './components/MarketingSections';
import { StickyAudioPlayer } from './components/StickyAudioPlayer';
import { TranscriptReader } from './components/TranscriptReader';
import { useAuth } from './contexts/AuthContext';
import { auth } from './lib/firebase';
import type {
  AppPhase,
  AudioFileSession,
  ProcessingMode,
  TranscriptHistoryEntry,
  TranscriptWindow,
} from './types/transcription';
import {
  buildTenMinuteWindows,
  extractAudioDuration,
  validateAudioFile,
} from './utils/audio';
import {
  clearUserTranscripts,
  deleteUserTranscript,
  listUserTranscripts,
  saveUserTranscript,
} from './utils/firestoreHistory';
import { hasDevanagariScript, inspectAndSanitizeScript } from './utils/guardrail';

const PLAYBACK_RATES = [1, 1.25, 1.5, 2];
const CREATOR_LINKEDIN_URL = 'https://www.linkedin.com/in/mhuzaifa-04';
function normalizeApiBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed) return '';

  // Recover clean URL if an env var accidentally contains Markdown link syntax like
  // "[https://example.com](https://example.com)" or "https://example.com](https://example.com"
  const markdownLinkMatch = /\]\((https?:\/\/[^\s)]+)/i.exec(trimmed);
  const candidate = (markdownLinkMatch?.[1] ?? trimmed).replace(/^\[|\]$/g, '').trim();

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const normalizedPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
      return `${parsed.origin}${normalizedPath}`;
    }
  } catch {
    // Fall back to stripped value if relative
  }

  return candidate.replace(/\/+$/, '');
}

const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL || '');

function apiUrl(endpoint: string): string {
  return `${API_BASE_URL}${endpoint}`;
}

interface UploadApiResponse {
  fileName: string;
  fileUri: string;
  mimeType: string;
  sizeBytes: number;
}

function getConcurrencyForMode(mode: ProcessingMode): number {
  if (mode === 'fast') return 3;
  if (mode === 'balanced') return 2;
  return 1;
}

export default function App() {
  const {
    firebaseUser,
    userProfile,
    isAdmin,
    authReady,
    authLoading,
    authError,
    signInWithGoogle,
    signOutUser,
    clearAuthError,
  } = useAuth();

  const [activeView, setActiveView] = useState<'studio' | 'admin'>('studio');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const [phase, setPhase] = useState<AppPhase>('idle');
  const [processingMode, setProcessingMode] = useState<ProcessingMode>('balanced');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [session, setSession] = useState<AudioFileSession | null>(null);
  const [windows, setWindows] = useState<TranscriptWindow[]>([]);
  const [activeWindowIndices, setActiveWindowIndices] = useState<number[]>([]);
  const [streamingByWindow, setStreamingByWindow] = useState<Record<number, string>>({});
  const [statusByWindow, setStatusByWindow] = useState<Record<number, string>>({});
  const [pipelineError, setPipelineError] = useState<string | null>(null);

  // Per-user 3-month text-only Firestore history state
  const [historyEntries, setHistoryEntries] = useState<TranscriptHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [viewingHistoryEntry, setViewingHistoryEntry] = useState<TranscriptHistoryEntry | null>(
    null
  );

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [playbackRateIndex, setPlaybackRateIndex] = useState<number>(0);

  // Abort, upload, and persistence sequencing refs
  const abortControllerRef = useRef<AbortController | null>(null);
  const uploadAbortControllerRef = useRef<AbortController | null>(null);
  const activeUploadXhrsRef = useRef<Set<XMLHttpRequest>>(new Set());
  const abortActiveUploads = useCallback(() => {
    for (const xhr of activeUploadXhrsRef.current) {
      xhr.abort();
    }
    activeUploadXhrsRef.current.clear();
  }, []);
  const sessionRef = useRef<AudioFileSession | null>(null);
  const remoteDeletedRef = useRef<boolean>(false);
  const persistChainRef = useRef<Promise<void>>(Promise.resolve());
  const cachedIdTokenRef = useRef<string | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    if (!firebaseUser) {
      cachedIdTokenRef.current = null;
      return;
    }
    let cancelled = false;
    firebaseUser
      .getIdToken()
      .then((token) => {
        if (!cancelled) {
          cachedIdTokenRef.current = token;
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Please sign in with Google before using the transcription studio.');
    }
    const token = await currentUser.getIdToken();
    cachedIdTokenRef.current = token;
    return { Authorization: `Bearer ${token}` };
  }, []);

  useEffect(() => {
    if (!isAdmin && activeView === 'admin') {
      setActiveView('studio');
    }
  }, [isAdmin, activeView]);

  const refreshHistory = useCallback(async (uid: string | undefined) => {
    if (!uid) {
      setHistoryEntries([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const items = await listUserTranscripts(uid);
      setHistoryEntries(items);
    } catch {
      // Errors logged cleanly via handleFirestoreError
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      setHistoryEntries([]);
      setViewingHistoryEntry(null);
      return;
    }
    void refreshHistory(firebaseUser.uid);
  }, [authReady, firebaseUser, refreshHistory]);

  const deleteRemoteGeminiFile = useCallback(
    async (fileName: string, tokenOverride?: string) => {
      if (!fileName || remoteDeletedRef.current) return;
      remoteDeletedRef.current = true;
      try {
        const token =
          typeof tokenOverride === 'string' && tokenOverride
            ? tokenOverride
            : (await auth.currentUser?.getIdToken().catch(() => null)) ??
              cachedIdTokenRef.current;
        if (!token) return;
        await fetch(apiUrl('/api/files'), {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ fileName }),
        });
      } catch {
        // Best-effort cleanup
      }
    },
    []
  );

  const cleanupRemoteAndObjectUrl = useCallback(
    (target: AudioFileSession | null, tokenOverride?: string) => {
      if (!target) return;
      URL.revokeObjectURL(target.objectUrl);
      void deleteRemoteGeminiFile(target.fileName, tokenOverride);
    },
    [deleteRemoteGeminiFile]
  );

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      uploadAbortControllerRef.current?.abort();
      abortActiveUploads();
      cleanupRemoteAndObjectUrl(sessionRef.current);
    };
  }, [abortActiveUploads, cleanupRemoteAndObjectUrl]);

  const streamSingleWindow = async (
    currentSession: AudioFileSession,
    win: TranscriptWindow,
    totalWindows: number,
    speedMode: ProcessingMode,
    correctiveRetry: boolean,
    signal: AbortSignal
  ): Promise<string> => {
    const authHeaders = await getAuthHeaders();
    const response = await fetch(apiUrl('/api/transcribe-window'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      signal,
      body: JSON.stringify({
        fileName: currentSession.fileName,
        startSeconds: win.startSeconds,
        endSeconds: win.endSeconds,
        windowIndex: win.index,
        totalWindows,
        totalDurationSeconds: currentSession.durationSeconds,
        correctiveRetry,
        speedMode,
      }),
    });

    if (!response.ok) {
      let msg = `Server returned status ${response.status}`;
      try {
        const errJson = (await response.json()) as { error?: string };
        if (errJson.error) msg = errJson.error;
      } catch {
        // Use fallback status text
      }
      throw new Error(msg);
    }

    if (!response.body) {
      throw new Error('Streaming response body is unavailable.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let finalFullText = '';
    let receivedDoneEvent = false;

    const processEventBlock = (block: string) => {
      const lines = block.split('\n');
      let eventType = 'message';
      const dataLines: string[] = [];

      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        if (line.startsWith(':')) {
          continue;
        }
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }

      if (dataLines.length === 0) return;
      const dataText = dataLines.join('\n');

      let parsed: { text?: string; fullText?: string; message?: string };
      try {
        parsed = JSON.parse(dataText) as { text?: string; fullText?: string; message?: string };
      } catch {
        return;
      }

      if (eventType === 'reset_stream') {
        finalFullText = '';
        setStreamingByWindow((prev) => ({ ...prev, [win.index]: '' }));
      } else if (eventType === 'status' && typeof parsed.message === 'string') {
        const noticeText = parsed.message;
        setStatusByWindow((prev) => ({ ...prev, [win.index]: noticeText }));
      } else if (eventType === 'delta' && typeof parsed.text === 'string') {
        finalFullText += parsed.text;
        setStatusByWindow((prev) => {
          if (!(win.index in prev)) return prev;
          const next = { ...prev };
          delete next[win.index];
          return next;
        });
        setStreamingByWindow((prev) => ({ ...prev, [win.index]: finalFullText }));
      } else if (eventType === 'done' && typeof parsed.fullText === 'string') {
        receivedDoneEvent = true;
        finalFullText = parsed.fullText;
      } else if (eventType === 'error') {
        throw new Error(parsed.message || 'Transcription failed for this window.');
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        if (block.trim()) {
          processEventBlock(block);
        }
      }
    }

    if (buffer.trim()) {
      processEventBlock(buffer);
    }

    if (!receivedDoneEvent) {
      throw new Error('Transcription stream ended before completion. Please retry this window.');
    }

    return finalFullText.trim();
  };

  const runWindowedTranscription = useCallback(
    async (
      currentUserId: string,
      currentSession: AudioFileSession,
      initialWindows: TranscriptWindow[],
      startIndex: number,
      mode: ProcessingMode,
      historyId: string,
      historyCreatedAt: number
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setPhase('transcribing');
      setPipelineError(null);
      setStatusByWindow({});

      let workingWindows = initialWindows.map((w, idx) =>
        idx >= startIndex && (w.status === 'error' || w.status === 'processing')
          ? { ...w, status: 'pending' as const, errorMessage: undefined }
          : w
      );
      setWindows(workingWindows);

      const queueIndices = workingWindows
        .filter((w, idx) => idx >= startIndex && w.status !== 'completed')
        .map((w) => w.index);

      if (queueIndices.length === 0) {
        setPhase('completed');
        return;
      }

      let cursor = 0;
      let fatalError: string | null = null;
      const concurrency = Math.min(getConcurrencyForMode(mode), queueIndices.length);

      // Serialize Firestore writes so parallel workers never save out-of-order snapshots
      const enqueuePersistProgress = (snapshot: TranscriptWindow[]) => {
        persistChainRef.current = persistChainRef.current
          .then(async () => {
            await saveUserTranscript({
              userId: currentUserId,
              id: historyId,
              fileName: currentSession.localFile.name,
              durationSeconds: currentSession.durationSeconds,
              sizeBytes: currentSession.sizeBytes,
              createdAt: historyCreatedAt,
              windows: snapshot,
            });
            await refreshHistory(currentUserId);
          })
          .catch(() => {});
        return persistChainRef.current;
      };

      const worker = async () => {
        while (!controller.signal.aborted) {
          const nextPos = cursor;
          cursor += 1;
          if (nextPos >= queueIndices.length) return;

          const winIdx = queueIndices[nextPos];
          const win = workingWindows[winIdx];
          if (!win || win.status === 'completed') continue;

          setActiveWindowIndices((prev) =>
            prev.includes(winIdx) ? prev : [...prev, winIdx].sort((a, b) => a - b)
          );
          setStreamingByWindow((prev) => ({ ...prev, [winIdx]: '' }));
          workingWindows = workingWindows.map((item, idx) =>
            idx === winIdx ? { ...item, status: 'processing', errorMessage: undefined } : item
          );
          setWindows(workingWindows);

          try {
            let rawResult = await streamSingleWindow(
              currentSession,
              win,
              workingWindows.length,
              mode,
              false,
              controller.signal
            );

            // Frontend Devanagari regex guardrail ([\u0900-\u097F])
            if (hasDevanagariScript(rawResult) && !controller.signal.aborted) {
              setStreamingByWindow((prev) => ({ ...prev, [winIdx]: '' }));
              rawResult = await streamSingleWindow(
                currentSession,
                win,
                workingWindows.length,
                mode,
                true,
                controller.signal
              );
            }

            const guarded = inspectAndSanitizeScript(rawResult);

            workingWindows = workingWindows.map((item, idx) =>
              idx === winIdx
                ? {
                    ...item,
                    status: 'completed',
                    rawText: guarded.cleanText,
                    paragraphs: guarded.paragraphs,
                    hadDevanagari: guarded.hadDevanagari,
                    strippedDevanagariCount: guarded.strippedCount,
                  }
                : item
            );
            setWindows(workingWindows);
            setStreamingByWindow((prev) => {
              const next = { ...prev };
              delete next[winIdx];
              return next;
            });
            setStatusByWindow((prev) => {
              const next = { ...prev };
              delete next[winIdx];
              return next;
            });
            setActiveWindowIndices((prev) => prev.filter((id) => id !== winIdx));
            await enqueuePersistProgress(workingWindows);
          } catch (err) {
            setActiveWindowIndices((prev) => prev.filter((id) => id !== winIdx));
            setStreamingByWindow((prev) => {
              const next = { ...prev };
              delete next[winIdx];
              return next;
            });
            setStatusByWindow((prev) => {
              const next = { ...prev };
              delete next[winIdx];
              return next;
            });

            if (controller.signal.aborted) {
              workingWindows = workingWindows.map((item, idx) =>
                idx === winIdx && item.status === 'processing'
                  ? { ...item, status: 'pending' }
                  : item
              );
              setWindows(workingWindows);
              return;
            }

            const message =
              err instanceof Error ? err.message : 'Failed to transcribe this 10-minute window.';
            workingWindows = workingWindows.map((item, idx) =>
              idx === winIdx ? { ...item, status: 'error', errorMessage: message } : item
            );
            setWindows(workingWindows);
            fatalError = message;
            controller.abort();
            return;
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      setActiveWindowIndices([]);
      setStreamingByWindow({});
      setStatusByWindow({});

      if (fatalError) {
        setPipelineError(fatalError);
        setPhase('error');
        return;
      }

      if (controller.signal.aborted) {
        setPhase('cancelled');
        return;
      }

      const allCompleted = workingWindows.every((w) => w.status === 'completed');
      if (allCompleted) {
        // Delete temporary audio from Gemini Files API immediately so zero audio is stored
        void deleteRemoteGeminiFile(currentSession.fileName);
        setPhase('completed');
      }
    },
    [deleteRemoteGeminiFile, refreshHistory]
  );

  const activeHistoryIdRef = useRef<string>('');
  const activeHistoryCreatedAtRef = useRef<number>(0);

  const uploadSingleRequest = async (
    file: File,
    signal: AbortSignal
  ): Promise<UploadApiResponse> => {
    const authHeaders = await getAuthHeaders();

    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Upload cancelled.'));
        return;
      }

      const xhr = new XMLHttpRequest();
      activeUploadXhrsRef.current.add(xhr);

      const onAbort = () => {
        xhr.abort();
      };
      signal.addEventListener('abort', onAbort, { once: true });

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(94, Math.round((event.loaded / event.total) * 94));
          setUploadProgress(pct);
        }
      };

      xhr.onload = () => {
        signal.removeEventListener('abort', onAbort);
        activeUploadXhrsRef.current.delete(xhr);
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as UploadApiResponse;
            setUploadProgress(100);
            resolve(parsed);
          } catch {
            reject(new Error('Unexpected upload response from server.'));
          }
          return;
        }
        try {
          const errPayload = JSON.parse(xhr.responseText) as { error?: string };
          reject(new Error(errPayload.error || `Upload failed with status ${xhr.status}`));
        } catch {
          reject(new Error(`Upload failed with status ${xhr.status}`));
        }
      };

      xhr.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        activeUploadXhrsRef.current.delete(xhr);
        reject(new Error('Network error while uploading audio. Please check your connection and try again.'));
      };

      xhr.onabort = () => {
        signal.removeEventListener('abort', onAbort);
        activeUploadXhrsRef.current.delete(xhr);
        reject(new Error('Upload cancelled.'));
      };

      const formData = new FormData();
      formData.append('audio', file);

      xhr.open('POST', apiUrl('/api/upload'));
      xhr.setRequestHeader('Authorization', authHeaders.Authorization);
      xhr.send(formData);
    });
  };

  const sendBinaryChunk = async (
    uploadId: string,
    chunkIndex: number,
    chunkBlob: Blob,
    onChunkBytesLoaded: (loaded: number) => void,
    signal: AbortSignal
  ): Promise<void> => {
    const authHeaders = await getAuthHeaders();

    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Upload cancelled.'));
        return;
      }

      const xhr = new XMLHttpRequest();
      activeUploadXhrsRef.current.add(xhr);

      const onAbort = () => {
        xhr.abort();
      };
      signal.addEventListener('abort', onAbort, { once: true });

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onChunkBytesLoaded(Math.min(chunkBlob.size, event.loaded));
        }
      };

      xhr.onload = () => {
        signal.removeEventListener('abort', onAbort);
        activeUploadXhrsRef.current.delete(xhr);
        if (xhr.status >= 200 && xhr.status < 300) {
          onChunkBytesLoaded(chunkBlob.size);
          resolve();
          return;
        }
        try {
          const errPayload = JSON.parse(xhr.responseText) as { error?: string };
          const err = new Error(errPayload.error || `Chunk upload failed with status ${xhr.status}`);
          (err as Error & { status?: number }).status = xhr.status;
          reject(err);
        } catch {
          const err = new Error(`Chunk upload failed with status ${xhr.status}`);
          (err as Error & { status?: number }).status = xhr.status;
          reject(err);
        }
      };

      xhr.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        activeUploadXhrsRef.current.delete(xhr);
        const err = new Error('Network error while uploading audio chunk.');
        (err as Error & { retryable?: boolean }).retryable = true;
        reject(err);
      };

      xhr.onabort = () => {
        signal.removeEventListener('abort', onAbort);
        activeUploadXhrsRef.current.delete(xhr);
        reject(new Error('Upload cancelled.'));
      };

      xhr.open('POST', apiUrl('/api/upload/chunk'));
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('Authorization', authHeaders.Authorization);
      xhr.setRequestHeader('X-Upload-Id', uploadId);
      xhr.setRequestHeader('X-Chunk-Index', String(chunkIndex));
      xhr.send(chunkBlob);
    });
  };

  const sendBinaryChunkWithRetry = async (
    uploadId: string,
    chunkIndex: number,
    chunkBlob: Blob,
    onChunkBytesLoaded: (loaded: number) => void,
    signal: AbortSignal
  ): Promise<void> => {
    const MAX_ATTEMPTS = 3;
    let lastErr: unknown;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      if (signal.aborted) {
        throw new Error('Upload cancelled.');
      }
      try {
        await sendBinaryChunk(uploadId, chunkIndex, chunkBlob, onChunkBytesLoaded, signal);
        return;
      } catch (err) {
        lastErr = err;
        const status = (err as { status?: number })?.status;
        const retryable =
          Boolean((err as { retryable?: boolean })?.retryable) ||
          status === 429 ||
          status === 502 ||
          status === 503 ||
          status === 504;
        if (!retryable || signal.aborted || attempt === MAX_ATTEMPTS - 1) {
          throw err;
        }
        onChunkBytesLoaded(0);
        await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
      }
    }

    throw lastErr;
  };

  const uploadFileToServer = async (
    file: File,
    signal: AbortSignal
  ): Promise<UploadApiResponse> => {
    const SINGLE_UPLOAD_THRESHOLD_BYTES = 14 * 1024 * 1024;
    if (file.size <= SINGLE_UPLOAD_THRESHOLD_BYTES) {
      return uploadSingleRequest(file, signal);
    }

    const CHUNK_SIZE_BYTES = 12 * 1024 * 1024; // 12 MB per chunk (safe under 16 MB server & 32 MB proxy limits)
    const CHUNK_CONCURRENCY = 3;
    const initAuthHeaders = await getAuthHeaders();

    const initRes = await fetch(apiUrl('/api/upload/init'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...initAuthHeaders,
      },
      signal,
      body: JSON.stringify({
        originalName: file.name,
        mimeType: file.type,
        totalSize: file.size,
        chunkSize: CHUNK_SIZE_BYTES,
      }),
    });

    if (!initRes.ok) {
      let msg = `Upload initialization failed with status ${initRes.status}`;
      try {
        const errJson = (await initRes.json()) as { error?: string };
        if (errJson.error) msg = errJson.error;
      } catch {
        // Fallback status message
      }
      throw new Error(msg);
    }

    const { uploadId } = (await initRes.json()) as { uploadId: string };

    try {
      const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));
      const loadedPerChunk = new Array<number>(totalChunks).fill(0);
      let nextChunkIndex = 0;

      const updateCombinedProgress = () => {
        let totalLoaded = 0;
        for (const bytes of loadedPerChunk) {
          totalLoaded += bytes;
        }
        setUploadProgress(Math.min(96, Math.round((totalLoaded / file.size) * 96)));
      };

      const chunkWorker = async () => {
        while (!signal.aborted) {
          const chunkIndex = nextChunkIndex;
          nextChunkIndex += 1;
          if (chunkIndex >= totalChunks) return;

          const start = chunkIndex * CHUNK_SIZE_BYTES;
          const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
          const chunkBlob = file.slice(start, end);

          await sendBinaryChunkWithRetry(
            uploadId,
            chunkIndex,
            chunkBlob,
            (loaded) => {
              loadedPerChunk[chunkIndex] = loaded;
              updateCombinedProgress();
            },
            signal
          );
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CHUNK_CONCURRENCY, totalChunks) }, () => chunkWorker())
      );

      setUploadProgress(98);

      const completeAuthHeaders = await getAuthHeaders();
      const completeRes = await fetch(apiUrl('/api/upload/complete'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...completeAuthHeaders,
        },
        signal,
        body: JSON.stringify({ uploadId }),
      });

      if (!completeRes.ok) {
        let msg = `Finalizing upload failed with status ${completeRes.status}`;
        try {
          const errJson = (await completeRes.json()) as { error?: string };
          if (errJson.error) msg = errJson.error;
        } catch {
          // Fallback status message
        }
        throw new Error(msg);
      }

      setUploadProgress(100);
      return (await completeRes.json()) as UploadApiResponse;
    } catch (err) {
      const cancelToken =
        (await auth.currentUser?.getIdToken().catch(() => null)) ?? cachedIdTokenRef.current;
      fetch(apiUrl(`/api/upload/${encodeURIComponent(uploadId)}`), {
        method: 'DELETE',
        headers: cancelToken ? { Authorization: `Bearer ${cancelToken}` } : {},
      }).catch(() => {});
      throw err;
    }
  };

  const handleFileSelected = async (file: File) => {
    if (!firebaseUser) {
      setUploadError('Please sign in with Google before uploading audio.');
      return;
    }

    const validationError = validateAudioFile(file);
    if (validationError) {
      setUploadError(validationError);
      return;
    }

    abortControllerRef.current?.abort();
    uploadAbortControllerRef.current?.abort();
    abortActiveUploads();
    if (session) {
      cleanupRemoteAndObjectUrl(session);
      setSession(null);
    }

    const uploadController = new AbortController();
    uploadAbortControllerRef.current = uploadController;

    remoteDeletedRef.current = false;
    setViewingHistoryEntry(null);
    setSelectedFile(file);
    setUploadError(null);
    setPipelineError(null);
    setStatusByWindow({});
    setUploadProgress(0);
    setWindows([]);
    setStreamingByWindow({});
    setActiveWindowIndices([]);
    setCurrentTime(0);
    setIsPlaying(false);
    setPhase('uploading');

    const objectUrl = URL.createObjectURL(file);

    try {
      const durationSeconds = await extractAudioDuration(objectUrl);
      const uploaded = await uploadFileToServer(file, uploadController.signal);

      const newSession: AudioFileSession = {
        localFile: file,
        objectUrl,
        fileName: uploaded.fileName,
        fileUri: uploaded.fileUri,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        durationSeconds,
      };

      const initialWindows = buildTenMinuteWindows(durationSeconds);
      const historyId = crypto.randomUUID();
      const historyCreatedAt = Date.now();
      activeHistoryIdRef.current = historyId;
      activeHistoryCreatedAtRef.current = historyCreatedAt;

      setSession(newSession);
      setWindows(initialWindows);

      await runWindowedTranscription(
        firebaseUser.uid,
        newSession,
        initialWindows,
        0,
        processingMode,
        historyId,
        historyCreatedAt
      );
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      const message = err instanceof Error ? err.message : 'Unable to upload audio file.';
      if (!uploadController.signal.aborted) {
        setUploadError(message);
      }
      setPhase('idle');
      setSelectedFile(null);
    }
  };

  const handleResetWorkspace = (tokenOverride?: string) => {
    abortControllerRef.current?.abort();
    uploadAbortControllerRef.current?.abort();
    abortActiveUploads();
    if (audioRef.current) {
      audioRef.current.pause();
    }
    cleanupRemoteAndObjectUrl(session, tokenOverride);
    setSession(null);
    setViewingHistoryEntry(null);
    setSelectedFile(null);
    setWindows([]);
    setActiveWindowIndices([]);
    setStreamingByWindow({});
    setStatusByWindow({});
    setUploadError(null);
    setPipelineError(null);
    setCurrentTime(0);
    setIsPlaying(false);
    setPhase('idle');
    setActiveView('studio');
    setMobileMenuOpen(false);
  };

  const handleSignOut = async () => {
    const activeToken =
      cachedIdTokenRef.current ??
      (await auth.currentUser?.getIdToken().catch(() => null)) ??
      undefined;
    handleResetWorkspace(activeToken);
    await signOutUser();
  };

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  };

  const handleSeek = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !session) return;
    const clamped = Math.max(0, Math.min(session.durationSeconds, seconds));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const handleSeekAndPlay = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !session) return;
    const clamped = Math.max(0, Math.min(session.durationSeconds, seconds));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
    audio.play().catch(() => {});
  };

  const handleSkip = (deltaSeconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    handleSeek(audio.currentTime + deltaSeconds);
  };

  const handleToggleMute = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const nextMuted = !audio.muted;
    audio.muted = nextMuted;
    setIsMuted(nextMuted);
  };

  const handleCycleRate = () => {
    const nextIdx = (playbackRateIndex + 1) % PLAYBACK_RATES.length;
    setPlaybackRateIndex(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
  };

  const handleCancelTranscription = () => {
    abortControllerRef.current?.abort();
    setPhase('cancelled');
    setActiveWindowIndices([]);
    setStreamingByWindow({});
    setStatusByWindow({});
  };

  const handleRetryFromWindow = (startIndex: number) => {
    if (!session || !firebaseUser) return;
    void runWindowedTranscription(
      firebaseUser.uid,
      session,
      windows,
      startIndex,
      processingMode,
      activeHistoryIdRef.current || crypto.randomUUID(),
      activeHistoryCreatedAtRef.current || Date.now()
    );
  };

  const handleOpenHistoryEntry = (entry: TranscriptHistoryEntry) => {
    handleResetWorkspace();
    setViewingHistoryEntry(entry);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteHistoryEntry = async (id: string) => {
    if (!firebaseUser) return;
    await deleteUserTranscript(firebaseUser.uid, id);
    if (viewingHistoryEntry?.id === id) {
      setViewingHistoryEntry(null);
    }
    await refreshHistory(firebaseUser.uid);
  };

  const handleClearHistory = async () => {
    if (!firebaseUser) return;
    await clearUserTranscripts(firebaseUser.uid);
    setViewingHistoryEntry(null);
    await refreshHistory(firebaseUser.uid);
  };

  const historyWindows: TranscriptWindow[] = viewingHistoryEntry
    ? viewingHistoryEntry.windows.map((w) => ({
        ...w,
        status: 'completed',
        rawText: w.paragraphs.join('\n\n'),
      }))
    : [];

  const hasActiveReader = Boolean(session || viewingHistoryEntry);
  const activeStatusNotice = Object.values(statusByWindow)[0] ?? null;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#18181B]">
      {/* Hidden native audio element controlled by StickyAudioPlayer and paragraph clicks */}
      {session && (
        <audio
          ref={audioRef}
          src={session.objectUrl}
          preload="metadata"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
        />
      )}

      {/* Top Navigation Bar (Strict 3-Zone Contract on Desktop + Compact Mobile Drawer) */}
      <header className="border-b border-[#E6E3DC] bg-[#FAF9F6]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:gap-8 sm:px-6 sm:py-4">
          <a
            href="#top"
            onClick={() => {
              setActiveView('studio');
              setMobileMenuOpen(false);
            }}
            className="font-display text-xl font-semibold tracking-tight text-[#18181B] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Kitabat
          </a>

          <nav className="hidden items-center gap-5 text-sm font-medium text-[#57534E] md:flex">
            <a
              href={hasActiveReader ? '#transcript' : '#upload'}
              onClick={() => setActiveView('studio')}
              className="transition-colors duration-150 hover:text-[#18181B] whitespace-nowrap shrink-0"
            >
              {hasActiveReader ? 'Transcript' : 'Workspace'}
            </a>
            {!hasActiveReader && activeView === 'studio' && (
              <a
                href="#capabilities"
                className="transition-colors duration-150 hover:text-[#18181B] whitespace-nowrap shrink-0"
              >
                Capabilities
              </a>
            )}
            <a
              href="#history"
              onClick={() => setActiveView('studio')}
              className="transition-colors duration-150 hover:text-[#18181B] whitespace-nowrap shrink-0"
            >
              History
            </a>
            {!hasActiveReader && activeView === 'studio' ? (
              <a
                href="#faq"
                className="transition-colors duration-150 hover:text-[#18181B] whitespace-nowrap shrink-0"
              >
                FAQ
              </a>
            ) : activeView === 'studio' ? (
              <a
                href="#export"
                className="transition-colors duration-150 hover:text-[#18181B] whitespace-nowrap shrink-0"
              >
                Export
              </a>
            ) : null}
            <a
              href="#feedback"
              onClick={() => setActiveView('studio')}
              className="transition-colors duration-150 hover:text-[#18181B] whitespace-nowrap shrink-0"
            >
              Feedback
            </a>
            {isAdmin && (
              <button
                type="button"
                onClick={() =>
                  setActiveView((prev) => (prev === 'admin' ? 'studio' : 'admin'))
                }
                className={`inline-flex items-center gap-1.5 transition-colors duration-150 whitespace-nowrap shrink-0 ${
                  activeView === 'admin'
                    ? 'font-semibold text-[#0F5C4D]'
                    : 'hover:text-[#18181B]'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Admin Panel</span>
              </button>
            )}
            <a
              href={CREATOR_LINKEDIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 transition-colors duration-150 hover:text-[#0F5C4D] whitespace-nowrap shrink-0"
            >
              <Linkedin className="h-3.5 w-3.5" />
              <span>LinkedIn</span>
            </a>
          </nav>

          {/* Desktop Right Zone */}
          <div className="hidden items-center gap-2.5 md:flex shrink-0">
            {hasActiveReader && activeView === 'studio' && (
              <button
                type="button"
                onClick={() => handleResetWorkspace()}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-[#E6E3DC] bg-white px-4 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
              >
                New Audio
              </button>
            )}

            {firebaseUser ? (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-2 text-xs text-[#57534E]">
                  {userProfile?.photoURL ? (
                    <img
                      src={userProfile.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-7 w-7 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F2EFE9] text-xs font-semibold text-[#0F5C4D]">
                      {(userProfile?.displayName || firebaseUser.email || 'U')
                        .charAt(0)
                        .toUpperCase()}
                    </span>
                  )}
                  <span className="max-w-[130px] truncate font-medium text-[#18181B]">
                    {userProfile?.displayName || firebaseUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={authLoading}
                  title="Sign out"
                  aria-label="Sign out"
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 text-xs font-medium text-[#57534E] transition-colors duration-150 hover:bg-[#F2EFE9] hover:text-[#18181B] whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={authLoading}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{authLoading ? 'Signing In...' : 'Sign In'}</span>
              </button>
            )}
          </div>

          {/* Mobile Right Controls (>= 44px touch hitboxes) */}
          <div className="flex items-center gap-2 md:hidden shrink-0">
            {hasActiveReader && activeView === 'studio' ? (
              <button
                type="button"
                onClick={() => handleResetWorkspace()}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E6E3DC] bg-white px-3 text-xs font-medium text-[#18181B] whitespace-nowrap"
              >
                New Audio
              </button>
            ) : !firebaseUser ? (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={authLoading}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F5C4D] px-3.5 text-xs font-medium text-white whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E6E3DC] bg-white text-[#18181B]"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="border-t border-[#E6E3DC] bg-white px-4 py-4 md:hidden">
            {firebaseUser && (
              <div className="mb-3 flex items-center gap-3 border-b border-[#E6E3DC] pb-3">
                {userProfile?.photoURL ? (
                  <img
                    src={userProfile.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F2EFE9] text-sm font-semibold text-[#0F5C4D]">
                    {(userProfile?.displayName || firebaseUser.email || 'U')
                      .charAt(0)
                      .toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#18181B]">
                    {userProfile?.displayName || 'Account'}
                  </p>
                  <p className="truncate font-mono text-xs text-[#57534E]">
                    {firebaseUser.email}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-1">
              <a
                href={hasActiveReader ? '#transcript' : '#upload'}
                onClick={() => {
                  setActiveView('studio');
                  setMobileMenuOpen(false);
                }}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#18181B] hover:bg-[#FAF9F6]"
              >
                {hasActiveReader ? 'Transcript' : 'Workspace'}
              </a>

              {!hasActiveReader && (
                <a
                  href="#capabilities"
                  onClick={() => {
                    setActiveView('studio');
                    setMobileMenuOpen(false);
                  }}
                  className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#57534E] hover:bg-[#FAF9F6]"
                >
                  Capabilities
                </a>
              )}

              <a
                href="#history"
                onClick={() => {
                  setActiveView('studio');
                  setMobileMenuOpen(false);
                }}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#57534E] hover:bg-[#FAF9F6]"
              >
                History
              </a>

              {!hasActiveReader && (
                <a
                  href="#faq"
                  onClick={() => {
                    setActiveView('studio');
                    setMobileMenuOpen(false);
                  }}
                  className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#57534E] hover:bg-[#FAF9F6]"
                >
                  FAQ
                </a>
              )}

              <a
                href="#feedback"
                onClick={() => {
                  setActiveView('studio');
                  setMobileMenuOpen(false);
                }}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#57534E] hover:bg-[#FAF9F6]"
              >
                Feedback &amp; Support
              </a>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveView((prev) => (prev === 'admin' ? 'studio' : 'admin'));
                    setMobileMenuOpen(false);
                  }}
                  className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-[#0F5C4D] hover:bg-[#FAF9F6]"
                >
                  <Shield className="h-4 w-4" />
                  <span>{activeView === 'admin' ? 'Back to Studio' : 'Admin Panel'}</span>
                </button>
              )}

              <a
                href={CREATOR_LINKEDIN_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center justify-between rounded-lg px-3 text-sm font-medium text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#0F5C4D]"
              >
                <span className="inline-flex items-center gap-2">
                  <Linkedin className="h-4 w-4 text-[#0F5C4D]" />
                  <span>LinkedIn · Mohammad Huzaifa</span>
                </span>
                <ArrowUpRight className="h-4 w-4" />
              </a>

              <div className="mt-2 border-t border-[#E6E3DC] pt-3">
                {firebaseUser ? (
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    disabled={authLoading}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] text-sm font-medium text-[#18181B]"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sign Out</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void signInWithGoogle();
                    }}
                    disabled={authLoading}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F5C4D] text-sm font-medium text-white"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Sign in with Google</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Auth Feedback Alert */}
      {authError && (
        <div className="mx-auto mt-4 max-w-6xl px-4 sm:px-6">
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 text-xs text-red-900 sm:text-sm"
          >
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Dismiss authentication error"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-red-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Persistent Sticky Audio Player at the Top when an audio file is loaded in Studio */}
      {session && activeView === 'studio' && (
        <StickyAudioPlayer
          fileName={session.localFile.name}
          currentTime={currentTime}
          duration={session.durationSeconds}
          isPlaying={isPlaying}
          isMuted={isMuted}
          playbackRate={PLAYBACK_RATES[playbackRateIndex]}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onSkip={handleSkip}
          onToggleMute={handleToggleMute}
          onCycleRate={handleCycleRate}
        />
      )}

      <main id="top" className="pb-16">
        {activeView === 'admin' && isAdmin ? (
          <AdminPanel onBackToStudio={() => setActiveView('studio')} />
        ) : (
          <>
            {!hasActiveReader && (
              <>
                <MarketingHero />
                <AudioDropzone
                  isAuthenticated={Boolean(firebaseUser)}
                  authReady={authReady}
                  authLoading={authLoading}
                  onSignIn={() => void signInWithGoogle()}
                  isUploading={phase === 'uploading'}
                  uploadProgress={uploadProgress}
                  selectedFile={selectedFile}
                  errorMessage={uploadError}
                  processingMode={processingMode}
                  onChangeProcessingMode={setProcessingMode}
                  onFileSelected={handleFileSelected}
                />
              </>
            )}

            {session && (
              <TranscriptReader
                sourceFileName={session.localFile.name}
                durationSeconds={session.durationSeconds}
                sizeBytes={session.sizeBytes}
                windows={windows}
                activeWindowIndices={activeWindowIndices}
                streamingByWindow={streamingByWindow}
                statusNotice={activeStatusNotice}
                phase={phase}
                currentTime={currentTime}
                pipelineError={pipelineError}
                onSeekToTimestamp={handleSeekAndPlay}
                onCancelTranscription={handleCancelTranscription}
                onRetryFromWindow={handleRetryFromWindow}
              />
            )}

            {!session && viewingHistoryEntry && (
              <TranscriptReader
                sourceFileName={viewingHistoryEntry.fileName}
                durationSeconds={viewingHistoryEntry.durationSeconds}
                sizeBytes={viewingHistoryEntry.sizeBytes}
                windows={historyWindows}
                activeWindowIndices={[]}
                streamingByWindow={{}}
                statusNotice={null}
                phase="completed"
                currentTime={0}
                pipelineError={null}
                isHistoryView
              />
            )}

            {!hasActiveReader && <MarketingShowcase />}

            <HistoryPanel
              isAuthenticated={Boolean(firebaseUser)}
              authReady={authReady}
              loadingHistory={loadingHistory}
              userEmail={firebaseUser?.email}
              entries={historyEntries}
              activeEntryId={viewingHistoryEntry?.id ?? null}
              onSignIn={() => void signInWithGoogle()}
              onOpenEntry={handleOpenHistoryEntry}
              onDeleteEntry={handleDeleteHistoryEntry}
              onClearAll={handleClearHistory}
            />

            <FeedbackSection
              userId={firebaseUser?.uid ?? null}
              defaultName={userProfile?.displayName ?? firebaseUser?.displayName ?? null}
              defaultEmail={firebaseUser?.email ?? null}
            />
          </>
        )}
      </main>

      <footer className="border-t border-[#E6E3DC] bg-[#FAF9F6]">
        <div className="mx-auto max-w-6xl px-4 py-8 text-xs text-[#57534E] sm:px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <span
                className="font-display text-sm font-semibold text-[#18181B]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Kitabat
              </span>
              <span aria-hidden="true">·</span>
              <span>Verbatim Urdu &amp; Arabic Audio Transcription Studio</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 sm:gap-5">
              <a
                href="#upload"
                onClick={() => setActiveView('studio')}
                className="inline-flex min-h-[44px] items-center hover:text-[#18181B] sm:min-h-0 whitespace-nowrap"
              >
                Workspace
              </a>
              <a
                href="#capabilities"
                onClick={() => setActiveView('studio')}
                className="inline-flex min-h-[44px] items-center hover:text-[#18181B] sm:min-h-0 whitespace-nowrap"
              >
                Capabilities
              </a>
              <a
                href="#history"
                onClick={() => setActiveView('studio')}
                className="inline-flex min-h-[44px] items-center hover:text-[#18181B] sm:min-h-0 whitespace-nowrap"
              >
                History
              </a>
              <a
                href="#feedback"
                onClick={() => setActiveView('studio')}
                className="inline-flex min-h-[44px] items-center hover:text-[#18181B] sm:min-h-0 whitespace-nowrap"
              >
                Feedback
              </a>
              <span>Zero server audio retention</span>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2 border-t border-[#E6E3DC] pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs font-medium text-[#18181B]">
              Designed and created by <span className="text-[#0F5C4D]">Mohammad Huzaifa</span>
            </p>
            <a
              href={CREATOR_LINKEDIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-[#0F5C4D] transition-colors duration-150 hover:text-[#0B463A] hover:underline sm:min-h-0 whitespace-nowrap self-start sm:self-auto"
            >
              <Linkedin className="h-3.5 w-3.5" />
              <span>LinkedIn Profile</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
