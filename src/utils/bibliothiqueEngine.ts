/**
 * Bibliothique Unified Memory Protocol Engine
 * GAIA / NEXUS
 */

export type BibliothiqueClassification =
  | 'OBSERVED'
  | 'REPORTED'
  | 'INFERRED'
  | 'PROPOSED'
  | 'APPROVED'
  | 'EXECUTED'
  | 'VERIFIED'
  | 'FAILED'
  | 'SUPERSEDED';

export interface BibliothiqueRecord {
  id: string;
  ownerId: string;
  sourceId: string;
  title: string;
  content: string;
  classification: BibliothiqueClassification;
  sourceModel: string;
  deviceAssociation: string;
  versionIdentifier: string;
  contentHash: string;
  parentHash?: string;
  processingStatus: 'indexed' | 'reconciled' | 'archived' | 'pending';
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface BibliothiqueTask {
  id: string;
  sourceRecordId: string;
  objective: string;
  dependencies: string[];
  prerequisites: string[];
  deviceTarget: string;
  requiredPermissions: string;
  riskClassification: 'low' | 'medium' | 'high' | 'critical';
  implementationScript: string;
  expectedOutcome: string;
  verificationProcedure: string;
  status: 'pending' | 'approved' | 'executed' | 'verified' | 'failed';
}

async function computeSha256(text: string): Promise<string> {
  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = (hash << 5) - hash + text.charCodeAt(i);
      hash |= 0;
    }
    return `fallback-${Math.abs(hash).toString(16)}`;
  }
}

export async function createBibliothiqueRecordDraft(params: {
  ownerId: string;
  title: string;
  content: string;
  classification?: BibliothiqueClassification;
  sourceModel?: string;
  deviceAssociation?: string;
  versionIdentifier?: string;
  parentHash?: string;
  tags?: string[];
}): Promise<BibliothiqueRecord> {
  const id = `bib-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const rawBody = `${params.title}:${params.content}:${params.classification || 'OBSERVED'}:${now}`;
  const contentHash = await computeSha256(rawBody);

  return {
    id,
    ownerId: params.ownerId,
    sourceId: `src-${id}`,
    title: params.title.slice(0, 160),
    content: params.content,
    classification: params.classification || 'OBSERVED',
    sourceModel: params.sourceModel || 'Gemini 3.5 Flash-Lite',
    deviceAssociation: params.deviceAssociation || 'HPAIO / Web Enclave',
    versionIdentifier: params.versionIdentifier || 'v1.0',
    contentHash,
    parentHash: params.parentHash,
    processingStatus: 'indexed',
    tags: params.tags || ['bibliothique', 'gaia'],
    createdAt: now,
    updatedAt: now,
  };
}

export function generateDefaultBibliothiqueRecords(ownerId: string): BibliothiqueRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'bib-default-charter',
      ownerId,
      sourceId: 'src-charter-01',
      title: 'Project Charter & Protocol Initialization',
      content: 'Bibliothique is the persistent knowledge, documentation, planning, and execution coordination layer for the GAIA/NEXUS project. Knowledge must never be confused with verified system state.',
      classification: 'APPROVED',
      sourceModel: 'Gemini 3.5 Flash-Lite',
      deviceAssociation: 'HPAIO / Web Enclave',
      versionIdentifier: 'v1.0',
      contentHash: 'a1b2c3d4e5f67890abcdef1234567890',
      processingStatus: 'reconciled',
      tags: ['protocol', 'charter', 'core'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'bib-default-safety',
      ownerId,
      sourceId: 'src-safety-02',
      title: 'Data Protection & Secret Scrubbing Directive',
      content: 'Never ingest credentials, access tokens, private keys, passwords, or sensitive clipboard contents into ordinary project memory. Redact secrets before indexing.',
      classification: 'VERIFIED',
      sourceModel: 'Gemini 3.5 Flash-Lite',
      deviceAssociation: 'HPAIO / Web Enclave',
      versionIdentifier: 'v1.0',
      contentHash: 'b2c3d4e5f6a17890abcdef1234567890',
      processingStatus: 'reconciled',
      tags: ['security', 'dlp', 'scrubbing'],
      createdAt: now,
      updatedAt: now,
    },
  ];
}
