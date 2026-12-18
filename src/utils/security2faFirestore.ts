import { getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import {
  gaiaDb,
  handleFirestoreError,
  OperationType,
  sanitizeFirestoreDocId,
} from './gaiaFirestore';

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
  guardCrystallineClearance?: boolean;
  guardKeyRotation?: boolean;
  guardCryptAdmission?: boolean;
  sessionTtlMinutes: number;
}

export interface Security2faConfigRecord {
  id: string;
  ownerId: string;
  totpEnabled: boolean;
  totpIssuer: string;
  totpAccountLabel: string;
  totpFingerprint: string;
  totpEnrolledAt?: string;
  backupCodesRemaining: number;
  backupCodesGeneratedAt?: string;
  phone2faEnabled: boolean;
  guardVaultAccess: boolean;
  guardAdbBridge: boolean;
  guardPolicyChanges: boolean;
  guardExports: boolean;
  guardSessionLock: boolean;
  guardCrystallineClearance?: boolean;
  guardKeyRotation?: boolean;
  guardCryptAdmission?: boolean;
  sessionTtlMinutes: number;
  lastVerifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SecurityAuditEventRecord {
  id: string;
  ownerId: string;
  eventType: SecurityAuditEventType;
  method: SecurityVerificationMethod | 'system' | 'token_introspect';
  outcome: SecurityAuditOutcome;
  actionScope: string;
  targetLabel: string;
  summary: string;
  receiptHash: string;
  clientTimestamp: string;
  createdAt: string;
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export function createDefaultSecurity2faConfig(
  ownerId: string,
  accountLabel: string
): Security2faConfigRecord {
  const now = new Date().toISOString();
  return {
    id: 'primary',
    ownerId,
    totpEnabled: false,
    totpIssuer: 'Nexus Forensic Studio',
    totpAccountLabel: accountLabel || 'operator',
    totpFingerprint: '',
    backupCodesRemaining: 0,
    phone2faEnabled: false,
    guardVaultAccess: true,
    guardAdbBridge: true,
    guardPolicyChanges: true,
    guardExports: false,
    guardSessionLock: false,
    guardCrystallineClearance: true,
    guardKeyRotation: true,
    guardCryptAdmission: true,
    sessionTtlMinutes: 30,
    createdAt: now,
    updatedAt: now,
  };
}

export async function getFirebaseBearerToken(): Promise<string | null> {
  const apps = getApps();
  if (apps.length === 0) return null;
  const user = getAuth(apps[0]).currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export async function loadSecurity2faConfig(
  uid: string
): Promise<Security2faConfigRecord | null> {
  const path = `users/${uid}/security_2fa/primary`;
  try {
    const snap = await getDoc(doc(gaiaDb, 'users', uid, 'security_2fa', 'primary'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      ownerId: String(data.ownerId || uid),
      totpEnabled: Boolean(data.totpEnabled),
      totpIssuer: String(data.totpIssuer || 'Nexus Forensic Studio'),
      totpAccountLabel: String(data.totpAccountLabel || 'operator'),
      totpFingerprint: String(data.totpFingerprint || ''),
      totpEnrolledAt: data.totpEnrolledAt ? String(data.totpEnrolledAt) : undefined,
      backupCodesRemaining: Number(data.backupCodesRemaining ?? 0),
      backupCodesGeneratedAt: data.backupCodesGeneratedAt
        ? String(data.backupCodesGeneratedAt)
        : undefined,
      phone2faEnabled: Boolean(data.phone2faEnabled),
      guardVaultAccess: Boolean(data.guardVaultAccess ?? true),
      guardAdbBridge: Boolean(data.guardAdbBridge ?? true),
      guardPolicyChanges: Boolean(data.guardPolicyChanges ?? true),
      guardExports: Boolean(data.guardExports ?? false),
      guardSessionLock: Boolean(data.guardSessionLock ?? false),
      guardCrystallineClearance: Boolean(data.guardCrystallineClearance ?? true),
      guardKeyRotation: Boolean(data.guardKeyRotation ?? true),
      guardCryptAdmission: Boolean(data.guardCryptAdmission ?? true),
      sessionTtlMinutes: Number(data.sessionTtlMinutes ?? 30),
      lastVerifiedAt: data.lastVerifiedAt ? String(data.lastVerifiedAt) : undefined,
      createdAt: toIsoString(data.createdAt),
      updatedAt: toIsoString(data.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveSecurity2faConfig(
  uid: string,
  config: Omit<Security2faConfigRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `users/${uid}/security_2fa/primary`;
  try {
    const ref = doc(gaiaDb, 'users', uid, 'security_2fa', 'primary');
    const existingSnap = await getDoc(ref);
    const payload: Record<string, unknown> = {
      ownerId: uid,
      totpEnabled: Boolean(config.totpEnabled),
      totpIssuer: String(config.totpIssuer || 'Nexus Forensic Studio').slice(0, 80),
      totpAccountLabel: String(config.totpAccountLabel || 'operator').slice(0, 140),
      totpFingerprint: String(config.totpFingerprint || '').slice(0, 64),
      backupCodesRemaining: Math.max(
        0,
        Math.min(16, Math.round(Number(config.backupCodesRemaining || 0)))
      ),
      phone2faEnabled: Boolean(config.phone2faEnabled),
      guardVaultAccess: Boolean(config.guardVaultAccess),
      guardAdbBridge: Boolean(config.guardAdbBridge),
      guardPolicyChanges: Boolean(config.guardPolicyChanges),
      guardExports: Boolean(config.guardExports),
      guardSessionLock: Boolean(config.guardSessionLock),
      guardCrystallineClearance: Boolean(config.guardCrystallineClearance ?? true),
      guardKeyRotation: Boolean(config.guardKeyRotation ?? true),
      guardCryptAdmission: Boolean(config.guardCryptAdmission ?? true),
      sessionTtlMinutes: Math.max(
        5,
        Math.min(240, Math.round(Number(config.sessionTtlMinutes || 30)))
      ),
      updatedAt: serverTimestamp(),
      createdAt: existingSnap.exists()
        ? existingSnap.data().createdAt || serverTimestamp()
        : serverTimestamp(),
    };
    if (config.totpEnrolledAt) {
      payload.totpEnrolledAt = config.totpEnrolledAt.slice(0, 64);
    }
    if (config.backupCodesGeneratedAt) {
      payload.backupCodesGeneratedAt = config.backupCodesGeneratedAt.slice(0, 64);
    }
    if (config.lastVerifiedAt) {
      payload.lastVerifiedAt = config.lastVerifiedAt.slice(0, 64);
    }
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadSecurityAuditLogs(
  uid: string,
  maxItems = 50
): Promise<SecurityAuditEventRecord[]> {
  const path = `users/${uid}/security_audit_logs`;
  try {
    const q = query(
      collection(gaiaDb, 'users', uid, 'security_audit_logs'),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        eventType: (data.eventType || 'policy_updated') as SecurityAuditEventType,
        method: (data.method || 'system') as SecurityAuditEventRecord['method'],
        outcome: (data.outcome || 'INFO') as SecurityAuditOutcome,
        actionScope: String(data.actionScope || 'security_center'),
        targetLabel: String(data.targetLabel || 'Nexus Studio'),
        summary: String(data.summary || ''),
        receiptHash: String(data.receiptHash || '0'.repeat(64)),
        clientTimestamp: String(data.clientTimestamp || toIsoString(data.createdAt)),
        createdAt: toIsoString(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function appendSecurityAuditLog(
  uid: string,
  entry: {
    id: string;
    eventType: SecurityAuditEventType;
    method: SecurityAuditEventRecord['method'];
    outcome: SecurityAuditOutcome;
    actionScope: string;
    targetLabel: string;
    summary: string;
    receiptHash: string;
    timestamp: string;
  }
): Promise<void> {
  const docId = sanitizeFirestoreDocId(entry.id, 'sec');
  const path = `users/${uid}/security_audit_logs/${docId}`;
  try {
    const safeHash = /^[a-fA-F0-9]{64}$/.test(entry.receiptHash)
      ? entry.receiptHash
      : '0'.repeat(64);
    await setDoc(doc(gaiaDb, 'users', uid, 'security_audit_logs', docId), {
      ownerId: uid,
      eventType: entry.eventType,
      method: entry.method,
      outcome: entry.outcome,
      actionScope: (entry.actionScope || 'security_center').slice(0, 80),
      targetLabel: (entry.targetLabel || 'Nexus Studio').slice(0, 140),
      summary: (entry.summary || 'Security event recorded.').slice(0, 400),
      receiptHash: safeHash,
      clientTimestamp: (entry.timestamp || new Date().toISOString()).slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
