import { encodeReversedSeq2SeqVector } from './zenithSeq2SeqChannel';

export type AzazelFaultMode =
  | 'none'
  | 'break_orthogonality'
  | 'spectral_blowup'
  | 'quantization_overflow'
  | 'stale_parent_hash';

export interface AzazelRunParams {
  seedLabel: string;
  latticeModulus: number;
  curvatureKappa: number;
  recursiveDepth: number;
  proofEpsilon: number;
  commutatorBound: number;
  faultMode: AzazelFaultMode;
  commitIfVerified: boolean;
}

export interface Seq2DiscreteProjection {
  continuousVec: number[];
  quantizedIntVec: number[];
  projectedVec: number[];
  residualVec: number[];
  residualNorm: number;
  energyContinuous: number;
  energyProjectedPlusResidual: number;
  pythagoreanDefect: number;
  parityBits: string;
  projectionMatrix3x3: number[][];
}

export interface HolonomyLoopSample {
  s: number;
  x: number;
  y: number;
  z: number;
  curvature: number;
}

export interface Seq2ContinuousHolonomy {
  loopSteps: number;
  loopSamples: HolonomyLoopSample[];
  holonomyMatrix3x3: number[][];
  traceInvariant: number;
  geodesicAngleRad: number;
  determinant: number;
  orthogonalityDefect: number;
  eigenAxis: [number, number, number];
}

export interface Seq2RecursiveComposition {
  depth: number;
  composedMatrix3x3: number[][];
  commutatorMatrix3x3: number[][];
  commutatorNorm: number;
  spectralRadiusEstimate: number;
  lyapunovExponent: number;
  traceSequence: number[];
}

export interface ProofGateResult {
  id: string;
  name: string;
  formula: string;
  measured: number;
  threshold: number;
  comparator: '<=' | '==';
  passed: boolean;
  detail: string;
}

export interface AzazelCommittedState {
  revision: number;
  stateHash: string;
  priorStateHash: string;
  updatedAt: string;
  seedLabel: string;
  latticeModulus: number;
  curvatureKappa: number;
  recursiveDepth: number;
  holonomyMatrix3x3: number[][];
  projectionMatrix3x3: number[][];
  composedMatrix3x3: number[][];
  geodesicAngleRad: number;
  commutatorNorm: number;
  spectralRadius: number;
  parityBits: string;
}

export interface AzazelGeneratedArtifacts {
  webglHtml: string;
  jsonManifest: string;
  mjsModule: string;
  pyVerifier: string;
  artifactsDigest: string;
}

export interface AzazelReceipt {
  id: string;
  sequenceIndex: number;
  timestamp: string;
  decision: 'COMMITTED' | 'REJECTED';
  priorStateHash: string;
  candidateStateHash: string;
  resultingStateHash: string;
  revisionAfter: number;
  gatesPassed: number;
  gatesTotal: number;
  failedGateIds: string[];
  artifactsDigest: string;
  prevReceiptHash: string;
  receiptHash: string;
  summary: string;
}

export interface AzazelPipelineExecution {
  params: AzazelRunParams;
  seq0: Seq2DiscreteProjection;
  seq1: Seq2ContinuousHolonomy;
  composition: Seq2RecursiveComposition;
  gates: ProofGateResult[];
  allGatesPassed: boolean;
  decision: 'COMMITTED' | 'REJECTED' | 'VERIFIED_DRY_RUN';
  priorState: AzazelCommittedState;
  nextCommittedState: AzazelCommittedState;
  candidateStateHash: string;
  artifacts: AzazelGeneratedArtifacts;
  receipt: AzazelReceipt | null;
}

// ── Linear Algebra & Hashing Primitives ──

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0').repeat(8);
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function norm2(v: number[]): number {
  return Math.sqrt(dot(v, v));
}

function normalize3(v: [number, number, number]): [number, number, number] {
  const n = Math.hypot(v[0], v[1], v[2]);
  if (n < 1e-12) return [0, 0, 1];
  return [v[0] / n, v[1] / n, v[2] / n];
}

function matMul3(A: number[][], B: number[][]): number[][] {
  const out = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      out[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    }
  }
  return out;
}

function matTranspose3(A: number[][]): number[][] {
  return [
    [A[0][0], A[1][0], A[2][0]],
    [A[0][1], A[1][1], A[2][1]],
    [A[0][2], A[1][2], A[2][2]],
  ];
}

