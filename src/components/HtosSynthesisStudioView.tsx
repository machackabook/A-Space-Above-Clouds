import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Eye,
  FileCheck2,
  GitBranch,
  Hash,
  History,
  Layers,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Terminal,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  benchmarkEvolutionCandidate,
  canonicalJsonString,
  computeCanonicalStateDigest,
  createInitialHtosState,
  EVOLUTION_SCENARIOS,
  executeCanonicalTransition,
  HTOS_OPERATING_CYCLE,
  OMNI_LEXICON_V021,
  resolveOmniVirtualMounts,
  runAeDualTrace4P,
  runOmniLexiconRoundTrip,
  sha256HexString,
  type AeOperatorParams,
  type EvolutionScenarioSpec,
  type GaiaRenderConfig,
  type HtosCanonicalState,
  type HtosEvolutionCandidateRecord,
  type HtosOperationRecord,
  type HtosVisualReference,
  type OmniCodecReport,
  type OmniVirtualMountNode,
} from '../utils/htosKernel';
import {
  generateSg9CanonicalDocuments,
  runArx256ReversibilityCheck,
  runCoprimePrimeMatrixCheck,
  runCryptoEvidenceSuite,
  runHamiltonianSymplecticCheck,
  runRaveneyeEvaluation,
  type CryptoEvidenceSuiteReport,
  type RaveneyeEvaluationReport,
  type Sg9DocumentBundle,
} from '../utils/htosMathCrypto';
import {
  loadHtosFirestoreRecords,
  saveHtosCandidateToFirestore,
  saveHtosCheckpointToFirestore,
  type HtosCyclePhase,
  type PersistedHtosCandidate,
  type PersistedHtosCheckpoint,
} from '../utils/htosFirestore';
import {
  HtosGaiaViewport,
  type GaiaHardwareReport,
} from './HtosGaiaViewport';
import { HtosVerificationRaveneyePanels } from './HtosVerificationRaveneyePanels';
import { NexusIoKompressPanel } from './NexusIoKompressPanel';
import { NexusIoEngineV51Panel } from './NexusIoEngineV51Panel';

type HtosSubTab =
  | 'gaia'
  | 'omni'
  | 'ae'
  | 'math_crypto'
  | 'iokompress'
  | 'ioengine_v51'
  | 'raveneye'
  | 'sg9'
  | 'evolution'
  | 'integrity';

export interface HtosSynthesisStudioViewProps {
  firebaseUser: User | null;
  onRequestSignIn: () => void;
}

function shortHex(hex: string, n = 14): string {
  if (!hex) return '—';
  return hex.length <= n ? hex : `${hex.slice(0, n)}…`;
}

function fmtVec(v: [number, number, number, number]): string {
  return `[${v.map((x) => x.toFixed(4)).join(', ')}]`;
}

