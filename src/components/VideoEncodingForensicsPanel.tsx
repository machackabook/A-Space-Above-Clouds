import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Link2,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  GAIA_NEXUS_VIDEO_FORENSICS_2026_09_27,
  UPLOADED_SESSION_ARTIFACTS_MANIFEST,
  type VideoForensicArtifact,
} from '../data/crystallineForensicData';

export interface VideoEncodingForensicsPanelProps {
  selectedCandidate?: { candidateId: string; name: string } | null;
  onAttachEvidence?: (
    candidateId: string,
    payload: {
      evidenceType: string;
      label: string;
      summary: string;
      digestHex?: string;
    }
  ) => void | Promise<void>;
}

type ExtractionMethod =
  | 'visible_frame_ocr'
  | 'ffprobe_container_audit'
  | 'audio_spectral_screen'
  | 'drive_gmail_correlation';

type ConfidenceLevel = 'confirmed' | 'strongly_supported' | 'unconfirmed';

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const VideoEncodingForensicsPanel: React.FC<VideoEncodingForensicsPanelProps> = ({
  selectedCandidate,
  onAttachEvidence,
}) => {
  const report = GAIA_NEXUS_VIDEO_FORENSICS_2026_09_27;
  const [videoSearch, setVideoSearch] = useState('');
  const [copiedSha, setCopiedSha] = useState<string | null>(null);
  const [activeSubView, setActiveSubView] = useState<'videos' | 'correlations' | 'artifacts'>('videos');

  // On-demand workspace artifact inspector
  const [inspectedPath, setInspectedPath] = useState<string | null>(null);
  const [inspectedContent, setInspectedContent] = useState<string>('');
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  // Interactive Video Evidence Record Builder
  const [artifactId, setArtifactId] = useState('55574.mp4');
  const [sourceLocation, setSourceLocation] = useState<string>(report.channelUrl);
  const [timestampFrame, setTimestampFrame] = useState('00:00:03.120 / frame 75');
  const [observedToken, setObservedToken] = useState('Gemini Render Visualizer');
  const [extractionMethod, setExtractionMethod] = useState<ExtractionMethod>('visible_frame_ocr');
  const [matchingCorpusArtifact, setMatchingCorpusArtifact] = useState(
    'Gemini.html · NEXUS SOVEREIGN MASTER WORKSPACE RENDERER.html'
  );
  const [confidence, setConfidence] = useState<ConfidenceLevel>('strongly_supported');
  const [lastRecordDigest, setLastRecordDigest] = useState<string | null>(null);
  const [builderNotice, setBuilderNotice] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);

  const filteredVideos = useMemo(() => {
    const q = videoSearch.trim().toLowerCase();
    if (!q) return report.videos;
    return report.videos.filter(
      (v) =>
        v.filename.toLowerCase().includes(q) ||
        v.sha256.toLowerCase().includes(q) ||
        v.visibleTokens.some((t) => t.toLowerCase().includes(q)) ||
        v.visualSummary.toLowerCase().includes(q) ||
        v.semanticLink.toLowerCase().includes(q)
    );
  }, [report.videos, videoSearch]);

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedSha(key);
      setTimeout(() => setCopiedSha(null), 1600);
    } catch {
      // Clipboard blocked in restricted frames
    }
  };

  const handlePopulateFromVideo = (v: VideoForensicArtifact) => {
    setArtifactId(v.filename);
    setSourceLocation(`${report.channelUrl} (${v.filename})`);
    setObservedToken(v.visibleTokens.join(' · '));
    setMatchingCorpusArtifact(v.semanticLink);
    setConfidence(v.filename === '55576.mp4' ? 'unconfirmed' : 'strongly_supported');
    setBuilderNotice(`Loaded metadata from ${v.filename} into evidence builder.`);
  };

  const handleInspectArtifact = async (path: string) => {
    if (inspectedPath === path && inspectedContent) {
      setInspectedPath(null);
      return;
    }
    setInspectLoading(true);
    setInspectError(null);
    setInspectedPath(path);
    try {
      const resp = await fetch(path);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      setInspectedContent(text);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Unable to read artifact.');
      setInspectedContent('');
    } finally {
      setInspectLoading(false);
    }
  };

  const buildCanonicalRecord = () => ({
    schema: 'gaia.video_forensic_evidence.v1',
    reportDate: report.reportDate,
    channelHandle: report.channelHandle,
    artifactId: artifactId.trim(),
    sourceLocation: sourceLocation.trim(),
    timestampFrame: timestampFrame.trim(),
    observedToken: observedToken.trim(),
    extractionMethod,
    matchingCorpusArtifact: matchingCorpusArtifact.trim(),
    confidence,
    recordedAt: new Date().toISOString(),
  });

  const handleAttachEvidenceRecord = async () => {
    if (!artifactId.trim() || !observedToken.trim()) {
      setBuilderNotice('Provide both an artifact filename and observed token.');
      return;
    }
    setAttaching(true);
    try {
      const record = buildCanonicalRecord();
      const canonicalJson = JSON.stringify(record, null, 2);
      const digest = await sha256Hex(canonicalJson);
      setLastRecordDigest(digest);

      if (selectedCandidate && onAttachEvidence) {
        await onAttachEvidence(selectedCandidate.candidateId, {
          evidenceType: 'video_encoding_correlation',
          label: `Video Forensics: ${record.artifactId} (${record.observedToken})`,
          summary: `${record.artifactId} [${record.timestampFrame}] token="${record.observedToken}" via ${record.extractionMethod} -> ${record.matchingCorpusArtifact} (${record.confidence})`,
          digestHex: digest,
        });
        setBuilderNotice(
          `Attached video forensic receipt to candidate "${selectedCandidate.name}".`
        );
      } else {
        setBuilderNotice(
          'Computed SHA-256 receipt locally. Select a candidate in Intake to attach directly.'
        );
      }
    } finally {
      setAttaching(false);
    }
  };

  const handleExportRecordJson = async () => {
    const record = buildCanonicalRecord();
    const canonicalJson = JSON.stringify(record, null, 2);
    const digest = await sha256Hex(canonicalJson);
    setLastRecordDigest(digest);
    const payload = JSON.stringify({ ...record, recordSha256: digest }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `video-forensic-record-${record.artifactId.replace(/[^a-z0-9.-]/gi, '_')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBuilderNotice(`Exported JSON receipt (${digest.slice(0, 12)}…).`);
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Film className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300" />
            <span>{report.reportTitle}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{report.reportDate}</span>
            <span aria-hidden="true">·</span>
            <a
              href={report.channelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-slate-800 dark:text-slate-200 hover:underline font-mono"
            >
              <span>{report.channelHandle}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Gaia Nexus Video Encoding &amp; Provenance Correlation
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {report.executiveFinding}
          </p>
        </div>

        {/* Interactive View Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-md shrink-0">
          <button
            type="button"
            onClick={() => setActiveSubView('videos')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubView === 'videos'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            MP4 Assets ({report.videos.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('correlations')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubView === 'correlations'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Drive &amp; Gmail Anchors ({report.highValueAnchors.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('artifacts')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubView === 'artifacts'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Session Files ({UPLOADED_SESSION_ARTIFACTS_MANIFEST.length})
          </button>
        </div>
      </div>

      {/* Container & Audio Screening Strip */}
      <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Container Stream Layout
          </div>
          <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
            {report.containerAudioScreen.containerFormat}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Ultrasonic Band (16–24 kHz)
          </div>
          <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
            {report.containerAudioScreen.ultrasonicBand16to24kHz}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Stereo Correlation · Encoder
          </div>
          <div className="font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
            L/R {report.containerAudioScreen.lrChannelCorrelation} · {report.containerAudioScreen.encoderTag}
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Stylized QR Image Screen
          </div>
          <div className="text-amber-700 dark:text-amber-400 mt-0.5">
            {report.qrImageStatus}
          </div>
        </div>
      </div>

      {/* Body View */}
      <div className="p-5 space-y-6">
        {activeSubView === 'videos' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Cataloged MP4 Video Renders &amp; Visible Semantic Tokens
              </h4>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={videoSearch}
                  onChange={(e) => setVideoSearch(e.target.value)}
                  placeholder="Filter filename, SHA-256, token…"
                  className="pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 w-64"
                />
              </div>
            </div>

            {filteredVideos.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-md">
                No MP4 artifacts matched &ldquo;{videoSearch}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredVideos.map((v) => (
                  <div
                    key={v.filename}
                    className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {v.filename}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {v.durationSec.toFixed(3)}s · {v.containerEncoder}
                        </span>
                      </div>

                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {v.videoCodec} · {v.audioCodec}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300 border-y border-slate-200/80 dark:border-slate-800 py-1.5">
                        <span className="truncate" title={v.sha256}>
                          SHA-256 {v.sha256}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(v.sha256, v.filename)}
                          className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 shrink-0 cursor-pointer"
                          title="Copy full SHA-256 digest"
                        >
                          {copiedSha === v.filename ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {v.visualSummary}
                      </div>

                      <div className="text-xs">
                        <span className="text-slate-500 dark:text-slate-400">Visible tokens: </span>
                        <span className="font-mono text-slate-900 dark:text-slate-100">
                          {v.visibleTokens.join(' · ')}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {v.semanticLink}
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handlePopulateFromVideo(v)}
                        className="text-xs font-medium text-slate-900 dark:text-slate-100 hover:underline cursor-pointer"
                      >
                        Load into Evidence Builder
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 3-Tier Encoding Interpretation Model */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Three-Tier Encoding Interpretation Model
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                {report.encodingInterpretations.map((tier) => (
                  <div
                    key={tier.layer}
                    className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-white dark:bg-slate-950/40 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {tier.layer}
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
                          tier.status === 'CONFIRMED'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : tier.status === 'STRONGLY_SUPPORTED'
                              ? 'text-sky-700 dark:text-sky-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {tier.status}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                      {tier.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeSubView === 'correlations' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-4">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-2">
                  Connected Drive Index Correlations
                </h4>
                <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {report.driveCorrelations.map((c) => (
                    <div key={c.query} className="p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {c.query}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {c.kind}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400">{c.finding}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-2">
                  Gmail Provenance Anchors
                </h4>
                <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {report.gmailProvenance.map((g) => (
                    <div key={g.date} className="p-3 space-y-1">
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {g.date} · {g.type}
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                        {g.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-2">
                11 High-Value Preservation Anchors
              </h4>
              <ol className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {report.highValueAnchors.map((anchor, idx) => (
                  <li key={anchor} className="px-3 py-2 flex items-center gap-2.5">
                    <span className="font-mono tabular-nums text-[11px] text-slate-400 w-5 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                      {anchor}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}

        {activeSubView === 'artifacts' && (
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Bundled Session Forensic &amp; System Artifacts
            </h4>
            <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {UPLOADED_SESSION_ARTIFACTS_MANIFEST.map((art) => (
                <div key={art.path} className="p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="truncate">{art.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {art.role}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleInspectArtifact(art.path)}
                        className="text-xs font-medium text-slate-800 dark:text-slate-200 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        {inspectedPath === art.path && inspectedContent ? 'Hide Source' : 'Inspect'}
                      </button>
                      <a
                        href={art.path}
                        download
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </a>
                    </div>
                  </div>

                  {inspectedPath === art.path && (
                    <div className="bg-slate-950 text-slate-200 rounded p-3 font-mono text-[11px] max-h-64 overflow-y-auto whitespace-pre-wrap">
                      {inspectLoading
                        ? 'Loading artifact source…'
                        : inspectError
                          ? `Error: ${inspectError}`
                          : inspectedContent}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Interactive Video Evidence Record Builder */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                <span>Video Forensic Evidence Record Builder</span>
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Compute a deterministic SHA-256 video-correlation receipt and attach it to the
                selected candidate or export signed JSON.
              </p>
            </div>
            {lastRecordDigest && (
              <span className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-emerald-400">
                Receipt SHA-256: {lastRecordDigest.slice(0, 16)}…
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Artifact ID / Filename
              </label>
              <input
                type="text"
                value={artifactId}
                onChange={(e) => setArtifactId(e.target.value)}
                className="w-full px-3 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Timestamp / Frame Anchor
              </label>
              <input
                type="text"
                value={timestampFrame}
                onChange={(e) => setTimestampFrame(e.target.value)}
                className="w-full px-3 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Observed Token / Label
              </label>
              <input
                type="text"
                value={observedToken}
                onChange={(e) => setObservedToken(e.target.value)}
                className="w-full px-3 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Extraction Method
              </label>
              <select
                value={extractionMethod}
                onChange={(e) => setExtractionMethod(e.target.value as ExtractionMethod)}
                className="w-full px-3 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              >
                <option value="visible_frame_ocr">Visible Frame / OCR Inspection</option>
                <option value="ffprobe_container_audit">ffprobe Container Stream Audit</option>
                <option value="audio_spectral_screen">Audio Spectral Band Screen</option>
                <option value="drive_gmail_correlation">Drive &amp; Gmail Provenance Link</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Matching Corpus Artifact
              </label>
              <input
                type="text"
                value={matchingCorpusArtifact}
                onChange={(e) => setMatchingCorpusArtifact(e.target.value)}
                className="w-full px-3 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Confidence Classification
              </label>
              <select
                value={confidence}
                onChange={(e) => setConfidence(e.target.value as ConfidenceLevel)}
                className="w-full px-3 py-1.5 font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              >
                <option value="confirmed">Confirmed (Container / Direct Read)</option>
                <option value="strongly_supported">Strongly Supported (Semantic Match)</option>
                <option value="unconfirmed">Unconfirmed (Needs Uncompressed Source)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {builderNotice ? (
                <span className="text-slate-800 dark:text-slate-200">{builderNotice}</span>
              ) : selectedCandidate ? (
                <span>
                  Target candidate: <strong className="text-slate-800 dark:text-slate-200">{selectedCandidate.name}</strong>
                </span>
              ) : (
                <span>Select a candidate above to attach directly, or export JSON standalone.</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExportRecordJson()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Record JSON</span>
              </button>
              <button
                type="button"
                disabled={attaching}
                onClick={() => void handleAttachEvidenceRecord()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {selectedCandidate ? 'Attach Video Evidence' : 'Hash & Verify Record'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
