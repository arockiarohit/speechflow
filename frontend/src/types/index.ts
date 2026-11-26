/** TypeScript interfaces for the application. */

export interface Transcription {
  id: number;
  transcription_text: string;
  language: string | null;
  duration_seconds: number | null;
  created_at: string;
  updated_at: string;
}

export interface TranscriptionCreate {
  transcription_text: string;
  language?: string | null;
  duration_seconds?: number | null;
}

export interface TranscriptionUpdate {
  transcription_text?: string;
  language?: string | null;
  duration_seconds?: number | null;
}

export interface TranscriptionListResponse {
  items: Transcription[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface LanguageStat {
  language: string;
  count: number;
}

export interface DashboardStats {
  total_transcriptions: number;
  today_transcriptions: number;
  total_duration_seconds: number;
  top_languages: LanguageStat[];
  recent_transcriptions: Transcription[];
}

export interface HealthInfo {
  status: string;
  database: string;
  model: {
    model_size: string;
    device: string;
    compute_type: string;
    language: string;
    loaded: boolean;
    active_provider?: string;
    gemini_configured?: boolean;
    gemini_model?: string;
  };
  settings: Record<string, unknown>;
}

export type RecordingStatus = 'idle' | 'recording' | 'paused' | 'stopped' | 'connecting' | 'error';

export interface WSMessage {
  type: string;
  [key: string]: unknown;
}

export interface TranscriptionEvent {
  text: string;
  full_text: string;
  is_partial: boolean;
  language?: string | null;
}

export interface FinalTranscriptEvent {
  text: string;
  language: string | null;
  duration: number;
}
