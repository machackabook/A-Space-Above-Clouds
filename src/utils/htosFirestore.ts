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

export type HtosCyclePhase =
  | 'OBSERVE'
  | 'MODEL'
  | 'GENERATE'
  | 'SIMULATE'
  | 'MEASURE'
  | 'VERIFY'
  | 'APPROVE'
  | 'CHECKPOINT'
  | 'LEARN';

export type HtosCandidateStatus =
  | 'EXPERIMENTAL_FAILED'
  | 'EVALUATED'
  | 'APPROVED'
  | 'PROMOTED'
  | 'ROLLED_BACK'
  | 'BLOCKED_PROTECTED';

export interface PersistedHtosCheckpoint {
  checkpointId: string;
  ownerId: string;
  architecture: string;
  revision: number;
  parentRevision: number;
  cyclePhase: HtosCyclePhase;
  operatorName: string;
  inputStateDigest: string;
  outputStateDigest: string;
  contentIntegrityVerified: boolean;
  authenticityStatus: 'VERIFIED_OPERATOR' | 'LOCAL_SESSION' | 'UNVERIFIED';
  authorizationStatus: 'APPROVED' | 'PENDING' | 'DENIED';
  statePayloadJson: string;
  summary: string;
  clientTimestamp: string;
  createdAt: string;
}

