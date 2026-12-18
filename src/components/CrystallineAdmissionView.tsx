import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileSearch,
  GitBranch,
  KeyRound,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  AZAZEL_MITRE_DEFENSE_LAYER,
  computeVhdFooterChecksum,
  CRYPTIC_PUBLIC_REPO_CONTRACT,
  GAIA_SOURCE_MANIFEST_V1,
  PIETAS_SEAL_ASSET_PATH,
  runBerhVhdSelfTest,
  runQuineSpindleVerification,
  SOVEREIGN_SEAL_PROFILE,
  type SourceManifestItem,
} from '../data/crystallineForensicData';
import {
  appendTdocTransitionToFirestore,
  loadCrystallineFirestoreSummary,
  saveCrystallinePolicyToFirestore,
  saveCryptRecordToFirestore,
  type CrystallineDivisionId,
  type CrystallineLifecycleState,
} from '../utils/crystallineFirestore';
import {
  getFirebaseBearerToken,
  type Security2faConfigRecord,
  type SecurityActionScope,
} from '../utils/security2faFirestore';
import { VideoEncodingForensicsPanel } from './VideoEncodingForensicsPanel';

interface CrystallineDivisionSpec {
  id: CrystallineDivisionId;
  name: string;
  shortName: string;
  classification: string;
  pietasSealAuthorized: boolean;
  mandate: string;
  authorityScope: string;
}

interface PublicSigningKeyRecord {
  keyId: string;
  algorithm: 'Ed25519';
  divisionScope: CrystallineDivisionId;
  publicKeyPem: string;
  fingerprint: string;
  status: 'active' | 'rotated' | 'revoked';
  createdAt: string;
  rotatedAt: string | null;
  revokedAt: string | null;
}

interface AdamPolicyRecord {
  policyId: string;
  name: string;
  divisionId: CrystallineDivisionId;
  minVersion: string;
  allowedCapabilities: string[];
  requiredEvidenceTypes: string[];
  revokedDigests: string[];
  requireParentLineage: boolean;
  requireValidSignature: boolean;
  active: boolean;
  expiresAt: string;
  policyHash: string;
  createdAt: string;
  updatedAt: string;
}

interface EvidenceReceiptRecord {
  evidenceId: string;
  evidenceType: string;
  label: string;
  digestBlake2b: string;
  summary: string;
  keyId: string;
  signature: string;
  createdAt: string;
  metadata?: Record<string, string | number | boolean>;
}

interface AdamGateCheck {
  gateId: string;
  label: string;
  passed: boolean;
  detail: string;
}

interface AdamDecisionRecord {
  decisionId: string;
  candidateId: string;
  policyId: string;
  policyName: string;
  divisionId: CrystallineDivisionId;
  verdict: 'AUTHORIZED' | 'DENIED';
  checks: AdamGateCheck[];
  decisionHash: string;
  keyId: string;
  signature: string;
  evaluatedAt: string;
}

interface MoltenDiamondReport {
  ticketId: string;
  candidateId: string;
  divisionId: CrystallineDivisionId;
  verdict: 'MOLTEN_DIAMOND' | 'QUARANTINED';
  reconstructedDigest: string;
  digestMatched: boolean;
  checks: AdamGateCheck[];
  evidenceDigest: string;
  keyId: string;
  signature: string;
  executedAt: string;
}

interface CandidateArtifactRecord {
  candidateId: string;
  name: string;
  version: string;
  sourceRef: string;
  divisionId: CrystallineDivisionId;
  state: CrystallineLifecycleState;
  blake2b256: string;
  sha256: string;
  byteSize: number;
  requestedCapabilities: string[];
  dependencies: string[];
  parentCandidateId: string;
  submitterKeyId: string;
  submitterSignature: string;
  evidenceReceipts: EvidenceReceiptRecord[];
  lastAdamDecision: AdamDecisionRecord | null;
  lastMoltenReport: MoltenDiamondReport | null;
  createdAt: string;
  updatedAt: string;
}

interface TdocTransitionRecord {
  transitionId: string;
  sequenceIndex: number;
  ledgerFormat: 'cryptic-seed-ledger/v1';
  candidateId: string;
  candidateName: string;
  version: string;
  divisionId: CrystallineDivisionId;
  fromState: 'NONE' | CrystallineLifecycleState;
  toState: CrystallineLifecycleState;
  executionTicketId: string;
  parentTransitionId: string;
  adamDecisionHash: string;
  evidenceDigest: string;
  prevLedgerHash: string;
  keyedAuthenticator: string;
  recordHash: string;
  keyId: string;
  ed25519Signature: string;
  summary: string;
  timestamp: string;
}

interface CryptRegistryEntry {
  registryId: string;
  candidateId: string;
  candidateName: string;
  version: string;
  sourceRef: string;
  divisionId: CrystallineDivisionId;
  classification: 'CRYSTALLINE' | 'CRYPT_ACCEPTED' | 'REVOKED';
  pietasSealAuthorized: boolean;
  blake2b256: string;
  merkleLeafHash: string;
  merkleRoot: string;
  merkleProof: string[];
  checkpointId: string;
  keyId: string;
  checkpointSignature: string;
  revocationReason: string | null;
  admittedAt: string;
  updatedAt: string;
}

interface CrystallineServerState {
  ledgerFormat: 'cryptic-seed-ledger/v1';
  operatorEmail: string;
  clearance: {
    allowed: boolean;
    requires2fa: boolean;
    remainingSeconds?: number;
    method?: string;
    reason?: string;
  };
  divisions: CrystallineDivisionSpec[];
  trustStore: PublicSigningKeyRecord[];
  policies: AdamPolicyRecord[];
  candidates: CandidateArtifactRecord[];
  transitions: TdocTransitionRecord[];
  cryptRegistry: CryptRegistryEntry[];
  latestCheckpoint: {
    checkpointId: string;
    merkleRoot: string;
    leafCount: number;
    keyId: string;
    signature: string;
    anchoredAt: string;
  } | null;
  chainIntegrity: {
    intact: boolean;
    checkedCount: number;
    brokenAt: string | null;
  };
}

interface MerkleVerificationResult {
  registryId: string;
  merkleVerified: boolean;
  computedRoot: string;
  expectedRoot: string;
  steps: Array<{ step: number; side: string; sibling: string; result: string }>;
  checkpointKeyId: string;
  checkpointKeyValid: boolean;
  chainIntegrity: { intact: boolean; checkedCount: number; brokenAt: string | null };
}

interface CertScalpelResult {
  host: string;
  port: number;
  certificate: {
    protocol: string;
    authorized: boolean;
    authorizationError: string | null;
    subject: Record<string, string>;
    issuer: Record<string, string>;
    serialNumber: string;
    validFrom: string;
    validTo: string;
    fingerprint256: string;
    daysRemaining: number;
    health: 'HEALTHY' | 'EXPIRING_SOON' | 'EXPIRED';
  };
  evidenceReceipt: {
    evidenceType: string;
    label: string;
    digestHex: string;
    summary: string;
    keyId: string;
    signature: string;
  };
}

type StudioSubTab = 'pipeline' | 'policies' | 'registry' | 'forensic';

export interface CrystallineAdmissionViewProps {
  firebaseUser: User | null;
  securityConfig: Security2faConfigRecord | null;
  twoFaAssuranceToken: string | null;
  twoFaAssuranceExpiresAt: string | null;
  onRequestStepUp: (
    scope: SecurityActionScope,
    targetLabel: string,
    onUnlocked: (freshToken?: string) => void
  ) => void;
  onOpenSecurityCenter: () => void;
  onRequestSignIn: () => void;
}

const LIFECYCLE_STAGES: CrystallineLifecycleState[] = [
  'CANDIDATE',
  'INSPECTED',
  'AUTHORIZED',
  'MOLTEN_DIAMOND',
  'CRYSTALLINE',
  'CRYPT_ACCEPTED',
];

const STATE_TEXT_COLOR: Record<CrystallineLifecycleState, string> = {
  CANDIDATE: 'text-slate-600 dark:text-slate-400',
  INSPECTED: 'text-sky-700 dark:text-sky-400',
  AUTHORIZED: 'text-indigo-700 dark:text-indigo-400',
  MOLTEN_DIAMOND: 'text-amber-700 dark:text-amber-400',
  CRYSTALLINE: 'text-teal-700 dark:text-teal-400',
  CRYPT_ACCEPTED: 'text-emerald-700 dark:text-emerald-400',
  DENIED: 'text-rose-700 dark:text-rose-400',
  QUARANTINED: 'text-rose-700 dark:text-rose-400',
};

