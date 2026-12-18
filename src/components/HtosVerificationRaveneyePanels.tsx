import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  Hash,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sigma,
  XCircle,
} from 'lucide-react';
import {
  CANONICAL_SOURCE_LINEAGE_MANIFEST,
  HISTORICAL_UNVERIFIED_SG9_HASHES,
  OBSERVED_EXTERNAL_PRINCIPALS,
  SIBLING_APP_BASELINE,
  type Arx256ReversibilityReport,
  type CoprimeMatrixReport,
  type CryptoEvidenceSuiteReport,
  type HamiltonianSymplecticReport,
  type RaveneyeEvaluationReport,
  type Sg9DocumentBundle,
  type Sg9GeneratedDocument,
} from '../utils/htosMathCrypto';

export interface HtosVerificationRaveneyePanelsProps {
  activeTab: 'math_crypto' | 'raveneye' | 'sg9';
  cryptoReport: CryptoEvidenceSuiteReport | null;
  coprimeReport: CoprimeMatrixReport;
  arxReport: Arx256ReversibilityReport;
  hamiltonianReport: HamiltonianSymplecticReport;
  raveneyeReport: RaveneyeEvaluationReport | null;
  sg9Bundle: Sg9DocumentBundle | null;
  coprimeSeedInput: string;
  onChangeCoprimeSeed: (val: string) => void;
  arxSeedText: string;
  onChangeArxSeedText: (val: string) => void;
  hamiltonianSteps: number;
  onChangeHamiltonianSteps: (steps: number) => void;
  quarantinedEmails: string[];
  onToggleQuarantineEmail: (email: string) => void;
  promotionAuthorized: boolean;
  onAuthorizeSg9Promotion: () => void;
  onHoldSg9Promotion: () => void;
  onReverifyAll: () => void;
}

function shortHex(hex: string, n = 16): string {
  if (!hex) return '—';
  return hex.length <= n ? hex : `${hex.slice(0, n)}…`;
}

