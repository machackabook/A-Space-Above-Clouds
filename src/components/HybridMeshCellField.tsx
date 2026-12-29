/**
 * GAIA Hybrid Mesh Cell Field V9
 * RECONSTRUCTED_FROM_CHAT_FRAGMENTS
 * Copyright (c) 2026 Brandon Hamilton / CrypticNexus.
 *
 * Five visible cells mirror the real server pass sequence:
 * proposal A, proposal B, red team, blue team, Nexus merge.
 * Acceptance is a session-level operator decision only; it does not promote code.
 */
import React from 'react';

export interface HybridMeshTrace {
  schema: string;
  sequence: string[];
  passes: Array<{
    role: string;
    model: string;
    slotId: string;
    status: string;
  }>;
  modelDiversity: number;
  completedAt: string;
  decision: string;
  promotion: string;
  verification: string;
  redTeamFindings?: {
    summary?: string;
    criticalIssues?: string[];
    unsupportedClaims?: string[];
    safetyAndExecutionRisks?: string[];
    missingVerification?: string[];
    recommendedMerge?: string;
  };
}

export type HybridMeshDecision = 'PENDING' | 'ACCEPTED' | 'REJECTED';

interface Props {
  trace: HybridMeshTrace;
  decision: HybridMeshDecision;
  onDecision: (decision: Exclude<HybridMeshDecision, 'PENDING'>) => void;
}

const LABELS: Record<string, string> = {
  PROPOSAL_A: 'CELL 01 · BLUE PROPOSAL',
  PROPOSAL_B: 'CELL 02 · RED PROPOSAL',
  RED_TEAM: 'CELL 03 · ADVERSARIAL REVIEW',
  BLUE_TEAM: 'CELL 04 · REFINEMENT',
  NEXUS_MERGE: 'CELL 05 · NEXUS CONVERGENCE',
};

export const HybridMeshCellField: React.FC<Props> = ({ trace, decision, onDecision }) => {
  const findings = trace.redTeamFindings;
  return (
    <section
      aria-label="GAIA hybrid model cell field"
      className="pointer-events-auto absolute top-20 left-4 right-4 z-20 mx-auto max-w-6xl overflow-hidden rounded-lg border border-cyan-400/25 bg-slate-950/95 p-3 shadow-2xl"
      style={{
        backgroundImage:
          'linear-gradient(rgba(34,211,238,.055) 1px, transparent 1px), linear-gradient(90deg, rgba(34,211,238,.055) 1px, transparent 1px)',
        backgroundSize: '22px 22px',
      }}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[10px] tracking-[0.22em] text-cyan-300">
            GAIA Ω · CELLULAR CONVERGENCE FIELD
          </div>
          <div className="text-[11px] text-slate-300">
            2 proposals → red-team challenge → blue-team refinement → Nexus merge
          </div>
        </div>
        <div className="font-mono text-[10px] text-emerald-300">
          {trace.modelDiversity} MODEL VARIANT{trace.modelDiversity === 1 ? '' : 'S'} · {trace.passes.length} PASSES
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
        {trace.passes.map((pass, index) => (
          <article
            key={pass.role}
            className="min-w-0 rounded-md border border-slate-700/80 bg-slate-900/95 p-2"
          >
            <div className="mb-1 flex items-center justify-between gap-1">
              <span className="font-mono text-[9px] text-slate-500">[{String(index + 1).padStart(2, '0')}]</span>
              <span className="font-mono text-[9px] text-emerald-300">{pass.status}</span>
            </div>
            <div className="text-[10px] font-semibold leading-tight text-cyan-200">
              {LABELS[pass.role] || pass.role}
            </div>
            <div className="mt-1 truncate font-mono text-[9px] text-slate-400" title={pass.model}>
              {pass.model}
            </div>
            <div className="mt-1 font-mono text-[9px] text-slate-500">
              {pass.slotId}
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded bg-slate-800">
              <div className="h-full w-full rounded bg-emerald-400" />
            </div>
          </article>
        ))}
      </div>

      {findings?.summary && (
        <details className="mt-2 rounded border border-rose-400/20 bg-slate-900/90 px-2 py-1.5">
          <summary className="cursor-pointer font-mono text-[10px] text-rose-300">
            RED TEAM FINDINGS · {findings.criticalIssues?.length || 0} critical · {findings.missingVerification?.length || 0} verification gaps
          </summary>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-300">{findings.summary}</p>
          {findings.criticalIssues?.slice(0, 5).map((item, i) => (
            <p key={i} className="mt-1 text-[10px] text-rose-200">• {item}</p>
          ))}
        </details>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2">
        <div className="font-mono text-[9px] text-amber-300">
          {decision === 'PENDING'
            ? 'HUMAN DECISION REQUIRED · NOT PROMOTED · LOCAL PROOF PENDING'
            : decision === 'ACCEPTED'
              ? 'ACCEPTED FOR NEXT VALIDATION · ADAM PROMOTION GATE STILL CLOSED'
              : 'REJECTED · RESULT REMAINS UNPROMOTED'}
        </div>
        {decision === 'PENDING' ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onDecision('REJECTED')}
              className="rounded border border-rose-400/50 px-2.5 py-1 font-mono text-[9px] text-rose-200 hover:bg-rose-950/60"
            >
              REJECT & PRESERVE
            </button>
            <button
              type="button"
              onClick={() => onDecision('ACCEPTED')}
              className="rounded border border-emerald-400/50 px-2.5 py-1 font-mono text-[9px] text-emerald-200 hover:bg-emerald-950/60"
            >
              ACCEPT FOR VALIDATION
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onDecision('REJECTED')}
            className="rounded border border-slate-600 px-2.5 py-1 font-mono text-[9px] text-slate-300 hover:bg-slate-800"
          >
            {decision === 'ACCEPTED' ? 'WITHDRAW ACCEPTANCE' : 'MARK REJECTED'}
          </button>
        )}
      </div>
    </section>
  );
};

export default HybridMeshCellField;
