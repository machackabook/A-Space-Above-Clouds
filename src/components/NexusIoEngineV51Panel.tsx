import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Layers,
  Play,
  Terminal,
  Zap,
} from 'lucide-react';

interface PipelineStageLog {
  stage: number;
  action: string;
  codec?: string;
  strategy?: string;
  latency_ms: number;
  block_hash: string;
}

interface NexusIoEngineV51Result {
  system: 'NEXUS_ENTERPRISE_IO_ENGINE';
  version: '5.1';
  blueprint: string;
  original_bytes: number;
  final_bytes: number;
  execution_log: PipelineStageLog[];
  status: 'PROCESSED' | 'PIPELINE_FAULT' | 'SYSTEM_ERROR';
  executed_at: string;
  error?: string;
}

export interface NexusIoEngineV51PanelProps {
  onAuditCompleted?: (summary: string) => void;
}

export const NexusIoEngineV51Panel: React.FC<NexusIoEngineV51PanelProps> = ({
  onAuditCompleted,
}) => {
  const [blueprint, setBlueprint] = useState('Uv | Bun | Pip | redirect nexus_vault.bin');
  const [payloadText, setPayloadText] = useState(
    'Multi-runtime parallel data mesh payload for NEXUS Enterprise I/O Engine V5.1.'
  );
  const [result, setResult] = useState<NexusIoEngineV51Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const runEngine = useCallback(
    async (notify = false) => {
      setIsRunning(true);
      setError(null);
      try {
        const resp = await fetch('/api/htos/ioengine-v51', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ blueprint, payloadText }),
        });
        const data = (await resp.json()) as NexusIoEngineV51Result;
        if (!resp.ok || data.status !== 'PROCESSED') {
          throw new Error(data.error || data.status || `HTTP ${resp.status}`);
        }
        setResult(data);
        if (notify) {
          onAuditCompleted?.(
            `NEXUS I/O Engine V5.1 executed ${data.execution_log.length} stages successfully (${data.original_bytes}B → ${data.final_bytes}B).`
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Engine pipeline execution failed.');
      } finally {
        setIsRunning(false);
      }
    },
    [blueprint, payloadText, onAuditCompleted]
  );

  useEffect(() => {
    void runEngine(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                NEXUS Enterprise Concurrent Network & File-System I/O Engine (V5.1)
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              A fault-tolerant, asynchronous parallel data mesh integrating multi-runtime syntax symbols
              (<span className="font-mono">Uv | Bun | Pip</span>), unbounded Q-learning resource
              controllers, and 256-bit bijective ARX block verification.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runEngine(true)}
            disabled={isRunning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 rounded-md cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{isRunning ? 'Executing Mesh…' : 'Run V5.1 Pipeline'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          <label className="lg:col-span-7 block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Pipeline Blueprint (Expression Chaining)
            </span>
            <input
              type="text"
              value={blueprint}
              onChange={(e) => setBlueprint(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="lg:col-span-5 block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Payload Text Stream
            </span>
            <input
              type="text"
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
            />
          </label>
        </div>

        {error && (
          <div className="p-3 rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}
      </section>

      {result && (
        <>
          {/* Summary Metric Cards */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">Engine Status</div>
              <div className="mt-1 font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{result.status}</span>
              </div>
            </div>
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">Original → Final Size</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                {result.original_bytes} B → {result.final_bytes} B
              </div>
            </div>
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">Stages Evaluated</div>
              <div className="mt-1 font-semibold text-teal-700 dark:text-teal-400">
                {result.execution_log.length} Blocks
              </div>
            </div>
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">Architecture</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                {result.system} v{result.version}
              </div>
            </div>
          </section>

          {/* Execution Stages Log & Raw JSON */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Multi-Runtime Stage Execution Log
                </h3>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden text-xs font-mono">
                {result.execution_log.map((log) => (
                  <div key={log.stage} className="p-3 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950/40">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Stage [{log.stage}] · {log.action}
                        </span>
                        {log.codec && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400 border border-teal-200 dark:border-teal-800">
                            {log.codec}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {log.strategy || `Block Hash: ${log.block_hash}`}
                      </div>
                    </div>
                    <div className="text-right shrink-0 text-slate-700 dark:text-slate-300">
                      <div>{log.latency_ms} ms</div>
                      <div className="text-[10px] text-slate-400 font-mono">hash: {log.block_hash}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Engine Response JSON
                </h3>
                <span className="font-mono text-[11px] text-slate-500">V5.1 Mesh</span>
              </div>
              <pre className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-auto max-h-[340px]">
                {JSON.stringify(result, null, 2)}
              </pre>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