export interface PersistedHtosCandidate {
  candidateId: string;
  ownerId: string;
  candidateName: string;
  targetComponent: string;
  baseRevision: number;
  status: HtosCandidateStatus;
  baselineScore: number;
  candidateScore: number;
  latencyDeltaMs: number;
  memoryDeltaKb: number;
  residualError: number;
  regressionPassed: boolean;
  verificationNote: string;
  checkpointId?: string;
  createdAt: string;
  updatedAt: string;
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function safeHex64(raw: string): string {
  return /^[a-fA-F0-9]{64}$/.test(raw) ? raw.toLowerCase() : '0'.repeat(64);
}

export async function saveHtosCheckpointToFirestore(
  uid: string,
  checkpoint: Omit<PersistedHtosCheckpoint, 'ownerId' | 'createdAt'>
): Promise<void> {
  const docId = sanitizeFirestoreDocId(checkpoint.checkpointId, 'htchk');
  const path = `users/${uid}/htos_checkpoints/${docId}`;
  try {
    const ref = doc(gaiaDb, 'users', uid, 'htos_checkpoints', docId);
    const existing = await getDoc(ref);
    if (existing.exists()) return; // Immutable append-only checkpoint
    await setDoc(ref, {
      ownerId: uid,
      architecture: (checkpoint.architecture || 'HT-OS 0.2').slice(0, 32),
      revision: Math.max(0, Math.min(1000000, Math.round(checkpoint.revision))),
      parentRevision: Math.max(-1, Math.min(1000000, Math.round(checkpoint.parentRevision))),
      cyclePhase: checkpoint.cyclePhase,
      operatorName: (checkpoint.operatorName || 'operator').slice(0, 120),
      inputStateDigest: safeHex64(checkpoint.inputStateDigest),
      outputStateDigest: safeHex64(checkpoint.outputStateDigest),
      contentIntegrityVerified: Boolean(checkpoint.contentIntegrityVerified),
      authenticityStatus: checkpoint.authenticityStatus,
      authorizationStatus: checkpoint.authorizationStatus,
      statePayloadJson: (checkpoint.statePayloadJson || '{}').slice(0, 64000),
      summary: (checkpoint.summary || 'Canonical checkpoint saved.').slice(0, 400),
      clientTimestamp: (checkpoint.clientTimestamp || new Date().toISOString()).slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveHtosCandidateToFirestore(
  uid: string,
  candidate: Omit<PersistedHtosCandidate, 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const docId = sanitizeFirestoreDocId(candidate.candidateId, 'htcand');
  const path = `users/${uid}/htos_candidates/${docId}`;
  try {
    const ref = doc(gaiaDb, 'users', uid, 'htos_candidates', docId);
    const existing = await getDoc(ref);
    const payload: Record<string, unknown> = {
      ownerId: uid,
      candidateName: (candidate.candidateName || 'Evolution Candidate').slice(0, 140),
      targetComponent: (candidate.targetComponent || 'isolated_component').slice(0, 80),
      baseRevision: Math.max(0, Math.min(1000000, Math.round(candidate.baseRevision))),
      status: candidate.status,
      baselineScore: Math.max(0, Math.min(1000, Number(candidate.baselineScore) || 0)),
      candidateScore: Math.max(0, Math.min(1000, Number(candidate.candidateScore) || 0)),
      latencyDeltaMs: Math.max(-100000, Math.min(100000, Number(candidate.latencyDeltaMs) || 0)),
      memoryDeltaKb: Math.max(-1000000, Math.min(1000000, Number(candidate.memoryDeltaKb) || 0)),
      residualError: Math.max(0, Math.min(1000, Number(candidate.residualError) || 0)),
      regressionPassed: Boolean(candidate.regressionPassed),
      verificationNote: (candidate.verificationNote || 'Measured against baseline.').slice(0, 500),
      createdAt: existing.exists()
        ? existing.data().createdAt || serverTimestamp()
        : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (candidate.checkpointId) {
      payload.checkpointId = candidate.checkpointId.slice(0, 128);
    }
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadHtosFirestoreRecords(uid: string): Promise<{
  checkpoints: PersistedHtosCheckpoint[];
  candidates: PersistedHtosCandidate[];
}> {
  try {
    const [chkSnap, candSnap] = await Promise.all([
      getDocs(
        query(
          collection(gaiaDb, 'users', uid, 'htos_checkpoints'),
          orderBy('createdAt', 'desc'),
          limit(30)
        )
      ),
      getDocs(
        query(
          collection(gaiaDb, 'users', uid, 'htos_candidates'),
          orderBy('updatedAt', 'desc'),
          limit(40)
        )
      ),
    ]);

    const checkpoints: PersistedHtosCheckpoint[] = chkSnap.docs.map((d) => {
      const data = d.data();
      return {
        checkpointId: d.id,
        ownerId: String(data.ownerId || uid),
        architecture: String(data.architecture || 'HT-OS 0.2'),
        revision: Number(data.revision || 0),
        parentRevision: Number(data.parentRevision ?? -1),
        cyclePhase: (data.cyclePhase || 'CHECKPOINT') as HtosCyclePhase,
        operatorName: String(data.operatorName || 'operator'),
        inputStateDigest: String(data.inputStateDigest || '0'.repeat(64)),
        outputStateDigest: String(data.outputStateDigest || '0'.repeat(64)),
        contentIntegrityVerified: Boolean(data.contentIntegrityVerified),
        authenticityStatus: (data.authenticityStatus || 'VERIFIED_OPERATOR') as PersistedHtosCheckpoint['authenticityStatus'],
        authorizationStatus: (data.authorizationStatus || 'APPROVED') as PersistedHtosCheckpoint['authorizationStatus'],
        statePayloadJson: String(data.statePayloadJson || '{}'),
        summary: String(data.summary || ''),
        clientTimestamp: String(data.clientTimestamp || toIso(data.createdAt)),
        createdAt: toIso(data.createdAt),
      };
    });

    const candidates: PersistedHtosCandidate[] = candSnap.docs.map((d) => {
      const data = d.data();
      return {
        candidateId: d.id,
        ownerId: String(data.ownerId || uid),
        candidateName: String(data.candidateName || ''),
        targetComponent: String(data.targetComponent || ''),
        baseRevision: Number(data.baseRevision || 0),
        status: (data.status || 'EVALUATED') as HtosCandidateStatus,
        baselineScore: Number(data.baselineScore || 0),
        candidateScore: Number(data.candidateScore || 0),
        latencyDeltaMs: Number(data.latencyDeltaMs || 0),
        memoryDeltaKb: Number(data.memoryDeltaKb || 0),
        residualError: Number(data.residualError || 0),
        regressionPassed: Boolean(data.regressionPassed),
        verificationNote: String(data.verificationNote || ''),
        checkpointId: data.checkpointId ? String(data.checkpointId) : undefined,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });

    return { checkpoints, candidates };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/htos_checkpoints`);
  }
}
