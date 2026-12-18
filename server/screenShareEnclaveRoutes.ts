import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';

type EnclaveSide = 'host' | 'guest';

interface VerifiedFirebaseOperator {
  uid: string;
  email: string;
  displayName: string;
}

interface PeerTokenPayload {
  roomId: string;
  peerId: string;
  side: EnclaveSide;
  nick: string;
  uid?: string;
  exp: number;
}

export interface ScreenShareEnclaveFileRecord {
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
  buffer: Buffer;
}

export interface ScreenShareAuditEntry {
  id: string;
  at: string;
  side: EnclaveSide;
  nick: string;
  action:
    | 'ROOM_CREATED'
    | 'PEER_JOINED'
    | 'SCREEN_SHARE_STARTED'
    | 'SCREEN_SHARE_STOPPED'
    | 'HTTPS_FILE_PUBLISHED'
    | 'HTTPS_FILE_DOWNLOADED'
    | 'HTTPS_FILE_REVOKED'
    | 'FILE_ACCESS_REQUESTED'
    | 'FILE_ACCESS_APPROVED';
  detail: string;
}

interface RoomPeerConnection {
  peerId: string;
  ws: WebSocket;
  side: EnclaveSide;
  nick: string;
  sharingScreen: boolean;
  sharingAudio: boolean;
  joinedAt: string;
}

interface ScreenShareRoom {
  roomId: string;
  label: string;
  ownerUid: string;
  ownerEmail: string;
  inviteTokenHash: string;
  passcodeHash: string;
  createdAt: string;
  lastActivityAt: number;
  files: Map<string, ScreenShareEnclaveFileRecord>;
  auditLog: ScreenShareAuditEntry[];
  peers: Map<string, RoomPeerConnection>;
}

const ROOM_ID_RE = /^[a-zA-Z0-9_-]{4,48}$/;
const FILE_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;
const MAX_SINGLE_FILE_BYTES = 20 * 1024 * 1024; // 20 MB per HTTPS relay file
const MAX_ROOM_STORAGE_BYTES = 60 * 1024 * 1024; // 60 MB cap per active room
const MAX_ROOM_FILES = 30;
const ROOM_TTL_MS = 4 * 60 * 60 * 1000;

const SIGNING_SECRET =
  process.env.ENCLAVE_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const rooms = new Map<string, ScreenShareRoom>();

function pruneStaleRooms(): void {
  const now = Date.now();
  for (const [id, room] of rooms.entries()) {
    if (room.peers.size === 0 && now - room.lastActivityAt > ROOM_TTL_MS) {
      rooms.delete(id);
    }
  }
}

