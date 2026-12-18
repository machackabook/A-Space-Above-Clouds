import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  Download,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  AzazelCommittedState,
  AzazelFaultMode,
  AzazelPipelineExecution,
  AzazelReceipt,
  AzazelRunParams,
  executeAzazelSequentialPipeline,
  GENESIS_COMMITTED_STATE,
} from '../utils/azazelSequentialEngine';
import {
  appendAzazelReceiptToFirestore,
  appendLocalAzazelReceipt,
  listAzazelReceiptsFromFirestore,
  loadLocalAzazelReceipts,
  loadLocalCommittedState,
  saveLocalCommittedState,
} from '../utils/azazelReceiptFirestore';
import { testGaiaFirestoreConnection } from '../utils/gaiaFirestore';
import { AzazelGodModeMonolithPanel } from './AzazelGodModeMonolithPanel';

export interface AzazelSequentialViewProps {
  authUser: User | null;
  onSignIn?: () => void;
  onOpenInCodeLab?: (title: string, content: string, mode: 'html' | 'javascript' | 'markdown') => void;
}

type WorkbenchTab = 'gates' | 'artifacts' | 'receipts';
type ArtifactKind = 'webgl' | 'json' | 'mjs' | 'py';

const DEFAULT_PARAMS: AzazelRunParams = {
  seedLabel: 'AZAZEL::SEQUENTIAL holonomy unitary lattice frame',
  latticeModulus: 16,
  curvatureKappa: 0.7854,
  recursiveDepth: 2,
  proofEpsilon: 1e-4,
  commutatorBound: 2.25,
  faultMode: 'none',
  commitIfVerified: true,
};

