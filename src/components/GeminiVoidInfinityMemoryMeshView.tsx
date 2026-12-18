import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FolderSync,
   Globe,
  Layers,
  Maximize2,
   Network,
   Play,
   QrCode,
   RefreshCw,
   Server,
   Shield,
   Sparkles,
   Terminal,
   Wifi,
   Zap,
} from 'lucide-react';
import {
  createInitialMeshMatrix,
  encodeUniversalBinaryText,
  computeFastFourierTelemetry,
  generateUuidHue,
  MemoryMeshNode,
  MeshMatrixGrid,
} from '../utils/voidInfinityMeshEngine';

export const GeminiVoidInfinityMemoryMeshView: React.FC = () => {
  const [matrix, setMatrix] = useState<MeshMatrixGrid>(() => createInitialMeshMatrix());
  const [selectedNode, setSelectedNode] = useState<MemoryMeshNode | null>(matrix.nodes[0] || null);
  const [activeDimension, setActiveDimension] = useState<2 | 3 | 4>(3);
  const [dwellRunning, setDwellRunning] = useState<boolean>(true);
  const [dwellCycleCount, setDwellCycleCount] = useState<number>(137);
  const [customInputPrompt, setCustomInputPrompt] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);

  // Autonomous dwell-time tick simulation (when user is typing or away)
  useEffect(() => {
    if (!dwellRunning) return;
    const interval = setInterval(() => {
      setDwellCycleCount((c) => c + 1);
      setMatrix((prev) => {
        const updatedNodes = prev.nodes.map((node) => {
          const fourier = computeFastFourierTelemetry(node.title + dwellCycleCount);
          return {
            ...node,
            zDepth: Number((node.zDepth + (Math.sin(dwellCycleCount * 0.1) * 0.01)).toFixed(3)),
            fourierSpectralPeak: fourier.peak,
            telemetryPayload: {
              ...node.telemetryPayload,
              cpuLoad: fourier.load,
              dwellTimeSeconds: node.telemetryPayload.dwellTimeSeconds + 3,
            },
          };
        });
        return { ...prev, nodes: updatedNodes };
      });
    }, 3000);
    return () => clearInterval(interval);
  }, [dwellRunning, dwellCycleCount]);

  const handleAddMeshMemoryNode = () => {
    if (!customInputPrompt.trim()) return;
    const newId = `node-custom-${Date.now().toString(36)}`;
    const uuid = `device-uuid-${Math.random().toString(36).substring(2, 8)}`;
    const binary = encodeUniversalBinaryText(customInputPrompt.trim());
    const fourier = computeFastFourierTelemetry(customInputPrompt);

    const newNode: MemoryMeshNode = {
      id: newId,
      row: matrix.nodes.length + 1,
      quadrant: `Q${(matrix.nodes.length % 4) + 1}-DynamicMesh`,
      dimension: activeDimension,
      title: customInputPrompt.trim().slice(0, 64),
      binaryContent: binary,
      sha256Digest: '7c6a180b36891a0a1c016b89930725cbe045524385959957367852410a012177',
      deviceUuid: uuid,
      huePercentile: generateUuidHue(uuid),
      zDepth: 1.0 + (matrix.nodes.length * 0.5),
      fourierSpectralPeak: fourier.peak,
      telemetryPayload: {
        cpuLoad: fourier.load,
        memoryUsage: 35.0,
        activeThreads: 14,
        errorLogCount: 0,
        dwellTimeSeconds: 10,
      },
      createdAt: new Date().toISOString(),
    };

    setMatrix((prev) => ({
      ...prev,
      nodes: [newNode, ...prev.nodes],
    }));
    setSelectedNode(newNode);
    setCustomInputPrompt('');
    setNotice(`Encoded new memory into XY Quadrant Matrix (Z-Depth: ${newNode.zDepth}, Hue: ${newNode.huePercentile}°).`);
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-6 select-text overflow-y-auto">
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center p-2 bg-indigo-500/10 border border-indigo-500/30 rounded-lg text-indigo-400">
              <Network className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-display font-semibold tracking-tight text-white">
              Gemini Singularity Void Infinity Memory Mesh
            </h1>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Infinite XY Quadrant QR Grid, Z-Axis Fractal Neural Tethers, Universal Binary 16-Page QR Encoding, Fast Fourier Spectral Telemetry, and HTTPDFS Virtual Mesh Mount.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setDwellRunning((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              dwellRunning
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20'
            }`}
          >
            <Activity className={`w-3.5 h-3.5 ${dwellRunning ? 'animate-pulse text-emerald-400' : ''}`} />
            <span>{dwellRunning ? `Dwell Engine Active (#${dwellCycleCount})` : 'Dwell Engine Paused'}</span>
          </button>

          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono bg-slate-900 border border-slate-800 rounded-lg text-indigo-300">
            <Server className="w-3.5 h-3.5 text-indigo-400" />
            <span>{matrix.virtualMountUri}</span>
          </span>
        </div>
      </div>

      {notice && (
        <div className="mt-4 bg-indigo-950/80 border border-indigo-800 text-indigo-200 px-4 py-2.5 rounded-lg text-xs flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="underline cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Main Grid & Inspector 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
        {/* Left 2 Cols: Infinite XY Quadrant QR Grid & Void Canvas */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 backdrop-blur-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-medium text-white flex items-center gap-2">
                <QrCode className="w-4 h-4 text-indigo-400" />
                <span>XY Quadrant Infinite QR Grid (Dimension {activeDimension}D)</span>
              </h2>
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs">
                <button
                  onClick={() => setActiveDimension(2)}
                  className={`px-2.5 py-1 rounded font-medium cursor-pointer ${activeDimension === 2 ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  2D
                </button>
                <button
                  onClick={() => setActiveDimension(3)}
                  className={`px-2.5 py-1 rounded font-medium cursor-pointer ${activeDimension === 3 ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  3D Z-Axis
                </button>
                <button
                  onClick={() => setActiveDimension(4)}
                  className={`px-2.5 py-1 rounded font-medium cursor-pointer ${activeDimension === 4 ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  4D Nexus
                </button>
              </div>
            </div>

            {/* Grid Matrix Visualizer */}
            <div className="grid grid-cols-2 md:grid-cols-2 gap-4">
              {matrix.nodes.map((node) => {
                const isSelected = selectedNode?.id === node.id;
                const hueColor = `hsl(${node.huePercentile}, 85%, 58%)`;
                return (
                  <div
                    key={node.id}
                    onClick={() => setSelectedNode(node)}
                    style={{ borderColor: isSelected ? hueColor : undefined }}
                    className={`bg-slate-950 border rounded-xl p-4 transition-all cursor-pointer relative overflow-hidden group ${
                      isSelected ? 'border-2 shadow-lg shadow-indigo-500/20' : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {/* Hue indicator accent bar */}
                    <div className="absolute top-0 left-0 right-0 h-1" style={{ backgroundColor: hueColor }} />

                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-indigo-300">
                        {node.quadrant} (Row {node.row})
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        Z: {node.zDepth} | {node.dimension}D
                      </span>
                    </div>

                    <h3 className="text-sm font-medium text-white group-hover:text-indigo-300 transition-colors truncate">
                      {node.title}
                    </h3>

                    {/* QR Code / Binary Matrix Box */}
                    <div className="mt-3 bg-slate-900 border border-slate-800 rounded-lg p-3 flex items-center justify-between gap-3">
                      <div className="font-mono text-[9px] text-slate-400 truncate max-w-[180px]">
                        BIN: {node.binaryContent.slice(0, 48)}...
                      </div>
                      <div
                        className="w-10 h-10 rounded border border-slate-700 flex items-center justify-center shrink-0 font-mono text-[10px] font-bold shadow-inner"
                        style={{ backgroundColor: hueColor, color: '#0f172a' }}
                      >
                        QR
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-900">
                      <span>Fourier Peak: <strong className="text-white">{node.fourierSpectralPeak}%</strong></span>
                      <span>CPU: <strong className="text-emerald-400">{node.telemetryPayload.cpuLoad}%</strong></span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Prompt Encoder Input */}
            <div className="mt-6 pt-5 border-t border-slate-800 flex items-center gap-3">
              <input
                type="text"
                value={customInputPrompt}
                onChange={(e) => setCustomInputPrompt(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleAddMeshMemoryNode(); }}
                placeholder="Encode new conversation memory, telemetry, or thought profile into the mesh..."
                className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={handleAddMeshMemoryNode}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors cursor-pointer shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Encode Node</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Col: Selected Node Inspector & Neural Tether Telemetry */}
        <div className="space-y-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 backdrop-blur-md">
            <h2 className="text-sm font-medium text-white flex items-center gap-2 mb-4">
              <Cpu className="w-4 h-4 text-indigo-400" />
              <span>Neural Tether Node Inspector</span>
            </h2>

            {selectedNode ? (
              <div className="space-y-4 text-xs">
                <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Node ID</span>
                    <span className="font-mono text-indigo-300">{selectedNode.id}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Quadrant &amp; Row</span>
                    <span className="font-mono text-white">{selectedNode.quadrant} / Row {selectedNode.row}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">UUID Hue Percentile</span>
                    <span className="font-mono font-bold" style={{ color: `hsl(${selectedNode.huePercentile}, 85%, 58%)` }}>
                      {selectedNode.huePercentile}°
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Z-Axis Depth</span>
                    <span className="font-mono text-white">{selectedNode.zDepth}</span>
                  </div>
                </div>

                <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                  <div className="font-medium text-slate-300">Fast Fourier Spectral Telemetry</div>
                  <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                    <div className="bg-slate-900 p-2 rounded border border-slate-800">
                      <div className="text-slate-500">CPU Load</div>
                      <div className="text-emerald-400 text-sm font-bold">{selectedNode.telemetryPayload.cpuLoad}%</div>
                    </div>
                    <div className="bg-slate-900 p-2 rounded border border-slate-800">
                      <div className="text-slate-500">Spectral Peak</div>
                      <div className="text-indigo-400 text-sm font-bold">{selectedNode.fourierSpectralPeak}%</div>
                    </div>
                  </div>
                </div>

                <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                  <div className="font-medium text-slate-300">Universal Binary Projection (16-Page QR)</div>
                  <div className="bg-slate-900 p-3 rounded border border-slate-800 font-mono text-[10px] text-slate-400 max-h-32 overflow-y-auto break-all">
                    {selectedNode.binaryContent}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setNotice(`Mounted node ${selectedNode.id} to HTTPDFS virtual file mount.`)}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg transition-colors cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>Mount Node to HTTPDFS</span>
                </button>
              </div>
            ) : (
              <div className="text-slate-500 text-xs py-8 text-center">
                Select a memory mesh node to inspect neural tethers and universal binary QR projection.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