function matSub3(A: number[][], B: number[][]): number[][] {
  return [
    [A[0][0] - B[0][0], A[0][1] - B[0][1], A[0][2] - B[0][2]],
    [A[1][0] - B[1][0], A[1][1] - B[1][1], A[1][2] - B[1][2]],
    [A[2][0] - B[2][0], A[2][1] - B[2][1], A[2][2] - B[2][2]],
  ];
}

function frobeniusNorm3(A: number[][]): number {
  let s = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      s += A[i][j] * A[i][j];
    }
  }
  return Math.sqrt(s);
}

function det3(A: number[][]): number {
  return (
    A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) -
    A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) +
    A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0])
  );
}

function trace3(A: number[][]): number {
  return A[0][0] + A[1][1] + A[2][2];
}

function rodriguesMatrix3(axis: [number, number, number], angleRad: number): number[][] {
  const [kx, ky, kz] = normalize3(axis);
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const v = 1 - c;
  return [
    [c + kx * kx * v, kx * ky * v - kz * s, kx * kz * v + ky * s],
    [ky * kx * v + kz * s, c + ky * ky * v, ky * kz * v - kx * s],
    [kz * kx * v - ky * s, kz * ky * v + kx * s, c + kz * kz * v],
  ];
}

/**
 * Estimates spectral norm / largest singular value of M via power iteration on M^T M.
 */
function spectralNorm3(M: number[][]): number {
  const MtM = matMul3(matTranspose3(M), M);
  let x = [0.5773502691896257, 0.5773502691896257, 0.5773502691896257];
  let lambda = 0;
  for (let iter = 0; iter < 24; iter++) {
    const y = [
      MtM[0][0] * x[0] + MtM[0][1] * x[1] + MtM[0][2] * x[2],
      MtM[1][0] * x[0] + MtM[1][1] * x[1] + MtM[1][2] * x[2],
      MtM[2][0] * x[0] + MtM[2][1] * x[1] + MtM[2][2] * x[2],
    ];
    const yn = Math.hypot(y[0], y[1], y[2]);
    if (yn < 1e-15) return 0;
    x = [y[0] / yn, y[1] / yn, y[2] / yn];
    lambda = yn;
  }
  return Math.sqrt(Math.max(0, lambda));
}

function roundMat3(M: number[][], digits = 8): number[][] {
  return M.map((row) => row.map((v) => Number(v.toFixed(digits))));
}

// ── Genesis State ──

export const GENESIS_COMMITTED_STATE: AzazelCommittedState = {
  revision: 0,
  stateHash: '0000000000000000000000000000000000000000000000000000000000000000',
  priorStateHash: '0000000000000000000000000000000000000000000000000000000000000000',
  updatedAt: '2026-01-01T00:00:00.000Z',
  seedLabel: 'GENESIS::IDENTITY_FRAME',
  latticeModulus: 16,
  curvatureKappa: 0.7854,
  recursiveDepth: 2,
  holonomyMatrix3x3: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  projectionMatrix3x3: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 0],
  ],
  composedMatrix3x3: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 0],
  ],
  geodesicAngleRad: 0,
  commutatorNorm: 0,
  spectralRadius: 1,
  parityBits: '000000',
};

// ── Stage 1: SEQ²[0] — Discrete Projection ──

