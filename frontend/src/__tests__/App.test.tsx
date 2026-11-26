import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import DashboardPage from '../pages/DashboardPage';
import HistoryPage from '../pages/HistoryPage';
import TranscriptionPage from '../pages/TranscriptionPage';
import SettingsPage from '../pages/SettingsPage';
import { api } from '../services/api';
import { downsampleToPCM16 } from '../hooks/useTranscription';

// Mock API client
vi.mock('../services/api', () => ({
  api: {
    getDashboardStats: vi.fn(),
    getTranscriptions: vi.fn(),
    createTranscription: vi.fn(),
    updateTranscription: vi.fn(),
    deleteTranscription: vi.fn(),
    getHealth: vi.fn(),
  },
}));

describe('SpeechFlow Frontend Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('downsamples float32 audio cleanly to PCM16', () => {
    const input = new Float32Array([0, 0.5, -0.5, 1.0, -1.0, 0]);
    const sameRate = downsampleToPCM16(input, 16000, 16000);
    expect(sameRate.length).toBe(6);
    expect(sameRate[3]).toBe(32767);
    expect(sameRate[4]).toBe(-32768);

    const downsampled = downsampleToPCM16(new Float32Array(48000), 48000, 16000);
    expect(downsampled.length).toBe(16000);
  });

  it('renders Dashboard stats and handles API error state with retry', async () => {
    vi.mocked(api.getDashboardStats).mockRejectedValueOnce(new Error('Database offline'));

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Database offline')).toBeInTheDocument();
    });

    vi.mocked(api.getDashboardStats).mockResolvedValueOnce({
      total_transcriptions: 4,
      today_transcriptions: 2,
      total_duration_seconds: 95,
      top_languages: [{ language: 'en', count: 3 }],
      recent_transcriptions: [
        {
          id: 1,
          transcription_text: 'Sample dashboard transcript',
          language: 'en',
          duration_seconds: 20,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('4')).toBeInTheDocument();
      expect(screen.getByText('Sample dashboard transcript')).toBeInTheDocument();
    });
  });

  it('handles microphone permission error on Live Transcription page', async () => {
    const getUserMediaMock = vi.fn().mockRejectedValue({ name: 'NotAllowedError' });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    render(
      <MemoryRouter>
        <TranscriptionPage />
      </MemoryRouter>
    );

    const startBtn = screen.getByRole('button', { name: /Start Recording/i });
    await userEvent.click(startBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Microphone permission denied/i);
    });
  });

  it('supports recording lifecycle buttons (Start, Pause, Resume, Stop) and Save', async () => {
    const fakeStream = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue(fakeStream) },
    });

    // Mock AudioContext
    class MockAudioContext {
      sampleRate = 16000;
      state = 'running';
      destination = {};
      audioWorklet = undefined;
      createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
      createGain = () => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() });
      createAnalyser = () => ({
        fftSize: 256,
        frequencyBinCount: 128,
        getByteFrequencyData: vi.fn(),
      });
      createScriptProcessor = () => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
        onaudioprocess: null,
      });
      close = vi.fn();
    }
    vi.stubGlobal('AudioContext', MockAudioContext);

    // Mock WebSocket
    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      binaryType = 'arraybuffer';
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      close = vi.fn();
      send = vi.fn((payload: string | ArrayBuffer) => {
        if (typeof payload === 'string') {
          const parsed = JSON.parse(payload);
          if (parsed.type === 'start') {
            this.onmessage?.({ data: JSON.stringify({ type: 'status', status: 'recording' }) });
            this.onmessage?.({
              data: JSON.stringify({
                type: 'transcription',
                text: 'Hello SpeechFlow',
                full_text: 'Hello SpeechFlow',
                is_partial: false,
                language: 'en',
              }),
            });
          } else if (parsed.type === 'stop') {
            this.onmessage?.({
              data: JSON.stringify({
                type: 'final_transcript',
                text: 'Hello SpeechFlow',
                language: 'en',
                duration: 2.0,
              }),
            });
            this.onmessage?.({ data: JSON.stringify({ type: 'status', status: 'stopped' }) });
          }
        }
      });

      constructor() {
        setTimeout(() => {
          this.onopen?.();
          this.onmessage?.({ data: JSON.stringify({ type: 'status', status: 'connected' }) });
        }, 0);
      }
    }
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.mocked(api.createTranscription).mockResolvedValueOnce({
      id: 10,
      transcription_text: 'Hello SpeechFlow',
      language: 'en',
      duration_seconds: 2,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    render(
      <MemoryRouter>
        <TranscriptionPage />
      </MemoryRouter>
    );

    await userEvent.click(screen.getByRole('button', { name: /Start Recording/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Pause/i })).toBeInTheDocument();
      expect(screen.getByText('Hello SpeechFlow')).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole('button', { name: /Pause/i }));
    expect(screen.getByRole('button', { name: /Resume/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Resume/i }));
    expect(screen.getByRole('button', { name: /Stop/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Stop/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save Transcription/i })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole('button', { name: /Save Transcription/i }));
    await waitFor(() => {
      expect(api.createTranscription).toHaveBeenCalledWith(
        expect.objectContaining({ transcription_text: 'Hello SpeechFlow', language: 'en' })
      );
      expect(screen.getByText(/Saved to database/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Saved to History/i })).toBeDisabled();
    });

    vi.unstubAllGlobals();
  });

  it('supports History CRUD (view, edit, inline error handling, delete confirmation)', async () => {
    const sampleItem = {
      id: 7,
      transcription_text: 'नमस्ते, this is a mixed test',
      language: 'mixed',
      duration_seconds: 15,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    vi.mocked(api.getTranscriptions).mockResolvedValue({
      items: [sampleItem],
      total: 1,
      page: 1,
      page_size: 10,
      total_pages: 1,
    });
    vi.mocked(api.updateTranscription).mockResolvedValue({
      ...sampleItem,
      transcription_text: 'Updated mixed text',
    });
    vi.mocked(api.deleteTranscription).mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <HistoryPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(sampleItem.transcription_text)).toBeInTheDocument();
    });

    // Edit flow
    await userEvent.click(screen.getByRole('button', { name: 'Edit transcription 7' }));
    const textareas = screen.getAllByRole('textbox');
    const editArea = textareas[textareas.length - 1];
    await userEvent.clear(editArea);
    await userEvent.type(editArea, 'Updated mixed text');
    await userEvent.click(screen.getByRole('button', { name: /Save/i }));

    await waitFor(() => {
      expect(api.updateTranscription).toHaveBeenCalledWith(7, {
        transcription_text: 'Updated mixed text',
        language: 'mixed',
      });
    });

    // Inline error banner test on failed delete (no window.alert)
    vi.mocked(api.deleteTranscription).mockRejectedValueOnce(new Error('Delete blocked'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete transcription 7' }));
    expect(screen.getByText(/Are you sure you want to delete this transcription/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Delete blocked');
    });

    // Successful retry delete flow
    vi.mocked(api.deleteTranscription).mockResolvedValueOnce(undefined);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(api.deleteTranscription).toHaveBeenCalledTimes(2);
    });
  });

  it('displays Settings health & model configuration', async () => {
    vi.mocked(api.getHealth).mockResolvedValueOnce({
      status: 'healthy',
      database: 'connected',
      model: {
        model_size: 'small',
        device: 'cpu',
        compute_type: 'int8',
        language: 'auto',
        loaded: true,
      },
      settings: {
        chunk_duration_s: 3.0,
        overlap_duration_s: 0.5,
      },
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('small')).toBeInTheDocument();
      expect(screen.getByText('int8')).toBeInTheDocument();
      expect(screen.getByText('Loaded')).toBeInTheDocument();
    });
  });
});
