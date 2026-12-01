import type { TranscriptWindow } from '../types/transcription';

export const MAX_AUDIO_SIZE_BYTES = 300 * 1024 * 1024; // 300 MB
export const WINDOW_DURATION_SECONDS = 600; // 10 minutes

const ACCEPTED_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.flac']);
const ACCEPTED_MIMES = new Set([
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

export function validateAudioFile(file: File): string | null {
  if (file.size === 0) {
    return 'The selected audio file appears to be empty.';
  }
  if (file.size > MAX_AUDIO_SIZE_BYTES) {
    return `File size (${formatFileSize(file.size)}) exceeds the 300 MB limit.`;
  }

  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
  const mime = file.type.toLowerCase().split(';')[0].trim();

  if (!ACCEPTED_EXTENSIONS.has(ext) && !ACCEPTED_MIMES.has(mime)) {
    return 'Unsupported file format. Please choose MP3, WAV, M4A, OGG, or FLAC.';
  }

  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function formatTimestamp(totalSeconds: number, forceHours = false): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0 || forceHours) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function extractAudioDuration(objectUrl: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    audio.preload = 'metadata';

    const cleanup = () => {
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('error', onError);
      audio.src = '';
    };

    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Timed out reading audio duration metadata.'));
    }, 15_000);

    const onLoaded = () => {
      window.clearTimeout(timer);
      const duration = audio.duration;
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error('Could not determine audio duration. The file may be corrupted.'));
        return;
      }
      resolve(duration);
    };

    const onError = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('Browser could not decode metadata for this audio file.'));
    };

    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('error', onError);
    audio.src = objectUrl;
  });
}

export function buildTenMinuteWindows(totalDurationSeconds: number): TranscriptWindow[] {
  const safeDuration = Math.max(1, Math.ceil(totalDurationSeconds));
  const windows: TranscriptWindow[] = [];
  let start = 0;
  let idx = 0;

  while (start < safeDuration) {
    let end = Math.min(safeDuration, start + WINDOW_DURATION_SECONDS);
    // Merge tiny trailing sliver (< 2s) into the previous window if one exists
    if (safeDuration - end > 0 && safeDuration - end < 2) {
      end = safeDuration;
    }
    windows.push({
      index: idx,
      startSeconds: start,
      endSeconds: end,
      status: 'pending',
      rawText: '',
      paragraphs: [],
      hadDevanagari: false,
      strippedDevanagariCount: 0,
    });
    start = end;
    idx += 1;
  }

  return windows;
}