export const HtosSynthesisStudioView: React.FC<HtosSynthesisStudioViewProps> = ({
  firebaseUser,
  onRequestSignIn,
}) => {
  const [subTab, setSubTab] = useState<HtosSubTab>('gaia');
  const [canonicalState, setCanonicalState] = useState<HtosCanonicalState>(() =>
    createInitialHtosState()
  );
  const [operations, setOperations] = useState<HtosOperationRecord[]>([]);
  const [localCheckpoints, setLocalCheckpoints] = useState<
    Array<{ checkpointId: string; revision: number; summary: string; state: HtosCanonicalState; createdAt: string }>
  >([]);
  const [candidates, setCandidates] = useState<HtosEvolutionCandidateRecord[]>([]);
  const [cloudCheckpoints, setCloudCheckpoints] = useState<PersistedHtosCheckpoint[]>([]);
  const [cloudCandidates, setCloudCandidates] = useState<PersistedHtosCandidate[]>([]);

  const [omniReport, setOmniReport] = useState<OmniCodecReport | null>(null);
  const [virtualMounts, setVirtualMounts] = useState<OmniVirtualMountNode[]>([]);
  const [selectedMountUri, setSelectedMountUri] = useState<string>('omni://kernel/state');
  const [hardwareReport, setHardwareReport] = useState<GaiaHardwareReport | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(
    null
  );
  const [isBusy, setIsBusy] = useState(false);

  // Mathematical verification, Cryptographic KATs, RAVENEYE & SG-9 state
  const [coprimeSeedInput, setCoprimeSeedInput] = useState('1000003');
  const [arxSeedText, setArxSeedText] = useState('HT-OS-0.2::AE.SL6.DUALTRACE.4P::NEXUS-V2');
  const [hamiltonianSteps, setHamiltonianSteps] = useState(200);
  const [quarantinedEmails, setQuarantinedEmails] = useState<string[]>([]);
  const [promotionAuthorized, setPromotionAuthorized] = useState(false);
  const [verifyNonce, setVerifyNonce] = useState(0);
  const [cryptoReport, setCryptoReport] = useState<CryptoEvidenceSuiteReport | null>(null);
  const [raveneyeReport, setRaveneyeReport] = useState<RaveneyeEvaluationReport | null>(null);
  const [sg9Bundle, setSg9Bundle] = useState<Sg9DocumentBundle | null>(null);

  // Initialize genesis digest & initial OMNI/AE evaluations
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const initial = createInitialHtosState();
      const [digest, codec] = await Promise.all([
        computeCanonicalStateDigest(initial),
        runOmniLexiconRoundTrip(initial.omni.sampleSourceText),
      ]);
      if (!mounted) return;
      const hydrated: HtosCanonicalState = {
        ...initial,
        stateDigestSha256: digest,
        omni: {
          ...initial.omni,
          pinnedLexiconSha256: codec.lexiconPinnedSha256,
        },
      };
      setCanonicalState(hydrated);
      setOmniReport(codec);
      setLocalCheckpoints([
        {
          checkpointId: 'htchk-r0-genesis',
          revision: 0,
          summary: 'HT-OS 0.2 Genesis Canonical State',
          state: hydrated,
          createdAt: hydrated.updatedAt,
        },
      ]);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Load persisted Firestore checkpoints & evolution candidates when signed in
  const refreshCloudRecords = useCallback(async (uid: string) => {
    try {
      const data = await loadHtosFirestoreRecords(uid);
      setCloudCheckpoints(data.checkpoints);
      setCloudCandidates(data.candidates);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    if (!firebaseUser?.uid) {
      setCloudCheckpoints([]);
      setCloudCandidates([]);
      return;
    }
    void refreshCloudRecords(firebaseUser.uid);
  }, [firebaseUser?.uid, refreshCloudRecords]);

  // Always compute live Æ DualTrace 4P & Mathematical Correctness directly from canonical state
  const aeReport = useMemo(() => runAeDualTrace4P(canonicalState.ae), [canonicalState.ae]);

  const coprimeReport = useMemo(() => {
    const cleaned = coprimeSeedInput.replace(/[^0-9]/g, '');
    let parsed = 1000003n;
    try {
      if (cleaned.length > 0 && cleaned.length <= 15) {
        parsed = BigInt(cleaned);
      }
    } catch {
      parsed = 1000003n;
    }
    return runCoprimePrimeMatrixCheck(parsed);
  }, [coprimeSeedInput]);

  const arxReport = useMemo(() => runArx256ReversibilityCheck(arxSeedText), [arxSeedText]);

  const hamiltonianReport = useMemo(
    () => runHamiltonianSymplecticCheck(canonicalState.gaia.harmonicPhase, hamiltonianSteps, 0.02),
    [canonicalState.gaia.harmonicPhase, hamiltonianSteps]
  );

  // Keep OMNI codec, virtual mount, Cryptographic KATs, RAVENEYE & SG-9 bundle synchronized
  useEffect(() => {
    let active = true;
    void (async () => {
      const [codec, mounts] = await Promise.all([
        runOmniLexiconRoundTrip(canonicalState.omni.sampleSourceText),
        resolveOmniVirtualMounts(canonicalState, aeReport, candidates),
      ]);
      const canonicalSnapshot = canonicalJsonString({
        rev: canonicalState.revision,
        digest: canonicalState.stateDigestSha256,
        cyclePhase: canonicalState.cyclePhase,
        gaiaMode: canonicalState.gaia.mode,
      });
      const cryptoRes = await runCryptoEvidenceSuite(canonicalSnapshot);
      const ravenRes = await runRaveneyeEvaluation({
        state: canonicalState,
        aeReport,
        omniReport: codec,
        cryptoReport: cryptoRes,
        coprimeReport,
        arxReport,
        hamiltonianReport,
        quarantinedEmails,
      });
      const sg9Res = await generateSg9CanonicalDocuments({
        state: canonicalState,
        cryptoReport: cryptoRes,
        coprimeReport,
        arxReport,
        hamiltonianReport,
        raveneyeReport: ravenRes,
        promotionAuthorized,
        operatorEmail: firebaseUser?.email || 'LOCAL_SESSION',
      });

      if (!active) return;
      setOmniReport(codec);
      setVirtualMounts(mounts);
      setCryptoReport(cryptoRes);
      setRaveneyeReport(ravenRes);
      setSg9Bundle(sg9Res);
    })();
    return () => {
      active = false;
    };
  }, [
    canonicalState,
    aeReport,
    candidates,
    coprimeReport,
    arxReport,
    hamiltonianReport,
    quarantinedEmails,
    promotionAuthorized,
    firebaseUser?.email,
    verifyNonce,
  ]);

  const applyCanonicalTransition = useCallback(
    async (params: {
      operator: string;
      cyclePhase: HtosCyclePhase;
      parameters: Record<string, unknown>;
      mutator: (prev: HtosCanonicalState) => HtosCanonicalState;
      summary: string;
      createCheckpoint?: boolean;
    }) => {
      const { nextState, operation } = await executeCanonicalTransition({
        currentState: canonicalState,
        operator: params.operator,
        cyclePhase: params.cyclePhase,
        parameters: params.parameters,
        mutator: params.mutator,
        isAuthenticatedOperator: Boolean(firebaseUser),
        summary: params.summary,
      });

      setCanonicalState(nextState);
      setOperations((prev) => [operation, ...prev].slice(0, 80));

      if (params.createCheckpoint) {
        const checkpointId = `htchk-r${nextState.revision}-${Date.now().toString(36)}`;
        setLocalCheckpoints((prev) => [
          {
            checkpointId,
            revision: nextState.revision,
            summary: params.summary,
            state: nextState,
            createdAt: operation.timestamp,
          },
          ...prev,
        ]);

        if (firebaseUser?.uid) {
          const payloadWithoutImgs = {
            ...nextState,
            visualReferences: nextState.visualReferences.map((r) => ({
              ...r,
              dataUrl: '[STORED_LOCALLY_BY_DIGEST]',
            })),
          };
          await saveHtosCheckpointToFirestore(firebaseUser.uid, {
            checkpointId,
            architecture: nextState.architecture,
            revision: nextState.revision,
            parentRevision: nextState.parentRevision,
            cyclePhase: nextState.cyclePhase,
            operatorName: params.operator,
            inputStateDigest: operation.inputStateDigest,
            outputStateDigest: operation.outputStateDigest,
            contentIntegrityVerified: operation.contentIntegrityVerified,
            authenticityStatus: operation.authenticityStatus,
            authorizationStatus: operation.authorizationStatus,
            statePayloadJson: JSON.stringify(payloadWithoutImgs),
            summary: params.summary,
            clientTimestamp: operation.timestamp,
          }).catch(() => {});
          void refreshCloudRecords(firebaseUser.uid);
        }
        return { nextState, operation, checkpointId };
      }
      return { nextState, operation, checkpointId: undefined };
    },
    [canonicalState, firebaseUser, refreshCloudRecords]
  );

  const handleUpdateGaia = useCallback(
    (patch: Partial<GaiaRenderConfig>, summary: string) => {
      void applyCanonicalTransition({
        operator: 'gaia.update_scene_config',
        cyclePhase: 'SIMULATE',
        parameters: patch as Record<string, unknown>,
        mutator: (prev) => ({
          ...prev,
          gaia: { ...prev.gaia, ...patch },
        }),
        summary,
      });
    },
    [applyCanonicalTransition]
  );

  const handleCaptureVisualRef = useCallback(
    async (payload: {
      dataUrl: string;
      backendLabel: string;
      geometryMode: GaiaRenderConfig['mode'];
      recursionDepth: number;
    }) => {
      const sha256 = await sha256HexString(payload.dataUrl);
      const refId = `vref-r${canonicalState.revision}-${sha256.slice(0, 8)}`;
      const ref: HtosVisualReference = {
        refId,
        title: `GAIA ${payload.geometryMode.replace('_', ' ')} (Depth ${payload.recursionDepth})`,
        revision: canonicalState.revision,
        geometryMode: payload.geometryMode,
        recursionDepth: payload.recursionDepth,
        backendLabel: payload.backendLabel,
        sha256,
        dataUrl: payload.dataUrl,
        capturedAt: new Date().toISOString(),
      };
      await applyCanonicalTransition({
        operator: 'gaia.capture_visual_reference',
        cyclePhase: 'OBSERVE',
        parameters: { refId, sha256, geometryMode: payload.geometryMode },
        mutator: (prev) => ({
          ...prev,
          visualReferences: [ref, ...prev.visualReferences].slice(0, 12),
        }),
        summary: `Captured visual reference ${refId} (SHA-256 ${shortHex(sha256)}).`,
      });
      setNotice({
        tone: 'ok',
        text: `Captured Project Visual Reference ${refId} with revision provenance and SHA-256 digest.`,
      });
    },
    [applyCanonicalTransition, canonicalState.revision]
  );

  const handleUpdateOmniText = (nextText: string) => {
    void applyCanonicalTransition({
      operator: 'omni.encode_reversible_stream',
      cyclePhase: 'VERIFY',
      parameters: { byteLength: new TextEncoder().encode(nextText).length },
      mutator: (prev) => ({
        ...prev,
        omni: { ...prev.omni, sampleSourceText: nextText },
      }),
      summary: 'Updated OMNI source stream and verified ULEB128 reversible literal framing.',
    });
  };

  const handleUpdateAeParams = (patch: Partial<AeOperatorParams>, label: string) => {
    void applyCanonicalTransition({
      operator: 'ae.dualtrace_4p_execute',
      cyclePhase: 'VERIFY',
      parameters: patch as Record<string, unknown>,
      mutator: (prev) => ({
        ...prev,
        ae: { ...prev.ae, ...patch },
      }),
      summary: label,
    });
  };

  const handleRunEvolutionScenario = async (scenario: EvolutionScenarioSpec) => {
    setIsBusy(true);
    const result = await benchmarkEvolutionCandidate(canonicalState, scenario);
    setCandidates((prev) => [result, ...prev]);

    await applyCanonicalTransition({
      operator: 'evolution.evaluate_candidate',
      cyclePhase: result.regressionPassed ? 'MEASURE' : 'LEARN',
      parameters: {
        candidateId: result.candidateId,
        targetComponent: result.targetComponent,
        status: result.status,
      },
      mutator: (prev) => prev,
      summary: `${result.candidateName}: ${result.status}`,
    });

    if (firebaseUser?.uid) {
      await saveHtosCandidateToFirestore(firebaseUser.uid, {
        candidateId: result.candidateId,
        candidateName: result.candidateName,
        targetComponent: result.targetComponent,
        baseRevision: result.baseRevision,
        status: result.status,
        baselineScore: result.baselineScore,
        candidateScore: result.candidateScore,
        latencyDeltaMs: result.latencyDeltaMs,
        memoryDeltaKb: result.memoryDeltaKb,
        residualError: result.residualError,
        regressionPassed: result.regressionPassed,
        verificationNote: result.verificationNote,
      }).catch(() => {});
      void refreshCloudRecords(firebaseUser.uid);
    }

    setIsBusy(false);
    setNotice({
      tone: result.regressionPassed ? 'ok' : 'error',
      text: result.verificationNote,
    });
  };

  const handleApproveAndPromote = async (cand: HtosEvolutionCandidateRecord) => {
    if (cand.protectedTarget || !cand.regressionPassed || cand.status !== 'EVALUATED') return;
    setIsBusy(true);
    const { checkpointId } = await applyCanonicalTransition({
      operator: 'evolution.approve_and_promote',
      cyclePhase: 'CHECKPOINT',
      parameters: {
        candidateId: cand.candidateId,
        targetComponent: cand.targetComponent,
      },
      mutator: (prev) => ({
        ...prev,
        gaia: cand.proposedPatch ? { ...prev.gaia, ...cand.proposedPatch } : prev.gaia,
      }),
      summary: `Approved & promoted "${cand.candidateName}" with recoverable checkpoint.`,
      createCheckpoint: true,
    });

    const updated: HtosEvolutionCandidateRecord = {
      ...cand,
      status: 'PROMOTED',
      checkpointId,
      verificationNote: `${cand.verificationNote} Promoted under explicit operator approval (${checkpointId}).`,
      updatedAt: new Date().toISOString(),
    };
    setCandidates((prev) => prev.map((c) => (c.candidateId === cand.candidateId ? updated : c)));

    if (firebaseUser?.uid) {
      await saveHtosCandidateToFirestore(firebaseUser.uid, {
        candidateId: updated.candidateId,
        candidateName: updated.candidateName,
        targetComponent: updated.targetComponent,
        baseRevision: updated.baseRevision,
        status: updated.status,
        baselineScore: updated.baselineScore,
        candidateScore: updated.candidateScore,
        latencyDeltaMs: updated.latencyDeltaMs,
        memoryDeltaKb: updated.memoryDeltaKb,
        residualError: updated.residualError,
        regressionPassed: updated.regressionPassed,
        verificationNote: updated.verificationNote,
        checkpointId: updated.checkpointId,
      }).catch(() => {});
      void refreshCloudRecords(firebaseUser.uid);
    }

    setIsBusy(false);
    setNotice({
      tone: 'ok',
      text: `Promoted "${cand.candidateName}" and anchored recoverable checkpoint ${checkpointId}.`,
    });
  };

  const handleRollbackCheckpoint = async (
    checkpointId: string,
    targetState: HtosCanonicalState
  ) => {
    await applyCanonicalTransition({
      operator: 'kernel.rollback_checkpoint',
      cyclePhase: 'CHECKPOINT',
      parameters: { rollbackToCheckpoint: checkpointId, targetRevision: targetState.revision },
      mutator: () => ({
        ...targetState,
        visualReferences: canonicalState.visualReferences,
      }),
      summary: `Rolled canonical state back to checkpoint ${checkpointId} (rev #${targetState.revision}).`,
      createCheckpoint: true,
    });
    setNotice({
      tone: 'info',
      text: `Restored canonical state from recoverable checkpoint ${checkpointId}.`,
    });
  };

  const handleManualCheckpoint = async () => {
    setIsBusy(true);
    const { checkpointId } = await applyCanonicalTransition({
      operator: 'kernel.manual_checkpoint',
      cyclePhase: 'CHECKPOINT',
      parameters: { revision: canonicalState.revision },
      mutator: (prev) => prev,
      summary: `Explicit canonical state checkpoint at rev #${canonicalState.revision}.`,
      createCheckpoint: true,
    });
    setIsBusy(false);
    setNotice({
      tone: 'ok',
      text: firebaseUser
        ? `Saved immutable canonical checkpoint ${checkpointId} locally and to Firestore.`
        : `Saved local checkpoint ${checkpointId}. Sign in with Google to persist checkpoints to Firestore.`,
    });
  };

  const handleAdvanceCycle = () => {
    const idx = HTOS_OPERATING_CYCLE.indexOf(canonicalState.cyclePhase);
    const nextPhase = HTOS_OPERATING_CYCLE[(idx + 1) % HTOS_OPERATING_CYCLE.length];
    void applyCanonicalTransition({
      operator: 'kernel.advance_operating_cycle',
      cyclePhase: nextPhase,
      parameters: { from: canonicalState.cyclePhase, to: nextPhase },
      mutator: (prev) => prev,
      summary: `Operating cycle transitioned ${canonicalState.cyclePhase} → ${nextPhase}.`,
      createCheckpoint: nextPhase === 'CHECKPOINT',
    });
  };

  const activeMount = useMemo(
    () => virtualMounts.find((m) => m.uri === selectedMountUri) || virtualMounts[0] || null,
    [virtualMounts, selectedMountUri]
  );

  const exportCanonicalStateJson = () => {
    const blob = new Blob([JSON.stringify({ canonicalState, operations, candidates }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `htos-0.2-canonical-rev${canonicalState.revision}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Top Unified State Command Header */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span className="text-slate-900 dark:text-slate-100">{canonicalState.architecture}</span>
              <span>·</span>
              <span>{canonicalState.systemFamily}</span>
              <span>·</span>
              <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
                REV #{canonicalState.revision}
              </span>
              <span>·</span>
              <span className="font-mono">{shortHex(canonicalState.stateDigestSha256, 18)}</span>
            </div>

            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
              Hamiltonian Test — Master Synthesis Studio
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              One state. Multiple representations. Reversible transformations. Continuous evaluation.
              Verified evolution.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!firebaseUser && (
              <button
                type="button"
                onClick={onRequestSignIn}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Sign in for Cloud Checkpoints</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleManualCheckpoint()}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Checkpoint</span>
            </button>
            <button
              type="button"
              onClick={exportCanonicalStateJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Manifest</span>
            </button>
          </div>
        </div>

        {/* Separated Integrity · Authenticity · Authorization Strip (Section VIII) */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Content Integrity (SHA-256)
            </div>
            <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
              {omniReport?.exactByteMatch && aeReport.independentVerificationPassed
                ? 'VERIFIED · ROUND-TRIP EXACT'
                : 'ATTENTION · CHECK SUBSYSTEM'}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Authenticity Boundary
            </div>
            <div className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 truncate">
              {firebaseUser ? `VERIFIED (${firebaseUser.email})` : 'LOCAL_SESSION (Unauthenticated)'}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Authorization Policy
            </div>
            <div className="font-mono text-slate-900 dark:text-slate-100 mt-0.5">
              {canonicalState.protectedKernelComponents.length} Protected Kernel Guards Active
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Checkpoints & Persistence
            </div>
            <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {localCheckpoints.length} local · {cloudCheckpoints.length} Firestore
            </div>
          </div>
        </div>
      </section>

      {/* Section IX: 9-Stage Operating Cycle Ribbon */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Section IX · Operating Cycle ({canonicalState.cyclePhase})
          </span>
          <button
            type="button"
            onClick={handleAdvanceCycle}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 hover:underline cursor-pointer"
          >
            <span>Advance Cycle Phase</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-1.5">
          {HTOS_OPERATING_CYCLE.map((phase, idx) => {
            const active = canonicalState.cyclePhase === phase;
            return (
              <button
                key={phase}
                type="button"
                onClick={() =>
                  void applyCanonicalTransition({
                    operator: 'kernel.select_cycle_phase',
                    cyclePhase: phase,
                    parameters: { phase },
                    mutator: (prev) => prev,
                    summary: `Set operating cycle phase to ${phase}.`,
                  })
                }
                className={`px-2 py-2 rounded border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
                }`}
              >
                <div className="text-[10px] font-mono opacity-70">0{idx + 1}</div>
                <div className="text-[11px] font-semibold truncate">{phase}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Inline Status Notice */}
      {notice && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-md border text-xs ${
            notice.tone === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : notice.tone === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {(
          [
            { id: 'gaia', label: 'GAIA 3D Rendering', icon: Box },
            { id: 'omni', label: 'OMNI Mount & ULEB128', icon: Database },
            { id: 'ae', label: 'Æ DualTrace 4P', icon: GitBranch },
            { id: 'math_crypto', label: 'Math & Crypto KATs', icon: Hash },
            { id: 'iokompress', label: 'I/O-KOMPRESS v1.0', icon: Terminal },
            { id: 'ioengine_v51', label: 'I/O Engine V5.1', icon: Zap },
            { id: 'raveneye', label: 'RAVENEYE & Lineage', icon: Eye },
            { id: 'sg9', label: 'SG-9 Promotion Gate', icon: FileCheck2 },
            { id: 'evolution', label: 'Evolution & Rollback', icon: Sliders },
            { id: 'integrity', label: 'Canonical Ledger', icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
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
          TAB 1: GAIA 3D RENDERING & VISUAL REFERENCES (SECTIONS IV & VII)
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'gaia' && (
        <div className="space-y-5">
          <HtosGaiaViewport
            config={canonicalState.gaia}
            revision={canonicalState.revision}
            onUpdateConfig={handleUpdateGaia}
            onCaptureVisualReference={(payload) => void handleCaptureVisualRef(payload)}
            onHardwareReport={setHardwareReport}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Hardware Capability & Scene Graph Summary */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Hardware Capability Selection & Scene Graph
                </h2>
              </div>
              <dl className="space-y-2 text-xs font-mono">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Selected Backend</dt>
                  <dd className="text-slate-900 dark:text-slate-100 text-right">
                    {hardwareReport?.backend || 'Probing WebGL2…'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">GPU Renderer</dt>
                  <dd className="text-slate-700 dark:text-slate-300 text-right truncate max-w-[240px]">
                    {hardwareReport?.rendererName || '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">WebGPU Support</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {hardwareReport?.webGpuAvailable ? 'Available' : 'WebGL2 Active Fallback'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Max Texture / Anisotropy</dt>
                  <dd className="text-slate-900 dark:text-slate-100 tabular-nums">
                    {hardwareReport?.maxTextureSize || 4096}px · {hardwareReport?.maxAnisotropy || 4}x
                  </dd>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <dt className="text-slate-500 dark:text-slate-400">Harmonic Phase (λ)</dt>
                  <dd className="text-slate-900 dark:text-slate-100 tabular-nums">
                    {canonicalState.gaia.harmonicPhase.toFixed(4)}
                  </dd>
                </div>
              </dl>
              <label className="block space-y-1 pt-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Coupled Hamiltonian Harmonic Phase (λ)
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={canonicalState.gaia.harmonicPhase}
                  onChange={(e) =>
                    handleUpdateGaia(
                      { harmonicPhase: Number(e.target.value) },
                      `Adjusted Hamiltonian harmonic phase λ=${e.target.value}.`
                    )
                  }
                  className="w-full"
                />
              </label>
            </div>

            {/* Section VII: Project Visual References with Provenance */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Project Visual References ({canonicalState.visualReferences.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Deterministic in-session visual artifacts with revision identity and SHA-256
                    provenance (zero external image search dependency).
                  </p>
                </div>
              </div>

              {canonicalState.visualReferences.length === 0 ? (
                <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-md p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Use <strong>Capture Visual Ref</strong> in the GAIA bottom control dock to record
                  a canonical visual reference artifact with SHA-256 digest and revision provenance.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {canonicalState.visualReferences.map((ref) => (
                    <div
                      key={ref.refId}
                      className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-slate-50 dark:bg-slate-950/60"
                    >
                      <img
                        src={ref.dataUrl}
                        alt={ref.title}
                        className="w-full h-36 object-cover border-b border-slate-200 dark:border-slate-800"
                      />
                      <div className="p-3 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {ref.title}
                          </span>
                          <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400 shrink-0">
                            REV #{ref.revision}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {ref.refId} · SHA-256 {shortHex(ref.sha256, 14)}
                        </div>
                        <a
                          href={ref.dataUrl}
                          download={`${ref.refId}.png`}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-800 dark:text-slate-200 hover:underline pt-0.5"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download PNG Artifact</span>
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          TAB 2: OMNI VIRTUAL MOUNT & ULEB128 LEXICON (SECTION V)
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'omni' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Virtual Mount & Datasource Resolver */}
            <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  OMNI Virtual Mount & Datasource Resolver
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Canonical read-only resource access bound directly to rev #{canonicalState.revision}.
                </p>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {virtualMounts.map((node) => {
                  const selected = activeMount?.uri === node.uri;
                  return (
                    <button
                      key={node.uri}
                      type="button"
                      onClick={() => setSelectedMountUri(node.uri)}
                      className={`w-full text-left px-4 py-3 text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'bg-slate-100 dark:bg-slate-800/80'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {node.uri}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {node.mountPoint} · {node.byteSize} B · {shortHex(node.sha256, 12)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Resolved Resource Content */}
            <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              {activeMount && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {activeMount.uri}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {activeMount.mediaType} · SHA-256 {activeMount.sha256}
                      </div>
                    </div>
                  </div>
                  <pre className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-auto max-h-[300px]">
                    {activeMount.preview}
                  </pre>
                </>
              )}
            </section>
          </div>

          {/* Reversible ULEB128 Lexicon + Literal Framing Codec */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Versioned Lexicon ({omniReport?.lexiconRevision || 'omni-lexicon/v0.2.1'}) &
                  Reversible ULEB128 Literal Framing
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Known tokens encode as <span className="font-mono">0x01 + ULEB128(id)</span>;
                  unknown tokens and arbitrary UTF-8 bytes preserve exact source bytes via{' '}
                  <span className="font-mono">0x00 + ULEB128(len) + raw_bytes</span>.
                </p>
              </div>
              {omniReport && (
                <div className="text-right font-mono text-[11px]">
                  <div
                    className={
                      omniReport.exactByteMatch
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : 'font-semibold text-rose-700 dark:text-rose-400'
                    }
                  >
                    {omniReport.exactByteMatch
                      ? 'BYTE-EXACT SHA-256 VERIFIED'
                      : 'DIGEST MISMATCH'}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Pinned Lexicon: {shortHex(omniReport.lexiconPinnedSha256, 16)}
                  </div>
                </div>
              )}
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Source Input Stream (Edit freely — includes known tokens, unknown symbols, and raw
                UTF-8)
              </span>
              <textarea
                rows={3}
                value={canonicalState.omni.sampleSourceText}
                onChange={(e) => handleUpdateOmniText(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </label>

            {omniReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
                    <div className="text-[10px] text-slate-500 uppercase">Original → Encoded</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {omniReport.originalByteLength} B → {omniReport.encodedByteLength} B (
                      {omniReport.compressionRatio}x)
                    </div>
                  </div>
                  <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
                    <div className="text-[10px] text-slate-500 uppercase">Lexicon / Literal Frames</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {omniReport.knownTokenCount} tokens · {omniReport.literalFrameCount} literals
                    </div>
                  </div>
                  <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
                    <div className="text-[10px] text-slate-500 uppercase">Expected SHA-256</div>
                    <div className="text-slate-800 dark:text-slate-200 mt-0.5 truncate">
                      {shortHex(omniReport.expectedSha256, 18)}
                    </div>
                  </div>
                  <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
                    <div className="text-[10px] text-slate-500 uppercase">Reconstructed SHA-256</div>
                    <div className="text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                      {shortHex(omniReport.reconstructedSha256, 18)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Encoded Byte Stream (Hex)
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all">
                    {omniReport.encodedHexPreview}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Reversible Frame Breakdown ({omniReport.frames.length} frames)
                    </div>
                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-[11px] font-mono">
                      {omniReport.frames.map((f) => (
                        <div key={f.index} className="px-3 py-1.5 flex items-center justify-between gap-2">
                          <span
                            className={
                              f.kind === 'LEXICON_TOKEN'
                                ? 'text-teal-700 dark:text-teal-400 font-semibold'
                                : 'text-amber-700 dark:text-amber-400'
                            }
                          >
                            {f.kind === 'LEXICON_TOKEN' ? `TOK#${f.tokenId}` : 'LITERAL'}
                          </span>
                          <span className="text-slate-800 dark:text-slate-200 truncate flex-1">
                            {JSON.stringify(f.text)}
                          </span>
                          <span className="text-slate-500 shrink-0">{f.encodedBytes.length}B</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Pinned Lexicon Table ({OMNI_LEXICON_V021.length} entries · ULEB128 IDs)
                    </div>
                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-[11px] font-mono">
                      {OMNI_LEXICON_V021.map((entry) => (
                        <div key={entry.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                          <span className="text-slate-500 w-12">ID {entry.id}</span>
                          <span className="text-slate-900 dark:text-slate-100 flex-1">{entry.token}</span>
                          <span className="text-slate-500 uppercase">{entry.category}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          TAB 3: Æ PAIRED PROCESSING — AE.SL6.DUALTRACE.4P (SECTION VI)
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'ae' && (
        <div className="space-y-5">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Æ Paired Execution · {aeReport.protocol}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Four-lane paired processing preserving explicit orientation, polarity, reverse
                  composition order, invertible symplectic operators, and bounded residuals.
                </p>
              </div>
              <div
                className={`text-xs font-mono font-semibold ${
                  aeReport.independentVerificationPassed
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {aeReport.independentVerificationPassed
                  ? 'INDEPENDENT VERIFICATION PASSED'
                  : 'INVERSE VERIFICATION REJECTED'}
              </div>
            </div>

            {/* Operator Parameter Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md p-4 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-mono block">
                  O1 Rotation θ ({canonicalState.ae.theta.toFixed(3)} rad)
                </span>
                <input
                  type="range"
                  min={0}
                  max={3.14159}
                  step={0.05}
                  value={canonicalState.ae.theta}
                  onChange={(e) =>
                    handleUpdateAeParams({ theta: Number(e.target.value) }, 'Updated Æ O1 rotation θ.')
                  }
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-mono block">
                  O2 Shear α ({canonicalState.ae.shear.toFixed(2)})
                </span>
                <input
                  type="range"
                  min={-1.5}
                  max={1.5}
                  step={0.05}
                  value={canonicalState.ae.shear}
                  onChange={(e) =>
                    handleUpdateAeParams({ shear: Number(e.target.value) }, 'Updated Æ O2 shear α.')
                  }
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-mono block">
                  O3 Scale κ ({canonicalState.ae.scale.toFixed(2)})
                </span>
                <input
                  type="range"
                  min={0.4}
                  max={2.5}
                  step={0.05}
                  value={canonicalState.ae.scale}
                  onChange={(e) =>
                    handleUpdateAeParams({ scale: Number(e.target.value) }, 'Updated Æ O3 scaling κ.')
                  }
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600 dark:text-slate-400 font-mono block">
                  O4 Kick φ ({canonicalState.ae.phaseShift.toFixed(2)})
                </span>
                <input
                  type="range"
                  min={-1.0}
                  max={1.0}
                  step={0.04}
                  value={canonicalState.ae.phaseShift}
                  onChange={(e) =>
                    handleUpdateAeParams(
                      { phaseShift: Number(e.target.value) },
                      'Updated Æ O4 symplectic kick φ.'
                    )
                  }
                  className="w-full"
                />
              </label>
              <div className="flex flex-col justify-center">
                <label className="inline-flex items-center gap-2 text-xs text-rose-700 dark:text-rose-400 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={canonicalState.ae.injectInvalidInverse}
                    onChange={(e) =>
                      handleUpdateAeParams(
                        { injectInvalidInverse: e.target.checked },
                        e.target.checked
                          ? 'Injected invalid inverse bias to test Æ residual rejection.'
                          : 'Restored mathematically exact Æ inverse operators.'
                      )
                    }
                  />
                  <span>Test Invalid Inverse</span>
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Proves residual gate rejects broken inverses
                </span>
              </div>
            </div>

            <div className="text-xs font-mono text-slate-700 dark:text-slate-300">
              {aeReport.summary}
            </div>

            {/* Four-Lane DualTrace Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {aeReport.lanes.map((lane) => (
                <div
                  key={lane.laneId}
                  className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2.5 bg-white dark:bg-slate-950/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {lane.label} · Order{' '}
                        <span className="font-mono text-teal-700 dark:text-teal-400">
                          {lane.sequenceOrder}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Orientation {lane.orientation} · Polarity ({lane.polarity}) · det(J)=
                        {lane.jacobianDet.toFixed(1)}
                      </div>
                    </div>
                    {lane.verified ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                  </div>

                  <div className="text-[11px] font-mono space-y-1 text-slate-600 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-2">
                    <div>In: {fmtVec(lane.inputVector)}</div>
                    <div className="text-slate-900 dark:text-slate-100">
                      Out: {fmtVec(lane.outputVector)}
                    </div>
                    {lane.residualL2 !== null && (
                      <div
                        className={
                          lane.verified
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : 'text-rose-700 dark:text-rose-400 font-semibold'
                        }
                      >
                        L2 Recovery Residual: {lane.residualL2.toExponential(3)} (bound{' '}
                        {aeReport.maxResidualBound.toExponential(0)})
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-200 dark:border-slate-800 pt-2 space-y-1 text-[11px] font-mono">
                    {lane.stepTrace.map((st) => (
                      <div key={st.step} className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-400">
                        <span className="truncate">{st.step}</span>
                        <span className="tabular-nums shrink-0">{fmtVec(st.vector)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          TAB 4: EVOLUTION, BASELINES & ROLLBACK (SECTION III)
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'evolution' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Candidate Generator */}
            <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Generate & Benchmark Isolated Candidates
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Candidates are evaluated with real measured latency, memory, stability, and
                  regression evidence. Protected kernel targets are blocked automatically.
                </p>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                {EVOLUTION_SCENARIOS.map((sc) => {
                  const isProtected = canonicalState.protectedKernelComponents.includes(
                    sc.targetComponent
                  );
                  return (
                    <div key={sc.id} className="p-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {sc.name}
                        </div>
                        {isProtected && (
                          <Lock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        Target: {sc.targetComponent}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{sc.description}</p>
                      <button
                        type="button"
                        onClick={() => void handleRunEvolutionScenario(sc)}
                        disabled={isBusy}
                        className="mt-1 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 rounded-md disabled:opacity-50 cursor-pointer"
                      >
                        Run Measured Benchmark
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Candidate Evaluation Ledger (Preserving Failed Experiments) */}
            <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Evolution Records ({candidates.length} session · {cloudCandidates.length} cloud)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Failed candidates are permanently preserved as experimental records. Promotion
                    requires explicit operator authorization + checkpoint.
                  </p>
                </div>
              </div>

              {candidates.length === 0 ? (
                <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-md p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Run any candidate benchmark on the left to observe baseline vs candidate evidence,
                  experimental failure preservation, and protected kernel enforcement.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                  {candidates.map((c) => (
                    <div key={c.candidateId} className="p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {c.candidateName}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {c.targetComponent} · base rev #{c.baseRevision}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold uppercase ${
                            c.status === 'PROMOTED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : c.status === 'EVALUATED'
                                ? 'text-sky-700 dark:text-sky-400'
                                : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                        <span>
                          Score: {c.baselineScore} → {c.candidateScore}
                        </span>
                        <span>Latency Δ: {c.latencyDeltaMs >= 0 ? '+' : ''}{c.latencyDeltaMs}ms</span>
                        <span>Memory Δ: {c.memoryDeltaKb >= 0 ? '+' : ''}{c.memoryDeltaKb}KB</span>
                        <span>Residual: {c.residualError.toExponential(2)}</span>
                      </div>

                      <p className="text-slate-600 dark:text-slate-400">{c.verificationNote}</p>

                      {c.status === 'EVALUATED' && c.regressionPassed && (
                        <button
                          type="button"
                          onClick={() => void handleApproveAndPromote(c)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 rounded-md cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Approve & Promote with Checkpoint</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Recoverable Checkpoints & Rollback */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Recoverable Checkpoints ({localCheckpoints.length})
                </h3>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                  {localCheckpoints.map((chk) => (
                    <div
                      key={chk.checkpointId}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {chk.checkpointId} · REV #{chk.revision}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          {chk.summary}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRollbackCheckpoint(chk.checkpointId, chk.state)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-800 dark:text-slate-200 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Rollback</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          TAB 5: CANONICAL STATE & INTEGRITY LEDGER (SECTIONS II & VIII)
      ════════════════════════════════════════════════════════════════════════ */}
      {subTab === 'integrity' && (
        <div className="space-y-5">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Canonical State Operation Ledger ({operations.length} transitions)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Every operation records input digest, operator, parameters, output digest, and
                  separated integrity/authenticity/authorization evidence.
                </p>
              </div>
            </div>

            {operations.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Interact with GAIA rendering controls, OMNI encoding, Æ DualTrace parameters, or
                Evolution benchmarks to record verifiable canonical transitions.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[380px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50 dark:bg-slate-950/50">
                      <th className="py-2 px-4 font-semibold">Rev / Phase</th>
                      <th className="py-2 px-4 font-semibold">Operator & Summary</th>
                      <th className="py-2 px-4 font-semibold">Input → Output Digest</th>
                      <th className="py-2 px-4 font-semibold">Integrity / Auth</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {operations.map((op) => (
                      <tr key={op.opId}>
                        <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            #{op.parentRevision} → #{op.revision}
                          </div>
                          <div className="text-[11px] text-slate-500">{op.cyclePhase}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                            {op.operator}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400">
                            {op.summary}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          <div>In: {shortHex(op.inputStateDigest, 14)}</div>
                          <div>Out: {shortHex(op.outputStateDigest, 14)}</div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] whitespace-nowrap">
                          <div className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            {op.verificationResult}
                          </div>
                          <div className="text-slate-500">
                            {op.authenticityStatus} · {op.authorizationStatus}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Firestore Immutable Checkpoints ({cloudCheckpoints.length})
                </h3>
                {firebaseUser && (
                  <button
                    type="button"
                    onClick={() => void refreshCloudRecords(firebaseUser.uid)}
                    className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Sync</span>
                  </button>
                )}
              </div>
              {cloudCheckpoints.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {firebaseUser
                    ? 'No Firestore checkpoints saved yet. Click Save Checkpoint or promote an evaluated candidate.'
                    : 'Sign in with Google to persist HT-OS 0.2 checkpoints and evolution records in Firestore.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md max-h-64 overflow-y-auto text-xs">
                  {cloudCheckpoints.map((chk) => (
                    <div key={chk.checkpointId} className="p-3 space-y-0.5">
                      <div className="flex items-center justify-between font-mono">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {chk.checkpointId} (rev #{chk.revision})
                        </span>
                        <span className="text-[11px] text-teal-700 dark:text-teal-400">
                          {chk.cyclePhase}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">{chk.summary}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        Digest {shortHex(chk.outputStateDigest, 20)} · {chk.authenticityStatus}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-2.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Canonical State Manifest (JSON)
                </h3>
              </div>
              <pre className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-auto max-h-64">
                {JSON.stringify(
                  {
                    ...canonicalState,
                    visualReferences: canonicalState.visualReferences.map((r) => ({
                      refId: r.refId,
                      revision: r.revision,
                      sha256: r.sha256,
                    })),
                  },
                  null,
                  2
                )}
              </pre>
            </section>
          </div>
        </div>
      )}

      {(subTab === 'math_crypto' || subTab === 'raveneye' || subTab === 'sg9') && (
        <HtosVerificationRaveneyePanels
          activeTab={subTab}
          cryptoReport={cryptoReport}
          coprimeReport={coprimeReport}
          arxReport={arxReport}
          hamiltonianReport={hamiltonianReport}
          raveneyeReport={raveneyeReport}
          sg9Bundle={sg9Bundle}
          coprimeSeedInput={coprimeSeedInput}
          onChangeCoprimeSeed={setCoprimeSeedInput}
          arxSeedText={arxSeedText}
          onChangeArxSeedText={setArxSeedText}
          hamiltonianSteps={hamiltonianSteps}
          onChangeHamiltonianSteps={setHamiltonianSteps}
          quarantinedEmails={quarantinedEmails}
          onToggleQuarantineEmail={(email) => {
            setQuarantinedEmails((prev) =>
              prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]
            );
            setNotice({
              tone: 'info',
              text: `Updated RAVENEYE read-only access watchlist for ${email}. Local Firestore remains strictly owner-scoped.`,
            });
          }}
          promotionAuthorized={promotionAuthorized}
          onAuthorizeSg9Promotion={() => {
            setPromotionAuthorized(true);
            void applyCanonicalTransition({
              operator: 'sg9.authorize_promotion',
              cyclePhase: 'APPROVE',
              parameters: {
                sg9Status: 'PROJECT-APPROVED',
                bundleSha256: sg9Bundle?.bundleManifestSha256 || '',
              },
              mutator: (prev) => prev,
              summary: 'Explicit operator authorization granted for SG-9 5-document canonical promotion.',
              createCheckpoint: true,
            });
            setNotice({
              tone: 'ok',
              text: 'SG-9 Promotion authorized by operator and anchored to a recoverable canonical checkpoint.',
            });
          }}
          onHoldSg9Promotion={() => {
            setPromotionAuthorized(false);
            setNotice({
              tone: 'info',
              text: 'SG-9 Promotion returned to PROMOTION_HELD pending next review.',
            });
          }}
          onReverifyAll={() => {
            setVerifyNonce((n) => n + 1);
            setNotice({
              tone: 'ok',
              text: 'Re-executed SHA-256, Double-SHA-256, BLAKE2b-256 KATs, Midpoint Hash Stability, and RAVENEYE observations.',
            });
          }}
        />
      )}

      {subTab === 'iokompress' && (
        <NexusIoKompressPanel
          onAuditCompleted={(summary) => {
            setNotice({ tone: 'ok', text: summary });
          }}
        />
      )}

      {subTab === 'ioengine_v51' && (
        <NexusIoEngineV51Panel
          onAuditCompleted={(summary) => {
            setNotice({ tone: 'ok', text: summary });
          }}
        />
      )}
    </div>
  );
};
