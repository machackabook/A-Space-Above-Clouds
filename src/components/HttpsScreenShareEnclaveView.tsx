import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileCheck2,
  FileText,
  FolderOpen,
  HardDriveDownload,
  KeyRound,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { getFirebaseIdToken } from '../utils/googleAuth';

type EnclaveSide = 'host' | 'guest';

interface RoomPeerSummary {
  peerId: string;
  side: EnclaveSide;
  nick: string;
  sharingScreen: boolean;
  sharingAudio: boolean;
  joinedAt: string;
}

interface HttpsEnclaveFileMeta {
  id: string;
  roomId: string;
  senderSide: EnclaveSide;
  senderPeerId: string;
  senderNick: string;
  targetSide: 'host' | 'guest' | 'both';
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  accessMode: 'direct_download' | 'on_request';
  approvedForPeer: boolean;
  uploadedAt: string;
  downloadPath: string;
}

interface LocalMountedFileEntry {
  id: string;
  filename: string;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  file: File;
  accessMode: 'direct_download' | 'on_request';
}

interface P2pManifestEntry {
  id: string;
  filename: string;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  accessMode: 'direct_download' | 'on_request';
}

interface ReceivedEnclaveItem {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  verifiedSha256: boolean;
  transport: 'p2p_datachannel' | 'https_enclave';
  fromSide: EnclaveSide;
  fromNick: string;
  receivedAt: string;
  blob: Blob;
  previewText?: string;
}

interface EnclaveAuditEntry {
  id: string;
  at: string;
  side: EnclaveSide;
  nick: string;
  action: string;
  detail: string;
}

interface RoomSnapshot {
  roomId: string;
  label: string;
  ownerEmail: string;
  createdAt: string;
  viewerSide: EnclaveSide;
  peers: RoomPeerSummary[];
  hostOutbox: HttpsEnclaveFileMeta[];
  guestOutbox: HttpsEnclaveFileMeta[];
  auditLog: EnclaveAuditEntry[];
}

interface HttpsScreenShareEnclaveViewProps {
  authUser: User | null;
  operatorName: string;
  onSignIn: () => void;
  initialRoomId?: string;
  initialInviteToken?: string;
  onSendFileToEvidence?: (file: File) => void;
}

interface ActiveTransferProgress {
  transferId: string;
  filename: string;
  direction: 'send' | 'receive';
  receivedBytes: number;
  totalBytes: number;
}

const CHUNK_BYTES = 16 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function computeFileSha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(chunks.join(''));
}

function isPreviewableText(mime: string, filename: string): boolean {
  if (mime.startsWith('text/')) return true;
  if (mime.includes('json') || mime.includes('javascript') || mime.includes('xml')) return true;
  return /\.(txt|md|json|ts|tsx|js|jsx|py|html|css|csv|log|env|yml|yaml|sql)$/i.test(filename);
}