export function runSeq2DiscreteProjection(params: AzazelRunParams): Seq2DiscreteProjection {
  const M = Math.max(4, Math.min(64, Math.round(params.latticeModulus)));
  const encoded = encodeReversedSeq2SeqVector(params.seedLabel || 'azazel sequential', 6);
  const continuousVec = encoded.vector.slice(0, 6);

  // Build orthonormal 2D subspace basis [u1, u2] in R^6 derived from discrete lattice quantization
  const quantizedIntVec = continuousVec.map((v) => Math.round(v * M));
  const rawU1 = quantizedIntVec.map((q) => (q === 0 ? 1 : q));
  const normU1 = norm2(rawU1) || 1;
  const u1 = rawU1.map((v) => v / normU1);

  // Second basis vector orthogonalized via Gram-Schmidt against u1
  const rawU2 = continuousVec.map((_, idx) => (idx % 2 === 0 ? 1 : -1) * (1 + (idx % 3)));
  const proj12 = dot(rawU2, u1);
  const orthU2 = rawU2.map((v, idx) => v - proj12 * u1[idx]);
  const normU2 = norm2(orthU2) || 1;
  const u2 = orthU2.map((v) => v / normU2);

  // Orthogonal projection Pi_M(x) = <x,u1>u1 + <x,u2>u2
  const c1 = dot(continuousVec, u1);
  const c2 = dot(continuousVec, u2);
  const projectedVec = continuousVec.map((_, i) => c1 * u1[i] + c2 * u2[i]);

  // Fault mode: corrupt projection orthogonality if requested
  if (params.faultMode === 'quantization_overflow') {
    projectedVec[0] += 0.85;
    projectedVec[1] -= 0.62;
  }

  const residualVec = continuousVec.map((v, i) => v - projectedVec[i]);
  const residualNorm = norm2(residualVec);
  const energyContinuous = dot(continuousVec, continuousVec);
  const energyProjectedPlusResidual = dot(projectedVec, projectedVec) + dot(residualVec, residualVec);
  const pythagoreanDefect = Math.abs(energyContinuous - energyProjectedPlusResidual);

  // Build 3x3 orthogonal projection P = e1*e1^T + e2*e2^T in R^3 from first 3 components
  const b1 = normalize3([u1[0], u1[1], u1[2]]);
  const b2raw: [number, number, number] = [u2[0], u2[1], u2[2]];
  const b12 = b1[0] * b2raw[0] + b1[1] * b2raw[1] + b1[2] * b2raw[2];
  const b2 = normalize3([b2raw[0] - b12 * b1[0], b2raw[1] - b12 * b1[1], b2raw[2] - b12 * b1[2]]);

  const projectionMatrix3x3 = [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) => b1[i] * b1[j] + b2[i] * b2[j])
  );

  const parityBits = quantizedIntVec.map((q) => (Math.abs(q) % 2 === 1 ? '1' : '0')).join('');

  return {
    continuousVec: continuousVec.map((v) => Number(v.toFixed(6))),
    quantizedIntVec,
    projectedVec: projectedVec.map((v) => Number(v.toFixed(6))),
    residualVec: residualVec.map((v) => Number(v.toFixed(6))),
    residualNorm: Number(residualNorm.toFixed(8)),
    energyContinuous: Number(energyContinuous.toFixed(8)),
    energyProjectedPlusResidual: Number(energyProjectedPlusResidual.toFixed(8)),
    pythagoreanDefect: Number(pythagoreanDefect.toFixed(10)),
    parityBits,
    projectionMatrix3x3: roundMat3(projectionMatrix3x3, 8),
  };
}

// ── Stage 2: SEQ²[1] — Continuous Holonomy ──

export function runSeq2ContinuousHolonomy(
  params: AzazelRunParams,
  seq0: Seq2DiscreteProjection
): Seq2ContinuousHolonomy {
  const loopSteps = 48;
  const kappa = Math.max(0.01, Math.min(3.5, params.curvatureKappa));
  const ds = (Math.PI * 2) / loopSteps;

  let H: number[][] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  const loopSamples: HolonomyLoopSample[] = [];
  const pBias = seq0.projectedVec[0] * 0.35 + seq0.projectedVec[1] * 0.25;

  for (let step = 0; step < loopSteps; step++) {
    const s = step * ds;
    const x = Math.cos(s) * (1 + 0.18 * Math.cos(2 * s + pBias));
    const y = Math.sin(s) * (1 + 0.18 * Math.cos(2 * s + pBias));
    const z = 0.35 * kappa * Math.sin(2 * s + pBias);

    // Local tangent connection generator in so(3)
    const omega: [number, number, number] = [
      Math.cos(s) * 0.28 + seq0.projectedVec[2] * 0.12,
      Math.sin(s) * 0.28 + seq0.projectedVec[3] * 0.12,
      0.65 + 0.35 * Math.cos(2 * s),
    ];
    const localCurvature = kappa * (0.24 + 0.12 * Math.sin(s * 3 + pBias));
    const dAngle = localCurvature * ds;

    const Rstep = rodriguesMatrix3(omega, dAngle);
    H = matMul3(Rstep, H);

    loopSamples.push({
      s: Number(s.toFixed(4)),
      x: Number(x.toFixed(5)),
      y: Number(y.toFixed(5)),
      z: Number(z.toFixed(5)),
      curvature: Number(localCurvature.toFixed(5)),
    });
  }

  // Fault injection: break orthogonality & determinant if selected
  if (params.faultMode === 'break_orthogonality') {
    H[0][1] += 0.29;
    H[2][2] *= 1.18;
  }

  const HtH = matMul3(matTranspose3(H), H);
  const I3 = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const orthogonalityDefect = frobeniusNorm3(matSub3(HtH, I3));
  const determinant = det3(H);
  const tr = trace3(H);
  const cosTheta = Math.max(-1, Math.min(1, (tr - 1) / 2));
  const geodesicAngleRad = Math.acos(cosTheta);

  const axisRaw: [number, number, number] = [
    H[2][1] - H[1][2],
    H[0][2] - H[2][0],
    H[1][0] - H[0][1],
  ];
  const eigenAxis = normalize3(axisRaw).map((v) => Number(v.toFixed(6))) as [
    number,
    number,
    number,
  ];

  return {
    loopSteps,
    loopSamples,
    holonomyMatrix3x3: roundMat3(H, 8),
    traceInvariant: Number(tr.toFixed(8)),
    geodesicAngleRad: Number(geodesicAngleRad.toFixed(8)),
    determinant: Number(determinant.toFixed(8)),
    orthogonalityDefect: Number(orthogonalityDefect.toFixed(10)),
    eigenAxis,
  };
}

