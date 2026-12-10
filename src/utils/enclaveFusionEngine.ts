import JSZip from 'jszip';
import {
  normalizeSafeZipPath,
  slugifyPackageName,
  UniversalPackageManifest,
  VirtualPackageFile,
} from './universalPackageEngine';
import { redactSensitiveText } from './forensicScanner';
import {
  EnclaveFusionSourceMeta,
  EnclaveFusionWalkthroughStep,
} from './identityProfileFirestore';

export interface StagedFusionZip {
  id: string;
  name: string;
  slug: string;
  detectedType: string;
  fileCount: number;
  totalBytes: number;
  redactionCount: number;
  fileList: string[];
  keySnippets: Array<{ path: string; excerpt: string }>;
  origin: 'uploaded_zip' | 'installed_package' | 'sample_blueprint';
}

const TEXT_EXTS = new Set([
  'html', 'htm', 'css', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx',
  'json', 'md', 'txt', 'py', 'yml', 'yaml', 'toml', 'sql', 'svg',
]);

function isTextPath(p: string): boolean {
  const ext = (p.split('.').pop() || '').toLowerCase();
  return TEXT_EXTS.has(ext) || /(^|\/)(readme|license|dockerfile)$/i.test(p);
}

/**
 * Safely inspects a raw .zip File for multi-ZIP Enclave fusion compilation.
 * Enforces zip-slip protection, size caps, and automatic DLP redaction.
 */
