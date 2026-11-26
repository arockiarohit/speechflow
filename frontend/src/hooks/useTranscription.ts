/** WebSocket + Web Audio API hook for instant-start real-time 16kHz PCM16 transcription. */

import { useState, useCallback, useRef, useEffect } from 'react';
import type { RecordingStatus, TranscriptionEvent, FinalTranscriptEvent } from '../types';

export type LanguageMode = 'auto' | 'en' | 'hi' | 'ta' | 'mixed' | 'ta-en';

const TARGET_SAMPLE_RATE = 16000;
const SEND_CHUNK_SAMPLES = 3200; // 200ms of 16kHz audio per WebSocket packet
const MAX_RECONNECT_ATTEMPTS = 3;
const STOP_TIMEOUT_MS = 60000;

const getWsUrl = (): string => {
  const rawWs = (import.meta.env.VITE_WS_URL || '').trim();
  if (rawWs) {
    if (rawWs.startsWith('ws://') || rawWs.startsWith('wss://')) return rawWs;
    return `wss://${rawWs.replace(/\/+$/, '')}/ws/transcribe`;
  }
  const rawApi = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (rawApi) {
    if (rawApi.startsWith('https://')) return `wss://${rawApi.slice(8)}/ws/transcribe`;
    if (rawApi.startsWith('http://')) return `ws://${rawApi.slice(7)}/ws/transcribe`;
    return `wss://${rawApi}/ws/transcribe`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  return `${protocol}//${host}/ws/transcribe`;
};

/** Downsample Float32 audio from sourceRate to targetRate and encode as Int16 PCM. */
export function downsampleToPCM16(
  input: Float32Array,
  sourceRate: number,
  targetRate: number = TARGET_SAMPLE_RATE
): Int16Array {
  if (sourceRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = sourceRate / targetRate;
  const newLength = Math.floor(input.length / ratio);
  const out = new Int16Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? 0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }

  return out;
}

interface UseTranscriptionReturn {
  status: RecordingStatus;
  transcript: string;
  partialText: string;
  detectedLanguage: string | null;
  duration: number;
  error: string | null;
  audioLevel: number;
  isConnected: boolean;
  reconnecting: boolean;
  isFinalizing: boolean;
  startRecording: (languageMode?: LanguageMode) => Promise<void>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  stopRecording: () => void;
  clearTranscript: () => void;
  setTranscript: (text: string) => void;
}

export function useTranscription(): UseTranscriptionReturn {
  const [status, setStatus] = useState<RecordingStatus>('idle');
  const [transcript, setTranscript] = useState('');
  const [partialText, setPartialText] = useState('');
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isConnected, setIsConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);

  const statusRef = useRef<RecordingStatus>('idle');
  const capturingRef = useRef<boolean>(false);
  const wsReadyForAudioRef = useRef<boolean>(false);
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | AudioWorkletNode | null>(null);
  const isWorkletRef = useRef<boolean>(false);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const pcmQueueRef = useRef<number[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(0);
  const pausedDurationRef = useRef<number>(0);
  const pauseStartRef = useRef<number>(0);
  const animFrameRef = useRef<number>(0);
  const intentionalCloseRef = useRef<boolean>(false);
  const reconnectAttemptsRef = useRef<number>(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const languageModeRef = useRef<LanguageMode>('auto');
  const finalizedPrefixRef = useRef<string>('');

  const updateStatus = useCallback((next: RecordingStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const stopAudioPipeline = useCallback(() => {
    capturingRef.current = false;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = 0;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {}
      processorRef.current = null;
      isWorkletRef.current = false;
    }
    if (gainNodeRef.current) {
      try {
        gainNodeRef.current.disconnect();
      } catch {}
      gainNodeRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {}
      sourceNodeRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      try {
        audioContextRef.current.close();
      } catch {}
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    pcmQueueRef.current = [];
    setAudioLevel(0);
  }, []);

  const closeWebSocket = useCallback(() => {
    wsReadyForAudioRef.current = false;
    if (stopTimeoutRef.current) {
      clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setIsConnected(false);
  }, []);

  const cleanup = useCallback(() => {
    intentionalCloseRef.current = true;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    stopAudioPipeline();
    closeWebSocket();
    setReconnecting(false);
    setIsFinalizing(false);
  }, [closeWebSocket, stopAudioPipeline]);

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  const flushPCMQueue = useCallback((force = false) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !wsReadyForAudioRef.current) {
      return;
    }

    while (pcmQueueRef.current.length >= SEND_CHUNK_SAMPLES || (force && pcmQueueRef.current.length > 0)) {
      const count = Math.min(SEND_CHUNK_SAMPLES, pcmQueueRef.current.length);
      const slice = pcmQueueRef.current.splice(0, count);
      const chunk = new Int16Array(slice);
      ws.send(chunk.buffer);
    }
  }, []);

  const handleWSMessage = useCallback(
    (msg: Record<string, unknown>) => {
      switch (msg.type) {
        case 'status': {
          const s = msg.status as string;
          if (s === 'recording') {
            if (statusRef.current === 'connecting') {
              updateStatus('recording');
            }
          } else if (s === 'paused') {
            updateStatus('paused');
          } else if (s === 'stopped') {
            setIsFinalizing(false);
            updateStatus('stopped');
            closeWebSocket();
          }
          break;
        }
        case 'transcription': {
          const event = msg as unknown as TranscriptionEvent;
          const prefix = finalizedPrefixRef.current;
          if (event.is_partial) {
            setPartialText(event.text || '');
          } else {
            const sessionText = event.full_text || '';
            const combined = prefix && sessionText ? `${prefix} ${sessionText}` : sessionText || prefix;
            setTranscript(combined);
            setPartialText('');
          }
          if (event.language) {
            setDetectedLanguage(event.language);
          }
          break;
        }
        case 'final_transcript': {
          const event = msg as unknown as FinalTranscriptEvent;
          const prefix = finalizedPrefixRef.current;
          if (event.text) {
            const combined = prefix ? `${prefix} ${event.text}` : event.text;
            setTranscript(combined);
          }
          setPartialText('');
          if (event.language) {
            setDetectedLanguage(event.language);
          }
          setIsFinalizing(false);
          break;
        }
        case 'error':
          setError((msg.message as string) || 'Transcription server error');
          setIsFinalizing(false);
          break;
        case 'pong':
          break;
      }
    },
    [closeWebSocket, updateStatus]
  );

  const connectWebSocket = useCallback((): Promise<WebSocket> => {
    return new Promise((resolve, reject) => {
      const url = getWsUrl();
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;
      wsReadyForAudioRef.current = false;

      let settled = false;
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('WebSocket connection timeout'));
          try {
            ws.close();
          } catch {}
        }
      }, 10000);

      ws.onopen = () => {
        setIsConnected(true);
        setReconnecting(false);
        setError(null);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          handleWSMessage(msg);
          if (!settled && msg.type === 'status' && msg.status === 'connected') {
            settled = true;
            clearTimeout(timeout);
            reconnectAttemptsRef.current = 0;
            resolve(ws);
          }
        } catch {}
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          setIsConnected(false);
          if (!intentionalCloseRef.current) {
            setError('WebSocket connection failed');
          }
          reject(new Error('WebSocket connection failed'));
        }
      };

      ws.onclose = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('WebSocket closed before connecting'));
        }
        setIsConnected(false);
        setIsFinalizing(false);
        wsReadyForAudioRef.current = false;
        const activeState = statusRef.current;
        if (!intentionalCloseRef.current && (activeState === 'recording' || activeState === 'paused')) {
          if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
            reconnectAttemptsRef.current += 1;
            const delay = Math.min(4000, 1000 * reconnectAttemptsRef.current);
            setReconnecting(true);
            setError(`Connection lost. Reconnecting (${reconnectAttemptsRef.current}/${MAX_RECONNECT_ATTEMPTS})...`);
            reconnectTimerRef.current = setTimeout(async () => {
              try {
                setTranscript((curr) => {
                  finalizedPrefixRef.current = curr.trim();
                  return curr;
                });
                const nextWs = await connectWebSocket();
                nextWs.send(JSON.stringify({ type: 'start', language: languageModeRef.current }));
                wsReadyForAudioRef.current = true;
                if (statusRef.current === 'paused') {
                  nextWs.send(JSON.stringify({ type: 'pause' }));
                } else {
                  flushPCMQueue(false);
                }
              } catch {
                // Retry continues via onclose or stops after max attempts
              }
            }, delay);
          } else {
            setReconnecting(false);
            setError('WebSocket disconnected. Please check your connection and restart recording.');
          }
        }
      };
    });
  }, [flushPCMQueue, handleWSMessage]);

  const setupAudioCapture = useCallback(
    async (stream: MediaStream) => {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      let ctx: AudioContext;
      try {
        ctx = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE, latencyHint: 'interactive' });
      } catch {
        ctx = new AudioCtx();
      }
      audioContextRef.current = ctx;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      // Silent gain node keeps AudioWorklet / ScriptProcessor active without speaker feedback
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      silentGain.connect(ctx.destination);
      gainNodeRef.current = silentGain;

      // Analyser for live waveform visualization
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const updateLevel = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((sum, val) => sum + val, 0) / dataArray.length;
        setAudioLevel(
          capturingRef.current ? Math.min(100, Math.sqrt(avg / 96) * 100) : 0
        );
        animFrameRef.current = requestAnimationFrame(updateLevel);
      };
      updateLevel();

      const handleFloatSamples = (samples: Float32Array) => {
        if (!capturingRef.current) return;
        const pcm16 = downsampleToPCM16(samples, ctx.sampleRate, TARGET_SAMPLE_RATE);
        for (let i = 0; i < pcm16.length; i++) {
          pcmQueueRef.current.push(pcm16[i]);
        }
        flushPCMQueue(false);
      };

      if (ctx.audioWorklet && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
          // 512-sample frames (32ms) capture opening/closing syllables immediately
          const workletCode = `
            class PCMProcessor extends AudioWorkletProcessor {
              constructor() {
                super();
                this._buf = new Float32Array(512);
                this._offset = 0;
                this.port.onmessage = (ev) => {
                  if (ev.data === 'flush' && this._offset > 0) {
                    this.port.postMessage(this._buf.slice(0, this._offset));
                    this._offset = 0;
                  }
                };
              }
              process(inputs) {
                const input = inputs[0];
                if (input && input[0] && input[0].length > 0) {
                  const ch = input[0];
                  let i = 0;
                  while (i < ch.length) {
                    const take = Math.min(ch.length - i, this._buf.length - this._offset);
                    this._buf.set(ch.subarray(i, i + take), this._offset);
                    this._offset += take;
                    i += take;
                    if (this._offset >= this._buf.length) {
                      this.port.postMessage(this._buf.slice());
                      this._offset = 0;
                    }
                  }
                }
                return true;
              }
            }
            registerProcessor('speechflow-pcm-processor', PCMProcessor);
          `;
          const blob = new Blob([workletCode], { type: 'application/javascript' });
          const moduleUrl = URL.createObjectURL(blob);
          await ctx.audioWorklet.addModule(moduleUrl);
          URL.revokeObjectURL(moduleUrl);

          const workletNode = new AudioWorkletNode(ctx, 'speechflow-pcm-processor');
          workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
            handleFloatSamples(event.data);
          };
          source.connect(workletNode);
          workletNode.connect(silentGain);
          processorRef.current = workletNode;
          isWorkletRef.current = true;
          return;
        } catch {
          // Fall back to ScriptProcessorNode below
        }
      }

      const scriptNode = ctx.createScriptProcessor(1024, 1, 1);
      scriptNode.onaudioprocess = (event) => {
        const channelData = event.inputBuffer.getChannelData(0);
        handleFloatSamples(channelData);
      };
      source.connect(scriptNode);
      scriptNode.connect(silentGain);
      processorRef.current = scriptNode;
      isWorkletRef.current = false;
    },
    [flushPCMQueue]
  );

  const startRecording = useCallback(
    async (languageMode: LanguageMode = 'auto') => {
      try {
        intentionalCloseRef.current = false;
        wsReadyForAudioRef.current = false;
        languageModeRef.current = languageMode;
        finalizedPrefixRef.current = '';
        reconnectAttemptsRef.current = 0;

        setError(null);
        setIsFinalizing(false);
        updateStatus('connecting');
        setTranscript('');
        setPartialText('');
        setDetectedLanguage(null);
        setDuration(0);
        pausedDurationRef.current = 0;
        pauseStartRef.current = 0;

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setError('Microphone API is unavailable in this browser or requires HTTPS.');
          updateStatus('error');
          return;
        }

        // Start audio capture immediately alongside WebSocket handshake so initial words are never lost
        capturingRef.current = true;
        let micFailed = false;

        const micAndCapturePromise = navigator.mediaDevices
          .getUserMedia({
            audio: {
              channelCount: 1,
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: true,
            },
          })
          .then(async (stream) => {
            streamRef.current = stream;
            await setupAudioCapture(stream);
          })
          .catch((micError: unknown) => {
            micFailed = true;
            intentionalCloseRef.current = true;
            stopAudioPipeline();
            closeWebSocket();
            throw { isMicError: true, error: micError };
          });

        const wsPromise = connectWebSocket().catch((wsErr: unknown) => {
          if (micFailed) return null;
          throw { isMicError: false, error: wsErr };
        });

        let ws: WebSocket | null = null;
        try {
          const [, resolvedWs] = await Promise.all([micAndCapturePromise, wsPromise]);
          ws = resolvedWs;
        } catch (startErr: unknown) {
          const wrapped = startErr as { isMicError?: boolean; error?: unknown };
          if (wrapped?.isMicError) {
            const errObj = wrapped.error as { name?: string; message?: string };
            const name = errObj?.name || '';
            if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
              setError('Microphone permission denied. Please allow microphone access in browser settings.');
            } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
              setError('No microphone detected. Please connect a microphone and try again.');
            } else {
              setError(`Microphone error: ${errObj?.message || 'Unable to access microphone'}`);
            }
            updateStatus('error');
            return;
          }
          const inner = wrapped?.error;
          const msg = inner instanceof Error ? inner.message : 'WebSocket connection failed';
          setError(msg);
          updateStatus('error');
          cleanup();
          return;
        }

        if (!ws) {
          setError('WebSocket connection unavailable');
          updateStatus('error');
          cleanup();
          return;
        }

        ws.send(JSON.stringify({ type: 'start', language: languageMode }));
        wsReadyForAudioRef.current = true;
        updateStatus('recording');

        // Immediately push any pre-buffered opening speech captured during WS handshake
        flushPCMQueue(false);

        startTimeRef.current = Date.now();
        timerRef.current = setInterval(() => {
          if (statusRef.current === 'recording') {
            const elapsed = (Date.now() - startTimeRef.current - pausedDurationRef.current) / 1000;
            setDuration(Math.max(0, elapsed));
          }
        }, 100);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to start recording';
        setError(message);
        updateStatus('error');
        cleanup();
      }
    },
    [cleanup, closeWebSocket, connectWebSocket, flushPCMQueue, setupAudioCapture, stopAudioPipeline, updateStatus]
  );

  const pauseRecording = useCallback(() => {
    if (statusRef.current !== 'recording') return;
    capturingRef.current = false;
    pauseStartRef.current = Date.now();
    flushPCMQueue(true);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'pause' }));
    }
    updateStatus('paused');
    setAudioLevel(0);
  }, [flushPCMQueue, updateStatus]);

  const resumeRecording = useCallback(() => {
    if (statusRef.current !== 'paused') return;
    if (pauseStartRef.current > 0) {
      pausedDurationRef.current += Date.now() - pauseStartRef.current;
      pauseStartRef.current = 0;
    }
    capturingRef.current = true;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'resume' }));
    }
    updateStatus('recording');
  }, [updateStatus]);

  const stopRecording = useCallback(() => {
    intentionalCloseRef.current = true;
    capturingRef.current = false;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    const finalizeStop = () => {
      flushPCMQueue(true);
      stopAudioPipeline();

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        setIsFinalizing(true);
        wsRef.current.send(JSON.stringify({ type: 'stop' }));
        stopTimeoutRef.current = setTimeout(() => {
          setIsFinalizing(false);
          closeWebSocket();
        }, STOP_TIMEOUT_MS);
      } else {
        setIsFinalizing(false);
        setIsConnected(false);
      }
    };

    updateStatus('stopped');

    // Flush any remaining tail samples inside AudioWorklet before closing the audio pipeline
    if (isWorkletRef.current && processorRef.current && 'port' in processorRef.current) {
      try {
        processorRef.current.port.postMessage('flush');
        setTimeout(finalizeStop, 30);
        return;
      } catch {
        // Fall through to immediate finalize
      }
    }
    finalizeStop();
  }, [closeWebSocket, flushPCMQueue, stopAudioPipeline, updateStatus]);

  const clearTranscript = useCallback(() => {
    finalizedPrefixRef.current = '';
    setTranscript('');
    setPartialText('');
    setDetectedLanguage(null);
    setDuration(0);
    setError(null);
    setIsFinalizing(false);
    updateStatus('idle');
  }, [updateStatus]);

  return {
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
  };
}
