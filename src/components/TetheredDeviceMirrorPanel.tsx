import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Home,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  Power,
  RotateCcw,
  Send,
  Smartphone,
  Square,
  Terminal,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import {
  TetherCliLogEntry,
  useTetheredAdb,
} from '../utils/tetheredAdbContext';

export interface TetherDeviceOption {
  uuid: string;
  deviceLabel: string;
  platform: 'android' | 'chromeos' | 'linux' | 'macos' | 'ios';
  transport: 'usb' | 'wireless';
  lanHost: string;
  adbPort: number;
  status: 'pending_consent' | 'approved' | 'revoked';
}

interface TetheredDeviceMirrorPanelProps {
  authUser: User;
  devices: TetherDeviceOption[];
  selectedDeviceUuid: string;
  onSelectDeviceUuid: (uuid: string) => void;
}

type LogChannelFilter = 'all' | 'adb' | 'logcat' | 'telemetry' | 'dlp';

const QUICK_COMMANDS = [
  { label: 'Wi-Fi Status', cmd: 'wifi status' },
  { label: 'Battery', cmd: 'adb shell dumpsys battery' },
  { label: 'Screen Size', cmd: 'adb shell wm size' },
  { label: 'Storage', cmd: 'adb shell df -h' },
  { label: 'Packages', cmd: 'adb shell pm list packages' },
  { label: 'Logcat', cmd: 'adb logcat -d' },
  { label: 'Screencap', cmd: 'adb shell screencap' },
];

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Shared Interactive Device Screen Viewport (used in both Full Studio View & Persistent Floating Dock).
 */