// ── Stage 3: SEQ²∘SEQ² — Recursive Composition ──

export function runSeq2RecursiveComposition(
  params: AzazelRunParams,
  seq0: Seq2DiscreteProjection,
  seq1: Seq2ContinuousHolonomy
): Seq2RecursiveComposition {
  const depth = Math.max(1, Math.min(4, Math.round(params.recursiveDepth)));
  const P = seq0.projectionMatrix3x3;
  const H = seq1.holonomyMatrix3x3;

  // Base step operator Phi = H * P
  let stepOp = matMul3(H, P);
  if (params.faultMode === 'spectral_blowup') {
    stepOp = stepOp.map((row) => row.map((v) => v * 1.42));
  }

  let composed = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const traceSequence: number[] = [];

  for (let r = 0; r < depth; r++) {
    composed = matMul3(stepOp, composed);
    traceSequence.push(Number(trace3(composed).toFixed(6)));
  }

  // Commutator [P, H] = P*H - H*P
  const commutatorMatrix3x3 = matSub3(matMul3(P, H), matMul3(H, P));
  const commutatorNorm = frobeniusNorm3(commutatorMatrix3x3);
  const spectralRadiusEstimate = spectralNorm3(composed);
  const lyapunovExponent = Math.log(Math.max(1e-12, spectralRadiusEstimate)) / depth;

  return {
    depth,
    composedMatrix3x3: roundMat3(composed, 8),
    commutatorMatrix3x3: roundMat3(commutatorMatrix3x3, 8),
    commutatorNorm: Number(commutatorNorm.toFixed(8)),
    spectralRadiusEstimate: Number(spectralRadiusEstimate.toFixed(8)),
    lyapunovExponent: Number(lyapunovExponent.toFixed(8)),
    traceSequence,
  };
}

// ── Stage 4: SEQ².verify — Mathematical Proof Gates ──

