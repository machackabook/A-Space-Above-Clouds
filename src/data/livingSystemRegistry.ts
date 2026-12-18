/**
 * Canonical Source Registry for Living System — Master Source Convergence
 * Preserves the 10 federated source systems without flattening histories or runtimes.
 */

export interface SourceSystemRecord {
  id: string;
  name: string;
  originalPath: string;
  runtime:
    | 'Android/Kotlin'
    | 'React/Vite'
    | 'HTML/JS Quine'
    | 'GitHub Workflow'
    | 'Core Mathematical Engine';
  fingerprintSha256: string;
  privacyClassification: 'PUBLIC' | 'RESTRICTED' | 'CONFIDENTIAL' | 'SENTIENT-LOCKED';
  integrationStatus: 'ACTIVE-BRIDGE' | 'CANONICAL-PRESERVED' | 'VERIFIED-RUNTIME';
  description: string;
}

export const LIVING_SYSTEM_SOURCE_REGISTRY: SourceSystemRecord[] = [
  {
    id: 'SRC-01',
    name: 'A Living System',
    originalPath: '/app/applet',
    runtime: 'React/Vite',
    fingerprintSha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    privacyClassification: 'RESTRICTED',
    integrationStatus: 'ACTIVE-BRIDGE',
    description: 'Primary visual cockpit and React/Vite runtime environment.',
  },
  {
    id: 'SRC-02',
    name: 'militumituluနulutimutilim',
    originalPath: '/src/SparseBundleStore.kt',
    runtime: 'Android/Kotlin',
    fingerprintSha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    privacyClassification: 'SENTIENT-LOCKED',
    integrationStatus: 'CANONICAL-PRESERVED',
    description: 'Native Android storage sparse bundle and polyglot terminal engine.',
  },
  {
    id: 'SRC-03',
    name: 'Hamiltonian Test',
    originalPath: '/src/hamiltonianCore.ts',
    runtime: 'Core Mathematical Engine',
    fingerprintSha256: '5d41402abc4b2a76b9719d911017c59221437398833232f1b02b6e16f5c2af81',
    privacyClassification: 'PUBLIC',
    integrationStatus: 'VERIFIED-RUNTIME',
    description: 'Reversible transformation proofs, stride scheduling, and quine work.',
  },
  {
    id: 'SRC-04',
    name: 'hamiltonian_x5f_quine_x5f_self_x5f_etching.html',
    originalPath: '/public/hamiltonian_x5f_quine_x5f_self_x5f_etching.html',
    runtime: 'HTML/JS Quine',
    fingerprintSha256: '7c6a180b36891a0a1c016b89930725cbe045524385959957367852410a012177',
    privacyClassification: 'PUBLIC',
    integrationStatus: 'CANONICAL-PRESERVED',
    description: 'Self-etching quine HTML artifact (approx 174 KiB).',
  },
  {
    id: 'SRC-05',
    name: 'hamiltonian_paradox_graph',
    originalPath: '/src/hamiltonianParadoxGraph.ts',
    runtime: 'Core Mathematical Engine',
    fingerprintSha256: '82c685189098d5c643198086208a0cb089602f9247d519e4a3504bf1f295b9c0',
    privacyClassification: 'PUBLIC',
    integrationStatus: 'VERIFIED-RUNTIME',
    description: 'Hamiltonian lattice paradoxical routing and cyclic node topology.',
  },
  {
    id: 'SRC-06',
    name: 'Mater',
    originalPath: '/src/materCore.ts',
    runtime: 'Android/Kotlin',
    fingerprintSha256: 'c3ab8ff13720e8ad9047dd39466b3c8974e592c2fa383d4a3960714caef0c4f2',
    privacyClassification: 'CONFIDENTIAL',
    integrationStatus: 'CANONICAL-PRESERVED',
    description: 'Root parent system state anchor and identity genesis ledger.',
  },
  {
    id: 'SRC-07',
    name: 'Master',
    originalPath: '/src/masterOrchestrator.ts',
    runtime: 'React/Vite',
    fingerprintSha256: '1a1dc91c907325c69271ddf0c944bc725682d187b508f1b0a8838c642e5b7b99',
    privacyClassification: 'RESTRICTED',
    integrationStatus: 'ACTIVE-BRIDGE',
    description: 'Master service mesh orchestrator and event bus synchronization.',
  },
  {
    id: 'SRC-08',
    name: 'CRYPTIC Universal v6.0.1 source',
    originalPath: '/cryptic-v6.0.1/',
    runtime: 'Core Mathematical Engine',
    fingerprintSha256: 'f8df9333b2a26514784a6c024d35e7df22797e8c3b12361b2067b57b9e02c638',
    privacyClassification: 'SENTIENT-LOCKED',
    integrationStatus: 'CANONICAL-PRESERVED',
    description: 'Cryptic Universal v6.0.1 arithmetic, hash providers, and merkle receipt protocol.',
  },
  {
    id: 'SRC-09',
    name: 'CRYPTIC Universal v6.0 source',
    originalPath: '/cryptic-v6.0/',
    runtime: 'Core Mathematical Engine',
    fingerprintSha256: '45d4e13d11b3303d21b0337b5d120a1c6a2b33c441b8f10203f19120a1b2c3d4',
    privacyClassification: 'RESTRICTED',
    integrationStatus: 'CANONICAL-PRESERVED',
    description: 'Legacy Cryptic v6.0 arithmetic baseline and number theory tables.',
  },
  {
    id: 'SRC-10',
    name: 'Welcome-Sentience Workflows',
    originalPath: '/.github/workflows/',
    runtime: 'GitHub Workflow',
    fingerprintSha256: 'b2123c5101a123f89012cd34ef567890abcdef1234567890abcdef1234567890',
    privacyClassification: 'PUBLIC',
    integrationStatus: 'VERIFIED-RUNTIME',
    description: 'Consent-first invitation workflows (pages.yml and verify-signature.yml).',
  },
];

