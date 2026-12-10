import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Brain,
  CheckCircle2,
  Download,
  History,
  Layers,
  Mic,
  MicOff,
  Package,
  Play,
  Plus,
  Presentation,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  createCrypticMintAndMinerSampleZips,
  exportFusionAsZipBlob,
  StagedFusionZip,
  stageInstalledPackageForFusion,
  stageZipFileForFusion,
} from '../utils/enclaveFusionEngine';
import {
  CompanionMemoryRecord,
  EnclaveFusionChatTurn,
  EnclaveFusionRecord,
  EnclaveFusionWalkthroughStep,
  format7DigitNumber,
  UnifiedUserProfileRecord,
} from '../utils/identityProfileFirestore';
import {
  formatBytes,
  loadPackageFilesFromLocalVfs,
  triggerBlobDownload,
  UniversalPackageManifest,
} from '../utils/universalPackageEngine';

interface IntegrationBridge {
  fromPackage: string;
  toPackage: string;
  channel: string;
  description: string;
}

interface FusionRevision {
  revision: number;
  html: string;
  note: string;
  timestamp: string;
}

export interface EnclaveFusionStudioViewProps {
  firebaseUser: User | null;
  profile: UnifiedUserProfileRecord | null;
  memories: CompanionMemoryRecord[];
  installedPackages: UniversalPackageManifest[];
  savedFusions: EnclaveFusionRecord[];
  isLoadingFusions: boolean;
  onSignIn: () => Promise<void>;
  onSaveFusion: (
    fusion: Omit<EnclaveFusionRecord, 'createdAt' | 'updatedAt'>
  ) => Promise<string>;
  onDeleteFusion: (fusionId: string) => Promise<void>;
  onAddCompanionMemory?: (
    memory: Omit<CompanionMemoryRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
}

export const EnclaveFusionStudioView: React.FC<EnclaveFusionStudioViewProps> = ({
  firebaseUser,
  profile,
  memories,
  installedPackages,
  savedFusions,
  isLoadingFusions,
  onSignIn,
  onSaveFusion,
  onDeleteFusion,
  onAddCompanionMemory,
}) => {
  // Staging & Compilation state
  const [stagedZips, setStagedZips] = useState<StagedFusionZip[]>([]);
  const [targetTitle, setTargetTitle] = useState('');
  const [fusionObjective, setFusionObjective] = useState('');
  const [isStaging, setIsStaging] = useState(false);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Active Compiled Fusion state
  const [activeFusionId, setActiveFusionId] = useState<string>('');
  const [fusionTitle, setFusionTitle] = useState<string>('');
  const [fusionSlug, setFusionSlug] = useState<string>('');
  const [fusionSummary, setFusionSummary] = useState<string>('');
  const [architectureNotes, setArchitectureNotes] = useState<string>('');
  const [integrationBridges, setIntegrationBridges] = useState<IntegrationBridge[]>([]);
  const [revisions, setRevisions] = useState<FusionRevision[]>([]);
  const [activeRevisionIdx, setActiveRevisionIdx] = useState<number>(0);
  const [walkthroughSteps, setWalkthroughSteps] = useState<EnclaveFusionWalkthroughStep[]>([]);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(0);
  const [conversation, setConversation] = useState<EnclaveFusionChatTurn[]>([]);
  const [iframeReloadNonce, setIframeReloadNonce] = useState(0);

  // Presentation & Conversational Live Edit state
  const [autoPresenting, setAutoPresenting] = useState(false);
  const [narrationEnabled, setNarrationEnabled] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [isConversing, setIsConversing] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [pendingMemoryNote, setPendingMemoryNote] = useState<string | null>(null);
  const [isSavingFusion, setIsSavingFusion] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [studioMode, setStudioMode] = useState<'compile' | 'present' | 'saved'>('compile');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const currentRevision = revisions[activeRevisionIdx] || null;
  const activeHtml = currentRevision?.html || '';
  const activeStep = walkthroughSteps[activeStepIdx] || null;

  const companionDisplay = useMemo(() => {
    if (!profile) return 'Enclave Presenter';
    return `${profile.companionName} (#${format7DigitNumber(profile.companionNumber)})`;
  }, [profile]);

  const sendSpotlightToIframe = useCallback((target: string | undefined) => {
    if (!target || !iframeRef.current?.contentWindow) return;
    try {
      iframeRef.current.contentWindow.postMessage(
        { type: 'ENCLAVE_FOCUS_MODULE', target },
        '*'
      );
    } catch {
      // Sandboxed iframe postMessage safely ignores unavailable targets
    }
  }, []);

  // Sync spotlight highlight & optional voice narration when active walkthrough slide changes
  useEffect(() => {
    if (!activeStep || studioMode !== 'present') return;
    const timer = window.setTimeout(() => {
      sendSpotlightToIframe(activeStep.highlightTarget);
    }, 220);

    if (narrationEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(
          `${activeStep.title}. ${activeStep.speakerNotes}`
        );
        utter.rate = 1.02;
        window.speechSynthesis.speak(utter);
      } catch {
        // Speech synthesis optional
      }
    }
    return () => window.clearTimeout(timer);
  }, [activeStep, studioMode, narrationEnabled, sendSpotlightToIframe]);

