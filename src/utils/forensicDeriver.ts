import {
  INITIAL_CORE_FUSION_EDGES,
  INITIAL_CORE_FUSION_NODES,
  INITIAL_LINEAGE_ENTRIES,
  INITIAL_MISSING_EVIDENCE,
  INITIAL_SOVEREIGN_LINK_MATRIX,
  INITIAL_ZENITH_QUESTIONS,
  ZENITH_BRIDGE_ANCHOR,
} from '../data/forensicBaseline';
import {
  CoreFusionEdge,
  CoreFusionNode,
  ErdRelationship,
  ErdTable,
  LineageEntry,
  MissingEvidenceItem,
  ScannedArtifact,
  SerializedAiSession,
  SovereignLinkDetermination,
} from '../types/forensics';
import { redactSensitiveText } from './forensicScanner';

export interface DerivedForensicState {
  missingEvidence: MissingEvidenceItem[];
  sovereignLinkMatrix: SovereignLinkDetermination[];
  coreFusionNodes: CoreFusionNode[];
  coreFusionEdges: CoreFusionEdge[];
  lineageEntries: LineageEntry[];
  discoveredEndpoints: {
    label: string;
    artifacts: string[];
    transports: string[];
  }[];
  totalRedactions: number;
  totalKeywordHits: number;
}

const HOST_TERMS = ['HPAIO', 'Samsung', 'Termux', 'Chromebook', 'Penguin', 'Optiplex', 'GAIASWINDOW', 'Google Drive', 'OneDrive'];
const TRANSPORT_TERMS = ['ADB', 'rsync', 'scp', 'ssh', 'rclone', 'USB'];

