import {
  collection,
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
  EvidenceClass,
  ScannedArtifact,
  SensitivityLevel,
  SerializedAiSession,
} from '../types/forensics';
import { DriveFileEntry } from './driveForensicScanner';
import { redactPayloadDeep } from './forensicDeriver';
import {
  gaiaDb,
  handleFirestoreError,
  OperationType,
  sanitizeFirestoreDocId,
  testGaiaFirestoreConnection,
} from './gaiaFirestore';
import { computeFnv1a32, RemembralCheckpoint } from './remembralClock';

export type GoogleEndpointKind =
  | 'google_workspace_service'
  | 'google_account_binding'
  | 'google_drive_folder'
  | 'google_aistudio_peer'
  | 'url_database_entry'
  | 'custom_zip_endpoint';

export interface PersistentGoogleEndpoint {
  id: string;
  ownerId: string;
  endpointKind: GoogleEndpointKind;
  serviceName: string;
  endpointUrl: string;
  accountLabel: string;
  status: 'CONNECTED' | 'CACHED_REAUTH_NEEDED' | 'DISCOVERED' | 'ACTIVE';
  itemCount: number;
  scopes: string[];
  metadataSummary: string;
  remembralFnv32: string;
  lastSyncedUtc: string;
}

export interface PersistentDriveAuditRecord {
  id: string;
  ownerId: string;
  driveFileId: string;
  path: string;
  name: string;
  extension: string;
  mimeType: string;
  sourceOrigin: 'local' | 'google_drive';
  sha256: string;
  byteSize: number;
  lastModifiedIso: string;
  evidenceClass: EvidenceClass;
  sensitivity: SensitivityLevel;
  isEnclave: boolean;
  isHidden: boolean;
  isCritical: boolean;
  redactionCount: number;
  keywordHitCount: number;
  extractedTableNames: string[];
  notes: string;
  remembralFnv32: string;
  auditedUtc: string;
}

export interface PersistentUrlEndpointItem {
  id: string;
  url: string;
  title: string;
  category: 'documentation' | 'repository' | 'peer_project' | 'api_endpoint' | 'sandbox';
  quadrant: string;
  addedAt: string;
  notes: string;
}

export interface DriveDeepDiveSnapshotCache {
  mode: 'discovery' | 'deep-crawl' | 'browse';
  entries: DriveFileEntry[];
  lastAuditSummary: {
    filesAudited: number;
    tablesFound: number;
    redactions: number;
    hits: number;
  } | null;
  updatedUtc: string;
}

const IDB_DEEPDIVE_NAME = 'nexus_persistent_deepdive_db_v1';
const IDB_DEEPDIVE_STORE = 'kv_store';
const KEY_ARTIFACTS = 'artifacts_v1';
const KEY_DRIVE_ENTRIES = 'drive_entries_v1';
const KEY_SESSIONS = 'serialized_sessions_v1';
const LS_ENDPOINTS_KEY = 'nexus_google_endpoints_v1';
const LS_URL_DB_KEY = 'nexus_url_database_v1';
const LS_LINKED_PROFILE_HINTS_KEY = 'nexus_google_account_hints_v1';