export const HttpsScreenShareEnclaveView: React.FC<HttpsScreenShareEnclaveViewProps> = ({
  authUser,
  operatorName,
  onSignIn,
  initialRoomId = '',
  initialInviteToken = '',
  onSendFileToEvidence,
}) => {
  // Security & Instance context
  const isSecureContext = typeof window !== 'undefined' ? window.isSecureContext : false;
  const originProtocol = typeof window !== 'undefined' ? window.location.protocol : 'https:';
  const isHttpsInstance = originProtocol === 'https:';

  // Room & Auth Session State
  const [roomLabel, setRoomLabel] = useState('Nexus Secure Screen & File Enclave');
  const [joinRoomId, setJoinRoomId] = useState(initialRoomId);
  const [joinInviteToken, setJoinInviteToken] = useState(initialInviteToken);
  const [joinPasscode, setJoinPasscode] = useState('');
  const [peerNick, setPeerNick] = useState(operatorName || 'Operator');

  const [session, setSession] = useState<{
    roomId: string;
    label: string;
    peerId: string;
    peerToken: string;
    side: EnclaveSide;
    nick: string;
    passcode?: string;
    inviteToken?: string;
    httpsInviteUrl?: string;
  } | null>(null);

  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // WebRTC & Screen Share State
  const [screenSharing, setScreenSharing] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [remoteAudioMuted, setRemoteAudioMuted] = useState(false);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [rtcState, setRtcState] = useState<string>('idle');
  const [dcOpen, setDcOpen] = useState(false);
  const [stunUrl, setStunUrl] = useState('stun:stun.l.google.com:19302');

  // Bidirectional File Access & Per-Side Enclaves
  const [localMountedFiles, setLocalMountedFiles] = useState<LocalMountedFileEntry[]>([]);
  const [remoteP2pFiles, setRemoteP2pFiles] = useState<P2pManifestEntry[]>([]);
  const [uploadAccessMode, setUploadAccessMode] = useState<'direct_download' | 'on_request'>(
    'direct_download'
  );
  const [receivedInbox, setReceivedInbox] = useState<ReceivedEnclaveItem[]>([]);
  const [previewItem, setPreviewItem] = useState<ReceivedEnclaveItem | null>(null);
  const [transferProgress, setTransferProgress] = useState<ActiveTransferProgress | null>(null);

  // Refs for WebSocket, PeerConnection, Media, DataChannel & File Receiving Buffer
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const localMicStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteStageContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const localMountedRef = useRef<LocalMountedFileEntry[]>([]);
  const sessionRef = useRef(session);
  const incomingFileBuffersRef = useRef<
    Map<
      string,
      {
        transferId: string;
        filename: string;
        mimeType: string;
        sizeBytes: number;
        sha256: string;
        fromSide: EnclaveSide;
        fromNick: string;
        chunks: ArrayBuffer[];
        receivedBytes: number;
      }
    >
  >(new Map());

  useEffect(() => {
    localMountedRef.current = localMountedFiles;
  }, [localMountedFiles]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    if (operatorName && !session) {
      setPeerNick(operatorName);
    }
  }, [operatorName, session]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  // Broadcast updated local mounted P2P file manifest to peer
  useEffect(() => {
    if (!wsConnected) return;
    const manifest: P2pManifestEntry[] = localMountedFiles.map((f) => ({
      id: f.id,
      filename: f.filename,
      relativePath: f.relativePath,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      sha256: f.sha256,
      accessMode: f.accessMode,
    }));
    sendWs({ type: 'enclave:p2p-manifest', files: manifest });
  }, [localMountedFiles, wsConnected, sendWs]);

  const addReceivedFile = useCallback(
    async (params: {
      id: string;
      filename: string;
      mimeType: string;
      expectedSha256: string;
      blob: Blob;
      transport: 'p2p_datachannel' | 'https_enclave';
      fromSide: EnclaveSide;
      fromNick: string;
    }) => {
      const actualHash = await computeFileSha256(params.blob);
      const verifiedSha256 =
        Boolean(params.expectedSha256) && actualHash === params.expectedSha256;
      let previewText: string | undefined;
      if (isPreviewableText(params.mimeType, params.filename) && params.blob.size <= 250_000) {
        previewText = await params.blob.text();
      }
      const item: ReceivedEnclaveItem = {
        id: `${params.id}-${Date.now().toString(36)}`,
        filename: params.filename,
        mimeType: params.mimeType,
        sizeBytes: params.blob.size,
        sha256: actualHash,
        verifiedSha256,
        transport: params.transport,
        fromSide: params.fromSide,
        fromNick: params.fromNick,
        receivedAt: new Date().toISOString(),
        blob: params.blob,
        previewText,
      };
      setReceivedInbox((prev) => [item, ...prev]);
      setNotice(
        `Received "${params.filename}" (${formatBytes(params.blob.size)}) via ${
          params.transport === 'p2p_datachannel' ? 'Encrypted WebRTC P2P' : 'HTTPS Enclave'
        }${verifiedSha256 ? ' · SHA-256 Verified' : ''}.`
      );
    },
    []
  );

  // Send a File object over an open WebRTC DataChannel (chunked 16KB binary)
  const sendFileOverDataChannel = useCallback(
    async (entry: LocalMountedFileEntry) => {
      const dc = dcRef.current;
      const curSession = sessionRef.current;
      if (!dc || dc.readyState !== 'open' || !curSession) {
        throw new Error('P2P DataChannel is not open yet. Connect with a peer or use HTTPS Enclave Push.');
      }

      const transferId = `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      dc.send(
        JSON.stringify({
          type: 'file-start',
          transferId,
          id: entry.id,
          filename: entry.filename,
          mimeType: entry.mimeType,
          sizeBytes: entry.sizeBytes,
          sha256: entry.sha256,
          fromSide: curSession.side,
          fromNick: curSession.nick,
        })
      );

      const arrayBuf = await entry.file.arrayBuffer();
      let offset = 0;
      while (offset < arrayBuf.byteLength) {
        while (dc.bufferedAmount > 2 * 1024 * 1024) {
          await new Promise((r) => setTimeout(r, 25));
        }
        const slice = arrayBuf.slice(offset, offset + CHUNK_BYTES);
        dc.send(slice);
        offset += slice.byteLength;
        setTransferProgress({
          transferId,
          filename: entry.filename,
          direction: 'send',
          receivedBytes: offset,
          totalBytes: arrayBuf.byteLength,
        });
      }

      dc.send(JSON.stringify({ type: 'file-end', transferId }));
      setTransferProgress(null);
      setNotice(`Sent "${entry.filename}" directly to peer via encrypted WebRTC DataChannel.`);
    },
    []
  );

  const wireDataChannel = useCallback(
    (dc: RTCDataChannel) => {
      dc.binaryType = 'arraybuffer';
      dcRef.current = dc;

      dc.onopen = () => {
        setDcOpen(true);
      };
      dc.onclose = () => {
        setDcOpen(false);
      };

      let activeTransferId: string | null = null;

      dc.onmessage = async (event) => {
        if (typeof event.data === 'string') {
          try {
            const ctrl = JSON.parse(event.data) as Record<string, unknown>;
            if (ctrl.type === 'file-start') {
              const transferId = String(ctrl.transferId || '');
              activeTransferId = transferId;
              const entry = {
                transferId,
                filename: String(ctrl.filename || 'received-file.bin'),
                mimeType: String(ctrl.mimeType || 'application/octet-stream'),
                sizeBytes: Number(ctrl.sizeBytes || 0),
                sha256: String(ctrl.sha256 || ''),
                fromSide: (ctrl.fromSide === 'host' ? 'host' : 'guest') as EnclaveSide,
                fromNick: String(ctrl.fromNick || 'Peer'),
                chunks: [] as ArrayBuffer[],
                receivedBytes: 0,
              };
              incomingFileBuffersRef.current.set(transferId, entry);
              setTransferProgress({
                transferId,
                filename: entry.filename,
                direction: 'receive',
                receivedBytes: 0,
                totalBytes: entry.sizeBytes,
              });
            } else if (ctrl.type === 'file-end') {
              const transferId = String(ctrl.transferId || activeTransferId || '');
              const bufEntry = incomingFileBuffersRef.current.get(transferId);
              incomingFileBuffersRef.current.delete(transferId);
              activeTransferId = null;
              setTransferProgress(null);
              if (bufEntry) {
                const blob = new Blob(bufEntry.chunks, { type: bufEntry.mimeType });
                await addReceivedFile({
                  id: transferId,
                  filename: bufEntry.filename,
                  mimeType: bufEntry.mimeType,
                  expectedSha256: bufEntry.sha256,
                  blob,
                  transport: 'p2p_datachannel',
                  fromSide: bufEntry.fromSide,
                  fromNick: bufEntry.fromNick,
                });
              }
            } else if (ctrl.type === 'file-pull-request') {
              const fileId = String(ctrl.fileId || '');
              const target = localMountedRef.current.find((f) => f.id === fileId);
              if (target && target.accessMode === 'direct_download') {
                await sendFileOverDataChannel(target);
              } else if (target) {
                setNotice(
                  `Peer requested "${target.filename}" (marked On-Request). Click Send P2P or Approve.`
                );
              }
            }
          } catch {
            // Ignore malformed control message
          }
          return;
        }

        // Binary chunk
        if (event.data instanceof ArrayBuffer && activeTransferId) {
          const bufEntry = incomingFileBuffersRef.current.get(activeTransferId);
          if (bufEntry) {
            bufEntry.chunks.push(event.data);
            bufEntry.receivedBytes += event.data.byteLength;
            setTransferProgress({
              transferId: bufEntry.transferId,
              filename: bufEntry.filename,
              direction: 'receive',
              receivedBytes: bufEntry.receivedBytes,
              totalBytes: bufEntry.sizeBytes,
            });
          }
        }
      };
    },
    [addReceivedFile, sendFileOverDataChannel]
  );

  const ensurePeerConnection = useCallback(
    (selfSide: EnclaveSide) => {
      if (pcRef.current && pcRef.current.signalingState !== 'closed') {
        return pcRef.current;
      }

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: stunUrl.trim() || 'stun:stun.l.google.com:19302' }],
      });

      const polite = selfSide === 'guest';

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWs({ type: 'rtc:ice', payload: ev.candidate });
        }
      };

      pc.onconnectionstatechange = () => {
        setRtcState(pc.connectionState);
        if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
          setHasRemoteStream(false);
        }
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams[0] || new MediaStream([ev.track]);
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
        }
        setHasRemoteStream(true);
      };

      pc.onnegotiationneeded = async () => {
        try {
          makingOfferRef.current = true;
          await pc.setLocalDescription();
          if (pc.localDescription) {
            sendWs({ type: 'rtc:offer', payload: pc.localDescription });
          }
        } catch {
          // Ignore negotiation interruption during glare
        } finally {
          makingOfferRef.current = false;
        }
      };

      pc.ondatachannel = (ev) => {
        wireDataChannel(ev.channel);
      };

      if (selfSide === 'host') {
        const dc = pc.createDataChannel('enclave-file-bridge', { ordered: true });
        wireDataChannel(dc);
      }

      // Attach any existing active screen or mic tracks
      if (localScreenStreamRef.current) {
        for (const track of localScreenStreamRef.current.getTracks()) {
          pc.addTrack(track, localScreenStreamRef.current);
        }
      }
      if (localMicStreamRef.current) {
        for (const track of localMicStreamRef.current.getAudioTracks()) {
          pc.addTrack(track, localMicStreamRef.current);
        }
      }

      // Store polite flag on pc instance via closure in ws handler
      (pc as RTCPeerConnection & { _polite?: boolean })._polite = polite;
      pcRef.current = pc;
      return pc;
    },
    [sendWs, stunUrl, wireDataChannel]
  );

  // Connect WebSocket for active room session
  const connectRoomWebSocket = useCallback(
    (activeSession: NonNullable<typeof session>) => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/screenshare?peerToken=${encodeURIComponent(
        activeSession.peerToken
      )}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ensurePeerConnection(activeSession.side);
      };

      ws.onmessage = async (ev) => {
        try {
          const msg = JSON.parse(ev.data as string) as Record<string, unknown>;
          const type = String(msg.type || '');

          if (type === 'enclave:init' && msg.snapshot) {
            setSnapshot(msg.snapshot as RoomSnapshot);
          } else if (type === 'enclave:peers') {
            const peers = (msg.peers as RoomPeerSummary[]) ?? [];
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    peers,
                    auditLog: msg.audit
                      ? [msg.audit as EnclaveAuditEntry, ...prev.auditLog].slice(0, 40)
                      : prev.auditLog,
                  }
                : prev
            );
            // If another peer joined and we are host, trigger offer if signaling stable
            const hasOtherPeer = peers.some((p) => p.peerId !== activeSession.peerId);
            if (hasOtherPeer && activeSession.side === 'host') {
              const pc = ensurePeerConnection(activeSession.side);
              if (pc.signalingState === 'stable' && !makingOfferRef.current) {
                try {
                  makingOfferRef.current = true;
                  await pc.setLocalDescription();
                  if (pc.localDescription) {
                    ws.send(JSON.stringify({ type: 'rtc:offer', payload: pc.localDescription }));
                  }
                } finally {
                  makingOfferRef.current = false;
                }
              }
            }
          } else if (type === 'enclave:file-added' && msg.file) {
            const file = msg.file as HttpsEnclaveFileMeta;
            setSnapshot((prev) => {
              if (!prev) return prev;
              const isHost = file.senderSide === 'host';
              return {
                ...prev,
                hostOutbox: isHost
                  ? [file, ...prev.hostOutbox.filter((f) => f.id !== file.id)]
                  : prev.hostOutbox,
                guestOutbox: !isHost
                  ? [file, ...prev.guestOutbox.filter((f) => f.id !== file.id)]
                  : prev.guestOutbox,
                auditLog: msg.audit
                  ? [msg.audit as EnclaveAuditEntry, ...prev.auditLog].slice(0, 40)
                  : prev.auditLog,
              };
            });
          } else if (type === 'enclave:file-updated' && msg.file) {
            const file = msg.file as HttpsEnclaveFileMeta;
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    hostOutbox: prev.hostOutbox.map((f) => (f.id === file.id ? file : f)),
                    guestOutbox: prev.guestOutbox.map((f) => (f.id === file.id ? file : f)),
                    auditLog: msg.audit
                      ? [msg.audit as EnclaveAuditEntry, ...prev.auditLog].slice(0, 40)
                      : prev.auditLog,
                  }
                : prev
            );
          } else if (type === 'enclave:file-removed' && msg.fileId) {
            const fId = String(msg.fileId);
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    hostOutbox: prev.hostOutbox.filter((f) => f.id !== fId),
                    guestOutbox: prev.guestOutbox.filter((f) => f.id !== fId),
                    auditLog: msg.audit
                      ? [msg.audit as EnclaveAuditEntry, ...prev.auditLog].slice(0, 40)
                      : prev.auditLog,
                  }
                : prev
            );
          } else if (type === 'enclave:file-requested') {
            setNotice(
              `${String(msg.requestedByNick || 'Peer')} requested access to "${String(
                msg.filename || 'file'
              )}".`
            );
            if (msg.audit) {
              setSnapshot((prev) =>
                prev
                  ? { ...prev, auditLog: [msg.audit as EnclaveAuditEntry, ...prev.auditLog].slice(0, 40) }
                  : prev
              );
            }
          } else if (type === 'enclave:audit' && msg.entry) {
            setSnapshot((prev) =>
              prev
                ? { ...prev, auditLog: [msg.entry as EnclaveAuditEntry, ...prev.auditLog].slice(0, 40) }
                : prev
            );
          } else if (type === 'enclave:p2p-manifest') {
            setRemoteP2pFiles((msg.files as P2pManifestEntry[]) ?? []);
          } else if (type === 'rtc:offer' || type === 'rtc:answer') {
            const pc = ensurePeerConnection(activeSession.side);
            const description = msg.payload as RTCSessionDescriptionInit;
            const polite = (pc as RTCPeerConnection & { _polite?: boolean })._polite ?? true;
            const offerCollision =
              description.type === 'offer' &&
              (makingOfferRef.current || pc.signalingState !== 'stable');
            ignoreOfferRef.current = !polite && offerCollision;
            if (ignoreOfferRef.current) return;

            await pc.setRemoteDescription(description);
            if (description.type === 'offer') {
              await pc.setLocalDescription();
              if (pc.localDescription) {
                ws.send(
                  JSON.stringify({
                    type: 'rtc:answer',
                    targetPeerId: msg.fromPeerId,
                    payload: pc.localDescription,
                  })
                );
              }
            }
          } else if (type === 'rtc:ice' && msg.payload) {
            const pc = ensurePeerConnection(activeSession.side);
            try {
              await pc.addIceCandidate(msg.payload as RTCIceCandidateInit);
            } catch {
              if (!ignoreOfferRef.current) {
                // Ignore stale ICE
              }
            }
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        setDcOpen(false);
      };
    },
    [ensurePeerConnection]
  );

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      wsRef.current?.close();
      pcRef.current?.close();
      localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
      localMicStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Create New HTTPS Screen Share Enclave Room (Host)
  const handleCreateRoom = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const idToken = await getFirebaseIdToken();
      if (!idToken) {
        setError('Sign in with Google first to launch a new HTTPS Screen Share Enclave.');
        return;
      }
      const res = await fetch('/api/screenshare/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ label: roomLabel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create HTTPS Screen Share room.');

      const nextSession = {
        roomId: data.roomId as string,
        label: data.label as string,
        peerId: data.hostPeerId as string,
        peerToken: data.hostPeerToken as string,
        side: 'host' as EnclaveSide,
        nick: operatorName || 'Host Operator',
        passcode: data.passcode as string,
        inviteToken: data.inviteToken as string,
        httpsInviteUrl: data.httpsInviteUrl as string,
      };
      setSession(nextSession);
      setSnapshot(data.snapshot as RoomSnapshot);
      connectRoomWebSocket(nextSession);
      setNotice(
        `Created HTTPS Screen Share Enclave (${data.roomId}). Copy the HTTPS Invite Link to connect the remote side.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setBusy(false);
    }
  };

  // Join Existing Room (via HTTPS Invite Link, Passcode, or Owner Auth)
  const handleJoinRoom = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!joinRoomId.trim()) {
      setError('Enter a Room ID or open an HTTPS Invite Link.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const idToken = await getFirebaseIdToken().catch(() => null);
      const res = await fetch(
        `/api/screenshare/rooms/${encodeURIComponent(joinRoomId.trim())}/join`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({
            inviteToken: joinInviteToken.trim() || undefined,
            passcode: joinPasscode.trim() || undefined,
            nick: peerNick.trim() || 'Remote Peer',
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to join room.');

      const nextSession = {
        roomId: data.roomId as string,
        label: data.label as string,
        peerId: data.peerId as string,
        peerToken: data.peerToken as string,
        side: data.side as EnclaveSide,
        nick: data.nick as string,
      };
      setSession(nextSession);
      setSnapshot(data.snapshot as RoomSnapshot);
      connectRoomWebSocket(nextSession);
      setNotice(`Joined HTTPS Enclave "${data.label}" as ${String(data.side).toUpperCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Join failed.');
    } finally {
      setBusy(false);
    }
  };

  // Auto-join if opened via HTTPS invite URL (?enclaveRoom=...&invite=...)
  const autoJoinedRef = useRef(false);
  useEffect(() => {
    if (initialRoomId && initialInviteToken && !session && !autoJoinedRef.current) {
      autoJoinedRef.current = true;
      void handleJoinRoom();
    }
  }, [initialRoomId, initialInviteToken]);

  // Toggle Screen Share (HTTPS Secure Context `getDisplayMedia`)
  const handleToggleScreenShare = async () => {
    if (!session) {
      setError('Create or join an HTTPS enclave room before sharing your screen.');
      return;
    }
    if (screenSharing) {
      localScreenStreamRef.current?.getTracks().forEach((track) => {
        pcRef.current?.getSenders().forEach((sender) => {
          if (sender.track === track) {
            pcRef.current?.removeTrack(sender);
          }
        });
        track.stop();
      });
      localScreenStreamRef.current = null;
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
      setScreenSharing(false);
      sendWs({ type: 'screen:state', sharingScreen: false, sharingAudio: micActive });
      return;
    }

    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error(
          'Screen sharing requires an HTTPS secure context (`getDisplayMedia` unavailable here).'
        );
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: true,
      });
      localScreenStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      const pc = ensurePeerConnection(session.side);
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
        track.onended = () => {
          setScreenSharing(false);
          sendWs({ type: 'screen:state', sharingScreen: false, sharingAudio: micActive });
        };
      }

      setScreenSharing(true);
      sendWs({ type: 'screen:state', sharingScreen: true, sharingAudio: micActive });
      setNotice('HTTPS encrypted screen share stream active.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Screen share cancelled or blocked.');
    }
  };

  const handleToggleMic = async () => {
    if (!session) return;
    if (micActive) {
      localMicStreamRef.current?.getTracks().forEach((track) => {
        pcRef.current?.getSenders().forEach((sender) => {
          if (sender.track === track) pcRef.current?.removeTrack(sender);
        });
        track.stop();
      });
      localMicStreamRef.current = null;
      setMicActive(false);
      sendWs({ type: 'screen:state', sharingScreen: screenSharing, sharingAudio: false });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localMicStreamRef.current = stream;
      const pc = ensurePeerConnection(session.side);
      for (const track of stream.getAudioTracks()) {
        pc.addTrack(track, stream);
      }
      setMicActive(true);
      sendWs({ type: 'screen:state', sharingScreen: screenSharing, sharingAudio: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Microphone access declined.');
    }
  };

  // Stage Files / Folder into Local Side Bidirectional Access Manifest
  const ingestLocalFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) return;
    setBusy(true);
    try {
      const additions: LocalMountedFileEntry[] = [];
      for (const file of arr.slice(0, 60)) {
        const sha256 = await computeFileSha256(file);
        const rel =
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        additions.push({
          id: `loc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          filename: file.name,
          relativePath: rel,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          sha256,
          file,
          accessMode: uploadAccessMode,
        });
      }
      setLocalMountedFiles((prev) => [...additions, ...prev]);
      setNotice(
        `Mounted ${additions.length} file(s) into your bidirectional file enclave (${uploadAccessMode}).`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleMountLocalFolderPicker = async () => {
    const winWithPicker = window as Window & {
      showDirectoryPicker?: () => Promise<{
        name: string;
        values: () => AsyncIterable<{
          kind: 'file' | 'directory';
          name: string;
          getFile?: () => Promise<File>;
        }>;
      }>;
    };

    if (!winWithPicker.showDirectoryPicker) {
      folderInputRef.current?.click();
      return;
    }

    try {
      const dirHandle = await winWithPicker.showDirectoryPicker();
      const collected: File[] = [];
      for await (const entry of dirHandle.values()) {
        if (entry.kind === 'file' && entry.getFile) {
          collected.push(await entry.getFile());
        }
        if (collected.length >= 60) break;
      }
      await ingestLocalFiles(collected);
    } catch {
      // Cancelled
    }
  };

  // Publish File to Dedicated HTTPS Web Enclave Outbox (server relay + persistent room download)
  const handlePublishFileToHttpsEnclave = async (entry: LocalMountedFileEntry) => {
    if (!session) {
      setError('Join or create a session first.');
      return;
    }
    if (entry.sizeBytes > 20 * 1024 * 1024) {
      setError('HTTPS Enclave upload cap is 20 MB per file. Use P2P DataChannel for larger files!');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const buf = await entry.file.arrayBuffer();
      const base64Content = arrayBufferToBase64(buf);
      const res = await fetch(
        `/api/screenshare/rooms/${encodeURIComponent(session.roomId)}/files`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Enclave-Peer-Token': session.peerToken,
          },
          body: JSON.stringify({
            filename: entry.filename,
            mimeType: entry.mimeType,
            base64Content,
            accessMode: entry.accessMode,
            targetSide: session.side === 'host' ? 'guest' : 'host',
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'HTTPS enclave publish failed.');
      setNotice(
        `Published "${entry.filename}" to your dedicated HTTPS Web Send Enclave (${formatBytes(
          entry.sizeBytes
        )}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  // Pull Remote File via Encrypted HTTPS Enclave into Local Receive Inbox
  const handleDownloadFromHttpsEnclave = async (fileMeta: HttpsEnclaveFileMeta) => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(fileMeta.downloadPath, {
        headers: {
          'X-Enclave-Peer-Token': session.peerToken,
        },
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      await addReceivedFile({
        id: fileMeta.id,
        filename: fileMeta.filename,
        mimeType: fileMeta.mimeType,
        expectedSha256: fileMeta.sha256,
        blob,
        transport: 'https_enclave',
        fromSide: fileMeta.senderSide,
        fromNick: fileMeta.senderNick,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOrApproveHttpsFile = async (
    fileMeta: HttpsEnclaveFileMeta,
    action: 'request' | 'approve'
  ) => {
    if (!session) return;
    try {
      const res = await fetch(
        `/api/screenshare/rooms/${encodeURIComponent(session.roomId)}/files/${encodeURIComponent(
          fileMeta.id
        )}/access`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Enclave-Peer-Token': session.peerToken,
          },
          body: JSON.stringify({ action }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Access update failed.');
      if (action === 'request') {
        setNotice(`Access request sent to ${fileMeta.senderNick} for "${fileMeta.filename}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleRevokeHttpsFile = async (fileId: string) => {
    if (!session) return;
    try {
      const res = await fetch(
        `/api/screenshare/rooms/${encodeURIComponent(session.roomId)}/files/${encodeURIComponent(
          fileId
        )}`,
        {
          method: 'DELETE',
          headers: { 'X-Enclave-Peer-Token': session.peerToken },
        }
      );
      if (!res.ok) throw new Error('Unable to revoke file.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handlePullRemoteP2pFile = (remoteFile: P2pManifestEntry) => {
    if (!dcRef.current || dcRef.current.readyState !== 'open') {
      setError('P2P DataChannel is not open yet. Ask the peer to share via HTTPS Web Enclave.');
      return;
    }
    dcRef.current.send(
      JSON.stringify({
        type: 'file-pull-request',
        fileId: remoteFile.id,
      })
    );
    setNotice(`Requested "${remoteFile.filename}" over encrypted WebRTC DataChannel.`);
  };

  const handleSaveReceivedToDisk = async (item: ReceivedEnclaveItem) => {
    const winWithSave = window as Window & {
      showSaveFilePicker?: (opts: { suggestedName: string }) => Promise<{
        createWritable: () => Promise<{
          write: (data: Blob) => Promise<void>;
          close: () => Promise<void>;
        }>;
      }>;
    };

    if (winWithSave.showSaveFilePicker) {
      try {
        const handle = await winWithSave.showSaveFilePicker({ suggestedName: item.filename });
        const writable = await handle.createWritable();
        await writable.write(item.blob);
        await writable.close();
        setNotice(`Saved "${item.filename}" directly to chosen local folder.`);
        return;
      } catch {
        // Fallback to standard browser download
      }
    }

    const url = URL.createObjectURL(item.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const myOutboxHttps = useMemo(() => {
    if (!snapshot || !session) return [];
    return session.side === 'host' ? snapshot.hostOutbox : snapshot.guestOutbox;
  }, [snapshot, session]);

  const remoteOutboxHttps = useMemo(() => {
    if (!snapshot || !session) return [];
    return session.side === 'host' ? snapshot.guestOutbox : snapshot.hostOutbox;
  }, [snapshot, session]);

  const remotePeers = useMemo(() => {
    if (!snapshot || !session) return [];
    return snapshot.peers.filter((p) => p.peerId !== session.peerId);
  }, [snapshot, session]);

  const handleCopy = (val: string, label: string) => {
    void navigator.clipboard.writeText(val);
    setNotice(`Copied ${label} to clipboard.`);
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5 select-text">
      {/* Hidden File & Folder Pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void ingestLocalFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void ingestLocalFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* ── Top Security & HTTPS Instance Header ── */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-mono font-semibold rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <Lock className="w-3 h-3" />
                {isHttpsInstance
                  ? 'HTTPS Secure Instance'
                  : isSecureContext
                    ? 'Secure Browser Context'
                    : 'HTTP Context'}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-mono rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                <ShieldCheck className="w-3 h-3" />
                WebRTC DTLS-SRTP + SHA-256 Enclaves
              </span>
            </div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-white mt-2">
              HTTPS Bidirectional Screen Share &amp; Dual Send/Receive File Enclave
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Stream live screen &amp; audio bidirectionally over encrypted WebRTC while giving each side a dedicated web-based Send &amp; Receive file enclave (P2P DataChannel + HTTPS transfer).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${
                wsConnected
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              <Wifi className="w-3.5 h-3.5" />
              {wsConnected ? 'WSS Signaling Live' : 'Disconnected'}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${
                dcOpen
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              P2P Channel: {dcOpen ? 'OPEN' : rtcState}
            </span>
          </div>
        </div>

        {/* Session Setup / Invite Bar */}
        {!session ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
            {/* Create New HTTPS Session (Host) */}
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  1. Launch New HTTPS Session (Host Side)
                </h2>
                {!authUser && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 underline cursor-pointer"
                  >
                    Sign in with Google
                  </button>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={roomLabel}
                  onChange={(e) => setRoomLabel(e.target.value)}
                  placeholder="Session title..."
                  className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateRoom()}
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white rounded-md cursor-pointer disabled:opacity-50"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  Create HTTPS Session
                </button>
              </div>
            </div>

            {/* Join Existing HTTPS Session (Guest / Second Side) */}
            <form
              onSubmit={(e) => void handleJoinRoom(e)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
            >
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                2. Join Remote HTTPS Enclave (Guest Side)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={joinRoomId}
                  onChange={(e) => setJoinRoomId(e.target.value)}
                  placeholder="Room ID (enc-...)"
                  className="px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={joinInviteToken || joinPasscode}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (/^\d{0,6}$/.test(v)) {
                      setJoinPasscode(v);
                      setJoinInviteToken('');
                    } else {
                      setJoinInviteToken(v);
                      setJoinPasscode('');
                    }
                  }}
                  placeholder="6-digit Passcode or Token"
                  className="px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white rounded-md cursor-pointer disabled:opacity-50"
                >
                  <Users className="w-3.5 h-3.5" />
                  Connect to Enclave
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="px-2.5 py-1 rounded bg-slate-900 dark:bg-indigo-600 text-white font-mono font-semibold">
                {session.side.toUpperCase()} SIDE · {session.nick}
              </span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                Room: <strong>{session.roomId}</strong>
              </span>
              {session.passcode && (
                <button
                  type="button"
                  onClick={() => handleCopy(session.passcode!, '6-digit Passcode')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <KeyRound className="w-3 h-3 text-amber-600" />
                  Passcode: <strong>{session.passcode}</strong>
                  <Copy className="w-3 h-3 ml-1 text-slate-400" />
                </button>
              )}
              {session.httpsInviteUrl && (
                <button
                  type="button"
                  onClick={() => handleCopy(session.httpsInviteUrl!, 'HTTPS Enclave Invite Link')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-medium cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Copy HTTPS Invite Link
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-mono">
                Peers Online: {snapshot?.peers.length ?? 1}
              </span>
              <button
                type="button"
                onClick={() => {
                  wsRef.current?.close();
                  pcRef.current?.close();
                  setSession(null);
                  setSnapshot(null);
                }}
                className="px-3 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
              >
                Leave Session
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button onClick={() => setError(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg px-4 py-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button onClick={() => setNotice(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {transferProgress && (
        <div className="bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg px-4 py-3 text-xs space-y-1.5">
          <div className="flex items-center justify-between font-medium text-indigo-900 dark:text-indigo-200">
            <span>
              {transferProgress.direction === 'send' ? 'Sending' : 'Receiving'} via Encrypted P2P
              DataChannel: {transferProgress.filename}
            </span>
            <span className="font-mono">
              {Math.min(
                100,
                Math.round(
                  (transferProgress.receivedBytes / Math.max(1, transferProgress.totalBytes)) * 100
                )
              )}
              %
            </span>
          </div>
          <div className="w-full h-1.5 bg-indigo-200 dark:bg-indigo-900 rounded overflow-hidden">
            <div
              className="h-full bg-indigo-600 transition-all"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(
                    (transferProgress.receivedBytes / Math.max(1, transferProgress.totalBytes)) * 100
                  )
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* ── Bidirectional Live Screen Share Stage ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Local Screen Share Preview & Controls */}
        <div className="lg:col-span-5 bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-mono text-slate-300">
              Your Side ({session?.side.toUpperCase() || 'LOCAL'}) Broadcast
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleToggleScreenShare()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  screenSharing
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {screenSharing ? (
                  <>
                    <MonitorOff className="w-3.5 h-3.5" />
                    Stop Screen Share
                  </>
                ) : (
                  <>
                    <Monitor className="w-3.5 h-3.5" />
                    Share Screen (HTTPS)
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleToggleMic()}
                className={`p-1.5 rounded-md border cursor-pointer ${
                  micActive
                    ? 'bg-sky-600 border-sky-500 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
                title={micActive ? 'Mute Microphone' : 'Enable Voice Audio'}
              >
                {micActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="relative bg-slate-900 border border-slate-800 rounded-lg overflow-hidden h-64 flex items-center justify-center">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-contain"
            />
            {!screenSharing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 pointer-events-none">
                <Monitor className="w-8 h-8 text-slate-600 mb-2" />
                <p className="text-xs text-slate-400">
                  Click <strong>Share Screen (HTTPS)</strong> to broadcast your display or window to the remote peer.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Remote Peer Screen Share Stage */}
        <div
          ref={remoteStageContainerRef}
          className="lg:col-span-7 bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-mono text-slate-300 flex items-center gap-2">
              <span>Remote Peer Screen View</span>
              {remotePeers.map((p) => (
                <span
                  key={p.peerId}
                  className="px-2 py-0.5 rounded bg-indigo-950 border border-indigo-800 text-indigo-300 text-[10px]"
                >
                  {p.nick} ({p.side.toUpperCase()}) {p.sharingScreen ? '· LIVE SCREEN' : ''}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={stunUrl}
                onChange={(e) => setStunUrl(e.target.value)}
                aria-label="STUN Server URL"
                className="hidden sm:block w-44 px-2 py-1 text-[10px] font-mono bg-slate-900 border border-slate-700 rounded text-slate-300"
              />
              <button
                type="button"
                onClick={() => setRemoteAudioMuted((v) => !v)}
                className="p-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
                title={remoteAudioMuted ? 'Unmute Remote Audio' : 'Mute Remote Audio'}
              >
                {remoteAudioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  void remoteStageContainerRef.current?.requestFullscreen?.();
                }}
                className="p-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
                title="Fullscreen Remote Screen"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative bg-slate-900 border border-slate-800 rounded-lg overflow-hidden h-64 flex items-center justify-center">
            <video
              ref={remoteVideoRef}
              autoPlay
              muted={remoteAudioMuted}
              playsInline
              className="w-full h-full object-contain"
            />
            {!hasRemoteStream && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 pointer-events-none">
                <Users className="w-8 h-8 text-slate-600 mb-2" />
                <p className="text-xs text-slate-400 max-w-md">
                  {session
                    ? 'Waiting for the remote side to open the HTTPS Invite Link and start sharing their screen.'
                    : 'Create or join an HTTPS enclave room above to view the remote screen.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* DUAL DEDICATED WEB-BASED SEND & RECEIVE ENCLAVES (BIDIRECTIONAL ACCESS) */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* SIDE A / LOCAL DEDICATED WEB SEND & RECEIVE ENCLAVE */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ArrowUpFromLine className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Your Dedicated Web Send &amp; Receive Enclave
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Expose local files/folders for bidirectional peer pull or publish direct HTTPS downloads.
              </p>
            </div>

            <select
              value={uploadAccessMode}
              onChange={(e) =>
                setUploadAccessMode(e.target.value as 'direct_download' | 'on_request')
              }
              aria-label="File access permission mode"
              className="px-2.5 py-1.5 text-[11px] font-medium bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200"
            >
              <option value="direct_download">Access: Instant Bidirectional Pull</option>
              <option value="on_request">Access: Require My Approval</option>
            </select>
          </div>

          {/* File & Folder Staging Controls */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files?.length) {
                void ingestLocalFiles(e.dataTransfer.files);
              }
            }}
            className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-4 text-center space-y-2.5 bg-slate-50/60 dark:bg-slate-950/60"
          >
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Drag &amp; drop files here, or mount a local folder / files into your Send Enclave:
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-indigo-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-indigo-700 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Add Files to Send Box
              </button>
              <button
                type="button"
                onClick={() => void handleMountLocalFolderPicker()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                Mount Bidirectional Folder
              </button>
            </div>
          </div>

          {/* Mounted Outbox List (Both P2P + Published HTTPS Web Enclave) */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Your Mounted Outbox ({localMountedFiles.length} local · {myOutboxHttps.length} HTTPS)
            </h3>

            {localMountedFiles.length === 0 && myOutboxHttps.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center border border-slate-200 dark:border-slate-800 rounded-lg">
                No files mounted in your outgoing enclave yet.
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {localMountedFiles.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-white truncate">
                        {entry.relativePath}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        {formatBytes(entry.sizeBytes)} · SHA256:{entry.sha256.slice(0, 12)} ·{' '}
                        {entry.accessMode}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!dcOpen}
                        onClick={() => void sendFileOverDataChannel(entry)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
                        title="Push directly over WebRTC P2P DataChannel"
                      >
                        <Send className="w-3 h-3" />
                        P2P Push
                      </button>
                      <button
                        type="button"
                        disabled={!session || busy}
                        onClick={() => void handlePublishFileToHttpsEnclave(entry)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-teal-700 text-white rounded hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
                        title="Publish to HTTPS Web Enclave for instant peer download"
                      >
                        <Upload className="w-3 h-3" />
                        HTTPS Publish
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLocalMountedFiles((prev) => prev.filter((f) => f.id !== entry.id))
                        }
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {myOutboxHttps.map((f) => (
                  <div
                    key={f.id}
                    className="p-2.5 rounded-lg border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/30 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-white truncate">
                        [HTTPS Enclave] {f.filename}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        {formatBytes(f.sizeBytes)} · SHA256:{f.sha256.slice(0, 12)} ·{' '}
                        {f.approvedForPeer ? 'Peer Download Ready' : 'Awaiting Your Approval'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!f.approvedForPeer && (
                        <button
                          type="button"
                          onClick={() => void handleRequestOrApproveHttpsFile(f, 'approve')}
                          className="px-2 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700 cursor-pointer"
                        >
                          Approve Peer
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRevokeHttpsFile(f.id)}
                        className="p-1 text-rose-600 hover:text-rose-700 cursor-pointer"
                        title="Revoke from HTTPS Web Enclave"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Dedicated Receive Inbox (Your Side) */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-600" />
              Your Dedicated Receive Inbox ({receivedInbox.length})
            </h3>

            {receivedInbox.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center border border-slate-200 dark:border-slate-800 rounded-lg">
                Files pushed by the remote peer or pulled from their enclave appear here.
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {receivedInbox.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                        <FileCheck2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate">{item.filename}</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        From {item.fromNick} ({item.transport}) · {formatBytes(item.sizeBytes)} ·{' '}
                        {item.verifiedSha256 ? 'SHA-256 VERIFIED' : `SHA256:${item.sha256.slice(0, 10)}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.previewText && (
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          Inspect
                        </button>
                      )}
                      {onSendFileToEvidence && (
                        <button
                          type="button"
                          onClick={() =>
                            onSendFileToEvidence(
                              new File([item.blob], item.filename, { type: item.mimeType })
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          Scan Lineage
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleSaveReceivedToDisk(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-700 text-white rounded hover:bg-emerald-800 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        Save
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* SIDE B / REMOTE PEER DEDICATED ENCLAVE & BIDIRECTIONAL ACCESS BROWSER */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <HardDriveDownload className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                Remote Side&apos;s Exposed File Access &amp; Web Enclave
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Browse files exposed by the remote side over P2P or HTTPS and pull them directly into your Receive Inbox.
              </p>
            </div>
            {session && (
              <button
                type="button"
                onClick={async () => {
                  const res = await fetch(
                    `/api/screenshare/rooms/${encodeURIComponent(session.roomId)}/state`,
                    { headers: { 'X-Enclave-Peer-Token': session.peerToken } }
                  );
                  if (res.ok) {
                    const data = (await res.json()) as { snapshot: RoomSnapshot };
                    setSnapshot(data.snapshot);
                  }
                }}
                className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                title="Refresh Remote Enclave State"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Remote Side's P2P Mounted Files (Live Browser Folder Access) */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Remote Bidirectional Folder Access (P2P DataChannel · {remoteP2pFiles.length})
            </h3>
            {remoteP2pFiles.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center border border-slate-200 dark:border-slate-800 rounded-lg">
                When the remote peer mounts files or a folder on their side, they appear here for live pull.
              </div>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {remoteP2pFiles.map((rf) => (
                  <div
                    key={rf.id}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-white truncate">
                        {rf.relativePath}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        {formatBytes(rf.sizeBytes)} · SHA256:{rf.sha256.slice(0, 12)} · {rf.accessMode}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!dcOpen}
                      onClick={() => handlePullRemoteP2pFile(rf)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <Download className="w-3 h-3" />
                      Pull via P2P
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Remote Side's HTTPS Web Enclave Outbox */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Remote Side&apos;s HTTPS Web Enclave Downloads ({remoteOutboxHttps.length})
            </h3>
            {remoteOutboxHttps.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center border border-slate-200 dark:border-slate-800 rounded-lg">
                No files published to the remote peer&apos;s HTTPS web enclave yet.
              </div>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {remoteOutboxHttps.map((rf) => (
                  <div
                    key={rf.id}
                    className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/30 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-white truncate">
                        {rf.filename}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        From {rf.senderNick} · {formatBytes(rf.sizeBytes)} · SHA256:{rf.sha256.slice(0, 12)}
                      </div>
                    </div>
                    {rf.approvedForPeer ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDownloadFromHttpsEnclave(rf)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-teal-700 text-white rounded hover:bg-teal-800 cursor-pointer shrink-0"
                      >
                        <Download className="w-3 h-3" />
                        HTTPS Receive
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRequestOrApproveHttpsFile(rf, 'request')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-amber-600 text-white rounded hover:bg-amber-700 cursor-pointer shrink-0"
                      >
                        Request Access
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Real-Time Enclave Audit Log */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex-1 flex flex-col">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Encrypted Session &amp; File Transfer Ledger
            </h3>
            <div className="flex-1 bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-[11px] space-y-1.5 max-h-44 overflow-y-auto text-slate-300">
              {!snapshot?.auditLog?.length ? (
                <div className="text-slate-500">
                  Session audit events (joins, screen shares, file hashes &amp; transfers) log here.
                </div>
              ) : (
                snapshot.auditLog.map((ev) => (
                  <div key={ev.id} className="leading-relaxed">
                    <span className="text-slate-500">[{ev.at.slice(11, 19)}]</span>{' '}
                    <span className="text-indigo-400">{ev.side.toUpperCase()}</span>{' '}
                    <span className="text-emerald-400">{ev.action}</span>: {ev.detail}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Safe Plain-Text File Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full max-h-[80vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="text-xs font-mono font-semibold text-slate-900 dark:text-white truncate">
                {previewItem.filename} · SHA256:{previewItem.sha256.slice(0, 16)}
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="px-2.5 py-1 text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded cursor-pointer"
              >
                Close
              </button>
            </div>
            <pre className="p-4 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-auto whitespace-pre-wrap break-words flex-1">
              {previewItem.previewText}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
