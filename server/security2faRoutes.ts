import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Express, Request, Response } from 'express';
import QRCode from 'qrcode';
import { verifyFirebaseOperator } from './geminiSingularityRoutes.ts';

export type SecurityActionScope =
  | 'app_unlock'
  | 'vault_access'
  | 'adb_bridge'
  | 'policy_change'
  | 'export_bundle'
  | 'external_verify'
  | 'crystalline_clearance'
  | 'key_rotation'
  | 'crypt_admission';

export type SecurityVerificationMethod = 'totp' | 'backup_code' | 'phone_otp';

export type SecurityAuditOutcome = 'SUCCESS' | 'FAILED' | 'LOCKED' | 'INFO';

export type SecurityAuditEventType =
  | 'totp_setup'
  | 'totp_activated'
  | 'totp_disabled'
  | 'challenge_issued'
  | 'challenge_verified'
  | 'challenge_failed'
  | 'backup_used'
  | 'backup_regenerated'
  | 'policy_updated'
  | 'session_locked'
  | 'external_verify';

export interface SecurityGuardPolicy {
  guardVaultAccess: boolean;
  guardAdbBridge: boolean;
  guardPolicyChanges: boolean;
  guardExports: boolean;
  guardSessionLock: boolean;
  guardCrystallineClearance: boolean;
  guardKeyRotation: boolean;
  guardCryptAdmission: boolean;
  sessionTtlMinutes: number;
}

interface BackupCodeEntry {
  id: string;
  salt: string;
  hashHex: string;
  usedAt: string | null;
}

interface VerifierClientEntry {
  id: string;
  label: string;
  keyPrefix: string;
  keyHashHex: string;
  createdAt: string;
  lastUsedAt: string | null;
}

interface SecurityAuditEntry {
  id: string;
  eventType: SecurityAuditEventType;
  method: SecurityVerificationMethod | 'system' | 'token_introspect';
  outcome: SecurityAuditOutcome;
  actionScope: SecurityActionScope | 'security_center';
  targetLabel: string;
  summary: string;
  receiptHash: string;
  timestamp: string;
}

interface UserSecurityState {
  uid: string;
  email: string;
  totpEnabled: boolean;
  totpIssuer: string;
  totpAccountLabel: string;
  totpSecretBase32: string | null;
  totpFingerprint: string;
  totpEnrolledAt: string | null;
  lastAcceptedTotpStep: number | null;
  pendingTotpSecretBase32: string | null;
  pendingTotpIssuer: string | null;
  pendingTotpAccountLabel: string | null;
  pendingTotpCreatedAt: number | null;
  backupCodes: BackupCodeEntry[];
  backupCodesGeneratedAt: string | null;
  phoneE164: string | null;
  phoneMasked: string | null;
  phoneVerified: boolean;
  policy: SecurityGuardPolicy;
  failedAttempts: number;
  lockedUntilMs: number;
  revocationEpoch: number;
  lastVerifiedAt: string | null;
  verifierClients: VerifierClientEntry[];
  auditLog: SecurityAuditEntry[];
}

interface VerificationChallenge {
  challengeId: string;
  uid: string;
  actionScope: SecurityActionScope;
  targetLabel: string;
  clientId: string | null;
  createdAtMs: number;
  expiresAtMs: number;
  consumedAt: string | null;
  attempts: number;
  phoneOtpSalt: string | null;
  phoneOtpHashHex: string | null;
  phoneOtpMasked: string | null;
}

interface AssuranceTokenPayload {
  typ: 'nexus_2fa_assurance';
  uid: string;
  email: string;
  scope: SecurityActionScope;
  method: SecurityVerificationMethod;
  epoch: number;
  iat: number;
  exp: number;
  jti: string;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const PENDING_SETUP_TTL_MS = 15 * 60 * 1000;
const MAX_CHALLENGE_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 25;

const VALID_SCOPES = new Set<SecurityActionScope>([
  'app_unlock',
  'vault_access',
  'adb_bridge',
  'policy_change',
  'export_bundle',
  'external_verify',
  'crystalline_clearance',
  'key_rotation',
  'crypt_admission',
]);

const DEFAULT_POLICY: SecurityGuardPolicy = {
  guardVaultAccess: true,
  guardAdbBridge: true,
  guardPolicyChanges: true,
  guardExports: false,
  guardSessionLock: false,
  guardCrystallineClearance: true,
  guardKeyRotation: true,
  guardCryptAdmission: true,
  sessionTtlMinutes: 30,
};

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getRuntimeKeyFilePath(): string {
  return path.join(os.tmpdir(), 'nexus-security-2fa-runtime.key');
}

function getVaultFilePath(): string {
  return path.join(os.tmpdir(), 'nexus-security-2fa-vault.enc.json');
}

function getMasterKey(): Buffer {
  const configured =
    process.env.SECURITY_2FA_MASTER_KEY?.trim() || process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(`nexus-2fa:${configured}`).digest();
  }
  const keyPath = getRuntimeKeyFilePath();
  try {
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, generated.toString('hex'), { mode: 0o600 });
    return generated;
  } catch {
    return EPHEMERAL_FALLBACK_KEY;
  }
}

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(raw: string): Buffer {
  const normalized = raw.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of normalized) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpCode(secretBase32: string, stepCounter: number): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(stepCounter / 0x100000000);
  const low = stepCounter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

function verifyTotpCodeWithWindow(
  secretBase32: string,
  candidateCode: string,
  lastAcceptedStep: number | null,
  windowSteps = 1
): { valid: boolean; matchedStep: number | null; replayRejected: boolean } {
  const cleaned = candidateCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) {
    return { valid: false, matchedStep: null, replayRejected: false };
  }
  const currentStep = Math.floor(Date.now() / 1000 / TOTP_PERIOD_SECONDS);
  const candidateBuf = Buffer.from(cleaned, 'utf8');

  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = generateTotpCode(secretBase32, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(expectedBuf, candidateBuf)
    ) {
      if (lastAcceptedStep !== null && step <= lastAcceptedStep) {
        return { valid: false, matchedStep: step, replayRejected: true };
      }
      return { valid: true, matchedStep: step, replayRejected: false };
    }
  }
  return { valid: false, matchedStep: null, replayRejected: false };
}

function generateBackupCodes(count = 8): {
  plaintextCodes: string[];
  entries: BackupCodeEntry[];
} {
  const plaintextCodes: string[] = [];
  const entries: BackupCodeEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    const rawBytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += BACKUP_ALPHABET[rawBytes[j] % BACKUP_ALPHABET.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = crypto.scryptSync(raw, salt, 32).toString('hex');
    plaintextCodes.push(formatted);
    entries.push({
      id: `bk_${crypto.randomBytes(6).toString('hex')}`,
      salt,
      hashHex,
      usedAt: null,
    });
  }
  return { plaintextCodes, entries };
}

function normalizeBackupCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function verifyAndConsumeBackupCode(
  entries: BackupCodeEntry[],
  candidateRaw: string
): BackupCodeEntry | null {
  const normalized = normalizeBackupCode(candidateRaw);
  if (normalized.length !== 8) return null;

  for (const entry of entries) {
    if (entry.usedAt) continue;
    const expectedBuf = Buffer.from(entry.hashHex, 'hex');
    const actualBuf = crypto.scryptSync(normalized, entry.salt, 32);
    if (
      expectedBuf.length === actualBuf.length &&
      crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      entry.usedAt = new Date().toISOString();
      return entry;
    }
  }
  return null;
}

function buildOtpAuthUri(issuer: string, accountLabel: string, secretBase32: string): string {
  const cleanIssuer = issuer.trim().slice(0, 64) || 'Nexus Studio';
  const cleanAccount = accountLabel.trim().slice(0, 120) || 'operator';
  const label = `${encodeURIComponent(cleanIssuer)}:${encodeURIComponent(cleanAccount)}`;
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer: cleanIssuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function computeSecretFingerprint(secretBase32: string): string {
  return crypto
    .createHash('sha256')
    .update(`totp-fp:${secretBase32}`)
    .digest('hex');
}

function maskPhoneNumber(e164: string): string {
  const last4 = e164.slice(-4);
  const prefix = e164.length > 10 ? e164.slice(0, e164.length - 10) : e164.slice(0, 2);
  return `${prefix} ••• ••• ${last4}`;
}

function normalizePhoneE164(raw: string): string | null {
  const cleaned = raw.replace(/[\s().-]+/g, '').trim();
  const withPlus = cleaned.startsWith('+')
    ? cleaned
    : cleaned.length === 10 && /^[2-9]/.test(cleaned)
      ? `+1${cleaned}`
      : `+${cleaned}`;
  if (!/^\+[1-9][0-9]{7,14}$/.test(withPlus)) return null;
  return withPlus;
}

function signAssuranceToken(payload: AssuranceTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getMasterKey())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAssuranceToken(token: string): {
  valid: boolean;
  payload: AssuranceTokenPayload | null;
  reason?: string;
} {
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) {
    return { valid: false, payload: null, reason: 'Malformed token format.' };
  }
  const encoded = trimmed.slice(0, dotIdx);
  const sig = trimmed.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getMasterKey())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return { valid: false, payload: null, reason: 'Signature verification failed.' };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as AssuranceTokenPayload;
    if (parsed.typ !== 'nexus_2fa_assurance' || !parsed.uid || !parsed.exp) {
      return { valid: false, payload: null, reason: 'Invalid token claims.' };
    }
    if (Date.now() > parsed.exp * 1000) {
      return { valid: false, payload: parsed, reason: '2FA assurance token expired.' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, payload: null, reason: 'Unable to decode token claims.' };
  }
}

const sharedUserStates = new Map<string, UserSecurityState>();

export function verifyOperatorSecurityClearance(
  uid: string,
  token: string | undefined,
  guardKey:
    | 'guardCrystallineClearance'
    | 'guardKeyRotation'
    | 'guardCryptAdmission'
    | 'guardPolicyChanges',
  requiredScope?: SecurityActionScope
): {
  allowed: boolean;
  totpEnrolled: boolean;
  guardEnabled: boolean;
  clearanceActive: boolean;
  method?: SecurityVerificationMethod;
  expiresAt?: string;
  reason?: string;
} {
  const st = sharedUserStates.get(uid);
  const totpEnrolled = Boolean(st?.totpEnabled);
  const guardEnabled = st ? Boolean(st.policy[guardKey] ?? true) : true;

  // If 2FA is not enrolled yet or this guard is switched off in Security Center, verified Firebase Auth operator passes
  if (!totpEnrolled || !guardEnabled) {
    return {
      allowed: true,
      totpEnrolled,
      guardEnabled,
      clearanceActive: !totpEnrolled ? false : true,
    };
  }

  const rawToken = String(token || '').trim();
  if (!rawToken) {
    return {
      allowed: false,
      totpEnrolled,
      guardEnabled,
      clearanceActive: false,
      reason: 'Active Security Center 2FA clearance token is required for this classified operation.',
    };
  }

  const verified = verifyAssuranceToken(rawToken);
  if (!verified.valid || !verified.payload) {
    return {
      allowed: false,
      totpEnrolled,
      guardEnabled,
      clearanceActive: false,
      reason: verified.reason || 'Security clearance token invalid or expired.',
    };
  }
  if (verified.payload.uid !== uid) {
    return {
      allowed: false,
      totpEnrolled,
      guardEnabled,
      clearanceActive: false,
      reason: 'Clearance token does not match the signed-in operator.',
    };
  }
  if (st && verified.payload.epoch !== st.revocationEpoch) {
    return {
      allowed: false,
      totpEnrolled,
      guardEnabled,
      clearanceActive: false,
      reason: 'Security clearance was revoked by Security Center session lockdown.',
    };
  }
  if (
    requiredScope &&
    verified.payload.scope !== 'app_unlock' &&
    verified.payload.scope !== 'crystalline_clearance' &&
    verified.payload.scope !== requiredScope
  ) {
    return {
      allowed: false,
      totpEnrolled,
      guardEnabled,
      clearanceActive: false,
      reason: `Clearance scope "${verified.payload.scope}" does not cover "${requiredScope}".`,
    };
  }

  return {
    allowed: true,
    totpEnrolled,
    guardEnabled,
    clearanceActive: true,
    method: verified.payload.method,
    expiresAt: new Date(verified.payload.exp * 1000).toISOString(),
  };
}