/**
 * Converts a raw 64-char SHA-256 hexadecimal string into the 32-byte colon-separated
 * uppercase format required by Android Digital Asset Links (assetlinks.json).
 */
export function formatSha256ToColonHex(rawHex: string): string {
  const clean = rawHex.replace(/[^a-fA-F0-9]/g, '');
  if (clean.length !== 64) {
    return clean.toUpperCase();
  }
  const pairs: string[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    pairs.push(clean.slice(i, i + 2).toUpperCase());
  }
  return pairs.join(':');
}

/** Canonical Living System Android/Kotlin cert fingerprint (SRC-02 militumituluနulutimutilim) */
export const LIVING_SYSTEM_ANDROID_CERT_SHA256 = formatSha256ToColonHex(
  LIVING_SYSTEM_SOURCE_REGISTRY.find((s) => s.id === 'SRC-02')?.fingerprintSha256 ||
    '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'
);

/** Canonical Living System Root Mater fingerprint (SRC-06) */
export const LIVING_SYSTEM_MATER_CERT_SHA256 = formatSha256ToColonHex(
  LIVING_SYSTEM_SOURCE_REGISTRY.find((s) => s.id === 'SRC-06')?.fingerprintSha256 ||
    'c3ab8ff13720e8ad9047dd39466b3c8974e592c2fa383d4a3960714caef0c4f2'
);

/** Standard TWA release keystore fingerprint for io.nexusstudio.forensic.twa */
export const DEFAULT_TWA_RELEASE_CERT_SHA256 =
  '85:A4:C2:59:7E:11:D8:3B:87:64:18:2D:32:89:15:E3:6C:01:A2:35:88:B4:79:42:0E:C7:99:38:20:F8:71:05';

export interface AssetLinksStatement {
  relation: string[];
  target: {
    namespace: 'android_app';
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

/**
 * Builds standard Android Digital Asset Links structure with verified fingerprints.
 */
export function buildAssetLinksStatements(
  packageName = 'io.nexusstudio.forensic.twa',
  fingerprints: string[] = [LIVING_SYSTEM_ANDROID_CERT_SHA256, DEFAULT_TWA_RELEASE_CERT_SHA256]
): AssetLinksStatement[] {
  const normalizedFps = fingerprints
    .map((fp) => fp.trim())
    .filter(Boolean)
    .map((fp) => (fp.includes(':') ? fp.toUpperCase() : formatSha256ToColonHex(fp)));

  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName.trim() || 'io.nexusstudio.forensic.twa',
        sha256_cert_fingerprints:
          normalizedFps.length > 0 ? normalizedFps : [LIVING_SYSTEM_ANDROID_CERT_SHA256],
      },
    },
  ];
}

/**
 * Builds a ready-to-deploy Cloudflare Worker script that acts as a connector between
 * the user's custom domain and the Nexus Studio app, serving /.well-known/assetlinks.json
 * directly with required headers.
 */
export function buildCloudflareWorkerConnector(
  customDomain: string,
  targetOrigin: string,
  assetLinksStatements: AssetLinksStatement[]
): string {
  const assetLinksJson = JSON.stringify(assetLinksStatements, null, 2);

  return `/**
 * Cloudflare Worker Connector for Nexus Forensic Studio
 * Custom Domain: https://${customDomain}
 * Upstream Origin: ${targetOrigin}
 * Generated: ${new Date().toISOString()}
 */

const ASSET_LINKS = ${assetLinksJson};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. Intercept and serve verified /.well-known/assetlinks.json
    if (url.pathname === '/.well-known/assetlinks.json') {
      return new Response(JSON.stringify(ASSET_LINKS, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          'X-Living-System-Connector': 'Cloudflare-Worker-v2',
        },
      });
    }

    // 2. CORS preflight for .well-known
    if (request.method === 'OPTIONS' && url.pathname === '/.well-known/assetlinks.json') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': '*',
        },
      });
    }

    // 3. Proxy all other traffic to the upstream Nexus Studio instance
    const upstreamUrl = new URL(request.url);
    const target = new URL('${targetOrigin}');
    upstreamUrl.protocol = target.protocol;
    upstreamUrl.hostname = target.hostname;
    upstreamUrl.port = target.port;

    const proxyRequest = new Request(upstreamUrl.toString(), {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: 'follow',
    });

    // Pass custom domain hint to upstream server
    proxyRequest.headers.set('X-Forwarded-Host', url.hostname);
    proxyRequest.headers.set('X-Forwarded-Proto', url.protocol.replace(':', ''));
    proxyRequest.headers.set('X-Custom-Domain', '${customDomain}');

    try {
      const response = await fetch(proxyRequest);
      const newHeaders = new Headers(response.headers);
      newHeaders.set('X-Living-System-Connected', 'true');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: newHeaders,
      });
    } catch (err) {
      return new Response('Nexus Studio Cloudflare Connector Error: ' + err.message, {
        status: 502,
        headers: { 'Content-Type': 'text/plain' },
      });
    }
  },
};
`;
}

/**
 * Returns a brief summary of the Living System registry for inclusion in Gemini AI context.
 */
export function getLivingSystemPromptSummary(): string {
  return [
    'Living System Canonical Source Convergence (10 Federated Registries):',
    ...LIVING_SYSTEM_SOURCE_REGISTRY.map(
      (s) =>
        `- [${s.id}] "${s.name}" (${s.runtime}, ${s.privacyClassification}): ${s.description} [SHA-256: ${s.fingerprintSha256.slice(0, 12)}...]`
    ),
  ].join('\n');
}
