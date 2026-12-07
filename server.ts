import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { GoogleGenAI, ThinkingLevel, type Part } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const PORT = Number(process.env.PORT) || 3000;
const MAX_FILE_SIZE_BYTES = 300 * 1024 * 1024; // 300 MB
const TEMP_UPLOAD_DIR = path.join(os.tmpdir(), 'kitabat-audio-uploads');

fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });

const ALLOWED_EXTENSION_MIME: Record<string, string> = {
  '.mp3': 'audio/mp3',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
};

const ALLOWED_MIMES = new Set<string>([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/ogg',
  'application/ogg',
  'audio/opus',
  'audio/flac',
  'audio/x-flac',
]);

const TRANSCRIPTION_SYSTEM_INSTRUCTION = `Listen to the audio carefully and transcribe it word for word (verbatim) into written text. Write exactly the same words that are spoken in the audio.

1. STRICT VERBATIM FIDELITY:
   - Do NOT summarize, shorten, explain, interpret, correct, or paraphrase anything.
   - Do NOT add or remove any words during the initial transcription, and do NOT replace words with your own or more appropriate words.
   - Keep the exact order and sequence of the spoken words.
   - If a word or sentence is repeated in the audio, write it accurately as spoken first.
   - You may add punctuation marks such as commas (،), full stops (۔), and question marks (؟) for readability, without changing the actual words.
   - If any word is unclear or impossible to understand, write [unclear] instead of guessing.

2. EXCLUSIVELY PERSO-ARABIC (URDU / ARABIC) SCRIPT — ZERO DEVANAGARI:
   - The entire transcription must be written ONLY in Perso-Arabic script.
   - The use of Devanagari (U+0900–U+097F), Indic, or any non-Arabic/non-Urdu script is completely and strictly banned at every single place.
   - Any Sanskrit, Hindi, linguistic, phonetic, or grammatical terms must be spelled phonetically using standard Urdu/Perso-Arabic letters — never in Devanagari or Latin script.
   - If even a single character of Devanagari script appears in your output, the output is considered completely failed.

3. STRICT HARAKAAT ON ARABIC WORDS ONLY:
   - Apply Arabic harakaat/tashkeel (َ ِ ُ ْ ّ ً ٍ ٌ) accurately to Arabic words, Quranic verses, Hadith, and Arabic phrases.
   - NEVER add harakaat to Urdu words. Urdu words must remain clean and un-voweled in standard Urdu script.

4. POST-TRANSCRIPTION PROOFREAD (CONSECUTIVE DUPLICATES & BALANCED PARAGRAPHS):
   - Carefully proofread the text you produced: if the same word, phrase, or sentence has been accidentally repeated twice consecutively at the exact same point, remove ONLY ONE of those duplicate instances (never remove intentional repetitions that were deliberately spoken in the audio).
   - Organize the text into natural, balanced, medium-length paragraphs. Join extremely short 2–3 word fragments naturally with surrounding text, and keep paragraphs well-proportioned (neither tiny fragments nor overly long walls of text).
   - Apart from removing accidental consecutive duplicates and joining very short paragraphs, make NO other changes whatsoever. Keep every other word, sentence, spelling, wording, and sequence 100% intact.
   - The final output must contain ONLY the transcription. Do not provide any summary, explanation, introduction, conclusion, timestamps, or extra commentary.`;

interface UploadedFileRecord {
  name: string;
  uri: string;
  mimeType: string;
  ownerUid: string;
}

interface PendingChunkedUpload {
  id: string;
  ownerUid: string;
  tempFilePath: string;
  canonicalMime: string;
  displayName: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  receivedBytes: number;
  receivedChunks: Map<number, number>;
  createdAt: number;
}

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

const uploadedFilesRegistry = new Map<string, UploadedFileRecord>();
const pendingChunkedUploads = new Map<string, PendingChunkedUpload>();
const MAX_CHUNK_SIZE_BYTES = 16 * 1024 * 1024; // 16 MB ceiling per chunk (well under 32 MB proxy limit)
const CHUNK_SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_CONCURRENT_UPLOADS_PER_USER = 2;
const MAX_GLOBAL_CONCURRENT_UPLOADS = 40;
let transcribeModelCooldownUntil = 0;

