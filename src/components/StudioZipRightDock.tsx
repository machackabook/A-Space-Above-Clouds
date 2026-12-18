import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Cloud,
  Code2,
  Cpu,
  Download,
  ExternalLink,
  FolderTree,
  Globe,
  Layers,
  Maximize2,
  Minimize2,
  PackagePlus,
  Play,
  Plus,
  RefreshCw,
  Square,
  Terminal,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { GeneratedProjectFile, ScannedArtifact } from '../types/forensics';
import {
  compilePackageToRunnableHtml,
  convertPackageFilesToScannedArtifacts,
  normalizeUploadedBundleToZip,
  StudioZipCompileResult,
} from '../utils/studioZipCompiler';
import {
  createStarterSampleZip,
  exportUniversalZipBlob,
  formatBytes,
  getRuntimeLabel,
  InstallPipelineStep,
  repackageUniversalInstance,
  triggerBlobDownload,
  UniversalPackageManifest,
  unpackAndRestructureZip,
  VirtualPackageFile,
} from '../utils/universalPackageEngine';

interface ConsoleEntry {
  id: string;
  level: 'log' | 'info' | 'warn' | 'error';
  message: string;
  timestamp: string;
}

export interface StudioZipRightDockProps {
  mode: 'zip-studio' | 'packages';
  packages: UniversalPackageManifest[];
  selectedPackageId: string | null;
  selectedFiles: VirtualPackageFile[];
  ownerId: string;
  isExpandedWidth: boolean;
  onToggleExpandWidth: () => void;
  onSelectPackage: (packageId: string) => void;
  onInstallPackage: (manifest: UniversalPackageManifest, files: VirtualPackageFile[]) => Promise<void>;
  onUpdatePackage: (manifest: UniversalPackageManifest, files: VirtualPackageFile[]) => Promise<void>;
  onDeletePackage: (packageId: string) => Promise<void>;
  onAttachArtifactsToStudio: (artifacts: ScannedArtifact[]) => void;
  onSyncEndpointsToStudio: (endpoints: string[], sourcePkgName: string) => void;
  onOpenInCodeLab: (title: string, content: string, mode: 'html' | 'javascript' | 'markdown') => void;
  onSendToXjterm: (projectName: string, files: GeneratedProjectFile[]) => void;
  onSaveZipToDrive?: (filename: string, blob: Blob) => Promise<void>;
  onOpenFullPackageManager: () => void;
}