const DeviceScreenViewport: React.FC<{
  authUser: User;
  compact?: boolean;
}> = ({ authUser, compact = false }) => {
  const {
    session,
    liveVideoStream,
    sendCommand,
    pushVideoFrameSnapshot,
  } = useTetheredAdb();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [tapIndicator, setTapIndicator] = useState<{ xPct: number; yPct: number; id: number } | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (liveVideoStream) {
      el.srcObject = liveVideoStream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [liveVideoStream]);

  // Periodically snapshot live mirrored video frame to the backend tether so it persists across reloads
  useEffect(() => {
    if (!liveVideoStream || !session?.active) return;
    const timer = window.setInterval(() => {
      if (videoRef.current && videoRef.current.videoWidth > 0) {
        void pushVideoFrameSnapshot(videoRef.current, authUser);
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [liveVideoStream, session?.active, pushVideoFrameSnapshot, authUser]);

  if (!session) return null;

  const handleViewportClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!session.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const devX = Math.round(relX * session.screenWidth);
    const devY = Math.round(relY * session.screenHeight);
    setTapIndicator({ xPct: relX * 100, yPct: relY * 100, id: Date.now() });
    window.setTimeout(() => setTapIndicator(null), 650);
    void sendCommand(`adb shell input tap ${devX} ${devY}`, authUser);
  };

  return (
    <div className="flex flex-col items-center">
      {/* Hardware Device Bezel */}
      <div
        className={`bg-slate-950 border border-slate-800 rounded-[24px] p-2 shadow-sm select-none ${
          compact ? 'w-[180px]' : 'w-[260px]'
        }`}
      >
        {/* Top speaker bar */}
        <div className="flex items-center justify-center pb-1.5">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        {/* Interactive Screen Canvas */}
        <div
          onClick={handleViewportClick}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              void sendCommand('adb shell input keyevent HOME', authUser);
            }
          }}
          title="Click anywhere on the device screen to send remote ADB tap coordinates"
          className={`relative w-full overflow-hidden rounded-[16px] bg-slate-900 border border-slate-800 cursor-crosshair ${
            compact ? 'aspect-[9/17]' : 'aspect-[9/18.5]'
          }`}
        >
          {liveVideoStream ? (
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-contain bg-black"
            />
          ) : session.latestFrameDataUrl ? (
            <img
              src={session.latestFrameDataUrl}
              alt={`${session.deviceLabel} live screen`}
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <div className="w-full h-full p-3.5 flex flex-col justify-between bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 text-slate-100">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                <span>{session.transport === 'wireless' ? 'WI-FI ADB' : 'USB ADB'}</span>
                <span>{session.latestMetric?.batteryPercent ?? 84}%</span>
              </div>

              <div className="space-y-2.5 text-center my-auto">
                <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto">
                  <Smartphone className="w-5 h-5 text-teal-400" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-white truncate">
                    {session.deviceLabel}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                    {session.endpoint}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1 text-left font-mono text-[10px] tabular-nums">
                  <div className="bg-slate-800/80 border border-slate-700/80 rounded px-2 py-1.5">
                    <div className="text-slate-400">RSSI</div>
                    <div className="text-slate-100">{session.wifiRssiDbm} dBm</div>
                  </div>
                  <div className="bg-slate-800/80 border border-slate-700/80 rounded px-2 py-1.5">
                    <div className="text-slate-400">Link</div>
                    <div className="text-slate-100">{session.wifiLinkMbps} Mbps</div>
                  </div>
                  <div className="bg-slate-800/80 border border-slate-700/80 rounded px-2 py-1.5">
                    <div className="text-slate-400">CPU</div>
                    <div className="text-slate-100">{session.latestMetric?.cpuPercent ?? 19.4}%</div>
                  </div>
                  <div className="bg-slate-800/80 border border-slate-700/80 rounded px-2 py-1.5">
                    <div className="text-slate-400">RTT</div>
                    <div className="text-slate-100">{session.latestMetric?.adbLatencyMs ?? 11.2} ms</div>
                  </div>
                </div>

                {!compact && (
                  <p className="text-[10px] text-slate-400 leading-relaxed pt-1">
                    Tap screen to send ADB coordinates, attach a live device window, or run the Wi-Fi relay script to stream real frames.
                  </p>
                )}
              </div>

              <div className="text-[10px] font-mono text-teal-300 truncate text-center border-t border-slate-800 pt-2">
                {session.lastScreenAction}
              </div>
            </div>
          )}

          {/* Tap ripple indicator */}
          {tapIndicator && (
            <span
              key={tapIndicator.id}
              style={{ left: `${tapIndicator.xPct}%`, top: `${tapIndicator.yPct}%` }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 border-teal-400 bg-teal-400/20"
            />
          )}
        </div>

        {/* Hardware Navigation Controls */}
        <div className="mt-2 flex items-center justify-around text-slate-300">
          <button
            type="button"
            title="Back (KEYCODE_BACK)"
            onClick={() => void sendCommand('adb shell input keyevent BACK', authUser)}
            className="p-1.5 hover:text-white rounded cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Home (KEYCODE_HOME)"
            onClick={() => void sendCommand('adb shell input keyevent HOME', authUser)}
            className="p-1.5 hover:text-white rounded cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Recents (KEYCODE_APP_SWITCH)"
            onClick={() => void sendCommand('adb shell input keyevent APP_SWITCH', authUser)}
            className="p-1.5 hover:text-white rounded cursor-pointer"
          >
            <Square className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Trigger Screencap"
            onClick={() => {
              if (videoRef.current && videoRef.current.videoWidth > 0) {
                void pushVideoFrameSnapshot(videoRef.current, authUser);
              }
              void sendCommand('adb shell screencap', authUser);
            }}
            className="p-1.5 hover:text-white rounded cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Power (KEYCODE_POWER)"
            onClick={() => void sendCommand('adb shell input keyevent POWER', authUser)}
            className="p-1.5 hover:text-white rounded cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Full Workspace Panel rendered inside EnclaveDeviceDriveView ("Live Screen & Wi-Fi CLI" tab).
 */
export const TetheredDeviceMirrorPanel: React.FC<TetheredDeviceMirrorPanelProps> = ({
  authUser,
  devices,
  selectedDeviceUuid,
  onSelectDeviceUuid,
}) => {
  const {
    session,
    streamConnected,
    isBusy,
    error,
    keepPersistentDock,
    liveVideoStream,
    setKeepPersistentDock,
    clearError,
    startTether,
    stopTether,
    sendCommand,
    attachDisplayCapture,
    detachDisplayCapture,
  } = useTetheredAdb();

  const [cliInput, setCliInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [filter, setFilter] = useState<LogChannelFilter>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const [showRelayScripts, setShowRelayScripts] = useState(false);
  const [copiedNote, setCopiedNote] = useState<string | null>(null);

  const logsEndRef = useRef<HTMLDivElement | null>(null);

  const approvedDevices = useMemo(
    () => devices.filter((d) => d.status === 'approved'),
    [devices]
  );

  const targetDeviceUuid =
    selectedDeviceUuid && approvedDevices.some((d) => d.uuid === selectedDeviceUuid)
      ? selectedDeviceUuid
      : approvedDevices[0]?.uuid || '';

  const filteredLogs = useMemo(() => {
    const all = session?.logs ?? [];
    if (filter === 'all') return all;
    return all.filter((entry) => entry.channel === filter);
  }, [session?.logs, filter]);

  useEffect(() => {
    if (autoScroll) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [filteredLogs.length, autoScroll]);

  const handleSubmitCli = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = cliInput.trim();
    if (!raw || !session?.active) return;
    setCmdHistory((prev) => [raw, ...prev.slice(0, 30)]);
    setHistoryIdx(-1);
    setCliInput('');
    await sendCommand(raw, authUser);
  };

  const handleCopyScript = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedNote(`${label} copied`);
      window.setTimeout(() => setCopiedNote(null), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-5">
      {/* Control Header Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">
              Wi-Fi ADB Screen Mirror & Persistent Backend CLI
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>
                {session?.active
                  ? `Tethered to ${session.deviceLabel} (${session.endpoint})`
                  : 'Select an approved ADB device to start a persistent Wi-Fi tether'}
              </span>
              {session?.active && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    {streamConnected ? 'SSE Stream Connected' : 'Reconnecting'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {session.wifiRssiDbm} dBm / {session.wifiLinkMbps} Mbps
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={targetDeviceUuid}
              onChange={(e) => onSelectDeviceUuid(e.target.value)}
              aria-label="Select approved ADB device"
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            >
              {approvedDevices.length === 0 && (
                <option value="">No approved devices</option>
              )}
              {approvedDevices.map((d) => (
                <option key={d.uuid} value={d.uuid}>
                  {d.deviceLabel} ({d.transport === 'wireless' ? `${d.lanHost}:${d.adbPort}` : 'USB'})
                </option>
              ))}
            </select>

            {!session?.active ? (
              <button
                type="button"
                disabled={!targetDeviceUuid || isBusy}
                onClick={() => void startTether(targetDeviceUuid, authUser)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <Wifi className="w-3.5 h-3.5" />
                {isBusy ? 'Connecting...' : 'Start Persistent Tether'}
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void stopTether(authUser)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-3 h-3" />
                Disconnect Tether
              </button>
            )}
          </div>
        </div>

        {/* Persistence toggle & error banner */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={keepPersistentDock}
              onChange={(e) => setKeepPersistentDock(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>
              Keep tethered screen & incoming backend CLI docked across tabs and prompt runs
            </span>
          </label>

          {session?.active && (
            <div className="flex flex-wrap items-center gap-2">
              {liveVideoStream ? (
                <button
                  type="button"
                  onClick={detachDisplayCapture}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Stop Window Capture
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void attachDisplayCapture(authUser)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  Mirror Device Window (Live Video)
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowRelayScripts((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                {showRelayScripts ? 'Hide Wi-Fi Relay Script' : 'Wi-Fi ADB Relay Script'}
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="mt-3 px-3 py-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={clearError} className="underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Companion Wi-Fi ADB Relay Script Drawer */}
        {session?.active && showRelayScripts && session.companionScripts && (
          <div className="mt-4 pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600">
                Run this local relay on any machine on the same Wi-Fi network as <span className="font-mono text-slate-900">{session.endpoint}</span> to stream real <span className="font-mono">adb exec-out screencap -p</span> frames and live <span className="font-mono">adb logcat</span> into this viewport:
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {copiedNote && <span className="text-[11px] text-emerald-700 font-medium">{copiedNote}</span>}
                <button
                  type="button"
                  onClick={() => void handleCopyScript(session.companionScripts!.posixSh, 'macOS/Linux script')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Copy .sh
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(`nexus-wifi-adb-${session.deviceUuid.slice(0, 8)}.sh`, session.companionScripts!.posixSh)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  .sh
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(`nexus-wifi-adb-${session.deviceUuid.slice(0, 8)}.ps1`, session.companionScripts!.powershellPs1)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  .ps1
                </button>
              </div>
            </div>
            <pre className="bg-slate-950 text-slate-200 p-3 rounded-lg text-[11px] font-mono overflow-x-auto max-h-44">
              {session.companionScripts.posixSh}
            </pre>
          </div>
        )}
      </div>

      {/* Main Split: Live Device Screen (Left) + Incoming Backend CLI Stream (Right) */}
      {!session?.active ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center mx-auto">
            <Smartphone className="w-5 h-5 text-slate-600" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            No Active Tethered Device Session
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            {approvedDevices.length > 0
              ? 'Click Start Persistent Tether above to open the live device screen mirror and continuous Wi-Fi backend CLI console. Once started, it stays tethered even when you switch tabs or run prompts.'
              : 'Register and approve a USB or Wireless ADB device in the USB & Wireless ADB tab first to enable live screen mirroring and persistent backend CLI streaming.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Connected Device Screen */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 flex flex-col items-center gap-3">
            <div className="w-full flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">Device Screen</span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {session.screenWidth}×{session.screenHeight} · #{session.frameSequence}
              </span>
            </div>

            <DeviceScreenViewport authUser={authUser} />

            <div className="w-full pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono text-slate-500 tabular-nums">
              <span>
                Source:{' '}
                {liveVideoStream
                  ? 'Live Video Window'
                  : session.frameSource === 'wifi_adb_relay'
                  ? 'Wi-Fi ADB Relay'
                  : 'Telemetry Viewport'}
              </span>
              <span>{session.latestMetric?.tempCelsius ?? 33.4}°C</span>
            </div>
          </div>

          {/* Right: Continuous Incoming Backend CLI & Logcat Console */}
          <div className="lg:col-span-8 bg-slate-950 text-slate-100 border border-slate-800 rounded-lg overflow-hidden flex flex-col min-h-[540px]">
            {/* Console Toolbar */}
            <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Terminal className="w-3.5 h-3.5 text-teal-400" />
                <span className="font-medium text-slate-100">Incoming Backend ADB / Logcat CLI</span>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {filteredLogs.length} lines
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'adb', 'logcat', 'telemetry', 'dlp'] as LogChannelFilter[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setFilter(ch)}
                    className={`px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer ${
                      filter === ch
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {ch === 'all' ? 'All' : ch.toUpperCase()}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setAutoScroll((v) => !v)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  title={autoScroll ? 'Pause auto-scroll' : 'Resume auto-scroll'}
                >
                  {autoScroll ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `tether-cli-${session.deviceUuid.slice(0, 8)}.log`,
                      session.logs.map((l) => `[${l.timestamp}] [${l.channel}] ${l.text}`).join('\n')
                    )
                  }
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  title="Export CLI log"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void sendCommand('clear', authUser)}
                  className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                  title="Clear console"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Quick Command Bar */}
            <div className="px-3 py-2 border-b border-slate-800/80 bg-slate-900/60 flex flex-wrap gap-1.5">
              {QUICK_COMMANDS.map((q) => (
                <button
                  key={q.cmd}
                  type="button"
                  onClick={() => void sendCommand(q.cmd, authUser)}
                  className="px-2 py-1 text-[11px] font-mono text-slate-300 bg-slate-800/80 hover:bg-slate-700 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {q.label}
                </button>
              ))}
            </div>

            {/* Streaming Log Viewport */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-1 font-mono text-[11px] max-h-[380px]">
              {filteredLogs.length === 0 ? (
                <div className="text-slate-500">Waiting for incoming backend ADB stream...</div>
              ) : (
                filteredLogs.map((entry: TetherCliLogEntry) => (
                  <div key={entry.id} className="leading-relaxed break-words">
                    <span className="text-slate-500 mr-2 tabular-nums">
                      {entry.timestamp.slice(11, 19)}
                    </span>
                    <span className="text-slate-400 mr-2">[{entry.channel}]</span>
                    <span
                      className={
                        entry.level === 'err'
                          ? 'text-red-400'
                          : entry.level === 'warn'
                          ? 'text-amber-300'
                          : entry.level === 'ok'
                          ? 'text-teal-300'
                          : 'text-slate-200'
                      }
                    >
                      {entry.text}
                    </span>
                  </div>
                ))
              )}
              <div ref={logsEndRef} />
            </div>

            {/* Interactive CLI Prompt */}
            <form
              onSubmit={(e) => void handleSubmitCli(e)}
              className="px-3 py-2.5 border-t border-slate-800 bg-slate-900 flex items-center gap-2"
            >
              <span className="text-[11px] font-mono text-teal-400 shrink-0">
                adb@{session.endpoint}$
              </span>
              <input
                type="text"
                value={cliInput}
                onChange={(e) => setCliInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
                    e.preventDefault();
                    const next = Math.min(cmdHistory.length - 1, historyIdx + 1);
                    setHistoryIdx(next);
                    setCliInput(cmdHistory[next]);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (historyIdx <= 0) {
                      setHistoryIdx(-1);
                      setCliInput('');
                    } else {
                      const next = historyIdx - 1;
                      setHistoryIdx(next);
                      setCliInput(cmdHistory[next]);
                    }
                  }
                }}
                placeholder="Enter ADB command (e.g. wifi status, adb shell dumpsys battery, help)..."
                className="flex-1 bg-transparent text-xs font-mono text-white placeholder-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-teal-600 hover:bg-teal-500 text-white rounded cursor-pointer shrink-0"
              >
                <Send className="w-3 h-3" />
                Run
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Persistent Floating Tethered Dock mounted in App.tsx so the device screen + incoming backend CLI
 * stay continuously visible and live across all tabs and after prompt usages (iMazing Wi-Fi style).
 */
export const PersistentTetheredDeviceDock: React.FC<{
  authUser: User | null;
  isOnEnclaveTab: boolean;
  onOpenFullMirror: () => void;
}> = ({ authUser, isOnEnclaveTab, onOpenFullMirror }) => {
  const {
    session,
    streamConnected,
    dockMode,
    keepPersistentDock,
    setDockMode,
    sendCommand,
    stopTether,
  } = useTetheredAdb();

  const [dockCmd, setDockCmd] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (dockMode === 'expanded') {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [session?.logs.length, dockMode]);

  if (!authUser || !session?.active || !keepPersistentDock || isOnEnclaveTab || dockMode === 'hidden') {
    return null;
  }

  const recentLogs = session.logs.slice(-30);

  if (dockMode === 'bar') {
    return (
      <div className="fixed bottom-4 right-4 z-30 bg-slate-950 text-slate-100 border border-slate-800 rounded-xl shadow-xl px-3.5 py-2.5 flex items-center gap-3 max-w-[92vw]">
        <Wifi className={`w-4 h-4 shrink-0 ${streamConnected ? 'text-teal-400' : 'text-amber-400'}`} />
        <div className="min-w-0 text-xs">
          <div className="font-medium text-white truncate">
            {session.deviceLabel} · Tethered
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
            {session.endpoint} · {session.wifiRssiDbm} dBm · {session.logs.length} CLI lines
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setDockMode('expanded')}
            title="Expand live screen & backend CLI"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md cursor-pointer"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenFullMirror}
            title="Open full Enclave Mirror view"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed bottom-4 right-4 z-30 w-[560px] max-w-[95vw] bg-slate-950 text-slate-100 border border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col">
      {/* Dock Header */}
      <div className="px-3.5 py-2 border-b border-slate-800 bg-slate-900 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Wifi className={`w-3.5 h-3.5 shrink-0 ${streamConnected ? 'text-teal-400' : 'text-amber-400'}`} />
          <span className="text-xs font-semibold text-white truncate">{session.deviceLabel}</span>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
            {session.endpoint} · {session.wifiLinkMbps} Mbps
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenFullMirror}
            title="Open full mirror workspace"
            className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setDockMode('bar')}
            title="Minimize to compact bar"
            className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void stopTether(authUser)}
            title="Disconnect Wi-Fi tether"
            className="p-1 text-slate-400 hover:text-red-400 rounded cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compact Split: Live Device Screen + Incoming Backend CLI */}
      <div className="grid grid-cols-1 sm:grid-cols-12">
        <div className="sm:col-span-5 p-3 border-b sm:border-b-0 sm:border-r border-slate-800 flex items-center justify-center bg-slate-900/40">
          <DeviceScreenViewport authUser={authUser} compact />
        </div>

        <div className="sm:col-span-7 flex flex-col min-h-[290px] max-h-[340px]">
          <div className="px-3 py-1.5 border-b border-slate-800/80 text-[11px] font-mono text-slate-400 flex items-center justify-between">
            <span>Incoming Wi-Fi Backend CLI</span>
            <span className="tabular-nums">{session.logs.length} events</span>
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1 font-mono text-[10px]">
            {recentLogs.map((entry) => (
              <div key={entry.id} className="leading-snug break-words">
                <span className="text-slate-500 mr-1.5 tabular-nums">{entry.timestamp.slice(11, 19)}</span>
                <span
                  className={
                    entry.level === 'err'
                      ? 'text-red-400'
                      : entry.level === 'warn'
                      ? 'text-amber-300'
                      : entry.level === 'ok'
                      ? 'text-teal-300'
                      : 'text-slate-200'
                  }
                >
                  {entry.text}
                </span>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!dockCmd.trim()) return;
              void sendCommand(dockCmd, authUser);
              setDockCmd('');
            }}
            className="px-2.5 py-2 border-t border-slate-800 bg-slate-900 flex items-center gap-1.5"
          >
            <span className="text-[10px] font-mono text-teal-400 shrink-0">$</span>
            <input
              type="text"
              value={dockCmd}
              onChange={(e) => setDockCmd(e.target.value)}
              placeholder="adb command (help, wifi status)..."
              className="flex-1 bg-transparent text-[11px] font-mono text-white placeholder-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              className="px-2 py-0.5 text-[10px] font-medium bg-teal-600 hover:bg-teal-500 text-white rounded cursor-pointer"
            >
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
