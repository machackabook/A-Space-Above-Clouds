import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';

export interface TetherCliLogEntry {
  id: string;
  timestamp: string;
  channel: 'adb' | 'logcat' | 'telemetry' | 'dlp' | 'system' | 'input';
  level: 'info' | 'ok' | 'warn' | 'err';
  text: string;
}

export interface TetherTelemetrySnapshot {
  timestamp: string;
  cpuPercent: number;
  ramUsedMb: number;
  ramTotalMb: number;
  batteryPercent: number;
  tempCelsius: number;
  adbLatencyMs: number;
  wifiRssiDbm: number;
  wifiLinkMbps: number;
}

export interface TetheredSessionState {
  deviceUuid: string;
  deviceLabel: string;
  platform: 'android' | 'chromeos' | 'linux' | 'macos' | 'ios';
  transport: 'usb' | 'wireless';
  endpoint: string;
  active: boolean;
  startedAt: string;
  lastEventAt: string;
  screenWidth: number;
  screenHeight: number;
  frameSequence: number;
  latestFrameDataUrl: string | null;
  latestFrameAt: string | null;
  frameSource: 'wifi_adb_relay' | 'browser_capture' | 'telemetry_canvas';
  wifiRssiDbm: number;
  wifiLinkMbps: number;
  lastScreenAction: string;
  latestMetric: TetherTelemetrySnapshot | null;
  logs: TetherCliLogEntry[];
  relayToken: string | null;
  companionScripts: {
    posixSh: string;
    powershellPs1: string;
  } | null;
}

export type TetherDockMode = 'hidden' | 'bar' | 'expanded';

interface TetheredAdbContextValue {
  session: TetheredSessionState | null;
  streamConnected: boolean;
  isBusy: boolean;
  error: string | null;
  dockMode: TetherDockMode;
  keepPersistentDock: boolean;
  liveVideoStream: MediaStream | null;
  setDockMode: (mode: TetherDockMode) => void;
  setKeepPersistentDock: (keep: boolean) => void;
  clearError: () => void;
  startTether: (deviceUuid: string, authUser: User) => Promise<void>;
  stopTether: (authUser: User) => Promise<void>;
  sendCommand: (command: string, authUser: User) => Promise<void>;
  attachDisplayCapture: (authUser: User) => Promise<void>;
  detachDisplayCapture: () => void;
  pushVideoFrameSnapshot: (videoEl: HTMLVideoElement, authUser: User) => Promise<void>;
}

const TetheredAdbContext = createContext<TetheredAdbContextValue | null>(null);

