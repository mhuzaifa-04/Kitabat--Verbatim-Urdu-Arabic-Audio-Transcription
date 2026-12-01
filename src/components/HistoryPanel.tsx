import { LogIn, Trash2 } from 'lucide-react';
import type { TranscriptHistoryEntry } from '../types/transcription';
import { formatFileSize, formatTimestamp } from '../utils/audio';

interface HistoryPanelProps {
  isAuthenticated: boolean;
  authReady: boolean;
  loadingHistory: boolean;
  userEmail?: string | null;
  entries: TranscriptHistoryEntry[];
  activeEntryId: string | null;
  onSignIn: () => void;
  onOpenEntry: (entry: TranscriptHistoryEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
}

function daysUntilExpiry(expiresAt: number): number {
  const diff = Math.max(0, expiresAt - Date.now());
  return Math.max(1, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}

export function HistoryPanel({
  isAuthenticated,
  authReady,
  loadingHistory,
  userEmail,
  entries,
  activeEntryId,
  onSignIn,
  onOpenEntry,
  onDeleteEntry,
  onClearAll,
}: HistoryPanelProps) {
  return (
    <section
      id="history"
      className="mx-auto mt-14 max-w-6xl border-t border-[#E6E3DC] px-4 pt-12 sm:px-6"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            className="font-display text-xl font-semibold tracking-tight text-[#18181B]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Your Transcription History
          </h2>
          <p className="mt-1 text-xs text-[#57534E]">
            {isAuthenticated && userEmail
              ? `Private to ${userEmail} · Text-only transcripts are kept for 3 months and automatically deleted afterward. Audio files are never stored.`
              : 'Sign in with Google to view your separated private transcription history (kept for 90 days).'}
          </p>
        </div>

        {isAuthenticated && entries.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-4 text-xs font-medium text-[#57534E] transition-colors duration-150 hover:bg-[#F2EFE9] hover:text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {!authReady || (isAuthenticated && loadingHistory) ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white px-6 py-8 text-center">
          <p className="text-sm text-[#57534E]">Loading your private transcript history...</p>
        </div>
      ) : !isAuthenticated ? (
        <div className="flex flex-col items-center justify-between gap-4 rounded-xl border border-[#E6E3DC] bg-white px-5 py-6 text-center sm:flex-row sm:px-6 sm:text-left">
          <p className="text-sm text-[#57534E]">
            Transcripts are strictly isolated per account so no other visitor can access your files.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F5C4D] px-5 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] sm:w-auto whitespace-nowrap shrink-0"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Sign in to View History</span>
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white px-6 py-8 text-center">
          <p className="text-sm text-[#57534E]">
            No saved transcripts in your account yet. Completed transcriptions appear here
            automatically and remain available for 90 days.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#E6E3DC] rounded-xl border border-[#E6E3DC] bg-white">
          {entries.map((entry) => {
            const isActive = activeEntryId === entry.id;
            const durationStr = formatTimestamp(
              entry.durationSeconds,
              entry.durationSeconds >= 3600
            );
            const dateStr = new Date(entry.createdAt).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            });
            const remainingDays = daysUntilExpiry(entry.expiresAt);

            return (
              <div
                key={entry.id}
                className={`flex flex-col gap-3 px-4 py-4 transition-colors duration-150 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
                  isActive ? 'bg-[#0F5C4D]/[0.045]' : 'hover:bg-[#FAF9F6]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onOpenEntry(entry)}
                    className="block max-w-full truncate text-left text-sm font-semibold text-[#18181B] hover:text-[#0F5C4D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D]"
                  >
                    {entry.fileName}
                  </button>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#57534E]">
                    <span className="font-mono tabular-nums">{durationStr}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatFileSize(entry.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{dateStr}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Auto-deletes in {remainingDays}d
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenEntry(entry)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-[#E6E3DC] bg-white px-4 text-xs font-medium text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:flex-initial whitespace-nowrap shrink-0"
                  >
                    {isActive ? 'Viewing' : 'Open'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteEntry(entry.id)}
                    aria-label={`Delete ${entry.fileName} from history`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#57534E] transition-colors duration-150 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
