import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  Play,
  Terminal,
  XCircle,
} from 'lucide-react';

interface DigestFormatValidation {
  format: 'MD5_CANDIDATE' | 'SHA256_CANDIDATE' | 'UNKNOWN';
  valid_hex_format: boolean;
  characters: number;
}

interface NexusIoKompressAuditResult {
  system: 'NEXUS_IO_KOMPRESS';
  version: '1.0';
  transport: {
    encoding: 'C' | 'R';
    original_bytes: number;
    transferred_bytes: number;
    saved_bytes: number;
    compression_ratio: number;
    frame_header_hex: string;
    frame_total_bytes: number;
    length_verified: boolean;
  };
  cryptography: {
    sha256: string;
    sha256_verified: boolean;
    sha256_format: DigestFormatValidation;
    md5_legacy: string;
    md5_format: DigestFormatValidation;
  };
  reversible_arx: {
    roundtrip_verified: boolean;
    state_words: 8;
    word_size: 32;
    is_cryptographic_hash: false;
    initial_hex: string;
    forward_hex: string;
    recovered_hex: string;
    rounds: number;
  };
  performance: {
    processing_seconds: number;
  };
  custom_digest_check?: {
    input: string;
    result: DigestFormatValidation;
  };
  status: 'PASS' | 'FAIL';
  executed_at: string;
}

const DEFAULT_PAYLOAD =
  'Bijective digit interlacing and probabilistic potential optimization chains.';
const DEFAULT_SEED_HEX =
  '55AA55AAFF00FF00EEDDEECCBBAA99887766554433221100F0E0D0C0B0A09080';

export interface NexusIoKompressPanelProps {
  onAuditCompleted?: (summary: string) => void;
}