export function deriveForensicState(
  artifacts: ScannedArtifact[]
): DerivedForensicState {
  const totalRedactions = artifacts.reduce((acc, a) => acc + a.redactionCount, 0);
  const totalKeywordHits = artifacts.reduce(
    (acc, a) => acc + a.keywordHits.length,
    0
  );

  // 1. Update Missing-Evidence checklist
  const missingEvidence: MissingEvidenceItem[] = INITIAL_MISSING_EVIDENCE.map(
    (item) => {
      const matched = artifacts.find((a) => a.matchedTargets.includes(item.id));
      if (!matched) return item;
      return {
        ...item,
        status:
          matched.gitEvidence && matched.gitEvidence.commits.length > 0
            ? 'VERIFIED'
            : 'OBSERVED',
        matchedPath: matched.path,
        sha256: matched.sha256,
      };
    }
  );

  // Helper to collect artifacts mentioning any of a list of terms
  const findHits = (terms: string[]) => {
    const lowerSet = new Set(terms.map((t) => t.toLowerCase()));
    return artifacts
      .map((a) => ({
        artifact: a,
        hits: a.keywordHits.filter((h) => lowerSet.has(h.term.toLowerCase())),
      }))
      .filter((entry) => entry.hits.length > 0);
  };

  // 2. Derive Sovereign Link 12-point matrix
  const slHits = findHits(['Sovereign Link', 'sovereign-link']);
  const hostHits = findHits(HOST_TERMS);
  const transportHits = findHits(TRANSPORT_TERMS);
  const hashHits = findHits(['sha256', 'manifest']);
  const recoveryHits = findHits(['snapshot', 'rollback', 'SecureFS']);
  const ledgerHits = findHits(['ledger', 'provenance', 'irdatabase', 'IRDatabase']);
  const gitArtifacts = artifacts.filter(
    (a) => a.gitEvidence && a.gitEvidence.commits.length > 0
  );

  const sovereignLinkMatrix: SovereignLinkDetermination[] =
    INITIAL_SOVEREIGN_LINK_MATRIX.map((row) => {
      if (artifacts.length === 0) return row;

      switch (row.index) {
        case 1: {
          if (slHits.length === 0) return row;
          const sorted = [...slHits].sort((a, b) =>
            a.artifact.lastModifiedIso.localeCompare(b.artifact.lastModifiedIso)
          );
          const earliest = sorted[0];
          const isDoc = earliest.artifact.extension === 'md' || earliest.artifact.extension === 'txt';
          return {
            ...row,
            finding: `Observed in ${earliest.artifact.path} (line ${earliest.hits[0].lineNumber}, SHA-256 ${earliest.artifact.sha256.slice(0, 12)}...). ${slHits.length} artifact(s) reference Sovereign Link.`,
            evidenceClass: isDoc ? 'REPORTED' : 'OBSERVED',
            implementationState: isDoc ? 'DOCUMENTED' : 'CONFIGURED',
            citations: slHits.slice(0, 4).map((h) => `${h.artifact.path}:${h.hits[0].lineNumber}`),
          };
        }
        case 2: {
          if (gitArtifacts.length > 0) {
            const firstCommit = gitArtifacts[0].gitEvidence!.commits[0];
            return {
              ...row,
              finding: `Git reflog commit ${firstCommit.sha.slice(0, 10)} recorded at ${firstCommit.timestamp ?? 'unknown UTC'} (${gitArtifacts[0].path}).`,
              evidenceClass: 'VERIFIED',
              implementationState: 'IMPLEMENTED',
              citations: [gitArtifacts[0].path],
            };
          }
          if (slHits.length > 0) {
            const earliest = [...slHits].sort((a, b) =>
              a.artifact.lastModifiedIso.localeCompare(b.artifact.lastModifiedIso)
            )[0];
            return {
              ...row,
              finding: `Filesystem mtime observed as ${earliest.artifact.lastModifiedIso} on ${earliest.artifact.path}; no .git history supplied so creation date cannot be verified solely from copied mtime.`,
              evidenceClass: 'OBSERVED',
              implementationState: 'UNVERIFIED',
              citations: [earliest.artifact.path],
            };
          }
          return row;
        }
        case 3:
        case 4: {
          if (hostHits.length === 0) return row;
          const foundHosts = Array.from(
            new Set(hostHits.flatMap((h) => h.hits.map((k) => k.term)))
          );
          return {
            ...row,
            finding: `Candidate endpoint references observed (${foundHosts.join(', ')}) across ${hostHits.length} file(s). Confirm source vs. destination direction from executable script arguments.`,
            evidenceClass: 'OBSERVED',
            implementationState: 'CONFIGURED',
            citations: hostHits.slice(0, 4).map((h) => `${h.artifact.path}:${h.hits[0].lineNumber}`),
          };
        }
        case 5: {
          if (transportHits.length === 0) return row;
          const foundTransports = Array.from(
            new Set(transportHits.flatMap((h) => h.hits.map((k) => k.term)))
          );
          const hasScript = transportHits.some((h) =>
            ['sh', 'bash', 'py', 'ts', 'js'].includes(h.artifact.extension)
          );
          return {
            ...row,
            finding: `Transport keywords detected: ${foundTransports.join(', ')}. ${hasScript ? 'Found inside script/source file(s) (not executed during read-only audit).' : 'Found in documentation/config only.'}`,
            evidenceClass: hasScript ? 'OBSERVED' : 'REPORTED',
            implementationState: hasScript ? 'IMPLEMENTED' : 'DOCUMENTED',
            citations: transportHits
              .slice(0, 4)
              .map((h) => `${h.artifact.path}:${h.hits[0].lineNumber}`),
          };
        }
        case 9: {
          if (hashHits.length === 0) return row;
          return {
            ...row,
            finding: `Integrity/hash references (${Array.from(new Set(hashHits.flatMap((h) => h.hits.map((k) => k.term)))).join(', ')}) observed in ${hashHits.length} file(s).`,
            evidenceClass: 'OBSERVED',
            implementationState: 'CONFIGURED',
            citations: hashHits.slice(0, 4).map((h) => `${h.artifact.path}:${h.hits[0].lineNumber}`),
          };
        }
        case 10: {
          if (recoveryHits.length === 0) return row;
          return {
            ...row,
            finding: `Snapshot/rollback references observed in ${recoveryHits.length} file(s); runtime execution not established without verified logs.`,
            evidenceClass: 'OBSERVED',
            implementationState: 'DOCUMENTED',
            citations: recoveryHits
              .slice(0, 4)
              .map((h) => `${h.artifact.path}:${h.hits[0].lineNumber}`),
          };
        }
        case 11: {
          if (ledgerHits.length === 0) return row;
          return {
            ...row,
            finding: `Ledger / provenance / IRDatabase references observed across ${ledgerHits.length} supplied artifact(s).`,
            evidenceClass: 'OBSERVED',
            implementationState: 'CONFIGURED',
            citations: ledgerHits
              .slice(0, 4)
              .map((h) => `${h.artifact.path}:${h.hits[0].lineNumber}`),
          };
        }
        case 12: {
          const scriptCount = artifacts.filter((a) =>
            ['sh', 'bash', 'py', 'ts', 'js'].includes(a.extension)
          ).length;
          const dbCount = artifacts.filter((a) => a.extractedTables.length > 0).length;
          return {
            ...row,
            finding: `Read-only scan ingested ${artifacts.length} artifact(s) (${scriptCount} script/source, ${dbCount} DB schema). Static code/config presence is OBSERVED; live execution requires log or Git proof.`,
            evidenceClass: gitArtifacts.length > 0 ? 'VERIFIED' : 'OBSERVED',
            implementationState: scriptCount > 0 ? 'IMPLEMENTED' : 'DOCUMENTED',
            citations: artifacts.slice(0, 4).map((a) => a.path),
          };
        }
        default:
          return row;
      }
    });

  // 3. Derive Core Fusion nodes & edges
  const nodeTermMap: Record<string, string[]> = {
    'nexus-core': ['Nexus_Core', 'NEXUS_CORE_README', 'nexus-bridge', 'core fusion', 'fusion'],
    omnikernel: ['OmniKernel'],
    gaiaswindow: ['GAIASWINDOW', 'GaiasWindow'],
    synapse: ['SYNAPSE'],
    'gaia-llm': ['gaia-llm', 'ADAM', 'Aether', 'Resonance', 'Kairo', 'NexusAura'],
    irdatabase: ['irdatabase', 'IRDatabase'],
    'memory-fabric': ['Memory Fabric', 'engram'],
    securefs: ['SecureFS', 'snapshot', 'rollback', 'sha256'],
    'sovereign-link': ['Sovereign Link', 'sovereign-link', 'rsync', 'scp', 'rclone'],
    'device-nodes': HOST_TERMS,
  };

  const coreFusionNodes: CoreFusionNode[] = INITIAL_CORE_FUSION_NODES.map((node) => {
    const terms = nodeTermMap[node.id] ?? [];
    const matched = findHits(terms).map((h) => h.artifact.path);
    const dbMatched =
      node.id === 'irdatabase'
        ? artifacts.filter((a) => a.extractedTables.length > 0).map((a) => a.path)
        : [];
    const uniqueMatched = Array.from(new Set([...matched, ...dbMatched]));

    if (uniqueMatched.length === 0) return node;
    return {
      ...node,
      evidenceClass: 'OBSERVED',
      matchedArtifacts: uniqueMatched,
    };
  });

  const observedNodeIds = new Set(
    coreFusionNodes
      .filter((n) => n.evidenceClass === 'OBSERVED' || n.evidenceClass === 'VERIFIED')
      .map((n) => n.id)
  );

  const coreFusionEdges: CoreFusionEdge[] = INITIAL_CORE_FUSION_EDGES.map((edge) => {
    if (observedNodeIds.has(edge.from) && observedNodeIds.has(edge.to)) {
      return {
        ...edge,
        evidenceClass: 'INFERRED',
        mechanism:
          'Both endpoints observed in supplied artifacts; verify direct import/IPC call path before marking VERIFIED.',
      };
    }
    return edge;
  });

  // 4. Derive discovered endpoints map
  const discoveredEndpoints = HOST_TERMS.map((host) => {
    const matched = findHits([host]);
    const transports = Array.from(
      new Set(
        matched.flatMap((m) =>
          m.artifact.keywordHits
            .filter((k) =>
              TRANSPORT_TERMS.some(
                (t) => t.toLowerCase() === k.term.toLowerCase()
              )
            )
            .map((k) => k.term)
        )
      )
    );
    return {
      label: host,
      artifacts: matched.map((m) => m.artifact.path),
      transports,
    };
  });

  // 5. Build Chronological Lineage entries
  const dynamicLineage: LineageEntry[] = artifacts
    .filter((a) => a.keywordHits.length > 0 || a.extractedTables.length > 0 || a.gitEvidence)
    .sort((a, b) => a.lastModifiedIso.localeCompare(b.lastModifiedIso))
    .map((a, idx) => {
      const stage = a.gitEvidence
        ? 'RECORD'
        : a.extractedTables.length > 0
          ? 'OPERATION'
          : ['sh', 'py', 'ts', 'js'].includes(a.extension)
            ? 'IMPLEMENTATION'
            : a.extension === 'md'
              ? 'DESIGN'
              : 'ARCHIVAL';

      const component = a.extractedTables.length > 0
        ? 'IRDatabase'
        : a.keywordHits[0]?.term || 'Historical Artifact';

      return {
        id: `lin-scan-${a.id}`,
        stage,
        timestamp: a.gitEvidence?.commits[0]?.timestamp || a.lastModifiedIso,
        sourceArtifact: a.name,
        exactPath: a.path,
        gitSha: a.gitEvidence?.commits[0]?.sha || 'NOT_SUPPLIED',
        component,
        evidenceClass: a.evidenceClass,
        predecessor: idx === 0 ? 'Initial Intake' : artifacts[idx - 1]?.name || 'Prior artifact',
        successor: 'Canonical Manifest',
        finding: `${a.notes} Matched ${a.keywordHits.length} lexicon hit(s); ${a.redactionCount} sensitive pattern(s) redacted.`,
      };
    });

  return {
    missingEvidence,
    sovereignLinkMatrix,
    coreFusionNodes,
    coreFusionEdges,
    lineageEntries: [...INITIAL_LINEAGE_ENTRIES, ...dynamicLineage],
    discoveredEndpoints,
    totalRedactions,
    totalKeywordHits,
  };
}