export const TetheredAdbProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<TetheredSessionState | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dockMode, setDockMode] = useState<TetherDockMode>('bar');
  const [keepPersistentDock, setKeepPersistentDock] = useState(true);
  const [liveVideoStream, setLiveVideoStream] = useState<MediaStream | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);

  const closeEventSource = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setStreamConnected(false);
  }, []);

  const detachDisplayCapture = useCallback(() => {
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach((t) => t.stop());
      videoStreamRef.current = null;
    }
    setLiveVideoStream(null);
  }, []);

  const connectSseStream = useCallback(
    (deviceUuid: string, relayToken: string) => {
      closeEventSource();
      const url = `/api/enclave/devices/${encodeURIComponent(deviceUuid)}/tether/stream?relayToken=${encodeURIComponent(relayToken)}`;
      const es = new EventSource(url);
      eventSourceRef.current = es;

      es.onopen = () => {
        setStreamConnected(true);
      };

      es.addEventListener('snapshot', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as TetheredSessionState;
          setSession(data);
          setStreamConnected(true);
        } catch {
          // ignore malformed payload
        }
      });

      es.addEventListener('log', (ev) => {
        try {
          const entry = JSON.parse((ev as MessageEvent).data) as TetherCliLogEntry;
          setSession((prev) => {
            if (!prev) return prev;
            if (prev.logs.some((l) => l.id === entry.id)) return prev;
            return {
              ...prev,
              lastEventAt: entry.timestamp,
              logs: [...prev.logs.slice(-199), entry],
            };
          });
        } catch {
          // ignore
        }
      });

      es.addEventListener('telemetry', (ev) => {
        try {
          const tick = JSON.parse((ev as MessageEvent).data) as TetherTelemetrySnapshot;
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  lastEventAt: tick.timestamp,
                  wifiRssiDbm: tick.wifiRssiDbm,
                  wifiLinkMbps: tick.wifiLinkMbps,
                  latestMetric: tick,
                }
              : prev
          );
        } catch {
          // ignore
        }
      });

      es.addEventListener('frame', (ev) => {
        try {
          const frame = JSON.parse((ev as MessageEvent).data) as {
            frameSequence: number;
            latestFrameDataUrl: string;
            latestFrameAt: string;
            frameSource: TetheredSessionState['frameSource'];
            screenWidth: number;
            screenHeight: number;
          };
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  frameSequence: frame.frameSequence,
                  latestFrameDataUrl: frame.latestFrameDataUrl,
                  latestFrameAt: frame.latestFrameAt,
                  frameSource: frame.frameSource,
                  screenWidth: frame.screenWidth,
                  screenHeight: frame.screenHeight,
                }
              : prev
          );
        } catch {
          // ignore
        }
      });

      es.addEventListener('input', (ev) => {
        try {
          const input = JSON.parse((ev as MessageEvent).data) as {
            type: string;
            x?: number;
            y?: number;
            key?: string;
          };
          const desc =
            input.type === 'tap'
              ? `Tap (${input.x}, ${input.y})`
              : input.type === 'keyevent'
              ? `Key ${input.key}`
              : 'Remote swipe';
          setSession((prev) => (prev ? { ...prev, lastScreenAction: desc } : prev));
        } catch {
          // ignore
        }
      });

      es.addEventListener('clear', () => {
        setSession((prev) => (prev ? { ...prev, logs: [] } : prev));
      });

      es.addEventListener('status', (ev) => {
        try {
          const st = JSON.parse((ev as MessageEvent).data) as { active: boolean };
          if (!st.active) {
            setSession((prev) => (prev ? { ...prev, active: false } : prev));
            closeEventSource();
          }
        } catch {
          // ignore
        }
      });

      es.onerror = () => {
        setStreamConnected(false);
      };
    },
    [closeEventSource]
  );

  // Clean up on root unmount
  useEffect(() => {
    return () => {
      closeEventSource();
      detachDisplayCapture();
    };
  }, [closeEventSource, detachDisplayCapture]);

  const startTether = useCallback(
    async (deviceUuid: string, authUser: User) => {
      setIsBusy(true);
      setError(null);
      try {
        const idToken = await authUser.getIdToken();
        const res = await fetch(`/api/enclave/devices/${encodeURIComponent(deviceUuid)}/tether/start`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
        });
        const data = (await res.json()) as { tether?: TetheredSessionState; error?: string };
        if (!res.ok || !data.tether) {
          throw new Error(data.error || `Tether start failed (${res.status}).`);
        }
        setSession(data.tether);
        if (data.tether.relayToken) {
          connectSseStream(data.tether.deviceUuid, data.tether.relayToken);
        }
        setDockMode('expanded');
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsBusy(false);
      }
    },
    [connectSseStream]
  );

  const stopTether = useCallback(
    async (authUser: User) => {
      if (!session) return;
      setIsBusy(true);
      setError(null);
      try {
        const idToken = await authUser.getIdToken();
        await fetch(`/api/enclave/devices/${encodeURIComponent(session.deviceUuid)}/tether/stop`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        closeEventSource();
        detachDisplayCapture();
        setSession((prev) => (prev ? { ...prev, active: false } : null));
        setDockMode('hidden');
        setIsBusy(false);
      }
    },
    [session, closeEventSource, detachDisplayCapture]
  );

  const sendCommand = useCallback(
    async (command: string, authUser: User) => {
      if (!session?.active) return;
      const trimmed = command.trim();
      if (!trimmed) return;
      setError(null);
      try {
        const idToken = await authUser.getIdToken();
        const res = await fetch(
          `/api/enclave/devices/${encodeURIComponent(session.deviceUuid)}/tether/command`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${idToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ command: trimmed }),
          }
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Command failed (${res.status}).`);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [session]
  );

  const pushVideoFrameSnapshot = useCallback(
    async (videoEl: HTMLVideoElement, authUser: User) => {
      if (!session?.active || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return;
      const targetW = Math.min(720, videoEl.videoWidth);
      const targetH = Math.round((videoEl.videoHeight / videoEl.videoWidth) * targetW);
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(videoEl, 0, 0, targetW, targetH);
      const frameDataUrl = canvas.toDataURL('image/jpeg', 0.78);

      const idToken = await authUser.getIdToken();
      await fetch(`/api/enclave/devices/${encodeURIComponent(session.deviceUuid)}/tether/frame`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          frameDataUrl,
          frameSource: 'browser_capture',
          width: videoEl.videoWidth,
          height: videoEl.videoHeight,
        }),
      });
    },
    [session]
  );

  const attachDisplayCapture = useCallback(
    async (authUser: User) => {
      setError(null);
      if (!navigator.mediaDevices?.getDisplayMedia) {
        setError(
          'Screen window capture is unavailable in this browser. Use the Wi-Fi ADB Relay Script below to stream device frames.'
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30, max: 60 } },
          audio: false,
        });
        detachDisplayCapture();
        videoStreamRef.current = stream;
        setLiveVideoStream(stream);

        const [track] = stream.getVideoTracks();
        if (track) {
          track.onended = () => {
            videoStreamRef.current = null;
            setLiveVideoStream(null);
          };
        }

        if (session?.active) {
          await sendCommand('adb shell screencap', authUser);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes('cancel') && !msg.toLowerCase().includes('denied')) {
          setError(`Window capture failed: ${msg}`);
        }
      }
    },
    [detachDisplayCapture, sendCommand, session?.active]
  );

  return (
    <TetheredAdbContext.Provider
      value={{
        session,
        streamConnected,
        isBusy,
        error,
        dockMode,
        keepPersistentDock,
        liveVideoStream,
        setDockMode,
        setKeepPersistentDock,
        clearError: () => setError(null),
        startTether,
        stopTether,
        sendCommand,
        attachDisplayCapture,
        detachDisplayCapture,
        pushVideoFrameSnapshot,
      }}
    >
      {children}
    </TetheredAdbContext.Provider>
  );
};

export function useTetheredAdb(): TetheredAdbContextValue {
  const ctx = useContext(TetheredAdbContext);
  if (!ctx) {
    throw new Error('useTetheredAdb must be used inside TetheredAdbProvider');
  }
  return ctx;
}