export const NexusIoKompressPanel: React.FC<NexusIoKompressPanelProps> = ({
  onAuditCompleted,
}) => {
  const [payloadText, setPayloadText] = useState(DEFAULT_PAYLOAD);
  const [compressionLevel, setCompressionLevel] = useState(1);
  const [forceRaw, setForceRaw] = useState(false);
  const [seedHex, setSeedHex] = useState(DEFAULT_SEED_HEX);
  const [inspectDigest, setInspectDigest] = useState('');
  const [result, setResult] = useState<NexusIoKompressAuditResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const runPipeline = useCallback(
    async (notify = false) => {
      setIsRunning(true);
      setError(null);
      try {
        const resp = await fetch('/api/htos/iokompress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            payloadText,
            compressionLevel,
            forceRaw,
            seedHex,
            inspectDigest: inspectDigest.trim() || undefined,
          }),
        });
        const data = (await resp.json()) as NexusIoKompressAuditResult & { error?: string };
        if (!resp.ok) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        setResult(data);
        if (notify) {
          onAuditCompleted?.(
            `NEXUS I/O-KOMPRESS v1.0 ${data.status}: ${data.transport.original_bytes}B → ${data.transport.transferred_bytes}B (mode ${data.transport.encoding}), ARX bit-exact ${data.reversible_arx.roundtrip_verified ? 'PASS' : 'FAIL'}.`
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Pipeline execution failed.');
      } finally {
        setIsRunning(false);
      }
    },
    [payloadText, compressionLevel, forceRaw, seedHex, inspectDigest, onAuditCompleted]
  );

  useEffect(() => {
    void runPipeline(false);
    // Run initial baseline verification once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDownloadLatestJson = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2) + '\n'], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'latest.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Control Header & Pipeline Form */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                NEXUS I/O-KOMPRESS v1.0 — Binary Frame, ReversibleARX & Cryptography Audit
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Executes the exact 9-byte stream frame (<span className="font-mono">mode + uint64BE + zlib/raw</span>),
              independent SHA-256 & legacy MD5 audit, and 8×32-bit bit-interlaced{' '}
              <span className="font-mono">ReversibleARX</span> round-trip verification. Also runnable
              in <span className="font-mono">xjterm</span> via <span className="font-mono">iokompress</span>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/api/htos/iokompress/script"
              download="nexus-iokompress-v1.sh"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Download .sh Script</span>
            </a>
            <button
              type="button"
              onClick={handleDownloadLatestJson}
              disabled={!result}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export latest.json</span>
            </button>
            <button
              type="button"
              onClick={() => void runPipeline(true)}
              disabled={isRunning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 rounded-md cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isRunning ? 'Running…' : 'Run Pipeline Audit'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <label className="lg:col-span-7 block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Stream Producer Payload (UTF-8)
            </span>
            <textarea
              rows={3}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
            />
          </label>

          <div className="lg:col-span-5 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Zlib Level (1–9)
                </span>
                <input
                  type="number"
                  min={1}
                  max={9}
                  value={compressionLevel}
                  onChange={(e) => setCompressionLevel(Number(e.target.value) || 1)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="flex items-end gap-2 pb-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forceRaw}
                  onChange={(e) => setForceRaw(e.target.checked)}
                />
                <span>Force Raw Mode (R)</span>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                256-Bit ReversibleARX Seed (Hex)
              </span>
              <input
                type="text"
                value={seedHex}
                onChange={(e) => setSeedHex(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Optional Digest Format Check (validate_digest)
              </span>
              <input
                type="text"
                placeholder="Paste a 32-char MD5 or 64-char SHA-256 hex digest…"
                value={inspectDigest}
                onChange={(e) => setInspectDigest(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}
      </section>

      {result && (
        <>
          {/* Transport & Status Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">Audit Status</div>
              <div
                className={`mt-1 font-semibold inline-flex items-center gap-1.5 ${
                  result.status === 'PASS'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {result.status === 'PASS' ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <XCircle className="w-3.5 h-3.5" />
                )}
                <span>{result.status}</span>
              </div>
            </div>
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">Transport Mode</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                {result.transport.encoding === 'C' ? 'C (zlib deflate)' : 'R (raw bypass)'}
              </div>
            </div>
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">Original → Transfer</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                {result.transport.original_bytes}B → {result.transport.transferred_bytes}B (
                {result.transport.compression_ratio}x)
              </div>
            </div>
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">9-Byte Header Hex</div>
              <div className="mt-1 text-slate-800 dark:text-slate-200 truncate">
                {result.transport.frame_header_hex}
              </div>
            </div>
            <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-[10px] uppercase text-slate-500">Processing Time</div>
              <div className="mt-1 font-semibold text-teal-700 dark:text-teal-400">
                {(result.performance.processing_seconds * 1000).toFixed(3)} ms
              </div>
            </div>
          </section>

          {/* ReversibleARX + Cryptography + JSON Output */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    ReversibleARX (8×32-bit · Interlace 0x55555555 / 0xAAAAAAAA)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Experimental reversible state transform ·{' '}
                    <span className="font-mono">is_cryptographic_hash: false</span>
                  </p>
                </div>
                <span
                  className={`font-mono text-xs font-semibold ${
                    result.reversible_arx.roundtrip_verified
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {result.reversible_arx.roundtrip_verified ? 'ROUNDTRIP PASS' : 'ROUNDTRIP FAIL'}
                </span>
              </div>

              <div className="space-y-2 text-[11px] font-mono">
                <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                  <div className="text-[10px] uppercase text-slate-500">Initial 8-Word State</div>
                  <div className="text-slate-800 dark:text-slate-200 break-all mt-0.5">
                    {result.reversible_arx.initial_hex}
                  </div>
                </div>
                <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                  <div className="text-[10px] uppercase text-slate-500">
                    After {result.reversible_arx.rounds} Forward Rounds + Interlace + Potential
                  </div>
                  <div className="text-teal-700 dark:text-teal-400 break-all mt-0.5">
                    {result.reversible_arx.forward_hex}
                  </div>
                </div>
                <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                  <div className="text-[10px] uppercase text-slate-500">
                    After Reversed Backward Rounds (Recovered)
                  </div>
                  <div className="text-emerald-700 dark:text-emerald-400 break-all mt-0.5">
                    {result.reversible_arx.recovered_hex}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs font-mono">
                <div>
                  <span className="text-[10px] uppercase text-slate-500 block">
                    SHA-256 ({result.cryptography.sha256_format.format} · verified:{' '}
                    {String(result.cryptography.sha256_verified)})
                  </span>
                  <span className="text-slate-900 dark:text-slate-100 break-all text-[11px]">
                    {result.cryptography.sha256}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500 block">
                    MD5 Legacy ({result.cryptography.md5_format.format} · 32 hex)
                  </span>
                  <span className="text-slate-600 dark:text-slate-400 break-all text-[11px]">
                    {result.cryptography.md5_legacy}
                  </span>
                </div>
                {result.custom_digest_check && (
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                    <div className="text-[10px] uppercase text-slate-500">
                      Custom validate_digest Result
                    </div>
                    <div className="text-slate-900 dark:text-slate-100 mt-0.5">
                      {result.custom_digest_check.result.format} · valid_hex:{' '}
                      {String(result.custom_digest_check.result.valid_hex_format)} ·{' '}
                      {result.custom_digest_check.result.characters} chars
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Audit Output (results/latest.json)
                </h3>
                <span className="font-mono text-[11px] text-slate-500">
                  NEXUS_IO_KOMPRESS v1.0
                </span>
              </div>
              <pre className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-auto max-h-[420px]">
                {JSON.stringify(result, null, 2)}
              </pre>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
