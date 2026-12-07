import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ExternalLink, LockKeyhole, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import type { KnowledgeCard, KnowledgeCardIndex } from '../types/knowledgeCards';

interface KnowledgeCardsViewProps {
  githubSessionToken: string | null;
  onConnectGitHub: () => void;
  onAnalyzeCard: (prompt: string) => void;
}

type LoadState = 'signed_out' | 'loading' | 'ready' | 'error';

export const KnowledgeCardsView: React.FC<KnowledgeCardsViewProps> = ({
  githubSessionToken,
  onConnectGitHub,
  onAnalyzeCard,
}) => {
  const [index, setIndex] = useState<KnowledgeCardIndex | null>(null);
  const [state, setState] = useState<LoadState>('signed_out');
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    if (!githubSessionToken) {
      setIndex(null);
      setState('signed_out');
      setError(null);
      return;
    }
    const controller = new AbortController();
    setState('loading');
    setError(null);
    void (async () => {
      try {
        const response = await fetch('/api/knowledge-cards', {
          headers: { Authorization: `Bearer ${githubSessionToken}` },
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = (await response.json()) as KnowledgeCardIndex & { error?: string };
        if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
        if (payload.schema !== 'GAIA-KNOWLEDGE-CARD-INDEX/1' || !Array.isArray(payload.cards)) {
          throw new Error('Unsupported private knowledge-card schema.');
        }
        setIndex(payload);
        setSelectedCardId((current) =>
          current && payload.cards.some((card) => card.card_id === current)
            ? current
            : payload.cards[0]?.card_id ?? null
        );
        setState('ready');
      } catch (caught) {
        if (controller.signal.aborted) return;
        setIndex(null);
        setState('error');
        setError(caught instanceof Error ? caught.message : 'Unable to load private knowledge cards.');
      }
    })();
    return () => controller.abort();
  }, [githubSessionToken, refreshNonce]);

  const visibleCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (index?.cards ?? []).filter((card) =>
      !q || [card.title, card.summary, card.card_id, ...card.tags].join(' ').toLowerCase().includes(q)
    );
  }, [index, query]);

  const selectedCard: KnowledgeCard | undefined = visibleCards.find((card) => card.card_id === selectedCardId);

  if (state === 'signed_out') {
    return (
      <section className="mx-auto max-w-4xl rounded-2xl border border-slate-700 bg-slate-950 p-8 text-slate-100">
        <div className="flex items-center gap-3"><LockKeyhole className="h-6 w-6 text-cyan-300" /><h2 className="text-xl font-semibold">Private Scriptures Knowledge Cards</h2></div>
        <p className="mt-3 text-sm text-slate-300">Connect the allowlisted GitHub identity in xjterm & GitHub. The private card index is fetched server-side; the GitHub token stays in application memory.</p>
        <button type="button" onClick={onConnectGitHub} className="mt-5 rounded-lg border border-cyan-400/50 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-100">Open GitHub connection</button>
      </section>
    );
  }

  if (state === 'loading') {
    return <section className="rounded-2xl border border-slate-700 bg-slate-950 p-8 text-slate-100"><div className="flex items-center gap-3"><RefreshCw className="h-5 w-5 animate-spin text-cyan-300" /><h2 className="text-lg font-semibold">Reading private Scriptures index…</h2></div></section>;
  }

  if (state === 'error' || !index) {
    return (
      <section className="rounded-2xl border border-amber-700/60 bg-slate-950 p-8 text-slate-100">
        <div className="flex items-center gap-3"><ShieldAlert className="h-5 w-5 text-amber-300" /><h2 className="text-lg font-semibold">Knowledge-card source unavailable</h2></div>
        <p className="mt-3 text-sm text-slate-300">{error || 'The private source index is unavailable.'}</p>
        <p className="mt-2 text-xs text-slate-400">Check GitHub authorization and SCRIPTURES_GITHUB_REF. No public fallback is used.</p>
        <button type="button" onClick={() => setRefreshNonce((value) => value + 1)} className="mt-5 inline-flex items-center gap-2 rounded-lg border border-slate-600 px-4 py-2 text-sm"><RefreshCw className="h-4 w-4" />Retry</button>
      </section>
    );
  }

  return (
    <section className="space-y-5 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-cyan-300" /><h2 className="text-xl font-semibold">Knowledge Cards</h2><span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">PRIVATE SOURCE</span></div>
          <p className="mt-1 text-xs text-slate-400">{index.count} cards · {index.sourceRepository || 'machackabook/scriptures'} · ref {index.sourceRef || 'main'}</p>
        </div>
        <button type="button" onClick={() => setRefreshNonce((value) => value + 1)} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
      </header>
      <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2"><Search className="h-4 w-4 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search source cards and topics…" className="w-full bg-transparent text-sm outline-none placeholder:text-slate-500" /></label>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)]">
        <div className="grid gap-3 sm:grid-cols-2">
          {visibleCards.map((card) => (
            <button type="button" key={card.card_id} onClick={() => setSelectedCardId(card.card_id)} className={`rounded-xl border p-4 text-left transition ${selectedCardId === card.card_id ? 'border-cyan-400 bg-cyan-950/40' : 'border-slate-700 bg-slate-950 hover:border-slate-500'}`}>
              <div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold">{card.title}</span><span className="shrink-0 rounded border border-slate-600 px-1.5 py-0.5 font-mono text-[10px]">{card.evidence.level}</span></div>
              <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-400">{card.summary}</p>
              <div className="mt-3 flex flex-wrap gap-1">{card.tags.slice(0, 4).map((tag) => <span key={tag} className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">{tag}</span>)}</div>
            </button>
          ))}
          {visibleCards.length === 0 && <p className="rounded-xl border border-slate-800 p-5 text-sm text-slate-400">No cards match this search.</p>}
        </div>
        <aside className="rounded-xl border border-slate-700 bg-slate-950 p-5">
          {selectedCard ? (
            <>
              <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-300">{selectedCard.card_id}</div>
              <h3 className="mt-2 text-lg font-semibold">{selectedCard.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">{selectedCard.summary}</p>
              <dl className="mt-5 space-y-2 text-xs">
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Evidence</dt><dd>{selectedCard.evidence.level} · {selectedCard.evidence.status}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Privacy</dt><dd>{selectedCard.privacy}</dd></div>
                <div><dt className="text-slate-500">Source</dt><dd className="mt-1 break-all text-slate-300">{selectedCard.source.filename}</dd></div>
                <div><dt className="text-slate-500">SHA-256</dt><dd className="mt-1 break-all font-mono text-[10px] text-slate-400">{selectedCard.source.sha256} · {selectedCard.source.sha256_scope === 'raw_bytes' ? 'raw bytes' : 'extracted text'}</dd></div>
              </dl>
              <a href={`https://github.com/${selectedCard.source.repository}/blob/${encodeURIComponent(index.sourceRef || 'main')}/${selectedCard.source.path}#L${selectedCard.source.record_index + 1}`} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 px-3 py-2 text-xs font-semibold text-cyan-200"><span>Open source record</span><ExternalLink className="h-3.5 w-3.5" /></a>
              <button
                type="button"
                onClick={() => onAnalyzeCard([
                  'Analyze this GAIA/NEXUS knowledge-card metadata. The original source content is not included in this prompt; do not infer unseen details.',
                  `Title: ${selectedCard.title}`,
                  `Summary: ${selectedCard.summary}`,
                  `Evidence: ${selectedCard.evidence.level} — ${selectedCard.evidence.status}`,
                  `Source: ${selectedCard.source.repository}/${selectedCard.source.path} record ${selectedCard.source.record_index}`,
                  `Digest: ${selectedCard.source.sha256} (${selectedCard.source.sha256_scope})`,
                  `Tags: ${selectedCard.tags.join(', ')}`,
                  'Separate source facts, design proposals, and unresolved claims. Preserve the evidence level and identify what original source material would be needed for stronger verification.',
                ].join('\\n'))}
                className="mt-3 inline-flex items-center gap-2 rounded-lg border border-violet-500/40 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/10"
              >
                <span>Analyze card metadata in Gemini Lab</span>
              </button>
              <p className="mt-4 text-[10px] leading-relaxed text-slate-500">Cards are descriptive only. This view cannot execute source code, change repository files, or promote evidence levels.</p>
            </>
          ) : <p className="text-sm text-slate-400">Select a card to inspect its provenance.</p>}
        </aside>
      </div>
    </section>
  );
};
