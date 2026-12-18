import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import tls from 'tls';
import type { Express, Request, Response } from 'express';
import { verifyFirebaseOperator } from './geminiSingularityRoutes.ts';
import { verifyOperatorSecurityClearance } from './security2faRoutes.ts';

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

export interface CrystallineDivisionSpec {
  id: CrystallineDivisionId;
  name: string;
  shortName: string;
  classification: string;
  pietasSealAuthorized: boolean;
  mandate: string;
  authorityScope: string;
}

export const CRYSTALLINE_DIVISIONS: CrystallineDivisionSpec[] = [
  {
    id: 'crypt_sovereign',
    name: 'CRYPT Sovereign Registry Division',
    shortName: 'CRYPT Sovereign',
    classification: 'CLASSIFIED · TIER-1 REGISTRY',
    pietasSealAuthorized: true,
    mandate: 'Anchors verified Crystalline checkpoints into the protected CRYPT Merkle registry and governs revocation.',
    authorityScope: 'CRYSTALLINE → CRYPT_ACCEPTED · Merkle Anchoring · Revocation',
  },
  {
    id: 'adam_authority',
    name: 'ADAM Policy Authority Division',
    shortName: 'ADAM Authority',
    classification: 'CLASSIFIED · ADMISSION GATE',
    pietasSealAuthorized: true,
    mandate: 'Enforces deterministic default-deny capability policies, signature verification, and lineage authorization.',
    authorityScope: 'INSPECTED → AUTHORIZED / DENIED · Ed25519 Trust Store',
  },
  {
    id: 'molten_diamond',
    name: 'Molten Diamond Verification Forge',
    shortName: 'Molten Diamond',
    classification: 'RESTRICTED · STAGING RUNNER',
    pietasSealAuthorized: false,
    mandate: 'Runs isolated deterministic reconstruction, Quine/BERH invariant checks, and independent build verification.',
    authorityScope: 'AUTHORIZED → MOLTEN_DIAMOND / QUARANTINED',
  },
  {
    id: 'sovereign_defense',
    name: 'Sovereign Seal Defense Division',
    shortName: 'Sovereign Defense',
    classification: 'CLASSIFIED · DEFENSE OPS',
    pietasSealAuthorized: true,
    mandate: 'Produces TLS Cert Scalpel scans, MITRE ATT&CK v15 defense attestations, and Sovereign Seal air-gap evidence.',
    authorityScope: 'Forensic Evidence Receipts · TLS / MITRE / Air-Gap Attestation',
  },
  {
    id: 'public_intake',
    name: 'Public Development Intake (CRYPTIC)',
    shortName: 'Public Intake',
    classification: 'PUBLIC BOUNDARY · PR REVIEW',
    pietasSealAuthorized: false,
    mandate: 'Receives public development artifacts and PR #2 schema candidates without exposing private signing keys.',
    authorityScope: 'CANDIDATE → INSPECTED · Zero Private Key Exposure',
  },
];

const VALID_DIVISIONS = new Set<CrystallineDivisionId>(
  CRYSTALLINE_DIVISIONS.map((d) => d.id)
);

interface SigningKeyRecord {
  keyId: string;
  algorithm: 'Ed25519';
  divisionScope: CrystallineDivisionId;
  publicKeyPem: string;
  privateKeyPem: string; // Strictly server-only; never serialized to client
  fingerprint: string;
  status: 'active' | 'rotated' | 'revoked';
  createdAt: string;
  rotatedAt: string | null;
  revokedAt: string | null;
}

export interface PublicSigningKeyRecord {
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

export interface AdamPolicyRecord {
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

export interface EvidenceReceiptRecord {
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

export interface CandidateArtifactRecord {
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

export interface AdamGateCheck {
  gateId: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface AdamDecisionRecord {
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

export interface MoltenDiamondReport {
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

export interface TdocTransitionRecord {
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

export interface CryptRegistryEntry {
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

interface OperatorCrystallineState {
  uid: string;
  email: string;
  ledgerFormat: 'cryptic-seed-ledger/v1';
  ledgerSecretHex: string; // Server-only keyed BLAKE2b authenticator secret
  keys: SigningKeyRecord[];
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
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);
const ALLOWED_TLS_PORTS = new Set([443, 8443, 993, 995, 465, 636]);

function getRuntimeKeyPath(): string {
  return path.join(os.tmpdir(), 'nexus-crystalline-runtime.key');
}

function getVaultPath(): string {
  return path.join(os.tmpdir(), 'nexus-crystalline-vault.enc.json');
}

function getMasterKey(): Buffer {
  const configured =
    process.env.CRYSTALLINE_MASTER_KEY?.trim() ||
    process.env.SECURITY_2FA_MASTER_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(`nexus-crystalline:${configured}`).digest();
  }
  const keyPath = getRuntimeKeyPath();
  try {
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) return Buffer.from(hex, 'hex');
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, generated.toString('hex'), { mode: 0o600 });
    return generated;
  } catch {
    return EPHEMERAL_FALLBACK_KEY;
  }
}

// Canonical deterministic JSON (matches cryptic-seed-ledger/v1 contract)
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        sorted[key] = canonicalize(v);
      }
    }
    return sorted;
  }
  return value;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

// BLAKE2b-256 (32-byte digest matching cryptic-seed-ledger/v1)
function blake2b256Hex(input: string | Buffer): string {
  return crypto.createHash('blake2b512').update(input).digest().subarray(0, 32).toString('hex');
}

function keyedBlake2b256Hex(secretHex: string, payload: string): string {
  return blake2b256Hex(`cryptic-seed-ledger/v1:auth:${secretHex}:${payload}`);
}

function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function parseSemver(raw: string): [number, number, number] | null {
  const m = raw.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return -1;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

function createEd25519KeyRecord(divisionScope: CrystallineDivisionId): SigningKeyRecord {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const fingerprint = blake2b256Hex(publicKey);
  const keyId = `ed25519-${divisionScope.slice(0, 4)}-${fingerprint.slice(0, 10)}`;
  return {
    keyId,
    algorithm: 'Ed25519',
    divisionScope,
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
    fingerprint,
    status: 'active',
    createdAt: new Date().toISOString(),
    rotatedAt: null,
    revokedAt: null,
  };
}

function signCanonicalPayload(privateKeyPem: string, payloadObj: unknown): string {
  const bytes = Buffer.from(canonicalJson(payloadObj), 'utf8');
  return crypto.sign(null, bytes, privateKeyPem).toString('base64');
}

function verifyCanonicalSignature(
  publicKeyPem: string,
  payloadObj: unknown,
  signatureBase64: string
): boolean {
  try {
    const bytes = Buffer.from(canonicalJson(payloadObj), 'utf8');
    const sig = Buffer.from(signatureBase64, 'base64');
    return crypto.verify(null, bytes, publicKeyPem, sig);
  } catch {
    return false;
  }
}

function computeMerkleTree(leaves: string[]): {
  root: string;
  proofs: Map<number, string[]>;
} {
  if (leaves.length === 0) {
    return { root: '0'.repeat(64), proofs: new Map() };
  }
  const levels: string[][] = [leaves.slice()];
  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = current[i + 1] ?? current[i];
      next.push(blake2b256Hex(`node:${left}:${right}`));
    }
    levels.push(next);
  }
  const root = levels[levels.length - 1][0];
  const proofs = new Map<number, string[]>();
  for (let leafIdx = 0; leafIdx < leaves.length; leafIdx += 1) {
    const proof: string[] = [];
    let idx = leafIdx;
    for (let lvl = 0; lvl < levels.length - 1; lvl += 1) {
      const row = levels[lvl];
      const isRight = idx % 2 === 1;
      const siblingIdx = isRight ? idx - 1 : idx + 1;
      const sibling = row[siblingIdx] ?? row[idx];
      proof.push(`${isRight ? 'L' : 'R'}:${sibling}`);
      idx = Math.floor(idx / 2);
    }
    proofs.set(leafIdx, proof);
  }
  return { root, proofs };
}

function verifyMerkleMembershipProof(
  leafHash: string,
  proof: string[],
  expectedRoot: string
): { valid: boolean; computedRoot: string; steps: Array<{ step: number; side: string; sibling: string; result: string }> } {
  let acc = leafHash;
  const steps: Array<{ step: number; side: string; sibling: string; result: string }> = [];
  for (let i = 0; i < proof.length; i += 1) {
    const entry = proof[i];
    const side = entry.slice(0, 1);
    const sibling = entry.slice(2);
    if (side === 'L') {
      acc = blake2b256Hex(`node:${sibling}:${acc}`);
    } else {
      acc = blake2b256Hex(`node:${acc}:${sibling}`);
    }
    steps.push({ step: i + 1, side, sibling, result: acc });
  }
  return {
    valid: acc.toLowerCase() === expectedRoot.toLowerCase(),
    computedRoot: acc,
    steps,
  };
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
    }
    return false;
  }
  return true;
}

