/** Language code formatting and classic semantic color helpers. */

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  kn: 'Kannada',
  mr: 'Marathi',
  bn: 'Bengali',
  gu: 'Gujarati',
  pa: 'Punjabi',
  ur: 'Urdu',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  mixed: 'Mixed (Hindi-English)',
  'hi-en': 'Mixed (Hindi-English)',
  'ta-en': 'Mixed (Tamil-English)',
  auto: 'Auto Detect',
};

const LANGUAGE_BADGE_STYLES: Record<string, string> = {
  en: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/80',
  hi: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800/80',
  ta: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/80',
  mixed: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80',
  'hi-en': 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80',
  'ta-en': 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-950/60 dark:text-fuchsia-300 dark:border-fuchsia-800/80',
  auto: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/80',
};

const LANGUAGE_BAR_COLORS: Record<string, string> = {
  en: 'bg-sky-500',
  hi: 'bg-orange-500',
  ta: 'bg-violet-500',
  mixed: 'bg-emerald-500',
  'hi-en': 'bg-emerald-500',
  'ta-en': 'bg-fuchsia-500',
  auto: 'bg-primary-500',
};

export function formatLanguageLabel(code: string | null | undefined): string {
  if (!code) return 'Unknown';
  const normalized = code.toLowerCase();
  const label = LANGUAGE_LABELS[normalized];
  if (!label) return code.toUpperCase();
  if (normalized === 'mixed' || normalized === 'auto' || normalized.includes('-')) {
    return label;
  }
  return `${label} (${normalized})`;
}

export function getLanguageBadgeClass(code: string | null | undefined): string {
  if (!code) {
    return 'bg-stone-100 text-stone-600 border-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
  return (
    LANGUAGE_BADGE_STYLES[code.toLowerCase()] ||
    'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/80'
  );
}

export function getLanguageBarColor(code: string | null | undefined): string {
  if (!code) return 'bg-stone-400';
  return LANGUAGE_BAR_COLORS[code.toLowerCase()] || 'bg-primary-500';
}