export interface PersistentGoogleAccountHint {
  email: string;
  displayName: string;
  photoURL: string | null;
  uid: string;
  connectedAt: string;
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function openDeepDiveIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DEEPDIVE_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_DEEPDIVE_STORE)) {
          db.createObjectStore(IDB_DEEPDIVE_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(key: string, value: T): Promise<void> {
  const db = await openDeepDiveIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_DEEPDIVE_STORE, 'readwrite');
      tx.objectStore(IDB_DEEPDIVE_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDeepDiveIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_DEEPDIVE_STORE, 'readonly');
      const req = tx.objectStore(IDB_DEEPDIVE_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

// ── 1. Persistent Artifacts (Google Drive Deep Dives + Local Forensic Audits) ──

export async function saveLocalScannedArtifacts(artifacts: ScannedArtifact[]): Promise<void> {
  const sanitized = artifacts.slice(0, 350).map((a) => ({
    ...a,
    excerptPreview: a.excerptPreview ? redactPayloadDeep(a.excerptPreview).data.slice(0, 2400) : undefined,
    notes: redactPayloadDeep(a.notes).data.slice(0, 500),
  }));
  await idbPut(KEY_ARTIFACTS, sanitized);
  try {
    // Keep a compact metadata copy in localStorage as immediate synchronous fallback
    const compact = sanitized.slice(0, 60).map((a) => ({
      ...a,
      excerptPreview: a.excerptPreview?.slice(0, 320),
    }));
    localStorage.setItem('nexus_artifacts_compact_v1', JSON.stringify(compact));
  } catch {
    // Ignore quota errors
  }
}

export async function loadLocalScannedArtifacts(): Promise<ScannedArtifact[]> {
  const idbData = await idbGet<ScannedArtifact[]>(KEY_ARTIFACTS);
  if (Array.isArray(idbData) && idbData.length > 0) return idbData;
  try {
    const raw = localStorage.getItem('nexus_artifacts_compact_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ScannedArtifact[]) : [];
  } catch {
    return [];
  }
}

export async function saveLocalDriveDeepDiveCache(cache: DriveDeepDiveSnapshotCache): Promise<void> {
  const safeCache: DriveDeepDiveSnapshotCache = {
    ...cache,
    entries: cache.entries.slice(0, 500),
  };
  await idbPut(KEY_DRIVE_ENTRIES, safeCache);
}

export async function loadLocalDriveDeepDiveCache(): Promise<DriveDeepDiveSnapshotCache | null> {
  return idbGet<DriveDeepDiveSnapshotCache>(KEY_DRIVE_ENTRIES);
}

export async function saveLocalSerializedSessions(sessions: SerializedAiSession[]): Promise<void> {
  await idbPut(KEY_SESSIONS, sessions.slice(0, 100));
}

export async function loadLocalSerializedSessions(): Promise<SerializedAiSession[]> {
  const data = await idbGet<SerializedAiSession[]>(KEY_SESSIONS);
  return Array.isArray(data) ? data : [];
}

// ── 2. Persistent Google Account Non-Secret Hints & Connecting Endpoints ──

export function saveLocalGoogleAccountHints(accounts: PersistentGoogleAccountHint[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    // Strictly non-secret profile hints only — NEVER store accessToken or OAuth credentials
    const clean = accounts.slice(0, 16).map((a) => ({
      email: a.email,
      displayName: a.displayName,
      photoURL: a.photoURL,
      uid: a.uid,
      connectedAt: a.connectedAt,
    }));
    localStorage.setItem(LS_LINKED_PROFILE_HINTS_KEY, JSON.stringify(clean));
  } catch {
    // Ignore
  }
}

export function loadLocalGoogleAccountHints(): PersistentGoogleAccountHint[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_LINKED_PROFILE_HINTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PersistentGoogleAccountHint[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalGoogleEndpoints(endpoints: PersistentGoogleEndpoint[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const clean = redactPayloadDeep(endpoints.slice(0, 120)).data;
    localStorage.setItem(LS_ENDPOINTS_KEY, JSON.stringify(clean));
  } catch {
    // Ignore
  }
}

export function loadLocalGoogleEndpoints(): PersistentGoogleEndpoint[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_ENDPOINTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PersistentGoogleEndpoint[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalUrlDatabase(urls: PersistentUrlEndpointItem[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_URL_DB_KEY, JSON.stringify(urls.slice(0, 150)));
  } catch {
    // Ignore
  }
}

export function loadLocalUrlDatabase(): PersistentUrlEndpointItem[] | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LS_URL_DB_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PersistentUrlEndpointItem[]) : null;
  } catch {
    return null;
  }
}

export const DEFAULT_GOOGLE_WORKSPACE_ENDPOINTS: Array<{
  id: string;
  serviceName: string;
  endpointUrl: string;
  scope: string;
  summary: string;
}> = [
  {
    id: 'gws-drive-v3',
    serviceName: 'Google Drive API v3 (Read-Only + Outputs)',
    endpointUrl: 'https://www.googleapis.com/drive/v3/files',
    scope: 'https://www.googleapis.com/auth/drive.readonly',
    summary: 'Deep crawl, enclave discovery, SHA-256 checksum audit & Drive outputs',
  },
  {
    id: 'gws-docs-v1',
    serviceName: 'Google Docs API v1',
    endpointUrl: 'https://docs.googleapis.com/v1/documents',
    scope: 'https://www.googleapis.com/auth/documents.readonly',
    summary: 'Document structure extraction and Code Lab synchronization',
  },
  {
    id: 'gws-sheets-v4',
    serviceName: 'Google Sheets API v4',
    endpointUrl: 'https://sheets.googleapis.com/v4/spreadsheets',
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    summary: 'Spreadsheet telemetry inspection and confirmation-gated row append',
  },
  {
    id: 'gws-slides-v1',
    serviceName: 'Google Slides API v1',
    endpointUrl: 'https://slides.googleapis.com/v1/presentations',
    scope: 'https://www.googleapis.com/auth/presentations.readonly',
    summary: 'Presentation slide deck extraction and speaker note audit',
  },
  {
    id: 'gws-gmail-v1',
    serviceName: 'Gmail API v1',
    endpointUrl: 'https://gmail.googleapis.com/gmail/v1/users/me/messages',
    scope: 'https://www.googleapis.com/auth/gmail.readonly',
    summary: 'Thread inspection and confirmation-gated draft composition',
  },
  {
    id: 'gws-calendar-v3',
    serviceName: 'Google Calendar API v3',
    endpointUrl: 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    scope: 'https://www.googleapis.com/auth/calendar.events',
    summary: 'Event timeline correlation and scheduling bridge',
  },
  {
    id: 'gws-tasks-v1',
    serviceName: 'Google Tasks API v1',
    endpointUrl: 'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
    scope: 'https://www.googleapis.com/auth/tasks',
    summary: 'Action item synchronization across Studio operations',
  },
  {
    id: 'gws-people-v1',
    serviceName: 'Google People / Contacts API v1',
    endpointUrl: 'https://people.googleapis.com/v1/people/me/connections',
    scope: 'https://www.googleapis.com/auth/contacts.readonly',
    summary: 'Operator directory inspection (redacted in forensic exports)',
  },
  {
    id: 'gws-forms-v1',
    serviceName: 'Google Forms API v1',
    endpointUrl: 'https://forms.googleapis.com/v1/forms',
    scope: 'https://www.googleapis.com/auth/forms.responses.readonly',
    summary: 'Intake questionnaire schema and response summary audit',
  },
  {
    id: 'gws-meet-v2',
    serviceName: 'Google Meet REST API v2',
    endpointUrl: 'https://meet.googleapis.com/v2/spaces',
    scope: 'https://www.googleapis.com/auth/meetings.space.created',
    summary: 'Collaborative conference space creation for Screen & File Enclave',
  },
  {
    id: 'gws-chat-v1',
    serviceName: 'Google Chat API v1',
    endpointUrl: 'https://chat.googleapis.com/v1/spaces',
    scope: 'https://www.googleapis.com/auth/chat.messages.readonly',
    summary: 'Workspace space and channel message correlation',
  },
];

// ── 3. Firestore Persistent Storage (/users/{uid}/gaia_drive_audits, google_endpoints, nexus_remembral_state) ──

export async function loadDriveAuditsFromFirestore(uid: string): Promise<ScannedArtifact[]> {
  if (!uid) return [];
  const colPath = `users/${uid}/gaia_drive_audits`;
  try {
    await testGaiaFirestoreConnection();
    const q = query(collection(gaiaDb, colPath), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        path: String(data.path || 'drive/unknown'),
        name: String(data.name || 'artifact'),
        extension: String(data.extension || 'txt'),
        mimeType: String(data.mimeType || 'application/octet-stream'),
        byteSize: Number(data.byteSize || 0),
        lastModifiedIso: String(data.lastModifiedIso || toIso(data.updatedAt)),
        sha256: String(data.sha256 || '0000000000000000'),
        driveFileId: typeof data.driveFileId === 'string' && data.driveFileId ? data.driveFileId : undefined,
        sourceOrigin: data.sourceOrigin === 'local' ? 'local' : 'google_drive',
        evidenceClass: (['VERIFIED', 'OBSERVED', 'REPORTED', 'INFERRED', 'PROPOSED'].includes(data.evidenceClass)
          ? data.evidenceClass
          : 'OBSERVED') as EvidenceClass,
        sensitivity: (['PUBLIC', 'INTERNAL', 'SENSITIVE_REDACTED', 'RESTRICTED_SECRET_DETECTED'].includes(data.sensitivity)
          ? data.sensitivity
          : 'INTERNAL') as SensitivityLevel,
        redactionCount: Number(data.redactionCount || 0),
        isEnclave: Boolean(data.isEnclave),
        isHidden: Boolean(data.isHidden),
        isCritical: Boolean(data.isCritical),
        keywordHits: [],
        matchedTargets: [],
        extractedTables: Array.isArray(data.extractedTableNames)
          ? data.extractedTableNames.map((tableName: unknown) => ({
              tableName: String(tableName),
              sourcePath: String(data.path || 'drive/unknown'),
              columns: [],
            }))
          : [],
        notes: String(data.notes || 'Persisted Google Drive deep-dive record.'),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function saveDriveAuditsToFirestore(
  uid: string,
  artifacts: ScannedArtifact[]
): Promise<number> {
  if (!uid || artifacts.length === 0) return 0;
  let saved = 0;
  // Persist Drive artifacts + critical/table-bearing artifacts cleanly within quota limits
  const targets = artifacts
    .filter((a) => a.sourceOrigin === 'google_drive' || a.isCritical || a.isEnclave || a.extractedTables.length > 0)
    .slice(0, 40);

  for (const art of targets) {
    const docId = sanitizeFirestoreDocId(
      art.driveFileId ? `drive-${art.driveFileId}` : `art-${art.sha256.slice(0, 20)}`,
      'audit'
    );
    const docPath = `users/${uid}/gaia_drive_audits/${docId}`;
    const ref = doc(gaiaDb, docPath);

    const safeNotes = redactPayloadDeep(art.notes || 'Read-only Drive audit record').data.slice(0, 380);
    const safeSha = /^[a-fA-F0-9]{16,128}$/.test(art.sha256) ? art.sha256 : '0000000000000000';
    const tableNames = art.extractedTables.slice(0, 12).map((t) => t.tableName.slice(0, 64));
    const remembralFnv32 = computeFnv1a32(`${art.path}|${safeSha}|${art.lastModifiedIso}`);

    const fields = {
      driveFileId: (art.driveFileId || docId).slice(0, 160),
      path: art.path.slice(0, 320),
      name: art.name.slice(0, 160),
      extension: (art.extension || 'txt').slice(0, 24),
      mimeType: (art.mimeType || 'application/octet-stream').slice(0, 120),
      sourceOrigin: art.sourceOrigin === 'local' ? 'local' : 'google_drive',
      sha256: safeSha,
      byteSize: Math.max(0, Math.min(500_000_000, Math.floor(art.byteSize || 0))),
      lastModifiedIso: (art.lastModifiedIso || new Date().toISOString()).slice(0, 64),
      evidenceClass: art.evidenceClass,
      sensitivity: art.sensitivity,
      isEnclave: Boolean(art.isEnclave),
      isHidden: Boolean(art.isHidden),
      isCritical: Boolean(art.isCritical),
      redactionCount: Math.max(0, Math.min(100_000, Math.floor(art.redactionCount || 0))),
      keywordHitCount: Math.max(0, Math.min(100_000, Math.floor(art.keywordHits.length || 0))),
      extractedTableNames: tableNames,
      notes: safeNotes,
      remembralFnv32,
    };

    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, { ...fields, updatedAt: serverTimestamp() });
      } else {
        await setDoc(ref, {
          ownerId: uid,
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      saved += 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    }
  }
  return saved;
}

export async function loadGoogleEndpointsFromFirestore(
  uid: string
): Promise<PersistentGoogleEndpoint[]> {
  if (!uid) return [];
  const colPath = `users/${uid}/google_endpoints`;
  try {
    const q = query(collection(gaiaDb, colPath), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        endpointKind: (data.endpointKind || 'google_workspace_service') as GoogleEndpointKind,
        serviceName: String(data.serviceName || 'Google Endpoint'),
        endpointUrl: String(data.endpointUrl || ''),
        accountLabel: String(data.accountLabel || 'Google Account'),
        status: (data.status || 'CONNECTED') as PersistentGoogleEndpoint['status'],
        itemCount: Number(data.itemCount || 0),
        scopes: Array.isArray(data.scopes) ? data.scopes.map(String) : [],
        metadataSummary: String(data.metadataSummary || ''),
        remembralFnv32: String(data.remembralFnv32 || '00000000'),
        lastSyncedUtc: String(data.lastSyncedUtc || toIso(data.updatedAt)),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function saveGoogleEndpointToFirestore(
  uid: string,
  endpoint: Omit<PersistentGoogleEndpoint, 'ownerId'>
): Promise<void> {
  if (!uid) return;
  const docId = sanitizeFirestoreDocId(endpoint.id, 'ep');
  const docPath = `users/${uid}/google_endpoints/${docId}`;
  const ref = doc(gaiaDb, docPath);

  const safeSummary = redactPayloadDeep(endpoint.metadataSummary || 'Google endpoint binding').data.slice(0, 380);
  const fields = {
    endpointKind: endpoint.endpointKind,
    serviceName: endpoint.serviceName.slice(0, 140),
    endpointUrl: endpoint.endpointUrl.slice(0, 320),
    accountLabel: endpoint.accountLabel.slice(0, 140),
    status: endpoint.status,
    itemCount: Math.max(0, Math.min(1_000_000, Math.floor(endpoint.itemCount || 0))),
    scopes: endpoint.scopes.slice(0, 16).map((s) => s.slice(0, 120)),
    metadataSummary: safeSummary || 'Persisted Google connecting endpoint',
    remembralFnv32: (endpoint.remembralFnv32 || computeFnv1a32(endpoint.endpointUrl)).slice(0, 16),
    lastSyncedUtc: (endpoint.lastSyncedUtc || new Date().toISOString()).slice(0, 64),
  };

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, { ...fields, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}

export async function saveRemembralCheckpointToFirestore(
  uid: string,
  checkpoint: RemembralCheckpoint
): Promise<void> {
  if (!uid) return;
  const docPath = `users/${uid}/nexus_remembral_state/latest`;
  const ref = doc(gaiaDb, docPath);

  const fields = {
    activeTab: checkpoint.activeTab.slice(0, 64),
    rightPanelOpen: Boolean(checkpoint.rightPanelOpen),
    rightPanelTab: checkpoint.rightPanelTab,
    selectedPackageId: (checkpoint.selectedPackageId || '').slice(0, 128),
    auditedArtifactCount: Math.max(0, Math.min(1_000_000, Math.floor(checkpoint.auditedArtifactCount))),
    driveArtifactCount: Math.max(0, Math.min(1_000_000, Math.floor(checkpoint.driveArtifactCount))),
    connectedEndpointCount: Math.max(0, Math.min(10_000, Math.floor(checkpoint.connectedEndpointCount))),
    linkedAccountEmails: checkpoint.linkedAccountEmails.slice(0, 12).map((e) => e.slice(0, 140)),
    lastDriveScanUtc: (checkpoint.lastDriveScanUtc || '').slice(0, 64),
    isoUtc: checkpoint.isoUtc.slice(0, 64),
    swatchBeat: checkpoint.swatchBeat.slice(0, 16),
    beat30Slot: Math.max(0, Math.floor(checkpoint.beat30Slot)),
    epochPs: checkpoint.epochPs.slice(0, 48),
    sessionElapsedPs: checkpoint.sessionElapsedPs.slice(0, 48),
    fnv1a32: checkpoint.fnv1a32.slice(0, 16),
    fnv1a64: checkpoint.fnv1a64.slice(0, 32),
    summary: checkpoint.summary.slice(0, 320),
  };

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, { ...fields, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}

export async function loadRemembralCheckpointFromFirestore(
  uid: string
): Promise<RemembralCheckpoint | null> {
  if (!uid) return null;
  const docPath = `users/${uid}/nexus_remembral_state/latest`;
  try {
    const snap = await getDoc(doc(gaiaDb, docPath));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: snap.id,
      ownerId: uid,
      activeTab: String(d.activeTab || 'gaiassoul'),
      rightPanelOpen: Boolean(d.rightPanelOpen),
      rightPanelTab: (['zip-studio', 'packages', 'canvas', 'sessions'].includes(d.rightPanelTab)
        ? d.rightPanelTab
        : 'zip-studio') as RemembralCheckpoint['rightPanelTab'],
      selectedPackageId: d.selectedPackageId ? String(d.selectedPackageId) : null,
      auditedArtifactCount: Number(d.auditedArtifactCount || 0),
      driveArtifactCount: Number(d.driveArtifactCount || 0),
      connectedEndpointCount: Number(d.connectedEndpointCount || 0),
      linkedAccountEmails: Array.isArray(d.linkedAccountEmails) ? d.linkedAccountEmails.map(String) : [],
      lastDriveScanUtc: d.lastDriveScanUtc ? String(d.lastDriveScanUtc) : null,
      isoUtc: String(d.isoUtc || new Date().toISOString()),
      swatchBeat: String(d.swatchBeat || '@000.00'),
      beat30Slot: Number(d.beat30Slot || 0),
      epochPs: String(d.epochPs || '0'),
      sessionElapsedPs: String(d.sessionElapsedPs || '0'),
      fnv1a32: String(d.fnv1a32 || '00000000'),
      fnv1a64: String(d.fnv1a64 || '0000000000000000'),
      summary: String(d.summary || ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, docPath);
  }
}