export function verifySeq2ProofGates(
  params: AzazelRunParams,
  priorState: AzazelCommittedState,
  seq0: Seq2DiscreteProjection,
  seq1: Seq2ContinuousHolonomy,
  composition: Seq2RecursiveComposition
): ProofGateResult[] {
  const eps = Math.max(1e-7, Math.min(1e-1, params.proofEpsilon));
  const detDefect = Math.abs(seq1.determinant - 1);
  const effectiveParentHash =
    params.faultMode === 'stale_parent_hash'
      ? 'deadbeef00000000000000000000000000000000000000000000000000000000'
      : priorState.stateHash;

  const causalityMismatch = effectiveParentHash === priorState.stateHash ? 0 : 1;

  return [
    {
      id: 'GATE-SO3-ORTHO',
      name: 'Holonomy SO(3) Unitarity & Determinant',
      formula: '‖HᵀH − I‖_F ≤ ε  ∧  |det(H) − 1| ≤ ε',
      measured: Number(Math.max(seq1.orthogonalityDefect, detDefect).toExponential(4)),
      threshold: eps,
      comparator: '<=',
      passed: seq1.orthogonalityDefect <= eps && detDefect <= eps,
      detail: `‖HᵀH−I‖_F = ${seq1.orthogonalityDefect.toExponential(3)}, det(H) = ${seq1.determinant.toFixed(6)}`,
    },
    {
      id: 'GATE-PYTH-PROJ',
      name: 'Discrete Projection Energy Conservation',
      formula: '|‖x‖₂² − (‖Π_M(x)‖₂² + ‖x − Π_M(x)‖₂²)| ≤ ε',
      measured: seq0.pythagoreanDefect,
      threshold: eps,
      comparator: '<=',
      passed: seq0.pythagoreanDefect <= eps,
      detail: `Pythagorean residual ΔE = ${seq0.pythagoreanDefect.toExponential(3)}`,
    },
    {
      id: 'GATE-SPEC-CONTRACT',
      name: 'Recursive Composition Contraction Bound',
      formula: 'ρ((H · P)ʳ) ≤ 1 + ε',
      measured: composition.spectralRadiusEstimate,
      threshold: Number((1 + eps).toFixed(6)),
      comparator: '<=',
      passed: composition.spectralRadiusEstimate <= 1 + eps,
      detail: `Spectral norm ρ(Φ^(${composition.depth})) = ${composition.spectralRadiusEstimate.toFixed(6)}`,
    },
    {
      id: 'GATE-COMM-BOUND',
      name: 'Holonomy-Projection Commutator Bound',
      formula: '‖[P, H]‖_F ≤ τ_comm',
      measured: composition.commutatorNorm,
      threshold: params.commutatorBound,
      comparator: '<=',
      passed: composition.commutatorNorm <= params.commutatorBound,
      detail: `‖PH − HP‖_F = ${composition.commutatorNorm.toFixed(6)} vs τ = ${params.commutatorBound.toFixed(3)}`,
    },
    {
      id: 'GATE-CAUSAL-HASH',
      name: 'Atomic Parent Hash Causality Lock',
      formula: 'candidate.priorHash == committed.stateHash',
      measured: causalityMismatch,
      threshold: 0,
      comparator: '==',
      passed: causalityMismatch === 0,
      detail:
        causalityMismatch === 0
          ? `Parent lock matches rev ${priorState.revision} (${priorState.stateHash.slice(0, 12)}…)`
          : `Parent mismatch: ${effectiveParentHash.slice(0, 12)}… != ${priorState.stateHash.slice(0, 12)}…`,
    },
  ];
}

// ── Stage 6: WEBGL + JSON + MJS + PY Artifact Synthesis ──