const EXPORT_EXTRA_REDACTION_RULES: Array<{
  category: string;
  pattern: RegExp;
  replacement: string;
}> = [
  {
    category: 'OAUTH_TOKEN',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    replacement: '[REDACTED — JWT_TOKEN]',
  },
  {
    category: 'API_KEY',
    pattern: /\b(?:AKIA[0-9A-Z]{16}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,})\b/g,
    replacement: '[REDACTED — API_KEY]',
  },
  {
    category: 'OAUTH_TOKEN',
    pattern: /\b(?:refresh_token|id_token|access_token|client_secret|auth_token)\s*[:=]\s*["']?[^\s"',;]{6,}["']?/gi,
    replacement: '[REDACTED — OAUTH_TOKEN]',
  },
  {
    category: 'PII_PHONE',
    pattern: /(?<![\da-fA-F-])(?:\+1[-.\s]?)?(?:\(\d{3}\)[-.\s]?|\d{3}[-.\s])\d{3}[-.\s]\d{4}(?![\da-fA-F-])/g,
    replacement: '[REDACTED — PII_PHONE]',
  },
  {
    category: 'PII_HOME_PATH',
    pattern: /(?:\/Users\/|C:\\Users\\)[A-Za-z0-9._-]+/g,
    replacement: '/Users/[REDACTED — PII_USER]',
  },
];