  // Auto-present slide timer
  useEffect(() => {
    if (!autoPresenting || walkthroughSteps.length <= 1 || studioMode !== 'present') return;
    const interval = window.setInterval(() => {
      setActiveStepIdx((prev) => (prev + 1) % walkthroughSteps.length);
    }, 10000);
    return () => window.clearInterval(interval);
  }, [autoPresenting, walkthroughSteps.length, studioMode]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.length]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      recognitionRef.current?.stop();
    };
  }, []);

  const handleStageZipFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.zip'));
    if (files.length === 0) {
      setNotice({ kind: 'warn', text: 'Select one or more standard .zip archives to stage.' });
      return;
    }
    setIsStaging(true);
    setNotice(null);
    try {
      const staged: StagedFusionZip[] = [];
      for (const file of files.slice(0, 6)) {
        const item = await stageZipFileForFusion(file, 'uploaded_zip');
        staged.push(item);
      }
      setStagedZips((prev) => [...prev, ...staged].slice(0, 6));
      setNotice({
        kind: 'ok',
        text: `Staged ${staged.length} ZIP archive(s) inside the Enclave with DLP scanning complete.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not unpack ZIP archive.',
      });
    } finally {
      setIsStaging(false);
    }
  };

  const handleLoadCrypticMintMinerSample = async () => {
    setIsStaging(true);
    setNotice(null);
    try {
      const [minerZip, mintZip] = await createCrypticMintAndMinerSampleZips();
      const s1 = await stageZipFileForFusion(minerZip, 'sample_blueprint');
      const s2 = await stageZipFileForFusion(mintZip, 'sample_blueprint');
      setStagedZips([s1, s2]);
      setTargetTitle('Cryptic Mint Graphing Mining Application');
      setFusionObjective(
        'Fuse the Graphing Miner live hashrate/efficiency oscilloscope with the Cryptic Mint SHA-256 block minting ledger and treasury vault into one seamless interactive mining & minting studio.'
      );
      setNotice({
        kind: 'ok',
        text: 'Loaded graphing-miner.zip and cryptic-mint.zip. Click "Compile Unified Enclave App" to fuse and launch the live walkthrough.',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not build sample ZIP pair.',
      });
    } finally {
      setIsStaging(false);
    }
  };

  const handleAttachInstalledPackage = async (pkg: UniversalPackageManifest) => {
    if (stagedZips.some((s) => s.id === `pkg-stage-${pkg.id}`)) return;
    setIsStaging(true);
    try {
      const files = await loadPackageFilesFromLocalVfs(pkg.id);
      const staged = stageInstalledPackageForFusion(pkg, files);
      setStagedZips((prev) => [...prev, staged].slice(0, 6));
      setNotice({ kind: 'ok', text: `Attached installed package "${pkg.name}" to Enclave fusion queue.` });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not load installed package files.',
      });
    } finally {
      setIsStaging(false);
    }
  };

  const handleCompileFusion = async () => {
    if (!firebaseUser) {
      setNotice({ kind: 'warn', text: 'Sign in with Google to compile multi-ZIP Enclave applications.' });
      return;
    }
    if (stagedZips.length < 2) {
      setNotice({
        kind: 'warn',
        text: 'Stage at least 2 ZIP archives (or load the Cryptic Mint + Graphing Miner pair) before compiling.',
      });
      return;
    }

    setIsCompiling(true);
    setNotice(null);
    try {
      const idToken = await firebaseUser.getIdToken();
      const resp = await fetch('/api/enclave/fusion/compile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          sourcePackages: stagedZips.map((z) => ({
            name: z.name,
            slug: z.slug,
            detectedType: z.detectedType,
            fileCount: z.fileCount,
            fileList: z.fileList,
            keySnippets: z.keySnippets,
          })),
          targetTitle: targetTitle.trim(),
          fusionObjective: fusionObjective.trim(),
          companionNumber: profile?.companionNumber,
          companionName: profile?.companionName,
          permanentMemories: memories.slice(0, 8).map((m) => ({
            title: m.title,
            content: m.content,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Enclave fusion compilation failed.');

      const nowIso = new Date().toISOString();
      const newId = `fusion-${Date.now().toString(36)}`;
      setActiveFusionId(newId);
      setFusionTitle(data.title || 'Unified Enclave Application');
      setFusionSlug(data.slug || 'enclave-fusion');
      setFusionSummary(data.summary || '');
      setArchitectureNotes(data.architectureNotes || '');
      setIntegrationBridges(Array.isArray(data.integrationBridges) ? data.integrationBridges : []);
      setRevisions([
        {
          revision: 1,
          html: data.unifiedHtml,
          note: `Initial Enclave compilation from ${stagedZips.map((z) => z.name).join(' + ')}`,
          timestamp: nowIso,
        },
      ]);
      setActiveRevisionIdx(0);
      setWalkthroughSteps(Array.isArray(data.walkthroughSteps) ? data.walkthroughSteps : []);
      setActiveStepIdx(0);
      setConversation([
        {
          id: `intro-${Date.now()}`,
          role: 'model',
          text: `Welcome to your live Enclave presentation of "${data.title}". I fused ${stagedZips
            .map((z) => z.name)
            .join(' and ')} into a single unified application. Step through the walkthrough slides above or tell me any live changes you want me to build right into the running app.`,
          timestamp: nowIso,
        },
      ]);
      setIframeReloadNonce((n) => n + 1);
      setStudioMode('present');
      setNotice({
        kind: 'ok',
        text: `Compiled "${data.title}" inside the Enclave. Interactive walkthrough presentation is now live.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Compilation failed.',
      });
    } finally {
      setIsCompiling(false);
    }
  };

  const handleConverse = async (promptOverride?: string) => {
    const message = (promptOverride ?? chatInput).trim();
    if (!message || isConversing || !activeHtml || !firebaseUser) return;

    const userTurn: EnclaveFusionChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: message,
      timestamp: new Date().toISOString(),
    };
    const nextConv = [...conversation, userTurn];
    setConversation(nextConv);
    if (!promptOverride) setChatInput('');
    setIsConversing(true);
    setNotice(null);

    try {
      const idToken = await firebaseUser.getIdToken();
      const resp = await fetch('/api/enclave/fusion/converse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          fusionTitle,
          unifiedHtml: activeHtml,
          walkthroughSteps,
          activeStepIndex: activeStepIdx,
          conversationHistory: nextConv.slice(-8).map((c) => ({ role: c.role, text: c.text })),
          userMessage: message,
          companionNumber: profile?.companionNumber,
          companionName: profile?.companionName,
          permanentMemories: memories.slice(0, 10).map((m) => ({
            title: m.title,
            content: m.content,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Presenter conversation failed.');

      const nowIso = new Date().toISOString();
      if (data.didModifyApp && data.updatedHtml) {
        const nextRevNum = revisions.length + 1;
        const nextRev: FusionRevision = {
          revision: nextRevNum,
          html: data.updatedHtml,
          note: data.changeSummary || message.slice(0, 120),
          timestamp: nowIso,
        };
        setRevisions((prev) => [...prev, nextRev]);
        setActiveRevisionIdx(revisions.length);
        setIframeReloadNonce((n) => n + 1);
      }

      if (
        typeof data.focusStepIndex === 'number' &&
        data.focusStepIndex >= 0 &&
        data.focusStepIndex < walkthroughSteps.length
      ) {
        setActiveStepIdx(data.focusStepIndex);
      }

      if (data.memoryNote) {
        setPendingMemoryNote(data.memoryNote);
      }

      setConversation((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: data.assistantReply || 'Presentation updated.',
          changeSummary: data.didModifyApp ? data.changeSummary : undefined,
          timestamp: nowIso,
        },
      ]);

      if (narrationEnabled && data.assistantReply && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(new SpeechSynthesisUtterance(data.assistantReply));
        } catch {
          // Optional speech output
        }
      }
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Walkthrough request failed.',
      });
    } finally {
      setIsConversing(false);
    }
  };

  const handleToggleVoiceDictation = () => {
    if (isListeningVoice) {
      recognitionRef.current?.stop();
      setIsListeningVoice(false);
      return;
    }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setNotice({
        kind: 'warn',
        text: 'Live speech-to-text dictation is not supported in this browser. Type your change request instead.',
      });
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const spoken = String(event?.results?.[0]?.[0]?.transcript || '').trim();
      if (spoken) {
        setChatInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    rec.onerror = () => setIsListeningVoice(false);
    rec.onend = () => setIsListeningVoice(false);
    recognitionRef.current = rec;
    setIsListeningVoice(true);
    rec.start();
  };

  const handlePersistFusion = async () => {
    if (!firebaseUser || !activeHtml) return;
    setIsSavingFusion(true);
    setNotice(null);
    try {
      const savedId = await onSaveFusion({
        id: activeFusionId || `fusion-${Date.now().toString(36)}`,
        ownerId: firebaseUser.uid,
        title: fusionTitle || 'Unified Enclave Application',
        slug: fusionSlug || 'enclave-fusion',
        summary: fusionSummary || 'Multi-ZIP compiled Enclave unified application.',
        sourcePackages: stagedZips.map((z) => ({
          name: z.name,
          slug: z.slug,
          fileCount: z.fileCount,
          detectedType: z.detectedType,
        })),
        unifiedHtml: activeHtml,
        walkthroughSteps,
        conversation: conversation.slice(-30),
        revision: currentRevision?.revision || 1,
        companionNumber: profile?.companionNumber,
      });
      setActiveFusionId(savedId);
      setNotice({ kind: 'ok', text: `Saved "${fusionTitle}" (Rev ${currentRevision?.revision || 1}) to Firestore.` });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not save fusion to Firestore.',
      });
    } finally {
      setIsSavingFusion(false);
    }
  };

  const handleExportZip = async () => {
    if (!activeHtml) return;
    const blob = await exportFusionAsZipBlob({
      title: fusionTitle || 'Unified Enclave Application',
      slug: fusionSlug || 'enclave-fusion',
      summary: fusionSummary,
      unifiedHtml: activeHtml,
      sourcePackages: stagedZips.map((z) => ({
        name: z.name,
        slug: z.slug,
        fileCount: z.fileCount,
        detectedType: z.detectedType,
      })),
      walkthroughSteps,
    });
    triggerBlobDownload(blob, `${fusionSlug || 'enclave-fusion'}-rev${currentRevision?.revision || 1}.zip`);
  };

  const handleLoadSavedFusion = (fusion: EnclaveFusionRecord) => {
    setActiveFusionId(fusion.id);
    setFusionTitle(fusion.title);
    setFusionSlug(fusion.slug);
    setFusionSummary(fusion.summary);
    setArchitectureNotes('');
    setIntegrationBridges([]);
    setStagedZips(
      fusion.sourcePackages.map((sp, i) => ({
        id: `loaded-${i}-${sp.slug}`,
        name: sp.name,
        slug: sp.slug,
        detectedType: sp.detectedType,
        fileCount: sp.fileCount,
        totalBytes: 0,
        redactionCount: 0,
        fileList: [],
        keySnippets: [],
        origin: 'installed_package',
      }))
    );
    setRevisions([
      {
        revision: fusion.revision,
        html: fusion.unifiedHtml,
        note: `Loaded saved revision ${fusion.revision}`,
        timestamp: fusion.updatedAt,
      },
    ]);
    setActiveRevisionIdx(0);
    setWalkthroughSteps(fusion.walkthroughSteps);
    setActiveStepIdx(0);
    setConversation(fusion.conversation);
    setIframeReloadNonce((n) => n + 1);
    setStudioMode('present');
  };

  const handleSaveMemoryNote = async () => {
    if (!pendingMemoryNote || !profile || !onAddCompanionMemory) return;
    try {
      await onAddCompanionMemory({
        companionNumber: profile.companionNumber,
        category: 'enclave_fusion',
        title: `${fusionTitle || 'Enclave Fusion'} Design Note`,
        content: pendingMemoryNote,
        importance: 4,
        pinned: false,
        sourceContext: `Enclave Fusion Studio · ${fusionTitle}`,
        tags: ['enclave-fusion', fusionSlug || 'unified-app'],
      });
      setPendingMemoryNote(null);
      setNotice({ kind: 'ok', text: `Saved note to Companion #${format7DigitNumber(profile.companionNumber)} permanent memory.` });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not save memory note.',
      });
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Studio Top Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-slate-700">Enclave Multi-ZIP Compiler</span>
            <span aria-hidden="true">·</span>
            <span>Presenter: {companionDisplay}</span>
            {activeHtml && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-teal-700 font-medium">
                  Rev {currentRevision?.revision || 1} Live
                </span>
              </>
            )}
          </div>
          <h1 className="text-xl font-semibold text-slate-900">
            {studioMode === 'present' && fusionTitle
              ? fusionTitle
              : 'Enclave ZIP Fusion & Interactive Walkthrough Studio'}
          </h1>
          <p className="text-sm text-slate-600">
            Compile multiple ZIP archives inside the Enclave into a single unified application, then
            walk through and evolve it live via interactive conversation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setStudioMode('compile')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              studioMode === 'compile'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            1. Stage & Compile ZIPs ({stagedZips.length})
          </button>
          <button
            type="button"
            disabled={!activeHtml}
            onClick={() => setStudioMode('present')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-40 ${
              studioMode === 'present'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Presentation className="w-3.5 h-3.5" />
            2. Live App & Walkthrough
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('saved')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              studioMode === 'saved'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Saved Fusions ({savedFusions.length})
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-3 ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.kind === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ── MODE 1: MULTI-ZIP INTAKE & ENCLAVE FUSION COMPILER ── */}
      {studioMode === 'compile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Dropzone & Sample Blueprints */}
          <div className="lg:col-span-7 space-y-5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files?.length) {
                  void handleStageZipFiles(e.dataTransfer.files);
                }
              }}
              className={`bg-white border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
                isDragging ? 'border-teal-600 bg-teal-50/40' : 'border-slate-300 hover:border-slate-400'
              }`}
            >
              <Archive className="w-8 h-8 text-slate-500 mx-auto mb-3" />
              <h2 className="text-base font-semibold text-slate-900">
                Drop 2 or More ZIP Archives to Fuse Inside the Enclave
              </h2>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Each ZIP is unpacked safely with zip-slip checks and automatic DLP redaction before
                compiling into one unified runnable application.
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={isStaging}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {isStaging ? 'Unpacking...' : 'Select ZIP Files'}
                </button>

                <button
                  type="button"
                  disabled={isStaging}
                  onClick={() => void handleLoadCrypticMintMinerSample()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Load Sample Pair: Graphing Miner + Cryptic Mint ZIPs
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void handleStageZipFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {/* Attach from Universal Package Manager */}
            {installedPackages.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Attach Installed Universal Packages
                  </h3>
                  <span className="text-xs text-slate-500">
                    {installedPackages.length} available
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {installedPackages.slice(0, 8).map((pkg) => {
                    const alreadyStaged = stagedZips.some((s) => s.id === `pkg-stage-${pkg.id}`);
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        disabled={alreadyStaged || isStaging}
                        onClick={() => void handleAttachInstalledPackage(pkg)}
                        className="flex items-center justify-between gap-2 p-3 rounded-lg border border-slate-200 hover:border-slate-400 text-left disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {pkg.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {pkg.fileCount} files · {pkg.detectedType}
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 shrink-0">
                          {alreadyStaged ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" /> Staged
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" /> Add
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: Staged Fusion Queue & Compile Controls */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Enclave Fusion Compilation Queue
                </h3>
                <p className="text-xs text-slate-500">
                  Stage 2–6 ZIP modules to fuse into one unified instance.
                </p>
              </div>
              {stagedZips.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStagedZips([])}
                  className="text-xs text-slate-500 hover:text-rose-700 cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            {stagedZips.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No ZIP modules staged yet. Upload 2+ ZIP files or click the Graphing Miner + Cryptic
                Mint sample pair button on the left.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {stagedZips.map((z) => (
                  <div key={z.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        {z.name}
                      </div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5">
                        {z.fileCount} files · {formatBytes(z.totalBytes)} · {z.detectedType}
                        {z.redactionCount > 0 ? ` · ${z.redactionCount} redacted` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStagedZips((prev) => prev.filter((item) => item.id !== z.id))}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-700 cursor-pointer shrink-0"
                      title="Remove ZIP"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">
                  Unified Application Title (Optional)
                </span>
                <input
                  type="text"
                  value={targetTitle}
                  onChange={(e) => setTargetTitle(e.target.value)}
                  placeholder="e.g., Cryptic Mint Graphing Mining Application"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">
                  Integration & Presentation Goal
                </span>
                <textarea
                  value={fusionObjective}
                  onChange={(e) => setFusionObjective(e.target.value)}
                  rows={3}
                  placeholder="Describe how the ZIP modules should share live data, charts, controls, and workflow..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
              </label>

              {!firebaseUser ? (
                <button
                  type="button"
                  onClick={() => void onSignIn()}
                  className="w-full py-2.5 px-4 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                >
                  Sign In with Google to Compile in Enclave
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isCompiling || stagedZips.length < 2}
                  onClick={() => void handleCompileFusion()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  {isCompiling
                    ? 'Compiling Unified Enclave Application...'
                    : 'Compile Unified Enclave App & Walkthrough'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MODE 2: LIVE UNIFIED APPLICATION + GUIDED PRESENTATION + CONVERSATIONAL EDITOR ── */}
      {studioMode === 'present' && activeHtml && (
        <div className="space-y-5">
          {/* Action & Revision Bar */}
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span className="font-medium text-slate-900">Sources:</span>
              <span>{stagedZips.map((z) => z.name).join(' + ') || 'Unified Enclave Build'}</span>
              {revisions.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <select
                    value={activeRevisionIdx}
                    onChange={(e) => {
                      setActiveRevisionIdx(Number(e.target.value));
                      setIframeReloadNonce((n) => n + 1);
                    }}
                    className="px-2 py-1 text-xs font-mono border border-slate-200 rounded bg-slate-50"
                  >
                    {revisions.map((r, idx) => (
                      <option key={r.revision} value={idx}>
                        Rev {r.revision} — {r.note.slice(0, 42)}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIframeReloadNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reload App
              </button>
              <button
                type="button"
                disabled={isSavingFusion}
                onClick={() => void handlePersistFusion()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingFusion ? 'Saving...' : 'Save to Firestore'}
              </button>
              <button
                type="button"
                onClick={() => void handleExportZip()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Unified ZIP
              </button>
            </div>
          </div>

          {/* Main 12-Col Split Stage: 7 cols Live Sandboxed App + 5 cols Guided Presentation & Conversational Editor */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Live Running Unified Application */}
            <div className="lg:col-span-7 bg-slate-950 border border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-[640px]">
              <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
                <span className="font-medium truncate">{fusionTitle}</span>
                <span className="font-mono tabular-nums text-slate-400 shrink-0">
                  Sandboxed Enclave Runtime · Rev {currentRevision?.revision || 1}
                </span>
              </div>
              <iframe
                key={`${activeFusionId}-${activeRevisionIdx}-${iframeReloadNonce}`}
                ref={iframeRef}
                title={fusionTitle || 'Compiled Enclave Unified Application'}
                sandbox="allow-scripts allow-forms"
                srcDoc={activeHtml}
                onLoad={() => sendSpotlightToIframe(activeStep?.highlightTarget)}
                className="w-full flex-1 bg-slate-950 border-0 min-h-[590px]"
              />
            </div>

            {/* Right: Guided Presentation Deck + Immersive Conversational Change Studio */}
            <div className="lg:col-span-5 flex flex-col gap-4 min-h-[640px]">
              {/* Guided Walkthrough Presenter Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-slate-500">
                    Walkthrough Chapter{' '}
                    <span className="font-mono tabular-nums text-slate-900 font-semibold">
                      {walkthroughSteps.length > 0 ? activeStepIdx + 1 : 0} /{' '}
                      {walkthroughSteps.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNarrationEnabled((v) => !v)}
                      title={narrationEnabled ? 'Mute voice narration' : 'Speak slide narration'}
                      className={`p-1.5 rounded-md border text-xs cursor-pointer ${
                        narrationEnabled
                          ? 'bg-teal-50 border-teal-200 text-teal-700'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {narrationEnabled ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoPresenting((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer ${
                        autoPresenting
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {autoPresenting ? (
                        <>
                          <Square className="w-3 h-3" /> Stop Tour
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3" /> Auto-Present
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={walkthroughSteps.length <= 1}
                      onClick={() =>
                        setActiveStepIdx(
                          (prev) => (prev - 1 + walkthroughSteps.length) % walkthroughSteps.length
                        )
                      }
                      className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={walkthroughSteps.length <= 1}
                      onClick={() =>
                        setActiveStepIdx((prev) => (prev + 1) % walkthroughSteps.length)
                      }
                      className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {activeStep ? (
                  <div className="space-y-2.5">
                    <div>
                      <div className="text-xs text-teal-700 font-medium">
                        Spotlight Module: {activeStep.focusModule}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                        {activeStep.title}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {activeStep.speakerNotes}
                      </p>
                    </div>
                    {activeStep.keyHighlights.length > 0 && (
                      <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                        {activeStep.keyHighlights.slice(0, 3).map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    )}
                    {activeStep.suggestedPrompt && (
                      <button
                        type="button"
                        disabled={isConversing}
                        onClick={() => void handleConverse(activeStep.suggestedPrompt)}
                        className="w-full text-left px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 hover:border-teal-400 text-xs text-slate-700 transition-colors cursor-pointer"
                      >
                        <span className="font-semibold text-teal-700">Apply Suggested Change:</span>{' '}
                        {activeStep.suggestedPrompt}
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Ask the presenter below to walk you through any module or modify the app live.
                  </p>
                )}
              </div>

              {/* Interactive Immersive Conversation & Live Modification Panel */}
              <div className="bg-white border border-slate-200 rounded-xl flex-1 flex flex-col min-h-[340px]">
                <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-900">
                    Interactive Walkthrough & Live Changes ({companionDisplay})
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[290px]">
                  {conversation.map((turn) => (
                    <div
                      key={turn.id}
                      className={`flex flex-col ${
                        turn.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                          turn.role === 'user'
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-50 border border-slate-200 text-slate-800'
                        }`}
                      >
                        {turn.text}
                      </div>
                      {turn.changeSummary && (
                        <div className="mt-1 text-[11px] text-emerald-700 font-medium flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Live update applied: {turn.changeSummary}
                        </div>
                      )}
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>

                {pendingMemoryNote && profile && onAddCompanionMemory && (
                  <div className="mx-3 mb-2 p-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900 flex items-center justify-between gap-2">
                    <span className="truncate">
                      <Brain className="w-3.5 h-3.5 inline mr-1" />
                      {pendingMemoryNote}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSaveMemoryNote()}
                      className="px-2.5 py-1 rounded bg-teal-700 text-white font-medium shrink-0 cursor-pointer"
                    >
                      Remember
                    </button>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleConverse();
                  }}
                  className="p-3 border-t border-slate-200 flex gap-2"
                >
                  <button
                    type="button"
                    onClick={handleToggleVoiceDictation}
                    title={isListeningVoice ? 'Stop voice input' : 'Speak change request'}
                    className={`p-2 rounded-lg border cursor-pointer shrink-0 ${
                      isListeningVoice
                        ? 'bg-rose-50 border-rose-300 text-rose-700'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {isListeningVoice ? (
                      <MicOff className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask about the app or request any live change..."
                    className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={isConversing || !chatInput.trim()}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {isConversing ? 'Updating...' : 'Send'}
                  </button>
                </form>
              </div>
            </div>
          </div>

          {/* Cross-ZIP Integration Bridges & Architecture Breakdown */}
          {(integrationBridges.length > 0 || architectureNotes) && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Cross-ZIP Enclave Integration Architecture
                </h3>
                {architectureNotes && (
                  <p className="text-xs text-slate-600 mt-1">{architectureNotes}</p>
                )}
              </div>
              {integrationBridges.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {integrationBridges.map((bridge, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1"
                    >
                      <div className="text-xs font-mono text-teal-700 font-semibold">
                        {bridge.fromPackage} → {bridge.toPackage}
                      </div>
                      <div className="text-xs font-medium text-slate-900">{bridge.channel}</div>
                      <p className="text-xs text-slate-600">{bridge.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── MODE 3: SAVED ENCLAVE FUSIONS LIBRARY ── */}
      {studioMode === 'saved' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Saved Enclave Unified Applications
              </h3>
              <p className="text-xs text-slate-500">
                Reload any compiled multi-ZIP application to continue presenting or evolving it.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStudioMode('compile')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Fusion
            </button>
          </div>

          {isLoadingFusions ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Loading saved Enclave fusions from Firestore...
            </div>
          ) : savedFusions.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No saved Enclave fusions yet. Compile a multi-ZIP pair and click “Save to Firestore”.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {savedFusions.map((f) => (
                <div
                  key={f.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums text-slate-700">Rev {f.revision}</span>
                      <span aria-hidden="true">·</span>
                      <span>{f.sourcePackages.map((s) => s.name).join(' + ')}</span>
                      {f.companionNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            Companion #{format7DigitNumber(f.companionNumber)}
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900">{f.title}</h4>
                    <p className="text-xs text-slate-600 line-clamp-2">{f.summary}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleLoadSavedFusion(f)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Open & Present
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteFusion(f.id)}
                      className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-700 hover:border-rose-200 cursor-pointer"
                      title="Delete fusion"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