function formatMatrix3(M: number[][]): string {
  return M.map(
    (row) => `[ ${row.map((v) => (v >= 0 ? ` ${v.toFixed(5)}` : v.toFixed(5))).join('  ')} ]`
  ).join('\n');
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const AzazelSequentialView: React.FC<AzazelSequentialViewProps> = ({
  authUser,
  onSignIn,
  onOpenInCodeLab,
}) => {
  const [params, setParams] = useState<AzazelRunParams>(DEFAULT_PARAMS);
  const [committedState, setCommittedState] = useState<AzazelCommittedState>(() =>
    loadLocalCommittedState()
  );
  const [receipts, setReceipts] = useState<AzazelReceipt[]>(() => loadLocalAzazelReceipts());
  const [execution, setExecution] = useState<AzazelPipelineExecution | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('gates');
  const [artifactKind, setArtifactKind] = useState<ArtifactKind>('webgl');
  const [studioMode, setStudioMode] = useState<'sequential' | 'monolith'>('sequential');
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  // Firestore receipt sync state
  const [cloudStatus, setCloudStatus] = useState<string>('Local ledger active');
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // WebGL Viewport state & refs
  const glContainerRef = useRef<HTMLDivElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [orbitPaused, setOrbitPaused] = useState(false);
  const [hudAngleDeg, setHudAngleDeg] = useState(0);
  const resetCameraFnRef = useRef<(() => void) | null>(null);
  const orbitPausedRef = useRef(false);
  const executionRef = useRef<AzazelPipelineExecution | null>(null);
  const committedRef = useRef<AzazelCommittedState>(committedState);

  useEffect(() => {
    orbitPausedRef.current = orbitPaused;
  }, [orbitPaused]);

  useEffect(() => {
    executionRef.current = execution;
  }, [execution]);

  useEffect(() => {
    committedRef.current = committedState;
  }, [committedState]);

  // Initial dry verification run on mount so viewport and outputs are populated immediately
  useEffect(() => {
    let cancelled = false;
    const headHash =
      receipts.length > 0
        ? receipts[receipts.length - 1].receiptHash
        : GENESIS_COMMITTED_STATE.stateHash;
    void executeAzazelSequentialPipeline(
      { ...DEFAULT_PARAMS, commitIfVerified: false },
      committedState,
      headHash,
      receipts.length + 1
    ).then((res) => {
      if (!cancelled) {
        setExecution(res);
      }
    });
    return () => {
      cancelled = true;
    };
    // Only run initial seed computation once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load owner Firestore receipts when authenticated
  useEffect(() => {
    if (!authUser?.uid) {
      setCloudStatus('Sign in to sync append-only receipts to Firestore');
      return;
    }
    let active = true;
    setIsSyncingCloud(true);
    void testGaiaFirestoreConnection()
      .then((conn) => {
        if (!conn.ok) throw new Error(conn.detail);
        return listAzazelReceiptsFromFirestore(authUser.uid);
      })
      .then((cloudReceipts) => {
        if (!active) return;
        if (cloudReceipts.length > 0) {
          setReceipts((prev) => {
            const byHash = new Map<string, AzazelReceipt>();
            for (const r of prev) byHash.set(r.receiptHash, r);
            for (const r of cloudReceipts) byHash.set(r.receiptHash, r);
            return Array.from(byHash.values()).sort((a, b) => a.sequenceIndex - b.sequenceIndex);
          });
        }
        setCloudStatus(`Firestore synced (${cloudReceipts.length} remote receipts)`);
      })
      .catch((err) => {
        if (!active) return;
        setCloudStatus(err instanceof Error ? err.message : 'Firestore sync unavailable');
      })
      .finally(() => {
        if (active) setIsSyncingCloud(false);
      });
    return () => {
      active = false;
    };
  }, [authUser?.uid]);

  const handleRunPipeline = useCallback(
    async (overrideParams?: Partial<AzazelRunParams>) => {
      const effectiveParams: AzazelRunParams = {
        ...params,
        ...overrideParams,
      };
      setIsRunning(true);
      try {
        const currentPrior = committedState;
        const headHash =
          receipts.length > 0
            ? receipts[receipts.length - 1].receiptHash
            : GENESIS_COMMITTED_STATE.stateHash;
        const nextSeq =
          receipts.length > 0
            ? receipts[receipts.length - 1].sequenceIndex + 1
            : 1;

        const result = await executeAzazelSequentialPipeline(
          effectiveParams,
          currentPrior,
          headHash,
          nextSeq
        );
        setExecution(result);

        if (result.decision === 'COMMITTED') {
          setCommittedState(result.nextCommittedState);
          saveLocalCommittedState(result.nextCommittedState);
        }

        if (result.receipt) {
          const updatedReceipts = appendLocalAzazelReceipt(result.receipt);
          setReceipts(updatedReceipts);
          if (authUser?.uid) {
            setIsSyncingCloud(true);
            void appendAzazelReceiptToFirestore(authUser.uid, result.receipt)
              .then(() => {
                setCloudStatus(`Receipt #${result.receipt!.sequenceIndex} appended to Firestore`);
              })
              .catch((err) => {
                setCloudStatus(
                  err instanceof Error ? err.message : 'Cloud append failed; kept locally'
                );
              })
              .finally(() => setIsSyncingCloud(false));
          }
        }
      } finally {
        setIsRunning(false);
      }
    },
    [authUser?.uid, committedState, params, receipts]
  );

  const handlePreset = (presetId: 'nominal' | 'high_curvature' | 'fault_ortho' | 'fault_blowup') => {
    if (presetId === 'nominal') {
      const next: AzazelRunParams = {
        ...DEFAULT_PARAMS,
        seedLabel: 'AZAZEL::SEQUENTIAL holonomy unitary lattice frame',
        latticeModulus: 16,
        curvatureKappa: 0.7854,
        recursiveDepth: 2,
        faultMode: 'none',
        commitIfVerified: true,
      };
      setParams(next);
      void handleRunPipeline(next);
    } else if (presetId === 'high_curvature') {
      const next: AzazelRunParams = {
        ...params,
        seedLabel: 'AZAZEL::CURVATURE high-geodesic transport',
        curvatureKappa: 1.95,
        recursiveDepth: 3,
        commutatorBound: 2.5,
        faultMode: 'none',
        commitIfVerified: true,
      };
      setParams(next);
      void handleRunPipeline(next);
    } else if (presetId === 'fault_ortho') {
      const next: AzazelRunParams = {
        ...params,
        faultMode: 'break_orthogonality',
        commitIfVerified: true,
      };
      setParams(next);
      void handleRunPipeline(next);
    } else {
      const next: AzazelRunParams = {
        ...params,
        faultMode: 'spectral_blowup',
        commitIfVerified: true,
      };
      setParams(next);
      void handleRunPipeline(next);
    }
  };

  // Real Three.js / WebGL2 Holonomy Manifold & Discrete Lattice Stage
  useEffect(() => {
    const container = glContainerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 420);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b12');
    scene.fog = new THREE.FogExp2('#070b12', 0.045);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    const camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || 640) / (container.clientHeight || 420),
      0.1,
      100
    );
    camera.position.set(3.4, 2.35, 3.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.0;
    controls.maxDistance = 12.0;

    resetCameraFnRef.current = () => {
      camera.position.set(3.4, 2.35, 3.8);
      controls.target.set(0, 0, 0);
      controls.update();
    };

    // Three-point studio lighting
    const keyLight = new THREE.DirectionalLight('#fff8eb', 1.8);
    keyLight.position.set(4, 6, 5);
    const fillLight = new THREE.AmbientLight('#7dd3fc', 0.45);
    const rimLight = new THREE.DirectionalLight('#06b6d4', 1.4);
    rimLight.position.set(-5, 3, -4);
    scene.add(keyLight, fillLight, rimLight);

    // Coordinate reference grid
    const grid = new THREE.GridHelper(6, 16, '#1e293b', '#0f172a');
    grid.position.y = -1.25;
    scene.add(grid);

    // 1. Discrete Projection Lattice Plane (SEQ²[0])
    const projGroup = new THREE.Group();
    const latticeGeom = new THREE.BufferGeometry();
    const latticePositions = new Float32Array(125 * 3);
    let idx = 0;
    for (let ix = -2; ix <= 2; ix++) {
      for (let iy = -2; iy <= 2; iy++) {
        for (let iz = -2; iz <= 2; iz++) {
          latticePositions[idx++] = ix * 0.42;
          latticePositions[idx++] = iy * 0.42;
          latticePositions[idx++] = iz * 0.42;
        }
      }
    }
    latticeGeom.setAttribute('position', new THREE.BufferAttribute(latticePositions, 3));
    const latticePoints = new THREE.Points(
      latticeGeom,
      new THREE.PointsMaterial({ color: '#64748b', size: 0.045, transparent: true, opacity: 0.65 })
    );
    projGroup.add(latticePoints);

    // Projection subspace disc
    const projDisc = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.0, 64),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.35,
      })
    );
    projGroup.add(projDisc);
    scene.add(projGroup);

    // 2. Continuous Holonomy Loop Curve (SEQ²[1])
    const loopPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const s = (i / 64) * Math.PI * 2;
      loopPts.push(new THREE.Vector3(Math.cos(s), Math.sin(s), 0.35 * Math.sin(2 * s)));
    }
    const loopGeom = new THREE.BufferGeometry().setFromPoints(loopPts);
    const loopLine = new THREE.Line(
      loopGeom,
      new THREE.LineBasicMaterial({ color: '#06b6d4' })
    );
    scene.add(loopLine);

    // Holonomy transformed SO(3) polyhedron
    const holoMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.68, 1),
      new THREE.MeshStandardMaterial({
        color: '#0891b2',
        metalness: 0.55,
        roughness: 0.28,
        wireframe: true,
      })
    );
    scene.add(holoMesh);

    // Prior preserved state ghost mesh (visible contrast when rejected or transitioning)
    const priorMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.72, 0),
      new THREE.MeshBasicMaterial({
        color: '#94a3b8',
        wireframe: true,
        transparent: true,
        opacity: 0.25,
      })
    );
    scene.add(priorMesh);

    // Parallel transport probe bead traveling the holonomy loop
    const probeBead = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 16, 16),
      new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#f59e0b', emissiveIntensity: 0.5 })
    );
    scene.add(probeBead);

    const frameAxes = new THREE.AxesHelper(1.1);
    holoMesh.add(frameAxes);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const m4 = new THREE.Matrix4();
    const priorM4 = new THREE.Matrix4();
    let rafId = 0;
    let lastHudUpdate = 0;

    const animate = (nowMs: number) => {
      rafId = requestAnimationFrame(animate);
      const activeExec = executionRef.current;
      const activeCommit = committedRef.current;

      const t = prefersReduced || orbitPausedRef.current ? 0 : nowMs * 0.00075;

      // Apply composed matrix (SEQ²∘SEQ²) to holoMesh
      const C = activeExec?.composition.composedMatrix3x3 || activeCommit.composedMatrix3x3;
      const H = activeExec?.seq1.holonomyMatrix3x3 || activeCommit.holonomyMatrix3x3;
      const P = activeExec?.seq0.projectionMatrix3x3 || activeCommit.projectionMatrix3x3;
      const priorH = activeCommit.holonomyMatrix3x3;

      m4.set(
        H[0][0], H[0][1], H[0][2], 0,
        H[1][0], H[1][1], H[1][2], 0,
        H[2][0], H[2][1], H[2][2], 0,
        0, 0, 0, 1
      );
      holoMesh.setRotationFromMatrix(m4);
      holoMesh.rotateY(t * 0.5);

      const scaleTarget = activeExec && !activeExec.allGatesPassed ? 1.18 : 1.0;
      holoMesh.scale.setScalar(scaleTarget);
      const holoMat = holoMesh.material as THREE.MeshStandardMaterial;
      holoMat.color.set(activeExec && !activeExec.allGatesPassed ? '#ef4444' : '#06b6d4');

      // Apply prior committed matrix to ghost mesh
      priorM4.set(
        priorH[0][0], priorH[0][1], priorH[0][2], 0,
        priorH[1][0], priorH[1][1], priorH[1][2], 0,
        priorH[2][0], priorH[2][1], priorH[2][2], 0,
        0, 0, 0, 1
      );
      priorMesh.setRotationFromMatrix(priorM4);

      // Update projection ring orientation from P
      const pAxis = new THREE.Vector3(P[0][0] - P[2][2], P[1][0], P[2][1]).normalize();
      if (pAxis.lengthSq() > 0.01) {
        projDisc.lookAt(pAxis);
      }

      // Update holonomy loop curve vertices from seq1 samples
      const samples = activeExec?.seq1.loopSamples;
      if (samples && samples.length > 3) {
        const arr = loopGeom.attributes.position.array as Float32Array;
        const count = Math.min(64, samples.length);
        for (let i = 0; i <= 64; i++) {
          const smp = samples[i % count];
          arr[i * 3] = smp.x * 1.25;
          arr[i * 3 + 1] = smp.z * 1.25;
          arr[i * 3 + 2] = smp.y * 1.25;
        }
        loopGeom.attributes.position.needsUpdate = true;

        const probeIdx = Math.floor(((nowMs * 0.025) % count + count) % count);
        const pSmp = samples[probeIdx];
        probeBead.position.set(pSmp.x * 1.25, pSmp.z * 1.25, pSmp.y * 1.25);
      }

      // Project lattice nodes dynamically with C (composed matrix)
      const latArr = latticeGeom.attributes.position.array as Float32Array;
      let li = 0;
      for (let ix = -2; ix <= 2; ix++) {
        for (let iy = -2; iy <= 2; iy++) {
          for (let iz = -2; iz <= 2; iz++) {
            const bx = ix * 0.36;
            const by = iy * 0.36;
            const bz = iz * 0.36;
            latArr[li++] = C[0][0] * bx + C[0][1] * by + C[0][2] * bz;
            latArr[li++] = C[1][0] * bx + C[1][1] * by + C[1][2] * bz;
            latArr[li++] = C[2][0] * bx + C[2][1] * by + C[2][2] * bz;
          }
        }
      }
      latticeGeom.attributes.position.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);

      if (nowMs - lastHudUpdate > 200) {
        lastHudUpdate = nowMs;
        const angleRad = activeExec?.seq1.geodesicAngleRad ?? activeCommit.geodesicAngleRad;
        setHudAngleDeg(Number(((angleRad * 180) / Math.PI).toFixed(2)));
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  const activeArtifactContent = useMemo(() => {
    if (!execution) return '';
    switch (artifactKind) {
      case 'webgl':
        return execution.artifacts.webglHtml;
      case 'json':
        return execution.artifacts.jsonManifest;
      case 'mjs':
        return execution.artifacts.mjsModule;
      case 'py':
        return execution.artifacts.pyVerifier;
    }
  }, [artifactKind, execution]);

  const activeArtifactFilename = useMemo(() => {
    const rev = execution?.nextCommittedState.revision ?? committedState.revision;
    switch (artifactKind) {
      case 'webgl':
        return `azazel-holonomy-rev${rev}.html`;
      case 'json':
        return `azazel-state-rev${rev}.json`;
      case 'mjs':
        return `azazel-sequential-rev${rev}.mjs`;
      case 'py':
        return `azazel-verify-rev${rev}.py`;
    }
  }, [artifactKind, committedState.revision, execution?.nextCommittedState.revision]);

  const handleCopyArtifact = async () => {
    if (!activeArtifactContent) return;
    await navigator.clipboard.writeText(activeArtifactContent);
    setCopiedNotice(`Copied ${activeArtifactFilename}`);
    setTimeout(() => setCopiedNotice(null), 2000);
  };

  const handleDownloadAllArtifacts = () => {
    if (!execution) return;
    const rev = execution.nextCommittedState.revision;
    downloadTextFile(`azazel-holonomy-rev${rev}.html`, execution.artifacts.webglHtml, 'text/html');
    downloadTextFile(`azazel-state-rev${rev}.json`, execution.artifacts.jsonManifest, 'application/json');
    downloadTextFile(`azazel-sequential-rev${rev}.mjs`, execution.artifacts.mjsModule, 'text/javascript');
    downloadTextFile(`azazel-verify-rev${rev}.py`, execution.artifacts.pyVerifier, 'text/x-python');
  };

  const chainContinuityOk = useMemo(() => {
    for (let i = 1; i < receipts.length; i++) {
      if (receipts[i].prevReceiptHash !== receipts[i - 1].receiptHash) {
        return false;
      }
    }
    return true;
  }, [receipts]);

  const stageSteps = useMemo(() => {
    const passed = execution?.allGatesPassed ?? true;
    const decision = execution?.decision ?? 'VERIFIED_DRY_RUN';
    return [
      {
        code: 'SEQ²[0]',
        title: 'Discrete projection',
        meta: execution
          ? `M=${params.latticeModulus} · Parity ${execution.seq0.parityBits} · ΔE=${execution.seq0.pythagoreanDefect.toExponential(2)}`
          : 'Quantized lattice subspace',
        status: 'ready' as const,
      },
      {
        code: 'SEQ²[1]',
        title: 'Continuous holonomy',
        meta: execution
          ? `θ=${execution.seq1.geodesicAngleRad.toFixed(4)} rad · det(H)=${execution.seq1.determinant.toFixed(5)}`
          : 'SO(3) parallel transport loop',
        status: 'ready' as const,
      },
      {
        code: 'SEQ²∘SEQ²',
        title: 'Recursive composition',
        meta: execution
          ? `Depth r=${execution.composition.depth} · ρ=${execution.composition.spectralRadiusEstimate.toFixed(5)} · ‖[P,H]‖=${execution.composition.commutatorNorm.toFixed(4)}`
          : 'Operator product & commutator',
        status: 'ready' as const,
      },
      {
        code: 'SEQ².verify',
        title: 'Mathematical proof gates',
        meta: execution
          ? `${execution.gates.filter((g) => g.passed).length}/${execution.gates.length} gates satisfied`
          : '5 invariant checks',
        status: passed ? ('pass' as const) : ('fail' as const),
      },
      {
        code: passed ? 'SEQ².commit' : 'FAIL → REJECT',
        title: passed ? 'Atomic promotion' : 'Reject & preserve prior state',
        meta:
          decision === 'COMMITTED'
            ? `Promoted to rev ${committedState.revision} (${committedState.stateHash.slice(0, 12)}…)`
            : decision === 'REJECTED'
              ? `Preserved rev ${committedState.revision} (${committedState.stateHash.slice(0, 12)}…)`
              : `Dry run verified against rev ${committedState.revision}`,
        status: passed ? ('pass' as const) : ('fail' as const),
      },
      {
        code: 'ARTIFACTS',
        title: 'WEBGL + JSON + MJS + PY',
        meta: execution
          ? `Digest ${execution.artifacts.artifactsDigest.slice(0, 12)}…`
          : '4 synchronized targets',
        status: 'ready' as const,
      },
      {
        code: 'RECEIPT',
        title: 'Nexus append-only receipt',
        meta: `${receipts.length} immutable record(s) · Chain ${chainContinuityOk ? 'intact' : 'broken'}`,
        status: 'ready' as const,
      },
    ];
  }, [chainContinuityOk, committedState.revision, committedState.stateHash, execution, params.latticeModulus, receipts.length]);

  return (
    <div className="min-h-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-4 md:p-6 space-y-4">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
          <button
            type="button"
            onClick={() => setStudioMode('sequential')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              studioMode === 'sequential'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Sequential Holonomy Engine
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('monolith')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              studioMode === 'monolith'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            AZAZEL::GODMODE Monolith V_Omega
          </button>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {studioMode === 'sequential'
            ? 'SO(3) discrete-continuous proof gates & append-only receipt ledger'
            : '144-node Multiverse Mesh, Lyra/Veo hotkeys, 963/432 Hz tone & Fossil Ledger'}
        </span>
      </div>

      {studioMode === 'monolith' && <AzazelGodModeMonolithPanel />}

      <div className={studioMode === 'sequential' ? 'space-y-5' : 'hidden'}>
        {/* Top Telemetry Ribbon */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <h1 className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              AZAZEL::SEQUENTIAL
            </h1>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
            Committed Rev {committedState.revision}
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
            {committedState.stateHash.slice(0, 16)}…
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          {execution?.allGatesPassed !== false ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Proof Gates Nominal
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              Rejected · Prior State Preserved
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handlePreset('nominal')}
            className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            Nominal Loop
          </button>
          <button
            type="button"
            onClick={() => handlePreset('high_curvature')}
            className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            High Curvature
          </button>
          <button
            type="button"
            onClick={() => handlePreset('fault_ortho')}
            className="px-3 py-1.5 text-xs font-medium bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            Test Reject: SO(3) Fault
          </button>
          <button
            type="button"
            onClick={() => handlePreset('fault_blowup')}
            className="px-3 py-1.5 text-xs font-medium bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            Test Reject: Blowup
          </button>
        </div>
      </div>

      {/* Asymmetric Split Console: Left Pipeline & Parameters + Main WebGL & Proof Workbench */}
      <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-5 items-start">
        {/* Left Control & Pipeline Column */}
        <div className="space-y-4">
          {/* Sequential Pipeline Flow */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-wide text-slate-700 dark:text-slate-200">
                Sequential Execution Graph
              </h2>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                7 stages
              </span>
            </div>

            <div className="space-y-1">
              {stageSteps.map((step, index) => (
                <React.Fragment key={step.code}>
                  <div
                    className={`px-3 py-2 rounded border text-xs ${
                      step.status === 'fail'
                        ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-900 dark:text-rose-200'
                        : step.status === 'pass'
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                          : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[11px]">{step.code}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {step.title}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                      {step.meta}
                    </div>
                  </div>
                  {index < stageSteps.length - 1 && (
                    <div className="flex justify-center py-0.5 text-slate-400 dark:text-slate-600">
                      <ArrowDown className="w-3 h-3" />
                    </div>
                  )}
                </React.Fragment>
              ))}
            </div>
          </section>

          {/* Operator Calibration Parameters */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-3.5">
            <h2 className="text-xs font-semibold tracking-wide text-slate-700 dark:text-slate-200">
              Operator Calibration
            </h2>

            <div className="space-y-1">
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                Sequence Seed Label
              </label>
              <input
                type="text"
                value={params.seedLabel}
                onChange={(e) => setParams((p) => ({ ...p, seedLabel: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Modulus M</span>
                  <span className="font-mono tabular-nums font-medium">{params.latticeModulus}</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={64}
                  step={2}
                  value={params.latticeModulus}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, latticeModulus: Number(e.target.value) }))
                  }
                  className="w-full accent-cyan-600"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Depth r</span>
                  <span className="font-mono tabular-nums font-medium">{params.recursiveDepth}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={1}
                  value={params.recursiveDepth}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, recursiveDepth: Number(e.target.value) }))
                  }
                  className="w-full accent-cyan-600"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">Holonomy Curvature κ</span>
                <span className="font-mono tabular-nums font-medium">
                  {params.curvatureKappa.toFixed(4)} rad
                </span>
              </div>
              <input
                type="range"
                min={0.05}
                max={2.5}
                step={0.05}
                value={params.curvatureKappa}
                onChange={(e) =>
                  setParams((p) => ({ ...p, curvatureKappa: Number(e.target.value) }))
                }
                className="w-full accent-cyan-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs text-slate-600 dark:text-slate-400">
                  Gate Tolerance ε
                </label>
                <select
                  value={params.proofEpsilon}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, proofEpsilon: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-900 dark:text-slate-100"
                >
                  <option value={1e-6}>1e-6</option>
                  <option value={1e-4}>1e-4</option>
                  <option value={1e-3}>1e-3</option>
                  <option value={1e-2}>1e-2</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-slate-600 dark:text-slate-400">
                  Fault Injection
                </label>
                <select
                  value={params.faultMode}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, faultMode: e.target.value as AzazelFaultMode }))
                  }
                  className="w-full px-2.5 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-900 dark:text-slate-100"
                >
                  <option value="none">None (Nominal)</option>
                  <option value="break_orthogonality">Break SO(3)</option>
                  <option value="spectral_blowup">Spectral Blowup</option>
                  <option value="quantization_overflow">Energy Drift</option>
                  <option value="stale_parent_hash">Stale Parent Hash</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void handleRunPipeline({ commitIfVerified: true })}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-cyan-600 hover:bg-cyan-700 text-white rounded whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isRunning ? 'Verifying…' : 'Execute & Commit'}</span>
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void handleRunPipeline({ commitIfVerified: false })}
                className="px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                Verify Only
              </button>
            </div>
          </section>
        </div>

        {/* Main Viewport & Workbench Column */}
        <div className="space-y-5 min-w-0">
          {/* WebGL Holonomy & Discrete Projection Stage */}
          <section className="relative bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div
              ref={glContainerRef}
              className="w-full h-[380px] md:h-[420px] cursor-crosshair"
            />

            {(webglUnavailable || webglLost) && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center space-y-2">
                <AlertTriangle className="w-6 h-6 text-amber-400" />
                <p className="text-sm font-medium text-slate-100">
                  {webglLost
                    ? 'WebGL context temporarily suspended'
                    : 'WebGL2 renderer unavailable in this browser context'}
                </p>
                <p className="text-xs text-slate-400 max-w-md">
                  Proof gates, matrix states, and exportable HTML/JSON/MJS/PY bundles remain active below.
                </p>
              </div>
            )}

            {/* Top-left Precision Telemetry HUD */}
            <div className="pointer-events-none absolute top-3 left-3 bg-slate-950/75 backdrop-blur-sm border border-white/10 rounded px-3 py-2 text-xs text-slate-100 space-y-1">
              <div className="font-mono tabular-nums font-semibold text-cyan-300">
                WebGL2 Holonomy Manifold · θ = {hudAngleDeg.toFixed(2)}°
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-300">
                {execution
                  ? `ρ(Φ^${execution.composition.depth}) = ${execution.composition.spectralRadiusEstimate.toFixed(5)} · ‖[P,H]‖_F = ${execution.composition.commutatorNorm.toFixed(4)}`
                  : 'Initializing operator frame…'}
              </div>
              <div className="text-[11px] text-slate-400">
                Cyan wireframe: candidate frame · Ghost frame: preserved rev {committedState.revision}
              </div>
            </div>

            {/* Top-right Controls */}
            <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
              <button
                type="button"
                onClick={() => setOrbitPaused((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-slate-950/80 hover:bg-slate-900 text-slate-100 border border-white/15 rounded whitespace-nowrap cursor-pointer"
              >
                {orbitPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{orbitPaused ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                type="button"
                onClick={() => resetCameraFnRef.current?.()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-slate-950/80 hover:bg-slate-900 text-slate-100 border border-white/15 rounded whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset View</span>
              </button>
            </div>
          </section>

          {/* Workbench Tabs */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded">
                <button
                  type="button"
                  onClick={() => setWorkbenchTab('gates')}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    workbenchTab === 'gates'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Proof Gates & State
                </button>
                <button
                  type="button"
                  onClick={() => setWorkbenchTab('artifacts')}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    workbenchTab === 'artifacts'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  WEBGL + JSON + MJS + PY
                </button>
                <button
                  type="button"
                  onClick={() => setWorkbenchTab('receipts')}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                    workbenchTab === 'receipts'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Append-Only Receipts ({receipts.length})
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Database className="w-3.5 h-3.5" />
                <span className="truncate max-w-[260px]">{cloudStatus}</span>
                {!authUser && onSignIn && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="text-cyan-600 dark:text-cyan-400 hover:underline font-medium whitespace-nowrap cursor-pointer"
                  >
                    Sign in
                  </button>
                )}
              </div>
            </div>

            {/* Tab 1: Mathematical Proof Gates & Prior/Committed Matrices */}
            {workbenchTab === 'gates' && execution && (
              <div className="p-4 space-y-5">
                {execution.decision === 'REJECTED' && (
                  <div className="flex items-start gap-3 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded text-xs text-rose-900 dark:text-rose-200">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <div className="space-y-1">
                      <div className="font-semibold">
                        FAIL → Candidate Rejected · Prior State Preserved (Rev {execution.priorState.revision})
                      </div>
                      <div className="font-mono tabular-nums text-[11px]">
                        Rejected candidate {execution.candidateStateHash.slice(0, 18)}… · Authoritative state remains {execution.priorState.stateHash.slice(0, 18)}…
                      </div>
                    </div>
                  </div>
                )}

                {execution.decision === 'COMMITTED' && (
                  <div className="flex items-start gap-3 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded text-xs text-emerald-900 dark:text-emerald-200">
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <div className="space-y-1">
                      <div className="font-semibold">
                        SEQ².commit Atomic Promotion Completed → Revision {execution.nextCommittedState.revision}
                      </div>
                      <div className="font-mono tabular-nums text-[11px]">
                        Prior {execution.priorState.stateHash.slice(0, 14)}… → Committed {execution.nextCommittedState.stateHash.slice(0, 14)}…
                      </div>
                    </div>
                  </div>
                )}

                {/* Proof Gate Table */}
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Gate</th>
                        <th className="py-2.5 px-3 font-medium">Mathematical Condition</th>
                        <th className="py-2.5 px-3 font-medium text-right">Measured</th>
                        <th className="py-2.5 px-3 font-medium text-right">Bound</th>
                        <th className="py-2.5 px-3 font-medium">Verdict</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {execution.gates.map((gate) => (
                        <tr key={gate.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40">
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-semibold text-[11px] text-slate-900 dark:text-slate-100">
                              {gate.id}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {gate.name}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            <div>{gate.formula}</div>
                            <div className="text-slate-500 dark:text-slate-400 mt-0.5">{gate.detail}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {gate.measured}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {gate.comparator} {gate.threshold}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {gate.passed ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Pass
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium">
                                <XCircle className="w-3.5 h-3.5" />
                                Fail
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Live Operator Tensors */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="border border-slate-200 dark:border-slate-800 rounded p-3 bg-slate-50 dark:bg-slate-950">
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                      SEQ²[0] Projection P
                    </div>
                    <pre className="font-mono tabular-nums text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto">
                      {formatMatrix3(execution.seq0.projectionMatrix3x3)}
                    </pre>
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded p-3 bg-slate-50 dark:bg-slate-950">
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                      SEQ²[1] Holonomy H ∈ SO(3)
                    </div>
                    <pre className="font-mono tabular-nums text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto">
                      {formatMatrix3(execution.seq1.holonomyMatrix3x3)}
                    </pre>
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded p-3 bg-slate-50 dark:bg-slate-950">
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                      SEQ²∘SEQ² Composed Φ^{execution.composition.depth}
                    </div>
                    <pre className="font-mono tabular-nums text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto">
                      {formatMatrix3(execution.composition.composedMatrix3x3)}
                    </pre>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Synchronized WEBGL + JSON + MJS + PY Artifacts */}
            {workbenchTab === 'artifacts' && execution && (
              <div className="p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded">
                    {(['webgl', 'json', 'mjs', 'py'] as ArtifactKind[]).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => setArtifactKind(kind)}
                        className={`px-3 py-1.5 text-xs font-mono uppercase rounded whitespace-nowrap cursor-pointer ${
                          artifactKind === kind
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {kind}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {copiedNotice && (
                      <span className="text-xs text-emerald-700 dark:text-emerald-400">
                        {copiedNotice}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCopyArtifact()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded whitespace-nowrap cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </button>
                    {onOpenInCodeLab && (artifactKind === 'webgl' || artifactKind === 'mjs') && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenInCodeLab(
                            activeArtifactFilename,
                            activeArtifactContent,
                            artifactKind === 'webgl' ? 'html' : 'javascript'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded whitespace-nowrap cursor-pointer"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>Open in Code Lab</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          activeArtifactFilename,
                          activeArtifactContent,
                          'text/plain;charset=utf-8'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-700 text-white rounded whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download {activeArtifactFilename}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadAllArtifacts}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-cyan-600 hover:bg-cyan-700 text-white rounded whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download All 4</span>
                    </button>
                  </div>
                </div>

                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Synthesized against committed rev {execution.nextCommittedState.revision} · Bundle SHA-256: {execution.artifacts.artifactsDigest.slice(0, 24)}…
                </div>

                <pre className="p-4 bg-slate-950 text-slate-100 border border-slate-800 rounded font-mono text-xs overflow-x-auto max-h-[380px] leading-relaxed">
                  {activeArtifactContent}
                </pre>
              </div>
            )}

            {/* Tab 3: Nexus Append-Only Receipt Ledger */}
            {workbenchTab === 'receipts' && (
              <div className="p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Immutable hash-chained execution log ({receipts.length} receipt(s)) ·{' '}
                    <span className={chainContinuityOk ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-rose-600 font-medium'}>
                      {chainContinuityOk ? 'Hash chain verified' : 'Chain mismatch detected'}
                    </span>
                    {isSyncingCloud && ' · Syncing…'}
                  </div>
                  <button
                    type="button"
                    disabled={receipts.length === 0}
                    onClick={() =>
                      downloadTextFile(
                        `nexus-azazel-receipts-${Date.now()}.json`,
                        JSON.stringify(receipts, null, 2),
                        'application/json'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded whitespace-nowrap disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Receipt Ledger</span>
                  </button>
                </div>

                {receipts.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded">
                    No receipts appended yet. Click Execute & Commit or trigger a proof-gate fault test to append an immutable receipt.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                        <tr>
                          <th className="py-2 px-3 font-medium">Seq</th>
                          <th className="py-2 px-3 font-medium">Decision</th>
                          <th className="py-2 px-3 font-medium">Gates</th>
                          <th className="py-2 px-3 font-medium">State Transition</th>
                          <th className="py-2 px-3 font-medium">Receipt SHA-256</th>
                          <th className="py-2 px-3 font-medium">Summary</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {[...receipts].reverse().map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-950/40">
                            <td className="py-2.5 px-3 font-mono tabular-nums font-medium">
                              #{r.sequenceIndex}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {r.decision === 'COMMITTED' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Committed (rev {r.revisionAfter})
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium">
                                  <XCircle className="w-3.5 h-3.5" />
                                  Rejected (kept rev {r.revisionAfter})
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">
                              {r.gatesPassed}/{r.gatesTotal}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                              {r.priorStateHash.slice(0, 8)} → {r.resultingStateHash.slice(0, 8)}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-cyan-700 dark:text-cyan-400">
                              {r.receiptHash.slice(0, 14)}…
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 max-w-xs truncate">
                              {r.summary}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
      </div>
    </div>
  );
};
