import { useRef, useState, type DragEvent } from 'react';
import { AlertCircle, FileAudio, LogIn, UploadCloud } from 'lucide-react';
import type { ProcessingMode } from '../types/transcription';
import { formatFileSize } from '../utils/audio';

interface AudioDropzoneProps {
  isAuthenticated: boolean;
  authReady: boolean;
  authLoading: boolean;
  onSignIn: () => void;
  isUploading: boolean;
  uploadProgress: number;
  selectedFile: File | null;
  errorMessage: string | null;
  processingMode: ProcessingMode;
  onChangeProcessingMode: (mode: ProcessingMode) => void;
  onFileSelected: (file: File) => void;
}

const MODE_OPTIONS: { value: ProcessingMode; label: string; shortLabel: string; hint: string }[] = [
  {
    value: 'balanced',
    label: 'Balanced (2× Parallel)',
    shortLabel: 'Balanced 2×',
    hint: 'Recommended · Moderate API load',
  },
  {
    value: 'fast',
    label: 'Fast (3× Parallel)',
    shortLabel: 'Fast 3×',
    hint: 'Shortest time · Low-latency routing',
  },
  {
    value: 'sequential',
    label: 'Sequential (1×)',
    shortLabel: 'Sequential 1×',
    hint: 'One window at a time',
  },
];

export function AudioDropzone({
  isAuthenticated,
  authReady,
  authLoading,
  onSignIn,
  isUploading,
  uploadProgress,
  selectedFile,
  errorMessage,
  processingMode,
  onChangeProcessingMode,
  onFileSelected,
}: AudioDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isUploading && isAuthenticated) {
      setIsDragActive(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    if (isUploading || !isAuthenticated) return;

    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  const handleBrowseClick = () => {
    if (!isUploading && isAuthenticated) {
      inputRef.current?.click();
    }
  };

  const selectedHint =
    MODE_OPTIONS.find((m) => m.value === processingMode)?.hint ?? '';

  return (
    <section id="upload" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="rounded-2xl border border-[#E6E3DC] bg-white p-4 sm:p-8">
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl">
            <p className="text-xs font-medium tracking-wide text-[#0F5C4D]">
              Interactive Studio
            </p>
            <h2
              className="font-display mt-1 text-xl font-semibold tracking-tight text-[#18181B] sm:text-2xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Start a new transcription
            </h2>
          </div>

          {/* Processing Speed Segmented Control */}
          <div className="flex w-full flex-col items-start gap-1.5 lg:w-auto lg:items-end">
            <div
              role="group"
              aria-label="Transcription speed mode"
              className="grid w-full grid-cols-3 gap-1 rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] p-1 sm:inline-flex sm:w-auto"
            >
              {MODE_OPTIONS.map((opt) => {
                const active = processingMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isUploading}
                    onClick={() => onChangeProcessingMode(opt.value)}
                    className={`min-h-[44px] rounded-lg px-2 py-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:min-h-[36px] sm:px-3 sm:py-1.5 sm:whitespace-nowrap ${
                      active
                        ? 'bg-[#0F5C4D] text-white'
                        : 'text-[#57534E] hover:bg-white hover:text-[#18181B]'
                    }`}
                  >
                    <span className="sm:hidden">{opt.shortLabel}</span>
                    <span className="hidden sm:inline">{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-[#57534E]">{selectedHint}</span>
          </div>
        </div>

        {!authReady ? (
          <div className="rounded-xl border border-dashed border-[#D6D1C7] bg-[#FAF9F6] px-6 py-12 text-center">
            <p className="text-sm text-[#57534E]">Checking account session...</p>
          </div>
        ) : !isAuthenticated ? (
          <div className="rounded-xl border border-dashed border-[#D6D1C7] bg-[#FAF9F6] px-5 py-10 text-center sm:px-8 sm:py-12">
            <div className="mx-auto max-w-md space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F5C4D]/10 text-[#0F5C4D]">
                <LogIn className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#18181B]">
                  Sign in to transcribe &amp; isolate your history
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                  Every user&apos;s transcripts are saved privately under their own Google account for
                  90 days and auto-deleted afterward. Audio is never saved anywhere.
                </p>
              </div>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={authLoading}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F5C4D] px-6 text-sm font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:w-auto"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{authLoading ? 'Opening Google Sign-In...' : 'Sign in with Google'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            role="button"
            tabIndex={isUploading ? -1 : 0}
            onClick={handleBrowseClick}
            onKeyDown={(e) => {
              if (!isUploading && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                handleBrowseClick();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            aria-label="Upload audio file"
            className={`relative rounded-xl border border-dashed px-4 py-10 text-center transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:px-6 sm:py-12 ${
              isUploading
                ? 'cursor-default border-[#E6E3DC] bg-white'
                : isDragActive
                  ? 'cursor-pointer border-[#0F5C4D] bg-[#0F5C4D]/[0.04]'
                  : 'cursor-pointer border-[#D6D1C7] bg-white hover:border-[#0F5C4D]/60 hover:bg-[#FAF9F6]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".mp3,.wav,.m4a,.ogg,.flac,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/flac"
              className="hidden"
              disabled={isUploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onFileSelected(file);
                }
                e.target.value = '';
              }}
            />

            {isUploading && selectedFile ? (
              <div className="mx-auto max-w-md space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F5C4D]/10 text-[#0F5C4D]">
                  <FileAudio className="h-6 w-6" />
                </div>
                <div>
                  <p className="truncate text-sm font-semibold text-[#18181B]">
                    {selectedFile.name}
                  </p>
                  <p className="mt-1 font-mono text-xs tabular-nums text-[#57534E]">
                    {uploadProgress < 99
                      ? `Uploading audio chunks — ${uploadProgress}%`
                      : 'Activating audio stream on Gemini Files API...'}
                  </p>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#E6E3DC]">
                  <div
                    className="h-full bg-[#0F5C4D] transition-[width] duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <p className="font-mono text-xs tabular-nums text-[#57534E]">
                  {formatFileSize(selectedFile.size)}
                </p>
              </div>
            ) : (
              <div className="mx-auto max-w-md space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#F2EFE9] text-[#0F5C4D]">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-base font-medium text-[#18181B]">
                    Drop an audio file here, or{' '}
                    <span className="text-[#0F5C4D] underline underline-offset-4">browse device</span>
                  </p>
                  <p className="mt-2 font-mono text-xs tabular-nums text-[#57534E]">
                    MP3 · WAV · M4A · OGG · FLAC · Up to 300 MB
                  </p>
                  <p className="mt-2 text-xs text-[#57534E]">
                    Audio is never stored permanently · Your text transcripts auto-delete after 3 months
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>
    </section>
  );
}