function readFirebaseProjectId(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { projectId?: string };
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = readFirebaseProjectId();

function getFirebaseAdminAuth() {
  if (!FIREBASE_PROJECT_ID || FIREBASE_PROJECT_ID === 'remixed-project-id') {
    throw Object.assign(
      new Error('Firebase authentication is not configured on the server.'),
      { statusCode: 500 }
    );
  }
  const adminApp = getApps().length
    ? getApp()
    : initializeApp({ projectId: FIREBASE_PROJECT_ID });
  return getAuth(adminApp);
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1]?.trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }

  try {
    const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
    if (!decoded.uid || decoded.email_verified !== true) {
      res.status(403).json({ error: 'A verified Google account is required.' });
      return;
    }
    req.authUid = decoded.uid;
    next();
  } catch {
    res.status(401).json({ error: 'Your sign-in session expired. Please sign in again.' });
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw Object.assign(
      new Error('GEMINI_API_KEY is not configured. Please add your key in Settings > Secrets.'),
      { statusCode: 500 }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function resolveCanonicalAudioMime(originalName: string, clientMimeType: string): string | null {
  const ext = path.extname(originalName).toLowerCase();
  if (ext && ALLOWED_EXTENSION_MIME[ext]) {
    return ALLOWED_EXTENSION_MIME[ext];
  }
  const normalizedMime = clientMimeType.toLowerCase().split(';')[0].trim();
  if (!ALLOWED_MIMES.has(normalizedMime)) {
    return null;
  }
  if (normalizedMime === 'audio/mpeg') return 'audio/mp3';
  if (normalizedMime === 'audio/wave' || normalizedMime === 'audio/x-wav') return 'audio/wav';
  if (normalizedMime === 'audio/m4a' || normalizedMime === 'audio/x-m4a' || normalizedMime === 'audio/aac') {
    return 'audio/mp4';
  }
  if (normalizedMime === 'application/ogg' || normalizedMime === 'audio/opus') return 'audio/ogg';
  if (normalizedMime === 'audio/x-flac') return 'audio/flac';
  return normalizedMime;
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

function formatOffsetDuration(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds * 100) / 100);
  return `${rounded}s`;
}

function parseErrorStatusAndMessage(err: unknown): { status: number; message: string } {
  const fallback = { status: 500, message: 'An unexpected server error occurred.' };
  if (!err || typeof err !== 'object') {
    return fallback;
  }
  const e = err as { statusCode?: number; status?: number; message?: string };
  const rawMessage = typeof e.message === 'string' && e.message.trim() ? e.message : fallback.message;
  const status =
    typeof e.statusCode === 'number'
      ? e.statusCode
      : typeof e.status === 'number'
        ? e.status
        : 500;
  return { status, message: rawMessage };
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, TEMP_UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSION_MIME[ext] ? ext : '.audio';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const canonical = resolveCanonicalAudioMime(file.originalname, file.mimetype);
    if (!canonical) {
      cb(new Error('Unsupported audio format. Please upload MP3, WAV, M4A, OGG, or FLAC.'));
      return;
    }
    cb(null, true);
  },
});

async function safeUnlink(filePath: string | undefined): Promise<void> {
  if (!filePath) return;
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(TEMP_UPLOAD_DIR) + path.sep)) {
    return;
  }
  try {
    await fs.promises.unlink(resolved);
  } catch {
    // Best-effort cleanup
  }
}

async function resolveVerifiedFileRecord(
  ai: GoogleGenAI,
  fileName: string,
  requesterUid: string
): Promise<UploadedFileRecord> {
  if (!/^files\/[a-zA-Z0-9_-]+$/.test(fileName)) {
    throw Object.assign(new Error('Invalid Gemini file identifier.'), { statusCode: 400 });
  }
  const cached = uploadedFilesRegistry.get(fileName);
  if (!cached) {
    throw Object.assign(
      new Error('Audio file session not found or expired. Please upload the audio again.'),
      { statusCode: 404 }
    );
  }
  if (cached.ownerUid !== requesterUid) {
    throw Object.assign(new Error('You do not have permission to access this audio file.'), {
      statusCode: 403,
    });
  }
  const remoteFile = await ai.files.get({ name: fileName });
  if (!remoteFile.uri || !remoteFile.name) {
    throw Object.assign(new Error('Uploaded audio file could not be found in Gemini Files.'), {
      statusCode: 404,
    });
  }
  if (remoteFile.state === 'FAILED') {
    throw Object.assign(new Error('Gemini Files failed to process this audio file.'), {
      statusCode: 422,
    });
  }
  return cached;
}