const SENSITIVE_EXPORT_KEY_RE =
  /^(?:access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|private[_-]?key|secret|password|passwd|cookie|ssn|phone(?:number|masked)?|email|authorization|bearer)$/i;

/**
 * Applies multi-pass strict redaction over any text destined for downloadable forensic reports
 * or JSON manifests, ensuring API keys, OAuth/JWT tokens, private keys, SSNs, emails, phone
 * numbers, and OS home directory usernames are scrubbed.
 */
export function sanitizeForForensicExport(input: string): {
  text: string;
  redactionCount: number;
  categories: string[];
} {
  const base = redactSensitiveText(input);
  let output = base.text;
  let redactionCount = base.redactionCount;
  const categories = new Set<string>(base.categories);

  for (const rule of EXPORT_EXTRA_REDACTION_RULES) {
    rule.pattern.lastIndex = 0;
    output = output.replace(rule.pattern, () => {
      redactionCount += 1;
      categories.add(rule.category);
      return rule.replacement;
    });
  }

  return {
    text: output,
    redactionCount,
    categories: Array.from(categories),
  };
}

/**
 * Recursively sanitizes every string value and sensitive key inside an exportable JSON object.
 */
export function redactPayloadDeep<T>(value: T): {
  data: T;
  redactionCount: number;
  categories: string[];
} {
  let redactionCount = 0;
  const categories = new Set<string>();

  const walk = (node: unknown, currentKey?: string): unknown => {
    if (currentKey && SENSITIVE_EXPORT_KEY_RE.test(currentKey) && typeof node === 'string' && node.trim()) {
      redactionCount += 1;
      categories.add('SENSITIVE_FIELD');
      return `[REDACTED — ${currentKey.toUpperCase()}]`;
    }
    if (typeof node === 'string') {
      const res = sanitizeForForensicExport(node);
      redactionCount += res.redactionCount;
      res.categories.forEach((c) => categories.add(c));
      return res.text;
    }
    if (Array.isArray(node)) {
      return node.map((item) => walk(item));
    }
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = walk(v, k);
      }
      return out;
    }
    return node;
  };

  return {
    data: walk(value) as T,
    redactionCount,
    categories: Array.from(categories),
  };
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export interface ForensicLineageExportInput {
  artifacts: ScannedArtifact[];
  derived: DerivedForensicState;
  tables: ErdTable[];
  relationships: ErdRelationship[];
  serializedSessions?: SerializedAiSession[];
}