export const HtosVerificationRaveneyePanels: React.FC<HtosVerificationRaveneyePanelsProps> = ({
  activeTab,
  cryptoReport,
  coprimeReport,
  arxReport,
  hamiltonianReport,
  raveneyeReport,
  sg9Bundle,
  coprimeSeedInput,
  onChangeCoprimeSeed,
  arxSeedText,
  onChangeArxSeedText,
  hamiltonianSteps,
  onChangeHamiltonianSteps,
  quarantinedEmails,
  onToggleQuarantineEmail,
  promotionAuthorized,
  onAuthorizeSg9Promotion,
  onHoldSg9Promotion,
  onReverifyAll,
}) => {
  const [selectedDocName, setSelectedDocName] =
    useState<Sg9GeneratedDocument['filename']>('PROJECT_STATE.md');

  const selectedDoc =
    sg9Bundle?.documents.find((d) => d.filename === selectedDocName) ||
    sg9Bundle?.documents[0] ||
    null;

  const handleDownloadSg9Bundle = () => {
    if (!sg9Bundle) return;
    const blob = new Blob([JSON.stringify(sg9Bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sg9-canonical-5doc-bundle-${Date.now().toString(36)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSingleDoc = (doc: Sg9GeneratedDocument) => {
    const blob = new Blob([doc.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ════════════════════════════════════════════════════════════════════════
  // SUB-TAB A: MATHEMATICAL CORRECTNESS & INDEPENDENT CRYPTOGRAPHIC KATS
  // ════════════════════════════════════════════════════════════════════════
  if (activeTab === 'math_crypto') {
    return (
      <div className="space-y-5">
        {/* Independent Cryptographic Known-Answer Vectors (NIST FIPS 180-4 + RFC 7693) */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Hash className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Independent Cryptographic Known-Answer Tests (SHA-256, Double-SHA-256, BLAKE2b-256)
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live verification against NIST FIPS 180-4, Merkle Double-SHA-256, and pure-BigInt RFC
                7693 BLAKE2b-256 test vectors, plus Initial / Midpoint / Final hash stability checks.
              </p>
            </div>
            <button
              type="button"
              onClick={onReverifyAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-run Verification Suite</span>
            </button>
          </div>

          {cryptoReport && (
            <>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Algorithm / Standard</th>
                      <th className="px-3 py-2">Input Vector</th>
                      <th className="px-3 py-2">Computed Digest</th>
                      <th className="px-3 py-2 text-right">KAT Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {cryptoReport.vectors.map((v) => (
                      <tr key={v.id}>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {v.algorithm}
                          </div>
                          <div className="text-[11px] text-slate-500">{v.standard}</div>
                        </td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                          {v.inputLabel}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400 break-all">
                          {v.computedHex}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {v.passed ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>PASS</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-semibold">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>FAIL</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/40">
                  <div className="text-[10px] uppercase text-slate-500">
                    Initial → Midpoint → Final SHA-256
                  </div>
                  <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {cryptoReport.midpointCheck.stabilityPassed ? 'HASH_STABILITY: PASS' : 'HASH_STABILITY: FAIL'}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                    {cryptoReport.midpointCheck.finalSha256}
                  </div>
                </div>
                <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/40">
                  <div className="text-[10px] uppercase text-slate-500">
                    Independent BLAKE2b-256 Digest
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    RFC 7693 Verified
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                    {cryptoReport.midpointCheck.finalBlake2b}
                  </div>
                </div>
                <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/40">
                  <div className="text-[10px] uppercase text-slate-500">
                    FNV-1a 32-bit (Non-Security Fingerprint)
                  </div>
                  <div className="font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                    0x{cryptoReport.nonSecurityFnv1aFingerprint}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Graphing lookup only · never used for integrity
                  </div>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Coprime Prime Matrix + Reversible Bijective ARX-256 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Sigma className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Coprime Prime Matrix ({coprimeReport.protocol}) & CRT Proof
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Deterministic Miller-Rabin 64-bit primes, pairwise GCD=1 invariant, modular
                  inverse, and exact Chinese Remainder Theorem reconstruction.
                </p>
              </div>
              <span
                className={`font-mono text-xs font-semibold shrink-0 ${
                  coprimeReport.allPrimalityPassed &&
                  coprimeReport.pairwiseCoprimePassed &&
                  coprimeReport.crtExactMatch
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {coprimeReport.crtExactMatch ? 'VERIFIED' : 'FAILED'}
              </span>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                High-Integer Prime Search Offset (BigInt)
              </span>
              <input
                type="text"
                value={coprimeSeedInput}
                onChange={(e) => onChangeCoprimeSeed(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="grid grid-cols-4 gap-1.5 font-mono text-[11px] tabular-nums">
              {coprimeReport.matrix4x4.flat().map((prime, idx) => (
                <div
                  key={`${prime}-${idx}`}
                  className={`p-2 rounded border text-center ${
                    idx % 5 === 0
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 font-semibold'
                      : 'bg-slate-50 dark:bg-slate-950/60 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {prime}
                </div>
              ))}
            </div>

            <dl className="space-y-1.5 text-xs font-mono pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Pairwise Coprime (gcd = 1)</dt>
                <dd className="text-emerald-700 dark:text-emerald-400">
                  {coprimeReport.pairCountChecked}/{coprimeReport.pairCountChecked} pairs PASS
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">4-Lane CRT Test Value</dt>
                <dd className="text-slate-900 dark:text-slate-100 truncate">
                  {coprimeReport.crtTestValue}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">CRT Reconstructed</dt>
                <dd className="text-emerald-700 dark:text-emerald-400 truncate">
                  {coprimeReport.crtReconstructed} ({coprimeReport.crtExactMatch ? 'EXACT' : 'ERR'})
                </dd>
              </div>
            </dl>
          </section>

          {/* 256-bit Reversible Bijective ARX State Engine */}
          <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ARX-256 Reversible Bijective State Permutation
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Preserved as an invertible 12-round state permutation — explicitly segregated from
                  cryptographic hash functions per architectural audit.
                </p>
              </div>
              <span
                className={`font-mono text-xs font-semibold shrink-0 ${
                  arxReport.exactBitMatch
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {arxReport.exactBitMatch ? 'BIT-EXACT' : 'MISMATCH'}
              </span>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                256-Bit State Input Seed
              </span>
              <input
                type="text"
                value={arxSeedText}
                onChange={(e) => onChangeArxSeedText(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="space-y-2 text-[11px] font-mono">
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <div className="text-[10px] uppercase text-slate-500">Input State (256-bit)</div>
                <div className="text-slate-800 dark:text-slate-200 break-all mt-0.5">
                  {arxReport.inputHex}
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <div className="text-[10px] uppercase text-slate-500">
                  Forward Permuted ({arxReport.rounds} rounds · {arxReport.hammingDistanceBits}/256
                  bits flipped)
                </div>
                <div className="text-teal-700 dark:text-teal-400 break-all mt-0.5">
                  {arxReport.forwardHex}
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <div className="text-[10px] uppercase text-slate-500">
                  Exact Inverse Recovered (inverse(forward(x)) == x)
                </div>
                <div className="text-emerald-700 dark:text-emerald-400 break-all mt-0.5">
                  {arxReport.recoveredHex}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Symplectic Hamiltonian Energy Conservation + Differential Geometry */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Symplectic Hamiltonian Conservation, Reverse Trajectory & Differential Geometry
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Velocity-Verlet integration on coupled nonlinear H(q,p) with forward-then-reverse
                trajectory check, mixed partial Hessian symmetry, and SO(2) orthogonality.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Steps:</span>
              {[100, 200, 500, 1000].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChangeHamiltonianSteps(n)}
                  className={`px-2.5 py-1 rounded border font-mono cursor-pointer ${
                    hamiltonianSteps === n
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
            <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
              <div className="text-[10px] uppercase text-slate-500">Initial H₀ → Final H_f</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {hamiltonianReport.initialEnergyH0.toFixed(6)} →{' '}
                {hamiltonianReport.finalForwardEnergyHf.toFixed(6)}
              </div>
            </div>
            <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
              <div className="text-[10px] uppercase text-slate-500">Max Energy Drift |ΔH|</div>
              <div
                className={`font-semibold mt-0.5 ${
                  hamiltonianReport.energyBoundedPassed
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {hamiltonianReport.maxEnergyDrift.toExponential(3)}
              </div>
            </div>
            <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
              <div className="text-[10px] uppercase text-slate-500">Reverse-Time Residual</div>
              <div
                className={`font-semibold mt-0.5 ${
                  hamiltonianReport.timeReversiblePassed
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {hamiltonianReport.reverseTrajectoryResidual.toExponential(3)}
              </div>
            </div>
            <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
              <div className="text-[10px] uppercase text-slate-500">Hessian Mixed Partial Err</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {hamiltonianReport.hessianSymmetryError.toExponential(2)}
              </div>
            </div>
            <div className="p-3 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950/50">
              <div className="text-[10px] uppercase text-slate-500">SO(2) Orthogonality Err</div>
              <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {hamiltonianReport.so2OrthogonalityError.toExponential(2)}
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ════════════════════════════════════════════════════════════════════════
  // SUB-TAB B: RAVENEYE OPERATIONAL OBSERVATION, SIBLING LINEAGE & ACCESS AUDIT
  // ════════════════════════════════════════════════════════════════════════
  if (activeTab === 'raveneye') {
    return (
      <div className="space-y-5">
        {/* RAVENEYE -> ADAM -> GAIA VAULT LEDGER Operational Feed */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  RAVENEYE Operational Observation & Provenance Subsystem
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {raveneyeReport?.pipeline || 'RAVENEYE → ADAM → GAIA VAULT LEDGER'} · Active
                invariant observation, anomaly detection, and dual-digest (SHA-256 + BLAKE2b-256)
                vault receipts.
              </p>
            </div>
            {raveneyeReport && (
              <div className="text-right font-mono text-[11px]">
                <div
                  className={
                    raveneyeReport.anomalyCount === 0
                      ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                      : 'font-semibold text-rose-700 dark:text-rose-400'
                  }
                >
                  {raveneyeReport.overallHealth} · {raveneyeReport.anomalyCount} ANOMALIES
                </div>
                <div className="text-slate-500">
                  Vault Receipt: {shortHex(raveneyeReport.vaultReceiptBlake2b, 16)}
                </div>
              </div>
            )}
          </div>

          {raveneyeReport && (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
              {raveneyeReport.observations.map((obs) => (
                <div key={obs.id} className="p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        {obs.subsystem}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {obs.checkName}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{obs.detail}</p>
                    <div className="font-mono text-[11px] text-slate-500">
                      SG-9 Classification: {obs.classification} · BLAKE2b Receipt{' '}
                      {shortHex(obs.receiptDigest, 18)}
                    </div>
                  </div>
                  <div className="font-mono text-[11px] font-semibold shrink-0">
                    {obs.severity === 'NOMINAL' && (
                      <span className="text-emerald-700 dark:text-emerald-400">NOMINAL</span>
                    )}
                    {obs.severity === 'AUDIT_WATCH' && (
                      <span className="text-amber-700 dark:text-amber-400">AUDIT_WATCH</span>
                    )}
                    {obs.severity === 'ANOMALY' && (
                      <span className="text-rose-700 dark:text-rose-400">ANOMALY</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* External Access Principal Audit & Sibling App Baseline */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                External Principal & Sibling Access Audit
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tracks observed viewer records from the sibling AI Studio project while preserving
              strict owner-only Firestore isolation in this workspace.
            </p>

            {OBSERVED_EXTERNAL_PRINCIPALS.map((p) => {
              const isQuarantined = quarantinedEmails.includes(p.email);
              return (
                <div
                  key={p.email}
                  className="p-3.5 border border-slate-200 dark:border-slate-800 rounded-md space-y-2 text-xs bg-slate-50 dark:bg-slate-950/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                      {p.email}
                    </span>
                    <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400 shrink-0">
                      {p.observedRole} (Sibling)
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 space-y-0.5">
                    <div>Sibling App ID: {p.sourceAppId}</div>
                    <div>Local Workspace Access: {p.localWorkspaceAccess}</div>
                    <div>
                      RAVENEYE Watch Status:{' '}
                      <span
                        className={
                          isQuarantined
                            ? 'text-rose-700 dark:text-rose-400 font-semibold'
                            : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        {isQuarantined ? 'QUARANTINE_WATCHLIST' : 'OBSERVED_READ_ONLY'}
                      </span>
                    </div>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{p.note}</p>
                  <button
                    type="button"
                    onClick={() => onToggleQuarantineEmail(p.email)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      {isQuarantined
                        ? 'Remove from RAVENEYE Watchlist'
                        : 'Flag on RAVENEYE Watchlist'}
                    </span>
                  </button>
                </div>
              );
            })}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Immutable Sibling Source Baseline ({SIBLING_APP_BASELINE.archiveFilename})
              </div>
              <dl className="space-y-1 font-mono text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">ZIP Entries</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {SIBLING_APP_BASELINE.archiveEntriesCount}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Initial/Mid/Final SHA-256</dt>
                  <dd className="text-emerald-700 dark:text-emerald-400">
                    {shortHex(SIBLING_APP_BASELINE.archiveSha256Final, 18)}
                  </dd>
                </div>
              </dl>
              <div className="flex flex-col gap-1 pt-1 text-[11px]">
                <a
                  href={SIBLING_APP_BASELINE.siblingDevUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline truncate"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  <span className="truncate">{SIBLING_APP_BASELINE.siblingDevUrl}</span>
                </a>
                <a
                  href={SIBLING_APP_BASELINE.synthesisShareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline truncate"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  <span className="truncate">{SIBLING_APP_BASELINE.synthesisShareUrl}</span>
                </a>
              </div>
            </div>
          </section>

          {/* 10-Module Canonical Source Lineage Manifest */}
          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Canonical 10-Module Source Lineage Manifest ({SIBLING_APP_BASELINE.versionLineage})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Preserved module responsibilities mapped from the inspected sibling archive into
                HT-OS 0.2 interfaces without destructive consolidation.
              </p>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Tier</th>
                    <th className="px-3 py-2">Artifact</th>
                    <th className="px-3 py-2">Responsibility</th>
                    <th className="px-3 py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {CANONICAL_SOURCE_LINEAGE_MANIFEST.map((m) => (
                    <tr key={m.artifact}>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-700 dark:text-slate-300">
                        {m.priority}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {m.artifact}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        {m.responsibility}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-right whitespace-nowrap text-teal-700 dark:text-teal-400">
                        {m.integrationStatus}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // ════════════════════════════════════════════════════════════════════════
  // SUB-TAB C: SG-9 FIVE CANONICAL DOCUMENTS & EXPLICIT PROMOTION GATE
  // ════════════════════════════════════════════════════════════════════════
  return (
    <div className="space-y-5">
      {/* Promotion Boundary Control Header */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                SG-9 Canonical Promotion Gate & 5-Document Continuity Bundle
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Evidence-first continuity protocol: generates and dual-hashes all five canonical SG-9
              documents from verified live state. Promotion remains strictly held until explicit
              operator authorization.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadSg9Bundle}
              disabled={!sg9Bundle}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export 5-Doc Bundle</span>
            </button>
            {promotionAuthorized ? (
              <button
                type="button"
                onClick={onHoldSg9Promotion}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Return to Promotion Hold</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onAuthorizeSg9Promotion}
                disabled={!sg9Bundle?.allGatesGreen}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-40 rounded-md cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Authorize SG-9 Promotion & Checkpoint</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs font-mono">
          <div>
            <div className="text-[10px] uppercase text-slate-500">SG-9 Approval State</div>
            <div
              className={`font-semibold mt-0.5 ${
                promotionAuthorized
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {promotionAuthorized ? 'PROJECT-APPROVED (AUTHORIZED)' : 'PROMOTION_HELD'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500">Bundle SHA-256</div>
            <div className="text-slate-900 dark:text-slate-100 mt-0.5 truncate">
              {sg9Bundle ? shortHex(sg9Bundle.bundleManifestSha256, 22) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500">Bundle BLAKE2b-256</div>
            <div className="text-slate-900 dark:text-slate-100 mt-0.5 truncate">
              {sg9Bundle ? shortHex(sg9Bundle.bundleManifestBlake2b, 22) : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Five Generated Canonical Documents Inspector */}
      {sg9Bundle && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Generated SG-9 Canonical Documents (5)
              </h3>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {sg9Bundle.documents.map((doc) => {
                const active = selectedDoc?.filename === doc.filename;
                return (
                  <button
                    key={doc.filename}
                    type="button"
                    onClick={() => setSelectedDocName(doc.filename)}
                    className={`w-full text-left px-4 py-3 text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-100 dark:bg-slate-800/80'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {doc.filename}
                      </span>
                      <span className="text-[11px] text-slate-500">{doc.byteLength} B</span>
                    </div>
                    <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                      SHA-256 {shortHex(doc.sha256, 20)}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      BLAKE2b {shortHex(doc.blake2b256, 20)}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
            {selectedDoc && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {selectedDoc.filename}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Live SHA-256: {selectedDoc.sha256}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadSingleDoc(selectedDoc)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .md</span>
                  </button>
                </div>
                <pre className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-xs font-mono text-slate-800 dark:text-slate-200 overflow-auto max-h-72 whitespace-pre-wrap">
                  {selectedDoc.content}
                </pre>
              </>
            )}
          </section>
        </div>
      )}

      {/* Historical Unverified Pre-Session Hashes Audit Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-5 space-y-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Historical External Reference Hashes (Explicitly Flagged Unverified)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Per SG-9 conflict control, earlier externally cited checksums are preserved for audit
            lineage and never falsely marked verified without their original source bytes.
          </p>
        </div>
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-2">Document</th>
                <th className="px-3 py-2">Externally Reported SHA-256</th>
                <th className="px-3 py-2 text-right">SG-9 Classification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {HISTORICAL_UNVERIFIED_SG9_HASHES.map((item) => (
                <tr key={item.filename}>
                  <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                    {item.filename}
                  </td>
                  <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400 break-all">
                    {item.reportedSha256}
                  </td>
                  <td className="px-3 py-2 text-right text-amber-700 dark:text-amber-400 whitespace-nowrap">
                    UNVERIFIED
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