async function uploadTempFileToGeminiFiles(
  tempFilePath: string,
  canonicalMime: string,
  displayName: string,
  sizeBytes: number,
  ownerUid: string
): Promise<{
  fileName: string;
  fileUri: string;
  mimeType: string;
  sizeBytes: number;
}> {
  const ai = getGeminiClient();

  let uploaded = await ai.files.upload({
    file: tempFilePath,
    config: {
      mimeType: canonicalMime,
      displayName,
    },
  });

  const pollDeadline = Date.now() + 180_000;
  let pollAttempt = 0;
  while (uploaded.state === 'PROCESSING') {
    if (Date.now() > pollDeadline) {
      throw Object.assign(new Error('Timed out waiting for Gemini Files API to process audio.'), {
        statusCode: 504,
      });
    }
    const pollDelayMs = pollAttempt < 10 ? 600 : 1200;
    pollAttempt += 1;
    await new Promise((resolve) => setTimeout(resolve, pollDelayMs));
    if (!uploaded.name) break;
    uploaded = await ai.files.get({ name: uploaded.name });
  }

  if (uploaded.state === 'FAILED' || !uploaded.uri || !uploaded.name) {
    throw Object.assign(
      new Error(uploaded.error?.message || 'Gemini Files API failed to activate the audio file.'),
      { statusCode: 502 }
    );
  }

  const record: UploadedFileRecord = {
    name: uploaded.name,
    uri: uploaded.uri,
    mimeType: canonicalMime,
    ownerUid,
  };
  uploadedFilesRegistry.set(record.name, record);

  return {
    fileName: record.name,
    fileUri: record.uri,
    mimeType: record.mimeType,
    sizeBytes,
  };
}

async function sweepExpiredChunkSessions(): Promise<void> {
  const cutoff = Date.now() - CHUNK_SESSION_TTL_MS;
  for (const [id, session] of pendingChunkedUploads.entries()) {
    if (session.createdAt < cutoff) {
      pendingChunkedUploads.delete(id);
      await safeUnlink(session.tempFilePath);
    }
  }
}

