import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  KeyRound,
  Lock,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  appendSecurityAuditLog,
  getFirebaseBearerToken,
  loadSecurityAuditLogs,
  saveSecurity2faConfig,
  type Security2faConfigRecord,
  type SecurityActionScope,
  type SecurityAuditEventRecord,
  type SecurityAuditEventType,
  type SecurityAuditOutcome,
  type SecurityGuardPolicy,
  type SecurityVerificationMethod,
} from '../utils/security2faFirestore';

export interface SecurityServerStatus {
  uid: string;
  email: string;
  totpEnabled: boolean;
  totpIssuer: string;
  totpAccountLabel: string;
  totpFingerprint: string;
  totpEnrolledAt: string | null;
  pendingTotpSetup: boolean;
  backupCodesRemaining: number;
  backupCodesTotal: number;
  backupCodesGeneratedAt: string | null;
  phone2faEnabled: boolean;
  phoneMasked: string | null;
  policy: SecurityGuardPolicy;
  failedAttempts: number;
  locked: boolean;
  lockedRemainingSeconds: number;
  revocationEpoch: number;
  lastVerifiedAt: string | null;
  verifierClients: Array<{
    id: string;
    label: string;
    keyPrefix: string;
    createdAt: string;
    lastUsedAt: string | null;
  }>;
  auditLog: Array<{
    id: string;
    eventType: SecurityAuditEventType;
    method: SecurityVerificationMethod | 'system' | 'token_introspect';
    outcome: SecurityAuditOutcome;
    actionScope: string;
    targetLabel: string;
    summary: string;
    receiptHash: string;
    timestamp: string;
  }>;
  activeAssurance?: {
    valid: boolean;
    scope?: SecurityActionScope;
    method?: SecurityVerificationMethod;
    expiresAt?: string;
    remainingSeconds?: number;
    reason?: string;
  };
  posture?: {
    httpsTransport: boolean;
    persistentSigningKeyConfigured: boolean;
    smsGatewayConfigured: boolean;
    replayProtectionEnabled: boolean;
    timingSafeComparison: boolean;
    scryptBackupHashing: boolean;
    lockoutThreshold: number;
    lockoutDurationSeconds: number;
  };
}

export interface VerificationReceipt {
  receiptId: string;
  uid: string;
  email: string;
  challengeId: string | null;
  clientId: string | null;
  actionScope: SecurityActionScope;
  targetLabel: string;
  method: SecurityVerificationMethod;
  verifiedAt: string;
  expiresAt: string;
  receiptHash: string;
  receiptSignature: string;
}

type CenterSubTab = 'authenticator' | 'verifier' | 'guardrails' | 'audit';

export interface Security2faCenterViewProps {
  firebaseUser: User | null;
  securityConfig: Security2faConfigRecord | null;
  assuranceToken: string | null;
  assuranceExpiresAt: string | null;
  onSignIn: () => Promise<void>;
  onAssuranceChange: (token: string | null, expiresAt: string | null) => void;
  onConfigSynced: (cfg: Security2faConfigRecord) => void;
}

function outcomeStyle(outcome: SecurityAuditOutcome): string {
  switch (outcome) {
    case 'SUCCESS':
      return 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800';
    case 'FAILED':
      return 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800';
    case 'LOCKED':
      return 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800';
    default:
      return 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';
  }
}