function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'utf8');
  const bBuf = Buffer.from(bHex, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function sanitizeFilename(rawName: string): string {
  const base = path.basename(String(rawName || 'enclave-file.bin').replace(/\\/g, '/'));
  const cleaned = base.replace(/[\x00-\x1f\x7f"<>|:*?]/g, '_').trim();
  return (cleaned || 'enclave-file.bin').slice(0, 140);
}

function signPeerToken(payload: PeerTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyPeerToken(token: string): PeerTokenPayload | null {
  if (!token || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!timingSafeHexEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PeerTokenPayload;
    if (!parsed.roomId || !parsed.peerId || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    if (parsed.side !== 'host' && parsed.side !== 'guest') return null;
    return parsed;
  } catch {
    return null;
  }
}

function loadFirebaseWebApiKey(rootDir: string): string {
  try {
    const raw = fs.readFileSync(path.resolve(rootDir, 'firebase-applet-config.json'), 'utf8');
    return (JSON.parse(raw) as { apiKey?: string }).apiKey || '';
  } catch {
    return '';
  }
}

async function verifyFirebaseOperatorToken(
  idToken: string,
  firebaseApiKey: string
): Promise<VerifiedFirebaseOperator | null> {
  if (!idToken || idToken.length > 6000 || !firebaseApiKey) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; displayName?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user.email || !user.emailVerified) return null;
    return {
      uid: user.localId,
      email: user.email,
      displayName: user.displayName || user.email.split('@')[0] || 'Operator',
    };
  } catch {
    return null;
  }
}

function resolveHttpsUrl(req: Request, getAppBaseUrl: (req: Request) => string): {
  baseUrl: string;
  isHttps: boolean;
} {
  const rawBase = getAppBaseUrl(req);
  try {
    const parsed = new URL(rawBase);
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (!isLocal && parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    return {
      baseUrl: parsed.toString().replace(/\/+$/, ''),
      isHttps: parsed.protocol === 'https:' || isLocal,
    };
  } catch {
    return { baseUrl: rawBase, isHttps: rawBase.startsWith('https://') };
  }
}

function serializeFilePublic(file: ScreenShareEnclaveFileRecord) {
  return {
    id: file.id,
    roomId: file.roomId,
    senderSide: file.senderSide,
    senderPeerId: file.senderPeerId,
    senderNick: file.senderNick,
    targetSide: file.targetSide,
    filename: file.filename,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    accessMode: file.accessMode,
    approvedForPeer: file.approvedForPeer,
    uploadedAt: file.uploadedAt,
    downloadPath: `/api/screenshare/rooms/${encodeURIComponent(file.roomId)}/files/${encodeURIComponent(file.id)}/download`,
  };
}

function appendAudit(
  room: ScreenShareRoom,
  entry: Omit<ScreenShareAuditEntry, 'id' | 'at'>
): ScreenShareAuditEntry {
  const full: ScreenShareAuditEntry = {
    id: crypto.randomUUID().slice(0, 12),
    at: new Date().toISOString(),
    ...entry,
  };
  room.auditLog.unshift(full);
  if (room.auditLog.length > 80) room.auditLog.length = 80;
  room.lastActivityAt = Date.now();
  return full;
}

function broadcastRoomEvent(
  room: ScreenShareRoom,
  payload: Record<string, unknown>,
  excludePeerId?: string
): void {
  const serialized = JSON.stringify(payload);
  for (const peer of room.peers.values()) {
    if (excludePeerId && peer.peerId === excludePeerId) continue;
    if (peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(serialized);
    }
  }
}

function getRoomPublicSnapshot(room: ScreenShareRoom, viewerSide: EnclaveSide) {
  const allFiles = [...room.files.values()].map(serializeFilePublic);
  const peers = [...room.peers.values()].map((p) => ({
    peerId: p.peerId,
    side: p.side,
    nick: p.nick,
    sharingScreen: p.sharingScreen,
    sharingAudio: p.sharingAudio,
    joinedAt: p.joinedAt,
  }));
  return {
    roomId: room.roomId,
    label: room.label,
    ownerEmail: room.ownerEmail,
    createdAt: room.createdAt,
    viewerSide,
    peers,
    hostOutbox: allFiles.filter((f) => f.senderSide === 'host'),
    guestOutbox: allFiles.filter((f) => f.senderSide === 'guest'),
    auditLog: room.auditLog.slice(0, 30),
  };
}

export function registerScreenShareEnclaveRoutes(
  app: Express,
  rootDir: string,
  getAppBaseUrl: (req: Request) => string
): void {
  const firebaseApiKey = loadFirebaseWebApiKey(rootDir);

  async function authenticatePeerOrOwner(
    req: Request,
    roomId: string
  ): Promise<{ room: ScreenShareRoom; peer: PeerTokenPayload } | null> {
    const room = rooms.get(roomId);
    if (!room) return null;

    const rawPeerToken = req.header('x-enclave-peer-token') || '';
    if (rawPeerToken) {
      const verifiedPeer = verifyPeerToken(rawPeerToken);
      if (verifiedPeer && verifiedPeer.roomId === roomId) {
        return { room, peer: verifiedPeer };
      }
    }

    const authHeader = req.header('authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const verifiedPeer = verifyPeerToken(token);
      if (verifiedPeer && verifiedPeer.roomId === roomId) {
        return { room, peer: verifiedPeer };
      }
      const op = await verifyFirebaseOperatorToken(token, firebaseApiKey);
      if (op && op.uid === room.ownerUid) {
        return {
          room,
          peer: {
            roomId,
            peerId: `owner-${op.uid.slice(0, 8)}`,
            side: 'host',
            nick: op.displayName,
            uid: op.uid,
            exp: Date.now() + 60 * 60 * 1000,
          },
        };
      }
    }
    return null;
  }

  // ── 1. Create a New HTTPS-Secured Screen Share + Bidirectional File Enclave Room ──
  app.post('/api/screenshare/rooms', async (req: Request, res: Response) => {
    pruneStaleRooms();

    const authHeader = req.header('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const operator = await verifyFirebaseOperatorToken(idToken, firebaseApiKey);
    if (!operator) {
      res.status(401).json({
        error: 'Verified Google sign-in is required to create a new HTTPS Screen Share Enclave.',
      });
      return;
    }

    const body = (req.body ?? {}) as { label?: string; requestedRoomId?: string };
    const cleanId = body.requestedRoomId?.trim();
    const roomId =
      cleanId && ROOM_ID_RE.test(cleanId) && !rooms.has(cleanId)
        ? cleanId
        : `enc-${crypto.randomBytes(4).toString('hex')}`;

    const inviteToken = crypto.randomBytes(18).toString('base64url');
    const passcode = String(crypto.randomInt(100000, 999999));

    const room: ScreenShareRoom = {
      roomId,
      label: String(body.label || 'HTTPS Bidirectional Enclave').trim().slice(0, 80),
      ownerUid: operator.uid,
      ownerEmail: operator.email,
      inviteTokenHash: sha256Hex(inviteToken),
      passcodeHash: sha256Hex(passcode),
      createdAt: new Date().toISOString(),
      lastActivityAt: Date.now(),
      files: new Map(),
      auditLog: [],
      peers: new Map(),
    };

    appendAudit(room, {
      side: 'host',
      nick: operator.displayName,
      action: 'ROOM_CREATED',
      detail: `Created HTTPS secure enclave "${room.label}" (${roomId}).`,
    });

    rooms.set(roomId, room);

    const hostPeerId = `host-${crypto.randomBytes(4).toString('hex')}`;
    const hostPeerToken = signPeerToken({
      roomId,
      peerId: hostPeerId,
      side: 'host',
      nick: operator.displayName,
      uid: operator.uid,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });

    const { baseUrl, isHttps } = resolveHttpsUrl(req, getAppBaseUrl);
    const httpsInviteUrl = `${baseUrl}/?enclaveRoom=${encodeURIComponent(roomId)}&invite=${encodeURIComponent(inviteToken)}`;

    res.status(201).json({
      roomId,
      label: room.label,
      passcode,
      inviteToken,
      httpsInviteUrl,
      isHttps,
      hostPeerId,
      hostPeerToken,
      side: 'host' as EnclaveSide,
      snapshot: getRoomPublicSnapshot(room, 'host'),
    });
  });

  // ── 2. Join Existing Enclave Room (Host via Firebase Auth OR Guest via Cryptographic HTTPS Invite Token / Passcode) ──
  app.post('/api/screenshare/rooms/:roomId/join', async (req: Request, res: Response) => {
    pruneStaleRooms();
    const roomId = String(req.params.roomId || '').trim();
    if (!ROOM_ID_RE.test(roomId)) {
      res.status(400).json({ error: 'Invalid room ID format.' });
      return;
    }

    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Screen share enclave room not found or expired.' });
      return;
    }

    const body = (req.body ?? {}) as {
      inviteToken?: string;
      passcode?: string;
      nick?: string;
      preferredSide?: EnclaveSide;
    };

    const authHeader = req.header('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const operator = idToken ? await verifyFirebaseOperatorToken(idToken, firebaseApiKey) : null;

    const isOwner = Boolean(operator && operator.uid === room.ownerUid);
    const validInvite =
      typeof body.inviteToken === 'string' &&
      body.inviteToken.trim().length > 0 &&
      timingSafeHexEqual(sha256Hex(body.inviteToken.trim()), room.inviteTokenHash);
    const validPasscode =
      typeof body.passcode === 'string' &&
      body.passcode.trim().length > 0 &&
      timingSafeHexEqual(sha256Hex(body.passcode.trim()), room.passcodeHash);

    if (!isOwner && !validInvite && !validPasscode) {
      res.status(401).json({
        error: 'Valid HTTPS invite link, 6-digit passcode, or owner sign-in is required to join.',
      });
      return;
    }

    const assignedSide: EnclaveSide =
      isOwner && body.preferredSide !== 'guest' ? 'host' : 'guest';
    const cleanNick =
      String(
        body.nick ||
          operator?.displayName ||
          (assignedSide === 'host' ? 'Host Operator' : 'Remote Peer')
      )
        .trim()
        .slice(0, 40) || (assignedSide === 'host' ? 'Host Operator' : 'Remote Peer');

    const peerId = `${assignedSide}-${crypto.randomBytes(4).toString('hex')}`;
    const peerToken = signPeerToken({
      roomId,
      peerId,
      side: assignedSide,
      nick: cleanNick,
      uid: operator?.uid,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });

    appendAudit(room, {
      side: assignedSide,
      nick: cleanNick,
      action: 'PEER_JOINED',
      detail: `${cleanNick} joined as ${assignedSide.toUpperCase()} over HTTPS.`,
    });

    broadcastRoomEvent(room, {
      type: 'enclave:audit',
      entry: room.auditLog[0],
    });

    res.json({
      roomId,
      label: room.label,
      peerId,
      peerToken,
      side: assignedSide,
      nick: cleanNick,
      snapshot: getRoomPublicSnapshot(room, assignedSide),
    });
  });

  // ── 3. Get Current Room & Bidirectional File Enclave State ──
  app.get('/api/screenshare/rooms/:roomId/state', async (req: Request, res: Response) => {
    const roomId = String(req.params.roomId || '').trim();
    const auth = await authenticatePeerOrOwner(req, roomId);
    if (!auth) {
      res.status(401).json({ error: 'Authorized enclave session required.' });
      return;
    }
    res.json({ snapshot: getRoomPublicSnapshot(auth.room, auth.peer.side) });
  });

  // ── 4. Upload / Publish File to Side's Dedicated Web Send Enclave (HTTPS) ──
  app.post('/api/screenshare/rooms/:roomId/files', async (req: Request, res: Response) => {
    const roomId = String(req.params.roomId || '').trim();
    const auth = await authenticatePeerOrOwner(req, roomId);
    if (!auth) {
      res.status(401).json({ error: 'Authorized enclave session required to publish files.' });
      return;
    }

    const { room, peer } = auth;
    const body = (req.body ?? {}) as {
      filename?: string;
      mimeType?: string;
      base64Content?: string;
      targetSide?: 'host' | 'guest' | 'both';
      accessMode?: 'direct_download' | 'on_request';
    };

    if (typeof body.base64Content !== 'string' || !body.base64Content.length) {
      res.status(400).json({ error: 'File payload (base64Content) is required.' });
      return;
    }

    const cleanB64 = body.base64Content.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanB64, 'base64');

    if (buffer.length === 0 || buffer.length > MAX_SINGLE_FILE_BYTES) {
      res.status(400).json({
        error: `File size must be between 1 byte and ${Math.round(MAX_SINGLE_FILE_BYTES / (1024 * 1024))} MB per HTTPS enclave upload.`,
      });
      return;
    }

    if (room.files.size >= MAX_ROOM_FILES) {
      res.status(400).json({ error: 'Room enclave file limit reached. Remove older files first.' });
      return;
    }

    let currentBytes = 0;
    for (const f of room.files.values()) currentBytes += f.sizeBytes;
    if (currentBytes + buffer.length > MAX_ROOM_STORAGE_BYTES) {
      res.status(400).json({ error: 'Room HTTPS storage quota exceeded (60 MB max).' });
      return;
    }

    const filename = sanitizeFilename(body.filename || 'shared-file.bin');
    const mimeType = String(body.mimeType || 'application/octet-stream').slice(0, 100);
    const accessMode = body.accessMode === 'on_request' ? 'on_request' : 'direct_download';
    const targetSide =
      body.targetSide === 'host' || body.targetSide === 'guest' ? body.targetSide : 'both';

    const record: ScreenShareEnclaveFileRecord = {
      id: `ef-${crypto.randomBytes(6).toString('hex')}`,
      roomId,
      senderSide: peer.side,
      senderPeerId: peer.peerId,
      senderNick: peer.nick,
      targetSide,
      filename,
      mimeType,
      sizeBytes: buffer.length,
      sha256: sha256Hex(buffer),
      accessMode,
      approvedForPeer: accessMode === 'direct_download',
      uploadedAt: new Date().toISOString(),
      buffer,
    };

    room.files.set(record.id, record);
    const audit = appendAudit(room, {
      side: peer.side,
      nick: peer.nick,
      action: 'HTTPS_FILE_PUBLISHED',
      detail: `Published "${filename}" (${record.sizeBytes} bytes, ${accessMode}) to ${peer.side.toUpperCase()} web enclave.`,
    });

    const serialized = serializeFilePublic(record);
    broadcastRoomEvent(room, {
      type: 'enclave:file-added',
      file: serialized,
      audit,
    });

    res.status(201).json({ file: serialized });
  });

  // ── 5. Approve or Request Access to a Bidirectional File ──
  app.post(
    '/api/screenshare/rooms/:roomId/files/:fileId/access',
    async (req: Request, res: Response) => {
      const roomId = String(req.params.roomId || '').trim();
      const fileId = String(req.params.fileId || '').trim();
      if (!FILE_ID_RE.test(fileId)) {
        res.status(400).json({ error: 'Invalid file ID.' });
        return;
      }

      const auth = await authenticatePeerOrOwner(req, roomId);
      if (!auth) {
        res.status(401).json({ error: 'Authorized enclave session required.' });
        return;
      }

      const { room, peer } = auth;
      const file = room.files.get(fileId);
      if (!file) {
        res.status(404).json({ error: 'File not found in enclave.' });
        return;
      }

      const action = (req.body as { action?: string } | undefined)?.action;
      if (action === 'approve') {
        if (file.senderSide !== peer.side && peer.side !== 'host') {
          res.status(403).json({ error: 'Only the file publisher can approve download access.' });
          return;
        }
        file.approvedForPeer = true;
        const audit = appendAudit(room, {
          side: peer.side,
          nick: peer.nick,
          action: 'FILE_ACCESS_APPROVED',
          detail: `Approved peer download for "${file.filename}".`,
        });
        const serialized = serializeFilePublic(file);
        broadcastRoomEvent(room, { type: 'enclave:file-updated', file: serialized, audit });
        res.json({ file: serialized });
        return;
      }

      // Otherwise treat as peer requesting access
      const audit = appendAudit(room, {
        side: peer.side,
        nick: peer.nick,
        action: 'FILE_ACCESS_REQUESTED',
        detail: `${peer.nick} (${peer.side.toUpperCase()}) requested access to "${file.filename}".`,
      });
      broadcastRoomEvent(room, {
        type: 'enclave:file-requested',
        fileId: file.id,
        filename: file.filename,
        requestedBySide: peer.side,
        requestedByNick: peer.nick,
        audit,
      });
      res.json({ ok: true, file: serializeFilePublic(file) });
    }
  );

  // ── 6. Dedicated HTTPS Enclave File Download ──
  app.get(
    '/api/screenshare/rooms/:roomId/files/:fileId/download',
    async (req: Request, res: Response) => {
      const roomId = String(req.params.roomId || '').trim();
      const fileId = String(req.params.fileId || '').trim();
      if (!FILE_ID_RE.test(fileId)) {
        res.status(400).json({ error: 'Invalid file ID.' });
        return;
      }

      const auth = await authenticatePeerOrOwner(req, roomId);
      if (!auth) {
        res.status(401).json({ error: 'Authorized enclave session required for download.' });
        return;
      }

      const { room, peer } = auth;
      const file = room.files.get(fileId);
      if (!file) {
        res.status(404).json({ error: 'File not found in enclave.' });
        return;
      }

      if (file.senderSide !== peer.side && !file.approvedForPeer) {
        res.status(403).json({
          error: 'File owner approval required before downloading this file.',
        });
        return;
      }

      const audit = appendAudit(room, {
        side: peer.side,
        nick: peer.nick,
        action: 'HTTPS_FILE_DOWNLOADED',
        detail: `${peer.nick} (${peer.side.toUpperCase()}) downloaded "${file.filename}" via HTTPS enclave.`,
      });
      broadcastRoomEvent(room, { type: 'enclave:audit', entry: audit });

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-File-SHA256', file.sha256);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${file.filename.replace(/"/g, '')}"`
      );
      res.send(file.buffer);
    }
  );

  // ── 7. Revoke / Delete Published File from Enclave ──
  app.delete(
    '/api/screenshare/rooms/:roomId/files/:fileId',
    async (req: Request, res: Response) => {
      const roomId = String(req.params.roomId || '').trim();
      const fileId = String(req.params.fileId || '').trim();
      const auth = await authenticatePeerOrOwner(req, roomId);
      if (!auth) {
        res.status(401).json({ error: 'Authorized enclave session required.' });
        return;
      }
      const { room, peer } = auth;
      const file = room.files.get(fileId);
      if (!file) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      if (file.senderSide !== peer.side && peer.side !== 'host') {
        res.status(403).json({ error: 'Only the sender or host can revoke this file.' });
        return;
      }
      room.files.delete(fileId);
      const audit = appendAudit(room, {
        side: peer.side,
        nick: peer.nick,
        action: 'HTTPS_FILE_REVOKED',
        detail: `Revoked "${file.filename}" from ${file.senderSide.toUpperCase()} enclave.`,
      });
      broadcastRoomEvent(room, { type: 'enclave:file-removed', fileId, audit });
      res.json({ ok: true });
    }
  );
}

// ── 8. Real-Time WebSocket Signaling & Bidirectional Data-Channel Coordination (/ws/screenshare) ──
export function createScreenShareWebSocketServer(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws: WebSocket, req) => {
    const urlObj = new URL(
      req.url || '/ws/screenshare',
      `http://${req.headers.host || 'localhost'}`
    );
    const peerToken = urlObj.searchParams.get('peerToken') || '';
    const verified = verifyPeerToken(peerToken);

    if (!verified) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'error', error: 'Invalid or expired peer token.' }));
      }
      ws.close(4001, 'Unauthorized');
      return;
    }

    const room = rooms.get(verified.roomId);
    if (!room) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'error', error: 'Enclave room no longer exists.' }));
      }
      ws.close(4004, 'Room Not Found');
      return;
    }

    const conn: RoomPeerConnection = {
      peerId: verified.peerId,
      ws,
      side: verified.side,
      nick: verified.nick,
      sharingScreen: false,
      sharingAudio: false,
      joinedAt: new Date().toISOString(),
    };

    room.peers.set(verified.peerId, conn);
    room.lastActivityAt = Date.now();

    // Send initial authoritative room snapshot
    ws.send(
      JSON.stringify({
        type: 'enclave:init',
        selfPeerId: conn.peerId,
        selfSide: conn.side,
        snapshot: getRoomPublicSnapshot(room, conn.side),
      })
    );

    // Notify everyone else in the room
    broadcastRoomEvent(
      room,
      {
        type: 'enclave:peers',
        peers: [...room.peers.values()].map((p) => ({
          peerId: p.peerId,
          side: p.side,
          nick: p.nick,
          sharingScreen: p.sharingScreen,
          sharingAudio: p.sharingAudio,
          joinedAt: p.joinedAt,
        })),
      }
    );

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        const type = String(msg.type || '');
        room.lastActivityAt = Date.now();

        // Relay WebRTC SDP Offer / Answer / ICE Candidate to peer(s)
        if (type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice') {
          const targetPeerId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : null;
          const outPayload = {
            type,
            fromPeerId: conn.peerId,
            fromSide: conn.side,
            fromNick: conn.nick,
            payload: msg.payload,
          };
          if (targetPeerId) {
            const target = room.peers.get(targetPeerId);
            if (target && target.peerId !== conn.peerId && target.ws.readyState === WebSocket.OPEN) {
              target.ws.send(JSON.stringify(outPayload));
            }
          } else {
            broadcastRoomEvent(room, outPayload, conn.peerId);
          }
          return;
        }

        // Track live screen share / audio state
        if (type === 'screen:state') {
          conn.sharingScreen = Boolean(msg.sharingScreen);
          conn.sharingAudio = Boolean(msg.sharingAudio);
          const audit = appendAudit(room, {
            side: conn.side,
            nick: conn.nick,
            action: conn.sharingScreen ? 'SCREEN_SHARE_STARTED' : 'SCREEN_SHARE_STOPPED',
            detail: `${conn.nick} (${conn.side.toUpperCase()}) ${
              conn.sharingScreen ? 'started' : 'stopped'
            } encrypted screen share.`,
          });
          broadcastRoomEvent(room, {
            type: 'enclave:peers',
            peers: [...room.peers.values()].map((p) => ({
              peerId: p.peerId,
              side: p.side,
              nick: p.nick,
              sharingScreen: p.sharingScreen,
              sharingAudio: p.sharingAudio,
              joinedAt: p.joinedAt,
            })),
            audit,
          });
          return;
        }

        // Broadcast P2P exposed folder/file manifest metadata (no bytes touch server!)
        if (type === 'enclave:p2p-manifest') {
          const files = Array.isArray(msg.files) ? msg.files.slice(0, 100) : [];
          broadcastRoomEvent(
            room,
            {
              type: 'enclave:p2p-manifest',
              fromPeerId: conn.peerId,
              fromSide: conn.side,
              fromNick: conn.nick,
              files,
            },
            conn.peerId
          );
          return;
        }
      } catch {
        // Ignore malformed WebSocket frames
      }
    });

    ws.on('close', () => {
      room.peers.delete(conn.peerId);
      broadcastRoomEvent(room, {
        type: 'enclave:peers',
        peers: [...room.peers.values()].map((p) => ({
          peerId: p.peerId,
          side: p.side,
          nick: p.nick,
          sharingScreen: p.sharingScreen,
          sharingAudio: p.sharingAudio,
          joinedAt: p.joinedAt,
        })),
      });
    });
  });

  return wss;
}