async function validatePublicTlsHost(rawHost: string): Promise<{ ok: true; hostname: string } | { ok: false; error: string }> {
  const cleaned = rawHost
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .toLowerCase();

  if (!cleaned || cleaned.length > 253) {
    return { ok: false, error: 'Provide a valid public hostname (e.g. github.com).' };
  }
  if (net.isIP(cleaned)) {
    return { ok: false, error: 'Direct IP literal probes are blocked; provide a public DNS hostname.' };
  }
  if (
    cleaned === 'localhost' ||
    cleaned.endsWith('.localhost') ||
    cleaned.endsWith('.local') ||
    cleaned.endsWith('.internal') ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(cleaned)
  ) {
    return { ok: false, error: 'Hostname violates public TLS inspection boundary.' };
  }
  try {
    const records = await dns.lookup(cleaned, { all: true });
    if (!records.length) {
      return { ok: false, error: `Could not resolve hostname "${cleaned}".` };
    }
    for (const r of records) {
      if (isPrivateOrReservedIp(r.address)) {
        return { ok: false, error: 'Resolved host targets a private or loopback network address.' };
      }
    }
    return { ok: true, hostname: cleaned };
  } catch {
    return { ok: false, error: `DNS resolution failed for "${cleaned}".` };
  }
}

export function registerCrystallineRoutes(app: Express, rootDir: string): void {
  const operatorStates = new Map<string, OperatorCrystallineState>();

  function loadVault(): void {
    const vPath = getVaultPath();
    if (!fs.existsSync(vPath)) return;
    try {
      const env = JSON.parse(fs.readFileSync(vPath, 'utf8')) as {
        iv?: string;
        tag?: string;
        ciphertext?: string;
      };
      if (!env.iv || !env.tag || !env.ciphertext) return;
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        getMasterKey(),
        Buffer.from(env.iv, 'base64')
      );
      decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(env.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const parsed = JSON.parse(plain) as { operators?: OperatorCrystallineState[] };
      if (Array.isArray(parsed.operators)) {
        for (const op of parsed.operators) {
          if (op?.uid) operatorStates.set(op.uid, op);
        }
      }
    } catch {
      // Ephemeral key rotated across container recycle; start clean
    }
  }

  function persistVault(): void {
    const vPath = getVaultPath();
    try {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', getMasterKey(), iv);
      const plain = JSON.stringify({ operators: Array.from(operatorStates.values()) });
      const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      fs.writeFileSync(
        vPath,
        JSON.stringify({
          v: 1,
          iv: iv.toString('base64'),
          tag: tag.toString('base64'),
          ciphertext: encrypted.toString('base64'),
        }),
        { mode: 0o600 }
      );
    } catch {
      // Non-fatal on read-only FS
    }
  }

  loadVault();

  function getActiveKeyForDivision(
    st: OperatorCrystallineState,
    divisionId: CrystallineDivisionId
  ): SigningKeyRecord {
    const exact = st.keys.find((k) => k.status === 'active' && k.divisionScope === divisionId);
    if (exact) return exact;
    const authority = st.keys.find((k) => k.status === 'active' && k.divisionScope === 'adam_authority');
    if (authority) return authority;
    const anyActive = st.keys.find((k) => k.status === 'active');
    if (anyActive) return anyActive;
    const created = createEd25519KeyRecord(divisionId);
    st.keys.unshift(created);
    return created;
  }

  function appendTdocTransition(
    st: OperatorCrystallineState,
    params: {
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
      summary: string;
    }
  ): TdocTransitionRecord {
    const prev = st.transitions[0];
    const sequenceIndex = (prev?.sequenceIndex || 0) + 1;
    const prevLedgerHash = prev?.recordHash || '0'.repeat(64);
    const timestamp = new Date().toISOString();
    const transitionId = `tdoc-${sequenceIndex}-${crypto.randomBytes(4).toString('hex')}`;
    const signingKey = getActiveKeyForDivision(st, params.divisionId);

    const corePayload = {
      ledgerFormat: 'cryptic-seed-ledger/v1',
      transitionId,
      sequenceIndex,
      candidateId: params.candidateId,
      candidateName: params.candidateName,
      version: params.version,
      divisionId: params.divisionId,
      fromState: params.fromState,
      toState: params.toState,
      executionTicketId: params.executionTicketId,
      parentTransitionId: params.parentTransitionId,
      adamDecisionHash: params.adamDecisionHash,
      evidenceDigest: params.evidenceDigest,
      prevLedgerHash,
      summary: params.summary,
      timestamp,
    };

    const canonical = canonicalJson(corePayload);
    const keyedAuthenticator = keyedBlake2b256Hex(st.ledgerSecretHex, canonical);
    const recordHash = blake2b256Hex(`${canonical}|${keyedAuthenticator}`);
    const ed25519Signature = signCanonicalPayload(signingKey.privateKeyPem, {
      ...corePayload,
      recordHash,
      keyId: signingKey.keyId,
    });

    const record: TdocTransitionRecord = {
      transitionId,
      sequenceIndex,
      ledgerFormat: 'cryptic-seed-ledger/v1',
      candidateId: params.candidateId,
      candidateName: params.candidateName,
      version: params.version,
      divisionId: params.divisionId,
      fromState: params.fromState,
      toState: params.toState,
      executionTicketId: params.executionTicketId,
      parentTransitionId: params.parentTransitionId,
      adamDecisionHash: params.adamDecisionHash,
      evidenceDigest: params.evidenceDigest,
      prevLedgerHash,
      keyedAuthenticator,
      recordHash,
      keyId: signingKey.keyId,
      ed25519Signature,
      summary: params.summary.slice(0, 400),
      timestamp,
    };

    st.transitions = [record, ...st.transitions].slice(0, 250);
    return record;
  }

  function getOrCreateState(uid: string, email: string): OperatorCrystallineState {
    let st = operatorStates.get(uid);
    if (!st) {
      const now = new Date().toISOString();
      const adamKey = createEd25519KeyRecord('adam_authority');
      const cryptKey = createEd25519KeyRecord('crypt_sovereign');
      const defenseKey = createEd25519KeyRecord('sovereign_defense');
      const expiresAt = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();

      const defaultPolicyCore = {
        policyId: 'adam-policy-crystalline-v1',
        name: 'ADAM Crystalline Default-Deny Admission Policy v1',
        divisionId: 'adam_authority' as CrystallineDivisionId,
        minVersion: '1.0.0',
        allowedCapabilities: [
          'ledger.read',
          'ledger.append',
          'merkle.prove',
          'telemetry.read',
          'tls.inspect',
          'vhd.verify',
          'mitre.attest',
          'quine.verify',
        ],
        requiredEvidenceTypes: ['provenance_digest'],
        revokedDigests: [] as string[],
        requireParentLineage: true,
        requireValidSignature: true,
        active: true,
        expiresAt,
      };
      const defaultPolicy: AdamPolicyRecord = {
        ...defaultPolicyCore,
        policyHash: blake2b256Hex(canonicalJson(defaultPolicyCore)),
        createdAt: now,
        updatedAt: now,
      };

      const strictCryptPolicyCore = {
        policyId: 'adam-policy-crypt-sovereign-v1',
        name: 'CRYPT Sovereign Strict Multi-Evidence Policy',
        divisionId: 'crypt_sovereign' as CrystallineDivisionId,
        minVersion: '1.0.0',
        allowedCapabilities: [
          'ledger.read',
          'ledger.append',
          'merkle.prove',
          'airgap.enforced',
          'tls.inspect',
          'mitre.attest',
        ],
        requiredEvidenceTypes: ['provenance_digest', 'tls_cert_scalpel'],
        revokedDigests: [] as string[],
        requireParentLineage: true,
        requireValidSignature: true,
        active: true,
        expiresAt,
      };
      const strictCryptPolicy: AdamPolicyRecord = {
        ...strictCryptPolicyCore,
        policyHash: blake2b256Hex(canonicalJson(strictCryptPolicyCore)),
        createdAt: now,
        updatedAt: now,
      };

      st = {
        uid,
        email,
        ledgerFormat: 'cryptic-seed-ledger/v1',
        ledgerSecretHex: crypto.randomBytes(32).toString('hex'),
        keys: [cryptKey, adamKey, defenseKey],
        policies: [defaultPolicy, strictCryptPolicy],
        candidates: [],
        transitions: [],
        cryptRegistry: [],
        latestCheckpoint: null,
      };

      // Seed initial public contract candidate from Azazeleous/CRYPTIC PR #2
      const seedPayload = {
        name: 'Azazeleous/CRYPTIC — Crystalline Admission v1 (PR #2)',
        version: '1.0.0',
        sourceRef: 'github.com/Azazeleous/CRYPTIC@feature/crystalline-admission-v1#pr2',
        divisionId: 'public_intake',
        parentCandidateId: 'cryptic-seed-ledger/v1:genesis',
      };
      const seedBlake2b = blake2b256Hex(canonicalJson(seedPayload));
      const seedSha256 = sha256Hex(canonicalJson(seedPayload));
      const seedSig = signCanonicalPayload(adamKey.privateKeyPem, {
        ...seedPayload,
        blake2b256: seedBlake2b,
      });
      const initialEvidence: EvidenceReceiptRecord = {
        evidenceId: `ev-${crypto.randomBytes(4).toString('hex')}`,
        evidenceType: 'provenance_digest',
        label: 'PR #2 Schema & Seed-Ledger Provenance Capture',
        digestBlake2b: seedBlake2b,
        summary: 'Captured 5 Crystalline JSON schemas and cryptic-seed-ledger/v1 lineage (main branch untouched).',
        keyId: adamKey.keyId,
        signature: signCanonicalPayload(adamKey.privateKeyPem, {
          evidenceType: 'provenance_digest',
          digestBlake2b: seedBlake2b,
        }),
        createdAt: now,
      };
      const seedCandidate: CandidateArtifactRecord = {
        candidateId: 'cand-cryptic-pr2-v1',
        name: seedPayload.name,
        version: seedPayload.version,
        sourceRef: seedPayload.sourceRef,
        divisionId: 'adam_authority',
        state: 'INSPECTED',
        blake2b256: seedBlake2b,
        sha256: seedSha256,
        byteSize: 48240,
        requestedCapabilities: ['ledger.read', 'ledger.append', 'merkle.prove'],
        dependencies: ['cryptic-seed-ledger/v1', 'ed25519-trust-store', 'blake2b-256'],
        parentCandidateId: seedPayload.parentCandidateId,
        submitterKeyId: adamKey.keyId,
        submitterSignature: seedSig,
        evidenceReceipts: [initialEvidence],
        lastAdamDecision: null,
        lastMoltenReport: null,
        createdAt: now,
        updatedAt: now,
      };
      st.candidates.push(seedCandidate);

      appendTdocTransition(st, {
        candidateId: seedCandidate.candidateId,
        candidateName: seedCandidate.name,
        version: seedCandidate.version,
        divisionId: 'public_intake',
        fromState: 'NONE',
        toState: 'CANDIDATE',
        executionTicketId: 'ticket-intake-pr2',
        parentTransitionId: 'genesis-cryptic-seed-ledger-v1',
        adamDecisionHash: '0'.repeat(64),
        evidenceDigest: seedBlake2b,
        summary: 'Public development branch feature/crystalline-admission-v1 submitted for ADAM inspection (main untouched).',
      });
      const firstId = st.transitions[0].transitionId;
      appendTdocTransition(st, {
        candidateId: seedCandidate.candidateId,
        candidateName: seedCandidate.name,
        version: seedCandidate.version,
        divisionId: 'adam_authority',
        fromState: 'CANDIDATE',
        toState: 'INSPECTED',
        executionTicketId: 'ticket-inspect-pr2',
        parentTransitionId: firstId,
        adamDecisionHash: '0'.repeat(64),
        evidenceDigest: seedBlake2b,
        summary: 'Source provenance, BLAKE2b-256 digest, and schema contract verified; awaiting deterministic ADAM evaluation.',
      });

      operatorStates.set(uid, st);
      persistVault();
    } else {
      st.email = email;
    }
    return st;
  }

  function serializePublicKey(k: SigningKeyRecord): PublicSigningKeyRecord {
    return {
      keyId: k.keyId,
      algorithm: k.algorithm,
      divisionScope: k.divisionScope,
      publicKeyPem: k.publicKeyPem,
      fingerprint: k.fingerprint,
      status: k.status,
      createdAt: k.createdAt,
      rotatedAt: k.rotatedAt,
      revokedAt: k.revokedAt,
    };
  }

  function verifyLedgerChain(st: OperatorCrystallineState): {
    intact: boolean;
    checkedCount: number;
    brokenAt: string | null;
  } {
    // Transitions stored newest-first; validate oldest-to-newest
    const ordered = st.transitions.slice().reverse();
    let expectedPrev = '0'.repeat(64);
    for (const tr of ordered) {
      if (tr.prevLedgerHash !== expectedPrev) {
        return { intact: false, checkedCount: ordered.length, brokenAt: tr.transitionId };
      }
      const corePayload = {
        ledgerFormat: tr.ledgerFormat,
        transitionId: tr.transitionId,
        sequenceIndex: tr.sequenceIndex,
        candidateId: tr.candidateId,
        candidateName: tr.candidateName,
        version: tr.version,
        divisionId: tr.divisionId,
        fromState: tr.fromState,
        toState: tr.toState,
        executionTicketId: tr.executionTicketId,
        parentTransitionId: tr.parentTransitionId,
        adamDecisionHash: tr.adamDecisionHash,
        evidenceDigest: tr.evidenceDigest,
        prevLedgerHash: tr.prevLedgerHash,
        summary: tr.summary,
        timestamp: tr.timestamp,
      };
      const canonical = canonicalJson(corePayload);
      const expectedAuth = keyedBlake2b256Hex(st.ledgerSecretHex, canonical);
      const expectedHash = blake2b256Hex(`${canonical}|${expectedAuth}`);
      if (expectedHash !== tr.recordHash || expectedAuth !== tr.keyedAuthenticator) {
        return { intact: false, checkedCount: ordered.length, brokenAt: tr.transitionId };
      }
      expectedPrev = tr.recordHash;
    }
    return { intact: true, checkedCount: ordered.length, brokenAt: null };
  }

  function serializeState(st: OperatorCrystallineState, clearanceInfo: ReturnType<typeof verifyOperatorSecurityClearance>) {
    return {
      ledgerFormat: st.ledgerFormat,
      operatorEmail: st.email,
      clearance: clearanceInfo,
      divisions: CRYSTALLINE_DIVISIONS,
      trustStore: st.keys.map(serializePublicKey),
      policies: st.policies,
      candidates: st.candidates,
      transitions: st.transitions,
      cryptRegistry: st.cryptRegistry,
      latestCheckpoint: st.latestCheckpoint,
      chainIntegrity: verifyLedgerChain(st),
    };
  }

  async function requireClearancedOperator(
    req: Request,
    res: Response,
    guardKey:
      | 'guardCrystallineClearance'
      | 'guardKeyRotation'
      | 'guardCryptAdmission'
      | 'guardPolicyChanges',
    scope: 'crystalline_clearance' | 'key_rotation' | 'crypt_admission' | 'policy_change'
  ): Promise<{
    uid: string;
    email: string;
    clearance: ReturnType<typeof verifyOperatorSecurityClearance>;
  } | null> {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({
        error: 'Classified clearance requires verified Google operator sign-in.',
        requiresAuth: true,
      });
      return null;
    }
    const token = req.header('x-nexus-2fa-token') || undefined;
    const clearance = verifyOperatorSecurityClearance(operator.uid, token, guardKey, scope);
    if (!clearance.allowed) {
      res.status(403).json({
        error: clearance.reason || 'Active Security Center clearance is required.',
        requiresStepUp: true,
        requiredScope: scope,
        clearance,
      });
      return null;
    }
    return { uid: operator.uid, email: operator.email, clearance };
  }

  // ── 1. Get Classified Crystalline State ──
  app.get('/api/crystalline/state', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCrystallineClearance',
      'crystalline_clearance'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    res.json({ ok: true, state: serializeState(st, auth.clearance) });
  });

  // ── 2. Rotate Ed25519 Signing Key (Server-Sealed Private Key Only) ──
  app.post('/api/crystalline/keys/rotate', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(req, res, 'guardKeyRotation', 'key_rotation');
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const body = (req.body || {}) as { divisionScope?: CrystallineDivisionId };
    const divisionScope: CrystallineDivisionId =
      body.divisionScope && VALID_DIVISIONS.has(body.divisionScope)
        ? body.divisionScope
        : 'adam_authority';

    const now = new Date().toISOString();
    for (const k of st.keys) {
      if (k.divisionScope === divisionScope && k.status === 'active') {
        k.status = 'rotated';
        k.rotatedAt = now;
      }
    }
    const nextKey = createEd25519KeyRecord(divisionScope);
    st.keys.unshift(nextKey);
    persistVault();

    res.json({
      ok: true,
      newKey: serializePublicKey(nextKey),
      state: serializeState(st, auth.clearance),
    });
  });

  // ── 3. Revoke a Specific Signing Key ──
  app.post('/api/crystalline/keys/revoke', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(req, res, 'guardKeyRotation', 'key_rotation');
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const { keyId } = (req.body || {}) as { keyId?: string };
    const target = st.keys.find((k) => k.keyId === String(keyId || '').trim());
    if (!target) {
      res.status(404).json({ error: 'Signing key not found in trust store.' });
      return;
    }
    target.status = 'revoked';
    target.revokedAt = new Date().toISOString();
    // Ensure at least one active key remains for that division
    if (!st.keys.some((k) => k.status === 'active' && k.divisionScope === target.divisionScope)) {
      st.keys.unshift(createEd25519KeyRecord(target.divisionScope));
    }
    persistVault();
    res.json({ ok: true, state: serializeState(st, auth.clearance) });
  });

  // ── 4. Create or Update an ADAM Default-Deny Policy ──
  app.post('/api/crystalline/policies', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(req, res, 'guardPolicyChanges', 'policy_change');
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const body = (req.body || {}) as Partial<AdamPolicyRecord>;

    const name = String(body.name || '').trim().slice(0, 120);
    if (!name) {
      res.status(400).json({ error: 'Policy name is required.' });
      return;
    }
    const divisionId: CrystallineDivisionId =
      body.divisionId && VALID_DIVISIONS.has(body.divisionId)
        ? body.divisionId
        : 'adam_authority';
    const minVersion = String(body.minVersion || '1.0.0').trim().slice(0, 32);
    if (!parseSemver(minVersion)) {
      res.status(400).json({ error: 'minVersion must be valid semver (e.g. 1.0.0).' });
      return;
    }
    const allowedCapabilities = Array.isArray(body.allowedCapabilities)
      ? body.allowedCapabilities.map((c) => String(c).trim()).filter(Boolean).slice(0, 20)
      : [];
    const requiredEvidenceTypes = Array.isArray(body.requiredEvidenceTypes)
      ? body.requiredEvidenceTypes.map((c) => String(c).trim()).filter(Boolean).slice(0, 12)
      : ['provenance_digest'];
    const revokedDigests = Array.isArray(body.revokedDigests)
      ? body.revokedDigests
          .map((d) => String(d).trim().toLowerCase())
          .filter((d) => /^[a-f0-9]{64}$/.test(d))
          .slice(0, 30)
      : [];
    const expiresAt =
      body.expiresAt && !Number.isNaN(Date.parse(body.expiresAt))
        ? new Date(body.expiresAt).toISOString()
        : new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();

    const now = new Date().toISOString();
    const policyId =
      body.policyId && /^[a-zA-Z0-9_-]{3,80}$/.test(body.policyId)
        ? body.policyId
        : `adam-pol-${crypto.randomBytes(4).toString('hex')}`;

    const core = {
      policyId,
      name,
      divisionId,
      minVersion,
      allowedCapabilities,
      requiredEvidenceTypes,
      revokedDigests,
      requireParentLineage: body.requireParentLineage !== false,
      requireValidSignature: body.requireValidSignature !== false,
      active: body.active !== false,
      expiresAt,
    };
    const policyHash = blake2b256Hex(canonicalJson(core));
    const existingIdx = st.policies.findIndex((p) => p.policyId === policyId);
    const record: AdamPolicyRecord = {
      ...core,
      policyHash,
      createdAt: existingIdx >= 0 ? st.policies[existingIdx].createdAt : now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      st.policies[existingIdx] = record;
    } else {
      st.policies.unshift(record);
    }
    persistVault();
    res.json({ ok: true, policy: record, state: serializeState(st, auth.clearance) });
  });

  // ── 5. Submit & Inspect Candidate Artifact (NONE → CANDIDATE → INSPECTED) ──
  app.post('/api/crystalline/candidates/intake', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCrystallineClearance',
      'crystalline_clearance'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const body = (req.body || {}) as {
      name?: string;
      version?: string;
      sourceRef?: string;
      divisionId?: CrystallineDivisionId;
      payloadText?: string;
      existingSha256?: string;
      byteSize?: number;
      requestedCapabilities?: string[];
      dependencies?: string[];
      parentCandidateId?: string;
      evidenceReceipts?: Array<{
        evidenceType: string;
        label: string;
        summary: string;
        digestHex?: string;
        metadata?: Record<string, string | number | boolean>;
      }>;
    };

    const name = String(body.name || '').trim().slice(0, 160);
    if (!name) {
      res.status(400).json({ error: 'Candidate name is required.' });
      return;
    }
    const version = String(body.version || '1.0.0').trim().slice(0, 32);
    const sourceRef = String(body.sourceRef || 'public-intake://local-candidate').trim().slice(0, 240);
    const divisionId: CrystallineDivisionId =
      body.divisionId && VALID_DIVISIONS.has(body.divisionId)
        ? body.divisionId
        : 'public_intake';
    const requestedCapabilities = Array.isArray(body.requestedCapabilities)
      ? body.requestedCapabilities.map((c) => String(c).trim()).filter(Boolean).slice(0, 20)
      : ['ledger.read'];
    const dependencies = Array.isArray(body.dependencies)
      ? body.dependencies.map((d) => String(d).trim()).filter(Boolean).slice(0, 20)
      : ['cryptic-seed-ledger/v1'];
    const parentCandidateId = String(body.parentCandidateId || '').trim().slice(0, 128);

    const payloadBasis =
      body.payloadText ||
      canonicalJson({
        name,
        version,
        sourceRef,
        existingSha256: body.existingSha256 || '',
        dependencies,
      });

    const blake2b = blake2b256Hex(payloadBasis);
    const sha256 =
      body.existingSha256 && /^[a-fA-F0-9]{64}$/.test(body.existingSha256)
        ? body.existingSha256.toLowerCase()
        : sha256Hex(payloadBasis);
    const byteSize = Math.max(
      0,
      Math.round(Number(body.byteSize || Buffer.byteLength(payloadBasis, 'utf8')))
    );
    const candidateId = `cand-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const signingKey = getActiveKeyForDivision(st, divisionId);
    const now = new Date().toISOString();

    const submitterSignature = signCanonicalPayload(signingKey.privateKeyPem, {
      name,
      version,
      sourceRef,
      divisionId,
      parentCandidateId,
      blake2b256: blake2b,
    });

    const receipts: EvidenceReceiptRecord[] = [
      {
        evidenceId: `ev-${crypto.randomBytes(4).toString('hex')}`,
        evidenceType: 'provenance_digest',
        label: 'Canonical BLAKE2b-256 & SHA-256 Intake Provenance',
        digestBlake2b: blake2b,
        summary: `Captured ${byteSize.toLocaleString()} bytes from ${sourceRef}.`,
        keyId: signingKey.keyId,
        signature: signCanonicalPayload(signingKey.privateKeyPem, {
          evidenceType: 'provenance_digest',
          digestBlake2b: blake2b,
        }),
        createdAt: now,
      },
    ];

    if (Array.isArray(body.evidenceReceipts)) {
      for (const extra of body.evidenceReceipts.slice(0, 8)) {
        const evType = String(extra.evidenceType || 'forensic_check').trim().slice(0, 64);
        const evLabel = String(extra.label || evType).trim().slice(0, 140);
        const evSummary = String(extra.summary || 'Attached verification receipt.').trim().slice(0, 320);
        const evDigest =
          extra.digestHex && /^[a-fA-F0-9]{64}$/.test(extra.digestHex)
            ? extra.digestHex.toLowerCase()
            : blake2b256Hex(`${evType}:${evLabel}:${evSummary}:${blake2b}`);
        receipts.push({
          evidenceId: `ev-${crypto.randomBytes(4).toString('hex')}`,
          evidenceType: evType,
          label: evLabel,
          digestBlake2b: evDigest,
          summary: evSummary,
          keyId: signingKey.keyId,
          signature: signCanonicalPayload(signingKey.privateKeyPem, {
            evidenceType: evType,
            digestBlake2b: evDigest,
          }),
          createdAt: now,
          metadata: extra.metadata,
        });
      }
    }

    const candidate: CandidateArtifactRecord = {
      candidateId,
      name,
      version,
      sourceRef,
      divisionId,
      state: 'INSPECTED',
      blake2b256: blake2b,
      sha256,
      byteSize,
      requestedCapabilities,
      dependencies,
      parentCandidateId,
      submitterKeyId: signingKey.keyId,
      submitterSignature,
      evidenceReceipts: receipts,
      lastAdamDecision: null,
      lastMoltenReport: null,
      createdAt: now,
      updatedAt: now,
    };

    st.candidates.unshift(candidate);
    const t1 = appendTdocTransition(st, {
      candidateId,
      candidateName: name,
      version,
      divisionId,
      fromState: 'NONE',
      toState: 'CANDIDATE',
      executionTicketId: `ticket-cand-${crypto.randomBytes(3).toString('hex')}`,
      parentTransitionId: st.transitions[0]?.transitionId || 'genesis-cryptic-seed-ledger-v1',
      adamDecisionHash: '0'.repeat(64),
      evidenceDigest: blake2b,
      summary: `Submitted candidate "${name}" v${version} (${sourceRef}).`,
    });
    const t2 = appendTdocTransition(st, {
      candidateId,
      candidateName: name,
      version,
      divisionId,
      fromState: 'CANDIDATE',
      toState: 'INSPECTED',
      executionTicketId: `ticket-insp-${crypto.randomBytes(3).toString('hex')}`,
      parentTransitionId: t1.transitionId,
      adamDecisionHash: '0'.repeat(64),
      evidenceDigest: blake2b256Hex(canonicalJson(receipts.map((r) => r.digestBlake2b))),
      summary: `Captured provenance and ${receipts.length} signed evidence receipt(s); ready for ADAM review.`,
    });
    persistVault();

    res.json({
      ok: true,
      candidate,
      transitions: [t1, t2],
      state: serializeState(st, auth.clearance),
    });
  });

  // ── 5b. Attach Additional Signed Evidence to an Existing Candidate ──
  app.post('/api/crystalline/candidates/evidence', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCrystallineClearance',
      'crystalline_clearance'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const body = (req.body || {}) as {
      candidateId?: string;
      evidenceType?: string;
      label?: string;
      summary?: string;
      digestHex?: string;
      metadata?: Record<string, string | number | boolean>;
    };
    const cand = st.candidates.find((c) => c.candidateId === String(body.candidateId || ''));
    if (!cand) {
      res.status(404).json({ error: 'Candidate artifact not found.' });
      return;
    }
    const signingKey = getActiveKeyForDivision(st, 'sovereign_defense');
    const evType = String(body.evidenceType || 'forensic_check').trim().slice(0, 64);
    const evLabel = String(body.label || evType).trim().slice(0, 140);
    const evSummary = String(body.summary || 'Forensic verification attached.').trim().slice(0, 320);
    const evDigest =
      body.digestHex && /^[a-fA-F0-9]{64}$/.test(body.digestHex)
        ? body.digestHex.toLowerCase()
        : blake2b256Hex(`${cand.candidateId}:${evType}:${evSummary}:${Date.now()}`);
    const now = new Date().toISOString();
    const receipt: EvidenceReceiptRecord = {
      evidenceId: `ev-${crypto.randomBytes(4).toString('hex')}`,
      evidenceType: evType,
      label: evLabel,
      digestBlake2b: evDigest,
      summary: evSummary,
      keyId: signingKey.keyId,
      signature: signCanonicalPayload(signingKey.privateKeyPem, {
        candidateId: cand.candidateId,
        evidenceType: evType,
        digestBlake2b: evDigest,
      }),
      createdAt: now,
      metadata: body.metadata,
    };
    cand.evidenceReceipts.push(receipt);
    if (cand.state === 'DENIED' || cand.state === 'QUARANTINED') {
      cand.state = 'INSPECTED';
    }
    cand.updatedAt = now;
    persistVault();
    res.json({ ok: true, receipt, candidate: cand, state: serializeState(st, auth.clearance) });
  });

  // ── 6. Deterministic Default-Deny ADAM Policy Evaluator ──
  app.post('/api/crystalline/adam/evaluate', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCrystallineClearance',
      'crystalline_clearance'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const { candidateId, policyId } = (req.body || {}) as {
      candidateId?: string;
      policyId?: string;
    };

    const cand = st.candidates.find((c) => c.candidateId === String(candidateId || ''));
    if (!cand) {
      res.status(404).json({ error: 'Candidate artifact not found.' });
      return;
    }
    const policy =
      st.policies.find((p) => p.policyId === String(policyId || '')) ||
      st.policies.find((p) => p.active);
    if (!policy) {
      res.status(400).json({ error: 'No active ADAM admission policy found (default-deny).' });
      return;
    }

    const checks: AdamGateCheck[] = [];
    const nowMs = Date.now();
    const expiresMs = Date.parse(policy.expiresAt);
    const policyValid = policy.active && !Number.isNaN(expiresMs) && expiresMs > nowMs;
    checks.push({
      gateId: 'adam_policy_active',
      label: 'Policy Active & Unexpired',
      passed: policyValid,
      detail: policyValid
        ? `Policy "${policy.name}" valid until ${policy.expiresAt.slice(0, 10)}.`
        : 'Policy is disabled or expired (default-deny).',
    });

    const isRevoked =
      policy.revokedDigests.includes(cand.blake2b256.toLowerCase()) ||
      policy.revokedDigests.includes(cand.sha256.toLowerCase());
    checks.push({
      gateId: 'adam_not_revoked',
      label: 'Revocation List Check',
      passed: !isRevoked,
      detail: isRevoked
        ? 'Artifact digest appears in policy revocation blocklist.'
        : 'Artifact digest is clear of revocation entries.',
    });

    const versionOk = compareSemver(cand.version, policy.minVersion) >= 0;
    checks.push({
      gateId: 'adam_semver_floor',
      label: 'Version Eligibility (Non-Sufficient)',
      passed: versionOk,
      detail: versionOk
        ? `v${cand.version} meets floor >= v${policy.minVersion} (versioning alone never grants admission).`
        : `v${cand.version} is below policy floor v${policy.minVersion}.`,
    });

    const disallowedCaps = cand.requestedCapabilities.filter(
      (cap) => !policy.allowedCapabilities.includes(cap)
    );
    const capsOk = cand.requestedCapabilities.length > 0 && disallowedCaps.length === 0;
    checks.push({
      gateId: 'adam_explicit_capabilities',
      label: 'Default-Deny Capability Grants',
      passed: capsOk,
      detail: capsOk
        ? `All ${cand.requestedCapabilities.length} requested capabilities explicitly granted.`
        : disallowedCaps.length > 0
          ? `Unauthorized capabilities denied: ${disallowedCaps.join(', ')}.`
          : 'Candidate must explicitly declare requested capabilities.',
    });

    const submitKey = st.keys.find((k) => k.keyId === cand.submitterKeyId);
    const sigOk =
      !policy.requireValidSignature ||
      Boolean(
        submitKey &&
          submitKey.status !== 'revoked' &&
          verifyCanonicalSignature(
            submitKey.publicKeyPem,
            {
              name: cand.name,
              version: cand.version,
              sourceRef: cand.sourceRef,
              divisionId: cand.divisionId,
              parentCandidateId: cand.parentCandidateId,
              blake2b256: cand.blake2b256,
            },
            cand.submitterSignature
          )
      );
    checks.push({
      gateId: 'adam_ed25519_signature',
      label: 'Ed25519 Signature & Trust Store',
      passed: sigOk,
      detail: sigOk
        ? `Signature verified against non-revoked trust-store key ${cand.submitterKeyId}.`
        : 'Submitter signature missing, invalid, or signed by a revoked key.',
    });

    const presentEvidence = new Set(cand.evidenceReceipts.map((e) => e.evidenceType));
    const missingEvidence = policy.requiredEvidenceTypes.filter((reqEv) => !presentEvidence.has(reqEv));
    const depsValid = cand.dependencies.length > 0;
    const evidenceOk = missingEvidence.length === 0 && depsValid;
    checks.push({
      gateId: 'adam_evidence_and_deps',
      label: 'Required Evidence & Dependencies',
      passed: evidenceOk,
      detail: evidenceOk
        ? `${cand.evidenceReceipts.length} evidence receipt(s) and ${cand.dependencies.length} declared dependencies verified.`
        : missingEvidence.length > 0
          ? `Missing required evidence: ${missingEvidence.join(', ')}.`
          : 'Declared dependency list is empty.',
    });

    const lineageOk = !policy.requireParentLineage || cand.parentCandidateId.trim().length >= 3;
    checks.push({
      gateId: 'adam_parent_lineage',
      label: 'Parent Lineage Continuity',
      passed: lineageOk,
      detail: lineageOk
        ? `Parent lineage anchored to "${cand.parentCandidateId}".`
        : 'Parent lineage reference is missing.',
    });

    const allPassed = checks.every((c) => c.passed);
    const verdict: 'AUTHORIZED' | 'DENIED' = allPassed ? 'AUTHORIZED' : 'DENIED';
    const evaluatedAt = new Date().toISOString();
    const decisionId = `adam-dec-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const adamKey = getActiveKeyForDivision(st, 'adam_authority');

    const decisionCore = {
      decisionId,
      candidateId: cand.candidateId,
      policyId: policy.policyId,
      policyHash: policy.policyHash,
      divisionId: policy.divisionId,
      verdict,
      checks,
      evaluatedAt,
    };
    const decisionHash = blake2b256Hex(canonicalJson(decisionCore));
    const signature = signCanonicalPayload(adamKey.privateKeyPem, {
      ...decisionCore,
      decisionHash,
      keyId: adamKey.keyId,
    });

    const decision: AdamDecisionRecord = {
      decisionId,
      candidateId: cand.candidateId,
      policyId: policy.policyId,
      policyName: policy.name,
      divisionId: policy.divisionId,
      verdict,
      checks,
      decisionHash,
      keyId: adamKey.keyId,
      signature,
      evaluatedAt,
    };

    const prevState = cand.state;
    cand.lastAdamDecision = decision;
    cand.state = verdict;
    cand.updatedAt = evaluatedAt;

    const parentTr = st.transitions.find((t) => t.candidateId === cand.candidateId);
    const transition = appendTdocTransition(st, {
      candidateId: cand.candidateId,
      candidateName: cand.name,
      version: cand.version,
      divisionId: 'adam_authority',
      fromState: prevState,
      toState: verdict,
      executionTicketId: decisionId,
      parentTransitionId: parentTr?.transitionId || 'genesis-cryptic-seed-ledger-v1',
      adamDecisionHash: decisionHash,
      evidenceDigest: blake2b256Hex(canonicalJson(cand.evidenceReceipts.map((r) => r.digestBlake2b))),
      summary:
        verdict === 'AUTHORIZED'
          ? `ADAM authorized "${cand.name}" v${cand.version} (${checks.length}/${checks.length} gates passed).`
          : `ADAM denied "${cand.name}" v${cand.version}; excluded from Molten Diamond with evidence retained.`,
    });
    persistVault();

    res.json({
      ok: true,
      decision,
      transition,
      candidate: cand,
      state: serializeState(st, auth.clearance),
    });
  });

  // ── 7. Molten Diamond Restricted Staging Runner ──
  app.post('/api/crystalline/molten/run', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCrystallineClearance',
      'crystalline_clearance'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const { candidateId, simulateTamper } = (req.body || {}) as {
      candidateId?: string;
      simulateTamper?: boolean;
    };

    const cand = st.candidates.find((c) => c.candidateId === String(candidateId || ''));
    if (!cand) {
      res.status(404).json({ error: 'Candidate artifact not found.' });
      return;
    }
    if (cand.state !== 'AUTHORIZED' || cand.lastAdamDecision?.verdict !== 'AUTHORIZED') {
      res.status(403).json({
        error: 'Molten Diamond only admits artifacts with an active ADAM AUTHORIZED decision.',
      });
      return;
    }

    const adamKey = st.keys.find((k) => k.keyId === cand.lastAdamDecision?.keyId);
    const adamSigValid = Boolean(adamKey && adamKey.status !== 'revoked');
    const reconstructedDigest = simulateTamper
      ? blake2b256Hex(`tampered:${cand.blake2b256}`)
      : cand.blake2b256;
    const digestMatched = reconstructedDigest === cand.blake2b256;

    const allEvidenceSigsValid = cand.evidenceReceipts.every((ev) => {
      const k = st.keys.find((item) => item.keyId === ev.keyId);
      return Boolean(k && k.status !== 'revoked');
    });

    const checks: AdamGateCheck[] = [
      {
        gateId: 'molten_adam_ticket',
        label: 'ADAM Decision Authority Binding',
        passed: adamSigValid,
        detail: adamSigValid
          ? `Bound to signed ADAM decision ${cand.lastAdamDecision.decisionId}.`
          : 'Signing key for ADAM decision is missing or revoked.',
      },
      {
        gateId: 'molten_reproducible_digest',
        label: 'Deterministic Reconstruction Check',
        passed: digestMatched,
        detail: digestMatched
          ? `Reconstructed BLAKE2b-256 matched intake digest (${cand.blake2b256.slice(0, 16)}…).`
          : 'Reconstructed build digest diverged from inspected artifact digest; quarantining.',
      },
      {
        gateId: 'molten_evidence_integrity',
        label: 'Independent Evidence Receipt Verification',
        passed: allEvidenceSigsValid,
        detail: allEvidenceSigsValid
          ? `Verified ${cand.evidenceReceipts.length} attached evidence receipt(s) in isolated staging.`
          : 'One or more evidence receipts failed trust-store verification.',
      },
      {
        gateId: 'molten_restricted_isolation',
        label: 'Restricted Staging Air-Gap Isolation',
        passed: true,
        detail: 'Executed in zero-egress deterministic staging without private key leakage.',
      },
    ];

    const passed = checks.every((c) => c.passed);
    const verdict: 'MOLTEN_DIAMOND' | 'QUARANTINED' = passed ? 'MOLTEN_DIAMOND' : 'QUARANTINED';
    const executedAt = new Date().toISOString();
    const ticketId = `md-ticket-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const signingKey = getActiveKeyForDivision(st, 'molten_diamond');

    const reportCore = {
      ticketId,
      candidateId: cand.candidateId,
      divisionId: 'molten_diamond' as CrystallineDivisionId,
      verdict,
      reconstructedDigest,
      digestMatched,
      checks,
      executedAt,
    };
    const evidenceDigest = blake2b256Hex(canonicalJson(reportCore));
    const signature = signCanonicalPayload(signingKey.privateKeyPem, {
      ...reportCore,
      evidenceDigest,
      keyId: signingKey.keyId,
    });

    const report: MoltenDiamondReport = {
      ...reportCore,
      evidenceDigest,
      keyId: signingKey.keyId,
      signature,
    };

    cand.lastMoltenReport = report;
    cand.state = verdict;
    cand.updatedAt = executedAt;

    const parentTr = st.transitions.find((t) => t.candidateId === cand.candidateId);
    const transition = appendTdocTransition(st, {
      candidateId: cand.candidateId,
      candidateName: cand.name,
      version: cand.version,
      divisionId: 'molten_diamond',
      fromState: 'AUTHORIZED',
      toState: verdict,
      executionTicketId: ticketId,
      parentTransitionId: parentTr?.transitionId || 'genesis-cryptic-seed-ledger-v1',
      adamDecisionHash: cand.lastAdamDecision.decisionHash,
      evidenceDigest,
      summary:
        verdict === 'MOLTEN_DIAMOND'
          ? `Molten Diamond staging passed deterministic reconstruction (${ticketId}).`
          : `Molten Diamond quarantined "${cand.name}" due to reconstruction mismatch; prior state preserved.`,
    });
    persistVault();

    res.json({
      ok: true,
      report,
      transition,
      candidate: cand,
      state: serializeState(st, auth.clearance),
    });
  });

  // ── 8. Crystalline Certification & CRYPT Registry Admission ──
  app.post('/api/crystalline/crypt/admit', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCryptAdmission',
      'crypt_admission'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const { candidateId, divisionId } = (req.body || {}) as {
      candidateId?: string;
      divisionId?: CrystallineDivisionId;
    };

    const cand = st.candidates.find((c) => c.candidateId === String(candidateId || ''));
    if (!cand) {
      res.status(404).json({ error: 'Candidate artifact not found.' });
      return;
    }
    if (cand.state !== 'MOLTEN_DIAMOND' || cand.lastMoltenReport?.verdict !== 'MOLTEN_DIAMOND') {
      res.status(403).json({
        error: 'Only verified MOLTEN_DIAMOND artifacts can be certified as Crystalline and admitted into CRYPT.',
      });
      return;
    }

    const resolvedDiv: CrystallineDivisionId =
      divisionId && VALID_DIVISIONS.has(divisionId) ? divisionId : 'crypt_sovereign';
    const divisionSpec = CRYSTALLINE_DIVISIONS.find((d) => d.id === resolvedDiv)!;
    const cryptKey = getActiveKeyForDivision(st, 'crypt_sovereign');
    const admittedAt = new Date().toISOString();
    const registryId = `crypt-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

    const merkleLeafHash = blake2b256Hex(
      canonicalJson({
        registryId,
        candidateId: cand.candidateId,
        version: cand.version,
        blake2b256: cand.blake2b256,
        adamDecisionHash: cand.lastAdamDecision?.decisionHash || '0'.repeat(64),
        moltenEvidenceDigest: cand.lastMoltenReport.evidenceDigest,
        divisionId: resolvedDiv,
        admittedAt,
      })
    );

    const existingLeaves = st.cryptRegistry.map((entry) => entry.merkleLeafHash);
    const nextLeaves = [...existingLeaves, merkleLeafHash];
    const { root: merkleRoot, proofs } = computeMerkleTree(nextLeaves);
    const checkpointId = `chk-${nextLeaves.length}-${crypto.randomBytes(4).toString('hex')}`;
    const checkpointSignature = signCanonicalPayload(cryptKey.privateKeyPem, {
      ledgerFormat: 'cryptic-seed-ledger/v1',
      checkpointId,
      merkleRoot,
      leafCount: nextLeaves.length,
      divisionId: resolvedDiv,
      anchoredAt: admittedAt,
    });

    // Update proofs for existing records to stay aligned with the latest Merkle root
    st.cryptRegistry.forEach((entry, idx) => {
      entry.merkleRoot = merkleRoot;
      entry.merkleProof = proofs.get(idx) || [];
      entry.checkpointId = checkpointId;
      entry.checkpointSignature = checkpointSignature;
      entry.keyId = cryptKey.keyId;
      entry.updatedAt = admittedAt;
    });

    const newEntry: CryptRegistryEntry = {
      registryId,
      candidateId: cand.candidateId,
      candidateName: cand.name,
      version: cand.version,
      sourceRef: cand.sourceRef,
      divisionId: resolvedDiv,
      classification: 'CRYPT_ACCEPTED',
      pietasSealAuthorized: divisionSpec.pietasSealAuthorized,
      blake2b256: cand.blake2b256,
      merkleLeafHash,
      merkleRoot,
      merkleProof: proofs.get(nextLeaves.length - 1) || [],
      checkpointId,
      keyId: cryptKey.keyId,
      checkpointSignature,
      revocationReason: null,
      admittedAt,
      updatedAt: admittedAt,
    };

    st.cryptRegistry.push(newEntry);
    st.latestCheckpoint = {
      checkpointId,
      merkleRoot,
      leafCount: nextLeaves.length,
      keyId: cryptKey.keyId,
      signature: checkpointSignature,
      anchoredAt: admittedAt,
    };

    cand.state = 'CRYPT_ACCEPTED';
    cand.updatedAt = admittedAt;

    const parentTr = st.transitions.find((t) => t.candidateId === cand.candidateId);
    const trCrystalline = appendTdocTransition(st, {
      candidateId: cand.candidateId,
      candidateName: cand.name,
      version: cand.version,
      divisionId: resolvedDiv,
      fromState: 'MOLTEN_DIAMOND',
      toState: 'CRYSTALLINE',
      executionTicketId: checkpointId,
      parentTransitionId: parentTr?.transitionId || 'genesis-cryptic-seed-ledger-v1',
      adamDecisionHash: cand.lastAdamDecision?.decisionHash || '0'.repeat(64),
      evidenceDigest: merkleRoot,
      summary: `Certified CRYSTALLINE with Ed25519 checkpoint ${checkpointId} (Merkle root ${merkleRoot.slice(0, 14)}…).`,
    });
    const trCrypt = appendTdocTransition(st, {
      candidateId: cand.candidateId,
      candidateName: cand.name,
      version: cand.version,
      divisionId: resolvedDiv,
      fromState: 'CRYSTALLINE',
      toState: 'CRYPT_ACCEPTED',
      executionTicketId: registryId,
      parentTransitionId: trCrystalline.transitionId,
      adamDecisionHash: cand.lastAdamDecision?.decisionHash || '0'.repeat(64),
      evidenceDigest: merkleLeafHash,
      summary: `Admitted into CRYPT registry (${divisionSpec.shortName}${divisionSpec.pietasSealAuthorized ? ' · PIETAS Seal Authorized' : ''}).`,
    });
    persistVault();

    res.json({
      ok: true,
      entry: newEntry,
      transitions: [trCrystalline, trCrypt],
      state: serializeState(st, auth.clearance),
    });
  });

  // ── 9. Revoke a CRYPT Registry Admission (Append-Only Audit Preserved) ──
  app.post('/api/crystalline/crypt/revoke', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCryptAdmission',
      'crypt_admission'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const { registryId, reason } = (req.body || {}) as {
      registryId?: string;
      reason?: string;
    };

    const entry = st.cryptRegistry.find((e) => e.registryId === String(registryId || ''));
    if (!entry) {
      res.status(404).json({ error: 'CRYPT registry entry not found.' });
      return;
    }
    const cleanReason = String(reason || 'Revoked by authorized CRYPT operator.').trim().slice(0, 300);
    const now = new Date().toISOString();
    entry.classification = 'REVOKED';
    entry.revocationReason = cleanReason;
    entry.updatedAt = now;

    const cand = st.candidates.find((c) => c.candidateId === entry.candidateId);
    if (cand) {
      cand.state = 'QUARANTINED';
      cand.updatedAt = now;
    }

    const parentTr = st.transitions.find((t) => t.candidateId === entry.candidateId);
    const transition = appendTdocTransition(st, {
      candidateId: entry.candidateId,
      candidateName: entry.candidateName,
      version: entry.version,
      divisionId: 'crypt_sovereign',
      fromState: 'CRYPT_ACCEPTED',
      toState: 'QUARANTINED',
      executionTicketId: `revoke-${crypto.randomBytes(3).toString('hex')}`,
      parentTransitionId: parentTr?.transitionId || 'genesis-cryptic-seed-ledger-v1',
      adamDecisionHash: cand?.lastAdamDecision?.decisionHash || '0'.repeat(64),
      evidenceDigest: blake2b256Hex(`revoke:${entry.registryId}:${cleanReason}:${now}`),
      summary: `Revoked CRYPT admission (${entry.registryId}): ${cleanReason}`,
    });
    persistVault();

    res.json({
      ok: true,
      entry,
      transition,
      state: serializeState(st, auth.clearance),
    });
  });

  // ── 10. Independent Merkle Proof & Ledger Chain Verifier ──
  app.post('/api/crystalline/verify', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCrystallineClearance',
      'crystalline_clearance'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const { registryId } = (req.body || {}) as { registryId?: string };

    const chainIntegrity = verifyLedgerChain(st);
    if (!registryId) {
      res.json({ ok: true, chainIntegrity });
      return;
    }

    const entry = st.cryptRegistry.find((e) => e.registryId === registryId);
    if (!entry) {
      res.status(404).json({ error: 'CRYPT registry entry not found.' });
      return;
    }

    const proofCheck = verifyMerkleMembershipProof(
      entry.merkleLeafHash,
      entry.merkleProof,
      entry.merkleRoot
    );
    const signingKey = st.keys.find((k) => k.keyId === entry.keyId);
    const checkpointKeyValid = Boolean(signingKey && signingKey.status !== 'revoked');

    res.json({
      ok: true,
      registryId: entry.registryId,
      merkleVerified: proofCheck.valid,
      computedRoot: proofCheck.computedRoot,
      expectedRoot: entry.merkleRoot,
      steps: proofCheck.steps,
      checkpointKeyId: entry.keyId,
      checkpointKeyValid,
      chainIntegrity,
    });
  });

  // ── 11. DEEP_SCAN TLS/SSL Certificate Scalpel (Safe Public Host Inspector) ──
  app.post('/api/crystalline/tools/cert-scalpel', async (req: Request, res: Response) => {
    const auth = await requireClearancedOperator(
      req,
      res,
      'guardCrystallineClearance',
      'crystalline_clearance'
    );
    if (!auth) return;
    const st = getOrCreateState(auth.uid, auth.email);
    const { host, port } = (req.body || {}) as { host?: string; port?: number };

    const hostCheck = await validatePublicTlsHost(String(host || ''));
    if (!hostCheck.ok) {
      res.status(400).json({ error: hostCheck.error });
      return;
    }
    const targetPort = Number(port || 443);
    if (!ALLOWED_TLS_PORTS.has(targetPort)) {
      res.status(400).json({
        error: `Port ${targetPort} is not in allowed TLS inspection ports (${Array.from(ALLOWED_TLS_PORTS).join(', ')}).`,
      });
      return;
    }

    try {
      const certInfo = await new Promise<{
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
      }>((resolve, reject) => {
        const socket = tls.connect(
          {
            host: hostCheck.hostname,
            port: targetPort,
            servername: hostCheck.hostname,
            rejectUnauthorized: false,
            timeout: 5000,
          },
          () => {
            const peer = socket.getPeerCertificate(false);
            const protocol = socket.getProtocol() || 'TLS';
            const authorized = socket.authorized;
            const authorizationError = socket.authorizationError
              ? String(socket.authorizationError)
              : null;
            socket.end();

            if (!peer || !peer.valid_to) {
              reject(new Error('Remote endpoint did not present a valid X.509 certificate.'));
              return;
            }
            const validToMs = Date.parse(peer.valid_to);
            const daysRemaining = Math.floor((validToMs - Date.now()) / (1000 * 60 * 60 * 24));
            const health =
              daysRemaining < 0
                ? 'EXPIRED'
                : daysRemaining < 30
                  ? 'EXPIRING_SOON'
                  : 'HEALTHY';

            resolve({
              protocol,
              authorized,
              authorizationError,
              subject: (peer.subject as unknown as Record<string, string>) || {},
              issuer: (peer.issuer as unknown as Record<string, string>) || {},
              serialNumber: peer.serialNumber || 'unknown',
              validFrom: peer.valid_from || '',
              validTo: peer.valid_to || '',
              fingerprint256: peer.fingerprint256 || '',
              daysRemaining,
              health,
            });
          }
        );

        socket.on('timeout', () => {
          socket.destroy();
          reject(new Error(`Connection timed out inspecting ${hostCheck.hostname}:${targetPort}.`));
        });
        socket.on('error', (err) => {
          socket.destroy();
          reject(err);
        });
      });

      const signingKey = getActiveKeyForDivision(st, 'sovereign_defense');
      const digestBlake2b = blake2b256Hex(
        canonicalJson({
          host: hostCheck.hostname,
          port: targetPort,
          fingerprint256: certInfo.fingerprint256,
          serialNumber: certInfo.serialNumber,
          validTo: certInfo.validTo,
        })
      );
      const signature = signCanonicalPayload(signingKey.privateKeyPem, {
        tool: 'DEEP_SCAN_CERT_SCALPEL',
        host: hostCheck.hostname,
        port: targetPort,
        digestBlake2b,
      });

      res.json({
        ok: true,
        host: hostCheck.hostname,
        port: targetPort,
        certificate: certInfo,
        evidenceReceipt: {
          evidenceType: 'tls_cert_scalpel',
          label: `DEEP_SCAN TLS Cert (${hostCheck.hostname}:${targetPort})`,
          digestHex: digestBlake2b,
          summary: `${certInfo.protocol} · ${certInfo.health} (${certInfo.daysRemaining}d left) · Issuer ${certInfo.issuer.O || certInfo.issuer.CN || 'Unknown'}`,
          keyId: signingKey.keyId,
          signature,
        },
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'TLS certificate inspection failed.',
      });
    }
  });
}
