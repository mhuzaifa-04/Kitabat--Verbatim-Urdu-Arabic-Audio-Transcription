import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileText,
  RefreshCw,
  Square,
} from 'lucide-react';
import type { AppPhase, TranscriptWindow } from '../types/transcription';
import { formatFileSize, formatTimestamp } from '../utils/audio';
import {
  assembleFullTranscriptText,
  downloadTranscriptAsDocx,
  downloadTranscriptAsTxt,
} from '../utils/exportTranscript';
import { inspectAndSanitizeScript } from '../utils/guardrail';

interface TranscriptReaderProps {
  sourceFileName: string;
  durationSeconds: number;
  sizeBytes: number;
  windows: TranscriptWindow[];
  activeWindowIndices: number[];
  streamingByWindow: Record<number, string>;
  statusNotice: string | null;
  phase: AppPhase;
  currentTime: number;
  pipelineError: string | null;
  isHistoryView?: boolean;
  onSeekToTimestamp?: (seconds: number) => void;
  onCancelTranscription?: () => void;
  onRetryFromWindow?: (startIndex: number) => void;
}

export function TranscriptReader({
  sourceFileName,
  durationSeconds,
  sizeBytes,
  windows,
  activeWindowIndices,
  streamingByWindow,
  statusNotice,
  phase,
  currentTime,
  pipelineError,
  isHistoryView = false,
  onSeekToTimestamp,
  onCancelTranscription,
  onRetryFromWindow,
}: TranscriptReaderProps) {
  const [copied, setCopied] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);

  const forceHours = durationSeconds >= 3600;
  const totalLabel = formatTimestamp(durationSeconds, forceHours);
  const completedCount = windows.filter((w) => w.status === 'completed').length;
  const totalWindows = windows.length;
  const progressPct = totalWindows > 0 ? Math.round((completedCount / totalWindows) * 100) : 0;

  const activeWindows = activeWindowIndices
    .map((idx) => windows[idx])
    .filter((w): w is TranscriptWindow => Boolean(w));

  const hasTranscriptContent = windows.some((w) => w.paragraphs.length > 0);
  const hasAnyStreamingContent = Object.values(streamingByWindow).some((t) => t.trim().length > 0);
  const totalDevanagariStripped = windows.reduce(
    (sum, w) => sum + w.strippedDevanagariCount,
    0
  );

  const handleCopy = async () => {
    const fullText = assembleFullTranscriptText(windows);
    if (!fullText) return;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = fullText;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleExportTxt = () => {
    if (!hasTranscriptContent) return;
    downloadTranscriptAsTxt(windows, sourceFileName);
  };

  const handleExportDocx = async () => {
    if (!hasTranscriptContent || exportingDocx) return;
    setExportingDocx(true);
    try {
      await downloadTranscriptAsDocx(windows, sourceFileName, durationSeconds);
    } finally {
      setExportingDocx(false);
    }
  };

  const firstPendingOrErrorIndex = windows.findIndex(
    (w) => w.status === 'error' || w.status === 'pending'
  );

  return (
    <section id="transcript" className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Toolbar & Export Actions */}
      <div
        id="export"
        className="mb-6 flex flex-col gap-4 border-b border-[#E6E3DC] pb-5 lg:flex-row lg:items-end lg:justify-between"
      >
        <div className="min-w-0">
          <h2
            className="font-display truncate text-xl font-semibold tracking-tight text-[#18181B] sm:text-2xl"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {isHistoryView ? sourceFileName : 'Manuscript Transcript'}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#57534E]">
            <span className="font-mono tabular-nums">{totalLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatFileSize(sizeBytes)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {completedCount}/{totalWindows} windows
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {totalDevanagariStripped > 0
                ? `Perso-Arabic guardrail cleaned ${totalDevanagariStripped} chars`
                : 'Perso-Arabic script verified'}
            </span>
            {isHistoryView && (
              <>
                <span aria-hidden="true">·</span>
                <span>Saved text history (audio not stored)</span>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            disabled={!hasTranscriptContent}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-2.5 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:px-4 whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#0F5C4D]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportTxt}
            disabled={!hasTranscriptContent}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-2.5 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:px-4 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>.txt</span>
          </button>

          <button
            type="button"
            onClick={handleExportDocx}
            disabled={!hasTranscriptContent || exportingDocx}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#0F5C4D] px-2.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:px-4 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingDocx ? 'Saving...' : '.docx'}</span>
          </button>
        </div>
      </div>

      {/* Windowed Processing Progress Bar */}
      {!isHistoryView && (phase === 'transcribing' || phase === 'cancelled' || phase === 'error') && (
        <div className="mb-6 rounded-2xl border border-[#E6E3DC] bg-white px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              {phase === 'transcribing' && activeWindows.length > 0 ? (
                <p className="text-sm font-medium text-[#18181B]">
                  Transcribing{' '}
                  <span className="font-mono tabular-nums">
                    {activeWindows
                      .map(
                        (w) =>
                          `${formatTimestamp(w.startSeconds, forceHours)} – ${formatTimestamp(
                            w.endSeconds,
                            forceHours
                          )}`
                      )
                      .join(' & ')}
                  </span>{' '}
                  of <span className="font-mono tabular-nums">{totalLabel}</span>
                </p>
              ) : phase === 'cancelled' ? (
                <p className="text-sm font-medium text-[#18181B]">
                  Transcription paused at {completedCount} of {totalWindows} windows
                </p>
              ) : (
                <p className="text-sm font-medium text-red-900">
                  Window transcription interrupted
                </p>
              )}

              <p className="mt-0.5 font-mono text-xs tabular-nums text-[#57534E]">
                {completedCount} of {totalWindows} windows finished · {progressPct}% complete
                {statusNotice ? ` · ${statusNotice}` : ''}
              </p>
            </div>

            {phase === 'transcribing' && onCancelTranscription ? (
              <button
                type="button"
                onClick={onCancelTranscription}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-4 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              firstPendingOrErrorIndex !== -1 &&
              onRetryFromWindow && (
                <button
                  type="button"
                  onClick={() => onRetryFromWindow(firstPendingOrErrorIndex)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Resume</span>
                </button>
              )
            )}
          </div>

          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#E6E3DC]">
            <div
              className="h-full bg-[#0F5C4D] transition-[width] duration-300"
              style={{
                width: `${
                  phase === 'transcribing' && totalWindows > 0
                    ? Math.max(4, Math.round(((completedCount + 0.35) / totalWindows) * 100))
                    : progressPct
                }%`,
              }}
            />
          </div>

          {pipelineError && (
            <div className="mt-3 flex items-start gap-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <span>{pipelineError}</span>
            </div>
          )}
        </div>
      )}

      {/* RTL Nastaliq Manuscript Reader */}
      <article className="rounded-2xl border border-[#E6E3DC] bg-white px-3.5 py-6 sm:px-10 sm:py-10">
        {!hasTranscriptContent && !hasAnyStreamingContent && phase === 'transcribing' && (
          <div className="py-12 text-center">
            <p className="text-sm text-[#57534E]">
              Processing initial 10-minute windows. Verbatim Urdu &amp; Arabic text will stream here
              in real time.
            </p>
          </div>
        )}

        <div className="space-y-8">
          {windows.map((win) => {
            const isActiveChunk =
              !isHistoryView && currentTime >= win.startSeconds && currentTime < win.endSeconds;
            const isCurrentlyStreaming =
              !isHistoryView &&
              phase === 'transcribing' &&
              activeWindowIndices.includes(win.index);

            const rawStream = streamingByWindow[win.index] ?? '';
            const sanitizedStream =
              isCurrentlyStreaming && rawStream ? inspectAndSanitizeScript(rawStream) : null;

            if (win.status === 'pending' && !isCurrentlyStreaming) {
              return null;
            }

            return (
              <section
                key={win.index}
                className={`rounded-lg px-2 py-3 transition-colors duration-150 sm:px-4 sm:py-4 ${
                  isActiveChunk ? 'bg-[#0F5C4D]/[0.045]' : ''
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E3DC]/70 pb-2">
                  {onSeekToTimestamp && !isHistoryView ? (
                    <button
                      type="button"
                      onClick={() => onSeekToTimestamp(win.startSeconds)}
                      title={`Seek audio to ${formatTimestamp(win.startSeconds, forceHours)}`}
                      className="inline-flex min-h-[44px] items-center font-mono text-xs font-medium tabular-nums text-[#0F5C4D] transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:min-h-0"
                    >
                      {formatTimestamp(win.startSeconds, forceHours)} –{' '}
                      {formatTimestamp(win.endSeconds, forceHours)}
                    </button>
                  ) : (
                    <span className="font-mono text-xs font-medium tabular-nums text-[#57534E]">
                      {formatTimestamp(win.startSeconds, forceHours)} –{' '}
                      {formatTimestamp(win.endSeconds, forceHours)}
                    </span>
                  )}

                  <div className="flex items-center gap-3 text-xs text-[#57534E]">
                    {isCurrentlyStreaming && win.status !== 'completed' && (
                      <span>Streaming live...</span>
                    )}
                    {win.hadDevanagari && (
                      <span>Devanagari script removed ({win.strippedDevanagariCount})</span>
                    )}
                    {win.status === 'error' && onRetryFromWindow && (
                      <button
                        type="button"
                        onClick={() => onRetryFromWindow(win.index)}
                        className="inline-flex min-h-[44px] items-center gap-1 font-medium text-red-700 hover:underline sm:min-h-0"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Retry window</span>
                      </button>
                    )}
                  </div>
                </div>

                {win.status === 'error' && win.errorMessage && (
                  <p className="mb-3 text-xs text-red-700">{win.errorMessage}</p>
                )}

                {win.status === 'completed' && win.paragraphs.length === 0 && (
                  <div className="flex items-center justify-between gap-3 py-1 text-xs text-[#57534E]">
                    <span>No speech transcribed in this window.</span>
                    {onRetryFromWindow && (
                      <button
                        type="button"
                        onClick={() => onRetryFromWindow(win.index)}
                        className="inline-flex min-h-[44px] items-center gap-1 font-medium text-[#0F5C4D] hover:underline sm:min-h-0"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Retry window</span>
                      </button>
                    )}
                  </div>
                )}

                <div dir="rtl" lang="ur" className="space-y-5 text-right">
                  {win.paragraphs.map((paragraph, pIdx) => (
                    <p
                      key={pIdx}
                      onClick={() => {
                        if (onSeekToTimestamp && !isHistoryView) {
                          onSeekToTimestamp(win.startSeconds);
                        }
                      }}
                      role={onSeekToTimestamp && !isHistoryView ? 'button' : undefined}
                      tabIndex={onSeekToTimestamp && !isHistoryView ? 0 : undefined}
                      onKeyDown={(e) => {
                        if (
                          onSeekToTimestamp &&
                          !isHistoryView &&
                          (e.key === 'Enter' || e.key === ' ')
                        ) {
                          e.preventDefault();
                          onSeekToTimestamp(win.startSeconds);
                        }
                      }}
                      title={
                        onSeekToTimestamp && !isHistoryView
                          ? `Jump to ${formatTimestamp(win.startSeconds, forceHours)}`
                          : undefined
                      }
                      className={`font-urdu rounded-md px-1.5 py-1 text-[19px] leading-[2.2] text-[#18181B] transition-colors duration-150 sm:px-2 sm:text-[22px] ${
                        onSeekToTimestamp && !isHistoryView
                          ? 'cursor-pointer hover:bg-[#FAF9F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D]'
                          : ''
                      }`}
                    >
                      {paragraph}
                    </p>
                  ))}

                  {isCurrentlyStreaming &&
                    sanitizedStream &&
                    sanitizedStream.paragraphs.length > 0 && (
                      <div className="space-y-5 opacity-90">
                        {sanitizedStream.paragraphs.map((para, idx) => (
                          <p
                            key={`stream-${idx}`}
                            onClick={() => {
                              if (onSeekToTimestamp && !isHistoryView) {
                                onSeekToTimestamp(win.startSeconds);
                              }
                            }}
                            className="font-urdu cursor-pointer rounded-md px-1.5 py-1 text-[19px] leading-[2.2] text-[#18181B] sm:px-2 sm:text-[22px]"
                          >
                            {para}
                          </p>
                        ))}
                      </div>
                    )}
                </div>
              </section>
            );
          })}
        </div>
      </article>
    </section>
  );
}
