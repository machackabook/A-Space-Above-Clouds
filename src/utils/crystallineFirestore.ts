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

export type CrystallineDivisionId =
  | 'crypt_sovereign'
  | 'adam_authority'
  | 'molten_diamond'
  | 'sovereign_defense'
  | 'public_intake';

export type CrystallineLifecycleState =
  | 'CANDIDATE'
  | 'INSPECTED'
  | 'AUTHORIZED'
  | 'MOLTEN_DIAMOND'
  | 'CRYSTALLINE'
  | 'CRYPT_ACCEPTED'
  | 'DENIED'
  | 'QUARANTINED';

export interface PersistedCrystallinePolicy {
  policyId: string;
  ownerId: string;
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

export interface PersistedTdocTransition {
  transitionId: string;
  ownerId: string;
  sequenceIndex: number;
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
  recordHash: string;
  keyId: string;
  ed25519Signature: string;
  summary: string;
  clientTimestamp: string;
  createdAt: string;
}

export interface PersistedCryptRecord {
  registryId: string;
  ownerId: string;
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
  revocationReason?: string;
  admittedAt: string;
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

export async function saveCrystallinePolicyToFirestore(
  uid: string,
  policy: {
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
  }
): Promise<void> {
  const docId = sanitizeFirestoreDocId(policy.policyId, 'pol');
  const path = `users/${uid}/crystalline_policies/${docId}`;
  try {
    const ref = doc(gaiaDb, 'users', uid, 'crystalline_policies', docId);
    const existing = await getDoc(ref);
    await setDoc(ref, {
      ownerId: uid,
      name: policy.name.slice(0, 120) || 'ADAM Policy',
      divisionId: policy.divisionId,
      minVersion: policy.minVersion.slice(0, 32) || '1.0.0',
      allowedCapabilities: policy.allowedCapabilities.slice(0, 20).map((s) => s.slice(0, 80)),
      requiredEvidenceTypes: policy.requiredEvidenceTypes.slice(0, 12).map((s) => s.slice(0, 80)),
      revokedDigests: policy.revokedDigests.slice(0, 30).map((s) => safeHex64(s)),
      requireParentLineage: Boolean(policy.requireParentLineage),
      requireValidSignature: Boolean(policy.requireValidSignature),
      active: Boolean(policy.active),
      expiresAt: policy.expiresAt.slice(0, 64),
      policyHash: safeHex64(policy.policyHash),
      createdAt: existing.exists()
        ? existing.data().createdAt || serverTimestamp()
        : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function appendTdocTransitionToFirestore(
  uid: string,
  tr: {
    transitionId: string;
    sequenceIndex: number;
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
    recordHash: string;
    keyId: string;
    ed25519Signature: string;
    summary: string;
    timestamp: string;
  }
): Promise<void> {
  const docId = sanitizeFirestoreDocId(tr.transitionId, 'tdoc');
  const path = `users/${uid}/crystalline_tdoc_transitions/${docId}`;
  try {
    const ref = doc(gaiaDb, 'users', uid, 'crystalline_tdoc_transitions', docId);
    const existing = await getDoc(ref);
    if (existing.exists()) return; // Append-only immutability
    await setDoc(ref, {
      ownerId: uid,
      sequenceIndex: Math.max(1, Math.min(1000000, Math.round(tr.sequenceIndex))),
      candidateId: sanitizeFirestoreDocId(tr.candidateId, 'cand'),
      candidateName: tr.candidateName.slice(0, 160) || 'Candidate',
      version: tr.version.slice(0, 32) || '1.0.0',
      divisionId: tr.divisionId,
      fromState: tr.fromState,
      toState: tr.toState,
      executionTicketId: (tr.executionTicketId || 'ticket-0').slice(0, 128),
      parentTransitionId: (tr.parentTransitionId || 'genesis').slice(0, 128),
      adamDecisionHash: safeHex64(tr.adamDecisionHash),
      evidenceDigest: safeHex64(tr.evidenceDigest),
      prevLedgerHash: safeHex64(tr.prevLedgerHash),
      recordHash: safeHex64(tr.recordHash),
      keyId: (tr.keyId || 'ed25519-key').slice(0, 80),
      ed25519Signature: (tr.ed25519Signature || '0'.repeat(32)).slice(0, 256),
      summary: (tr.summary || 'TDoc transition recorded.').slice(0, 400),
      clientTimestamp: (tr.timestamp || new Date().toISOString()).slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveCryptRecordToFirestore(
  uid: string,
  entry: {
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
    revocationReason?: string | null;
    admittedAt: string;
  }
): Promise<void> {
  const docId = sanitizeFirestoreDocId(entry.registryId, 'crypt');
  const path = `users/${uid}/crystalline_crypt_registry/${docId}`;
  try {
    const ref = doc(gaiaDb, 'users', uid, 'crystalline_crypt_registry', docId);
    const existing = await getDoc(ref);
    const payload: Record<string, unknown> = {
      ownerId: uid,
      candidateId: sanitizeFirestoreDocId(entry.candidateId, 'cand'),
      candidateName: entry.candidateName.slice(0, 160) || 'Artifact',
      version: entry.version.slice(0, 32) || '1.0.0',
      sourceRef: entry.sourceRef.slice(0, 240) || 'public-intake',
      divisionId: entry.divisionId,
      classification: entry.classification,
      pietasSealAuthorized: Boolean(entry.pietasSealAuthorized),
      blake2b256: safeHex64(entry.blake2b256),
      merkleLeafHash: safeHex64(entry.merkleLeafHash),
      merkleRoot: safeHex64(entry.merkleRoot),
      merkleProof: entry.merkleProof.slice(0, 24).map((p) => p.slice(0, 96)),
      checkpointId: entry.checkpointId.slice(0, 128),
      keyId: entry.keyId.slice(0, 80),
      checkpointSignature: entry.checkpointSignature.slice(0, 256),
      admittedAt: entry.admittedAt.slice(0, 64),
      createdAt: existing.exists()
        ? existing.data().createdAt || serverTimestamp()
        : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (entry.revocationReason) {
      payload.revocationReason = entry.revocationReason.slice(0, 300);
    }
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadCrystallineFirestoreSummary(uid: string): Promise<{
  policiesCount: number;
  transitions: PersistedTdocTransition[];
  cryptRecords: PersistedCryptRecord[];
}> {
  try {
    const [polSnap, trSnap, regSnap] = await Promise.all([
      getDocs(query(collection(gaiaDb, 'users', uid, 'crystalline_policies'), limit(30))),
      getDocs(
        query(
          collection(gaiaDb, 'users', uid, 'crystalline_tdoc_transitions'),
          orderBy('createdAt', 'desc'),
          limit(40)
        )
      ),
      getDocs(
        query(
          collection(gaiaDb, 'users', uid, 'crystalline_crypt_registry'),
          orderBy('createdAt', 'desc'),
          limit(40)
        )
      ),
    ]);

    const transitions: PersistedTdocTransition[] = trSnap.docs.map((d) => {
      const data = d.data();
      return {
        transitionId: d.id,
        ownerId: String(data.ownerId || uid),
        sequenceIndex: Number(data.sequenceIndex || 1),
        candidateId: String(data.candidateId || ''),
        candidateName: String(data.candidateName || ''),
        version: String(data.version || '1.0.0'),
        divisionId: (data.divisionId || 'adam_authority') as CrystallineDivisionId,
        fromState: (data.fromState || 'NONE') as PersistedTdocTransition['fromState'],
        toState: (data.toState || 'CANDIDATE') as CrystallineLifecycleState,
        executionTicketId: String(data.executionTicketId || ''),
        parentTransitionId: String(data.parentTransitionId || ''),
        adamDecisionHash: String(data.adamDecisionHash || '0'.repeat(64)),
        evidenceDigest: String(data.evidenceDigest || '0'.repeat(64)),
        prevLedgerHash: String(data.prevLedgerHash || '0'.repeat(64)),
        recordHash: String(data.recordHash || '0'.repeat(64)),
        keyId: String(data.keyId || ''),
        ed25519Signature: String(data.ed25519Signature || ''),
        summary: String(data.summary || ''),
        clientTimestamp: String(data.clientTimestamp || toIso(data.createdAt)),
        createdAt: toIso(data.createdAt),
      };
    });

    const cryptRecords: PersistedCryptRecord[] = regSnap.docs.map((d) => {
      const data = d.data();
      return {
        registryId: d.id,
        ownerId: String(data.ownerId || uid),
        candidateId: String(data.candidateId || ''),
        candidateName: String(data.candidateName || ''),
        version: String(data.version || '1.0.0'),
        sourceRef: String(data.sourceRef || ''),
        divisionId: (data.divisionId || 'crypt_sovereign') as CrystallineDivisionId,
        classification: (data.classification || 'CRYPT_ACCEPTED') as PersistedCryptRecord['classification'],
        pietasSealAuthorized: Boolean(data.pietasSealAuthorized),
        blake2b256: String(data.blake2b256 || '0'.repeat(64)),
        merkleLeafHash: String(data.merkleLeafHash || '0'.repeat(64)),
        merkleRoot: String(data.merkleRoot || '0'.repeat(64)),
        merkleProof: Array.isArray(data.merkleProof) ? data.merkleProof.map(String) : [],
        checkpointId: String(data.checkpointId || ''),
        keyId: String(data.keyId || ''),
        checkpointSignature: String(data.checkpointSignature || ''),
        revocationReason: data.revocationReason ? String(data.revocationReason) : undefined,
        admittedAt: String(data.admittedAt || toIso(data.createdAt)),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });

    return {
      policiesCount: polSnap.size,
      transitions,
      cryptRecords,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/crystalline_crypt_registry`);
  }
}
