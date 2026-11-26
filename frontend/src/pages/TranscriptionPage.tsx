/** Live Transcription studio page – real-time multilingual speech-to-text interface. */

import { useState } from 'react';
import {
  Mic,
  Pause,
  Play,
  Square,
  Save,
  Trash2,
  Loader2,
  Wifi,
  WifiOff,
  AlertCircle,
  Copy,
  Check,
  Pencil,
} from 'lucide-react';
import { useTranscription } from '../hooks/useTranscription';
import AudioLevel from '../components/AudioLevel';
import { api } from '../services/api';
import { formatTimer } from '../utils/format';
import { formatLanguageLabel, getLanguageBadgeClass } from '../utils/language';

export default function TranscriptionPage() {
  const {
    status,
    transcript,
    partialText,
    detectedLanguage,
    duration,
    error,
    audioLevel,
    isConnected,
    reconnecting,
    isFinalizing,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    clearTranscript,
    setTranscript,
  } = useTranscription();

  const [editMode, setEditMode] = useState(false);
  const [editText, setEditText] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const isRecording = status === 'recording';
  const isPaused = status === 'paused';
  const isStopped = status === 'stopped';
  const isIdle = status === 'idle';
  const isConnecting = status === 'connecting';

  const displayText = editMode ? editText : transcript;
  const fullCombinedText = [displayText, partialText].filter(Boolean).join(' ').trim();
  const hasText = fullCombinedText.length > 0;
  const currentDraftText = (editMode ? editText : transcript).trim();
  const alreadySaved = Boolean(savedSignature && savedSignature === currentDraftText);

  const wordCount = fullCombinedText ? fullCombinedText.split(/\s+/).length : 0;

  const handleStart = () => {
    setSaveSuccess(false);
    setSaveError(null);
    setSavedSignature(null);
    setEditMode(false);
    startRecording('auto');
  };

  const handleStartEdit = () => {
    setEditText([transcript, partialText].filter(Boolean).join(' ').trim());
    setEditMode(true);
  };

  const handleApplyEdit = () => {
    const cleaned = editText.trim();
    setTranscript(cleaned);
    if (cleaned !== savedSignature) {
      setSavedSignature(null);
      setSaveSuccess(false);
    }
    setEditMode(false);
  };

  const handleCancelEdit = () => {
    setEditMode(false);
    setEditText('');
  };

  const handleCopy = async () => {
    if (!fullCombinedText) return;
    try {
      await navigator.clipboard.writeText(fullCombinedText);
      setCopyError(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError(true);
      setTimeout(() => setCopyError(false), 2500);
    }
  };

  const handleSave = async () => {
    const textToSave = currentDraftText;
    if (!textToSave || alreadySaved) return;

    try {
      setSaving(true);
      setSaveError(null);
      await api.createTranscription({
        transcription_text: textToSave,
        language: detectedLanguage || null,
        duration_seconds: Math.round(duration * 100) / 100,
      });
      if (editMode) {
        setTranscript(textToSave);
      }
      setSavedSignature(textToSave);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
      setEditMode(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save transcription';
      setSaveError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleClear = () => {
    clearTranscript();
    setEditMode(false);
    setEditText('');
    setSaveSuccess(false);
    setSaveError(null);
    setSavedSignature(null);
  };

  const statusCardAccent = isRecording
    ? 'border-rose-200 dark:border-rose-900/60 bg-gradient-to-r from-rose-50/70 via-white to-white dark:from-rose-950/25 dark:via-slate-900 dark:to-slate-900'
    : isPaused
      ? 'border-amber-200 dark:border-amber-900/60 bg-gradient-to-r from-amber-50/70 via-white to-white dark:from-amber-950/25 dark:via-slate-900 dark:to-slate-900'
      : isFinalizing
        ? 'border-primary-200 dark:border-primary-800/60 bg-gradient-to-r from-primary-50/70 via-white to-white dark:from-primary-950/25 dark:via-slate-900 dark:to-slate-900'
        : isStopped && hasText
          ? 'border-emerald-200/90 dark:border-emerald-900/50'
          : '';

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Studio Header Card */}
      <div className="card p-5 bg-gradient-to-r from-white via-primary-50/35 to-stone-50 dark:from-slate-900 dark:via-primary-950/20 dark:to-slate-900">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-primary-50 dark:bg-primary-950/60 border border-primary-100 dark:border-primary-900/60 flex items-center justify-center flex-shrink-0">
            <img
              src="/gifs/studio-orb.gif"
              alt="SpeechFlow live audio orb"
              className="w-10 h-10 object-contain"
            />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-stone-900 dark:text-white flex items-center gap-2">
              <span aria-hidden="true">🎙️</span>
              <span>Live Transcription</span>
            </h1>
            <p className="text-sm text-stone-600 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
              <span aria-hidden="true">💬</span>
              <span>Speak in English, Hindi, Tamil, or mixed sentences in real time</span>
            </p>
          </div>
        </div>
      </div>

      {/* Color-highlighted Activity Status Bar */}
      <div className={`card p-4 transition-colors duration-200 ${statusCardAccent}`}>
        <div className="flex flex-wrap items-center gap-3">
          {/* Connection status */}
          <div className="flex items-center">
            {isConnected ? (
              <span className="badge-pill bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80">
                <Wifi className="w-3.5 h-3.5" />
                Connected
              </span>
            ) : reconnecting ? (
              <span className="badge-pill bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/80">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Reconnecting...
              </span>
            ) : (
              <span className="badge-pill bg-stone-100 text-stone-500 border-stone-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                <WifiOff className="w-3.5 h-3.5" />
                Disconnected
              </span>
            )}
          </div>

          {/* Recording state */}
          <div>
            {isRecording && (
              <span className="badge-pill bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800 font-semibold">
                <span className="w-2 h-2 bg-rose-500 rounded-full recording-pulse" />
                Recording Live
              </span>
            )}
            {isPaused && (
              <span className="badge-pill bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800 font-semibold">
                <span className="w-2 h-2 bg-amber-500 rounded-full" />
                Paused
              </span>
            )}
            {isStopped && (
              <span className="badge-pill bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
                Stopped
              </span>
            )}
            {isIdle && (
              <span className="badge-pill bg-primary-50 text-primary-700 border-primary-200 dark:bg-primary-950/50 dark:text-primary-300 dark:border-primary-800">
                Ready
              </span>
            )}
          </div>

          {/* Timer */}
          <span
            className={`text-sm font-mono font-semibold px-3 py-1 rounded-lg border tabular-nums ${
              isRecording
                ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-300'
                : 'bg-stone-100 border-stone-200 text-stone-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200'
            }`}
            aria-label="Recording duration"
          >
            {formatTimer(duration)}
          </span>

          {/* Detected Language */}
          {detectedLanguage && (
            <span className={`badge-pill ml-auto ${getLanguageBadgeClass(detectedLanguage)}`}>
              Detected: {formatLanguageLabel(detectedLanguage)}
            </span>
          )}
        </div>
      </div>

      {/* Audio waveform visualization + Live Equalizer GIF */}
      {(isRecording || isPaused) && (
        <div className="card p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-600 dark:text-slate-300">
            <div className="flex items-center gap-2.5">
              <span>Microphone Input Level</span>
              {isRecording && (
                <img
                  src="/gifs/voice-pulse.gif"
                  alt="Live voice activity"
                  className="h-5 w-auto object-contain"
                />
              )}
            </div>
            <span className={`tabular-nums px-2 py-0.5 rounded-md ${
              isPaused
                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
            }`}>
              {isPaused ? 'Paused' : `${Math.round(audioLevel)}%`}
            </span>
          </div>
          <AudioLevel level={audioLevel} isActive={isRecording} isPaused={isPaused} />
        </div>
      )}

      {/* Controls */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-center gap-3.5">
          {(isIdle || isStopped || status === 'error') && (
            <button
              onClick={handleStart}
              disabled={isConnecting}
              className="flex items-center gap-2.5 px-7 py-3 bg-gradient-to-r from-primary-600 to-indigo-600 text-white rounded-full 
                hover:from-primary-700 hover:to-indigo-700 transition-all duration-200 text-sm font-semibold
                disabled:opacity-50 shadow-md shadow-primary-500/20 dark:shadow-none
                hover:scale-[1.03] active:scale-[0.98]"
            >
              {isConnecting ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Mic className="w-5 h-5" />
              )}
              {isConnecting ? 'Connecting...' : 'Start Recording'}
            </button>
          )}

          {isRecording && (
            <button
              onClick={pauseRecording}
              className="flex items-center gap-2 px-5 py-3 bg-amber-500 text-white rounded-full
                hover:bg-amber-600 transition-all duration-200 text-sm font-semibold shadow-sm
                hover:scale-[1.03] active:scale-[0.98]"
            >
              <Pause className="w-4 h-4" />
              Pause
            </button>
          )}

          {isPaused && (
            <button
              onClick={resumeRecording}
              className="flex items-center gap-2 px-5 py-3 bg-emerald-600 text-white rounded-full
                hover:bg-emerald-700 transition-all duration-200 text-sm font-semibold shadow-sm
                hover:scale-[1.03] active:scale-[0.98]"
            >
              <Play className="w-4 h-4" />
              Resume
            </button>
          )}

          {(isRecording || isPaused) && (
            <button
              onClick={stopRecording}
              className="flex items-center gap-2 px-5 py-3 bg-rose-600 text-white rounded-full
                hover:bg-rose-700 transition-all duration-200 text-sm font-semibold shadow-sm
                hover:scale-[1.03] active:scale-[0.98]"
            >
              <Square className="w-4 h-4" />
              Stop
            </button>
          )}
        </div>
      </div>

      {/* Error Banner */}
      {(error || saveError) && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 
            border border-rose-200 dark:border-rose-800/80 shadow-sm"
        >
          <AlertCircle className="w-5 h-5 text-rose-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-rose-800 dark:text-rose-300">Error</p>
            <p className="text-sm text-rose-700 dark:text-rose-400 mt-0.5">{error || saveError}</p>
          </div>
        </div>
      )}

      {/* Transcript Studio Panel */}
      <div className="card p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold text-stone-900 dark:text-white">Transcript</h2>
            {partialText && (
              <span className="badge-pill bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800">
                Interim streaming...
              </span>
            )}
            {isFinalizing && (
              <span className="badge-pill bg-primary-50 text-primary-700 border-primary-200 dark:bg-primary-950/60 dark:text-primary-300 dark:border-primary-800">
                <span aria-hidden="true">⏳</span>
                Finalizing transcript...
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {saveSuccess && (
              <span className="badge-pill bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                <span aria-hidden="true">✅</span>
                Saved to database!
              </span>
            )}
            {copyError && (
              <span className="text-xs text-rose-600 dark:text-rose-400">Clipboard unavailable</span>
            )}
            {hasText && (
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 text-xs font-medium text-stone-600 dark:text-slate-300 transition-colors"
                title="Copy transcript"
                aria-label="Copy transcript"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span aria-hidden="true">📋</span>
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {editMode ? (
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            className="input-field min-h-[220px] resize-y leading-relaxed"
            placeholder="Edit your transcript..."
            aria-label="Edit live transcript"
          />
        ) : (
          <div className="min-h-[220px] p-5 rounded-xl bg-stone-50/90 dark:bg-slate-800/50 border border-stone-200/70 dark:border-slate-800 text-sm leading-relaxed space-y-3">
            {displayText && (
              <p className="text-stone-900 dark:text-slate-100 whitespace-pre-wrap text-[15px] leading-7">
                {displayText}
              </p>
            )}
            {partialText && (
              <p className="text-stone-500 dark:text-slate-400 italic border-l-2 border-primary-400 pl-3">
                {partialText}
              </p>
            )}
            {!displayText && !partialText && (
              <div className="flex flex-col items-center justify-center text-center py-10 gap-2 text-stone-400 dark:text-slate-500">
                <p className="text-sm font-medium text-stone-500 dark:text-slate-400">
                  {isFinalizing
                    ? 'Finalizing your transcription...'
                    : isRecording
                      ? 'Listening for speech...'
                      : 'Press "Start Recording" and speak into your microphone.'}
                </p>
                {!isRecording && !isFinalizing && (
                  <p className="text-xs text-stone-400 dark:text-slate-500 flex items-center gap-1.5">
                    <span aria-hidden="true">💡</span>
                    <span>Even soft voices are detected and auto-normalized cleanly</span>
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Transcript footer & actions */}
        <div className="flex flex-wrap items-center gap-2.5 mt-4 pt-4 border-t border-stone-200/80 dark:border-slate-800">
          {!editMode && hasText && !isRecording && !isPaused && (
            <button onClick={handleStartEdit} className="btn-secondary text-xs flex items-center gap-1.5">
              <Pencil className="w-3.5 h-3.5" />
              Edit Transcript
            </button>
          )}
          {editMode && (
            <>
              <button onClick={handleApplyEdit} className="btn-secondary text-xs">
                Apply Changes
              </button>
              <button onClick={handleCancelEdit} className="btn-secondary text-xs">
                Cancel Edit
              </button>
            </>
          )}
          {hasText && !isRecording && !isPaused && (
            <button
              onClick={handleSave}
              disabled={saving || alreadySaved}
              className="btn-primary text-xs flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {alreadySaved ? 'Saved to History' : 'Save Transcription'}
            </button>
          )}
          {hasText && (
            <span className="text-xs text-stone-400 dark:text-slate-500 tabular-nums ml-1">
              {wordCount} {wordCount === 1 ? 'word' : 'words'}
            </span>
          )}
          {(hasText || isStopped) && (
            <button
              onClick={handleClear}
              disabled={isRecording || isPaused}
              className="btn-secondary text-xs flex items-center gap-1.5 ml-auto"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Transcript
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
