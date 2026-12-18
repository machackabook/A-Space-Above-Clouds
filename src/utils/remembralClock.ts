// FNV-1a (32-bit & 64-bit) + ISO-8601 + Swatch .beat (30s Remembral) + Monotonic Picosecond Clock

export interface PicosecondClockSample {
  isoUtc: string;
  unixMs: number;
  swatchBeat: string;
  beatNumber: number;
  beat30Slot: number;
  epochPs: string;
  sessionElapsedPs: string;
  formattedElapsedPs: string;
  formattedEpochPs: string;
  fnv1a32: string;
  fnv1a64: string;
}

export interface RemembralCheckpoint {
  id: string;
  ownerId: string;
  activeTab: string;
  rightPanelOpen: boolean;
  rightPanelTab: 'zip-studio' | 'packages' | 'canvas' | 'sessions';
  selectedPackageId: string | null;
  auditedArtifactCount: number;
  driveArtifactCount: number;
  connectedEndpointCount: number;
  linkedAccountEmails: string[];
  lastDriveScanUtc: string | null;
  isoUtc: string;
  swatchBeat: string;
  beat30Slot: number;
  epochPs: string;
  sessionElapsedPs: string;
  fnv1a32: string;
  fnv1a64: string;
  summary: string;
}

const REMEMBRAL_STORAGE_KEY = 'nexus_remembral_checkpoint_v1';
const FNV32_OFFSET = 0x811c9dc5;
const FNV32_PRIME = 0x01000193;
const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const FNV64_MASK = 0xffffffffffffffffn;

/**
 * Computes canonical 32-bit FNV-1a digest over UTF-8 input bytes.
 */
export function computeFnv1a32(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let hash = FNV32_OFFSET;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, FNV32_PRIME) >>> 0;
  }
  return hash.toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Computes canonical 64-bit FNV-1a digest over UTF-8 input bytes.
 */
export function computeFnv1a64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let hash = FNV64_OFFSET;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * FNV64_PRIME) & FNV64_MASK;
  }
  return hash.toString(16).toUpperCase().padStart(16, '0');
}

/**
 * Computes Swatch Internet Time (.beat in BMT = UTC+1) + 30-second Beat Remembral Epoch.
 * 1 day = 1000 .beats = 86,400 seconds => 1 .beat = 86.4s.
 */
export function computeIsoSwatchBeat(date: Date = new Date()): {
  isoUtc: string;
  swatchBeat: string;
  beatNumber: number;
  beat30Slot: number;
} {
  const unixMs = date.getTime();
  const isoUtc = date.toISOString();
  // BMT (UTC + 1 hour = 3600s)
  const bmtSecondsToday =
    (((date.getUTCHours() + 1) % 24) * 3600) +
    date.getUTCMinutes() * 60 +
    date.getUTCSeconds() +
    date.getUTCMilliseconds() / 1000;
  const rawBeats = (bmtSecondsToday / 86400) * 1000;
  const beatNumber = Math.floor(rawBeats * 100) / 100;
  const intPart = Math.floor(beatNumber).toString().padStart(3, '0');
  const decPart = Math.floor((beatNumber * 100) % 100).toString().padStart(2, '0');
  const beat30Slot = Math.floor(unixMs / 30_000);
  return {
    isoUtc,
    swatchBeat: `@${intPart}.${decPart}`,
    beatNumber,
    beat30Slot,
  };
}

// Monotonic picosecond clock tracking
let lastObservedNowMs = 0;
let subNanosecondAccumulatorPs = 0n;

function getPerfTimeOriginMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.timeOrigin === 'number') {
    return performance.timeOrigin;
  }
  return Date.now();
}

function getPerfNowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return 0;
}