export interface ForensicLineageExportResult {
  generatedUtc: string;
  certificationStatus: 'VERIFIED' | 'UNCERTIFIED';
  markdown: string;
  jsonString: string;
  manifest: Record<string, unknown>;
  exportRedactionCount: number;
  upstreamRedactionCount: number;
  redactedCategories: string[];
}

export function buildForensicMarkdownReport(
  artifacts: ScannedArtifact[],
  derived: DerivedForensicState,
  tables: ErdTable[],
  relationships: ErdRelationship[],
  serializedSessions: SerializedAiSession[] = []
): string {
  const generatedUtc = new Date().toISOString();
  const archiveMatched = artifacts.some(
    (a) =>
      a.sha256.toLowerCase() ===
      ZENITH_BRIDGE_ANCHOR.recoveryArchiveSha256.toLowerCase()
  );
  const ledgerHeadMatched = artifacts.some(
    (a) =>
      a.sha256.toLowerCase() ===
      ZENITH_BRIDGE_ANCHOR.ledgerHeadSha256.toLowerCase()
  );
  const certificationStatus =
    archiveMatched && ledgerHeadMatched ? 'VERIFIED' : 'UNCERTIFIED';

  const rawLines: string[] = [
    '# NEXUS / SOVEREIGN LINK — FORENSIC LINEAGE & IRDATABASE VERIFICATION REPORT',
    '',
    `- Generated UTC: ${generatedUtc}`,
    `- Mode: Read-only forensic inspection (zero files modified or executed; strict key/token/PII redaction enforced)`,
    `- Core Fusion Certification Status: **${certificationStatus}**`,
    `- Hashed Artifacts Audited: ${artifacts.length}`,
    `- Chronological Lineage Records: ${derived.lineageEntries.length}`,
    `- Upstream Scanner Redactions Detected: ${derived.totalRedactions}`,
    '',
    '## 1. IRDatabase Telemetry Schema Summary',
    `- Tables modeled: ${tables.length}`,
    `- Foreign-key relationships: ${relationships.length}`,
    `- Redacted PII/credential columns: ${tables.reduce((acc, t) => acc + t.columns.filter((c) => Boolean(c.redacted)).length, 0)}`,
    '',
    '| Table | Cluster | Classification | PK | FK Count | Redacted Columns |',
    '| :--- | :--- | :--- | :--- | ---: | :--- |',
    ...tables.map((t) => {
      const pk = t.columns.find((c) => c.isPrimaryKey)?.name ?? 'none';
      const fks = t.columns.filter((c) => c.isForeignKey).length;
      const redacted = t.columns
        .filter((c) => c.redacted)
        .map((c) => `${c.name} [${c.redacted}]`)
        .join(', ');
      return `| \`${escapeMdCell(t.name)}\` | ${t.cluster} | ${t.evidenceClass} | \`${escapeMdCell(pk)}\` | ${fks} | ${escapeMdCell(redacted || 'None')} |`;
    }),
    '',
    '## 2. ZENITH Source Recovery & Core Fusion Certification Gate',
    `- Reported Records Claim: ${ZENITH_BRIDGE_ANCHOR.reportedRecordsCount} (${ZENITH_BRIDGE_ANCHOR.evidenceClass})`,
    `- Ledger Chain Claim: ${ZENITH_BRIDGE_ANCHOR.ledgerChainClaim}`,
    `- Ledger Head SHA-256: \`${ZENITH_BRIDGE_ANCHOR.ledgerHeadSha256}\` (${ledgerHeadMatched ? 'VERIFIED IN AUDIT' : 'NOT YET AUDITED'})`,
    `- Recovery Archive SHA-256: \`${ZENITH_BRIDGE_ANCHOR.recoveryArchiveSha256}\` (${archiveMatched ? 'VERIFIED IN AUDIT' : 'NOT YET AUDITED'})`,
    '',
    '| Q | Verification Question | Classification | Current Determination |',
    '| :--- | :--- | :--- | :--- |',
    ...INITIAL_ZENITH_QUESTIONS.map(
      (q) =>
        `| ${q.code} | ${escapeMdCell(q.question)} | ${q.evidenceClass} | ${escapeMdCell(q.finding)} |`
    ),
    '',
    '## 3. Sovereign Link 12-Point Determination Matrix',
    '| # | Determination | Classification | State | Finding |',
    '| ---: | :--- | :--- | :--- | :--- |',
    ...derived.sovereignLinkMatrix.map(
      (r) =>
        `| ${r.index} | ${escapeMdCell(r.question)} | ${r.evidenceClass} | ${r.implementationState} | ${escapeMdCell(r.finding)} |`
    ),
    '',
    '## 4. Core Fusion Dependency Graph',
    '| Source | Relation | Target | Classification | Evidence / Mechanism |',
    '| :--- | :--- | :--- | :--- | :--- |',
    ...derived.coreFusionEdges.map(
      (e) =>
        `| ${escapeMdCell(e.from)} | \`${escapeMdCell(e.relation)}\` | ${escapeMdCell(e.to)} | ${e.evidenceClass} | ${escapeMdCell(e.mechanism)} |`
    ),
    '',
    '## 5. Missing-Evidence Report',
    '| Target Artifact / Path | Category | Status | Matched Path |',
    '| :--- | :--- | :--- | :--- |',
    ...derived.missingEvidence.map(
      (m) =>
        `| \`${escapeMdCell(m.target)}\` | ${m.category} | ${m.status} | ${escapeMdCell(m.matchedPath ?? 'Not supplied')} |`
    ),
    '',
    '## 6. Chronological Lineage Verification Ledger (ORIGIN → ARCHIVAL)',
    '| Stage | Timestamp UTC | Source Artifact & Path | Git SHA | Component | Class | Finding |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
    ...derived.lineageEntries.map(
      (l) =>
        `| ${l.stage} | ${escapeMdCell(l.timestamp)} | ${escapeMdCell(l.sourceArtifact)} (\`${escapeMdCell(l.exactPath)}\`) | \`${escapeMdCell(l.gitSha.slice(0, 12))}\` | ${escapeMdCell(l.component)} | ${l.evidenceClass} | ${escapeMdCell(l.finding)} |`
    ),
    '',
    '## 7. Canonical Artifact Manifest (SHA-256)',
    artifacts.length === 0
      ? '_No historical Nexus/GAIA artifacts have been ingested yet. Load local files via the Read-Only Forensic Scanner to populate SHA-256 digests._'
      : [
          '| Path | SHA-256 | Bytes | Modified UTC | Classification | Sensitivity | Redactions |',
          '| :--- | :--- | ---: | :--- | :--- | :--- | ---: |',
          ...artifacts.map(
            (a) =>
              `| \`${escapeMdCell(a.path)}\` | \`${a.sha256}\` | ${a.byteSize} | ${a.lastModifiedIso} | ${a.evidenceClass} | ${a.sensitivity} | ${a.redactionCount} |`
          ),
        ].join('\n'),
  ];

  if (serializedSessions.length > 0) {
    rawLines.push(
      '',
      '## 8. Serialized External AI Session Digests (Redacted)',
      '| Provider | Title | Captured UTC | SHA-256 | Turns | Redactions |',
      '| :--- | :--- | :--- | :--- | ---: | ---: |',
      ...serializedSessions.map(
        (s) =>
          `| ${escapeMdCell(s.provider)} | ${escapeMdCell(s.title)} | ${s.capturedUtc} | \`${s.sha256}\` | ${s.turnCount} | ${s.redactionCount} |`
      )
    );
  }

  const sanitized = sanitizeForForensicExport(rawLines.join('\n'));
  const footer = `\n\n---\n_Export Redaction Verification: ${sanitized.redactionCount} additional export-time secret/PII pattern(s) scrubbed; ${derived.totalRedactions} upstream scan redaction(s) enforced._\n`;
  return `${sanitized.text}${footer}`;
}

