import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  gaiaDb,
  handleFirestoreError,
  OperationType,
  sanitizeFirestoreDocId,
} from './gaiaFirestore';

export type CompanionPersona = 'architect' | 'analyst' | 'mentor' | 'concise';
export type CompanionMemoryCategory =
  | 'identity'
  | 'preference'
  | 'project'
  | 'enclave_fusion'
  | 'fact'
  | 'conversation';

export type ReservedNumeralPoolId =
  | 'all-6-digit'
  | 'all-7-digit'
  | 'founder-137222'
  | 'gvoice-5013969063'
  | 'omnikey-bound'
  | 'voip-direct';

export interface DatapoolExclusionSummary {
  id: string;
  label: string;
  category: 'founder_6d' | 'gvoice_voip' | 'ssn_protected' | 'custom_numeral';
  masked: string;
  hmacPrefix: string;
  purgedHits: number;
  addedAt: string;
}

export interface UnifiedUserProfileRecord {
  id: string;
  ownerId: string;
  displayName: string;
  handle: string;
  email: string;
  bio: string;
  phoneMasked: string;
  phoneHash: string;
  phoneVerified: boolean;
  voiceEnrolled: boolean;
  voiceprintHash: string;
  voiceVectorJson: string;
  voiceMatchScore: number;
  voiceVerifiedAt: string;
  factorsCompleted: number;
  primarySixDigitNumber: string; // Founder 6-digit numeral e.g. 137222
  companionNumber: string; // 6-to-10-digit numeral e.g. 5013969063 (local 7d 3969063) or 137222
  googleVoiceNumber: string; // E.164 Google Voice VoIP bridge e.g. +15013969063
  reservedNumeralPools: ReservedNumeralPoolId[];
  omniKeyBound: boolean;
  omniKeyBindingFingerprint: string;
  datapoolExclusionCount: number;
  datapoolExclusions: DatapoolExclusionSummary[];
  alwaysOnAssistantEnabled: boolean;
  voipBridgeEnabled: boolean;
  companionName: string;
  companionPersona: CompanionPersona;
  companionVoice: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompanionMemoryRecord {
  id: string;
  ownerId: string;
  companionNumber: string;
  category: CompanionMemoryCategory;
  title: string;
  content: string;
  importance: number; // 1..5
  pinned: boolean;
  sourceContext: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EnclaveFusionSourceMeta {
  name: string;
  slug: string;
  fileCount: number;
  detectedType: string;
}

export interface EnclaveFusionWalkthroughStep {
  id: string;
  title: string;
  speakerNotes: string;
  focusModule: string;
  highlightTarget: string;
  keyHighlights: string[];
  suggestedPrompt: string;
}

export interface EnclaveFusionChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  changeSummary?: string;
  timestamp: string;
}

export interface EnclaveFusionRecord {
  id: string;
  ownerId: string;
  title: string;
  slug: string;
  summary: string;
  sourcePackages: EnclaveFusionSourceMeta[];
  unifiedHtml: string;
  walkthroughSteps: EnclaveFusionWalkthroughStep[];
  conversation: EnclaveFusionChatTurn[];
  revision: number;
  companionNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export const FOUNDER_SIX_DIGIT_DEFAULT = '137222';
export const FOUNDER_GVOICE_COMPANION_DEFAULT = '5013969063';
export const FOUNDER_GVOICE_E164_DEFAULT = '+15013969063';

const VALID_PERSONAS = new Set<CompanionPersona>(['architect', 'analyst', 'mentor', 'concise']);
const VALID_MEMORY_CATEGORIES = new Set<CompanionMemoryCategory>([
  'identity',
  'preference',
  'project',
  'enclave_fusion',
  'fact',
  'conversation',
]);
const VALID_RESERVED_POOLS = new Set<ReservedNumeralPoolId>([
  'all-6-digit',
  'all-7-digit',
  'founder-137222',
  'gvoice-5013969063',
  'omnikey-bound',
  'voip-direct',
]);

export const COMPANION_NUMERAL_RE = /^[1-9][0-9]{5,9}$/;
export const SIX_DIGIT_NUMERAL_RE = /^[1-9][0-9]{5}$/;

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function safeParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

export function deriveDeterministic7DigitNumber(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  return String(1000000 + (unsigned % 9000000));
}

export function format6DigitNumber(num: string): string {
  const digits = num.replace(/[^0-9]/g, '').slice(0, 6);
  if (digits.length !== 6) return digits;
  return `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

export function format7DigitNumber(num: string): string {
  const digits = num.replace(/[^0-9]/g, '');
  if (digits.length === 6) {
    return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  }
  if (digits.length === 7) {
    return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return digits;
}

export function extractLocal7Digit(num: string): string {
  const digits = num.replace(/[^0-9]/g, '');
  if (digits.length >= 10) {
    const last7 = digits.slice(-7);
    return `${last7.slice(0, 3)}-${last7.slice(3)}`;
  }
  if (digits.length === 7) {
    return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  }
  return digits;
}

export function sanitizeHandle(raw: string, fallbackEmail: string): string {
  const base = (raw || fallbackEmail.split('@')[0] || 'operator')
    .replace(/[^a-zA-Z0-9_.-]+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 48);
  return base || 'operator';
}

export function createDefaultUnifiedProfile(params: {
  ownerId: string;
  email: string;
  displayName?: string | null;
  companionNumber?: string;
}): UnifiedUserProfileRecord {
  const num =
    params.companionNumber && COMPANION_NUMERAL_RE.test(params.companionNumber)
      ? params.companionNumber
      : FOUNDER_GVOICE_COMPANION_DEFAULT;
  const now = new Date().toISOString();
  const displayName = (params.displayName || params.email.split('@')[0] || 'Nexus Operator').slice(
    0,
    120
  );
  return {
    id: 'primary',
    ownerId: params.ownerId,
    displayName,
    handle: sanitizeHandle(displayName, params.email),
    email: params.email,
    bio: '',
    phoneMasked: '',
    phoneHash: '',
    phoneVerified: false,
    voiceEnrolled: false,
    voiceprintHash: '',
    voiceVectorJson: '',
    voiceMatchScore: 0,
    voiceVerifiedAt: '',
    factorsCompleted: 1,
    primarySixDigitNumber: FOUNDER_SIX_DIGIT_DEFAULT,
    companionNumber: num,
    googleVoiceNumber: FOUNDER_GVOICE_E164_DEFAULT,
    reservedNumeralPools: [
      'all-6-digit',
      'all-7-digit',
      'founder-137222',
      'gvoice-5013969063',
    ],
    omniKeyBound: false,
    omniKeyBindingFingerprint: '',
    datapoolExclusionCount: 0,
    datapoolExclusions: [],
    alwaysOnAssistantEnabled: true,
    voipBridgeEnabled: true,
    companionName: `Gaia Companion #${format6DigitNumber(FOUNDER_SIX_DIGIT_DEFAULT)}`,
    companionPersona: 'architect',
    companionVoice: 'Kore',
    createdAt: now,
    updatedAt: now,
  };
}

// ── Unified User Profile CRUD ──

export async function loadUnifiedUserProfile(
  ownerId: string
): Promise<UnifiedUserProfileRecord | null> {
  if (!ownerId) return null;
  const docPath = `users/${ownerId}/unified_profile/primary`;
  try {
    const snap = await getDoc(doc(gaiaDb, 'users', ownerId, 'unified_profile', 'primary'));
    if (!snap.exists()) return null;
    const d = snap.data();
    const primarySixDigitNumber =
      typeof d.primarySixDigitNumber === 'string' &&
      SIX_DIGIT_NUMERAL_RE.test(d.primarySixDigitNumber)
        ? d.primarySixDigitNumber
        : FOUNDER_SIX_DIGIT_DEFAULT;
    const companionNumber =
      typeof d.companionNumber === 'string' && COMPANION_NUMERAL_RE.test(d.companionNumber)
        ? d.companionNumber
        : FOUNDER_GVOICE_COMPANION_DEFAULT;
    const persona: CompanionPersona = VALID_PERSONAS.has(d.companionPersona)
      ? d.companionPersona
      : 'architect';
    const rawPools = Array.isArray(d.reservedNumeralPools) ? d.reservedNumeralPools : [];
    const reservedNumeralPools = rawPools.filter((p): p is ReservedNumeralPoolId =>
      VALID_RESERVED_POOLS.has(p as ReservedNumeralPoolId)
    );
    const datapoolExclusions = safeParse<DatapoolExclusionSummary[]>(
      d.datapoolExclusionHashesJson,
      []
    );

    return {
      id: snap.id,
      ownerId: String(d.ownerId || ownerId),
      displayName: String(d.displayName || 'Nexus Operator'),
      handle: String(d.handle || 'operator'),
      email: String(d.email || ''),
      bio: String(d.bio || ''),
      phoneMasked: String(d.phoneMasked || ''),
      phoneHash: String(d.phoneHash || ''),
      phoneVerified: Boolean(d.phoneVerified),
      voiceEnrolled: Boolean(d.voiceEnrolled),
      voiceprintHash: String(d.voiceprintHash || ''),
      voiceVectorJson: String(d.voiceVectorJson || ''),
      voiceMatchScore: typeof d.voiceMatchScore === 'number' ? d.voiceMatchScore : 0,
      voiceVerifiedAt: String(d.voiceVerifiedAt || ''),
      factorsCompleted:
        typeof d.factorsCompleted === 'number'
          ? Math.max(1, Math.min(3, Math.floor(d.factorsCompleted)))
          : 1,
      primarySixDigitNumber,
      companionNumber,
      googleVoiceNumber: String(d.googleVoiceNumber || FOUNDER_GVOICE_E164_DEFAULT),
      reservedNumeralPools:
        reservedNumeralPools.length > 0
          ? reservedNumeralPools
          : ['all-6-digit', 'all-7-digit', 'founder-137222', 'gvoice-5013969063'],
      omniKeyBound: Boolean(d.omniKeyBound),
      omniKeyBindingFingerprint: String(d.omniKeyBindingFingerprint || ''),
      datapoolExclusionCount:
        typeof d.datapoolExclusionCount === 'number'
          ? Math.max(0, Math.min(100, Math.floor(d.datapoolExclusionCount)))
          : datapoolExclusions.length,
      datapoolExclusions,
      alwaysOnAssistantEnabled:
        typeof d.alwaysOnAssistantEnabled === 'boolean' ? d.alwaysOnAssistantEnabled : true,
      voipBridgeEnabled: typeof d.voipBridgeEnabled === 'boolean' ? d.voipBridgeEnabled : true,
      companionName: String(
        d.companionName || `Gaia Companion #${format6DigitNumber(primarySixDigitNumber)}`
      ),
      companionPersona: persona,
      companionVoice: String(d.companionVoice || 'Kore'),
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveUnifiedUserProfile(
  ownerId: string,
  profile: UnifiedUserProfileRecord
): Promise<void> {
  const docPath = `users/${ownerId}/unified_profile/primary`;
  const ref = doc(gaiaDb, 'users', ownerId, 'unified_profile', 'primary');

  const safeSixDigit = SIX_DIGIT_NUMERAL_RE.test(profile.primarySixDigitNumber || '')
    ? profile.primarySixDigitNumber
    : FOUNDER_SIX_DIGIT_DEFAULT;
  const safeNumber = COMPANION_NUMERAL_RE.test(profile.companionNumber)
    ? profile.companionNumber
    : FOUNDER_GVOICE_COMPANION_DEFAULT;
  const safePersona: CompanionPersona = VALID_PERSONAS.has(profile.companionPersona)
    ? profile.companionPersona
    : 'architect';
  const safeHandle = sanitizeHandle(profile.handle, profile.email);
  const factorsCompleted = Math.max(
    1,
    Math.min(
      3,
      1 + (profile.phoneVerified ? 1 : 0) + (profile.voiceEnrolled && profile.voiceVerifiedAt ? 1 : 0)
    )
  );
  const safePools = Array.from(
    new Set(
      (profile.reservedNumeralPools || []).filter((p): p is ReservedNumeralPoolId =>
        VALID_RESERVED_POOLS.has(p)
      )
    )
  ).slice(0, 8);
  const safeExclusions = (profile.datapoolExclusions || []).slice(0, 40).map((e) => ({
    id: String(e.id || '').slice(0, 32),
    label: String(e.label || 'Protected Numeral').slice(0, 64),
    category: e.category,
    masked: String(e.masked || '***').slice(0, 32),
    hmacPrefix: String(e.hmacPrefix || '').slice(0, 48),
    purgedHits: Math.max(0, Math.floor(Number(e.purgedHits || 0))),
    addedAt: String(e.addedAt || new Date().toISOString()).slice(0, 40),
  }));
  const exclusionsJson = JSON.stringify(safeExclusions).slice(0, 3950);

  const mutableFields: Record<string, unknown> = {
    displayName: (profile.displayName || 'Nexus Operator').trim().slice(0, 120) || 'Nexus Operator',
    handle: safeHandle,
    bio: (profile.bio || '').trim().slice(0, 600),
    phoneMasked: (profile.phoneMasked || '').trim().slice(0, 40),
    phoneHash: (profile.phoneHash || '').trim().slice(0, 128),
    phoneVerified: Boolean(profile.phoneVerified),
    voiceEnrolled: Boolean(profile.voiceEnrolled),
    voiceprintHash: (profile.voiceprintHash || '').trim().slice(0, 128),
    voiceVectorJson: (profile.voiceVectorJson || '').trim().slice(0, 2000),
    voiceMatchScore: Math.max(0, Math.min(1, Number(profile.voiceMatchScore || 0))),
    voiceVerifiedAt: (profile.voiceVerifiedAt || '').trim().slice(0, 64),
    factorsCompleted,
    primarySixDigitNumber: safeSixDigit,
    companionNumber: safeNumber,
    googleVoiceNumber: (profile.googleVoiceNumber || FOUNDER_GVOICE_E164_DEFAULT).trim().slice(0, 20),
    reservedNumeralPools: safePools,
    omniKeyBound: Boolean(profile.omniKeyBound),
    omniKeyBindingFingerprint: (profile.omniKeyBindingFingerprint || '').trim().slice(0, 128),
    datapoolExclusionCount: Math.max(0, Math.min(100, safeExclusions.length)),
    datapoolExclusionHashesJson: exclusionsJson,
    alwaysOnAssistantEnabled: Boolean(profile.alwaysOnAssistantEnabled),
    voipBridgeEnabled: Boolean(profile.voipBridgeEnabled),
    companionName:
      (profile.companionName || `Gaia Companion #${format6DigitNumber(safeSixDigit)}`)
        .trim()
        .slice(0, 80) || `Gaia Companion #${format6DigitNumber(safeSixDigit)}`,
    companionPersona: safePersona,
    companionVoice: (profile.companionVoice || 'Kore').trim().slice(0, 40) || 'Kore',
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        ownerId,
        email: profile.email.trim().slice(0, 180),
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

// ── Permanent Companion Memories CRUD ──

export async function loadCompanionMemories(ownerId: string): Promise<CompanionMemoryRecord[]> {
  if (!ownerId) return [];
  const colPath = `users/${ownerId}/companion_memories`;
  try {
    const q = query(
      collection(gaiaDb, 'users', ownerId, 'companion_memories'),
      where('ownerId', '==', ownerId),
      limit(100)
    );
    const snap = await getDocs(q);
    const list: CompanionMemoryRecord[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const category: CompanionMemoryCategory = VALID_MEMORY_CATEGORIES.has(d.category)
        ? d.category
        : 'fact';
      const tags = Array.isArray(d.tags)
        ? d.tags.filter((t): t is string => typeof t === 'string').slice(0, 10)
        : [];
      return {
        id: docSnap.id,
        ownerId: String(d.ownerId || ownerId),
        companionNumber:
          typeof d.companionNumber === 'string' && COMPANION_NUMERAL_RE.test(d.companionNumber)
            ? d.companionNumber
            : FOUNDER_GVOICE_COMPANION_DEFAULT,
        category,
        title: String(d.title || 'Untitled Memory'),
        content: String(d.content || ''),
        importance:
          typeof d.importance === 'number' ? Math.max(1, Math.min(5, Math.floor(d.importance))) : 3,
        pinned: Boolean(d.pinned),
        sourceContext: String(d.sourceContext || 'Companion Profile'),
        tags,
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    });

    return list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt > a.updatedAt ? 1 : -1;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveCompanionMemory(
  ownerId: string,
  memory: Omit<CompanionMemoryRecord, 'createdAt' | 'updatedAt'>
): Promise<string> {
  const docId = sanitizeFirestoreDocId(memory.id, 'cmem');
  const docPath = `users/${ownerId}/companion_memories/${docId}`;
  const ref = doc(gaiaDb, 'users', ownerId, 'companion_memories', docId);

  const safeNumber = COMPANION_NUMERAL_RE.test(memory.companionNumber)
    ? memory.companionNumber
    : FOUNDER_GVOICE_COMPANION_DEFAULT;
  const category: CompanionMemoryCategory = VALID_MEMORY_CATEGORIES.has(memory.category)
    ? memory.category
    : 'fact';
  const tags = (memory.tags || [])
    .map((t) => t.trim().slice(0, 64))
    .filter(Boolean)
    .slice(0, 10);

  const mutableFields = {
    companionNumber: safeNumber,
    category,
    title: (memory.title || 'Companion Memory').trim().slice(0, 160) || 'Companion Memory',
    content: (memory.content || '').trim().slice(0, 6000) || 'Saved memory note.',
    importance: Math.max(1, Math.min(5, Math.floor(memory.importance || 3))),
    pinned: Boolean(memory.pinned),
    sourceContext: (memory.sourceContext || 'Companion Hub').trim().slice(0, 180) || 'Companion Hub',
    tags,
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        ownerId,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCompanionMemory(ownerId: string, memoryId: string): Promise<void> {
  const docId = sanitizeFirestoreDocId(memoryId, 'cmem');
  const docPath = `users/${ownerId}/companion_memories/${docId}`;
  try {
    await deleteDoc(doc(gaiaDb, 'users', ownerId, 'companion_memories', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

// ── Compiled Enclave Multi-ZIP Fusion Apps CRUD ──

export async function loadEnclaveFusions(ownerId: string): Promise<EnclaveFusionRecord[]> {
  if (!ownerId) return [];
  const colPath = `users/${ownerId}/enclave_fusions`;
  try {
    const q = query(
      collection(gaiaDb, 'users', ownerId, 'enclave_fusions'),
      where('ownerId', '==', ownerId),
      limit(30)
    );
    const snap = await getDocs(q);
    const list: EnclaveFusionRecord[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        ownerId: String(d.ownerId || ownerId),
        title: String(d.title || 'Enclave Fusion App'),
        slug: String(d.slug || 'enclave-fusion'),
        summary: String(d.summary || ''),
        sourcePackages: safeParse<EnclaveFusionSourceMeta[]>(d.sourcePackagesJson, []),
        unifiedHtml: String(d.unifiedHtml || ''),
        walkthroughSteps: safeParse<EnclaveFusionWalkthroughStep[]>(d.walkthroughJson, []),
        conversation: safeParse<EnclaveFusionChatTurn[]>(d.conversationJson, []),
        revision: typeof d.revision === 'number' ? d.revision : 1,
        companionNumber:
          typeof d.companionNumber === 'string' && COMPANION_NUMERAL_RE.test(d.companionNumber)
            ? d.companionNumber
            : undefined,
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    });
    return list.sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveEnclaveFusion(
  ownerId: string,
  fusion: Omit<EnclaveFusionRecord, 'createdAt' | 'updatedAt'>
): Promise<string> {
  const docId = sanitizeFirestoreDocId(fusion.id, 'fusion');
  const docPath = `users/${ownerId}/enclave_fusions/${docId}`;
  const ref = doc(gaiaDb, 'users', ownerId, 'enclave_fusions', docId);

  const safeSlug =
    (fusion.slug || fusion.title)
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'enclave-fusion';

  const mutableFields: Record<string, unknown> = {
    title: (fusion.title || 'Enclave Fusion App').trim().slice(0, 140) || 'Enclave Fusion App',
    slug: safeSlug,
    summary: (fusion.summary || 'Unified Enclave compiled application.').trim().slice(0, 1200) || 'Unified Enclave compiled application.',
    sourcePackagesJson: JSON.stringify((fusion.sourcePackages || []).slice(0, 12)).slice(0, 23500),
    unifiedHtml: (fusion.unifiedHtml || '<!doctype html><html><body></body></html>').slice(0, 178000),
    walkthroughJson: JSON.stringify((fusion.walkthroughSteps || []).slice(0, 10)).slice(0, 35500),
    conversationJson: JSON.stringify((fusion.conversation || []).slice(-40)).slice(0, 47500),
    revision: Math.max(1, Math.min(10000, Math.floor(fusion.revision || 1))),
    updatedAt: serverTimestamp(),
  };

  if (fusion.companionNumber && COMPANION_NUMERAL_RE.test(fusion.companionNumber)) {
    mutableFields.companionNumber = fusion.companionNumber;
  }

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        ownerId,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteEnclaveFusion(ownerId: string, fusionId: string): Promise<void> {
  const docId = sanitizeFirestoreDocId(fusionId, 'fusion');
  const docPath = `users/${ownerId}/enclave_fusions/${docId}`;
  try {
    await deleteDoc(doc(gaiaDb, 'users', ownerId, 'enclave_fusions', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