function normalizeOriginEntry(raw: string): string {
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed) return '';
  const markdownLinkMatch = /\]\((https?:\/\/[^\s)]+)/i.exec(trimmed);
  const candidate = (markdownLinkMatch?.[1] ?? trimmed).replace(/^\[|\]$/g, '').trim();
  try {
    return new URL(candidate).origin;
  } catch {
    return candidate.replace(/\/+$/, '');
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const allowedOrigins = new Set([
    'https://kitabat-transcriber.vercel.app',
    'http://localhost:5173',
    ...(process.env.ALLOWED_ORIGIN || '')
      .split(',')
      .map(normalizeOriginEntry)
      .filter(Boolean),
  ]);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestOrigin =
      typeof req.headers.origin === 'string' ? req.headers.origin.trim().replace(/\/+$/, '') : '';
    if (requestOrigin && allowedOrigins.has(requestOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-Upload-Id, X-Chunk-Index, X-Goog-Upload-Protocol, X-Goog-Upload-Command, X-Goog-Upload-Offset, X-Goog-Upload-Header-Content-Length, X-Goog-Upload-Header-Content-Type'
      );
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/favicon.ico', (_req: Request, res: Response) => {
    const prodIcon = path.resolve(process.cwd(), 'dist', 'assets', 'aistudio', 'Qalam_f7b9b741.png');
    const devIcon = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'Qalam_f7b9b741.png');
    const iconPath = fs.existsSync(prodIcon) ? prodIcon : devIcon;
    if (fs.existsSync(iconPath)) {
      res.type('image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(iconPath);
      return;
    }
    res.status(204).end();
  });

  // Chunked upload Step 1: Initialize upload session
  app.post('/api/upload/init', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      await sweepExpiredChunkSessions();
      const ownerUid = req.authUid!;

      let userActiveCount = 0;
      for (const session of pendingChunkedUploads.values()) {
        if (session.ownerUid === ownerUid) userActiveCount += 1;
      }
      if (userActiveCount >= MAX_CONCURRENT_UPLOADS_PER_USER) {
        res.status(429).json({ error: 'Too many simultaneous uploads in progress. Please wait or cancel the current upload.' });
        return;
      }
      if (pendingChunkedUploads.size >= MAX_GLOBAL_CONCURRENT_UPLOADS) {
        res.status(503).json({ error: 'Upload queue is currently full. Please try again shortly.' });
        return;
      }

      const originalName =
        typeof req.body?.originalName === 'string' ? req.body.originalName.trim() : '';
      const clientMimeType =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : '';
      const totalSize = Number(req.body?.totalSize);

      if (!originalName) {
        res.status(400).json({ error: 'Audio filename is required.' });
        return;
      }
      if (!Number.isFinite(totalSize) || totalSize <= 0) {
        res.status(400).json({ error: 'Audio file size must be greater than zero.' });
        return;
      }
      if (totalSize > MAX_FILE_SIZE_BYTES) {
        res.status(413).json({ error: 'Audio file exceeds the 300 MB maximum size limit.' });
        return;
      }

      const canonicalMime = resolveCanonicalAudioMime(originalName, clientMimeType);
      if (!canonicalMime) {
        res.status(400).json({
          error: 'Unsupported audio format. Please upload MP3, WAV, M4A, OGG, or FLAC.',
        });
        return;
      }

      const rawChunkSize = Number(req.body?.chunkSize);
      const chunkSize =
        Number.isInteger(rawChunkSize) && rawChunkSize > 0 && rawChunkSize <= MAX_CHUNK_SIZE_BYTES
          ? rawChunkSize
          : 12 * 1024 * 1024;
      const totalChunks = Math.max(1, Math.ceil(totalSize / chunkSize));

      const uploadId = crypto.randomUUID();
      const ext = path.extname(originalName).toLowerCase();
      const safeExt = ALLOWED_EXTENSION_MIME[ext] ? ext : '.audio';
      const tempFilePath = path.resolve(TEMP_UPLOAD_DIR, `${uploadId}${safeExt}`);
      if (!tempFilePath.startsWith(path.resolve(TEMP_UPLOAD_DIR) + path.sep)) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }

      await fs.promises.writeFile(tempFilePath, Buffer.alloc(0));

      const safeDisplayName = path.basename(originalName).slice(0, 120) || 'audio-upload';
      pendingChunkedUploads.set(uploadId, {
        id: uploadId,
        ownerUid,
        tempFilePath,
        canonicalMime,
        displayName: safeDisplayName,
        totalSize,
        chunkSize,
        totalChunks,
        receivedBytes: 0,
        receivedChunks: new Map<number, number>(),
        createdAt: Date.now(),
      });

      res.json({ uploadId, chunkSize, totalChunks });
    } catch (err) {
      const { status, message } = parseErrorStatusAndMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Chunked upload Step 2: Receive parallel positional raw binary chunk (<= 16 MB, avoids proxy 413)
  app.post(
    '/api/upload/chunk',
    requireFirebaseAuth,
    express.raw({ type: 'application/octet-stream', limit: '16mb' }),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const uploadId =
          typeof req.headers['x-upload-id'] === 'string'
            ? req.headers['x-upload-id'].trim()
            : '';
        const chunkIndex = Number(req.headers['x-chunk-index']);

        if (!/^[0-9a-f-]{36}$/i.test(uploadId) || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
          res.status(400).json({ error: 'Invalid upload chunk headers.' });
          return;
        }

        const session = pendingChunkedUploads.get(uploadId);
        if (!session) {
          res.status(404).json({ error: 'Upload session not found or expired. Please retry.' });
          return;
        }
        if (session.ownerUid !== req.authUid) {
          res.status(403).json({ error: 'You do not have permission to modify this upload.' });
          return;
        }

        if (chunkIndex >= session.totalChunks) {
          res.status(400).json({
            error: `Chunk index ${chunkIndex} is out of bounds for ${session.totalChunks} chunks.`,
          });
          return;
        }

        const chunkBuffer = req.body;
        if (!Buffer.isBuffer(chunkBuffer) || chunkBuffer.length === 0) {
          res.status(400).json({ error: 'Empty audio chunk received.' });
          return;
        }

        if (chunkBuffer.length > MAX_CHUNK_SIZE_BYTES) {
          res.status(413).json({ error: 'Individual upload chunk exceeds 16 MB limit.' });
          return;
        }

        const offset = chunkIndex * session.chunkSize;
        const expectedChunkBytes = Math.min(session.chunkSize, session.totalSize - offset);
        if (chunkBuffer.length !== expectedChunkBytes) {
          res.status(400).json({
            error: `Unexpected chunk size (${chunkBuffer.length} bytes; expected ${expectedChunkBytes}).`,
          });
          return;
        }

        const handle = await fs.promises.open(session.tempFilePath, 'r+');
        try {
          await handle.write(chunkBuffer, 0, chunkBuffer.length, offset);
        } finally {
          await handle.close();
        }

        session.receivedChunks.set(chunkIndex, chunkBuffer.length);
        let totalReceived = 0;
        for (const bytes of session.receivedChunks.values()) {
          totalReceived += bytes;
        }
        session.receivedBytes = totalReceived;

        res.json({
          receivedBytes: session.receivedBytes,
          receivedChunkCount: session.receivedChunks.size,
        });
      } catch (err) {
        const { status, message } = parseErrorStatusAndMessage(err);
        res.status(status).json({ error: message });
      }
    }
  );

  // Chunked upload Step 3: Finalize and transfer assembled file to Gemini Files API
  app.post('/api/upload/complete', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uploadId = typeof req.body?.uploadId === 'string' ? req.body.uploadId.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) {
      res.status(400).json({ error: 'Invalid upload identifier.' });
      return;
    }

    const session = pendingChunkedUploads.get(uploadId);
    if (!session) {
      res.status(404).json({ error: 'Upload session not found or already completed.' });
      return;
    }
    if (session.ownerUid !== req.authUid) {
      res.status(403).json({ error: 'You do not have permission to finalize this upload.' });
      return;
    }
    pendingChunkedUploads.delete(uploadId);

    try {
      if (
        session.receivedChunks.size !== session.totalChunks ||
        session.receivedBytes !== session.totalSize
      ) {
        throw Object.assign(
          new Error(
            `Upload incomplete (${session.receivedBytes} of ${session.totalSize} bytes received).`
          ),
          { statusCode: 400 }
        );
      }

      const result = await uploadTempFileToGeminiFiles(
        session.tempFilePath,
        session.canonicalMime,
        session.displayName,
        session.totalSize,
        session.ownerUid
      );
      res.json(result);
    } catch (err) {
      const { status, message } = parseErrorStatusAndMessage(err);
      res.status(status).json({ error: message });
    } finally {
      await safeUnlink(session.tempFilePath);
    }
  });

  // Cancel / clean up an in-progress chunked upload
  app.delete('/api/upload/:uploadId', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uploadId = typeof req.params.uploadId === 'string' ? req.params.uploadId.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) {
      res.status(400).json({ error: 'Invalid upload identifier.' });
      return;
    }
    const session = pendingChunkedUploads.get(uploadId);
    if (session) {
      if (session.ownerUid !== req.authUid) {
        res.status(403).json({ error: 'You do not have permission to cancel this upload.' });
        return;
      }
      pendingChunkedUploads.delete(uploadId);
      await safeUnlink(session.tempFilePath);
    }
    res.json({ cancelled: true });
  });

  // Legacy single-request endpoint retained for files <= 32 MB
  app.post('/api/upload', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    upload.single('audio')(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'Audio file exceeds the 300 MB maximum size limit.' });
          return;
        }
        res.status(400).json({ error: err.message });
        return;
      }
      const message = err instanceof Error ? err.message : 'File upload rejected.';
      res.status(400).json({ error: message });
    });
  }, async (req: AuthenticatedRequest, res: Response) => {
    const tempFilePath = req.file?.path;
    try {
      if (!req.file || !tempFilePath) {
        res.status(400).json({ error: 'No audio file was provided.' });
        return;
      }

      const canonicalMime = resolveCanonicalAudioMime(req.file.originalname, req.file.mimetype);
      if (!canonicalMime) {
        res.status(400).json({
          error: 'Unsupported audio format. Please upload MP3, WAV, M4A, OGG, or FLAC.',
        });
        return;
      }

      const safeDisplayName = path.basename(req.file.originalname).slice(0, 120) || 'audio-upload';
      const result = await uploadTempFileToGeminiFiles(
        tempFilePath,
        canonicalMime,
        safeDisplayName,
        req.file.size,
        req.authUid!
      );
      res.json(result);
    } catch (err) {
      const { status, message } = parseErrorStatusAndMessage(err);
      res.status(status).json({ error: message });
    } finally {
      await safeUnlink(tempFilePath);
    }
  });

  app.post('/api/transcribe-window', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as {
      fileName?: unknown;
      startSeconds?: unknown;
      endSeconds?: unknown;
      windowIndex?: unknown;
      totalWindows?: unknown;
      totalDurationSeconds?: unknown;
      correctiveRetry?: unknown;
    };

    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const startSeconds = Number(body.startSeconds);
    const endSeconds = Number(body.endSeconds);
    const windowIndex = Number(body.windowIndex);
    const totalWindows = Number(body.totalWindows);
    const totalDurationSeconds = Number(body.totalDurationSeconds);
    const correctiveRetry = Boolean(body.correctiveRetry);

    if (
      !/^files\/[a-zA-Z0-9_-]+$/.test(fileName) ||
      !Number.isFinite(startSeconds) ||
      !Number.isFinite(endSeconds) ||
      startSeconds < 0 ||
      endSeconds <= startSeconds ||
      endSeconds - startSeconds > 650 ||
      !Number.isInteger(windowIndex) ||
      windowIndex < 0 ||
      !Number.isInteger(totalWindows) ||
      totalWindows < 1 ||
      totalWindows > 150 ||
      (Number.isFinite(totalDurationSeconds) && (totalDurationSeconds <= 0 || totalDurationSeconds > 86400))
    ) {
      res.status(400).json({ error: 'Invalid transcription window parameters.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
      }
    });

    const sendEvent = (event: string, payload: unknown) => {
      if (clientDisconnected || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const heartbeat = setInterval(() => {
      if (!clientDisconnected && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 15_000);

    const speedMode =
      body && typeof (body as { speedMode?: unknown }).speedMode === 'string'
        ? (body as { speedMode: string }).speedMode
        : 'balanced';

    try {
      const ai = getGeminiClient();
      const fileRecord = await resolveVerifiedFileRecord(ai, fileName, req.authUid!);

      const startLabel = formatClock(startSeconds);
      const endLabel = formatClock(endSeconds);
      const totalLabel = Number.isFinite(totalDurationSeconds) && totalDurationSeconds > 0
        ? formatClock(totalDurationSeconds)
        : endLabel;

      const correctiveNotice = correctiveRetry
        ? '\n\nCRITICAL CORRECTION: A previous pass contained forbidden Devanagari script characters. You MUST write every single word exclusively in Perso-Arabic Urdu or Arabic script with zero Devanagari characters anywhere.'
        : '';

      const windowPrompt =
        `Transcribe verbatim the audio segment from ${startLabel} to ${endLabel} ` +
        `(window ${windowIndex + 1} of ${totalWindows}, total duration ${totalLabel}).\n` +
        `Transcribe ONLY the speech inside this exact time window word-for-word, keeping exact order and using [unclear] if unintelligible. ` +
        `Write exclusively in Perso-Arabic Urdu/Arabic script (zero Devanagari anywhere, spell Hindi/Sanskrit/phonetic terms phonetically in Urdu letters), ` +
        `apply harakaat strictly on Arabic words and never on Urdu words, remove one instance of accidental consecutive duplicate words/phrases, ` +
        `and organize into balanced, medium-length paragraphs (no 2–3 word fragments, not overly long). Output ONLY the transcription.` +
        correctiveNotice;

      const audioPart: Part = {
        fileData: {
          fileUri: fileRecord.uri,
          mimeType: fileRecord.mimeType,
        },
        audioMetadata: {
          startOffset: formatOffsetDuration(startSeconds),
          endOffset: formatOffsetDuration(endSeconds),
        },
      };

      const runStreamForModel = async (modelName: string) => {
        const useLowThinking =
          modelName === 'gemini-4-hydrogen' || modelName === 'gemini-3.1-flash-lite';

        const stream = await ai.models.generateContentStream({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [audioPart, { text: windowPrompt }],
            },
          ],
          config: {
            systemInstruction: TRANSCRIPTION_SYSTEM_INSTRUCTION,
            ...(useLowThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        });

        let accumulated = '';
        for await (const chunk of stream) {
          if (clientDisconnected) break;
          const piece = chunk.text ?? '';
          if (piece) {
            accumulated += piece;
            sendEvent('delta', { text: piece });
          }
        }
        return accumulated;
      };

      const isTransientOrRetryableError = (status: number, message: string) => {
        if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(message) || status === 401 || status === 403) {
          return false;
        }
        if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
          return true;
        }
        if (/UNAVAILABLE|high demand|RESOURCE_EXHAUSTED|overloaded|try again later|temporarily/i.test(message)) {
          return true;
        }
        return status === 400 || status === 404;
      };

      const primaryInCooldown = Date.now() < transcribeModelCooldownUntil;
      const modelOrder =
        speedMode === 'fast' || primaryInCooldown
          ? ['gemini-4-hydrogen', 'gemini-3.5-transcribe', 'gemini-3.1-flash-lite']
          : ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

      // 2 cascade passes across models with jittered backoff for 503/429 demand spikes
      const attemptModels = [...modelOrder, ...modelOrder];
      let fullText = '';
      let lastError: unknown = null;

      for (let attempt = 0; attempt < attemptModels.length; attempt += 1) {
        if (clientDisconnected) break;
        const modelName = attemptModels[attempt];

        try {
          if (attempt > 0) {
            sendEvent('reset_stream', {});
            sendEvent('status', {
              message: `Model busy — automatically retrying with ${modelName} (attempt ${attempt + 1}/${attemptModels.length})...`,
            });
          }

          fullText = await runStreamForModel(modelName);
          if (fullText.trim() || clientDisconnected) {
            lastError = null;
            break;
          }
          // Empty result: try next model
          lastError = new Error(`Model ${modelName} returned an empty response.`);
        } catch (err) {
          lastError = err;
          const { status, message } = parseErrorStatusAndMessage(err);
          if (
            modelName === 'gemini-3.5-transcribe' &&
            (status === 503 || status === 429 || /UNAVAILABLE|high demand/i.test(message))
          ) {
            // Pause sending fresh requests to the congested primary model for 60s
            transcribeModelCooldownUntil = Date.now() + 60_000;
          }
          if (!isTransientOrRetryableError(status, message) || attempt === attemptModels.length - 1) {
            throw err;
          }
          const baseDelayMs = Math.min(8000, 1200 * Math.pow(1.6, attempt));
          const jitterMs = Math.floor(Math.random() * 450);
          await new Promise((resolve) => setTimeout(resolve, baseDelayMs + jitterMs));
        }
      }

      if (lastError && !fullText.trim() && !clientDisconnected) {
        throw lastError;
      }

      if (!clientDisconnected) {
        sendEvent('done', { fullText: fullText.trim() });
      }
    } catch (err) {
      const { status, message } = parseErrorStatusAndMessage(err);
      sendEvent('error', { status, message });
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.delete('/api/files', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    if (!/^files\/[a-zA-Z0-9_-]+$/.test(fileName)) {
      res.status(400).json({ error: 'Invalid file identifier.' });
      return;
    }

    const record = uploadedFilesRegistry.get(fileName);
    if (!record) {
      res.json({ deleted: true });
      return;
    }
    if (record.ownerUid !== req.authUid) {
      res.status(403).json({ error: 'You do not have permission to delete this audio file.' });
      return;
    }

    uploadedFilesRegistry.delete(fileName);
    try {
      const ai = getGeminiClient();
      await ai.files.delete({ name: fileName });
    } catch {
      // Best-effort remote file cleanup
    }
    res.json({ deleted: true });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const serveBuiltDist = () => {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  };

  if (process.env.NODE_ENV !== 'production') {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      serveBuiltDist();
    }
  } else {
    serveBuiltDist();
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kitabat server listening on http://localhost:${PORT}`);
  });
  server.requestTimeout = 0;
  server.headersTimeout = 120_000;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
