import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AzazelCommittedState,
  AzazelReceipt,
  GENESIS_COMMITTED_STATE,
} from './azazelSequentialEngine';
import {
  gaiaDb,
  handleFirestoreError,
  OperationType,
  sanitizeFirestoreDocId,
} from './gaiaFirestore';

const LOCAL_STATE_KEY = 'nexus_azazel_committed_state_v1';
const LOCAL_RECEIPTS_KEY = 'nexus_azazel_receipts_v1';

export function loadLocalCommittedState(): AzazelCommittedState {
  if (typeof window === 'undefined') return GENESIS_COMMITTED_STATE;
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (!raw) return GENESIS_COMMITTED_STATE;
    const parsed = JSON.parse(raw) as Partial<AzazelCommittedState>;
    if (
      typeof parsed.revision === 'number' &&
      typeof parsed.stateHash === 'string' &&
      Array.isArray(parsed.holonomyMatrix3x3)
    ) {
      return parsed as AzazelCommittedState;
    }
    return GENESIS_COMMITTED_STATE;
  } catch {
    return GENESIS_COMMITTED_STATE;
  }
}

export function saveLocalCommittedState(state: AzazelCommittedState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalAzazelReceipts(): AzazelReceipt[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_RECEIPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AzazelReceipt[]) : [];
  } catch {
    return [];
  }
}

export function appendLocalAzazelReceipt(receipt: AzazelReceipt): AzazelReceipt[] {
  const existing = loadLocalAzazelReceipts();
  if (existing.some((r) => r.id === receipt.id || r.receiptHash === receipt.receiptHash)) {
    return existing;
  }
  const next = [...existing, receipt];
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_RECEIPTS_KEY, JSON.stringify(next.slice(-200)));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export async function listAzazelReceiptsFromFirestore(
  uid: string
): Promise<AzazelReceipt[]> {
  const colPath = `users/${uid}/azazel_receipts`;
  try {
    const q = query(
      collection(gaiaDb, colPath),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          sequenceIndex: Number(data.sequenceIndex ?? 1),
          timestamp: String(data.clientTimestamp || new Date().toISOString()),
          decision: data.decision === 'COMMITTED' ? 'COMMITTED' : 'REJECTED',
          priorStateHash: String(data.priorStateHash || ''),
          candidateStateHash: String(data.candidateStateHash || ''),
          resultingStateHash: String(data.resultingStateHash || ''),
          revisionAfter: Number(data.revisionAfter ?? 0),
          gatesPassed: Number(data.gatesPassed ?? 0),
          gatesTotal: Number(data.gatesTotal ?? 5),
          failedGateIds: Array.isArray(data.failedGateIds)
            ? data.failedGateIds.map(String)
            : [],
          artifactsDigest: String(data.artifactsDigest || ''),
          prevReceiptHash: String(data.prevReceiptHash || ''),
          receiptHash: String(data.receiptHash || ''),
          summary: String(data.summary || ''),
        } satisfies AzazelReceipt;
      })
      .sort((a, b) => a.sequenceIndex - b.sequenceIndex);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function appendAzazelReceiptToFirestore(
  uid: string,
  receipt: AzazelReceipt
): Promise<void> {
  const receiptId = sanitizeFirestoreDocId(receipt.id, 'azazel-rcpt');
  const docPath = `users/${uid}/azazel_receipts/${receiptId}`;
  const cleanFailed = (receipt.failedGateIds || [])
    .map((x) => x.trim().slice(0, 64))
    .filter(Boolean)
    .slice(0, 10);

  try {
    await setDoc(doc(gaiaDb, docPath), {
      ownerId: uid,
      sequenceIndex: Math.max(1, Math.min(1_000_000, Math.round(receipt.sequenceIndex))),
      decision: receipt.decision,
      priorStateHash: receipt.priorStateHash.slice(0, 64),
      candidateStateHash: receipt.candidateStateHash.slice(0, 64),
      resultingStateHash: receipt.resultingStateHash.slice(0, 64),
      revisionAfter: Math.max(0, Math.min(1_000_000, Math.round(receipt.revisionAfter))),
      gatesPassed: Math.max(0, Math.min(20, Math.round(receipt.gatesPassed))),
      gatesTotal: Math.max(1, Math.min(20, Math.round(receipt.gatesTotal))),
      failedGateIds: cleanFailed,
      artifactsDigest: receipt.artifactsDigest.slice(0, 64),
      prevReceiptHash: receipt.prevReceiptHash.slice(0, 64),
      receiptHash: receipt.receiptHash.slice(0, 64),
      summary: receipt.summary.slice(0, 400),
      clientTimestamp: receipt.timestamp.slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }
}
