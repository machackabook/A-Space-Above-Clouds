import React, { useEffect, useState } from 'react';
import { Archive, BookmarkCheck, Clock, History } from 'lucide-react';
import {
  PicosecondClockSample,
  RemembralCheckpoint,
  samplePicosecondClock,
} from '../utils/remembralClock';

interface RemembralClockBarProps {
  lastRemembral: RemembralCheckpoint | null;
  stateSeed: string;
  onSaveCheckpointNow: () => void;
  onRestoreLastRemembral: () => void;
  onBeat30Rollover?: () => void;
}

export const RemembralClockBar: React.FC<RemembralClockBarProps> = ({
  lastRemembral,
  stateSeed,
  onSaveCheckpointNow,
  onRestoreLastRemembral,
  onBeat30Rollover,
}) => {
  const [clock, setClock] = useState<PicosecondClockSample>(() =>
    samplePicosecondClock(stateSeed)
  );
  const lastBeatSlotRef = React.useRef<number>(clock.beat30Slot);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = samplePicosecondClock(stateSeed);
      setClock(next);
      if (next.beat30Slot !== lastBeatSlotRef.current) {
        lastBeatSlotRef.current = next.beat30Slot;
        onBeat30Rollover?.();
      }
    }, 90);
    return () => window.clearInterval(timer);
  }, [onBeat30Rollover, stateSeed]);

  return (
    <div className="bg-slate-950 text-slate-100 border-b border-slate-800 px-4 py-1.5 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono select-none">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
        <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold shrink-0">
          <Clock className="w-3 h-3" />
          <span className="tabular-nums">{clock.isoUtc}</span>
        </span>
        <span className="text-slate-600" aria-hidden="true">|</span>
        <span
          className="text-amber-300 font-semibold tabular-nums shrink-0"
          title="Swatch Internet Time (.beat BMT) and 30-second Remembral slot index"
        >
          {clock.swatchBeat} · 30s#{clock.beat30Slot}
        </span>
        <span className="text-slate-600" aria-hidden="true">|</span>
        <span
          className="text-sky-300 tabular-nums shrink-0"
          title={`FNV-1a 64-bit: ${clock.fnv1a64}`}
        >
          FNV1a:{clock.fnv1a32}
        </span>
        <span className="text-slate-600" aria-hidden="true">|</span>
        <span
          className="text-indigo-200 tabular-nums truncate max-w-[260px] sm:max-w-none"
          title={`Epoch picoseconds: ${clock.formattedEpochPs}`}
        >
          Δt {clock.formattedElapsedPs}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {lastRemembral && (
          <span
            className="hidden md:inline-flex items-center gap-1 text-slate-400 tabular-nums"
            title={`Remembral: ${lastRemembral.summary}`}
          >
            <History className="w-3 h-3 text-slate-400" />
            <span>
              Last Moment: {lastRemembral.swatchBeat} ({lastRemembral.isoUtc.slice(11, 19)}Z) · FNV:{lastRemembral.fnv1a32}
            </span>
          </span>
        )}

        <button
          type="button"
          onClick={onSaveCheckpointNow}
          className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-sm border border-slate-700 cursor-pointer"
          title="Save FNV-1a ISO .beat 30s Remembral checkpoint now"
        >
          <BookmarkCheck className="w-3 h-3 text-emerald-400" />
          <span>Checkpoint</span>
        </button>

        {lastRemembral && (
          <button
            type="button"
            onClick={onRestoreLastRemembral}
            className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-950 hover:bg-indigo-900 text-indigo-200 rounded-sm border border-indigo-800 cursor-pointer"
            title={`Restore saved moment (${lastRemembral.activeTab}, ${lastRemembral.isoUtc})`}
          >
            <Archive className="w-3 h-3" />
            <span>Restore Moment</span>
          </button>
        )}
      </div>
    </div>
  );
};
