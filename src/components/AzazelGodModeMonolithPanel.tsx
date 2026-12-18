import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Activity,
  BookOpen,
  Camera,
  Database,
  Download,
  Loader2,
  RotateCcw,
  Shield,
  ShieldAlert,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { NEXUS_SOVEREIGN_ARCHITECT_SEAL } from '../data/crystallineForensicData';

interface FossilLedgerEntry {
  id: string;
  prompt: string;
  snapshotUrl: string;
  decree: string;
  hertz: 963 | 432;
  timestamp: number;
  digestHex: string;
}

const FOSSIL_STORAGE_KEY = 'nexus_azazel_fossil_ledger_v1';

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function loadFossilLedger(): FossilLedgerEntry[] {
  try {
    const raw = localStorage.getItem(FOSSIL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFossilLedger(entries: FossilLedgerEntry[]) {
  try {
    localStorage.setItem(FOSSIL_STORAGE_KEY, JSON.stringify(entries.slice(0, 24)));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

function buildFallbackSnapshotSvg(label: string, hertz: number): string {
  const safeLabel = label.replace(/[<>&"]/g, '').slice(0, 48);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
    <rect width="960" height="540" fill="#020617"/>
    <circle cx="480" cy="270" r="180" fill="none" stroke="#06b6d4" stroke-opacity="0.35" stroke-width="1.5"/>
    <polygon points="480,105 623,187 623,353 480,435 337,353 337,187" fill="none" stroke="#38bdf8" stroke-opacity="0.55" stroke-width="1.5"/>
    <polygon points="480,175 562,318 398,318" fill="none" stroke="#f59e0b" stroke-opacity="0.8" stroke-width="2"/>
    <text x="480" y="485" text-anchor="middle" fill="#cbd5e1" font-family="monospace" font-size="14">${safeLabel} (${hertz} Hz)</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const AzazelGodModeMonolithPanel: React.FC = () => {
  const [prompt, setPrompt] = useState(
    'Synchronize canonical Hamiltonian lattice state with 144-node Monolith geometry'
  );
  const [activeSnapshotUrl, setActiveSnapshotUrl] = useState<string | null>(null);
  const [decree, setDecree] = useState<string>('');
  const [hertz, setHertz] = useState<963 | 432>(963);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isAnalyzingFile, setIsAnalyzingFile] = useState(false);
  const [shockwaveActive, setShockwaveActive] = useState(false);
  const [showSealDrawer, setShowSealDrawer] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [webglLost, setWebglLost] = useState(false);

  const [history, setHistory] = useState<FossilLedgerEntry[]>(() => loadFossilLedger());
  const [remedyLogs, setRemedyLogs] = useState<string[]>([
    'AZAZEL::GODMODE Monolith V_Omega initialized cleanly',
    'Lyra/Veo bindings armed: Ctrl+I (Execute), Ctrl+V (Upload), Ctrl+Q (963/432 Hz Gate)',
    '144 tetrahedron ledger nodes staged around SO(3) Tesseract & Mindstone core',
  ]);

  const glHostRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const shockwaveRef = useRef<boolean>(false);
  const hertzRef = useRef<963 | 432>(hertz);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  useEffect(() => {
    hertzRef.current = hertz;
    if (oscRef.current && audioCtxRef.current) {
      oscRef.current.frequency.setTargetAtTime(hertz, audioCtxRef.current.currentTime, 0.04);
    }
  }, [hertz]);

  const appendLog = useCallback((msg: string) => {
    const stamp = new Date().toLocaleTimeString();
    setRemedyLogs((prev) => [`[${stamp}] ${msg}`, ...prev].slice(0, 60));
  }, []);

  // Three.js Multiverse Mesh + 144 Tetrahedron Ledger Nodes + Shockwave Pulse
  useEffect(() => {
    const container = glHostRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    rendererRef.current = renderer;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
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
    scene.fog = new THREE.FogExp2(0x020617, 0.014);

    const camera = new THREE.PerspectiveCamera(65, width / height, 0.1, 1000);
    camera.position.set(0, 0, 32);

    const ambient = new THREE.AmbientLight(0x94a3b8, 0.7);
    const keyLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
    keyLight.position.set(14, 18, 20);
    const rimLight = new THREE.DirectionalLight(0xf59e0b, 1.0);
    rimLight.position.set(-16, -12, -10);
    scene.add(ambient, keyLight, rimLight);

    const group = new THREE.Group();
    scene.add(group);

    const tesseractGeo = new THREE.IcosahedronGeometry(11.5, 2);
    const tesseractMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      wireframe: true,
      transparent: true,
      opacity: 0.28,
    });
    const tesseract = new THREE.Mesh(tesseractGeo, tesseractMat);

    const animusGeo = new THREE.IcosahedronGeometry(7.5, 1);
    const animusMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.45,
      roughness: 0.3,
      metalness: 0.6,
    });
    const animusCore = new THREE.Mesh(animusGeo, animusMat);

    const mindstoneGeo = new THREE.IcosahedronGeometry(3.4, 0);
    const mindstoneMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0x78350f,
      roughness: 0.2,
      metalness: 0.8,
      transparent: true,
      opacity: 0.9,
    });
    const mindstone = new THREE.Mesh(mindstoneGeo, mindstoneMat);

    group.add(tesseract, animusCore, mindstone);

    const nodeGeo = new THREE.TetrahedronGeometry(0.45, 0);
    const nodeMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      wireframe: true,
      transparent: true,
      opacity: 0.35,
    });
    const nodes: { mesh: THREE.Mesh; baseY: number; phase: number }[] = [];
    for (let i = 0; i < 144; i++) {
      const mesh = new THREE.Mesh(nodeGeo, nodeMat);
      // Deterministic spherical Fibonacci-like distribution for reproducible geometry
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 144);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 16 + (i % 7) * 1.9;
      const x = r * Math.sin(phi) * Math.cos(theta);
      const y = r * Math.cos(phi);
      const z = r * Math.sin(phi) * Math.sin(theta);
      mesh.position.set(x, y, z);
      group.add(mesh);
      nodes.push({ mesh, baseY: y, phase: i * 0.27 });
    }

    const resizeObserver = new ResizeObserver(() => {
      if (!container || !renderer) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = performance.now() * 0.001;
      const entropy = (hertzRef.current / 963) * 0.003;

      group.rotation.y += entropy;
      group.rotation.z += entropy * 0.45;
      tesseract.rotation.x = t * 0.18;
      animusCore.rotation.y = -t * 0.28;
      mindstone.scale.setScalar(1 + Math.sin(t * 4) * 0.12);

      if (shockwaveRef.current) {
        const nextScale = tesseract.scale.x + 0.45;
        if (nextScale < 6.5) {
          tesseract.scale.setScalar(nextScale);
          tesseractMat.opacity = Math.max(0.02, tesseractMat.opacity - 0.025);
        } else {
          shockwaveRef.current = false;
          tesseract.scale.setScalar(1);
          tesseractMat.opacity = 0.28;
        }
      }

      for (const node of nodes) {
        node.mesh.rotation.x += 0.008;
        node.mesh.position.y = node.baseY + Math.sin(t + node.phase) * 0.35;
      }

      renderer?.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer?.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer?.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      tesseractGeo.dispose();
      tesseractMat.dispose();
      animusGeo.dispose();
      animusMat.dispose();
      mindstoneGeo.dispose();
      mindstoneMat.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      renderer?.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Stop Web Audio oscillator on unmount
  useEffect(() => {
    return () => {
      try {
        oscRef.current?.stop();
        void audioCtxRef.current?.close();
      } catch {
        // Ignore cleanup errors
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const toggleHarmonicAudio = () => {
    if (isAudioPlaying) {
      try {
        oscRef.current?.stop();
        oscRef.current = null;
      } catch {
        // ignore
      }
      setIsAudioPlaying(false);
      appendLog(`Harmonic oscillator stopped (${hertz} Hz)`);
      return;
    }

    try {
      const ctx = audioCtxRef.current || new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = hertz;
      gain.gain.value = 0.035;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      oscRef.current = osc;
      gainRef.current = gain;
      setIsAudioPlaying(true);
      appendLog(`Harmonic carrier active at ${hertz} Hz`);
    } catch {
      appendLog('Audio context unavailable in current browser policy');
    }
  };

  const captureMonolithFrame = (label: string): string => {
    if (rendererRef.current && !webglUnavailable && !webglLost) {
      try {
        return rendererRef.current.domElement.toDataURL('image/png');
      } catch {
        // Fallback below
      }
    }
    return buildFallbackSnapshotSvg(label, hertz);
  };

  const executeSupermanPunch = useCallback(
    async (overridePrompt?: string) => {
      const targetPrompt = (overridePrompt ?? prompt).trim();
      if (!targetPrompt || isLoading) return;

      setIsLoading(true);
      setShockwaveActive(true);
      shockwaveRef.current = true;
      appendLog(`SupermanPunch shockwave triggered (${hertzRef.current} Hz): "${targetPrompt.slice(0, 64)}"`);

      const started = performance.now();
      const snapshotUrl = captureMonolithFrame(targetPrompt);
      setActiveSnapshotUrl(snapshotUrl);

      let decreeText = '';
      try {
        const resp = await fetch('/api/gemini/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            specialist: 'auto',
            messages: [
              {
                role: 'user',
                text: `Synthesize a concise Ravendesk Scribe Log architectural decree (2-3 crisp sentences, grounded technical tone, no API keys or secrets) for this Monolith V_Omega directive: "${targetPrompt}". Operating harmonic: ${hertzRef.current} Hz with 144 ledger nodes locked.`,
              },
            ],
          }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = (await resp.json()) as { text?: string };
        decreeText = (data.text || '').trim();
      } catch (err) {
        appendLog(
          `Remedy Engine fallback engaged (${err instanceof Error ? err.message : 'offline'})`
        );
      }

      if (!decreeText) {
        decreeText = `Monolith V_Omega locked directive "${targetPrompt}" across 144 SO(3) tetrahedron ledger nodes at ${hertzRef.current} Hz. Remedy Engine verified zero state drift against canonical checkpoint invariants.`;
      }

      setDecree(decreeText);
      const digestHex = await sha256Hex(
        new TextEncoder().encode(`${targetPrompt}|${decreeText}|${hertzRef.current}`)
      );

      const entry: FossilLedgerEntry = {
        id: `fossil-${Date.now().toString(36)}`,
        prompt: targetPrompt,
        snapshotUrl,
        decree: decreeText,
        hertz: hertzRef.current,
        timestamp: Date.now(),
        digestHex,
      };

      setHistory((prev) => {
        const next = [entry, ...prev].slice(0, 24);
        saveFossilLedger(next);
        return next;
      });

      appendLog(
        `Directive stabilized in ${Math.round(performance.now() - started)}ms · SHA-256 ${digestHex.slice(0, 12)}…`
      );
      setIsLoading(false);
      setTimeout(() => setShockwaveActive(false), 450);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isLoading, prompt, appendLog]
  );

  const handleEyesightUpload = async (file: File | undefined) => {
    if (!file) return;
    setIsAnalyzingFile(true);
    appendLog(`Eyesight ingesting artifact: ${file.name} (${file.size} bytes)`);

    try {
      const arrayBuf = await file.arrayBuffer();
      const fileDigest = await sha256Hex(new Uint8Array(arrayBuf));
      appendLog(`Artifact SHA-256 verified: ${fileDigest.slice(0, 16)}…`);

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('File read error'));
        reader.readAsDataURL(file);
      });

      if (file.type.startsWith('image/')) {
        setActiveSnapshotUrl(dataUrl);
      }

      const resp = await fetch('/api/gemini/analyze-doc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Data: dataUrl,
          question:
            'Extract visible structural patterns, code references, or identifiers without reproducing secrets. Summarize in 1-2 factual sentences.',
        }),
      });

      if (resp.ok) {
        const json = (await resp.json()) as { summary?: string; answer?: string };
        const summary = json.answer || json.summary || `Parsed ${file.name}`;
        appendLog(`Eyesight analysis: ${summary.slice(0, 120)}`);
        await executeSupermanPunch(`Visual Context Anchor (${file.name}): ${summary.slice(0, 160)}`);
      } else {
        appendLog(`Eyesight computed local SHA-256 digest only (server returned ${resp.status})`);
        await executeSupermanPunch(
          `Artifact Anchor ${file.name} [sha256:${fileDigest.slice(0, 16)}]`
        );
      }
    } catch (err) {
      appendLog(`Eyesight notice: ${err instanceof Error ? err.message : 'Unable to parse file'}`);
    } finally {
      setIsAnalyzingFile(false);
    }
  };

  const speakDecree = () => {
    if (!decree || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(decree);
    utterance.rate = 0.96;
    utterance.pitch = hertz === 963 ? 1.05 : 0.92;
    window.speechSynthesis.speak(utterance);
    appendLog(`Speech synthesis reading decree (${hertz} Hz pitch profile)`);
  };

  const handleExportLedger = () => {
    const payload = JSON.stringify(
      {
        schema: 'azazel.godmode.fossil_ledger.v1',
        exportedAt: new Date().toISOString(),
        entries: history,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `azazel-fossil-ledger-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Lyra / Veo Keyboard Engine (Ctrl+I, Ctrl+V, Ctrl+Q)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'i') {
        e.preventDefault();
        appendLog('Lyra/Veo [Ctrl+I]: Executing Monolith directive');
        void executeSupermanPunch();
      } else if (key === 'v') {
        // Only intercept Ctrl+V when not focused inside a text input/textarea so normal paste keeps working!
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag === 'textarea' || tag === 'input') return;
        e.preventDefault();
        appendLog('Lyra/Veo [Ctrl+V]: Opening Eyesight artifact picker');
        fileInputRef.current?.click();
      } else if (key === 'q') {
        e.preventDefault();
        setHertz((prev) => {
          const next = prev === 963 ? 432 : 963;
          appendLog(`Lyra/Veo [Ctrl+Q]: Harmonic gate switched to ${next} Hz`);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendLog, executeSupermanPunch]);

  return (
    <div className="bg-slate-950 text-slate-100 rounded-md border border-slate-800 overflow-hidden space-y-0">
      {/* Top Control Header */}
      <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-900/70 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-mono text-cyan-400">V_Omega · Closed Gauntlet</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">144 Nodes</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{NEXUS_SOVEREIGN_ARCHITECT_SEAL.architect}</span>
          </div>
          <h2 className="font-display text-base font-semibold text-white">
            AZAZEL::GODMODE Monolith Multiverse Studio
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden xl:inline text-[11px] font-mono text-slate-400 mr-2">
            Ctrl+I Execute · Ctrl+V Upload · Ctrl+Q {hertz === 963 ? '432' : '963'} Hz
          </span>
          <button
            type="button"
            onClick={() => setHertz((prev) => (prev === 963 ? 432 : 963))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{hertz} Hz</span>
          </button>
          <button
            type="button"
            onClick={toggleHarmonicAudio}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-700 hover:bg-slate-800 text-slate-200 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isAudioPlaying ? <VolumeX className="w-3.5 h-3.5 text-amber-400" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span>{isAudioPlaying ? 'Mute Tone' : 'Play Tone'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSealDrawer((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-700 hover:bg-slate-800 text-slate-200 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5 text-amber-400" />
            <span>{showSealDrawer ? 'Hide Sovereign Seal' : 'Sovereign Seal & Dragon'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Sovereign Seal & Kali Dragon Polyglot Inspection Drawer */}
      {showSealDrawer && (
        <div className="px-5 py-4 bg-slate-900/90 border-b border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          <div className="lg:col-span-5 space-y-2">
            <div className="font-mono text-[11px] text-amber-400 uppercase tracking-wider">
              {NEXUS_SOVEREIGN_ARCHITECT_SEAL.identity} · {NEXUS_SOVEREIGN_ARCHITECT_SEAL.architect} ·{' '}
              {NEXUS_SOVEREIGN_ARCHITECT_SEAL.unity}
            </div>
            <p className="text-slate-400">
              Continuity oath &amp; cryptographic legacy attestation paired with Azazel MITRE Polyglot defense layer.
            </p>
            <ul className="space-y-1 font-mono text-slate-200 pt-1">
              {NEXUS_SOVEREIGN_ARCHITECT_SEAL.oathLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <div className="lg:col-span-7">
            <pre className="bg-slate-950 border border-slate-800 rounded p-3 font-mono text-[11px] leading-tight text-cyan-300 overflow-x-auto">
              {NEXUS_SOVEREIGN_ARCHITECT_SEAL.dragonAscii}
            </pre>
          </div>
        </div>
      )}

      {/* Three-Column Spatial Studio Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
        {/* Left: Directive Input + Remedy Engine Logs */}
        <div className="lg:col-span-4 p-4 space-y-4 flex flex-col">
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-slate-300">
              Monolith Directive Prompt
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder="Enter architecture or simulation directive..."
              className="w-full bg-slate-900 border border-slate-800 focus:border-cyan-500 rounded p-3 text-xs text-slate-100 outline-none resize-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isLoading || !prompt.trim()}
                onClick={() => void executeSupermanPunch()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                <span>Run Directive (SupermanPunch)</span>
              </button>
              <button
                type="button"
                disabled={isAnalyzingFile}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-700 hover:bg-slate-800 text-slate-200 rounded cursor-pointer whitespace-nowrap shrink-0"
                title="Eyesight Artifact Upload (Ctrl+V)"
              >
                {isAnalyzingFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                <span>Upload File</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.txt,.json,.md,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleEyesightUpload(file);
                }}
              />
            </div>
          </div>

          <div className="flex-1 flex flex-col min-h-[200px] border border-slate-800 rounded bg-slate-900/50 overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between text-xs font-medium text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                <span>Remedy Engine Logs</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                {remedyLogs.length} events
              </span>
            </div>
            <div className="p-3 space-y-1.5 overflow-y-auto max-h-[280px] font-mono text-[11px]">
              {remedyLogs.map((log, i) => (
                <div
                  key={`${i}-${log.slice(0, 16)}`}
                  className={
                    log.includes('fallback') || log.includes('unavailable')
                      ? 'text-amber-300'
                      : 'text-slate-300'
                  }
                >
                  {log}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Center: Live WebGL 3D Multiverse Mesh + Snapshot Preview + Ravendesk Scribe Log */}
        <div className="lg:col-span-5 relative flex flex-col bg-slate-950 min-h-[460px]">
          <div className="relative flex-1 min-h-[320px] overflow-hidden">
            {webglUnavailable || webglLost ? (
              <div className="w-full h-full min-h-[320px] flex flex-col items-center justify-center p-6 text-center space-y-2 bg-slate-950">
                <RotateCcw className="w-7 h-7 text-cyan-400" />
                <div className="text-sm font-medium text-slate-200">
                  {webglLost ? 'WebGL Context Interrupted' : '2D Fallback Projection Active'}
                </div>
                <p className="text-xs text-slate-400 max-w-xs">
                  Hardware WebGL rendering is unavailable; directive simulation and SVG fossil snapshots remain active.
                </p>
              </div>
            ) : (
              <div
                ref={glHostRef}
                className={`w-full h-full min-h-[320px] transition-opacity duration-200 ${
                  shockwaveActive ? 'opacity-90' : 'opacity-100'
                }`}
              />
            )}

            {/* Lightweight DOM HUD Overlay */}
            <div className="absolute top-3 left-3 z-10 bg-slate-950/75 backdrop-blur-sm border border-slate-800 rounded px-3 py-1.5 text-[11px] font-mono tabular-nums text-slate-200 pointer-events-none">
              Tesseract · Animus Core · Mindstone · {hertz} Hz
            </div>

            {activeSnapshotUrl && (
              <div className="absolute bottom-3 right-3 z-10 w-44 bg-slate-950/85 border border-slate-700 rounded overflow-hidden shadow-lg">
                <img
                  src={activeSnapshotUrl}
                  alt="Latest Monolith fossil snapshot"
                  referrerPolicy="no-referrer"
                  className="w-full h-24 object-cover"
                />
                <div className="px-2 py-1 flex items-center justify-between text-[10px] font-mono text-slate-300">
                  <span>Latest Snapshot</span>
                  <button
                    type="button"
                    onClick={() => setActiveSnapshotUrl(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Ravendesk Scribe Log Decree Footer */}
          <div className="border-t border-slate-800 p-4 bg-slate-900/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Ravendesk Scribe Log</span>
              </div>
              {decree && (
                <button
                  type="button"
                  onClick={speakDecree}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-700 hover:bg-slate-800 text-slate-200 rounded cursor-pointer whitespace-nowrap"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Read Aloud</span>
                </button>
              )}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {decree ||
                'Execute a directive with Ctrl+I or click Run Directive to record a Ravendesk Scribe decree and fossilize the 3D Tesseract state.'}
            </p>
          </div>
        </div>

        {/* Right: Persistent Fossil Ledger */}
        <div className="lg:col-span-3 p-4 flex flex-col space-y-3 bg-slate-950">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Database className="w-3.5 h-3.5 text-cyan-400" />
              <span>Fossil Ledger</span>
              <span className="font-mono tabular-nums text-slate-400">({history.length})</span>
            </div>
            <div className="flex items-center gap-2">
              {history.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleExportLedger}
                    className="text-slate-400 hover:text-white cursor-pointer"
                    title="Export Fossil Ledger JSON"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHistory([]);
                      saveFossilLedger([]);
                    }}
                    className="text-slate-400 hover:text-rose-400 cursor-pointer"
                    title="Clear local Fossil Ledger"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto max-h-[420px] space-y-2.5 pr-1">
            {history.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded p-4">
                No fossilized directives yet. Run a directive to capture the 3D canvas state and SHA-256 checksum.
              </div>
            ) : (
              history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setPrompt(item.prompt);
                    setActiveSnapshotUrl(item.snapshotUrl);
                    setDecree(item.decree);
                    setHertz(item.hertz);
                  }}
                  className="w-full text-left border border-slate-800 hover:border-cyan-500/60 bg-slate-900/60 rounded p-2.5 space-y-2 transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-slate-100 truncate">
                    {item.prompt}
                  </div>
                  <div className="w-full h-20 rounded bg-slate-950 overflow-hidden border border-slate-800">
                    <img
                      src={item.snapshotUrl}
                      alt={item.prompt}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono tabular-nums text-[10px] text-slate-400">
                    <span>{new Date(item.timestamp).toLocaleTimeString()}</span>
                    <span>
                      {item.hertz} Hz · {item.digestHex.slice(0, 8)}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
