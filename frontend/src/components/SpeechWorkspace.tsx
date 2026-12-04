"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Transcript } from "@/lib/api";
import { apiFetch, websocketUrl } from "@/lib/api";

type Status =
  | "loading"
  | "idle"
  | "connecting"
  | "recording"
  | "saving"
  | "save-error";
type ServerMessage = {
  type: string;
  confirmed?: string;
  partial?: string;
  language?: string | null;
  id?: string;
  text?: string;
  created_at?: string;
  message?: string;
};

const MAX_BUFFERED_BYTES = 512_000;
const WAVEFORM_BARS = Array.from({ length: 47 }, (_, index) => ({
  key: `wave-bar-${index}`,
}));

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const remaining = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remaining}`;
}

function Icon({
  name,
  size = 18,
}: {
  name:
    | "wave"
    | "mic"
    | "stop"
    | "edit"
    | "trash"
    | "refresh"
    | "arrow"
    | "close";
  size?: number;
}) {
  const shared = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };
  if (name === "mic")
    return (
      <svg {...shared}>
        <title>{name}</title>
        <rect x="9" y="3" width="6" height="12" rx="3" />
        <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3m-4 0h8" />
      </svg>
    );
  if (name === "stop")
    return (
      <svg {...shared}>
        <title>{name}</title>
        <rect x="6" y="6" width="12" height="12" rx="2" />
      </svg>
    );
  if (name === "edit")
    return (
      <svg {...shared}>
        <title>{name}</title>
        <path d="m14 5 5 5M4 20l4.2-.9L19 8.3a2.1 2.1 0 0 0-3-3L5.2 16.1 4 20Z" />
      </svg>
    );
  if (name === "trash")
    return (
      <svg {...shared}>
        <title>{name}</title>
        <path d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" />
      </svg>
    );
  if (name === "refresh")
    return (
      <svg {...shared}>
        <title>{name}</title>
        <path d="M20 7v5h-5M4 17v-5h5" />
        <path d="M6 9a7 7 0 0 1 12-2l2 2M4 15l2 2a7 7 0 0 0 12-2" />
      </svg>
    );
  if (name === "arrow")
    return (
      <svg {...shared}>
        <title>{name}</title>
        <path d="M5 12h14m-6-6 6 6-6 6" />
      </svg>
    );
  if (name === "close")
    return (
      <svg {...shared}>
        <title>{name}</title>
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    );
  return (
    <svg {...shared}>
      <title>{name}</title>
      <path d="M3 12h2l2-6 4 12 3-9 2 5h5" />
    </svg>
  );
}

export default function SpeechWorkspace({
  userId,
  onLogout,
}: {
  userId: string;
  onLogout: () => Promise<void>;
}) {
  const [status, setStatus] = useState<Status>("loading");
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [confirmed, setConfirmed] = useState("");
  const [partial, setPartial] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [language, setLanguage] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [inputRms, setInputRms] = useState(0);
  const [captureRms, setCaptureRms] = useState(0);
  const [hasMicSignal, setHasMicSignal] = useState(false);
  const [frequencyBars, setFrequencyBars] = useState<number[]>(
    WAVEFORM_BARS.map(() => 0),
  );
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const detailCardRef = useRef<HTMLElement | null>(null);
  const flushResolverRef = useRef<(() => void) | null>(null);
  const recordingStartedAtRef = useRef<number | null>(null);
  const inputRmsRef = useRef(0);
  const captureRmsRef = useRef(0);
  const lastInputSignalAtRef = useRef(0);
  const selectedTranscript = useMemo(
    () => transcripts.find((item) => item.id === selectedId) ?? null,
    [selectedId, transcripts],
  );

  const loadTranscripts = useCallback(async () => {
    setHistoryError(null);
    try {
      const response = await apiFetch("/api/transcripts");
      if (!response.ok)
        throw new Error(`History request failed (${response.status})`);
      const data = (await response.json()) as Transcript[];
      setTranscripts(data);
      setHistoryError(null);
    } catch (cause) {
      setHistoryError(
        cause instanceof Error
          ? cause.message
          : "Could not load transcript history.",
      );
    }
  }, []);

  useEffect(() => {
    void loadTranscripts().finally(() => setStatus("idle"));
  }, [loadTranscripts]);

  useEffect(() => {
    const refreshAudioInputs = () => {
      void navigator.mediaDevices?.enumerateDevices().then((devices) => {
        setAudioInputs(
          devices.filter((device) => device.kind === "audioinput"),
        );
      });
    };
    refreshAudioInputs();
    navigator.mediaDevices?.addEventListener(
      "devicechange",
      refreshAudioInputs,
    );
    return () =>
      navigator.mediaDevices?.removeEventListener(
        "devicechange",
        refreshAudioInputs,
      );
  }, []);

  useEffect(() => {
    if (!selectedTranscript || isDirty) return;
    setDraft(selectedTranscript.text);
  }, [isDirty, selectedTranscript]);

  useEffect(() => {
    if (selectedId && window.matchMedia("(max-width: 840px)").matches) {
      detailCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [selectedId]);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setAudioUrl(null);
    setAudioError(null);
    if (!selectedTranscript?.audio_available) return;

    void apiFetch(`/api/transcripts/${selectedTranscript.id}/audio`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load this recording.");
        const audio = await response.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(audio);
        setAudioUrl(objectUrl);
      })
      .catch((cause: unknown) => {
        if (!cancelled)
          setAudioError(
            cause instanceof Error
              ? cause.message
              : "Could not load this recording.",
          );
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedTranscript?.audio_available, selectedTranscript?.id]);

  useEffect(() => {
    if (status !== "recording") return;
    const timer = window.setInterval(() => {
      const startedAt = recordingStartedAtRef.current;
      if (startedAt !== null)
        setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (status !== "recording") return;
    const analyser = analyserRef.current;
    if (!analyser) return;
    const values = new Uint8Array(analyser.frequencyBinCount);
    const timer = window.setInterval(() => {
      analyser.getByteFrequencyData(values);
      const bars = WAVEFORM_BARS.map((_, index) => {
        const bin = Math.min(
          values.length - 1,
          Math.floor(
            ((index + 1) / WAVEFORM_BARS.length) * values.length * 0.75,
          ),
        );
        return values[bin] / 255;
      });
      setFrequencyBars(bars);
    }, 50);
    return () => window.clearInterval(timer);
  }, [status]);

  const releaseAudio = useCallback(async () => {
    const worklet = workletRef.current;
    workletRef.current = null;
    if (worklet) {
      worklet.port.onmessage = null;
      worklet.disconnect();
    }
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    analyserRef.current?.disconnect();
    analyserRef.current = null;
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    const context = contextRef.current;
    contextRef.current = null;
    if (context && context.state !== "closed")
      await context.close().catch(() => undefined);
  }, []);

  const closeSocket = useCallback(() => {
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  }, []);

  useEffect(() => {
    return () => {
      flushResolverRef.current?.();
      void releaseAudio();
      closeSocket();
    };
  }, [closeSocket, releaseAudio]);

  const handleSocketMessage = useCallback(
    (event: MessageEvent<string>) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      if (message.type === "processing") {
        setIsProcessing(true);
      } else if (message.type === "transcript") {
        setIsProcessing(false);
        setConfirmed(message.confirmed ?? "");
        setPartial(message.partial ?? "");
        setLanguage(message.language ?? null);
      } else if (message.type === "saved") {
        setIsProcessing(false);
        setConfirmed(message.text ?? confirmed);
        setPartial("");
        setSavedNotice(
          message.text?.trim()
            ? "Transcript and recording saved to your history."
            : inputRmsRef.current <= 0.002 && captureRmsRef.current <= 0.0005
              ? "Recording saved, but no microphone signal was captured. Check your input device and try again."
              : captureRmsRef.current <= 0.0005
                ? "Recording saved, but the audio capture was silent. Check your microphone and try again."
                : "Recording saved, but speech recognition did not detect words.",
        );
        setError(null);
        setStatus("idle");
        void releaseAudio();
        closeSocket();
        void loadTranscripts();
      } else if (message.type === "save_error") {
        setIsProcessing(false);
        setError(
          "The transcript is ready, but it could not be saved. Retry the save below.",
        );
        setStatus("save-error");
        void releaseAudio();
      } else if (message.type === "error") {
        setIsProcessing(false);
        setError(
          message.message ?? "The transcription session ran into a problem.",
        );
        setStatus("idle");
        void releaseAudio();
        closeSocket();
      }
    },
    [closeSocket, confirmed, loadTranscripts, releaseAudio],
  );

  const startRecording = useCallback(async () => {
    setError(null);
    setSavedNotice(null);
    setConfirmed("");
    setPartial("");
    setIsProcessing(false);
    setLanguage(null);
    setElapsed(0);
    setInputRms(0);
    setCaptureRms(0);
    setHasMicSignal(false);
    setFrequencyBars(WAVEFORM_BARS.map(() => 0));
    inputRmsRef.current = 0;
    captureRmsRef.current = 0;
    lastInputSignalAtRef.current = 0;
    setStatus("connecting");
    let socket: WebSocket | null = null;
    try {
      // This first request establishes the signed session cookie required by the WebSocket.
      const sessionResponse = await apiFetch("/api/transcripts");
      if (!sessionResponse.ok)
        throw new Error("Could not start a browser session with the API.");
      const readinessResponse = await apiFetch("/api/health/ready");
      if (!readinessResponse.ok) {
        const readiness = (await readinessResponse.json()) as {
          detail?: string;
        };
        throw new Error(
          readiness.detail ??
            "The local transcription service is not ready yet.",
        );
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "This browser cannot access a microphone. Use a supported browser on HTTPS or localhost.",
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: { ideal: 1 },
          ...(selectedDeviceId
            ? { deviceId: { exact: selectedDeviceId } }
            : {}),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;
      const activeTrack = stream.getAudioTracks()[0];
      const activeDeviceId = activeTrack?.getSettings().deviceId;
      if (activeDeviceId) setSelectedDeviceId(activeDeviceId);
      void navigator.mediaDevices.enumerateDevices().then((devices) => {
        setAudioInputs(
          devices.filter((device) => device.kind === "audioinput"),
        );
      });
      const context = new AudioContext({
        sampleRate: 16_000,
        latencyHint: "interactive",
      });
      contextRef.current = context;
      await context.audioWorklet.addModule("/pcm-worklet.js");
      const source = context.createMediaStreamSource(stream);
      sourceRef.current = source;
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      analyserRef.current = analyser;
      const worklet = new AudioWorkletNode(context, "pcm-capture", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      workletRef.current = worklet;

      socket = new WebSocket(websocketUrl("/ws/transcribe"));
      socket.binaryType = "arraybuffer";
      socket.onmessage = handleSocketMessage;
      socket.onerror = () =>
        setError("The connection to the transcription service failed.");
      socket.onclose = () => {
        if (socketRef.current === socket) {
          socketRef.current = null;
          setIsProcessing(false);
          setError("The connection closed before the transcript was saved.");
          setStatus("idle");
          void releaseAudio();
        }
      };
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(
          () => reject(new Error("The transcription service did not respond.")),
          10_000,
        );
        socket?.addEventListener(
          "open",
          () => {
            window.clearTimeout(timeout);
            resolve();
          },
          { once: true },
        );
        socket?.addEventListener(
          "error",
          () => {
            window.clearTimeout(timeout);
            reject(
              new Error("Could not connect to the transcription service."),
            );
          },
          { once: true },
        );
      });
      socketRef.current = socket;
      socket.send(
        JSON.stringify({
          type: "start",
          recording_session_id: crypto.randomUUID(),
        }),
      );

      worklet.port.onmessage = (
        event: MessageEvent<{
          type?: string;
          pcm?: ArrayBuffer;
          inputRms?: number;
          outputRms?: number;
        }>,
      ) => {
        if (event.data.type === "flushed") {
          flushResolverRef.current?.();
          flushResolverRef.current = null;
          return;
        }
        if (event.data.type === "level") {
          const newInputRms = event.data.inputRms ?? 0;
          const newCaptureRms = event.data.outputRms ?? 0;
          inputRmsRef.current = newInputRms;
          captureRmsRef.current = newCaptureRms;
          const now = performance.now();
          if (newInputRms > 0.002) {
            lastInputSignalAtRef.current = now;
            setHasMicSignal(true);
          } else if (now - lastInputSignalAtRef.current > 450) {
            setHasMicSignal(false);
          }
          setInputRms(newInputRms);
          setCaptureRms(newCaptureRms);
          return;
        }
        if (event.data.pcm && socket?.readyState === WebSocket.OPEN) {
          if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
            setError(
              "Your connection is falling behind. Stop and try a shorter recording.",
            );
            return;
          }
          socket.send(event.data.pcm);
        }
      };
      source.connect(analyser);
      analyser.connect(worklet);
      worklet.connect(context.destination);
      await context.resume();
      recordingStartedAtRef.current = Date.now();
      setStatus("recording");
    } catch (cause) {
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
      socketRef.current = null;
      await releaseAudio();
      setStatus("idle");
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not start microphone recording.",
      );
    }
  }, [handleSocketMessage, releaseAudio, selectedDeviceId]);

  const flushAndStop = useCallback(async () => {
    setStatus("saving");
    const worklet = workletRef.current;
    if (worklet) {
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(() => {
          flushResolverRef.current = null;
          resolve();
        }, 500);
        flushResolverRef.current = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        worklet.port.postMessage({ type: "flush" });
      });
    }
    await releaseAudio();
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setStatus("idle");
      setError("The connection closed before the transcript could be saved.");
      return;
    }
    socket.send(JSON.stringify({ type: "stop" }));
    setStatus("saving");
  }, [releaseAudio]);

  const retrySave = useCallback(() => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError(
        "The save connection has expired. The transcript is still visible above; copy it before leaving.",
      );
      setStatus("idle");
      return;
    }
    setError(null);
    setStatus("saving");
    socket.send(JSON.stringify({ type: "stop" }));
  }, []);

  const openTranscript = (transcript: Transcript) => {
    setSelectedId(transcript.id);
    setDraft(transcript.text);
    setIsDirty(false);
    setSavedNotice(null);
  };

  const saveEdit = async () => {
    if (!selectedTranscript) return;
    setBusyAction(true);
    setError(null);
    try {
      const response = await apiFetch(
        `/api/transcripts/${selectedTranscript.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ text: draft.trim() }),
        },
      );
      if (!response.ok) throw new Error("Could not update this transcript.");
      const updated = (await response.json()) as Transcript;
      setTranscripts((items) =>
        items.map((item) => (item.id === updated.id ? updated : item)),
      );
      setIsDirty(false);
      setSavedNotice("Changes saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save changes.",
      );
    } finally {
      setBusyAction(false);
    }
  };

  const deleteTranscript = async () => {
    if (!selectedTranscript) return;
    if (!window.confirm("Delete this transcript? This cannot be undone."))
      return;
    setBusyAction(true);
    setError(null);
    try {
      const response = await apiFetch(
        `/api/transcripts/${selectedTranscript.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) throw new Error("Could not delete this transcript.");
      setTranscripts((items) =>
        items.filter((item) => item.id !== selectedTranscript.id),
      );
      setSelectedId(null);
      setIsDirty(false);
      setSavedNotice("Transcript deleted.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not delete this transcript.",
      );
    } finally {
      setBusyAction(false);
    }
  };

  const recording = status === "recording";
  const busy = status === "connecting" || status === "saving" || busyAction;
  const liveText = [confirmed, partial].filter(Boolean).join(" ");

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Vaani home">
          <span className="brand-mark">
            <Icon name="wave" size={20} />
          </span>
          <span>
            vaani<span className="brand-period">.</span>
          </span>
        </a>
        <div className="topbar-right">
          <span className="privacy-note">
            <span className="privacy-dot" /> Audio saved with your transcript
          </span>
          <span
            className="avatar"
            role="img"
            aria-label={`Signed in as ${userId}`}
            title={userId}
          >
            {userId.slice(0, 1).toUpperCase()}
          </span>
          <span className="user-id">{userId}</span>
          <button
            type="button"
            className="logout-button"
            onClick={() => void onLogout()}
            disabled={recording || busy}
          >
            Sign out
          </button>
        </div>
      </header>

      <section className="page-heading" id="top">
        <div>
          <p className="eyebrow">YOUR VOICE, IN WRITING</p>
          <h1>Speech to text</h1>
          <p className="heading-copy">
            Speak naturally in Hindi, English, or both. Your words appear as you
            talk.
          </p>
        </div>
        <div className="language-chip">
          <span className="language-dot" /> Hindi + English
        </div>
      </section>

      <div className="workspace-grid">
        <section className="main-column" aria-label="Live transcription">
          <div className={`recorder-card ${recording ? "is-recording" : ""}`}>
            <div className="recorder-topline">
              <div className="live-label">
                <span className={`live-dot ${recording ? "pulse" : ""}`} />
                {recording
                  ? "LISTENING NOW"
                  : status === "saving"
                    ? "SAVING TRANSCRIPT"
                    : "LIVE TRANSCRIPTION"}
              </div>
              <span className="privacy-lock">
                <span aria-hidden="true">◈</span> Private session
              </span>
            </div>
            <div
              className={`waveform ${hasMicSignal ? "waveform-active" : "waveform-no-signal"}`}
              aria-hidden="true"
            >
              {WAVEFORM_BARS.map((bar, index) => (
                <span
                  key={bar.key}
                  style={
                    {
                      "--bar": `${Math.max(7, Math.round(frequencyBars[index] * 58))}px`,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>
            <div
              className="transcript-area"
              aria-live="polite"
              aria-atomic="false"
            >
              {liveText ? (
                <div className="transcript-content">
                  <p className="transcript-content-label">CURRENT TRANSCRIPT</p>
                  <p className="live-copy">
                    <span>{confirmed}</span>
                    {partial && (
                      <span className="partial-copy">
                        {confirmed ? " " : ""}
                        {partial}
                      </span>
                    )}
                  </p>
                </div>
              ) : (
                <div className="empty-transcript">
                  <span className="empty-icon">
                    <Icon name="wave" size={22} />
                  </span>
                  <p>
                    {recording
                      ? "Listening for your words…"
                      : "Your live transcript will appear here"}
                  </p>
                  <span className="empty-transcript-hint">
                    {isProcessing
                      ? "We are processing your latest audio"
                      : recording
                        ? "Try speaking a sentence in Hindi and English"
                        : "Press start and speak at your own pace"}
                  </span>
                </div>
              )}
              <div
                className={`transcription-status ${isProcessing || status === "saving" ? "is-processing" : ""}`}
                role="status"
                aria-live="polite"
              >
                <span className="processing-spinner" aria-hidden="true" />
                <span>
                  {status === "saving"
                    ? "Finalizing your full transcript…"
                    : isProcessing
                      ? "Processing recent audio…"
                      : recording
                        ? "Listening for your next words"
                        : "Ready to transcribe when you are"}
                </span>
              </div>
            </div>
            <div className="recorder-footer">
              <div className="recording-meta">
                <span
                  className={`recording-indicator ${recording ? "on" : ""}`}
                />
                <span>
                  {recording
                    ? "Recording"
                    : status === "connecting"
                      ? "Connecting"
                      : status === "saving"
                        ? "Finalizing"
                        : "Ready"}
                </span>
                {recording && (
                  <span className="timer">{formatDuration(elapsed)}</span>
                )}
                {recording && (
                  <span
                    className={`mic-meter ${hasMicSignal ? "has-signal" : ""}`}
                    role="status"
                    aria-label={`Microphone input ${Math.round(inputRms * 100)} percent`}
                    title={
                      !hasMicSignal
                        ? "No microphone signal detected. Check your selected input device."
                        : captureRms <= 0.0005
                          ? "Microphone has sound, but captured audio is silent."
                          : "Microphone input detected"
                    }
                  >
                    <span
                      className="mic-meter-fill"
                      style={
                        {
                          "--meter-level": `${Math.min(100, inputRms * 2000)}%`,
                        } as React.CSSProperties
                      }
                    />
                    <span className="mic-meter-label">
                      {!hasMicSignal
                        ? "No mic input"
                        : captureRms <= 0.0005
                          ? "Capture silent"
                          : "Mic active"}
                    </span>
                  </span>
                )}
                {language && (
                  <span className="detected-language">
                    {language.toUpperCase()}
                  </span>
                )}
                {!recording && audioInputs.length > 0 && (
                  <label className="mic-select">
                    <span>Microphone</span>
                    <select
                      value={selectedDeviceId}
                      onChange={(event) =>
                        setSelectedDeviceId(event.target.value)
                      }
                      disabled={busy}
                    >
                      <option value="">System default</option>
                      {audioInputs.map((device, index) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label || `Microphone ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {recording ? (
                <button
                  type="button"
                  className="button button-stop"
                  onClick={() => void flushAndStop()}
                >
                  <Icon name="stop" /> Stop recording
                </button>
              ) : status === "save-error" ? (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={retrySave}
                >
                  <Icon name="refresh" /> Retry save
                </button>
              ) : (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => void startRecording()}
                  disabled={busy || status === "loading"}
                >
                  <Icon name="mic" />{" "}
                  {status === "connecting"
                    ? "Connecting…"
                    : status === "saving"
                      ? "Saving…"
                      : "Start speaking"}
                </button>
              )}
            </div>
          </div>

          <div className="hint-row">
            <span className="hint-icon">i</span>
            <p>
              Speak clearly and naturally. You can mix languages in the same
              sentence.
            </p>
            <span className="sample-phrase">“आज मेरी team की meeting है”</span>
          </div>

          {(error || savedNotice) && (
            <div
              className={`notice ${error ? "notice-error" : "notice-success"}`}
              role={error ? "alert" : "status"}
            >
              <span>{error ?? savedNotice}</span>
              {status === "save-error" && (
                <button
                  type="button"
                  className="text-button"
                  onClick={retrySave}
                >
                  Try again
                </button>
              )}
            </div>
          )}

          <section className="history-section" aria-label="Transcript history">
            <div className="section-heading">
              <div>
                <p className="eyebrow">YOUR LIBRARY</p>
                <h2>
                  Recent transcripts{" "}
                  <span className="count-badge">{transcripts.length}</span>
                </h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Refresh history"
                onClick={() => void loadTranscripts()}
                disabled={busy}
              >
                <Icon name="refresh" />
              </button>
            </div>
            {historyError ? (
              <div className="history-empty">
                <p>{historyError}</p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => void loadTranscripts()}
                >
                  Try again
                </button>
              </div>
            ) : status === "loading" ? (
              <div className="history-empty">Loading your history…</div>
            ) : transcripts.length === 0 ? (
              <div className="history-empty">
                <span className="empty-icon small">
                  <Icon name="wave" size={18} />
                </span>
                <p>No transcripts yet</p>
                <span>When you finish a recording, it will show up here.</span>
              </div>
            ) : (
              <div className="transcript-list">
                {transcripts.map((transcript, index) => (
                  <button
                    type="button"
                    className={`transcript-row ${selectedId === transcript.id ? "selected" : ""}`}
                    key={transcript.id}
                    onClick={() => openTranscript(transcript)}
                  >
                    <span className="row-index">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="row-content">
                      <span className="row-preview">
                        {transcript.text || "No speech detected"}
                      </span>
                      <span className="row-date">
                        {new Date(transcript.created_at).toLocaleString([], {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </span>
                    </span>
                    <Icon name="arrow" size={17} />
                  </button>
                ))}
              </div>
            )}
          </section>
        </section>

        <aside className="side-column">
          {selectedTranscript ? (
            <section className="detail-card" ref={detailCardRef}>
              <div className="detail-heading">
                <div>
                  <p className="eyebrow">TRANSCRIPT DETAILS</p>
                  <h2>Transcript and audio</h2>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Close transcript details"
                  onClick={() => {
                    setSelectedId(null);
                    setIsDirty(false);
                    setError(null);
                  }}
                >
                  <Icon name="close" />
                </button>
              </div>
              <p className="detail-date">
                Created{" "}
                {new Date(selectedTranscript.created_at).toLocaleString([], {
                  dateStyle: "full",
                  timeStyle: "short",
                })}
              </p>
              <div className="recording-playback">
                {audioUrl ? (
                  // biome-ignore lint/a11y/useMediaCaption: The saved transcript is displayed immediately below the player.
                  <audio controls preload="metadata" src={audioUrl}>
                    Your browser does not support audio playback.
                  </audio>
                ) : audioError ? (
                  <p role="status">{audioError}</p>
                ) : selectedTranscript.audio_available ? (
                  <p role="status">Loading recording…</p>
                ) : (
                  <p role="status">
                    No saved audio is available for this recording.
                  </p>
                )}
              </div>
              <p className="eyebrow transcript-label">TRANSCRIPT TEXT</p>
              <label className="visually-hidden" htmlFor="transcript-edit">
                Transcript text
              </label>
              <textarea
                id="transcript-edit"
                className="transcript-editor"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setIsDirty(true);
                }}
                rows={12}
              />
              <div className="detail-actions">
                <button
                  type="button"
                  className="button button-primary button-full"
                  onClick={() => void saveEdit()}
                  disabled={busyAction || !isDirty || !draft.trim()}
                >
                  <Icon name="edit" /> {busyAction ? "Saving…" : "Save changes"}
                </button>
                <button
                  type="button"
                  className="button button-danger button-full"
                  onClick={() => void deleteTranscript()}
                  disabled={busyAction}
                >
                  <Icon name="trash" /> Delete transcript
                </button>
              </div>
            </section>
          ) : (
            <>
              <section className="side-card how-card">
                <div className="side-card-icon">
                  <Icon name="wave" size={20} />
                </div>
                <p className="eyebrow">A LITTLE GUIDE</p>
                <h2>Speak your way</h2>
                <p>
                  Use Hindi, English, or switch between them. Vaani follows
                  along and saves the recording with its transcript.
                </p>
                <div className="guide-divider" />
                <div className="guide-step">
                  <span>01</span>
                  <p>Allow microphone access</p>
                </div>
                <div className="guide-step">
                  <span>02</span>
                  <p>Speak naturally, in any mix</p>
                </div>
                <div className="guide-step">
                  <span>03</span>
                  <p>Stop to save your transcript</p>
                </div>
              </section>
              <section className="side-card security-card">
                <div className="security-icon">
                  <span>✓</span>
                </div>
                <div>
                  <h3>Your words stay yours</h3>
                  <p>
                    History and recordings are private to this browser session.
                  </p>
                </div>
              </section>
              <div className="side-footer">
                <span>VAANI</span>
                <span>Made for natural conversation</span>
              </div>
            </>
          )}
        </aside>
      </div>
      <footer className="mobile-footer">
        Your words stay yours · Audio is saved with your transcript
      </footer>
    </main>
  );
}