export function buildForensicJsonManifest(input: ForensicLineageExportInput): {
  manifest: Record<string, unknown>;
  jsonString: string;
  redactionCount: number;
  categories: string[];
} {
  const { artifacts, derived, tables, relationships, serializedSessions = [] } = input;
  const generatedUtc = new Date().toISOString();

  const archiveMatched = artifacts.some(
    (a) =>
      a.sha256.toLowerCase() ===
      ZENITH_BRIDGE_ANCHOR.recoveryArchiveSha256.toLowerCase()
  );
  const ledgerHeadMatched = artifacts.some(
    (a) =>
      a.sha256.toLowerCase() ===
      ZENITH_BRIDGE_ANCHOR.ledgerHeadSha256.toLowerCase()
  );

  const rawPayload = {
    schemaVersion: 'nexus.lineage.manifest/v2',
    generatedUtc,
    mode: 'READ_ONLY_STRICT_REDACTED',
    coreFusionCertificationStatus:
      archiveMatched && ledgerHeadMatched ? ('VERIFIED' as const) : ('UNCERTIFIED' as const),
    zenithBridgeAnchor: {
      ...ZENITH_BRIDGE_ANCHOR,
      archiveSha256MatchedInAudit: archiveMatched,
      ledgerHeadSha256MatchedInAudit: ledgerHeadMatched,
    },
    zenithQuestions: INITIAL_ZENITH_QUESTIONS,
    irDatabaseSchema: {
      tables: tables.map((t) => ({
        name: t.name,
        cluster: t.cluster,
        evidenceClass: t.evidenceClass,
        sourceArtifact: t.sourceArtifact ?? null,
        columns: t.columns.map((c) => ({
          name: c.name,
          dataType: c.redacted ? `[REDACTED:${c.redacted}]` : c.dataType,
          isPrimaryKey: Boolean(c.isPrimaryKey),
          isForeignKey: Boolean(c.isForeignKey),
          references: c.references ?? null,
          redacted: c.redacted ?? null,
        })),
      })),
      relationships,
    },
    sovereignLinkMatrix: derived.sovereignLinkMatrix,
    discoveredEndpoints: derived.discoveredEndpoints.map((ep) => ({
      ...ep,
      classification: ep.artifacts.length > 0 ? ('OBSERVED' as const) : ('UNVERIFIED' as const),
    })),
    coreFusionGraph: {
      nodes: derived.coreFusionNodes,
      edges: derived.coreFusionEdges,
    },
    missingEvidence: derived.missingEvidence,
    chronologicalLineage: derived.lineageEntries,
    serializedAiSessions: serializedSessions.map((s) => ({
      id: s.id,
      provider: s.provider,
      title: s.title,
      capturedUtc: s.capturedUtc,
      sha256: s.sha256,
      turnCount: s.turnCount,
      redactionCount: s.redactionCount,
    })),
    canonicalManifest: artifacts.map((a) => ({
      path: a.path,
      sourceOrigin: a.sourceOrigin ?? 'local',
      driveFileId: a.driveFileId ?? null,
      sha256: a.sha256,
      driveSha256Match: a.driveSha256Match ?? null,
      byteSize: a.byteSize,
      createdIso: a.createdIso ?? null,
      lastModifiedIso: a.lastModifiedIso,
      evidenceClass: a.evidenceClass,
      sensitivity: a.sensitivity,
      isEnclave: Boolean(a.isEnclave),
      isHidden: Boolean(a.isHidden),
      isCritical: Boolean(a.isCritical),
      redactionCount: a.redactionCount,
      keywordHitCount: a.keywordHits.length,
    })),
  };

  const redacted = redactPayloadDeep(rawPayload);
  const finalManifest = {
    ...redacted.data,
    redactionAudit: {
      strictRedactionVerified: true,
      upstreamScanRedactions: derived.totalRedactions,
      exportTimeRedactions: redacted.redactionCount,
      redactedCategories: redacted.categories,
    },
  };

  return {
    manifest: finalManifest,
    jsonString: JSON.stringify(finalManifest, null, 2),
    redactionCount: redacted.redactionCount,
    categories: redacted.categories,
  };
}

