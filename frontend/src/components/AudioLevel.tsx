/** Audio level waveform visualizer with state-aware studio colors. */

interface AudioLevelProps {
  level: number; // 0-100
  isActive: boolean;
  isPaused?: boolean;
}

const BAR_WEIGHTS = [
  0.32, 0.48, 0.68, 0.85, 0.6, 0.94, 0.74, 1.0, 0.82, 0.66,
  0.9, 1.0, 0.82, 0.68, 0.94, 0.62, 0.84, 0.68, 0.48, 0.32,
];

export default function AudioLevel({ level, isActive, isPaused = false }: AudioLevelProps) {
  return (
    <div
      className={`flex items-center justify-center gap-1.5 h-16 px-4 rounded-xl border transition-colors ${
        isActive
          ? 'bg-rose-50/50 border-rose-200/80 dark:bg-rose-950/20 dark:border-rose-900/50'
          : isPaused
            ? 'bg-amber-50/50 border-amber-200/80 dark:bg-amber-950/20 dark:border-amber-900/50'
            : 'bg-stone-50 border-stone-200 dark:bg-slate-800/60 dark:border-slate-700'
      }`}
      aria-label="Audio level visualization"
    >
      {BAR_WEIGHTS.map((weight, i) => {
        const scaled = isActive
          ? Math.max(14, Math.min(100, level * weight * 1.15))
          : isPaused
            ? Math.round(18 + weight * 16)
            : 14;

        const barColor = !isActive
          ? isPaused
            ? 'bg-amber-400/80 dark:bg-amber-500/70'
            : 'bg-stone-300 dark:bg-slate-700'
          : level > 75
            ? 'bg-rose-500'
            : level > 45
              ? 'bg-amber-500'
              : level > 12
                ? 'bg-emerald-500'
                : 'bg-primary-500';

        return (
          <div
            key={i}
            className={`w-1.5 rounded-full transition-all duration-75 ${barColor}`}
            style={{ height: `${scaled}%` }}
          />
        );
      })}
    </div>
  );
}