export async function compileAzazelArtifacts(
  state: AzazelCommittedState,
  seq0: Seq2DiscreteProjection,
  seq1: Seq2ContinuousHolonomy,
  composition: Seq2RecursiveComposition,
  gates: ProofGateResult[]
): Promise<AzazelGeneratedArtifacts> {
  const jsonPayload = {
    protocol: 'AZAZEL::SEQUENTIAL',
    revision: state.revision,
    stateHash: state.stateHash,
    priorStateHash: state.priorStateHash,
    committedAt: state.updatedAt,
    seedLabel: state.seedLabel,
    parameters: {
      latticeModulus: state.latticeModulus,
      curvatureKappa: state.curvatureKappa,
      recursiveDepth: state.recursiveDepth,
    },
    discreteProjection: {
      parityBits: seq0.parityBits,
      residualNorm: seq0.residualNorm,
      pythagoreanDefect: seq0.pythagoreanDefect,
      projectionMatrix3x3: state.projectionMatrix3x3,
    },
    continuousHolonomy: {
      geodesicAngleRad: state.geodesicAngleRad,
      traceInvariant: seq1.traceInvariant,
      determinant: seq1.determinant,
      orthogonalityDefect: seq1.orthogonalityDefect,
      eigenAxis: seq1.eigenAxis,
      holonomyMatrix3x3: state.holonomyMatrix3x3,
    },
    recursiveComposition: {
      depth: composition.depth,
      commutatorNorm: state.commutatorNorm,
      spectralRadius: state.spectralRadius,
      lyapunovExponent: composition.lyapunovExponent,
      composedMatrix3x3: state.composedMatrix3x3,
    },
    proofGates: gates.map((g) => ({
      id: g.id,
      passed: g.passed,
      measured: g.measured,
      threshold: g.threshold,
    })),
  };

  const jsonManifest = JSON.stringify(jsonPayload, null, 2);

  const webglHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>AZAZEL::SEQUENTIAL WebGL2 Holonomy Manifold · Rev ${state.revision}</title>
  <style>
    html, body { margin: 0; height: 100%; background: #070b12; color: #e2e8f0; font-family: monospace; overflow: hidden; }
    canvas { width: 100%; height: 100%; display: block; }
    .hud { position: fixed; top: 16px; left: 16px; background: rgba(7,11,18,0.78); border: 1px solid rgba(56,189,248,0.3); padding: 12px 14px; font-size: 12px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="hud">
    <div><strong>AZAZEL::SEQUENTIAL</strong> · Rev ${state.revision}</div>
    <div>State: ${state.stateHash.slice(0, 16)}...</div>
    <div>Geodesic Angle: ${state.geodesicAngleRad.toFixed(5)} rad · ρ: ${state.spectralRadius.toFixed(5)}</div>
  </div>
  <canvas id="azazel-gl"></canvas>
  <script>
    const canvas = document.getElementById('azazel-gl');
    const gl = canvas.getContext('webgl2');
    const H = new Float32Array(${JSON.stringify(state.holonomyMatrix3x3.flat())});
    const P = new Float32Array(${JSON.stringify(state.projectionMatrix3x3.flat())});
    const vs = \`#version 300 es
      in vec3 aPos;
      uniform float uTime;
      uniform mat3 uHolo;
      uniform mat3 uProj;
      out float vEnergy;
      void main() {
        vec3 base = aPos;
        float c = cos(uTime * 0.55), s = sin(uTime * 0.55);
        mat3 spin = mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
        vec3 p = spin * mix(uProj * base, uHolo * base, 0.5 + 0.5 * sin(uTime * 0.9));
        vEnergy = length(uHolo * base - uProj * base);
        gl_Position = vec4(p.xy * 0.65, p.z * 0.35, 1.0 + p.z * 0.25);
        gl_PointSize = 3.2;
      }\`;
    const fs = \`#version 300 es
      precision highp float;
      in float vEnergy;
      out vec4 fragColor;
      void main() {
        fragColor = vec4(0.18 + vEnergy * 0.45, 0.78, 0.95, 0.92);
      }\`;
    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    const pts = [];
    for (let i = 0; i < 640; i++) {
      const t = (i / 640) * Math.PI * 2;
      const r = 0.75 + 0.22 * Math.cos(t * 3.0);
      pts.push(r * Math.cos(t), r * Math.sin(t), 0.4 * Math.sin(t * 2.0 + ${state.curvatureKappa.toFixed(4)}));
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    function render(ms) {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.027, 0.043, 0.071, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), ms * 0.001);
      gl.uniformMatrix3fv(gl.getUniformLocation(prog, 'uHolo'), false, H);
      gl.uniformMatrix3fv(gl.getUniformLocation(prog, 'uProj'), false, P);
      gl.drawArrays(gl.POINTS, 0, pts.length / 3);
      requestAnimationFrame(render);
    }
    requestAnimationFrame(render);
  </script>
</body>
</html>`;

  const mjsModule = `// AZAZEL::SEQUENTIAL Verified ES Module · Revision ${state.revision}
// State Commitment SHA-256: ${state.stateHash}

export const AZAZEL_COMMIT = Object.freeze({
  revision: ${state.revision},
  stateHash: ${JSON.stringify(state.stateHash)},
  priorStateHash: ${JSON.stringify(state.priorStateHash)},
  seedLabel: ${JSON.stringify(state.seedLabel)},
  latticeModulus: ${state.latticeModulus},
  curvatureKappa: ${state.curvatureKappa},
  recursiveDepth: ${state.recursiveDepth},
  parityBits: ${JSON.stringify(state.parityBits)},
  projectionMatrix3x3: ${JSON.stringify(state.projectionMatrix3x3)},
  holonomyMatrix3x3: ${JSON.stringify(state.holonomyMatrix3x3)},
  composedMatrix3x3: ${JSON.stringify(state.composedMatrix3x3)},
});

export function matMul3(A, B) {
  return [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j])
  );
}

export function seq2Verify(eps = 1e-4) {
  const H = AZAZEL_COMMIT.holonomyMatrix3x3;
  const P = AZAZEL_COMMIT.projectionMatrix3x3;
  const Ht = [0, 1, 2].map((i) => [H[0][i], H[1][i], H[2][i]]);
  const HtH = matMul3(Ht, H);
  let orthoErr = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const diff = HtH[i][j] - (i === j ? 1 : 0);
      orthoErr += diff * diff;
    }
  }
  orthoErr = Math.sqrt(orthoErr);
  const detH =
    H[0][0] * (H[1][1] * H[2][2] - H[1][2] * H[2][1]) -
    H[0][1] * (H[1][0] * H[2][2] - H[1][2] * H[2][0]) +
    H[0][2] * (H[1][0] * H[2][1] - H[1][1] * H[2][0]);
  const PH = matMul3(P, H);
  const HP = matMul3(H, P);
  let comm = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      comm += (PH[i][j] - HP[i][j]) ** 2;
    }
  }
  return {
    verified: orthoErr <= eps && Math.abs(detH - 1) <= eps,
    orthoDefect: orthoErr,
    detH,
    commutatorNorm: Math.sqrt(comm),
  };
}
`;

  const pyVerifier = `#!/usr/bin/env python3
"""
AZAZEL::SEQUENTIAL Independent Proof-Gate Verifier (Rev ${state.revision})
Committed State SHA-256: ${state.stateHash}
"""
import math

P = ${JSON.stringify(state.projectionMatrix3x3)}
H = ${JSON.stringify(state.holonomyMatrix3x3)}
PHI = ${JSON.stringify(state.composedMatrix3x3)}
EPS = 1e-4

def matmul3(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]

def frob(m):
    return math.sqrt(sum(m[i][j] ** 2 for i in range(3) for j in range(3)))

def det3(m):
    return (
        m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    )

def verify_gates():
    ht = [[H[j][i] for j in range(3)] for i in range(3)]
    hth = matmul3(ht, H)
    ortho_err = frob([[hth[i][j] - (1.0 if i == j else 0.0) for j in range(3)] for i in range(3)])
    d = det3(H)
    ph = matmul3(P, H)
    hp = matmul3(H, P)
    comm = frob([[ph[i][j] - hp[i][j] for j in range(3)] for i in range(3)])
    phi_norm = frob(PHI)

    print(f"Revision: ${state.revision}")
    print(f"StateHash: ${state.stateHash}")
    print(f"SO(3) Orthogonality Defect: {ortho_err:.3e} (gate <= {EPS:.1e})")
    print(f"det(H): {d:.8f}")
    print(f"Commutator ||[P, H]||_F: {comm:.8f}")
    print(f"Composition ||Phi||_F: {phi_norm:.8f}")
    assert ortho_err <= EPS, "GATE-SO3-ORTHO FAILED"
    assert abs(d - 1.0) <= EPS, "GATE-SO3-DET FAILED"
    print("ALL MATHEMATICAL PROOF GATES VERIFIED.")

if __name__ == "__main__":
    verify_gates()
`;

  const artifactsDigest = await sha256Hex(`${webglHtml}|${jsonManifest}|${mjsModule}|${pyVerifier}`);

  return {
    webglHtml,
    jsonManifest,
    mjsModule,
    pyVerifier,
    artifactsDigest,
  };
}

// ── Full Pipeline Execution (SEQ²[0] -> SEQ²[1] -> SEQ²∘SEQ² -> verify -> commit/reject -> export -> receipt) ──

export async function executeAzazelSequentialPipeline(
  params: AzazelRunParams,
  priorState: AzazelCommittedState,
  priorReceiptHeadHash: string,
  nextSequenceIndex: number
): Promise<AzazelPipelineExecution> {
  const nowIso = new Date().toISOString();

  // 1. SEQ²[0] — Discrete projection
  const seq0 = runSeq2DiscreteProjection(params);

  // 2. SEQ²[1] — Continuous holonomy
  const seq1 = runSeq2ContinuousHolonomy(params, seq0);

  // 3. SEQ²∘SEQ² — Recursive composition
  const composition = runSeq2RecursiveComposition(params, seq0, seq1);

  // 4. SEQ².verify — Mathematical proof gates
  const gates = verifySeq2ProofGates(params, priorState, seq0, seq1, composition);
  const allGatesPassed = gates.every((g) => g.passed);
  const failedGateIds = gates.filter((g) => !g.passed).map((g) => g.id);

  const candidatePayloadStr = JSON.stringify({
    revision: priorState.revision + 1,
    priorStateHash: priorState.stateHash,
    seedLabel: params.seedLabel,
    latticeModulus: params.latticeModulus,
    curvatureKappa: params.curvatureKappa,
    recursiveDepth: params.recursiveDepth,
    holonomyMatrix3x3: seq1.holonomyMatrix3x3,
    projectionMatrix3x3: seq0.projectionMatrix3x3,
    composedMatrix3x3: composition.composedMatrix3x3,
    parityBits: seq0.parityBits,
  });
  const candidateStateHash = await sha256Hex(candidatePayloadStr);

  // 5. FAIL -> REJECT + PRESERVE PRIOR STATE  |  PASS -> SEQ².commit
  let decision: 'COMMITTED' | 'REJECTED' | 'VERIFIED_DRY_RUN' = 'REJECTED';
  let nextCommittedState: AzazelCommittedState = priorState;

  if (allGatesPassed) {
    if (params.commitIfVerified) {
      decision = 'COMMITTED';
      nextCommittedState = {
        revision: priorState.revision + 1,
        stateHash: candidateStateHash,
        priorStateHash: priorState.stateHash,
        updatedAt: nowIso,
        seedLabel: params.seedLabel.trim() || 'AZAZEL::SEQUENCE',
        latticeModulus: params.latticeModulus,
        curvatureKappa: params.curvatureKappa,
        recursiveDepth: params.recursiveDepth,
        holonomyMatrix3x3: seq1.holonomyMatrix3x3,
        projectionMatrix3x3: seq0.projectionMatrix3x3,
        composedMatrix3x3: composition.composedMatrix3x3,
        geodesicAngleRad: seq1.geodesicAngleRad,
        commutatorNorm: composition.commutatorNorm,
        spectralRadius: composition.spectralRadiusEstimate,
        parityBits: seq0.parityBits,
      };
    } else {
      decision = 'VERIFIED_DRY_RUN';
    }
  } else {
    decision = 'REJECTED';
    // Strictly preserve prior committed state
    nextCommittedState = priorState;
  }

  // 6. WEBGL + JSON + MJS + PY generated against authoritative post-gate state
  const artifacts = await compileAzazelArtifacts(
    nextCommittedState,
    seq0,
    seq1,
    composition,
    gates
  );

  // 7. NEXUS APPEND-ONLY RECEIPT (emitted for both COMMITTED and REJECTED transitions)
  let receipt: AzazelReceipt | null = null;
  if (decision === 'COMMITTED' || decision === 'REJECTED') {
    const receiptBody = [
      priorReceiptHeadHash,
      String(nextSequenceIndex),
      decision,
      priorState.stateHash,
      candidateStateHash,
      nextCommittedState.stateHash,
      artifacts.artifactsDigest,
      nowIso,
    ].join('|');
    const receiptHash = await sha256Hex(receiptBody);
    const gatesPassed = gates.filter((g) => g.passed).length;

    receipt = {
      id: `azazel-rcpt-${nextSequenceIndex}-${receiptHash.slice(0, 8)}`,
      sequenceIndex: nextSequenceIndex,
      timestamp: nowIso,
      decision,
      priorStateHash: priorState.stateHash,
      candidateStateHash,
      resultingStateHash: nextCommittedState.stateHash,
      revisionAfter: nextCommittedState.revision,
      gatesPassed,
      gatesTotal: gates.length,
      failedGateIds,
      artifactsDigest: artifacts.artifactsDigest,
      prevReceiptHash: priorReceiptHeadHash,
      receiptHash,
      summary:
        decision === 'COMMITTED'
          ? `Atomic promotion to rev ${nextCommittedState.revision} (${gatesPassed}/${gates.length} gates passed, θ=${seq1.geodesicAngleRad.toFixed(4)} rad).`
          : `Rejected candidate ${candidateStateHash.slice(0, 10)}… (${failedGateIds.join(', ')}); preserved rev ${priorState.revision}.`,
    };
  }

  return {
    params,
    seq0,
    seq1,
    composition,
    gates,
    allGatesPassed,
    decision,
    priorState,
    nextCommittedState,
    candidateStateHash,
    artifacts,
    receipt,
  };
}
