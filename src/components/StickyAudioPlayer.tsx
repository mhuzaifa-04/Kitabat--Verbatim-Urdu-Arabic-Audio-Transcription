import { Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { formatTimestamp } from '../utils/audio';

interface StickyAudioPlayerProps {
  fileName: string;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isMuted: boolean;
  playbackRate: number;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onSkip: (deltaSeconds: number) => void;
  onToggleMute: () => void;
  onCycleRate: () => void;
}

export function StickyAudioPlayer({
  fileName,
  currentTime,
  duration,
  isPlaying,
  isMuted,
  playbackRate,
  onTogglePlay,
  onSeek,
  onSkip,
  onToggleMute,
  onCycleRate,
}: StickyAudioPlayerProps) {
  const forceHours = duration >= 3600;
  const safeDuration = duration > 0 ? duration : 1;
  const progressPercent = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));

  return (
    <section
      aria-label="Audio Player"
      className="sticky top-0 z-30 border-b border-[#E6E3DC] bg-white/95 backdrop-blur-sm"
    >
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2 sm:gap-5 sm:px-6 sm:py-2.5">
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onSkip(-10)}
            title="Rewind 10 seconds"
            aria-label="Rewind 10 seconds"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#57534E] transition-colors duration-150 hover:bg-[#F2EFE9] hover:text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D]"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#0F5C4D] text-white transition-colors duration-150 hover:bg-[#0B463A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D]"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => onSkip(10)}
            title="Forward 10 seconds"
            aria-label="Forward 10 seconds"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#57534E] transition-colors duration-150 hover:bg-[#F2EFE9] hover:text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D]"
          >
            <RotateCw className="h-4 w-4" />
          </button>
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
            <span className="truncate font-medium text-[#18181B]">
              {fileName}
            </span>
            <span className="font-mono tabular-nums text-[#57534E] shrink-0">
              {formatTimestamp(currentTime, forceHours)} / {formatTimestamp(duration, forceHours)}
            </span>
          </div>

          <div className="relative flex h-5 items-center">
            <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-[#E6E3DC]">
              <div
                className="h-full bg-[#0F5C4D] transition-[width] duration-75"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={safeDuration}
              step={0.1}
              value={Math.min(currentTime, safeDuration)}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Seek audio position"
              className="relative z-10 h-5 w-full cursor-pointer appearance-none bg-transparent accent-[#0F5C4D]"
            />
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onCycleRate}
            title="Change playback speed"
            aria-label={`Playback speed ${playbackRate}x`}
            className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-lg border border-[#E6E3DC] px-2 font-mono text-xs font-medium tabular-nums text-[#18181B] transition-colors duration-150 hover:bg-[#F2EFE9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
          >
            {playbackRate}×
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Unmute' : 'Mute'}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            className="hidden h-11 w-11 items-center justify-center rounded-lg text-[#57534E] transition-colors duration-150 hover:bg-[#F2EFE9] hover:text-[#18181B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] sm:inline-flex"
          >
            {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </section>
  );
}