export async function stageZipFileForFusion(
  file: File,
  origin: StagedFusionZip['origin'] = 'uploaded_zip'
): Promise<StagedFusionZip> {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error(`Archive "${file.name}" exceeds the 25 MB Enclave fusion limit.`);
  }
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  const fileList: string[] = [];
  const keySnippets: Array<{ path: string; excerpt: string }> = [];
  let totalBytes = 0;
  let redactionCount = 0;

  for (const [rawPath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const { safePath } = normalizeSafeZipPath(rawPath);
    if (!safePath) continue;
    fileList.push(safePath);

    if (fileList.length > 200) break;

    if (isTextPath(safePath)) {
      const content = await entry.async('string');
      const dlp = redactSensitiveText(content);
      redactionCount += dlp.redactionCount;
      totalBytes += new TextEncoder().encode(dlp.text).length;

      const isPriority =
        /(package\.json|readme|index\.|main\.|app\.|miner|graph|mint|ledger|chart|engine)/i.test(
          safePath
        );
      if (keySnippets.length < 8 && (isPriority || keySnippets.length < 4)) {
        keySnippets.push({
          path: safePath,
          excerpt: dlp.text.slice(0, 1400),
        });
      }
    } else {
      const base64 = await entry.async('base64');
      totalBytes += Math.floor((base64.length * 3) / 4);
    }
  }

  if (fileList.length === 0) {
    throw new Error(`Archive "${file.name}" contains no readable files.`);
  }

  const baseName = file.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim() || 'ZIP Module';
  const hasPy = fileList.some((p) => /\.py$/i.test(p));
  const hasHtml = fileList.some((p) => /\.html?$/i.test(p));
  const hasJs = fileList.some((p) => /\.(js|ts|tsx|jsx)$/i.test(p));
  const detectedType =
    hasPy && (hasHtml || hasJs)
      ? 'universal_hybrid'
      : hasPy
        ? 'python_app'
        : hasHtml
          ? 'web_static'
          : 'node_cli';

  return {
    id: `stage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: baseName,
    slug: slugifyPackageName(baseName),
    detectedType,
    fileCount: fileList.length,
    totalBytes,
    redactionCount,
    fileList,
    keySnippets,
    origin,
  };
}

/**
 * Converts an already-installed Universal Package Manager package into a staged fusion ZIP module.
 */
export function stageInstalledPackageForFusion(
  manifest: UniversalPackageManifest,
  files: VirtualPackageFile[]
): StagedFusionZip {
  const nonSynth = files.filter((f) => !f.synthetic);
  const keySnippets = nonSynth
    .filter((f) => !f.isBinary && typeof f.textContent === 'string')
    .slice(0, 6)
    .map((f) => ({
      path: f.originalPath,
      excerpt: (f.textContent || '').slice(0, 1400),
    }));

  return {
    id: `pkg-stage-${manifest.id}`,
    name: manifest.name,
    slug: manifest.slug,
    detectedType: manifest.detectedType,
    fileCount: manifest.fileCount,
    totalBytes: manifest.totalBytes,
    redactionCount: manifest.redactionCount,
    fileList: nonSynth.map((f) => f.originalPath),
    keySnippets,
    origin: 'installed_package',
  };
}

/**
 * Builds two authentic, multi-file sample .zip archives in memory:
 * 1) `graphing-miner.zip` — Real-time Hashrate Graphing & Telemetry Miner
 * 2) `cryptic-mint.zip` — Cryptic Mint Token Emission & Cryptographic Ledger Engine
 * so users can immediately test compiling the "Cryptic Mint Graphing Mining Application".
 */
export async function createCrypticMintAndMinerSampleZips(): Promise<[File, File]> {
  const minerZip = new JSZip();
  minerZip.file(
    'package.json',
    JSON.stringify(
      {
        name: 'graphing-miner-engine',
        version: '2.1.0',
        description:
          'Interactive real-time hashrate graphing miner with adjustable worker threads, thermal wattage profiling, and live canvas oscilloscope.',
        main: 'src/minerEngine.js',
        scripts: { start: 'node src/minerEngine.js' },
      },
      null,
      2
    )
  );
  minerZip.file(
    'src/minerEngine.js',
    `// Graphing Miner Core Telemetry Engine
export class GraphingMinerEngine {
  constructor(config = {}) {
    this.threads = config.threads || 4;
    this.difficulty = config.difficulty || 3;
    this.hashHistory = [];
    this.efficiencyHistory = [];
    this.totalHashes = 0;
    this.running = false;
  }
  tick(nonceSeed) {
    const baseRate = this.threads * (18.4 + Math.sin(nonceSeed * 0.35) * 2.8);
    const jitter = (Math.random() - 0.5) * 3.1;
    const mhPerSec = Math.max(2.5, Number((baseRate + jitter).toFixed(2)));
    const watts = Number((42 + this.threads * 19.5 + jitter * 1.4).toFixed(1));
    const efficiency = Number((mhPerSec / Math.max(1, watts) * 100).toFixed(2));
    this.totalHashes += Math.round(mhPerSec * 1200);
    this.hashHistory.push({ ts: Date.now(), mhPerSec, watts, efficiency });
    if (this.hashHistory.length > 60) this.hashHistory.shift();
    return { mhPerSec, watts, efficiency, totalHashes: this.totalHashes };
  }
}`
  );
  minerZip.file(
    'src/graphRenderer.js',
    `// Multi-series HTML5 Canvas Time-Series Graph Renderer
export function renderHashrateGraph(ctx, width, height, series, accent = '#38bdf8') {
  ctx.clearRect(0, 0, width, height);
  // Draws gridlines, moving average line, live area gradient, and peak marker
}`
  );
  minerZip.file(
    'README.md',
    '# Graphing Miner Engine\nProvides live hashrate sampling (MH/s), power wattage telemetry, efficiency ratio calculation, and a 60-tick HTML5 canvas oscilloscope.'
  );

  const mintZip = new JSZip();
  mintZip.file(
    'package.json',
    JSON.stringify(
      {
        name: 'cryptic-mint-protocol',
        version: '1.4.0',
        description:
          'Cryptic Mint cryptographic block minting protocol, SHA-256 nonce proof ledger, token supply curve, and vault treasury manager.',
        main: 'src/crypticMint.js',
        scripts: { mint: 'node src/crypticMint.js' },
      },
      null,
      2
    )
  );
  mintZip.file(
    'src/crypticMint.js',
    `// Cryptic Mint Token Emission & Block Proof Ledger
export class CrypticMintProtocol {
  constructor() {
    this.symbol = 'CRYP';
    this.blockReward = 12.5;
    this.halvingInterval = 25;
    this.vaultBalance = 0;
    this.blocks = [];
  }
  async mintBlock(minerTelemetry, difficulty) {
    const height = this.blocks.length + 1;
    const reward = Number((this.blockReward / Math.pow(2, Math.floor(height / this.halvingInterval))).toFixed(4));
    const nonce = Math.floor(Math.random() * 9000000) + 1000000;
    const payload = height + ':' + nonce + ':' + minerTelemetry.mhPerSec + ':' + Date.now();
    const hash = await this.sha256Short(payload);
    const block = { height, nonce, hash, reward, symbol: this.symbol, difficulty, hashrate: minerTelemetry.mhPerSec, timestamp: new Date().toISOString() };
    this.vaultBalance = Number((this.vaultBalance + reward).toFixed(4));
    this.blocks.unshift(block);
    return block;
  }
}`
  );
  mintZip.file(
    'src/treasuryVault.js',
    `// Vault Ledger & Emission Schedule Calculator
export function computeEmissionStats(blocks, vaultBalance) {
  return { totalMinted: vaultBalance, blocksMined: blocks.length, avgReward: blocks.length ? vaultBalance / blocks.length : 0 };
}`
  );
  mintZip.file(
    'README.md',
    '# Cryptic Mint Protocol\nMints verified CRYP tokens from mined proofs, tracks block height, SHA-256 nonces, halving emission rewards, and treasury vault balances.'
  );

  const minerBlob = await minerZip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const mintBlob = await mintZip.generateAsync({ type: 'blob', compression: 'DEFLATE' });

  return [
    new File([minerBlob], 'graphing-miner.zip', { type: 'application/zip' }),
    new File([mintBlob], 'cryptic-mint.zip', { type: 'application/zip' }),
  ];
}

/**
 * Exports a compiled Enclave Fusion unified application along with its presentation deck
 * and source integration manifest as a portable .zip archive.
 */
export async function exportFusionAsZipBlob(params: {
  title: string;
  slug: string;
  summary: string;
  unifiedHtml: string;
  sourcePackages: EnclaveFusionSourceMeta[];
  walkthroughSteps: EnclaveFusionWalkthroughStep[];
}): Promise<Blob> {
  const zip = new JSZip();
  const root = zip.folder(params.slug || 'enclave-fusion') || zip;
  root.file('index.html', params.unifiedHtml);
  root.file(
    'enclave.fusion.manifest.json',
    JSON.stringify(
      {
        schema: 'nexus.enclave.fusion/v1',
        title: params.title,
        slug: params.slug,
        summary: params.summary,
        sourcePackages: params.sourcePackages,
        walkthroughSteps: params.walkthroughSteps,
        exportedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );
  root.file(
    'WALKTHROUGH.md',
    [
      `# ${params.title}`,
      '',
      params.summary,
      '',
      '## Source ZIP Modules',
      ...params.sourcePackages.map((s) => `- **${s.name}** (${s.fileCount} files · ${s.detectedType})`),
      '',
      '## Guided Presentation Walkthrough',
      ...params.walkthroughSteps.map(
        (step, idx) =>
          `### ${idx + 1}. ${step.title}\n${step.speakerNotes}\n\n${step.keyHighlights.map((h) => `- ${h}`).join('\n')}`
      ),
    ].join('\n\n')
  );
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