function shortHash(hex: string, chars = 14): string {
  if (!hex) return '—';
  return hex.length <= chars ? hex : `${hex.slice(0, chars)}…`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export const CrystallineAdmissionView: React.FC<CrystallineAdmissionViewProps> = ({
  firebaseUser,
  securityConfig,
  twoFaAssuranceToken,
  twoFaAssuranceExpiresAt,
  onRequestStepUp,
  onOpenSecurityCenter,
  onRequestSignIn,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('pipeline');
  const [serverState, setServerState] = useState<CrystallineServerState | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'ok' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [clearanceLock, setClearanceLock] = useState<{
    requiredScope: SecurityActionScope;
    reason: string;
  } | null>(null);

  const [activeDivisionId, setActiveDivisionId] = useState<CrystallineDivisionId>('crypt_sovereign');
  const [pietasImageFailed, setPietasImageFailed] = useState(false);
  const [firestoreSyncedCounts, setFirestoreSyncedCounts] = useState<{
    policies: number;
    transitions: number;
    cryptRecords: number;
  }>({ policies: 0, transitions: 0, cryptRecords: 0 });

  // Pipeline tab states
  const [candidateSearch, setCandidateSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'ALL' | CrystallineLifecycleState>('ALL');
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [selectedPolicyId, setSelectedPolicyId] = useState<string>('');
  const [admitDivisionId, setAdmitDivisionId] = useState<CrystallineDivisionId>('crypt_sovereign');
  const [showIntakeForm, setShowIntakeForm] = useState(false);

  // New candidate intake form
  const [intakeName, setIntakeName] = useState('');
  const [intakeVersion, setIntakeVersion] = useState('1.1.0');
  const [intakeSourceRef, setIntakeSourceRef] = useState('github.com/Azazeleous/CRYPTIC@feature/crystalline-admission-v1');
  const [intakeDivision, setIntakeDivision] = useState<CrystallineDivisionId>('public_intake');
  const [intakeCapabilities, setIntakeCapabilities] = useState('ledger.read, ledger.append, merkle.prove');
  const [intakeDependencies, setIntakeDependencies] = useState('cryptic-seed-ledger/v1, ed25519-trust-store');
  const [intakeParentId, setIntakeParentId] = useState('cryptic-seed-ledger/v1:genesis');
  const [intakePayloadText, setIntakePayloadText] = useState('');

  // Policy editor form
  const [polName, setPolName] = useState('');
  const [polDivision, setPolDivision] = useState<CrystallineDivisionId>('adam_authority');
  const [polMinVersion, setPolMinVersion] = useState('1.0.0');
  const [polCapabilities, setPolCapabilities] = useState(
    'ledger.read, ledger.append, merkle.prove, tls.inspect, vhd.verify, mitre.attest, quine.verify'
  );
  const [polEvidence, setPolEvidence] = useState('provenance_digest');
  const [polRequireLineage, setPolRequireLineage] = useState(true);
  const [polRequireSig, setPolRequireSig] = useState(true);
  const [expandedKeyId, setExpandedKeyId] = useState<string | null>(null);
  const [rotateDivisionScope, setRotateDivisionScope] = useState<CrystallineDivisionId>('adam_authority');

  // Registry & Ledger tab states
  const [merkleVerification, setMerkleVerification] = useState<MerkleVerificationResult | null>(null);
  const [certificateEntry, setCertificateEntry] = useState<CryptRegistryEntry | null>(null);
  const [revokeTargetId, setRevokeTargetId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState('');

  // Forensic Intake & Public Contract states
  const [manifestSearch, setManifestSearch] = useState('');
  const [manifestKindFilter, setManifestKindFilter] = useState<string>('ALL');
  const [tlsHost, setTlsHost] = useState('github.com');
  const [tlsPort, setTlsPort] = useState<number>(443);
  const [certResult, setCertResult] = useState<CertScalpelResult | null>(null);
  const [quineSeed, setQuineSeed] = useState('CRYSTALLINE_V1_SPINDLE');
  const [quinePortCount, setQuinePortCount] = useState<number>(4);
  const [quineForwardedPort, setQuineForwardedPort] = useState<number | null>(null);
  const [quineOutput, setQuineOutput] = useState(() =>
    runQuineSpindleVerification('CRYSTALLINE_V1_SPINDLE', 4, null)
  );
  const [berhResult, setBerhResult] = useState(() => runBerhVhdSelfTest(104729, 64));
  const [uploadedVhdAudit, setUploadedVhdAudit] = useState<{
    filename: string;
    bytes: number;
    magic: string;
    storedChecksum: string;
    computedChecksum: string;
    valid: boolean;
  } | null>(null);
  const [mitreSearch, setMitreSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const authorizedFetch = useCallback(
    async <T,>(
      url: string,
      options: { method?: 'GET' | 'POST'; body?: unknown; tokenOverride?: string } = {}
    ): Promise<
      | { ok: true; data: T }
      | { ok: false; requiresStepUp: true; requiredScope: SecurityActionScope; error: string }
      | { ok: false; requiresStepUp: false; error: string }
    > => {
      const idToken = await getFirebaseBearerToken();
      if (!idToken) {
        return { ok: false, requiresStepUp: false, error: 'Google operator sign-in required.' };
      }
      const assurance = options.tokenOverride || twoFaAssuranceToken || '';
      const headers: Record<string, string> = {
        Authorization: `Bearer ${idToken}`,
      };
      if (assurance) {
        headers['x-nexus-2fa-token'] = assurance;
      }
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }
      try {
        const res = await fetch(url, {
          method: options.method || 'GET',
          headers,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        });
        const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          if (res.status === 403 && json.requiresStepUp) {
            return {
              ok: false,
              requiresStepUp: true,
              requiredScope: (json.requiredScope as SecurityActionScope) || 'crystalline_clearance',
              error: String(json.error || 'Security Center clearance verification required.'),
            };
          }
          return {
            ok: false,
            requiresStepUp: false,
            error: String(json.error || `Request failed (${res.status}).`),
          };
        }
        return { ok: true, data: json as T };
      } catch (err) {
        return {
          ok: false,
          requiresStepUp: false,
          error: err instanceof Error ? err.message : 'Network request failed.',
        };
      }
    },
    [twoFaAssuranceToken]
  );

  const refreshFirestoreCounts = useCallback(async (uid: string) => {
    try {
      const summary = await loadCrystallineFirestoreSummary(uid);
      setFirestoreSyncedCounts({
        policies: summary.policiesCount,
        transitions: summary.transitions.length,
        cryptRecords: summary.cryptRecords.length,
      });
    } catch {
      // Non-fatal
    }
  }, []);

  const loadState = useCallback(
    async (tokenOverride?: string) => {
      if (!firebaseUser) {
        setServerState(null);
        setClearanceLock(null);
        return;
      }
      setIsLoading(true);
      const res = await authorizedFetch<{ ok: true; state: CrystallineServerState }>(
        '/api/crystalline/state',
        { tokenOverride }
      );
      setIsLoading(false);
      if (res.ok) {
        setClearanceLock(null);
        setServerState(res.data.state);
        if (!selectedCandidateId && res.data.state.candidates.length > 0) {
          setSelectedCandidateId(res.data.state.candidates[0].candidateId);
        }
        if (!selectedPolicyId && res.data.state.policies.length > 0) {
          setSelectedPolicyId(res.data.state.policies[0].policyId);
        }
        void refreshFirestoreCounts(firebaseUser.uid);
      } else if (res.requiresStepUp) {
        setClearanceLock({
          requiredScope: res.requiredScope,
          reason: res.error,
        });
      } else {
        setStatusNotice({ tone: 'error', text: res.error });
      }
    },
    [authorizedFetch, firebaseUser, refreshFirestoreCounts, selectedCandidateId, selectedPolicyId]
  );

  useEffect(() => {
    if (!firebaseUser) {
      setServerState(null);
      setClearanceLock(null);
      return;
    }
    void loadState();
  }, [firebaseUser?.uid, twoFaAssuranceToken]);

  const activeDivision = useMemo<CrystallineDivisionSpec | null>(() => {
    if (!serverState) return null;
    return (
      serverState.divisions.find((d) => d.id === activeDivisionId) ||
      serverState.divisions[0] ||
      null
    );
  }, [serverState, activeDivisionId]);

  const lifecycleCounts = useMemo(() => {
    const counts: Record<CrystallineLifecycleState, number> = {
      CANDIDATE: 0,
      INSPECTED: 0,
      AUTHORIZED: 0,
      MOLTEN_DIAMOND: 0,
      CRYSTALLINE: 0,
      CRYPT_ACCEPTED: 0,
      DENIED: 0,
      QUARANTINED: 0,
    };
    if (!serverState) return counts;
    for (const c of serverState.candidates) {
      counts[c.state] = (counts[c.state] || 0) + 1;
    }
    return counts;
  }, [serverState]);

  const filteredCandidates = useMemo(() => {
    if (!serverState) return [];
    const q = candidateSearch.trim().toLowerCase();
    return serverState.candidates.filter((c) => {
      if (stateFilter !== 'ALL' && c.state !== stateFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.candidateId.toLowerCase().includes(q) ||
        c.sourceRef.toLowerCase().includes(q) ||
        c.blake2b256.toLowerCase().includes(q)
      );
    });
  }, [serverState, candidateSearch, stateFilter]);

  const selectedCandidate = useMemo(() => {
    if (!serverState) return null;
    return (
      serverState.candidates.find((c) => c.candidateId === selectedCandidateId) ||
      filteredCandidates[0] ||
      serverState.candidates[0] ||
      null
    );
  }, [serverState, selectedCandidateId, filteredCandidates]);

  const filteredManifest = useMemo(() => {
    const q = manifestSearch.trim().toLowerCase();
    return GAIA_SOURCE_MANIFEST_V1.filter((item) => {
      if (manifestKindFilter !== 'ALL' && item.kind !== manifestKindFilter) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.sha256.toLowerCase().includes(q);
    });
  }, [manifestSearch, manifestKindFilter]);

  const manifestKinds = useMemo(() => {
    const set = new Set(GAIA_SOURCE_MANIFEST_V1.map((i) => i.kind));
    return ['ALL', ...Array.from(set).sort()];
  }, []);

  const filteredMitre = useMemo(() => {
    const q = mitreSearch.trim().toLowerCase();
    return AZAZEL_MITRE_DEFENSE_LAYER.filter((t) => {
      if (!q) return true;
      return t.techniqueID.toLowerCase().includes(q) || t.comment.toLowerCase().includes(q);
    });
  }, [mitreSearch]);

  const filteredTransitions = useMemo(() => {
    if (!serverState) return [];
    const q = ledgerFilter.trim().toLowerCase();
    if (!q) return serverState.transitions;
    return serverState.transitions.filter(
      (t) =>
        t.candidateName.toLowerCase().includes(q) ||
        t.transitionId.toLowerCase().includes(q) ||
        t.toState.toLowerCase().includes(q) ||
        t.recordHash.toLowerCase().includes(q)
    );
  }, [serverState, ledgerFilter]);

  const syncTransitionsToFirestore = useCallback(
    async (transitions: TdocTransitionRecord[]) => {
      if (!firebaseUser?.uid) return;
      for (const tr of transitions) {
        await appendTdocTransitionToFirestore(firebaseUser.uid, tr).catch(() => {});
      }
      void refreshFirestoreCounts(firebaseUser.uid);
    },
    [firebaseUser?.uid, refreshFirestoreCounts]
  );

  const copyText = (id: string, value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  };

  // ── Actions ──

  const handleSubmitCandidate = async (
    payload: {
      name: string;
      version: string;
      sourceRef: string;
      divisionId: CrystallineDivisionId;
      payloadText?: string;
      existingSha256?: string;
      byteSize?: number;
      requestedCapabilities: string[];
      dependencies: string[];
      parentCandidateId: string;
      evidenceReceipts?: Array<{
        evidenceType: string;
        label: string;
        summary: string;
        digestHex?: string;
      }>;
    },
    tokenOverride?: string
  ) => {
    setBusyAction('intake');
    const res = await authorizedFetch<{
      ok: true;
      candidate: CandidateArtifactRecord;
      transitions: TdocTransitionRecord[];
      state: CrystallineServerState;
    }>('/api/crystalline/candidates/intake', {
      method: 'POST',
      body: payload,
      tokenOverride,
    });
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setSelectedCandidateId(res.data.candidate.candidateId);
      setShowIntakeForm(false);
      setSubTab('pipeline');
      setStatusNotice({
        tone: 'ok',
        text: `Staged "${res.data.candidate.name}" v${res.data.candidate.version} and captured BLAKE2b-256 provenance.`,
      });
      void syncTransitionsToFirestore(res.data.transitions);
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, `Stage Candidate ${payload.name}`, (fresh) => {
        void handleSubmitCandidate(payload, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleCustomIntakeForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!intakeName.trim()) {
      setStatusNotice({ tone: 'error', text: 'Provide a candidate artifact name.' });
      return;
    }
    void handleSubmitCandidate({
      name: intakeName.trim(),
      version: intakeVersion.trim() || '1.0.0',
      sourceRef: intakeSourceRef.trim() || 'public-intake://manual',
      divisionId: intakeDivision,
      payloadText: intakePayloadText.trim() || undefined,
      requestedCapabilities: intakeCapabilities
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      dependencies: intakeDependencies
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      parentCandidateId: intakeParentId.trim() || 'cryptic-seed-ledger/v1:genesis',
    });
  };

  const handleStageManifestItem = (item: SourceManifestItem) => {
    void handleSubmitCandidate({
      name: item.name,
      version: '1.0.0',
      sourceRef: `gaia.source.v1://${item.name}`,
      divisionId: activeDivisionId,
      existingSha256: item.sha256,
      byteSize: item.bytes,
      requestedCapabilities: ['ledger.read', 'merkle.prove', 'telemetry.read'],
      dependencies: ['gaia.source.v1', 'cryptic-seed-ledger/v1'],
      parentCandidateId: 'gaia.source.v1:manifest',
    });
  };

  const handleAttachEvidence = async (
    candidateId: string,
    receipt: { evidenceType: string; label: string; summary: string; digestHex?: string },
    tokenOverride?: string
  ) => {
    setBusyAction(`ev:${receipt.evidenceType}`);
    const res = await authorizedFetch<{
      ok: true;
      candidate: CandidateArtifactRecord;
      state: CrystallineServerState;
    }>('/api/crystalline/candidates/evidence', {
      method: 'POST',
      body: { candidateId, ...receipt },
      tokenOverride,
    });
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setStatusNotice({
        tone: 'ok',
        text: `Attached signed ${receipt.evidenceType} receipt to "${res.data.candidate.name}".`,
      });
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, `Attach ${receipt.evidenceType} Receipt`, (fresh) => {
        void handleAttachEvidence(candidateId, receipt, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleEvaluateAdam = async (candidateId: string, tokenOverride?: string) => {
    setBusyAction(`adam:${candidateId}`);
    const res = await authorizedFetch<{
      ok: true;
      decision: AdamDecisionRecord;
      transition: TdocTransitionRecord;
      state: CrystallineServerState;
    }>('/api/crystalline/adam/evaluate', {
      method: 'POST',
      body: { candidateId, policyId: selectedPolicyId || undefined },
      tokenOverride,
    });
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setStatusNotice({
        tone: res.data.decision.verdict === 'AUTHORIZED' ? 'ok' : 'error',
        text:
          res.data.decision.verdict === 'AUTHORIZED'
            ? `ADAM authorized candidate (${res.data.decision.checks.length}/${res.data.decision.checks.length} gates passed). Ready for Molten Diamond.`
            : `ADAM denied candidate — excluded from Molten Diamond with full evidence retained.`,
      });
      void syncTransitionsToFirestore([res.data.transition]);
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, 'ADAM Policy Evaluation', (fresh) => {
        void handleEvaluateAdam(candidateId, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleRunMolten = async (
    candidateId: string,
    simulateTamper: boolean,
    tokenOverride?: string
  ) => {
    setBusyAction(`molten:${candidateId}:${simulateTamper ? 'tamper' : 'clean'}`);
    const res = await authorizedFetch<{
      ok: true;
      report: MoltenDiamondReport;
      transition: TdocTransitionRecord;
      state: CrystallineServerState;
    }>('/api/crystalline/molten/run', {
      method: 'POST',
      body: { candidateId, simulateTamper },
      tokenOverride,
    });
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setStatusNotice({
        tone: res.data.report.verdict === 'MOLTEN_DIAMOND' ? 'ok' : 'error',
        text:
          res.data.report.verdict === 'MOLTEN_DIAMOND'
            ? `Molten Diamond verification passed (${res.data.report.ticketId}). Eligible for Crystalline certification.`
            : `Molten Diamond quarantined candidate due to deterministic digest mismatch.`,
      });
      void syncTransitionsToFirestore([res.data.transition]);
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, 'Molten Diamond Verification Run', (fresh) => {
        void handleRunMolten(candidateId, simulateTamper, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleAdmitCrypt = async (
    candidateId: string,
    divisionId: CrystallineDivisionId,
    tokenOverride?: string
  ) => {
    setBusyAction(`admit:${candidateId}`);
    const res = await authorizedFetch<{
      ok: true;
      entry: CryptRegistryEntry;
      transitions: TdocTransitionRecord[];
      state: CrystallineServerState;
    }>('/api/crystalline/crypt/admit', {
      method: 'POST',
      body: { candidateId, divisionId },
      tokenOverride,
    });
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setCertificateEntry(res.data.entry);
      setStatusNotice({
        tone: 'ok',
        text: `Certified CRYSTALLINE and admitted to CRYPT Merkle Registry (${res.data.entry.checkpointId}).`,
      });
      if (firebaseUser?.uid) {
        void saveCryptRecordToFirestore(firebaseUser.uid, res.data.entry).catch(() => {});
        void syncTransitionsToFirestore(res.data.transitions);
      }
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, 'CRYPT Registry Admission', (fresh) => {
        void handleAdmitCrypt(candidateId, divisionId, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleRevokeCrypt = async (
    registryId: string,
    reason: string,
    tokenOverride?: string
  ) => {
    setBusyAction(`revoke:${registryId}`);
    const res = await authorizedFetch<{
      ok: true;
      entry: CryptRegistryEntry;
      transition: TdocTransitionRecord;
      state: CrystallineServerState;
    }>('/api/crystalline/crypt/revoke', {
      method: 'POST',
      body: { registryId, reason },
      tokenOverride,
    });
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setRevokeTargetId(null);
      setRevokeReason('');
      setStatusNotice({
        tone: 'info',
        text: `Revoked CRYPT entry ${registryId}; append-only quarantine transition recorded.`,
      });
      if (firebaseUser?.uid) {
        void saveCryptRecordToFirestore(firebaseUser.uid, res.data.entry).catch(() => {});
        void syncTransitionsToFirestore([res.data.transition]);
      }
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, `Revoke CRYPT Entry ${registryId}`, (fresh) => {
        void handleRevokeCrypt(registryId, reason, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleVerifyMerkle = async (registryId?: string, tokenOverride?: string) => {
    setBusyAction(`verify:${registryId || 'chain'}`);
    const res = await authorizedFetch<MerkleVerificationResult & { ok: true }>(
      '/api/crystalline/verify',
      {
        method: 'POST',
        body: registryId ? { registryId } : {},
        tokenOverride,
      }
    );
    setBusyAction(null);
    if (res.ok) {
      if (registryId) {
        setMerkleVerification(res.data);
      }
      setStatusNotice({
        tone: res.data.chainIntegrity.intact && (registryId ? res.data.merkleVerified : true) ? 'ok' : 'error',
        text: registryId
          ? res.data.merkleVerified
            ? `Merkle membership proof verified (${res.data.steps.length} hash steps) and ledger chain intact.`
            : `Merkle proof verification failed for ${registryId}.`
          : res.data.chainIntegrity.intact
            ? `cryptic-seed-ledger/v1 hash chain verified intact across ${res.data.chainIntegrity.checkedCount} transition(s).`
            : `Hash chain break detected at ${res.data.chainIntegrity.brokenAt}.`,
      });
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, 'Verify Merkle Proof & Chain', (fresh) => {
        void handleVerifyMerkle(registryId, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleSavePolicy = async (tokenOverride?: string) => {
    if (!polName.trim()) {
      setStatusNotice({ tone: 'error', text: 'Policy name is required.' });
      return;
    }
    setBusyAction('save-policy');
    const body = {
      name: polName.trim(),
      divisionId: polDivision,
      minVersion: polMinVersion.trim() || '1.0.0',
      allowedCapabilities: polCapabilities
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      requiredEvidenceTypes: polEvidence
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      requireParentLineage: polRequireLineage,
      requireValidSignature: polRequireSig,
      active: true,
    };
    const res = await authorizedFetch<{
      ok: true;
      policy: AdamPolicyRecord;
      state: CrystallineServerState;
    }>('/api/crystalline/policies', {
      method: 'POST',
      body,
      tokenOverride,
    });
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setSelectedPolicyId(res.data.policy.policyId);
      setPolName('');
      setStatusNotice({
        tone: 'ok',
        text: `Saved ADAM policy "${res.data.policy.name}" (BLAKE2b-256 ${shortHash(res.data.policy.policyHash)}).`,
      });
      if (firebaseUser?.uid) {
        void saveCrystallinePolicyToFirestore(firebaseUser.uid, res.data.policy).then(() =>
          refreshFirestoreCounts(firebaseUser.uid)
        );
      }
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, 'Create / Update ADAM Policy', (fresh) => {
        void handleSavePolicy(fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleRotateKey = async (divisionScope: CrystallineDivisionId, tokenOverride?: string) => {
    setBusyAction(`rotate:${divisionScope}`);
    const res = await authorizedFetch<{
      ok: true;
      newKey: PublicSigningKeyRecord;
      state: CrystallineServerState;
    }>('/api/crystalline/keys/rotate', {
      method: 'POST',
      body: { divisionScope },
      tokenOverride,
    });
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setStatusNotice({
        tone: 'ok',
        text: `Rotated Ed25519 key for ${divisionScope} → ${res.data.newKey.keyId} (private key sealed in server vault).`,
      });
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, `Rotate Ed25519 Key (${divisionScope})`, (fresh) => {
        void handleRotateKey(divisionScope, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleRevokeKey = async (keyId: string, tokenOverride?: string) => {
    setBusyAction(`revoke-key:${keyId}`);
    const res = await authorizedFetch<{ ok: true; state: CrystallineServerState }>(
      '/api/crystalline/keys/revoke',
      {
        method: 'POST',
        body: { keyId },
        tokenOverride,
      }
    );
    setBusyAction(null);
    if (res.ok) {
      setServerState(res.data.state);
      setStatusNotice({
        tone: 'info',
        text: `Revoked trust-store key ${keyId} and ensured an active replacement key is sealed.`,
      });
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, `Revoke Ed25519 Key ${keyId}`, (fresh) => {
        void handleRevokeKey(keyId, fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleRunCertScalpel = async (tokenOverride?: string) => {
    setBusyAction('cert-scalpel');
    const res = await authorizedFetch<CertScalpelResult & { ok: true }>(
      '/api/crystalline/tools/cert-scalpel',
      {
        method: 'POST',
        body: { host: tlsHost.trim(), port: tlsPort },
        tokenOverride,
      }
    );
    setBusyAction(null);
    if (res.ok) {
      setCertResult(res.data);
      setStatusNotice({
        tone: 'ok',
        text: `Inspected TLS certificate for ${res.data.host}:${res.data.port} (${res.data.certificate.health}, ${res.data.certificate.daysRemaining}d remaining).`,
      });
    } else if (res.requiresStepUp) {
      onRequestStepUp(res.requiredScope, `DEEP_SCAN TLS Cert Scalpel (${tlsHost})`, (fresh) => {
        void handleRunCertScalpel(fresh);
      });
    } else {
      setStatusNotice({ tone: 'error', text: res.error });
    }
  };

  const handleVhdFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size < 512) {
      setStatusNotice({
        tone: 'error',
        text: 'VHD image must be at least 512 bytes to contain a Fixed VHD footer.',
      });
      return;
    }
    const footerSlice = file.slice(file.size - 512, file.size);
    const buf = await footerSlice.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    const magic = new TextDecoder().decode(u8.slice(0, 8));
    const stored = dv.getUint32(64, false);
    const computed = computeVhdFooterChecksum(u8, 0);
    setUploadedVhdAudit({
      filename: file.name,
      bytes: file.size,
      magic,
      storedChecksum: '0x' + stored.toString(16).toUpperCase().padStart(8, '0'),
      computedChecksum: '0x' + computed.toString(16).toUpperCase().padStart(8, '0'),
      valid: magic === 'conectix' && stored === computed,
    });
    e.target.value = '';
  };

  const exportCertificateJson = (entry: CryptRegistryEntry) => {
    const blob = new Blob([JSON.stringify(entry, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `crystalline-certificate-${entry.registryId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── Access State 1: Signed-out Classified Gate ──
  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto p-6 sm:p-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-slate-900 dark:text-slate-100 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Crystalline v1 Admission Studio · Classified Clearance Required
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                ADAM policy evaluation, Ed25519 cryptographic signing, TDoc ledger transitions, and
                CRYPT Merkle registry admissions are restricted to verified clearanced operators.
                Private signing keys never leave the encrypted server vault.
              </p>
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 text-xs text-slate-500 dark:text-slate-400 font-mono">
            Lifecycle · PUBLIC DEVELOPMENT → ADAM REVIEW → MOLTEN DIAMOND → CRYSTALLINE → CRYPT ACCEPTANCE
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onRequestSignIn}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Sign in with Google</span>
            </button>
            <button
              type="button"
              onClick={onOpenSecurityCenter}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>Open Security & 2FA Center</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Access State 2: Security Center Clearance Gate (403 requiresStepUp) ──
  if (clearanceLock && !serverState) {
    return (
      <div className="max-w-3xl mx-auto p-6 sm:p-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Security Center Clearance Gate · Scope: {clearanceLock.requiredScope}
              </div>
              <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Verify Operator Clearance to Enter Crystalline Studio
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {clearanceLock.reason}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Security Center remains the sole authority for 2FA verification, clearance TTLs,
                and privileged guardrail enforcement.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() =>
                onRequestStepUp(
                  clearanceLock.requiredScope,
                  'Crystalline Admission Studio Clearance',
                  (freshToken) => {
                    void loadState(freshToken);
                  }
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Verify Clearance via Security Center</span>
            </button>
            <button
              type="button"
              onClick={onOpenSecurityCenter}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>Manage Guards in Security Center</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Loading State ──
  if (isLoading && !serverState) {
    return (
      <div className="max-w-5xl mx-auto p-6 sm:p-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-8 flex items-center gap-3 text-sm text-slate-600 dark:text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>Loading classified Crystalline trust store and cryptic-seed-ledger/v1 state…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Top Division Command Header */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span className="text-slate-900 dark:text-slate-100">
                {activeDivision?.classification || 'CLASSIFIED · CRYSTALLINE V1'}
              </span>
              <span>·</span>
              <span className="font-mono">{serverState?.ledgerFormat || 'cryptic-seed-ledger/v1'}</span>
              <span>·</span>
              <span>
                {twoFaAssuranceExpiresAt
                  ? `Security Clearance Active until ${new Date(twoFaAssuranceExpiresAt).toLocaleTimeString()}`
                  : securityConfig?.totpEnabled
                    ? 'Security Center Guarded'
                    : 'Operator Session Verified'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                  Crystalline v1 Admission Studio & CRYPT Merkle Registry
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {activeDivision?.mandate}
                </p>
              </div>
            </div>

            {/* Division Selector Bar */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2">
              {serverState?.divisions.map((div) => {
                const isSelected = div.id === activeDivisionId;
                return (
                  <button
                    key={div.id}
                    type="button"
                    onClick={() => {
                      setActiveDivisionId(div.id);
                      if (div.pietasSealAuthorized) setAdmitDivisionId(div.id);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                        : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {div.shortName}
                    {div.pietasSealAuthorized ? ' · PIETAS' : ''}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
              <span>
                Authority: <strong className="text-slate-800 dark:text-slate-200 font-medium">{activeDivision?.authorityScope}</strong>
              </span>
              <span>·</span>
              <span className="font-mono tabular-nums">
                Firestore Synced: {firestoreSyncedCounts.policies} policies · {firestoreSyncedCounts.transitions} TDoc · {firestoreSyncedCounts.cryptRecords} CRYPT
              </span>
            </div>
          </div>

          {/* Division-Specified PIETAS Celestial Seal Display */}
          <div className="lg:w-64 shrink-0 border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50 dark:bg-slate-950/60 flex items-center gap-3">
            {activeDivision?.pietasSealAuthorized ? (
              <>
                {!pietasImageFailed ? (
                  <img
                    src={PIETAS_SEAL_ASSET_PATH}
                    alt="PIETAS Division Seal"
                    referrerPolicy="no-referrer"
                    onError={() => setPietasImageFailed(true)}
                    className="w-16 h-20 object-cover rounded border border-slate-300 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-20 rounded border border-slate-300 dark:border-slate-700 bg-slate-900 text-amber-200 flex flex-col items-center justify-center text-[10px] font-mono shrink-0">
                    <Award className="w-5 h-5 mb-1" />
                    <span>PIETAS</span>
                  </div>
                )}
                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-400">
                    PIETAS Seal Authorized
                  </div>
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug">
                    {activeDivision.shortName}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Cleared for sovereign Crystalline Trust Certificates & CRYPT plates.
                  </p>
                </div>
              </>
            ) : (
              <div className="space-y-1.5 py-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Lock className="w-3.5 h-3.5" />
                  <span>PIETAS Seal Restricted</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-snug">
                  {activeDivision?.shortName} is outside the PIETAS celestial seal boundary. Select{' '}
                  <span className="font-medium text-slate-800 dark:text-slate-200">CRYPT Sovereign</span>,{' '}
                  <span className="font-medium text-slate-800 dark:text-slate-200">ADAM Authority</span>, or{' '}
                  <span className="font-medium text-slate-800 dark:text-slate-200">Sovereign Defense</span>.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Utility Action Strip */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
            ADAM authorizes → Molten Diamond verifies → Crystalline certifies → CRYPT admits
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadState()}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh State</span>
            </button>
            <button
              type="button"
              onClick={onOpenSecurityCenter}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Security Center</span>
            </button>
          </div>
        </div>
      </section>

      {/* Inline Status Notice */}
      {statusNotice && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-md border text-xs ${
            statusNotice.tone === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : statusNotice.tone === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 7-Stage Admission Lifecycle Rail */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Admission Lifecycle Pipeline
          </span>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <button
              type="button"
              onClick={() => {
                setStateFilter('DENIED');
                setSubTab('pipeline');
              }}
              className={`cursor-pointer ${
                stateFilter === 'DENIED'
                  ? 'text-rose-700 dark:text-rose-400 font-semibold underline'
                  : 'text-slate-600 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400'
              }`}
            >
              DENIED: {lifecycleCounts.DENIED}
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => {
                setStateFilter('QUARANTINED');
                setSubTab('pipeline');
              }}
              className={`cursor-pointer ${
                stateFilter === 'QUARANTINED'
                  ? 'text-rose-700 dark:text-rose-400 font-semibold underline'
                  : 'text-slate-600 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400'
              }`}
            >
              QUARANTINED: {lifecycleCounts.QUARANTINED}
            </button>
            {stateFilter !== 'ALL' && (
              <>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <button
                  type="button"
                  onClick={() => setStateFilter('ALL')}
                  className="text-slate-900 dark:text-slate-100 underline cursor-pointer"
                >
                  Show All
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {LIFECYCLE_STAGES.map((stage, idx) => {
            const active = stateFilter === stage;
            return (
              <button
                key={stage}
                type="button"
                onClick={() => {
                  setStateFilter(active ? 'ALL' : stage);
                  setSubTab('pipeline');
                }}
                className={`text-left p-2.5 rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] font-mono uppercase opacity-75">
                  <span>0{idx + 1}</span>
                  {idx < LIFECYCLE_STAGES.length - 1 && <ArrowRight className="w-3 h-3" />}
                </div>
                <div className="text-xs font-semibold mt-1 truncate">{stage.replace('_', ' ')}</div>
                <div className="text-lg font-mono font-semibold tabular-nums mt-0.5">
                  {lifecycleCounts[stage]}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Sub-Navigation Bar */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {(
          [
            { id: 'pipeline', label: 'Admission Pipeline & Candidates', icon: Layers },
            { id: 'policies', label: 'ADAM Policies & Ed25519 Trust Store', icon: KeyRound },
            { id: 'registry', label: 'CRYPT Merkle Registry & TDoc Ledger', icon: ShieldCheck },
            { id: 'forensic', label: 'Forensic Intake & CRYPTIC Contract', icon: FileSearch },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-slate-900 dark:border-slate-100 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ════════════════════════════════════════════════════════════════════════
          SUB-TAB 1: ADMISSION PIPELINE & CANDIDATES
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'pipeline' && serverState && (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={candidateSearch}
                onChange={(e) => setCandidateSearch(e.target.value)}
                placeholder="Search candidates by name, ID, source ref, or BLAKE2b…"
                className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 dark:focus:border-slate-600"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowIntakeForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showIntakeForm ? 'Close Intake Form' : 'Submit Candidate Artifact'}</span>
            </button>
          </div>

          {/* Collapsible Candidate Intake Form */}
          {showIntakeForm && (
            <form
              onSubmit={handleCustomIntakeForm}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Submit Candidate Artifact for Provenance Capture (NONE → CANDIDATE → INSPECTED)
                </h2>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Signed by server-sealed Ed25519 key
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Artifact Name
                  </span>
                  <input
                    type="text"
                    required
                    value={intakeName}
                    onChange={(e) => setIntakeName(e.target.value)}
                    placeholder="e.g. cryptic-adam-evaluator-module"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Semver Version
                  </span>
                  <input
                    type="text"
                    value={intakeVersion}
                    onChange={(e) => setIntakeVersion(e.target.value)}
                    placeholder="1.1.0"
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Submitting Division
                  </span>
                  <select
                    value={intakeDivision}
                    onChange={(e) => setIntakeDivision(e.target.value as CrystallineDivisionId)}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  >
                    {serverState.divisions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Source Reference / Branch
                  </span>
                  <input
                    type="text"
                    value={intakeSourceRef}
                    onChange={(e) => setIntakeSourceRef(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Parent Lineage Reference
                  </span>
                  <input
                    type="text"
                    value={intakeParentId}
                    onChange={(e) => setIntakeParentId(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Requested Capabilities (comma-separated, default-deny evaluated)
                  </span>
                  <input
                    type="text"
                    value={intakeCapabilities}
                    onChange={(e) => setIntakeCapabilities(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Declared Dependencies (comma-separated)
                  </span>
                  <input
                    type="text"
                    value={intakeDependencies}
                    onChange={(e) => setIntakeDependencies(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Optional Manifest / Payload Content (hashed with BLAKE2b-256 & SHA-256)
                </span>
                <textarea
                  rows={2}
                  value={intakePayloadText}
                  onChange={(e) => setIntakePayloadText(e.target.value)}
                  placeholder="Optional artifact payload or JSON metadata..."
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </label>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowIntakeForm(false)}
                  className="px-3.5 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'intake'}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {busyAction === 'intake' ? 'Capturing Provenance…' : 'Capture Provenance & Inspect'}
                </button>
              </div>
            </form>
          )}

          {/* Master-Detail Candidate Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Candidate List */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800">
              <div className="px-4 py-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Candidates ({filteredCandidates.length})
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Filter: {stateFilter}
                </span>
              </div>

              {filteredCandidates.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No candidate artifacts match this filter. Submit a candidate or stage one from the
                  41-item Forensic Intake manifest.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
                  {filteredCandidates.map((cand) => {
                    const isSelected = selectedCandidate?.candidateId === cand.candidateId;
                    return (
                      <button
                        key={cand.candidateId}
                        type="button"
                        onClick={() => setSelectedCandidateId(cand.candidateId)}
                        className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-slate-100 dark:bg-slate-800/80'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {cand.name}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              v{cand.version} · {cand.divisionId} · {shortHash(cand.blake2b256, 12)}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold uppercase tracking-wide shrink-0 ${STATE_TEXT_COLOR[cand.state]}`}
                          >
                            {cand.state}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 font-mono tabular-nums">
                          <span>{cand.evidenceReceipts.length} receipt(s)</span>
                          <span>·</span>
                          <span>{cand.requestedCapabilities.length} cap(s)</span>
                          <span>·</span>
                          <span>{formatBytes(cand.byteSize)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Candidate Inspector & Admission Actions */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-5">
              {!selectedCandidate ? (
                <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400">
                  Select a candidate artifact to inspect provenance, evaluate via ADAM, run Molten
                  Diamond verification, or certify into CRYPT.
                </div>
              ) : (
                <>
                  {/* Candidate Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span className={`font-semibold uppercase ${STATE_TEXT_COLOR[selectedCandidate.state]}`}>
                          {selectedCandidate.state}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500 dark:text-slate-400">{selectedCandidate.candidateId}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500 dark:text-slate-400">v{selectedCandidate.version}</span>
                      </div>
                      <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 break-words">
                        {selectedCandidate.name}
                      </h2>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
                        {selectedCandidate.sourceRef}
                      </div>
                    </div>
                  </div>

                  {/* Action Controls Row */}
                  <div className="space-y-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md p-4">
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="flex-1 min-w-[200px] space-y-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          ADAM Evaluation Policy
                        </span>
                        <select
                          value={selectedPolicyId}
                          onChange={(e) => setSelectedPolicyId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                        >
                          {serverState.policies.map((p) => (
                            <option key={p.policyId} value={p.policyId}>
                              {p.name} ({p.requiredEvidenceTypes.length} req evidence)
                            </option>
                          ))}
                        </select>
                      </label>

                      <button
                        type="button"
                        onClick={() => void handleEvaluateAdam(selectedCandidate.candidateId)}
                        disabled={
                          busyAction === `adam:${selectedCandidate.candidateId}` ||
                          selectedCandidate.state === 'CRYPT_ACCEPTED'
                        }
                        className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md disabled:opacity-40 cursor-pointer"
                      >
                        {busyAction === `adam:${selectedCandidate.candidateId}`
                          ? 'Evaluating…'
                          : 'Evaluate via ADAM'}
                      </button>
                    </div>

                    {selectedCandidate.state === 'AUTHORIZED' && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => void handleRunMolten(selectedCandidate.candidateId, false)}
                          disabled={Boolean(busyAction)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-600 text-white hover:bg-amber-700 rounded-md disabled:opacity-50 cursor-pointer"
                        >
                          <FileCheck2 className="w-3.5 h-3.5" />
                          <span>Run Molten Diamond Verification</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRunMolten(selectedCandidate.candidateId, true)}
                          disabled={Boolean(busyAction)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md disabled:opacity-50 cursor-pointer"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Simulate Tamper (Test Quarantine)</span>
                        </button>
                      </div>
                    )}

                    {selectedCandidate.state === 'MOLTEN_DIAMOND' && (
                      <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <label className="flex-1 min-w-[200px] space-y-1">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Target CRYPT Division (Governs PIETAS Seal Binding)
                          </span>
                          <select
                            value={admitDivisionId}
                            onChange={(e) => setAdmitDivisionId(e.target.value as CrystallineDivisionId)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                          >
                            {serverState.divisions.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name} {d.pietasSealAuthorized ? '(PIETAS Authorized)' : '(No PIETAS Seal)'}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            void handleAdmitCrypt(selectedCandidate.candidateId, admitDivisionId)
                          }
                          disabled={Boolean(busyAction)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 rounded-md disabled:opacity-50 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Certify & Admit to CRYPT</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Provenance Metadata Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        BLAKE2b-256 Digest
                      </div>
                      <div className="font-mono text-slate-900 dark:text-slate-100 break-all">
                        {selectedCandidate.blake2b256}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        SHA-256 Digest
                      </div>
                      <div className="font-mono text-slate-900 dark:text-slate-100 break-all">
                        {selectedCandidate.sha256}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Parent Lineage & Submitter Key
                      </div>
                      <div className="font-mono text-slate-700 dark:text-slate-300">
                        {selectedCandidate.parentCandidateId || 'None'} · {selectedCandidate.submitterKeyId}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Requested Capabilities
                      </div>
                      <div className="font-mono text-slate-700 dark:text-slate-300">
                        {selectedCandidate.requestedCapabilities.join(' · ') || 'None'}
                      </div>
                    </div>
                  </div>

                  {/* Attached Evidence Receipts */}
                  <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Signed Evidence Receipts ({selectedCandidate.evidenceReceipts.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSubTab('forensic')}
                        className="text-xs text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
                      >
                        Run Forensic Tools to Attach More →
                      </button>
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                      {selectedCandidate.evidenceReceipts.map((ev) => (
                        <div key={ev.evidenceId} className="px-3 py-2.5 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {ev.label}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {ev.evidenceType} · {ev.keyId}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-400">{ev.summary}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* ADAM Decision Breakdown */}
                  {selectedCandidate.lastAdamDecision && (
                    <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          ADAM Policy Decision ·{' '}
                          <span
                            className={
                              selectedCandidate.lastAdamDecision.verdict === 'AUTHORIZED'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }
                          >
                            {selectedCandidate.lastAdamDecision.verdict}
                          </span>
                        </h3>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {selectedCandidate.lastAdamDecision.decisionId} · key{' '}
                          {selectedCandidate.lastAdamDecision.keyId}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                        {selectedCandidate.lastAdamDecision.checks.map((chk) => (
                          <div key={chk.gateId} className="px-3 py-2 flex items-start gap-2.5 text-xs">
                            {chk.passed ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {chk.label}
                              </div>
                              <div className="text-slate-600 dark:text-slate-400">{chk.detail}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Molten Diamond Report */}
                  {selectedCandidate.lastMoltenReport && (
                    <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Molten Diamond Staging Report ·{' '}
                          <span
                            className={
                              selectedCandidate.lastMoltenReport.verdict === 'MOLTEN_DIAMOND'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }
                          >
                            {selectedCandidate.lastMoltenReport.verdict}
                          </span>
                        </h3>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {selectedCandidate.lastMoltenReport.ticketId}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                        {selectedCandidate.lastMoltenReport.checks.map((chk) => (
                          <div key={chk.gateId} className="px-3 py-2 flex items-start gap-2.5 text-xs">
                            {chk.passed ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {chk.label}
                              </div>
                              <div className="text-slate-600 dark:text-slate-400">{chk.detail}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          SUB-TAB 2: ADAM POLICIES & ED25519 TRUST STORE
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'policies' && serverState && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* ADAM Policies */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Active ADAM Default-Deny Policies ({serverState.policies.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Versioning alone never grants admission. Every capability must be explicitly
                  listed below.
                </p>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                {serverState.policies.map((pol) => (
                  <div key={pol.policyId} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {pol.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {pol.policyId} · {pol.divisionId} · min v{pol.minVersion}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                        {pol.active ? 'ACTIVE' : 'DISABLED'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                      Capabilities: {pol.allowedCapabilities.join(' · ')}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                      Required Evidence: {pol.requiredEvidenceTypes.join(' · ')}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      Policy Hash: {shortHash(pol.policyHash, 24)} · Expires {pol.expiresAt.slice(0, 10)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Create ADAM Policy Form */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Create New ADAM Admission Policy
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Security Center Policy Guard
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Policy Name
                  </span>
                  <input
                    type="text"
                    value={polName}
                    onChange={(e) => setPolName(e.target.value)}
                    placeholder="e.g. Sovereign Air-Gap Strict Policy"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Division Scope
                  </span>
                  <select
                    value={polDivision}
                    onChange={(e) => setPolDivision(e.target.value as CrystallineDivisionId)}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  >
                    {serverState.divisions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Min Semver Floor
                  </span>
                  <input
                    type="text"
                    value={polMinVersion}
                    onChange={(e) => setPolMinVersion(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Required Evidence Types
                  </span>
                  <input
                    type="text"
                    value={polEvidence}
                    onChange={(e) => setPolEvidence(e.target.value)}
                    placeholder="provenance_digest, tls_cert_scalpel"
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Explicitly Allowed Capabilities
                </span>
                <input
                  type="text"
                  value={polCapabilities}
                  onChange={(e) => setPolCapabilities(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </label>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={polRequireLineage}
                    onChange={(e) => setPolRequireLineage(e.target.checked)}
                  />
                  <span>Require Parent Lineage</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={polRequireSig}
                    onChange={(e) => setPolRequireSig(e.target.checked)}
                  />
                  <span>Require Valid Ed25519 Signature</span>
                </label>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => void handleSavePolicy()}
                  disabled={busyAction === 'save-policy'}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {busyAction === 'save-policy' ? 'Saving Policy…' : 'Save ADAM Policy & Sync to Firestore'}
                </button>
              </div>
            </div>
          </div>

          {/* Ed25519 Cryptographic Trust Store */}
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Server-Sealed Ed25519 Trust Store ({serverState.trustStore.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Private Ed25519 signing keys and keyed BLAKE2b ledger secrets remain strictly
                  encrypted inside the server AES-256-GCM vault and are never serialized to clients
                  or GitHub.
                </p>
              </div>
            </div>

            {/* Key Rotation Control */}
            <div className="flex flex-wrap items-center gap-2 p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md">
              <select
                value={rotateDivisionScope}
                onChange={(e) => setRotateDivisionScope(e.target.value as CrystallineDivisionId)}
                className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              >
                {serverState.divisions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleRotateKey(rotateDivisionScope)}
                disabled={Boolean(busyAction)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Rotate Ed25519 Key</span>
              </button>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
              {serverState.trustStore.map((k) => {
                const expanded = expandedKeyId === k.keyId;
                return (
                  <div key={k.keyId} className="p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {k.keyId}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {k.algorithm} · {k.divisionScope} · Private Key: Server-Sealed
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold uppercase ${
                          k.status === 'active'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : k.status === 'rotated'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {k.status}
                      </span>
                    </div>

                    <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 break-all">
                      Fingerprint (BLAKE2b-256): {k.fingerprint}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setExpandedKeyId(expanded ? null : k.keyId)}
                        className="text-[11px] font-medium text-slate-700 dark:text-slate-300 underline cursor-pointer"
                      >
                        {expanded ? 'Hide Public PEM' : 'Inspect Public PEM'}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(k.keyId, k.publicKeyPem)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedId === k.keyId ? 'Copied' : 'Copy Public Key'}</span>
                      </button>
                      {k.status !== 'revoked' && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeKey(k.keyId)}
                          disabled={Boolean(busyAction)}
                          className="ml-auto text-[11px] font-medium text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          Revoke Key
                        </button>
                      )}
                    </div>

                    {expanded && (
                      <pre className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto">
                        {k.publicKeyPem}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          SUB-TAB 3: CRYPT MERKLE REGISTRY & TDOC LEDGER
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'registry' && serverState && (
        <div className="space-y-5">
          {/* Checkpoint & Chain Integrity Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Latest Anchored Merkle Root
              </div>
              <div className="font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                {serverState.latestCheckpoint?.merkleRoot || 'No CRYPT admission anchored yet'}
              </div>
              {serverState.latestCheckpoint && (
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {serverState.latestCheckpoint.checkpointId} · {serverState.latestCheckpoint.leafCount}{' '}
                  leaf(ves) · {serverState.latestCheckpoint.keyId}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Ledger Hash Chain ({serverState.ledgerFormat})
              </div>
              <div
                className={`text-sm font-semibold ${
                  serverState.chainIntegrity.intact
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {serverState.chainIntegrity.intact
                  ? `INTACT · ${serverState.chainIntegrity.checkedCount} Transitions Verified`
                  : `CHAIN BREAK AT ${serverState.chainIntegrity.brokenAt}`}
              </div>
              <button
                type="button"
                onClick={() => void handleVerifyMerkle()}
                className="text-xs text-slate-700 dark:text-slate-300 underline cursor-pointer"
              >
                Re-verify Entire Hash Chain
              </button>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Protected CRYPT Registry
              </div>
              <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {serverState.cryptRegistry.filter((e) => e.classification !== 'REVOKED').length}{' '}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                  active · {serverState.cryptRegistry.filter((e) => e.classification === 'REVOKED').length}{' '}
                  revoked
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Append-only history · Revocations never erase prior proofs
              </div>
            </div>
          </div>

          {/* CRYPT Registry Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                CRYPT Protected Registry Records
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                PIETAS Seal bound strictly by division
              </span>
            </div>

            {serverState.cryptRegistry.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No artifacts admitted into CRYPT yet. Evaluate a candidate through ADAM and Molten
                Diamond in the Admission Pipeline tab to anchor your first Crystalline checkpoint.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/50">
                      <th className="py-2.5 px-4 font-semibold">Artifact & Registry ID</th>
                      <th className="py-2.5 px-4 font-semibold">Division & Seal</th>
                      <th className="py-2.5 px-4 font-semibold">Classification</th>
                      <th className="py-2.5 px-4 font-semibold">Merkle Leaf / Checkpoint</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {serverState.cryptRegistry.map((entry) => (
                      <tr key={entry.registryId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {entry.candidateName} <span className="font-mono text-slate-500">v{entry.version}</span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.registryId} · BLAKE2b {shortHash(entry.blake2b256, 12)}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          <div>{entry.divisionId}</div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {entry.pietasSealAuthorized ? 'PIETAS Seal Authorized' : 'Standard Seal'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-semibold uppercase text-[11px] ${
                              entry.classification === 'REVOKED'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {entry.classification}
                          </span>
                          {entry.revocationReason && (
                            <div className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-xs">
                              {entry.revocationReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          <div>Leaf: {shortHash(entry.merkleLeafHash, 14)}</div>
                          <div>Chk: {entry.checkpointId}</div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => void handleVerifyMerkle(entry.registryId)}
                            className="text-xs font-medium text-slate-800 dark:text-slate-200 hover:underline cursor-pointer"
                          >
                            Verify Proof
                          </button>
                          <button
                            type="button"
                            onClick={() => setCertificateEntry(entry)}
                            className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            Trust Certificate
                          </button>
                          {entry.classification !== 'REVOKED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRevokeTargetId(entry.registryId);
                                setRevokeReason('');
                              }}
                              className="text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Inline Revocation Confirmation Bar */}
            {revokeTargetId && (
              <div className="p-4 border-t border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                  Revoke {revokeTargetId}:
                </span>
                <input
                  type="text"
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Enter revocation reason (recorded permanently in TDoc ledger)…"
                  className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 rounded-md text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() =>
                    void handleRevokeCrypt(
                      revokeTargetId,
                      revokeReason.trim() || 'Revoked by authorized CRYPT operator.'
                    )
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-rose-700 text-white hover:bg-rose-800 rounded-md cursor-pointer"
                >
                  Confirm Revocation
                </button>
                <button
                  type="button"
                  onClick={() => setRevokeTargetId(null)}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {/* Step-by-Step Merkle Proof Verification Output */}
          {merkleVerification && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Independent Merkle Inclusion Proof · {merkleVerification.registryId}
                </h3>
                <button
                  type="button"
                  onClick={() => setMerkleVerification(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Computed Root: </span>
                  <span className="text-slate-900 dark:text-slate-100 break-all">
                    {merkleVerification.computedRoot}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Anchored Root: </span>
                  <span className="text-slate-900 dark:text-slate-100 break-all">
                    {merkleVerification.expectedRoot}
                  </span>
                </div>
              </div>
              <div className="text-xs font-medium">
                Status:{' '}
                <span
                  className={
                    merkleVerification.merkleVerified
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }
                >
                  {merkleVerification.merkleVerified ? 'INCLUSION PROOF VALID' : 'PROOF MISMATCH'}
                </span>{' '}
                · Checkpoint Key {merkleVerification.checkpointKeyId} (
                {merkleVerification.checkpointKeyValid ? 'Trusted' : 'Revoked'})
              </div>
              {merkleVerification.steps.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 text-[11px] font-mono">
                  {merkleVerification.steps.map((s) => (
                    <div key={s.step} className="px-3 py-2 flex flex-wrap items-center gap-3">
                      <span className="text-slate-500 dark:text-slate-400">Step {s.step}</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Side {s.side}
                      </span>
                      <span className="text-slate-600 dark:text-slate-400">
                        Sibling {shortHash(s.sibling, 16)}
                      </span>
                      <span className="text-slate-900 dark:text-slate-100">
                        → {shortHash(s.result, 20)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Append-Only TDoc Transition Timeline */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Append-Only TDoc Transition Ledger ({filteredTransitions.length})
              </h2>
              <input
                type="text"
                value={ledgerFilter}
                onChange={(e) => setLedgerFilter(e.target.value)}
                placeholder="Filter ledger by state, candidate, or record hash…"
                className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 w-64"
              />
            </div>

            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/50">
                    <th className="py-2 px-4 font-semibold">#</th>
                    <th className="py-2 px-4 font-semibold">Transition</th>
                    <th className="py-2 px-4 font-semibold">Candidate & Summary</th>
                    <th className="py-2 px-4 font-semibold">Chain & Auth (BLAKE2b-256)</th>
                    <th className="py-2 px-4 font-semibold">Key / Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredTransitions.map((tr) => (
                    <tr key={tr.transitionId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        #{tr.sequenceIndex}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] whitespace-nowrap">
                        <span className="text-slate-500 dark:text-slate-400">{tr.fromState}</span>
                        <span className="mx-1 text-slate-400">→</span>
                        <span className={`font-semibold ${STATE_TEXT_COLOR[tr.toState]}`}>
                          {tr.toState}
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {tr.candidateName} <span className="font-mono text-slate-500">v{tr.version}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          {tr.summary}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        <div>Rec: {shortHash(tr.recordHash, 14)}</div>
                        <div>Prev: {shortHash(tr.prevLedgerHash, 14)}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <div>{tr.keyId}</div>
                        <div>{formatTimestamp(tr.timestamp)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          SUB-TAB 4: FORENSIC INTAKE & PUBLIC CONTRACT (CRYPTIC)
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'forensic' && serverState && (
        <div className="space-y-5">
          {/* Public Repository Contract Boundary */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Public Development Boundary · Zero Private Key Exposure
                </div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {CRYPTIC_PUBLIC_REPO_CONTRACT.repo} · Draft PR #{CRYPTIC_PUBLIC_REPO_CONTRACT.prNumber} (
                  <span className="font-mono">{CRYPTIC_PUBLIC_REPO_CONTRACT.branch}</span>)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Main branch status: {CRYPTIC_PUBLIC_REPO_CONTRACT.mainBranchStatus}. Evolves{' '}
                  <span className="font-mono">{CRYPTIC_PUBLIC_REPO_CONTRACT.ledgerFormat}</span> without
                  exposing server-sealed private keys.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={CRYPTIC_PUBLIC_REPO_CONTRACT.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>View Repository</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={CRYPTIC_PUBLIC_REPO_CONTRACT.prUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md"
                >
                  <span>Open PR #2</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  PR #2 JSON Schemas
                </div>
                <div className="font-mono text-slate-700 dark:text-slate-300">
                  {CRYPTIC_PUBLIC_REPO_CONTRACT.schemas.join(' · ')}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Seed-and-Ledger Lineage Files
                </div>
                <div className="font-mono text-slate-700 dark:text-slate-300">
                  {CRYPTIC_PUBLIC_REPO_CONTRACT.existingArtifacts.join(' · ')}
                </div>
              </div>
            </div>
          </section>

          {/* Interactive Forensic Evidence Tools Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* DEEP_SCAN TLS Certificate Scalpel */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  DEEP_SCAN TLS/SSL Certificate Scalpel
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Inspects public TLS certificates with SSRF-safe DNS/IP blocking and produces
                  signed <span className="font-mono">tls_cert_scalpel</span> evidence receipts.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={tlsHost}
                  onChange={(e) => setTlsHost(e.target.value)}
                  placeholder="github.com"
                  className="flex-1 min-w-[160px] px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
                <select
                  value={tlsPort}
                  onChange={(e) => setTlsPort(Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                >
                  {[443, 8443, 993, 995, 465, 636].map((p) => (
                    <option key={p} value={p}>
                      :{p}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleRunCertScalpel()}
                  disabled={busyAction === 'cert-scalpel'}
                  className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {busyAction === 'cert-scalpel' ? 'Scanning…' : 'Inspect TLS Cert'}
                </button>
              </div>

              {certResult && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 space-y-2 text-xs bg-slate-50 dark:bg-slate-950/60">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {certResult.host}:{certResult.port} · {certResult.certificate.protocol}
                    </span>
                    <span
                      className={`font-semibold uppercase text-[11px] ${
                        certResult.certificate.health === 'HEALTHY'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {certResult.certificate.health} ({certResult.certificate.daysRemaining}d)
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                    <div>Subject: {certResult.certificate.subject.CN || '—'}</div>
                    <div>Issuer: {certResult.certificate.issuer.O || certResult.certificate.issuer.CN || '—'}</div>
                    <div>Valid To: {certResult.certificate.validTo}</div>
                    <div className="break-all">SHA-256: {certResult.certificate.fingerprint256}</div>
                  </div>
                  {selectedCandidate && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleAttachEvidence(selectedCandidate.candidateId, {
                          evidenceType: certResult.evidenceReceipt.evidenceType,
                          label: certResult.evidenceReceipt.label,
                          summary: certResult.evidenceReceipt.summary,
                          digestHex: certResult.evidenceReceipt.digestHex,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 rounded-md cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Attach TLS Receipt to "{selectedCandidate.name.slice(0, 28)}"</span>
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* BERH Bijective ARX & Fixed VHD Checksum Verifier */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    BERH Bijective ARX & Fixed VHD Checksum Verifier
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Verifies 32-bit coprime ARX invertibility and 512-byte <span className="font-mono">conectix</span>{' '}
                    VHD footer checksums.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBerhResult(runBerhVhdSelfTest(104729, 64))}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-md cursor-pointer shrink-0"
                >
                  Re-run Self-Test
                </button>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 text-xs bg-slate-50 dark:bg-slate-950/60 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {berhResult.bijectionPassed ? 'EXACT BIJECTION VERIFIED' : 'MISMATCH'}
                  </span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    CRC {berhResult.checksumHex}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  {berhResult.summary}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Inspect Local .VHD / .IMG Footer</span>
                  <input
                    type="file"
                    accept=".vhd,.img,.bin"
                    onChange={handleVhdFileUpload}
                    className="hidden"
                  />
                </label>

                {selectedCandidate && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleAttachEvidence(selectedCandidate.candidateId, {
                        evidenceType: 'vhd_berh_invariant',
                        label: 'BERH ARX & Fixed VHD Checksum Proof',
                        summary: uploadedVhdAudit
                          ? `${uploadedVhdAudit.filename}: magic=${uploadedVhdAudit.magic}, CRC=${uploadedVhdAudit.computedChecksum}, valid=${uploadedVhdAudit.valid}`
                          : berhResult.summary,
                      })
                    }
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md cursor-pointer"
                  >
                    Attach VHD Receipt
                  </button>
                )}
              </div>

              {uploadedVhdAudit && (
                <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-2">
                  File: {uploadedVhdAudit.filename} ({formatBytes(uploadedVhdAudit.bytes)}) · Magic:{' '}
                  {uploadedVhdAudit.magic} · Stored {uploadedVhdAudit.storedChecksum} vs Computed{' '}
                  {uploadedVhdAudit.computedChecksum} ·{' '}
                  <strong className={uploadedVhdAudit.valid ? 'text-emerald-600' : 'text-rose-600'}>
                    {uploadedVhdAudit.valid ? 'VALID' : 'INVALID'}
                  </strong>
                </div>
              )}
            </section>
          </div>

          {/* Quine-of-Quines Standard + Inverse Mirror Spindle Verifier */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Quine-of-Quines & Inverse-Mirror Spindle Parity Verifier
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Executes deterministic SO(2) holonomy spindle parity alongside its inverted-mirror
                  complement.
                </p>
              </div>
              {selectedCandidate && (
                <button
                  type="button"
                  onClick={() =>
                    void handleAttachEvidence(selectedCandidate.candidateId, {
                      evidenceType: 'quine_spindle_parity',
                      label: 'Quine-of-Quines + Inverse Mirror Parity',
                      summary: quineOutput.summary,
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md cursor-pointer"
                >
                  Attach Quine Receipt
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={quineSeed}
                onChange={(e) => setQuineSeed(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 w-56"
              />
              <select
                value={quinePortCount}
                onChange={(e) => setQuinePortCount(Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              >
                {[2, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} Ports
                  </option>
                ))}
              </select>
              <select
                value={quineForwardedPort === null ? 'none' : String(quineForwardedPort)}
                onChange={(e) =>
                  setQuineForwardedPort(e.target.value === 'none' ? null : Number(e.target.value))
                }
                className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              >
                <option value="none">1:1 Locked (No Divert)</option>
                {Array.from({ length: quinePortCount }, (_, i) => (
                  <option key={i} value={i}>
                    Divert Port {i}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  setQuineOutput(
                    runQuineSpindleVerification(quineSeed, quinePortCount, quineForwardedPort)
                  )
                }
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-md cursor-pointer"
              >
                Run Spindle Check
              </button>
              <span className="text-xs font-mono text-slate-600 dark:text-slate-400 ml-auto">
                det SO(2)={quineOutput.so2Determinant} · θ={quineOutput.theta}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
              <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 space-y-1 bg-slate-50 dark:bg-slate-950/60">
                <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Standard Spindle Output
                </div>
                {quineOutput.standardRows.map((row) => (
                  <div key={row.port} className="truncate text-slate-600 dark:text-slate-400">
                    <span
                      className={
                        row.lockStatus === 'green'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      [{row.lockStatus.toUpperCase()}]
                    </span>{' '}
                    {row.displayLine}
                  </div>
                ))}
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 space-y-1 bg-slate-50 dark:bg-slate-950/60">
                <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Inverse Mirror Complement
                </div>
                {quineOutput.inverseMirrorRows.map((row) => (
                  <div key={row.port} className="truncate text-slate-600 dark:text-slate-400">
                    <span
                      className={
                        row.lockStatus === 'green'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      [{row.lockStatus.toUpperCase()}]
                    </span>{' '}
                    {row.displayLine}
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 41-Entry gaia.source.v1 Source Manifest */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  gaia.source.v1 Source Manifest Catalog ({filteredManifest.length} /{' '}
                  {GAIA_SOURCE_MANIFEST_V1.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Stage any artifact directly into the Crystalline Admission Pipeline with its
                  canonical SHA-256 provenance.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={manifestKindFilter}
                  onChange={(e) => setManifestKindFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                >
                  {manifestKinds.map((k) => (
                    <option key={k} value={k}>
                      {k === 'ALL' ? 'All Types' : k}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={manifestSearch}
                  onChange={(e) => setManifestSearch(e.target.value)}
                  placeholder="Search manifest name or SHA-256…"
                  className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 w-56"
                />
              </div>
            </div>

            <div className="overflow-x-auto max-h-[360px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/50">
                    <th className="py-2 px-4 font-semibold">Artifact Name</th>
                    <th className="py-2 px-4 font-semibold">Kind</th>
                    <th className="py-2 px-4 font-semibold">Size</th>
                    <th className="py-2 px-4 font-semibold">SHA-256</th>
                    <th className="py-2 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredManifest.map((item) => (
                    <tr key={item.sha256} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100 max-w-sm truncate">
                        {item.name}
                      </td>
                      <td className="py-2 px-4 font-mono text-slate-600 dark:text-slate-400">
                        {item.kind}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatBytes(item.bytes)}
                      </td>
                      <td className="py-2 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {shortHash(item.sha256, 20)}
                      </td>
                      <td className="py-2 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleStageManifestItem(item)}
                          disabled={busyAction === 'intake'}
                          className="text-xs font-medium text-slate-900 dark:text-slate-100 hover:underline cursor-pointer"
                        >
                          Stage as Candidate
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Sovereign Seal Profile & Azazel MITRE ATT&CK v15 Defense Layer */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Sovereign Seal & Symplectic Profile
                </h3>
              </div>
              <dl className="space-y-2 text-xs">
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Encrypted Container
                  </dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100">
                    {SOVEREIGN_SEAL_PROFILE.bundleName} ({SOVEREIGN_SEAL_PROFILE.encryption})
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Air-Gap Packet Filter
                  </dt>
                  <dd className="font-mono text-slate-700 dark:text-slate-300">
                    {SOVEREIGN_SEAL_PROFILE.firewallPath} · {SOVEREIGN_SEAL_PROFILE.policy}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Symplectic Invariant
                  </dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100">
                    {SOVEREIGN_SEAL_PROFILE.symplecticFormula}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Golden-Army-Cog Protocol
                  </dt>
                  <dd className="font-mono text-slate-700 dark:text-slate-300">
                    {SOVEREIGN_SEAL_PROFILE.goldenArmyProtocol}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() =>
                  void handleSubmitCandidate({
                    name: 'Sovereign Seal Air-Gap & Golden-Army-Cog Profile',
                    version: '1.0.0',
                    sourceRef: 'sovereign-seal://Pandora.sparsebundle',
                    divisionId: 'sovereign_defense',
                    requestedCapabilities: ['ledger.read', 'merkle.prove', 'mitre.attest'],
                    dependencies: ['pf.conf.nexus', 'Pandora.sparsebundle', 'cryptic-seed-ledger/v1'],
                    parentCandidateId: 'cryptic-seed-ledger/v1:genesis',
                    evidenceReceipts: [
                      {
                        evidenceType: 'mitre_attack_v15',
                        label: 'Azazel MITRE ATT&CK v15 (21 Techniques)',
                        summary: 'Zero-Trust pf.conf.nexus air-gap and Pandora.sparsebundle containment verified.',
                      },
                    ],
                  })
                }
                className="w-full px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md cursor-pointer"
              >
                Stage Sovereign Seal Profile as Candidate
              </button>
            </section>

            <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Azazel MITRE ATT&CK v15 Defense Layer ({filteredMitre.length})
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={mitreSearch}
                    onChange={(e) => setMitreSearch(e.target.value)}
                    placeholder="Filter technique ID or mitigation…"
                    className="px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 w-48"
                  />
                  {selectedCandidate && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleAttachEvidence(selectedCandidate.candidateId, {
                          evidenceType: 'mitre_attack_v15',
                          label: 'Azazel MITRE ATT&CK v15 Defense Attestation',
                          summary: `Verified ${AZAZEL_MITRE_DEFENSE_LAYER.length} enterprise defense techniques (avg coverage ${Math.round(
                            AZAZEL_MITRE_DEFENSE_LAYER.reduce((a, b) => a + b.score, 0) /
                              AZAZEL_MITRE_DEFENSE_LAYER.length
                          )}%).`,
                        })
                      }
                      className="px-3 py-1 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md cursor-pointer"
                    >
                      Attach Attestation
                    </button>
                  )}
                </div>
              </div>
              <div className="overflow-y-auto max-h-[300px] divide-y divide-slate-200 dark:divide-slate-800">
                {filteredMitre.map((t) => (
                  <div key={t.techniqueID} className="px-4 py-2 flex items-start gap-3 text-xs">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 w-14 shrink-0">
                      {t.techniqueID}
                    </span>
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 w-10 shrink-0">
                      {t.score}%
                    </span>
                    <span className="text-slate-600 dark:text-slate-400">{t.comment}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <VideoEncodingForensicsPanel
            selectedCandidate={
              selectedCandidate
                ? { candidateId: selectedCandidate.candidateId, name: selectedCandidate.name }
                : null
            }
            onAttachEvidence={(candidateId, payload) =>
              handleAttachEvidence(candidateId, payload)
            }
          />
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          MODAL: DIVISION-SPECIFIED CRYSTALLINE TRUST CERTIFICATE
      ════════════════════════════════════════════════════════════════════════ */}
      {certificateEntry && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="crystalline-cert-title"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Crystalline Trust Certificate · {certificateEntry.classification}
                </div>
                <h2
                  id="crystalline-cert-title"
                  className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
                >
                  {certificateEntry.candidateName} v{certificateEntry.version}
                </h2>
                <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  Division: {certificateEntry.divisionId} · Registry {certificateEntry.registryId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCertificateEntry(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close certificate"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-5">
              {/* Division-Specified PIETAS Seal Plate */}
              {certificateEntry.pietasSealAuthorized && (
                <div className="sm:w-40 shrink-0 flex flex-col items-center text-center space-y-2 border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50 dark:bg-slate-950">
                  {!pietasImageFailed ? (
                    <img
                      src={PIETAS_SEAL_ASSET_PATH}
                      alt="PIETAS Authorized Sovereign Seal"
                      referrerPolicy="no-referrer"
                      onError={() => setPietasImageFailed(true)}
                      className="w-32 h-40 object-cover rounded border border-slate-300 dark:border-slate-700"
                    />
                  ) : (
                    <div className="w-32 h-40 rounded border border-slate-300 dark:border-slate-700 bg-slate-900 text-amber-200 flex flex-col items-center justify-center font-mono text-xs">
                      <Award className="w-6 h-6 mb-1" />
                      <span>PIETAS</span>
                    </div>
                  )}
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-400">
                    PIETAS Sovereign Seal
                  </div>
                </div>
              )}

              <dl className="flex-1 min-w-0 space-y-2.5 text-xs font-mono">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Source Reference
                  </dt>
                  <dd className="text-slate-900 dark:text-slate-100 break-all">
                    {certificateEntry.sourceRef}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Artifact BLAKE2b-256 Digest
                  </dt>
                  <dd className="text-slate-900 dark:text-slate-100 break-all">
                    {certificateEntry.blake2b256}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Merkle Leaf Hash
                  </dt>
                  <dd className="text-slate-900 dark:text-slate-100 break-all">
                    {certificateEntry.merkleLeafHash}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Anchored Merkle Root ({certificateEntry.checkpointId})
                  </dt>
                  <dd className="text-slate-900 dark:text-slate-100 break-all">
                    {certificateEntry.merkleRoot}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Ed25519 Checkpoint Signature ({certificateEntry.keyId})
                  </dt>
                  <dd className="text-slate-600 dark:text-slate-400 break-all">
                    {certificateEntry.checkpointSignature}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Admitted Timestamp
                  </dt>
                  <dd className="text-slate-700 dark:text-slate-300">
                    {formatTimestamp(certificateEntry.admittedAt)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => exportCertificateJson(certificateEntry)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Signed JSON</span>
              </button>
              <button
                type="button"
                onClick={() => setCertificateEntry(null)}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