export const SecurityStepUpModal: React.FC<{
  open: boolean;
  actionScope: SecurityActionScope;
  targetLabel: string;
  phone2faEnabled: boolean;
  onClose: () => void;
  onVerified: (token: string, expiresAt: string, receipt: VerificationReceipt) => void;
}> = ({ open, actionScope, targetLabel, phone2faEnabled, onClose, onVerified }) => {
  const [method, setMethod] = useState<SecurityVerificationMethod>('totp');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCode('');
      setErrorMsg(null);
      setChallengeId(null);
      setPreviewOtp(null);
      setMethod('totp');
    }
  }, [open, actionScope, targetLabel]);

  if (!open) return null;

  const handleRequestPhoneChallenge = async () => {
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/challenge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          actionScope,
          targetLabel,
          sendPhoneOtp: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Unable to dispatch OTP challenge.');
      setChallengeId(data.challengeId);
      setPreviewOtp(data.previewPhoneCode || null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start phone OTP check.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          challengeId: challengeId || undefined,
          code: code.trim(),
          method,
          actionScope,
          targetLabel,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.verified) {
        throw new Error(data.error || 'Verification failed.');
      }
      onVerified(data.assuranceToken, data.assuranceExpiresAt, data.receipt);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2FA Step-Up Verification Required
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Close step-up prompt"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleVerifySubmit(e)} className="p-5 space-y-4 text-xs">
          <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md p-3 space-y-1">
            <div className="text-slate-500 dark:text-slate-400">Protected Operation</div>
            <div className="font-medium text-slate-900 dark:text-slate-100">{targetLabel}</div>
            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              scope: {actionScope}
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
            {(
              [
                { id: 'totp', label: 'Authenticator' },
                { id: 'backup_code', label: 'Backup Code' },
                ...(phone2faEnabled ? [{ id: 'phone_otp', label: 'Phone OTP' }] : []),
              ] as Array<{ id: SecurityVerificationMethod; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setMethod(opt.id);
                  setCode('');
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-sm whitespace-nowrap cursor-pointer transition-colors ${
                  method === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {method === 'phone_otp' && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRequestPhoneChallenge()}
                className="w-full py-2 px-3 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-medium rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                {challengeId ? 'Resend Phone OTP Code' : 'Send 6-Digit Phone OTP'}
              </button>
              {previewOtp && (
                <div className="p-2.5 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-md font-mono text-teal-900 dark:text-teal-200">
                  Enclave preview OTP: <strong className="tabular-nums">{previewOtp}</strong>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              {method === 'backup_code'
                ? '8-Character Single-Use Recovery Code'
                : '6-Digit Verification Code'}
            </label>
            <input
              type="text"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={method === 'backup_code' ? 'ABCD-EF23' : '000000'}
              maxLength={12}
              className="w-full px-3 py-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono text-base tracking-[0.2em] text-center text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-teal-600"
            />
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isBusy || !code.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-teal-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-teal-500 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isBusy ? 'Verifying...' : 'Verify & Unlock'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const Security2faCenterView: React.FC<Security2faCenterViewProps> = ({
  firebaseUser,
  securityConfig,
  assuranceToken,
  assuranceExpiresAt,
  onSignIn,
  onAssuranceChange,
  onConfigSynced,
}) => {
  const [subTab, setSubTab] = useState<CenterSubTab>('authenticator');
  const [status, setStatus] = useState<SecurityServerStatus | null>(null);
  const [firestoreAudits, setFirestoreAudits] = useState<SecurityAuditEventRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // TOTP Enrollment state
  const [pendingSetup, setPendingSetup] = useState<{
    issuer: string;
    accountLabel: string;
    secretBase32: string;
    otpauthUri: string;
    qrDataUrl: string;
    fingerprint: string;
  } | null>(null);
  const [setupIssuer, setSetupIssuer] = useState('Nexus Forensic Studio');
  const [setupCode, setSetupCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [revealedBackupCodes, setRevealedBackupCodes] = useState<string[] | null>(null);
  const [disableCode, setDisableCode] = useState('');
  const [regenCode, setRegenCode] = useState('');
  const [phoneInput, setPhoneInput] = useState('');

  // TOTP live 30-second period countdown
  const [secondsLeftInStep, setSecondsLeftInStep] = useState<number>(
    30 - (Math.floor(Date.now() / 1000) % 30)
  );
  const [assuranceRemainingSec, setAssuranceRemainingSec] = useState<number>(0);

  // Verifier Service Challenge state
  const [challengeScope, setChallengeScope] = useState<SecurityActionScope>('external_verify');
  const [challengeLabel, setChallengeLabel] = useState('Nexus Companion Bridge');
  const [sendSmsOnChallenge, setSendSmsOnChallenge] = useState(false);
  const [activeChallenge, setActiveChallenge] = useState<{
    challengeId: string;
    actionScope: SecurityActionScope;
    targetLabel: string;
    availableMethods: SecurityVerificationMethod[];
    expiresAt: string;
    previewPhoneCode?: string;
    phoneMasked?: string | null;
  } | null>(null);
  const [verifyMethod, setVerifyMethod] = useState<SecurityVerificationMethod>('totp');
  const [verifyCode, setVerifyCode] = useState('');
  const [latestReceipt, setLatestReceipt] = useState<VerificationReceipt | null>(null);

  // Verifier Client Keys state
  const [newClientLabel, setNewClientLabel] = useState('');
  const [issuedClientKeyOnce, setIssuedClientKeyOnce] = useState<{
    label: string;
    apiKey: string;
  } | null>(null);
  const [copiedClientKey, setCopiedClientKey] = useState(false);

  // Token Introspector state
  const [inspectTokenInput, setInspectTokenInput] = useState('');
  const [inspectResult, setInspectResult] = useState<string | null>(null);

  // Audit filter
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFilterOutcome, setAuditFilterOutcome] = useState<'ALL' | SecurityAuditOutcome>('ALL');

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nowSec = Math.floor(Date.now() / 1000);
      setSecondsLeftInStep(30 - (nowSec % 30));
      if (assuranceExpiresAt) {
        const expMs = Date.parse(assuranceExpiresAt);
        setAssuranceRemainingSec(
          Number.isFinite(expMs) ? Math.max(0, Math.floor((expMs - Date.now()) / 1000)) : 0
        );
      } else {
        setAssuranceRemainingSec(0);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [assuranceExpiresAt]);

  const syncAuditToFirestore = useCallback(
    async (
      entry?: {
        id: string;
        eventType: SecurityAuditEventType;
        method: SecurityVerificationMethod | 'system' | 'token_introspect';
        outcome: SecurityAuditOutcome;
        actionScope: string;
        targetLabel: string;
        summary: string;
        receiptHash: string;
        timestamp: string;
      } | null
    ) => {
      if (!firebaseUser?.uid || !entry) return;
      await appendSecurityAuditLog(firebaseUser.uid, entry).catch(() => {});
      const updated = await loadSecurityAuditLogs(firebaseUser.uid, 50).catch(() => null);
      if (updated) setFirestoreAudits(updated);
    },
    [firebaseUser?.uid]
  );

  const syncConfigToFirestore = useCallback(
    async (nextStatus: SecurityServerStatus) => {
      if (!firebaseUser?.uid) return;
      const payload = {
        totpEnabled: nextStatus.totpEnabled,
        totpIssuer: nextStatus.totpIssuer,
        totpAccountLabel: nextStatus.totpAccountLabel,
        totpFingerprint: nextStatus.totpFingerprint,
        totpEnrolledAt: nextStatus.totpEnrolledAt || undefined,
        backupCodesRemaining: nextStatus.backupCodesRemaining,
        backupCodesGeneratedAt: nextStatus.backupCodesGeneratedAt || undefined,
        phone2faEnabled: nextStatus.phone2faEnabled,
        guardVaultAccess: nextStatus.policy.guardVaultAccess,
        guardAdbBridge: nextStatus.policy.guardAdbBridge,
        guardPolicyChanges: nextStatus.policy.guardPolicyChanges,
        guardExports: nextStatus.policy.guardExports,
        guardSessionLock: nextStatus.policy.guardSessionLock,
        guardCrystallineClearance: nextStatus.policy.guardCrystallineClearance ?? true,
        guardKeyRotation: nextStatus.policy.guardKeyRotation ?? true,
        guardCryptAdmission: nextStatus.policy.guardCryptAdmission ?? true,
        sessionTtlMinutes: nextStatus.policy.sessionTtlMinutes,
        lastVerifiedAt: nextStatus.lastVerifiedAt || undefined,
      };
      await saveSecurity2faConfig(firebaseUser.uid, payload).catch(() => {});
      onConfigSynced({
        id: 'primary',
        ownerId: firebaseUser.uid,
        ...payload,
        createdAt: securityConfig?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    },
    [firebaseUser?.uid, onConfigSynced, securityConfig?.createdAt]
  );

  const fetchSecurityStatus = useCallback(async () => {
    if (!firebaseUser?.uid) return;
    setIsLoading(true);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) return;
      const headers: Record<string, string> = {
        Authorization: `Bearer ${idToken}`,
      };
      if (assuranceToken) {
        headers['X-Nexus-2FA-Token'] = assuranceToken;
      }
      const [statusResp, audits] = await Promise.all([
        fetch('/api/security/2fa/status', { headers }),
        loadSecurityAuditLogs(firebaseUser.uid, 50).catch(() => []),
      ]);
      if (statusResp.ok) {
        const data = (await statusResp.json()) as SecurityServerStatus;
        setStatus(data);
        if (
          assuranceToken &&
          data.activeAssurance &&
          !data.activeAssurance.valid
        ) {
          onAssuranceChange(null, null);
        }
      }
      setFirestoreAudits(audits);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load security status.');
    } finally {
      setIsLoading(false);
    }
  }, [assuranceToken, firebaseUser?.uid, onAssuranceChange]);

  useEffect(() => {
    void fetchSecurityStatus();
  }, [fetchSecurityStatus]);

  const handleStartTotpSetup = async () => {
    setBannerError(null);
    setBannerSuccess(null);
    setIsLoading(true);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/totp/setup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          issuer: setupIssuer.trim() || 'Nexus Forensic Studio',
          accountLabel: firebaseUser?.email || 'operator',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to generate TOTP setup.');
      setPendingSetup(data);
      setSetupCode('');
      await syncAuditToFirestore(data.auditEntry);
      await fetchSecurityStatus();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to start TOTP setup.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleActivateTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerSuccess(null);
    setIsLoading(true);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/totp/activate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: setupCode.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        await syncAuditToFirestore(data.auditEntry);
        throw new Error(data.error || 'Authenticator verification failed.');
      }
      setPendingSetup(null);
      setSetupCode('');
      setRevealedBackupCodes(data.backupCodes || []);
      setStatus(data.status);
      onAssuranceChange(data.assuranceToken, data.assuranceExpiresAt);
      await syncConfigToFirestore(data.status);
      await syncAuditToFirestore(data.auditEntry);
      setBannerSuccess('Authenticator TOTP activated and 8 single-use recovery codes issued.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Activation failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerSuccess(null);
    setIsLoading(true);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/totp/disable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: disableCode.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        await syncAuditToFirestore(data.auditEntry);
        throw new Error(data.error || 'Unable to disable TOTP.');
      }
      setDisableCode('');
      setRevealedBackupCodes(null);
      setStatus(data.status);
      onAssuranceChange(null, null);
      await syncConfigToFirestore(data.status);
      await syncAuditToFirestore(data.auditEntry);
      setBannerSuccess('Authenticator TOTP disabled and active clearances revoked.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Disable failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegenerateBackupCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerSuccess(null);
    setIsLoading(true);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/backup-codes/regenerate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: regenCode.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Unable to rotate backup codes.');
      setRegenCode('');
      setRevealedBackupCodes(data.backupCodes || []);
      setStatus(data.status);
      await syncConfigToFirestore(data.status);
      await syncAuditToFirestore(data.auditEntry);
      setBannerSuccess('Rotated 8 fresh single-use recovery codes.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Rotation failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleBindPhoneFallback = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/phone/bind', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ phoneNumber: phoneInput.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to bind phone fallback.');
      setPhoneInput('');
      setStatus(data.status);
      await syncConfigToFirestore(data.status);
      await syncAuditToFirestore(data.auditEntry);
      setBannerSuccess(`SMS / Enclave OTP fallback bound to ${data.status.phoneMasked}.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to bind phone number.');
    }
  };

  const handleIssueChallenge = async () => {
    setBannerError(null);
    setBannerSuccess(null);
    setLatestReceipt(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/challenge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          actionScope: challengeScope,
          targetLabel: challengeLabel.trim() || 'Nexus Studio',
          sendPhoneOtp: sendSmsOnChallenge,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to issue challenge.');
      setActiveChallenge(data);
      setVerifyCode('');
      if (data.availableMethods?.[0]) {
        setVerifyMethod(data.availableMethods[0]);
      }
      await syncAuditToFirestore(data.auditEntry);
      await fetchSecurityStatus();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to issue challenge.');
    }
  };

  const handleVerifyChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          challengeId: activeChallenge?.challengeId,
          code: verifyCode.trim(),
          method: verifyMethod,
          actionScope: activeChallenge?.actionScope || challengeScope,
          targetLabel: activeChallenge?.targetLabel || challengeLabel,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.verified) {
        await syncAuditToFirestore(data.auditEntry);
        await fetchSecurityStatus();
        throw new Error(data.error || '2FA verification failed.');
      }
      setVerifyCode('');
      setActiveChallenge(null);
      setLatestReceipt(data.receipt);
      setStatus(data.status);
      onAssuranceChange(data.assuranceToken, data.assuranceExpiresAt);
      setInspectTokenInput(data.assuranceToken);
      await syncConfigToFirestore(data.status);
      await syncAuditToFirestore(data.auditEntry);
      setBannerSuccess(`Verified via ${data.method}. Signed receipt ${data.receipt.receiptId} issued.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  const handleCreateClientKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientLabel.trim()) return;
    setBannerError(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/clients', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ label: newClientLabel.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Unable to create verifier client key.');
      setNewClientLabel('');
      setIssuedClientKeyOnce({ label: data.client.label, apiKey: data.apiKeyOnce });
      setStatus(data.status);
      await syncAuditToFirestore(data.auditEntry);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to provision API key.');
    }
  };

  const handleRevokeClientKey = async (clientId: string) => {
    setBannerError(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch(`/api/security/2fa/clients/${encodeURIComponent(clientId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Unable to revoke client key.');
      setStatus(data.status);
      await syncAuditToFirestore(data.auditEntry);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to revoke key.');
    }
  };

  const handleValidateToken = async () => {
    setInspectResult(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/token/validate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ token: inspectTokenInput.trim() || assuranceToken || '' }),
      });
      const data = await resp.json();
      setInspectResult(JSON.stringify(data, null, 2));
    } catch (err) {
      setInspectResult(
        JSON.stringify({ valid: false, error: err instanceof Error ? err.message : 'Check failed' }, null, 2)
      );
    }
  };

  const handleUpdatePolicy = async (patch: Partial<SecurityGuardPolicy>) => {
    setBannerError(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/policy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(patch),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to update security policy.');
      setStatus(data.status);
      await syncConfigToFirestore(data.status);
      await syncAuditToFirestore(data.auditEntry);
      setBannerSuccess('Updated Studio step-up guardrails.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Policy update failed.');
    }
  };

  const handleLockdownNow = async () => {
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) throw new Error('Sign in with Google first.');
      const resp = await fetch('/api/security/2fa/lockdown', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Lockdown failed.');
      onAssuranceChange(null, null);
      setStatus(data.status);
      await syncAuditToFirestore(data.auditEntry);
      setBannerSuccess('Session locked down. All previously issued 2FA assurance tokens revoked.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Lockdown failed.');
    }
  };

  const handleDownloadBackupCodes = (codes: string[]) => {
    const content = [
      'Nexus Forensic Studio — 2FA Single-Use Recovery Codes',
      `Account: ${firebaseUser?.email || 'operator'}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      ...codes.map((c, idx) => `${idx + 1}. ${c}`),
      '',
      'Store these codes offline. Each code can only be used once.',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-studio-2fa-backup-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const combinedAudits = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        eventType: string;
        method: string;
        outcome: SecurityAuditOutcome;
        actionScope: string;
        targetLabel: string;
        summary: string;
        receiptHash: string;
        timestamp: string;
      }
    >();
    for (const item of status?.auditLog || []) {
      map.set(item.id, item);
    }
    for (const item of firestoreAudits) {
      if (!map.has(item.id)) {
        map.set(item.id, {
          id: item.id,
          eventType: item.eventType,
          method: item.method,
          outcome: item.outcome,
          actionScope: item.actionScope,
          targetLabel: item.targetLabel,
          summary: item.summary,
          receiptHash: item.receiptHash,
          timestamp: item.clientTimestamp || item.createdAt,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1))
      .filter((entry) => {
        if (auditFilterOutcome !== 'ALL' && entry.outcome !== auditFilterOutcome) {
          return false;
        }
        if (auditSearch.trim()) {
          const q = auditSearch.toLowerCase();
          return (
            entry.summary.toLowerCase().includes(q) ||
            entry.targetLabel.toLowerCase().includes(q) ||
            entry.eventType.toLowerCase().includes(q) ||
            entry.receiptHash.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [auditFilterOutcome, auditSearch, firestoreAudits, status?.auditLog]);

  if (!firebaseUser) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-4">
          <Shield className="w-10 h-10 text-teal-600 dark:text-teal-400 mx-auto" />
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Security &amp; 2FA Verification System
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Sign in with your verified Google account to enroll an Authenticator TOTP app, protect sensitive Nexus Studio actions, and issue cryptographic 2FA verification challenges.
          </p>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-teal-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-teal-500 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Sign in with Google</span>
          </button>
        </div>
      </div>
    );
  }

  const effectivePolicy = status?.policy || {
    guardVaultAccess: securityConfig?.guardVaultAccess ?? true,
    guardAdbBridge: securityConfig?.guardAdbBridge ?? true,
    guardPolicyChanges: securityConfig?.guardPolicyChanges ?? true,
    guardExports: securityConfig?.guardExports ?? false,
    guardSessionLock: securityConfig?.guardSessionLock ?? false,
    guardCrystallineClearance: securityConfig?.guardCrystallineClearance ?? true,
    guardKeyRotation: securityConfig?.guardKeyRotation ?? true,
    guardCryptAdmission: securityConfig?.guardCryptAdmission ?? true,
    sessionTtlMinutes: securityConfig?.sessionTtlMinutes ?? 30,
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            <span>Security Guard &amp; 2FA Verification System</span>
          </h1>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
            Enforces step-up 2FA gates across Nexus Studio and doubles as an RFC 6238 TOTP &amp; multi-factor verification service with signed cryptographic receipts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs flex items-center gap-2">
            {assuranceRemainingSec > 0 ? (
              <>
                <Unlock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                  2FA Verified
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {Math.floor(assuranceRemainingSec / 60)}m {String(assuranceRemainingSec % 60).padStart(2, '0')}s
                </span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  {status?.totpEnabled ? 'Step-Up Required' : 'Setup Pending'}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => void fetchSecurityStatus()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => void handleLockdownNow()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-600 hover:bg-rose-700 text-white rounded-md whitespace-nowrap cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Session Now</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Authenticator (TOTP)
          </div>
          <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
            {status?.totpEnabled ? 'Active (RFC 6238)' : 'Not Enrolled'}
          </div>
          <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            Period rotation: {secondsLeftInStep}s
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Recovery Backup Codes
          </div>
          <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {status?.backupCodesRemaining ?? 0} / {status?.backupCodesTotal ?? 8} unused
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Scrypt salted &amp; hashed
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            External Verifier Clients
          </div>
          <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {status?.verifierClients.length ?? 0} key(s) active
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            HMAC-SHA256 API gated
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Brute-Force Lockout
          </div>
          <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {status?.locked ? `Locked (${status.lockedRemainingSeconds}s)` : 'Armed (0 strikes)'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Epoch #{status?.revocationEpoch ?? 1}
          </div>
        </div>
      </div>

      {bannerError && (
        <div className="px-4 py-3 rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {bannerSuccess && (
        <div className="px-4 py-3 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>{bannerSuccess}</span>
          <button
            type="button"
            onClick={() => setBannerSuccess(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800">
        {(
          [
            { id: 'authenticator', label: 'Authenticator & Recovery', icon: QrCode },
            { id: 'verifier', label: '2FA Verifier Service & API', icon: KeyRound },
            { id: 'guardrails', label: 'Studio Guardrails & Posture', icon: Shield },
            { id: 'audit', label: `Audit Ledger (${combinedAudits.length})`, icon: Clock },
          ] as Array<{ id: CenterSubTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-teal-600 dark:border-teal-400 text-teal-700 dark:text-teal-300'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Authenticator & Recovery */}
      {subTab === 'authenticator' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  RFC 6238 Authenticator App (TOTP)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Compatible with Google Authenticator, Authy, 1Password, Apple Passwords, and hardware-backed TOTP apps.
                </p>
              </div>
              <div className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {secondsLeftInStep}s step
              </div>
            </div>

            {!status?.totpEnabled && !pendingSetup && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Issuer Label
                    </label>
                    <input
                      type="text"
                      value={setupIssuer}
                      onChange={(e) => setSetupIssuer(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Account Identity
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={firebaseUser.email || ''}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-500 dark:text-slate-400 font-mono"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => void handleStartTotpSetup()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-teal-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-teal-500 cursor-pointer disabled:opacity-50"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Generate Authenticator QR Secret</span>
                </button>
              </div>
            )}

            {pendingSetup && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-slate-50 dark:bg-slate-950 space-y-4">
                <div className="flex flex-col sm:flex-row gap-5 items-start">
                  <div className="p-2 bg-white border border-slate-200 rounded-md shrink-0">
                    <img
                      src={pendingSetup.qrDataUrl}
                      alt="TOTP Enrollment QR Code"
                      className="w-44 h-44 block"
                    />
                  </div>
                  <div className="flex-1 space-y-3 text-xs min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      1. Scan this QR code in your Authenticator app
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">
                      If you cannot scan the camera QR code, enter the Base32 key manually (SHA1 · 6 digits · 30 seconds):
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                        {pendingSetup.secretBase32}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(pendingSetup.secretBase32);
                          setCopiedSecret(true);
                          window.setTimeout(() => setCopiedSecret(false), 2000);
                        }}
                        className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Copy Base32 Secret"
                      >
                        {copiedSecret ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-500" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={(e) => void handleActivateTotp(e)}
                  className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-3"
                >
                  <div className="flex-1 min-w-[180px]">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      2. Confirm with current 6-digit authenticator code
                    </label>
                    <input
                      type="text"
                      value={setupCode}
                      onChange={(e) => setSetupCode(e.target.value)}
                      placeholder="123456"
                      maxLength={8}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md font-mono text-sm tracking-[0.2em] tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isLoading || setupCode.trim().length < 6}
                    className="px-4 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Verify &amp; Activate 2FA
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingSetup(null)}
                    className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </form>
              </div>
            )}

            {status?.totpEnabled && !pendingSetup && (
              <div className="space-y-4">
                <div className="p-4 rounded-md bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>TOTP Authenticator Enrolled &amp; Active</span>
                    </span>
                    <span className="font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
                      {status.totpIssuer}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-emerald-800 dark:text-emerald-300 break-all">
                    Fingerprint: sha256:{status.totpFingerprint.slice(0, 28)}…
                  </div>
                  {status.totpEnrolledAt && (
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                      Enrolled: {new Date(status.totpEnrolledAt).toLocaleString()}
                    </div>
                  )}
                </div>

                {/* Regenerate Backup Codes or Disable TOTP */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <form
                    onSubmit={(e) => void handleRegenerateBackupCodes(e)}
                    className="p-3.5 border border-slate-200 dark:border-slate-800 rounded-md space-y-2.5"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Rotate Recovery Backup Codes
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Enter a valid 6-digit TOTP code to issue 8 fresh recovery codes (invalidates older unused codes).
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={regenCode}
                        onChange={(e) => setRegenCode(e.target.value)}
                        placeholder="6-digit code"
                        maxLength={8}
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      />
                      <button
                        type="submit"
                        disabled={regenCode.trim().length < 6}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-800 text-white rounded hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        Rotate Codes
                      </button>
                    </div>
                  </form>

                  <form
                    onSubmit={(e) => void handleDisableTotp(e)}
                    className="p-3.5 border border-rose-200 dark:border-rose-900/60 rounded-md space-y-2.5"
                  >
                    <div className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                      Disable TOTP Authenticator
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Requires a current 6-digit TOTP or single-use backup code to remove enrollment.
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={disableCode}
                        onChange={(e) => setDisableCode(e.target.value)}
                        placeholder="TOTP or Backup"
                        maxLength={12}
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      />
                      <button
                        type="submit"
                        disabled={disableCode.trim().length < 6}
                        className="px-3 py-1.5 text-xs font-medium bg-rose-600 text-white rounded hover:bg-rose-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        Disable 2FA
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Backup Codes & SMS Fallback */}
          <div className="lg:col-span-5 space-y-5">
            {revealedBackupCodes && (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-md p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                    <span>Save Your Single-Use Backup Codes (Shown Once)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadBackupCodes(revealedBackupCodes)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download .txt</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {revealedBackupCodes.map((bk) => (
                    <div
                      key={bk}
                      className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded font-mono text-xs text-center text-slate-900 dark:text-slate-100 select-all tabular-nums"
                    >
                      {bk}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Phone className="w-4 h-4 text-slate-500" />
                  <span>Phone / SMS OTP Fallback</span>
                </h2>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {status?.phone2faEnabled ? status.phoneMasked : 'Unbound'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Bind a phone number to permit 6-digit SMS verification challenges (dispatched via Twilio when configured, or authenticated Enclave OTP preview).
              </p>
              <form onSubmit={(e) => void handleBindPhoneFallback(e)} className="flex gap-2">
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+1 555 234 5678"
                  className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!phoneInput.trim()}
                  className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-teal-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-teal-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  Bind Phone
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: 2FA Verifier Service & API */}
      {subTab === 'verifier' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Interactive Challenge Issuer & Verifier */}
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Interactive 2FA Verification Challenge
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Issue a live verification challenge for a Studio operation or external application, then verify and inspect its signed cryptographic receipt.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Verification Scope
                </label>
                <select
                  value={challengeScope}
                  onChange={(e) => setChallengeScope(e.target.value as SecurityActionScope)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                >
                  <option value="external_verify">external_verify (External App)</option>
                  <option value="app_unlock">app_unlock (Full Session Clearance)</option>
                  <option value="vault_access">vault_access (Secret Vault Gate)</option>
                  <option value="adb_bridge">adb_bridge (Device Bridge Gate)</option>
                  <option value="policy_change">policy_change (Policy Mutation)</option>
                  <option value="export_bundle">export_bundle (Enclave Export)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Target App / Action Label
                </label>
                <input
                  type="text"
                  value={challengeLabel}
                  onChange={(e) => setChallengeLabel(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {status?.phone2faEnabled && (
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendSmsOnChallenge}
                  onChange={(e) => setSendSmsOnChallenge(e.target.checked)}
                />
                <span>Also dispatch 6-digit SMS / Enclave OTP to {status.phoneMasked}</span>
              </label>
            )}

            <button
              type="button"
              onClick={() => void handleIssueChallenge()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-teal-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-teal-500 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Issue 2FA Challenge</span>
            </button>

            {activeChallenge && (
              <form
                onSubmit={(e) => void handleVerifyChallenge(e)}
                className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md space-y-3 text-xs"
              >
                <div className="flex items-center justify-between font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  <span>Challenge: {activeChallenge.challengeId}</span>
                  <span>Expires 5m</span>
                </div>
                {activeChallenge.previewPhoneCode && (
                  <div className="p-2 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded font-mono text-teal-800 dark:text-teal-200">
                    Enclave Phone OTP: <strong>{activeChallenge.previewPhoneCode}</strong>
                  </div>
                )}
                <div className="flex gap-2">
                  <select
                    value={verifyMethod}
                    onChange={(e) => setVerifyMethod(e.target.value as SecurityVerificationMethod)}
                    className="px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs"
                  >
                    {activeChallenge.availableMethods.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                    placeholder="Enter code"
                    className="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded font-mono tracking-wider tabular-nums"
                  />
                  <button
                    type="submit"
                    disabled={!verifyCode.trim()}
                    className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white font-medium rounded disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    Verify Code
                  </button>
                </div>
              </form>
            )}

            {latestReceipt && (
              <div className="p-4 rounded-md bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2 text-xs">
                <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Signed Verification Receipt ({latestReceipt.receiptId})
                </div>
                <div className="font-mono text-[11px] text-emerald-800 dark:text-emerald-300 space-y-1 break-all">
                  <div>Method: {latestReceipt.method} | Scope: {latestReceipt.actionScope}</div>
                  <div>SHA-256: {latestReceipt.receiptHash}</div>
                  <div>HMAC Sig: {latestReceipt.receiptSignature}</div>
                </div>
              </div>
            )}
          </div>

          {/* External 2FA API Client Keys & Token Introspector */}
          <div className="lg:col-span-6 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Server className="w-4 h-4 text-slate-500" />
                  <span>External App Verifier API Keys</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Allow external apps, scripts, or connected devices to use Nexus Studio as their 2FA provider via <code className="font-mono">X-Nexus-2FA-Client-Key</code>.
                </p>
              </div>

              <form onSubmit={(e) => void handleCreateClientKey(e)} className="flex gap-2">
                <input
                  type="text"
                  value={newClientLabel}
                  onChange={(e) => setNewClientLabel(e.target.value)}
                  placeholder="Client label (e.g. Home Router Admin)"
                  className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <button
                  type="submit"
                  disabled={!newClientLabel.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-teal-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-teal-500 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Issue API Key</span>
                </button>
              </form>

              {issuedClientKeyOnce && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-md space-y-2 text-xs">
                  <div className="font-semibold text-amber-950 dark:text-amber-200">
                    Copy API key for &ldquo;{issuedClientKeyOnce.label}&rdquo; now (shown once):
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2 py-1.5 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded font-mono text-[11px] break-all">
                      {issuedClientKeyOnce.apiKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(issuedClientKeyOnce.apiKey);
                        setCopiedClientKey(true);
                        window.setTimeout(() => setCopiedClientKey(false), 2000);
                      }}
                      className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded cursor-pointer"
                    >
                      {copiedClientKey ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                {(status?.verifierClients || []).length === 0 ? (
                  <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                    No external verifier API keys issued yet.
                  </div>
                ) : (
                  status?.verifierClients.map((cli) => (
                    <div key={cli.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {cli.label}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {cli.keyPrefix} · {cli.lastUsedAt ? `used ${new Date(cli.lastUsedAt).toLocaleString()}` : 'never used'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRevokeClientKey(cli.id)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                        title="Revoke API key"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Token Introspector */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Terminal className="w-4 h-4 text-slate-500" />
                <span>2FA Assurance Token Introspector</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={inspectTokenInput}
                  onChange={(e) => setInspectTokenInput(e.target.value)}
                  placeholder={assuranceToken ? 'Loaded active token (or paste another)' : 'Paste nexus 2FA assurance token...'}
                  className="flex-1 px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => void handleValidateToken()}
                  className="px-3 py-1.5 bg-slate-900 dark:bg-slate-800 text-white font-medium rounded whitespace-nowrap cursor-pointer"
                >
                  Validate Token
                </button>
              </div>
              {inspectResult && (
                <pre className="p-3 bg-slate-950 text-emerald-300 rounded font-mono text-[11px] overflow-x-auto">
                  {inspectResult}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Studio Guardrails & Posture */}
      {subTab === 'guardrails' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Protected Action Step-Up Policies
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Require fresh 2FA verification before sensitive modules or destructive operations execute inside Nexus Studio.
              </p>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
              {(
                [
                  {
                    key: 'guardVaultAccess',
                    title: 'GemGem Secret Vault & Credentials',
                    desc: 'Prompt for 2FA step-up before unlocking encrypted secret records.',
                  },
                  {
                    key: 'guardAdbBridge',
                    title: 'USB / Wireless ADB & Device Bridge',
                    desc: 'Require 2FA clearance before pairing devices or dispatching ADB actions.',
                  },
                  {
                    key: 'guardPolicyChanges',
                    title: 'Security & RBAC Policy Changes',
                    desc: 'Protect enclave policy updates and verifier API key mutations.',
                  },
                  {
                    key: 'guardExports',
                    title: 'Forensic Archive & Bundle Exports',
                    desc: 'Verify operator identity prior to exporting enclave ZIPs or lineages.',
                  },
                  {
                    key: 'guardSessionLock',
                    title: 'Strict Workspace Entry Lock',
                    desc: 'Hold a verification lock banner across guarded workspaces until verified.',
                  },
                  {
                    key: 'guardCrystallineClearance',
                    title: 'Crystalline Classified Clearance Gate',
                    desc: 'Require active Security Center clearance before opening classified ADAM policies, TDoc transitions, or CRYPT ledger records.',
                  },
                  {
                    key: 'guardKeyRotation',
                    title: 'Ed25519 Signing Key Rotation & Revocation',
                    desc: 'Require fresh 2FA clearance before rotating or revoking server-sealed Crystalline signing keys.',
                  },
                  {
                    key: 'guardCryptAdmission',
                    title: 'CRYPT Registry Admission & Revocation',
                    desc: 'Require Security Center clearance before promoting artifacts to CRYPT_ACCEPTED or revoking admitted entries.',
                  },
                ] as Array<{ key: keyof SecurityGuardPolicy; title: string; desc: string }>
              ).map((item) => {
                const enabled = Boolean(effectivePolicy[item.key]);
                return (
                  <div key={item.key} className="p-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.desc}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleUpdatePolicy({ [item.key]: !enabled })}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        enabled
                          ? 'bg-teal-600 border-teal-600 text-white'
                          : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {enabled ? 'Enforced' : 'Off'}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
              <div>
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  Step-Up Clearance Window
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Duration before 2FA assurance token expires
                </div>
              </div>
              <select
                value={effectivePolicy.sessionTtlMinutes}
                onChange={(e) =>
                  void handleUpdatePolicy({ sessionTtlMinutes: Number(e.target.value) })
                }
                className="px-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md font-mono text-xs tabular-nums"
              >
                <option value={5}>5 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={60}>60 minutes</option>
                <option value={120}>120 minutes</option>
                <option value={240}>240 minutes</option>
              </select>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Runtime Security Posture
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md text-xs">
              {[
                {
                  label: 'HTTPS Transport Proxy Verification',
                  ok: Boolean(status?.posture?.httpsTransport),
                  detail: status?.posture?.httpsTransport ? 'TLS Active' : 'Local HTTP',
                },
                {
                  label: 'Persistent Server Signing Key',
                  ok: Boolean(status?.posture?.persistentSigningKeyConfigured),
                  detail: status?.posture?.persistentSigningKeyConfigured
                    ? 'Env Secret Active'
                    : 'Ephemeral 256-bit Key',
                },
                {
                  label: 'TOTP Replay Step Guard',
                  ok: true,
                  detail: 'Single-use 30s counter',
                },
                {
                  label: 'Timing-Safe Verification Compare',
                  ok: true,
                  detail: 'crypto.timingSafeEqual',
                },
                {
                  label: 'Backup Code Hashing',
                  ok: true,
                  detail: '16-byte salt + scrypt',
                },
                {
                  label: 'SMS Carrier Gateway (Twilio)',
                  ok: Boolean(status?.posture?.smsGatewayConfigured),
                  detail: status?.posture?.smsGatewayConfigured
                    ? 'Configured'
                    : 'Enclave OTP Preview',
                },
              ].map((row) => (
                <div key={row.label} className="p-3 flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                  <span
                    className={`font-mono text-[11px] whitespace-nowrap ${
                      row.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {row.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Audit Ledger */}
      {subTab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Immutable Security &amp; Verification Audit Ledger
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Append-only verification receipts persisted to Firestore <code className="font-mono">security_audit_logs</code>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter events or hashes..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
              <select
                value={auditFilterOutcome}
                onChange={(e) =>
                  setAuditFilterOutcome(e.target.value as 'ALL' | SecurityAuditOutcome)
                }
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              >
                <option value="ALL">All Outcomes</option>
                <option value="SUCCESS">Success</option>
                <option value="FAILED">Failed</option>
                <option value="LOCKED">Locked</option>
                <option value="INFO">Info</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Timestamp</th>
                  <th className="px-3 py-2.5">Outcome</th>
                  <th className="px-3 py-2.5">Event</th>
                  <th className="px-3 py-2.5">Scope / Target</th>
                  <th className="px-3 py-2.5">Summary</th>
                  <th className="px-3 py-2.5">Receipt SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {combinedAudits.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-6 text-center text-slate-500 dark:text-slate-400"
                    >
                      No security audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  combinedAudits.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {new Date(ev.timestamp).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] font-mono border rounded ${outcomeStyle(
                            ev.outcome
                          )}`}
                        >
                          {ev.outcome}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {ev.eventType} ({ev.method})
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                        <div className="font-medium truncate max-w-[160px]">{ev.targetLabel}</div>
                        <div className="font-mono text-[10px] text-slate-500">{ev.actionScope}</div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 max-w-xs">
                        {ev.summary}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {ev.receiptHash.slice(0, 14)}…
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