export function registerSecurity2faRoutes(app: Express, rootDir: string): void {
  const userStates = sharedUserStates;
  const challenges = new Map<string, VerificationChallenge>();
  const rateBuckets = new Map<string, number[]>();

  function loadPersistedVault(): void {
    const vaultPath = getVaultFilePath();
    if (!fs.existsSync(vaultPath)) return;
    try {
      const envelope = JSON.parse(fs.readFileSync(vaultPath, 'utf8')) as {
        iv?: string;
        tag?: string;
        ciphertext?: string;
      };
      if (!envelope.iv || !envelope.tag || !envelope.ciphertext) return;
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        getMasterKey(),
        Buffer.from(envelope.iv, 'base64')
      );
      decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const parsed = JSON.parse(plain) as { users?: UserSecurityState[] };
      if (Array.isArray(parsed.users)) {
        for (const u of parsed.users) {
          if (u?.uid) {
            userStates.set(u.uid, u);
          }
        }
      }
    } catch {
      // Encrypted vault may belong to an earlier ephemeral key; start clean
    }
  }

  function persistVault(): void {
    const vaultPath = getVaultFilePath();
    try {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', getMasterKey(), iv);
      const plain = JSON.stringify({ users: Array.from(userStates.values()) });
      const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      fs.writeFileSync(
        vaultPath,
        JSON.stringify({
          v: 1,
          iv: iv.toString('base64'),
          tag: tag.toString('base64'),
          ciphertext: encrypted.toString('base64'),
        }),
        { mode: 0o600 }
      );
    } catch {
      // Non-fatal in read-only filesystems
    }
  }

  loadPersistedVault();

  function getOrCreateUserState(uid: string, email: string): UserSecurityState {
    let st = userStates.get(uid);
    if (!st) {
      st = {
        uid,
        email,
        totpEnabled: false,
        totpIssuer: 'Nexus Forensic Studio',
        totpAccountLabel: email,
        totpSecretBase32: null,
        totpFingerprint: '',
        totpEnrolledAt: null,
        lastAcceptedTotpStep: null,
        pendingTotpSecretBase32: null,
        pendingTotpIssuer: null,
        pendingTotpAccountLabel: null,
        pendingTotpCreatedAt: null,
        backupCodes: [],
        backupCodesGeneratedAt: null,
        phoneE164: null,
        phoneMasked: null,
        phoneVerified: false,
        policy: { ...DEFAULT_POLICY },
        failedAttempts: 0,
        lockedUntilMs: 0,
        revocationEpoch: 1,
        lastVerifiedAt: null,
        verifierClients: [],
        auditLog: [],
      };
      userStates.set(uid, st);
    } else if (email && st.email !== email) {
      st.email = email;
    }
    return st;
  }

  function appendAuditEvent(
    st: UserSecurityState,
    params: {
      eventType: SecurityAuditEventType;
      method: SecurityAuditEntry['method'];
      outcome: SecurityAuditOutcome;
      actionScope: SecurityAuditEntry['actionScope'];
      targetLabel: string;
      summary: string;
    }
  ): SecurityAuditEntry {
    const timestamp = new Date().toISOString();
    const id = `sec-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const prevHash = st.auditLog[0]?.receiptHash || '0'.repeat(64);
    const receiptHash = crypto
      .createHash('sha256')
      .update(
        `${id}|${st.uid}|${params.eventType}|${params.outcome}|${params.actionScope}|${timestamp}|${prevHash}`
      )
      .digest('hex');

    const entry: SecurityAuditEntry = {
      id,
      eventType: params.eventType,
      method: params.method,
      outcome: params.outcome,
      actionScope: params.actionScope,
      targetLabel: params.targetLabel.slice(0, 140),
      summary: params.summary.slice(0, 400),
      receiptHash,
      timestamp,
    };
    st.auditLog = [entry, ...st.auditLog].slice(0, 120);
    return entry;
  }

  function checkRateLimit(bucketKey: string): boolean {
    const now = Date.now();
    const recent = (rateBuckets.get(bucketKey) || []).filter(
      (ts) => now - ts < RATE_WINDOW_MS
    );
    if (recent.length >= RATE_MAX_REQUESTS) {
      rateBuckets.set(bucketKey, recent);
      return false;
    }
    recent.push(now);
    rateBuckets.set(bucketKey, recent);
    return true;
  }

  function pruneExpiredChallenges(): void {
    const now = Date.now();
    for (const [id, ch] of challenges.entries()) {
      if (now - ch.createdAtMs > CHALLENGE_TTL_MS * 3) {
        challenges.delete(id);
      }
    }
  }

  function serializePublicStatus(st: UserSecurityState) {
    const now = Date.now();
    const lockedRemainingSeconds =
      st.lockedUntilMs > now ? Math.ceil((st.lockedUntilMs - now) / 1000) : 0;
    const backupCodesRemaining = st.backupCodes.filter((c) => !c.usedAt).length;
    return {
      uid: st.uid,
      email: st.email,
      totpEnabled: st.totpEnabled,
      totpIssuer: st.totpIssuer,
      totpAccountLabel: st.totpAccountLabel,
      totpFingerprint: st.totpFingerprint,
      totpEnrolledAt: st.totpEnrolledAt,
      pendingTotpSetup: Boolean(
        st.pendingTotpSecretBase32 &&
          st.pendingTotpCreatedAt &&
          now - st.pendingTotpCreatedAt < PENDING_SETUP_TTL_MS
      ),
      backupCodesRemaining,
      backupCodesTotal: st.backupCodes.length,
      backupCodesGeneratedAt: st.backupCodesGeneratedAt,
      phone2faEnabled: st.phoneVerified,
      phoneMasked: st.phoneMasked,
      policy: st.policy,
      failedAttempts: st.failedAttempts,
      locked: lockedRemainingSeconds > 0,
      lockedRemainingSeconds,
      revocationEpoch: st.revocationEpoch,
      lastVerifiedAt: st.lastVerifiedAt,
      verifierClients: st.verifierClients.map((c) => ({
        id: c.id,
        label: c.label,
        keyPrefix: c.keyPrefix,
        createdAt: c.createdAt,
        lastUsedAt: c.lastUsedAt,
      })),
      auditLog: st.auditLog.slice(0, 60),
    };
  }

  function findClientByApiKey(rawKey: string): {
    st: UserSecurityState;
    client: VerifierClientEntry;
  } | null {
    const trimmed = rawKey.trim();
    if (!trimmed.startsWith('nx2fa_') || trimmed.length < 24 || trimmed.length > 128) {
      return null;
    }
    const candidateHash = crypto
      .createHmac('sha256', getMasterKey())
      .update(trimmed)
      .digest('hex');
    const candidateBuf = Buffer.from(candidateHash, 'hex');

    for (const st of userStates.values()) {
      for (const client of st.verifierClients) {
        const expectedBuf = Buffer.from(client.keyHashHex, 'hex');
        if (
          expectedBuf.length === candidateBuf.length &&
          crypto.timingSafeEqual(expectedBuf, candidateBuf)
        ) {
          return { st, client };
        }
      }
    }
    return null;
  }

  function hasTwilioConfig(): boolean {
    return Boolean(
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
        process.env.TWILIO_AUTH_TOKEN?.trim() &&
        process.env.TWILIO_FROM_NUMBER?.trim()
    );
  }

  async function resolveAuthActor(
    req: Request
  ): Promise<{ st: UserSecurityState; clientId: string | null } | null> {
    const apiKeyHeader = req.header('x-nexus-2fa-client-key');
    if (apiKeyHeader) {
      const matched = findClientByApiKey(apiKeyHeader);
      if (matched) {
        matched.client.lastUsedAt = new Date().toISOString();
        return { st: matched.st, clientId: matched.client.id };
      }
      return null;
    }
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) return null;
    return { st: getOrCreateUserState(operator.uid, operator.email), clientId: null };
  }

  // ── 1. Security Posture & 2FA Status ──
  app.get('/api/security/2fa/status', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);

    const tokenHeader = req.header('x-nexus-2fa-token');
    let activeAssurance: {
      valid: boolean;
      scope?: SecurityActionScope;
      method?: SecurityVerificationMethod;
      expiresAt?: string;
      remainingSeconds?: number;
      reason?: string;
    } = { valid: false };

    if (tokenHeader) {
      const verified = verifyAssuranceToken(tokenHeader);
      if (
        verified.valid &&
        verified.payload &&
        verified.payload.uid === st.uid &&
        verified.payload.epoch === st.revocationEpoch
      ) {
        const remainingSeconds = Math.max(
          0,
          Math.floor(verified.payload.exp - Date.now() / 1000)
        );
        activeAssurance = {
          valid: remainingSeconds > 0,
          scope: verified.payload.scope,
          method: verified.payload.method,
          expiresAt: new Date(verified.payload.exp * 1000).toISOString(),
          remainingSeconds,
        };
      } else {
        activeAssurance = {
          valid: false,
          reason:
            verified.payload && verified.payload.epoch !== st.revocationEpoch
              ? 'Session assurance was revoked by lockdown.'
              : verified.reason || 'Assurance token invalid.',
        };
      }
    }

    const persistentSigningKeyConfigured = Boolean(
      process.env.SECURITY_2FA_MASTER_KEY?.trim() || process.env.SESSION_SECRET?.trim()
    );
    const forwardedProto = (req.header('x-forwarded-proto') || '').toLowerCase();
    const isHttps = req.secure || forwardedProto === 'https';

    res.json({
      ok: true,
      ...serializePublicStatus(st),
      activeAssurance,
      posture: {
        httpsTransport: isHttps,
        persistentSigningKeyConfigured,
        smsGatewayConfigured: hasTwilioConfig(),
        replayProtectionEnabled: true,
        timingSafeComparison: true,
        scryptBackupHashing: true,
        lockoutThreshold: MAX_CHALLENGE_ATTEMPTS,
        lockoutDurationSeconds: Math.floor(LOCKOUT_DURATION_MS / 1000),
      },
    });
  });

  // ── 2. Step 1 of TOTP Enrollment: Generate secret + QR code ──
  app.post('/api/security/2fa/totp/setup', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    const { issuer, accountLabel } = (req.body || {}) as {
      issuer?: string;
      accountLabel?: string;
    };

    const resolvedIssuer =
      String(issuer || 'Nexus Forensic Studio').trim().slice(0, 64) ||
      'Nexus Forensic Studio';
    const resolvedAccount =
      String(accountLabel || operator.email).trim().slice(0, 120) || operator.email;

    const secretBase32 = base32Encode(crypto.randomBytes(20));
    st.pendingTotpSecretBase32 = secretBase32;
    st.pendingTotpIssuer = resolvedIssuer;
    st.pendingTotpAccountLabel = resolvedAccount;
    st.pendingTotpCreatedAt = Date.now();

    const otpauthUri = buildOtpAuthUri(resolvedIssuer, resolvedAccount, secretBase32);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
    });

    const auditEntry = appendAuditEvent(st, {
      eventType: 'totp_setup',
      method: 'totp',
      outcome: 'INFO',
      actionScope: 'security_center',
      targetLabel: resolvedAccount,
      summary: `Generated pending RFC 6238 TOTP authenticator secret (${computeSecretFingerprint(secretBase32).slice(0, 12)}).`,
    });
    persistVault();

    res.json({
      ok: true,
      issuer: resolvedIssuer,
      accountLabel: resolvedAccount,
      secretBase32,
      otpauthUri,
      qrDataUrl,
      fingerprint: computeSecretFingerprint(secretBase32),
      expiresInSeconds: Math.floor(PENDING_SETUP_TTL_MS / 1000),
      auditEntry,
    });
  });

  // ── 3. Step 2 of TOTP Enrollment: Verify first 6-digit code & issue backup codes ──
  app.post('/api/security/2fa/totp/activate', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    const { code } = (req.body || {}) as { code?: string };

    if (!st.pendingTotpSecretBase32 || !st.pendingTotpCreatedAt) {
      res.status(400).json({ error: 'No pending TOTP enrollment found. Start authenticator setup first.' });
      return;
    }
    if (Date.now() - st.pendingTotpCreatedAt > PENDING_SETUP_TTL_MS) {
      st.pendingTotpSecretBase32 = null;
      st.pendingTotpCreatedAt = null;
      res.status(400).json({ error: 'Pending authenticator setup expired. Generate a new QR code.' });
      return;
    }

    const verification = verifyTotpCodeWithWindow(
      st.pendingTotpSecretBase32,
      String(code || ''),
      null,
      1
    );
    if (!verification.valid) {
      const auditEntry = appendAuditEvent(st, {
        eventType: 'challenge_failed',
        method: 'totp',
        outcome: 'FAILED',
        actionScope: 'security_center',
        targetLabel: st.pendingTotpAccountLabel || st.email,
        summary: 'Failed initial 6-digit authenticator verification during TOTP activation.',
      });
      persistVault();
      res.status(400).json({
        error: 'The 6-digit code did not match your authenticator setup. Check device clock and try again.',
        auditEntry,
      });
      return;
    }

    const { plaintextCodes, entries } = generateBackupCodes(8);
    const nowIso = new Date().toISOString();

    st.totpSecretBase32 = st.pendingTotpSecretBase32;
    st.totpIssuer = st.pendingTotpIssuer || 'Nexus Forensic Studio';
    st.totpAccountLabel = st.pendingTotpAccountLabel || st.email;
    st.totpFingerprint = computeSecretFingerprint(st.totpSecretBase32);
    st.totpEnabled = true;
    st.totpEnrolledAt = nowIso;
    st.lastAcceptedTotpStep = verification.matchedStep;
    st.pendingTotpSecretBase32 = null;
    st.pendingTotpIssuer = null;
    st.pendingTotpAccountLabel = null;
    st.pendingTotpCreatedAt = null;
    st.backupCodes = entries;
    st.backupCodesGeneratedAt = nowIso;
    st.lastVerifiedAt = nowIso;
    st.failedAttempts = 0;
    st.lockedUntilMs = 0;

    const auditEntry = appendAuditEvent(st, {
      eventType: 'totp_activated',
      method: 'totp',
      outcome: 'SUCCESS',
      actionScope: 'security_center',
      targetLabel: st.totpAccountLabel,
      summary: `Activated RFC 6238 TOTP authenticator (fp:${st.totpFingerprint.slice(0, 12)}) and issued 8 hashed recovery codes.`,
    });

    const expSec = Math.floor(Date.now() / 1000) + st.policy.sessionTtlMinutes * 60;
    const assuranceToken = signAssuranceToken({
      typ: 'nexus_2fa_assurance',
      uid: st.uid,
      email: st.email,
      scope: 'app_unlock',
      method: 'totp',
      epoch: st.revocationEpoch,
      iat: Math.floor(Date.now() / 1000),
      exp: expSec,
      jti: crypto.randomBytes(12).toString('hex'),
    });

    persistVault();

    res.json({
      ok: true,
      status: serializePublicStatus(st),
      backupCodes: plaintextCodes,
      assuranceToken,
      assuranceExpiresAt: new Date(expSec * 1000).toISOString(),
      auditEntry,
    });
  });

  // ── 4. Disable TOTP (requires valid TOTP or backup code) ──
  app.post('/api/security/2fa/totp/disable', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    if (!st.totpEnabled || !st.totpSecretBase32) {
      res.status(400).json({ error: 'TOTP authenticator is not currently active.' });
      return;
    }
    if (st.lockedUntilMs > Date.now()) {
      res.status(423).json({ error: 'Verification temporarily locked due to repeated failed attempts.' });
      return;
    }

    const { code } = (req.body || {}) as { code?: string };
    const candidate = String(code || '').trim();
    const totpCheck = verifyTotpCodeWithWindow(
      st.totpSecretBase32,
      candidate,
      st.lastAcceptedTotpStep,
      1
    );
    let verifiedBy: SecurityVerificationMethod | null = totpCheck.valid ? 'totp' : null;
    if (!verifiedBy) {
      const usedBackup = verifyAndConsumeBackupCode(st.backupCodes, candidate);
      if (usedBackup) verifiedBy = 'backup_code';
    }

    if (!verifiedBy) {
      st.failedAttempts += 1;
      if (st.failedAttempts >= MAX_CHALLENGE_ATTEMPTS) {
        st.lockedUntilMs = Date.now() + LOCKOUT_DURATION_MS;
      }
      const auditEntry = appendAuditEvent(st, {
        eventType: 'challenge_failed',
        method: 'totp',
        outcome: st.lockedUntilMs > Date.now() ? 'LOCKED' : 'FAILED',
        actionScope: 'policy_change',
        targetLabel: st.totpAccountLabel,
        summary: 'Failed 2FA verification while attempting to disable authenticator.',
      });
      persistVault();
      res.status(403).json({
        error: totpCheck.replayRejected
          ? 'Code already used in this 30-second window. Wait for the next code.'
          : 'Invalid 2FA verification code.',
        auditEntry,
      });
      return;
    }

    st.totpEnabled = false;
    st.totpSecretBase32 = null;
    st.totpFingerprint = '';
    st.totpEnrolledAt = null;
    st.lastAcceptedTotpStep = null;
    st.backupCodes = [];
    st.backupCodesGeneratedAt = null;
    st.failedAttempts = 0;
    st.lockedUntilMs = 0;
    st.revocationEpoch += 1;

    const auditEntry = appendAuditEvent(st, {
      eventType: 'totp_disabled',
      method: verifiedBy,
      outcome: 'INFO',
      actionScope: 'policy_change',
      targetLabel: st.email,
      summary: `TOTP authenticator disabled after ${verifiedBy} verification; prior 2FA tokens revoked.`,
    });
    persistVault();

    res.json({
      ok: true,
      status: serializePublicStatus(st),
      auditEntry,
    });
  });

  // ── 5. Regenerate Backup Recovery Codes (requires valid current TOTP) ──
  app.post('/api/security/2fa/backup-codes/regenerate', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    if (!st.totpEnabled || !st.totpSecretBase32) {
      res.status(400).json({ error: 'Activate TOTP authenticator before generating backup codes.' });
      return;
    }
    if (st.lockedUntilMs > Date.now()) {
      res.status(423).json({ error: 'Verification temporarily locked due to repeated failed attempts.' });
      return;
    }

    const { code } = (req.body || {}) as { code?: string };
    const check = verifyTotpCodeWithWindow(
      st.totpSecretBase32,
      String(code || ''),
      st.lastAcceptedTotpStep,
      1
    );
    if (!check.valid) {
      st.failedAttempts += 1;
      if (st.failedAttempts >= MAX_CHALLENGE_ATTEMPTS) {
        st.lockedUntilMs = Date.now() + LOCKOUT_DURATION_MS;
      }
      persistVault();
      res.status(403).json({
        error: check.replayRejected
          ? 'This 6-digit code was already used. Wait for the next 30-second rotation.'
          : 'Enter a valid current 6-digit TOTP code to regenerate recovery codes.',
      });
      return;
    }

    st.lastAcceptedTotpStep = check.matchedStep;
    st.failedAttempts = 0;
    const { plaintextCodes, entries } = generateBackupCodes(8);
    st.backupCodes = entries;
    st.backupCodesGeneratedAt = new Date().toISOString();

    const auditEntry = appendAuditEvent(st, {
      eventType: 'backup_regenerated',
      method: 'totp',
      outcome: 'SUCCESS',
      actionScope: 'security_center',
      targetLabel: st.totpAccountLabel,
      summary: 'Rotated 8 single-use scrypt-hashed recovery codes.',
    });
    persistVault();

    res.json({
      ok: true,
      backupCodes: plaintextCodes,
      status: serializePublicStatus(st),
      auditEntry,
    });
  });

  // ── 6. Configure Optional Phone Fallback Number for 2FA SMS/Enclave OTP ──
  app.post('/api/security/2fa/phone/bind', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    const { phoneNumber } = (req.body || {}) as { phoneNumber?: string };
    const e164 = normalizePhoneE164(String(phoneNumber || ''));
    if (!e164) {
      res.status(400).json({ error: 'Enter a valid E.164 or 10-digit phone number.' });
      return;
    }

    st.phoneE164 = e164;
    st.phoneMasked = maskPhoneNumber(e164);
    st.phoneVerified = true;

    const auditEntry = appendAuditEvent(st, {
      eventType: 'policy_updated',
      method: 'phone_otp',
      outcome: 'INFO',
      actionScope: 'policy_change',
      targetLabel: st.phoneMasked,
      summary: `Bound SMS / Enclave OTP fallback target ${st.phoneMasked}.`,
    });
    persistVault();

    res.json({
      ok: true,
      status: serializePublicStatus(st),
      auditEntry,
    });
  });

  // ── 7. Update Studio Security Guard Policies ──
  app.post('/api/security/policy', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    const body = (req.body || {}) as Partial<SecurityGuardPolicy>;

    const nextPolicy: SecurityGuardPolicy = {
      guardVaultAccess:
        typeof body.guardVaultAccess === 'boolean'
          ? body.guardVaultAccess
          : st.policy.guardVaultAccess,
      guardAdbBridge:
        typeof body.guardAdbBridge === 'boolean'
          ? body.guardAdbBridge
          : st.policy.guardAdbBridge,
      guardPolicyChanges:
        typeof body.guardPolicyChanges === 'boolean'
          ? body.guardPolicyChanges
          : st.policy.guardPolicyChanges,
      guardExports:
        typeof body.guardExports === 'boolean'
          ? body.guardExports
          : st.policy.guardExports,
      guardSessionLock:
        typeof body.guardSessionLock === 'boolean'
          ? body.guardSessionLock
          : st.policy.guardSessionLock,
      guardCrystallineClearance:
        typeof body.guardCrystallineClearance === 'boolean'
          ? body.guardCrystallineClearance
          : (st.policy.guardCrystallineClearance ?? true),
      guardKeyRotation:
        typeof body.guardKeyRotation === 'boolean'
          ? body.guardKeyRotation
          : (st.policy.guardKeyRotation ?? true),
      guardCryptAdmission:
        typeof body.guardCryptAdmission === 'boolean'
          ? body.guardCryptAdmission
          : (st.policy.guardCryptAdmission ?? true),
      sessionTtlMinutes:
        typeof body.sessionTtlMinutes === 'number' && Number.isFinite(body.sessionTtlMinutes)
          ? Math.max(5, Math.min(240, Math.round(body.sessionTtlMinutes)))
          : st.policy.sessionTtlMinutes,
    };

    st.policy = nextPolicy;
    const auditEntry = appendAuditEvent(st, {
      eventType: 'policy_updated',
      method: 'system',
      outcome: 'INFO',
      actionScope: 'policy_change',
      targetLabel: 'Studio Guardrails',
      summary: `Updated step-up gates (vault=${nextPolicy.guardVaultAccess}, adb=${nextPolicy.guardAdbBridge}, ttl=${nextPolicy.sessionTtlMinutes}m).`,
    });
    persistVault();

    res.json({
      ok: true,
      status: serializePublicStatus(st),
      auditEntry,
    });
  });

  // ── 8. Create Scoped Verifier API Client Key (Doubles as External 2FA Provider) ──
  app.post('/api/security/2fa/clients', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    const { label } = (req.body || {}) as { label?: string };
    const cleanLabel = String(label || 'External App Verifier').trim().slice(0, 64);
    if (!cleanLabel) {
      res.status(400).json({ error: 'Client label is required.' });
      return;
    }
    if (st.verifierClients.length >= 12) {
      res.status(400).json({ error: 'Maximum of 12 verifier client keys reached. Revoke an unused key first.' });
      return;
    }

    const rawSecretKey = `nx2fa_${crypto.randomBytes(24).toString('base64url')}`;
    const keyHashHex = crypto
      .createHmac('sha256', getMasterKey())
      .update(rawSecretKey)
      .digest('hex');
    const client: VerifierClientEntry = {
      id: `cli_${crypto.randomBytes(6).toString('hex')}`,
      label: cleanLabel,
      keyPrefix: `${rawSecretKey.slice(0, 14)}…`,
      keyHashHex,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    st.verifierClients = [client, ...st.verifierClients];

    const auditEntry = appendAuditEvent(st, {
      eventType: 'external_verify',
      method: 'system',
      outcome: 'INFO',
      actionScope: 'external_verify',
      targetLabel: cleanLabel,
      summary: `Provisioned 2FA Verifier API client "${cleanLabel}" (${client.keyPrefix}).`,
    });
    persistVault();

    res.json({
      ok: true,
      client: {
        id: client.id,
        label: client.label,
        keyPrefix: client.keyPrefix,
        createdAt: client.createdAt,
      },
      apiKeyOnce: rawSecretKey,
      status: serializePublicStatus(st),
      auditEntry,
    });
  });

  app.delete('/api/security/2fa/clients/:clientId', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    const clientId = String(req.params.clientId || '').trim();
    const target = st.verifierClients.find((c) => c.id === clientId);
    if (!target) {
      res.status(404).json({ error: 'Verifier client key not found.' });
      return;
    }
    st.verifierClients = st.verifierClients.filter((c) => c.id !== clientId);
    const auditEntry = appendAuditEvent(st, {
      eventType: 'external_verify',
      method: 'system',
      outcome: 'INFO',
      actionScope: 'external_verify',
      targetLabel: target.label,
      summary: `Revoked 2FA Verifier API client "${target.label}" (${target.keyPrefix}).`,
    });
    persistVault();

    res.json({
      ok: true,
      status: serializePublicStatus(st),
      auditEntry,
    });
  });

  // ── 9. Issue a 2FA Verification Challenge (Internal Step-Up OR External App Verification) ──
  app.post('/api/security/2fa/challenge', async (req: Request, res: Response) => {
    pruneExpiredChallenges();
    const actor = await resolveAuthActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Valid Google sign-in or X-Nexus-2FA-Client-Key header required.' });
      return;
    }
    const { st, clientId } = actor;
    if (!checkRateLimit(`chal:${st.uid}`)) {
      res.status(429).json({ error: 'Too many 2FA challenge requests. Try again shortly.' });
      return;
    }
    if (st.lockedUntilMs > Date.now()) {
      const waitSec = Math.ceil((st.lockedUntilMs - Date.now()) / 1000);
      res.status(423).json({
        error: `2FA verification temporarily locked for ${waitSec}s after repeated failed attempts.`,
        lockedRemainingSeconds: waitSec,
      });
      return;
    }

    const { actionScope, targetLabel, sendPhoneOtp } = (req.body || {}) as {
      actionScope?: SecurityActionScope;
      targetLabel?: string;
      sendPhoneOtp?: boolean;
    };
    const scope: SecurityActionScope =
      actionScope && VALID_SCOPES.has(actionScope) ? actionScope : 'app_unlock';
    const label =
      String(targetLabel || (clientId ? 'External Service Request' : 'Nexus Studio')).trim().slice(0, 120) ||
      'Nexus Studio';

    if (!st.totpEnabled && !st.phoneVerified) {
      res.status(400).json({
        error: 'No 2FA method enrolled yet. Activate Authenticator TOTP or bind a phone fallback first.',
      });
      return;
    }

    let phoneOtpSalt: string | null = null;
    let phoneOtpHashHex: string | null = null;
    let phoneOtpMasked: string | null = null;
    let phoneDeliveryMode: 'none' | 'sms_gateway' | 'enclave_preview' = 'none';
    let previewPhoneCode: string | undefined;

    if (sendPhoneOtp && st.phoneVerified && st.phoneE164) {
      const otpCode = String(crypto.randomInt(100000, 1000000));
      phoneOtpSalt = crypto.randomBytes(16).toString('hex');
      phoneOtpHashHex = crypto
        .createHmac('sha256', phoneOtpSalt)
        .update(otpCode)
        .digest('hex');
      phoneOtpMasked = st.phoneMasked;

      if (hasTwilioConfig()) {
        try {
          const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
          const authToken = process.env.TWILIO_AUTH_TOKEN!.trim();
          const fromNumber = process.env.TWILIO_FROM_NUMBER!.trim();
          const params = new URLSearchParams({
            To: st.phoneE164,
            From: fromNumber,
            Body: `Nexus Security 2FA code for ${label}: ${otpCode}. Valid 5 minutes.`,
          });
          const smsResp = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString('base64')}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: params.toString(),
            }
          );
          if (!smsResp.ok) {
            throw new Error(`HTTP ${smsResp.status}`);
          }
          phoneDeliveryMode = 'sms_gateway';
        } catch (err) {
          res.status(502).json({
            error: err instanceof Error ? `SMS delivery failed: ${err.message}` : 'SMS delivery failed.',
          });
          return;
        }
      } else {
        phoneDeliveryMode = 'enclave_preview';
        previewPhoneCode = otpCode;
      }
    }

    const now = Date.now();
    const challengeId = `ch_${crypto.randomBytes(12).toString('hex')}`;
    challenges.set(challengeId, {
      challengeId,
      uid: st.uid,
      actionScope: scope,
      targetLabel: label,
      clientId,
      createdAtMs: now,
      expiresAtMs: now + CHALLENGE_TTL_MS,
      consumedAt: null,
      attempts: 0,
      phoneOtpSalt,
      phoneOtpHashHex,
      phoneOtpMasked,
    });

    const availableMethods: SecurityVerificationMethod[] = [];
    if (st.totpEnabled) availableMethods.push('totp');
    if (st.backupCodes.some((c) => !c.usedAt)) availableMethods.push('backup_code');
    if (phoneOtpHashHex) availableMethods.push('phone_otp');

    const auditEntry = appendAuditEvent(st, {
      eventType: 'challenge_issued',
      method: availableMethods[0] || 'system',
      outcome: 'INFO',
      actionScope: scope,
      targetLabel: label,
      summary: `Issued 2FA challenge ${challengeId} (${availableMethods.join(', ')}) for "${label}".`,
    });
    persistVault();

    res.json({
      ok: true,
      challengeId,
      actionScope: scope,
      targetLabel: label,
      availableMethods,
      expiresAt: new Date(now + CHALLENGE_TTL_MS).toISOString(),
      expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
      phoneDeliveryMode,
      phoneMasked: phoneOtpMasked,
      ...(previewPhoneCode ? { previewPhoneCode } : {}),
      auditEntry,
    });
  });

  // ── 10. Verify 2FA Code (against Challenge ID or direct Studio Step-Up) ──
  app.post('/api/security/2fa/verify', async (req: Request, res: Response) => {
    pruneExpiredChallenges();
    const actor = await resolveAuthActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Valid Google sign-in or X-Nexus-2FA-Client-Key header required.' });
      return;
    }
    const { st, clientId } = actor;
    if (!checkRateLimit(`ver:${st.uid}`)) {
      res.status(429).json({ error: 'Rate limit reached for verification checks. Wait a moment.' });
      return;
    }

    const now = Date.now();
    if (st.lockedUntilMs > now) {
      const waitSec = Math.ceil((st.lockedUntilMs - now) / 1000);
      res.status(423).json({
        error: `Account verification locked for ${waitSec}s after ${MAX_CHALLENGE_ATTEMPTS} failed attempts.`,
        lockedRemainingSeconds: waitSec,
      });
      return;
    }

    const { challengeId, code, method, actionScope, targetLabel } = (req.body || {}) as {
      challengeId?: string;
      code?: string;
      method?: SecurityVerificationMethod;
      actionScope?: SecurityActionScope;
      targetLabel?: string;
    };

    const candidate = String(code || '').trim();
    if (!candidate || candidate.length > 32) {
      res.status(400).json({ error: 'Verification code is required.' });
      return;
    }

    let ch: VerificationChallenge | null = null;
    if (challengeId) {
      const found = challenges.get(String(challengeId).trim());
      if (!found || found.uid !== st.uid) {
        res.status(404).json({ error: '2FA challenge not found or does not belong to this operator.' });
        return;
      }
      if (found.consumedAt) {
        res.status(409).json({ error: 'This 2FA challenge was already verified and consumed.' });
        return;
      }
      if (now > found.expiresAtMs) {
        res.status(410).json({ error: '2FA challenge expired. Issue a fresh challenge.' });
        return;
      }
      ch = found;
    }

    const resolvedScope: SecurityActionScope =
      ch?.actionScope ||
      (actionScope && VALID_SCOPES.has(actionScope) ? actionScope : 'app_unlock');
    const resolvedLabel =
      ch?.targetLabel ||
      String(targetLabel || (clientId ? 'External Service Request' : 'Nexus Studio'))
        .trim()
        .slice(0, 120) ||
      'Nexus Studio';

    const requestedMethod: SecurityVerificationMethod =
      method === 'backup_code' || method === 'phone_otp' || method === 'totp'
        ? method
        : normalizeBackupCode(candidate).length === 8 && /[A-Z]/i.test(candidate)
          ? 'backup_code'
          : 'totp';

    let verified = false;
    let usedMethod: SecurityVerificationMethod = requestedMethod;
    let replayRejected = false;

    if (requestedMethod === 'totp') {
      if (!st.totpEnabled || !st.totpSecretBase32) {
        res.status(400).json({ error: 'Authenticator TOTP is not enabled for this operator.' });
        return;
      }
      const resTotp = verifyTotpCodeWithWindow(
        st.totpSecretBase32,
        candidate,
        st.lastAcceptedTotpStep,
        1
      );
      verified = resTotp.valid;
      replayRejected = resTotp.replayRejected;
      if (verified) {
        st.lastAcceptedTotpStep = resTotp.matchedStep;
      }
    } else if (requestedMethod === 'backup_code') {
      const consumedBackup = verifyAndConsumeBackupCode(st.backupCodes, candidate);
      verified = Boolean(consumedBackup);
    } else if (requestedMethod === 'phone_otp') {
      if (!ch || !ch.phoneOtpSalt || !ch.phoneOtpHashHex) {
        res.status(400).json({
          error: 'Phone OTP verification requires an active challenge issued with SMS/Enclave OTP.',
        });
        return;
      }
      if (!/^\d{6}$/.test(candidate)) {
        res.status(400).json({ error: 'Enter the 6-digit numeric OTP code.' });
        return;
      }
      const actualHex = crypto
        .createHmac('sha256', ch.phoneOtpSalt)
        .update(candidate)
        .digest('hex');
      const expectedBuf = Buffer.from(ch.phoneOtpHashHex, 'hex');
      const actualBuf = Buffer.from(actualHex, 'hex');
      verified =
        expectedBuf.length === actualBuf.length &&
        crypto.timingSafeEqual(expectedBuf, actualBuf);
    }

    if (!verified) {
      if (ch) ch.attempts += 1;
      st.failedAttempts += 1;
      const hitLockout = st.failedAttempts >= MAX_CHALLENGE_ATTEMPTS;
      if (hitLockout) {
        st.lockedUntilMs = now + LOCKOUT_DURATION_MS;
        if (ch) challenges.delete(ch.challengeId);
      } else if (ch && ch.attempts >= MAX_CHALLENGE_ATTEMPTS) {
        challenges.delete(ch.challengeId);
      }

      const auditEntry = appendAuditEvent(st, {
        eventType: 'challenge_failed',
        method: usedMethod,
        outcome: hitLockout ? 'LOCKED' : 'FAILED',
        actionScope: resolvedScope,
        targetLabel: resolvedLabel,
        summary: hitLockout
          ? `Verification failed (${usedMethod}); operator locked for ${Math.floor(LOCKOUT_DURATION_MS / 60000)}m.`
          : `Invalid ${usedMethod} verification code (${st.failedAttempts}/${MAX_CHALLENGE_ATTEMPTS}) for "${resolvedLabel}".`,
      });
      persistVault();

      res.status(hitLockout ? 423 : 401).json({
        verified: false,
        error: hitLockout
          ? `Too many failed attempts. Locked for ${Math.floor(LOCKOUT_DURATION_MS / 60000)} minutes.`
          : replayRejected
            ? 'That 6-digit TOTP code was already used. Wait for the next 30-second code.'
            : 'Invalid 2FA verification code.',
        attemptsRemaining: Math.max(0, MAX_CHALLENGE_ATTEMPTS - st.failedAttempts),
        locked: hitLockout,
        auditEntry,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    if (ch) {
      ch.consumedAt = nowIso;
    }
    st.failedAttempts = 0;
    st.lockedUntilMs = 0;
    st.lastVerifiedAt = nowIso;

    const iatSec = Math.floor(now / 1000);
    const expSec = iatSec + st.policy.sessionTtlMinutes * 60;
    const jti = crypto.randomBytes(12).toString('hex');
    const assuranceToken = signAssuranceToken({
      typ: 'nexus_2fa_assurance',
      uid: st.uid,
      email: st.email,
      scope: resolvedScope,
      method: usedMethod,
      epoch: st.revocationEpoch,
      iat: iatSec,
      exp: expSec,
      jti,
    });

    const receiptPayload = {
      receiptId: `rcpt_${jti}`,
      uid: st.uid,
      email: st.email,
      challengeId: ch?.challengeId || null,
      clientId,
      actionScope: resolvedScope,
      targetLabel: resolvedLabel,
      method: usedMethod,
      verifiedAt: nowIso,
      expiresAt: new Date(expSec * 1000).toISOString(),
    };
    const receiptHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(receiptPayload))
      .digest('hex');
    const receiptSignature = crypto
      .createHmac('sha256', getMasterKey())
      .update(receiptHash)
      .digest('base64url');

    const auditEntry = appendAuditEvent(st, {
      eventType:
        usedMethod === 'backup_code'
          ? 'backup_used'
          : clientId
            ? 'external_verify'
            : 'challenge_verified',
      method: usedMethod,
      outcome: 'SUCCESS',
      actionScope: resolvedScope,
      targetLabel: resolvedLabel,
      summary: `Verified 2FA via ${usedMethod} for "${resolvedLabel}" (receipt ${receiptHash.slice(0, 12)}).`,
    });
    persistVault();

    res.json({
      ok: true,
      verified: true,
      method: usedMethod,
      assuranceToken,
      assuranceExpiresAt: new Date(expSec * 1000).toISOString(),
      receipt: {
        ...receiptPayload,
        receiptHash,
        receiptSignature,
      },
      status: serializePublicStatus(st),
      auditEntry,
    });
  });

  // ── 11. Introspect / Validate a 2FA Assurance Token ──
  app.post('/api/security/2fa/token/validate', async (req: Request, res: Response) => {
    const actor = await resolveAuthActor(req);
    if (!actor) {
      res.status(401).json({ error: 'Valid Google sign-in or X-Nexus-2FA-Client-Key header required.' });
      return;
    }
    const { st } = actor;
    const { token, requiredScope } = (req.body || {}) as {
      token?: string;
      requiredScope?: SecurityActionScope;
    };

    const rawToken = String(token || req.header('x-nexus-2fa-token') || '').trim();
    if (!rawToken) {
      res.status(400).json({ valid: false, error: '2FA assurance token is required.' });
      return;
    }

    const result = verifyAssuranceToken(rawToken);
    if (!result.valid || !result.payload) {
      res.status(401).json({
        valid: false,
        error: result.reason || 'Invalid token.',
      });
      return;
    }
    if (result.payload.uid !== st.uid) {
      res.status(403).json({ valid: false, error: 'Token does not belong to this operator.' });
      return;
    }
    if (result.payload.epoch !== st.revocationEpoch) {
      res.status(401).json({ valid: false, error: 'Token was revoked by session lockdown.' });
      return;
    }
    if (
      requiredScope &&
      result.payload.scope !== 'app_unlock' &&
      result.payload.scope !== requiredScope
    ) {
      res.status(403).json({
        valid: false,
        error: `Token scope "${result.payload.scope}" does not authorize "${requiredScope}".`,
      });
      return;
    }

    res.json({
      valid: true,
      uid: result.payload.uid,
      email: result.payload.email,
      scope: result.payload.scope,
      method: result.payload.method,
      issuedAt: new Date(result.payload.iat * 1000).toISOString(),
      expiresAt: new Date(result.payload.exp * 1000).toISOString(),
      remainingSeconds: Math.max(0, Math.floor(result.payload.exp - Date.now() / 1000)),
    });
  });

  // ── 12. Immediate Session Lockdown (Revokes all issued 2FA tokens) ──
  app.post('/api/security/2fa/lockdown', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreateUserState(operator.uid, operator.email);
    st.revocationEpoch += 1;

    const auditEntry = appendAuditEvent(st, {
      eventType: 'session_locked',
      method: 'system',
      outcome: 'LOCKED',
      actionScope: 'app_unlock',
      targetLabel: 'All Active 2FA Clearances',
      summary: `Session locked down by operator; incremented revocation epoch to ${st.revocationEpoch}.`,
    });
    persistVault();

    res.json({
      ok: true,
      revocationEpoch: st.revocationEpoch,
      status: serializePublicStatus(st),
      auditEntry,
    });
  });
}