export function formatBigIntGrouped(value: bigint): string {
  const s = value.toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Samples the monotonic internal picosecond counter clock anchored to performance.timeOrigin
 * and pairs it with FNV-1a (32/64) and ISO-8601 Swatch .beat 30s slot.
 */
export function samplePicosecondClock(stateSeed = 'nexus-session'): PicosecondClockSample {
  const originMs = getPerfTimeOriginMs();
  const perfNow = getPerfNowMs();

  // Convert performance.now() milliseconds to picoseconds (1 ms = 1,000,000,000 ps)
  if (perfNow === lastObservedNowMs) {
    subNanosecondAccumulatorPs += 125_000n; // +0.125 ns deterministic monotonic step within identical sample frame
  } else {
    lastObservedNowMs = perfNow;
    subNanosecondAccumulatorPs = 0n;
  }

  const originNs = BigInt(Math.round(originMs * 1_000_000));
  const originPs = originNs * 1_000n;
  const elapsedNs = BigInt(Math.max(0, Math.round(perfNow * 1_000_000)));
  const elapsedPs = (elapsedNs * 1_000n) + subNanosecondAccumulatorPs;
  const epochPs = originPs + elapsedPs;

  const unixMs = Math.round(originMs + perfNow);
  const nowDate = new Date(unixMs);
  const beatInfo = computeIsoSwatchBeat(nowDate);
  const digestBasis = `${stateSeed}|${beatInfo.isoUtc}|${beatInfo.swatchBeat}|${beatInfo.beat30Slot}|${epochPs.toString()}`;

  return {
    isoUtc: beatInfo.isoUtc,
    unixMs,
    swatchBeat: beatInfo.swatchBeat,
    beatNumber: beatInfo.beatNumber,
    beat30Slot: beatInfo.beat30Slot,
    epochPs: epochPs.toString(),
    sessionElapsedPs: elapsedPs.toString(),
    formattedElapsedPs: `${formatBigIntGrouped(elapsedPs)} ps`,
    formattedEpochPs: `${formatBigIntGrouped(epochPs)} ps`,
    fnv1a32: computeFnv1a32(digestBasis),
    fnv1a64: computeFnv1a64(digestBasis),
  };
}

export function buildRemembralCheckpoint(params: {
  ownerId: string;
  activeTab: string;
  rightPanelOpen: boolean;
  rightPanelTab: RemembralCheckpoint['rightPanelTab'];
  selectedPackageId: string | null;
  auditedArtifactCount: number;
  driveArtifactCount: number;
  connectedEndpointCount: number;
  linkedAccountEmails: string[];
  lastDriveScanUtc: string | null;
}): RemembralCheckpoint {
  const seed = [
    params.ownerId,
    params.activeTab,
    params.selectedPackageId || 'none',
    params.auditedArtifactCount,
    params.driveArtifactCount,
    params.connectedEndpointCount,
    params.linkedAccountEmails.join(','),
  ].join('|');

  const sample = samplePicosecondClock(seed);
  return {
    id: `remembral-${sample.beat30Slot}-${sample.fnv1a32.toLowerCase()}`,
    ownerId: params.ownerId,
    activeTab: params.activeTab,
    rightPanelOpen: params.rightPanelOpen,
    rightPanelTab: params.rightPanelTab,
    selectedPackageId: params.selectedPackageId,
    auditedArtifactCount: params.auditedArtifactCount,
    driveArtifactCount: params.driveArtifactCount,
    connectedEndpointCount: params.connectedEndpointCount,
    linkedAccountEmails: params.linkedAccountEmails.slice(0, 12),
    lastDriveScanUtc: params.lastDriveScanUtc,
    isoUtc: sample.isoUtc,
    swatchBeat: sample.swatchBeat,
    beat30Slot: sample.beat30Slot,
    epochPs: sample.epochPs,
    sessionElapsedPs: sample.sessionElapsedPs,
    fnv1a32: sample.fnv1a32,
    fnv1a64: sample.fnv1a64,
    summary: `${sample.swatchBeat} · 30s#${sample.beat30Slot} · FNV1a:${sample.fnv1a32} · ${params.activeTab} · ${params.driveArtifactCount} Drive / ${params.connectedEndpointCount} endpoints`,
  };
}

export function saveLocalRemembralCheckpoint(checkpoint: RemembralCheckpoint): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(REMEMBRAL_STORAGE_KEY, JSON.stringify(checkpoint));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function loadLocalRemembralCheckpoint(): RemembralCheckpoint | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(REMEMBRAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RemembralCheckpoint>;
    if (!parsed || typeof parsed.activeTab !== 'string' || typeof parsed.fnv1a32 !== 'string') {
      return null;
    }
    return {
      id: String(parsed.id || `remembral-${Date.now()}`),
      ownerId: String(parsed.ownerId || 'local-operator'),
      activeTab: parsed.activeTab,
      rightPanelOpen: Boolean(parsed.rightPanelOpen),
      rightPanelTab:
        parsed.rightPanelTab === 'zip-studio' ||
        parsed.rightPanelTab === 'packages' ||
        parsed.rightPanelTab === 'canvas' ||
        parsed.rightPanelTab === 'sessions'
          ? parsed.rightPanelTab
          : 'zip-studio',
      selectedPackageId: typeof parsed.selectedPackageId === 'string' ? parsed.selectedPackageId : null,
      auditedArtifactCount: Number(parsed.auditedArtifactCount || 0),
      driveArtifactCount: Number(parsed.driveArtifactCount || 0),
      connectedEndpointCount: Number(parsed.connectedEndpointCount || 0),
      linkedAccountEmails: Array.isArray(parsed.linkedAccountEmails)
        ? parsed.linkedAccountEmails.map(String)
        : [],
      lastDriveScanUtc: typeof parsed.lastDriveScanUtc === 'string' ? parsed.lastDriveScanUtc : null,
      isoUtc: String(parsed.isoUtc || new Date().toISOString()),
      swatchBeat: String(parsed.swatchBeat || '@000.00'),
      beat30Slot: Number(parsed.beat30Slot || 0),
      epochPs: String(parsed.epochPs || '0'),
      sessionElapsedPs: String(parsed.sessionElapsedPs || '0'),
      fnv1a32: String(parsed.fnv1a32),
      fnv1a64: String(parsed.fnv1a64 || '0000000000000000'),
      summary: String(parsed.summary || ''),
    };
  } catch {
    return null;
  }
}