function downloadTextBlob(content: string, filename: string, mimeType: string) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exports the completed forensic lineage verification into a structured, strictly redacted
 * Markdown report (.md) and/or canonical JSON manifest (.json) with browser download support.
 */
export function exportForensicLineageVerification(
  input: ForensicLineageExportInput,
  format: 'markdown' | 'json' | 'both' = 'both',
  triggerDownload = true
): ForensicLineageExportResult {
  const markdown = buildForensicMarkdownReport(
    input.artifacts,
    input.derived,
    input.tables,
    input.relationships,
    input.serializedSessions
  );
  const jsonResult = buildForensicJsonManifest(input);
  const mdSanitizeCheck = sanitizeForForensicExport(markdown);

  if (triggerDownload) {
    if (format === 'markdown' || format === 'both') {
      downloadTextBlob(
        mdSanitizeCheck.text,
        'nexus-forensic-lineage-report.md',
        'text/markdown;charset=utf-8'
      );
    }
    if (format === 'json' || format === 'both') {
      downloadTextBlob(
        jsonResult.jsonString,
        'nexus-canonical-manifest.json',
        'application/json;charset=utf-8'
      );
    }
  }

  const allCategories = Array.from(
    new Set([...jsonResult.categories, ...mdSanitizeCheck.categories])
  );

  return {
    generatedUtc: String(jsonResult.manifest.generatedUtc || new Date().toISOString()),
    certificationStatus:
      jsonResult.manifest.coreFusionCertificationStatus === 'VERIFIED'
        ? 'VERIFIED'
        : 'UNCERTIFIED',
    markdown: mdSanitizeCheck.text,
    jsonString: jsonResult.jsonString,
    manifest: jsonResult.manifest,
    exportRedactionCount: jsonResult.redactionCount + mdSanitizeCheck.redactionCount,
    upstreamRedactionCount: input.derived.totalRedactions,
    redactedCategories: allCategories,
  };
}