export const StudioZipRightDock: React.FC<StudioZipRightDockProps> = ({
  mode,
  packages,
  selectedPackageId,
  selectedFiles,
  ownerId,
  isExpandedWidth,
  onToggleExpandWidth,
  onSelectPackage,
  onInstallPackage,
  onUpdatePackage,
  onDeletePackage,
  onAttachArtifactsToStudio,
  onSyncEndpointsToStudio,
  onOpenInCodeLab,
  onSendToXjterm,
  onSaveZipToDrive,
  onOpenFullPackageManager,
}) => {
  const [subTab, setSubTab] = useState<'runner' | 'files' | 'deps' | 'connect'>(
    mode === 'packages' ? 'deps' : 'runner'
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [runnerNonce, setRunnerNonce] = useState(0);
  const [compileResult, setCompileResult] = useState<StudioZipCompileResult | null>(null);
  const [pipelineSteps, setPipelineSteps] = useState<InstallPipelineStep[]>([]);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);
  const [statusNotice, setStatusNotice] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Package Manager controls (add dependency + add env var + change entryPoint)
  const [newDepName, setNewDepName] = useState('');
  const [newDepVersion, setNewDepVersion] = useState('latest');
  const [newEnvKey, setNewEnvKey] = useState('');
  const [newEnvValue, setNewEnvValue] = useState('');
  const [selectedFilePath, setSelectedFilePath] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPackage = useMemo(
    () => packages.find((p) => p.id === selectedPackageId) || packages[0] || null,
    [packages, selectedPackageId]
  );

  useEffect(() => {
    setSubTab(mode === 'packages' ? 'deps' : 'runner');
  }, [mode]);

  useEffect(() => {
    if (!selectedFiles.length) {
      setSelectedFilePath('');
      return;
    }
    const preferred =
      selectedFiles.find((f) => f.originalPath === selectedPackage?.config.entryPoint) ||
      selectedFiles.find((f) => !f.synthetic) ||
      selectedFiles[0];
    setSelectedFilePath(preferred?.universalPath || '');
  }, [selectedPackage?.id, selectedFiles]);

  // Capture runtime stdout/stderr + NEXUS_PKG_TELEMETRY inside iframe
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (!selectedPackage || data.packageId !== selectedPackage.id) return;

      if (data.type === 'NEXUS_PKG_CONSOLE') {
        const level = ['log', 'info', 'warn', 'error'].includes(data.level) ? data.level : 'log';
        setConsoleLogs((prev) => [
          ...prev.slice(-100),
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            level,
            message: String(data.message ?? '').slice(0, 800),
            timestamp: typeof data.timestamp === 'string'
              ? data.timestamp.slice(11, 19)
              : new Date().toISOString().slice(11, 19),
          },
        ]);
      } else if (data.type === 'NEXUS_PKG_TELEMETRY') {
        setConsoleLogs((prev) => [
          ...prev.slice(-100),
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            level: 'info',
            message: `[TELEMETRY:${String(data.channel)}] ${JSON.stringify(data.payload ?? {})}`,
            timestamp: new Date().toISOString().slice(11, 19),
          },
        ]);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [selectedPackage?.id]);

  const runCompileAndBoot = useCallback(
    async (pkg: UniversalPackageManifest, files: VirtualPackageFile[], autoBoot = true) => {
      setIsCompiling(true);
      setStatusNotice(null);
      try {
        const res = await compilePackageToRunnableHtml(pkg, files);
        setCompileResult(res);
        setConsoleLogs([]);
        if (autoBoot) {
          setIsRunning(true);
          setRunnerNonce((n) => n + 1);
          setSubTab('runner');
        }
        if (res.ok) {
          setStatusNotice({
            kind: res.warnings.length > 0 ? 'warn' : 'ok',
            text: `Compiled "${pkg.config.name}" via ${res.compilerEngine} (${formatBytes(res.bundleByteSize)}, FNV-1a ${res.fnv1a32}, ${(Number(res.buildDurationPs) / 1e9).toFixed(2)}ms).`,
          });
        } else {
          setStatusNotice({
            kind: 'err',
            text: `Compile warning/error: ${res.errors[0] || 'Check dependencies or entry point.'}`,
          });
        }
      } catch (err) {
        setStatusNotice({
          kind: 'err',
          text: err instanceof Error ? err.message : 'ZIP compilation failed.',
        });
      } finally {
        setIsCompiling(false);
      }
    },
    []
  );

  const handleUploadFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const arr = Array.from(fileList);
      if (arr.length === 0) return;

      setIsCompiling(true);
      setStatusNotice(null);
      try {
        const zipFile = await normalizeUploadedBundleToZip(arr);
        const unpacked = await unpackAndRestructureZip({
          file: zipFile,
          ownerId: ownerId || 'local-operator',
          onProgress: (steps) => setPipelineSteps(steps),
        });
        await onInstallPackage(unpacked.manifest, unpacked.files);
        onSelectPackage(unpacked.manifest.id);
        await runCompileAndBoot(unpacked.manifest, unpacked.files, true);
      } catch (err) {
        setStatusNotice({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Failed to unpack and compile ZIP.',
        });
      } finally {
        setIsCompiling(false);
      }
    },
    [onInstallPackage, onSelectPackage, ownerId, runCompileAndBoot]
  );

  const handleLoadStarter = async (kind: 'web_widget' | 'hybrid_toolkit') => {
    const sample = await createStarterSampleZip(kind);
    await handleUploadFiles([sample]);
  };

  const handleAddDependency = async () => {
    if (!selectedPackage || !newDepName.trim()) return;
    const depKey = newDepName.trim();
    const depVer = newDepVersion.trim() || 'latest';
    const nextConfig = {
      ...selectedPackage.config,
      dependencies: {
        ...(selectedPackage.config.dependencies || {}),
        [depKey]: depVer,
      },
    };
    const { manifest, files } = await repackageUniversalInstance(
      selectedPackage,
      selectedFiles,
      nextConfig
    );
    await onUpdatePackage(manifest, files);
    setNewDepName('');
    setNewDepVersion('latest');
    await runCompileAndBoot(manifest, files, false);
  };

  const handleRemoveDependency = async (depKey: string) => {
    if (!selectedPackage) return;
    const nextDeps = { ...(selectedPackage.config.dependencies || {}) };
    delete nextDeps[depKey];
    const nextConfig = { ...selectedPackage.config, dependencies: nextDeps };
    const { manifest, files } = await repackageUniversalInstance(
      selectedPackage,
      selectedFiles,
      nextConfig
    );
    await onUpdatePackage(manifest, files);
  };

  const handleAddEnvVar = async () => {
    if (!selectedPackage || !newEnvKey.trim()) return;
    const cleanKey = newEnvKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const nextConfig = {
      ...selectedPackage.config,
      envVars: {
        ...(selectedPackage.config.envVars || {}),
        [cleanKey]: newEnvValue,
      },
    };
    const { manifest, files } = await repackageUniversalInstance(
      selectedPackage,
      selectedFiles,
      nextConfig
    );
    await onUpdatePackage(manifest, files);
    setNewEnvKey('');
    setNewEnvValue('');
  };

  const handleAttachToStudioPipeline = async () => {
    if (!selectedPackage) return;
    const scanned = await convertPackageFilesToScannedArtifacts(selectedPackage, selectedFiles);
    if (scanned.length === 0) {
      setStatusNotice({ kind: 'warn', text: 'No text artifacts available inside ZIP to attach.' });
      return;
    }
    onAttachArtifactsToStudio(scanned);
    setStatusNotice({
      kind: 'ok',
      text: `Integrated ${scanned.length} ZIP artifact(s) directly into Nexus Pipeline, IRDatabase, and Manifest Lineage.`,
    });
  };

  const handleSyncEndpoints = () => {
    if (!selectedPackage) return;
    const endpoints = compileResult?.detectedEndpoints || [];
    onSyncEndpointsToStudio(endpoints, selectedPackage.config.name);
    setStatusNotice({
      kind: 'ok',
      text:
        endpoints.length > 0
          ? `Registered ${endpoints.length} endpoint(s) from "${selectedPackage.config.name}" into URL Database & Persistent Endpoints.`
          : `Registered package runtime anchor for "${selectedPackage.config.name}" in Persistent Endpoints.`,
    });
  };

  const handleOpenEntryInCodeLab = () => {
    if (!selectedPackage) return;
    const entry =
      selectedFiles.find((f) => f.universalPath === selectedFilePath && !f.isBinary) ||
      selectedFiles.find((f) => f.originalPath === selectedPackage.config.entryPoint && !f.isBinary) ||
      selectedFiles.find((f) => !f.synthetic && !f.isBinary && typeof f.textContent === 'string');
    if (!entry?.textContent) return;
    const lower = entry.originalPath.toLowerCase();
    const labMode: 'html' | 'javascript' | 'markdown' = lower.endsWith('.html')
      ? 'html'
      : lower.endsWith('.md')
        ? 'markdown'
        : 'javascript';
    onOpenInCodeLab(`${selectedPackage.slug}/${entry.originalPath}`, entry.textContent, labMode);
  };

  const handleSendZipToXjterm = () => {
    if (!selectedPackage) return;
    const projectFiles: GeneratedProjectFile[] = selectedFiles
      .filter((f) => !f.synthetic && !f.isBinary && typeof f.textContent === 'string')
      .slice(0, 40)
      .map((f) => ({
        path: f.originalPath,
        language: f.originalPath.split('.').pop() || 'txt',
        summary: `${f.layer} · ${formatBytes(f.byteSize)}`,
        content: f.textContent || '',
      }));
    onSendToXjterm(selectedPackage.slug, projectFiles);
  };

  const activeFile = useMemo(
    () => selectedFiles.find((f) => f.universalPath === selectedFilePath) || selectedFiles[0] || null,
    [selectedFiles, selectedFilePath]
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Top Intake Dropzone + Package Switcher */}
      <div className="p-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5 shrink-0">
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
              void handleUploadFiles(e.dataTransfer.files);
            }
          }}
          className={`border border-dashed rounded-md p-2.5 transition-colors ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50'
              : 'border-slate-300 bg-white hover:border-slate-400'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-900 flex items-center gap-1.5">
                <Archive className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span className="truncate">Host AI Studio / 3rd-Party ZIP Archive</span>
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                Drop .zip (or .tsx/.html/.py/.json) to compile, resolve deps &amp; run
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onToggleExpandWidth}
                title={isExpandedWidth ? 'Compact right dock' : 'Widen right dock'}
                className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-sm bg-white cursor-pointer"
              >
                {isExpandedWidth ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isCompiling}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-slate-900 text-white rounded-sm hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3 h-3" />
                <span>Load ZIP</span>
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".zip,.html,.htm,.tsx,.ts,.jsx,.js,.mjs,.py,.json,.md,.css"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleUploadFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </div>

          {pipelineSteps.length > 0 && isCompiling && (
            <div className="mt-2 pt-2 border-t border-slate-100 grid grid-cols-5 gap-1">
              {pipelineSteps.map((s) => (
                <div
                  key={s.id}
                  title={s.detail}
                  className={`h-1 rounded-full ${
                    s.status === 'done'
                      ? 'bg-emerald-500'
                      : s.status === 'running'
                        ? 'bg-indigo-500'
                        : s.status === 'error'
                          ? 'bg-rose-500'
                          : 'bg-slate-200'
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Hosted Package Selector */}
        <div className="flex items-center gap-1.5">
          <select
            value={selectedPackage?.id || ''}
            onChange={(e) => onSelectPackage(e.target.value)}
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-sm text-slate-900 font-medium"
          >
            {packages.length === 0 ? (
              <option value="">No ZIP hosted yet — drop a .zip or load sample</option>
            ) : (
              packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.config.name} v{p.config.version} · {getRuntimeLabel(p.detectedType)} ({p.fileCount} files)
                </option>
              ))
            )}
          </select>

          {selectedPackage && (
            <button
              type="button"
              disabled={isCompiling}
              onClick={() => void runCompileAndBoot(selectedPackage, selectedFiles, true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white rounded-sm shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isCompiling ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{isCompiling ? 'Compiling' : 'Compile & Run'}</span>
            </button>
          )}
        </div>

        {packages.length === 0 && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => void handleLoadStarter('web_widget')}
              className="flex-1 py-1 px-2 bg-white border border-slate-200 hover:bg-slate-100 rounded-sm text-slate-700 font-medium cursor-pointer"
            >
              + Sample Web App ZIP
            </button>
            <button
              type="button"
              onClick={() => void handleLoadStarter('hybrid_toolkit')}
              className="flex-1 py-1 px-2 bg-white border border-slate-200 hover:bg-slate-100 rounded-sm text-slate-700 font-medium cursor-pointer"
            >
              + Sample Node/Py ZIP
            </button>
          </div>
        )}

        {statusNotice && (
          <div
            className={`px-2.5 py-1.5 rounded-sm text-[11px] border ${
              statusNotice.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : statusNotice.kind === 'warn'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {statusNotice.text}
          </div>
        )}
      </div>

      {/* Sub-navigation within ZIP Studio Panel */}
      <div className="px-3 py-1.5 border-b border-slate-200 bg-white flex items-center gap-1 shrink-0 text-[11px]">
        {(
          [
            { id: 'runner', label: 'Live Runtime', icon: Cpu },
            { id: 'deps', label: 'Packages', icon: PackagePlus },
            { id: 'files', label: `Files (${selectedFiles.filter((f) => !f.synthetic).length})`, icon: FolderTree },
            { id: 'connect', label: 'Studio Sync', icon: Layers },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-sm font-medium cursor-pointer ${
                subTab === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Content Area */}
      {!selectedPackage ? (
        <div className="flex-1 overflow-y-auto p-5 text-xs text-slate-600 space-y-3">
          <div className="font-semibold text-slate-900">
            End-to-End Hosted ZIP Compiler &amp; Package Manager
          </div>
          <p className="leading-relaxed">
            Drop any completed <strong>.zip</strong> archive exported from AI Studio, GitHub, Vite/React, Node.js, Python, or external toolchains here.
          </p>
          <ul className="space-y-1.5 list-disc pl-4 text-[11px] text-slate-600">
            <li>Compiles multi-file TSX / TypeScript / JSX / CSS / HTML using esbuild virtual filesystem.</li>
            <li>Resolves npm dependencies dynamically via ESM import maps and lets you add/remove packages.</li>
            <li>Executes the entire compiled creation live in this right-side panel with captured stdout/stderr.</li>
            <li>Connects discovered files, schemas, and endpoints directly into Nexus Pipeline, IRDatabase, Code Lab, xjterm, and Google Drive.</li>
          </ul>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
          {subTab === 'runner' && (
            <div className="space-y-2.5 h-full flex flex-col">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="font-mono text-slate-600 truncate">
                  {compileResult ? (
                    <span>
                      {compileResult.compilerEngine} · {compileResult.entryPoint} · FNV1a:{compileResult.fnv1a32}
                    </span>
                  ) : (
                    <span>Entry: {selectedPackage.config.entryPoint}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isRunning && (
                    <button
                      type="button"
                      onClick={() => setIsRunning(false)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200 rounded-sm cursor-pointer"
                    >
                      <Square className="w-3 h-3" />
                      <span>Stop</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void runCompileAndBoot(selectedPackage, selectedFiles, true)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-sm cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${isCompiling ? 'animate-spin' : ''}`} />
                    <span>Rebuild</span>
                  </button>
                </div>
              </div>

              {/* Isolated Compiled App Viewport */}
              <div className="border border-slate-200 rounded-md overflow-hidden bg-white min-h-[340px] flex-1 flex flex-col">
                {isRunning && compileResult?.runnableHtml ? (
                  <iframe
                    key={`${selectedPackage.id}-${runnerNonce}`}
                    title={`Studio ZIP Runtime — ${selectedPackage.config.name}`}
                    sandbox="allow-scripts allow-forms"
                    srcDoc={compileResult.runnableHtml}
                    className="w-full flex-1 min-h-[340px] border-0 bg-white"
                  />
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2.5 bg-slate-50">
                    <Cpu className="w-6 h-6 text-slate-400" />
                    <div className="text-xs font-medium text-slate-800">
                      Ready to compile &amp; run "{selectedPackage.config.name}"
                    </div>
                    <p className="text-[11px] text-slate-500 max-w-xs">
                      Executes inside an origin-isolated sandbox with live console telemetry and Nexus Studio bridge hooks.
                    </p>
                    <button
                      type="button"
                      onClick={() => void runCompileAndBoot(selectedPackage, selectedFiles, true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Compile &amp; Boot Archive</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Live Console Output */}
              <div className="border border-slate-800 bg-slate-950 text-slate-200 rounded-md p-2.5 max-h-36 overflow-y-auto font-mono text-[10px] space-y-1 shrink-0">
                <div className="text-slate-400 flex items-center justify-between border-b border-slate-800 pb-1 mb-1">
                  <span>SANDBOX CONSOLE ({consoleLogs.length})</span>
                  {consoleLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setConsoleLogs([])}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {consoleLogs.length === 0 ? (
                  <div className="text-slate-500">Awaiting runtime output...</div>
                ) : (
                  consoleLogs.map((entry) => (
                    <div
                      key={entry.id}
                      className={
                        entry.level === 'error'
                          ? 'text-rose-400'
                          : entry.level === 'warn'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }
                    >
                      <span className="text-slate-500">[{entry.timestamp}]</span> {entry.message}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {subTab === 'deps' && (
            <div className="space-y-4 text-xs">
              {/* Dependency Adder */}
              <div className="border border-slate-200 rounded-md p-3 space-y-2 bg-slate-50/60">
                <div className="font-semibold text-slate-900 flex items-center justify-between">
                  <span>Hosted Package Manager</span>
                  <button
                    type="button"
                    onClick={onOpenFullPackageManager}
                    className="text-[11px] font-medium text-indigo-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Full Registry</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newDepName}
                    onChange={(e) => setNewDepName(e.target.value)}
                    placeholder="Package name (e.g. recharts, zod)"
                    className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-sm font-mono"
                  />
                  <input
                    type="text"
                    value={newDepVersion}
                    onChange={(e) => setNewDepVersion(e.target.value)}
                    placeholder="latest"
                    className="w-20 px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddDependency()}
                    disabled={!newDepName.trim()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-sm hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              {/* Installed Dependencies List */}
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-semibold text-slate-800 flex items-center justify-between">
                  <span>Declared Dependencies</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {Object.keys(selectedPackage.config.dependencies || {}).length}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
                  {Object.keys(selectedPackage.config.dependencies || {}).length === 0 ? (
                    <div className="p-3 text-[11px] text-slate-500">
                      No declared dependencies in package.json. External imports are still auto-resolved via ESM import map.
                    </div>
                  ) : (
                    Object.entries(selectedPackage.config.dependencies).map(([dep, ver]) => (
                      <div key={dep} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-medium text-slate-900 truncate">{dep}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[11px] text-slate-500">{ver}</span>
                          <button
                            type="button"
                            onClick={() => void handleRemoveDependency(dep)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            title={`Remove ${dep}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Env Variables Manager */}
              <div className="border border-slate-200 rounded-md p-3 space-y-2">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-slate-500" />
                  <span>Runtime Environment Variables</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newEnvKey}
                    onChange={(e) => setNewEnvKey(e.target.value)}
                    placeholder="KEY_NAME"
                    className="w-28 px-2 py-1 text-xs border border-slate-200 rounded-sm font-mono"
                  />
                  <input
                    type="text"
                    value={newEnvValue}
                    onChange={(e) => setNewEnvValue(e.target.value)}
                    placeholder="value"
                    className="flex-1 px-2 py-1 text-xs border border-slate-200 rounded-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddEnvVar()}
                    disabled={!newEnvKey.trim()}
                    className="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-sm cursor-pointer disabled:opacity-45"
                  >
                    Set
                  </button>
                </div>
                {Object.entries(selectedPackage.config.envVars || {}).length > 0 && (
                  <div className="space-y-1 pt-1 max-h-28 overflow-y-auto font-mono text-[11px]">
                    {Object.entries(selectedPackage.config.envVars).map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 bg-slate-50 px-2 py-1 rounded-sm">
                        <span className="text-slate-800 truncate">{k}</span>
                        <span className="text-slate-500 truncate">{v}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Export & Delete */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const blob = await exportUniversalZipBlob(selectedPackage, selectedFiles);
                    triggerBlobDownload(blob, `${selectedPackage.slug}-compiled-v${selectedPackage.version}.zip`);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-50 rounded-sm cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export ZIP</span>
                </button>
                {onSaveZipToDrive && (
                  <button
                    type="button"
                    onClick={async () => {
                      const blob = await exportUniversalZipBlob(selectedPackage, selectedFiles);
                      await onSaveZipToDrive(`${selectedPackage.slug}-v${selectedPackage.version}.zip`, blob);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-50 rounded-sm cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Save to Drive</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void onDeletePackage(selectedPackage.id)}
                  className="p-1.5 text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-sm cursor-pointer"
                  title="Uninstall package"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {subTab === 'files' && (
            <div className="space-y-2.5 text-xs">
              <select
                value={selectedFilePath}
                onChange={(e) => setSelectedFilePath(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-sm font-mono text-[11px] bg-white"
              >
                {selectedFiles.map((f) => (
                  <option key={f.universalPath} value={f.universalPath}>
                    {f.originalPath} ({formatBytes(f.byteSize)}){f.synthetic ? ' [adapter]' : ''}
                  </option>
                ))}
              </select>

              {activeFile && (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px]">
                    <span className="font-mono text-slate-700 truncate">{activeFile.universalPath}</span>
                    {!activeFile.isBinary && activeFile.textContent && (
                      <button
                        type="button"
                        onClick={handleOpenEntryInCodeLab}
                        className="text-indigo-700 hover:underline font-medium cursor-pointer shrink-0"
                      >
                        Open in Code Lab
                      </button>
                    )}
                  </div>
                  <pre className="p-2.5 bg-slate-950 text-slate-100 font-mono text-[11px] overflow-auto max-h-80 whitespace-pre-wrap">
                    {activeFile.isBinary
                      ? `[Binary asset: ${activeFile.mimeType} · ${formatBytes(activeFile.byteSize)}]`
                      : (activeFile.textContent || '').slice(0, 12000)}
                  </pre>
                </div>
              )}
            </div>
          )}

          {subTab === 'connect' && (
            <div className="space-y-2.5 text-xs">
              <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-md text-slate-800 space-y-1">
                <div className="font-semibold text-indigo-950 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-indigo-700" />
                  <span>Integrate ZIP Into Nexus Studio Core</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Wire this compiled ZIP creation directly into the studio’s forensic pipeline, IRDatabase ERD, URL endpoints, Code Lab, and terminal.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleAttachToStudioPipeline()}
                className="w-full flex items-center justify-between px-3 py-2.5 bg-white border border-slate-200 hover:border-slate-400 rounded-md cursor-pointer"
              >
                <span className="flex items-center gap-2 font-medium text-slate-900">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  <span>Attach Files to Pipeline &amp; IRDatabase</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500">{selectedPackage.fileCount} files</span>
              </button>

              <button
                type="button"
                onClick={handleSyncEndpoints}
                className="w-full flex items-center justify-between px-3 py-2.5 bg-white border border-slate-200 hover:border-slate-400 rounded-md cursor-pointer"
              >
                <span className="flex items-center gap-2 font-medium text-slate-900">
                  <Globe className="w-4 h-4 text-indigo-600" />
                  <span>Sync Endpoints to URL DB &amp; Persistent Store</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {compileResult?.detectedEndpoints.length ?? 0} found
                </span>
              </button>

              <button
                type="button"
                onClick={handleOpenEntryInCodeLab}
                className="w-full flex items-center justify-between px-3 py-2.5 bg-white border border-slate-200 hover:border-slate-400 rounded-md cursor-pointer"
              >
                <span className="flex items-center gap-2 font-medium text-slate-900">
                  <Code2 className="w-4 h-4 text-amber-600" />
                  <span>Open Selected File in Code Lab</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500 truncate max-w-[110px]">
                  {selectedPackage.config.entryPoint}
                </span>
              </button>

              <button
                type="button"
                onClick={handleSendZipToXjterm}
                className="w-full flex items-center justify-between px-3 py-2.5 bg-white border border-slate-200 hover:border-slate-400 rounded-md cursor-pointer"
              >
                <span className="flex items-center gap-2 font-medium text-slate-900">
                  <Terminal className="w-4 h-4 text-slate-700" />
                  <span>Mount Project in xjterm Workspace</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500">VFS</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
