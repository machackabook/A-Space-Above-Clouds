import type { Express, Request, Response } from 'express';
import * as esbuild from 'esbuild';

interface ZipCompileFileInput {
  path: string;
  content: string;
}

interface ZipCompileRequestBody {
  packageName?: string;
  entryPoint?: string;
  dependencies?: Record<string, string>;
  envVars?: Record<string, string>;
  files?: ZipCompileFileInput[];
}

function normalizePosixPath(p: string): string {
  const parts = p.replace(/\\/g, '/').replace(/^\/+/, '').split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

function joinDirAndRelative(importer: string, specifier: string): string {
  const importerNorm = normalizePosixPath(importer);
  const lastSlash = importerNorm.lastIndexOf('/');
  const baseDir = lastSlash >= 0 ? importerNorm.slice(0, lastSlash) : '';
  return normalizePosixPath(baseDir ? `${baseDir}/${specifier}` : specifier);
}

function getLoaderFromPath(filePath: string): esbuild.Loader {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts') || lower.endsWith('.mts')) return 'ts';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.svg') || lower.endsWith('.txt') || lower.endsWith('.md')) return 'text';
  return 'js';
}

function computeFnv1a32Hex(input: string): string {
  const bytes = Buffer.from(input, 'utf8');
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).toUpperCase().padStart(8, '0');
}

function resolveVirtualFile(
  candidate: string,
  fileMap: Map<string, string>
): string | null {
  const norm = normalizePosixPath(candidate);
  const attempts = [
    norm,
    `${norm}.tsx`,
    `${norm}.ts`,
    `${norm}.jsx`,
    `${norm}.js`,
    `${norm}.mjs`,
    `${norm}.json`,
    `${norm}.css`,
    `${norm}/index.tsx`,
    `${norm}/index.ts`,
    `${norm}/index.jsx`,
    `${norm}/index.js`,
  ];
  for (const a of attempts) {
    if (fileMap.has(a)) return a;
  }
  return null;
}

function extractRootPkgName(specifier: string): string {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0];
}

function extractDetectedEndpoints(files: ZipCompileFileInput[]): string[] {
  const found = new Set<string>();
  const urlRe = /https?:\/\/[a-zA-Z0-9._-]+(?::\d+)?(?:\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=-]*)?/g;
  for (const f of files.slice(0, 120)) {
    const matches = f.content.match(urlRe) || [];
    for (const m of matches) {
      if (
        !m.includes('w3.org') &&
        !m.includes('schemas.android.com') &&
        !m.includes('example.com') &&
        m.length <= 240
      ) {
        found.add(m);
      }
      if (found.size >= 30) break;
    }
    if (found.size >= 30) break;
  }
  return Array.from(found);
}

export function registerStudioZipCompilerRoutes(app: Express): void {
  app.post('/api/studio/compile-zip', async (req: Request, res: Response) => {
    const startNs = process.hrtime.bigint();
    try {
      const body = (req.body || {}) as ZipCompileRequestBody;
      const rawFiles = Array.isArray(body.files) ? body.files : [];
      if (rawFiles.length === 0) {
        res.status(400).json({ ok: false, error: 'No source files supplied for ZIP compilation.' });
        return;
      }

      const fileMap = new Map<string, string>();
      for (const f of rawFiles) {
        if (!f || typeof f.path !== 'string' || typeof f.content !== 'string') continue;
        fileMap.set(normalizePosixPath(f.path), f.content);
      }

      const declaredDeps = body.dependencies || {};
      const externalImports = new Set<string>();
      const collectedCss: string[] = [];

      // Collect global CSS files first
      for (const [p, content] of fileMap.entries()) {
        if (/\.css$/i.test(p) && !p.startsWith('targets/')) {
          collectedCss.push(`/* ${p} */\n${content}`);
        }
      }

      // Find best TS/JS/JSX/TSX entrypoint (either supplied or auto-detected)
      let entryCandidate = normalizePosixPath(body.entryPoint || '');
      const hasEntryCode =
        entryCandidate &&
        fileMap.has(entryCandidate) &&
        /\.(tsx?|jsx?|mjs|cjs)$/i.test(entryCandidate);

      let resolvedEntry = hasEntryCode ? entryCandidate : '';
      if (!resolvedEntry) {
        const preferred = [
          'src/main.tsx',
          'src/index.tsx',
          'src/main.ts',
          'src/index.ts',
          'src/App.tsx',
          'App.tsx',
          'main.tsx',
          'index.tsx',
          'src/main.jsx',
          'src/index.js',
          'src/App.jsx',
          'App.jsx',
          'index.js',
          'main.js',
        ];
        for (const candidate of preferred) {
          if (fileMap.has(candidate)) {
            resolvedEntry = candidate;
            break;
          }
        }
      }

      if (!resolvedEntry) {
        for (const p of fileMap.keys()) {
          if (/\.(tsx?|jsx?|mjs)$/i.test(p) && !p.startsWith('targets/')) {
            resolvedEntry = p;
            break;
          }
        }
      }

      // Check if resolvedEntry is an App component without ReactDOM mount; synthesize a bootstrapper
      let actualEntryPath = resolvedEntry;
      if (resolvedEntry && /(^|\/)App\.(tsx|jsx|ts|js)$/i.test(resolvedEntry)) {
        const appCode = fileMap.get(resolvedEntry) || '';
        const exportsDefault = /export\s+default\b/.test(appCode);
        const bootstrapPath = '__nexus_virtual_bootstrap__.tsx';
        const importTarget = `./${resolvedEntry.replace(/\.(tsx?|jsx?)$/i, '')}`;
        fileMap.set(
          bootstrapPath,
          exportsDefault
            ? `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '${importTarget}';
const rootEl = document.getElementById('root') || document.body.appendChild(document.createElement('div'));
createRoot(rootEl).render(<App />);`
            : `import React from 'react';
import { createRoot } from 'react-dom/client';
import * as AppMod from '${importTarget}';
const Comp = AppMod.App || AppMod.default || (() => React.createElement('pre', null, 'Module loaded cleanly.'));
const rootEl = document.getElementById('root') || document.body.appendChild(document.createElement('div'));
createRoot(rootEl).render(React.createElement(Comp));`
        );
        actualEntryPath = bootstrapPath;
      }

      if (!actualEntryPath) {
        // Pure static HTML/CSS/asset package
        const endNs = process.hrtime.bigint();
        res.json({
          ok: true,
          compilerEngine: 'static-html-assembler',
          entryPoint: body.entryPoint || 'index.html',
          bundleCode: '',
          bundleCss: collectedCss.join('\n\n'),
          importMap: {},
          externalPackages: [],
          warnings: [],
          errors: [],
          detectedEndpoints: extractDetectedEndpoints(rawFiles),
          buildDurationPs: ((endNs - startNs) * 1000n).toString(),
          fnv1a32: computeFnv1a32Hex(collectedCss.join('\n') || body.packageName || 'static'),
        });
        return;
      }

      const vfsPlugin: esbuild.Plugin = {
        name: 'nexus-zip-vfs',
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind === 'entry-point') {
              return { path: normalizePosixPath(args.path), namespace: 'zip-vfs' };
            }

            // Rewrite Tailwind / CSS imports cleanly
            if (/\.css(?:\?.*)?$/i.test(args.path)) {
              const target = args.path.startsWith('.')
                ? resolveVirtualFile(joinDirAndRelative(args.importer, args.path), fileMap)
                : resolveVirtualFile(args.path, fileMap);
              if (target) {
                return { path: target, namespace: 'zip-css' };
              }
              return { path: args.path, namespace: 'zip-css-stub' };
            }

            // Alias @/ -> src/ or root
            if (args.path.startsWith('@/')) {
              const sub = args.path.slice(2);
              const target =
                resolveVirtualFile(`src/${sub}`, fileMap) ||
                resolveVirtualFile(sub, fileMap);
              if (target) return { path: target, namespace: 'zip-vfs' };
            }

            // Relative paths inside ZIP
            if (args.path.startsWith('.') || args.path.startsWith('/')) {
              const joined = args.path.startsWith('/')
                ? normalizePosixPath(args.path)
                : joinDirAndRelative(args.importer, args.path);
              const target = resolveVirtualFile(joined, fileMap);
              if (target) {
                return { path: target, namespace: 'zip-vfs' };
              }
              // Fall back to empty module stub if optional relative asset missing
              return { path: joined, namespace: 'zip-missing-stub' };
            }

            // Node built-ins cannot run natively in browser sandbox; stub gracefully
            if (args.path.startsWith('node:')) {
              return { path: args.path, namespace: 'zip-node-stub' };
            }

            // External bare npm package import -> keep external and add to importMap
            externalImports.add(args.path);
            return { path: args.path, external: true };
          });

          build.onLoad({ filter: /.*/, namespace: 'zip-vfs' }, (args) => {
            const content = fileMap.get(args.path) ?? '';
            return {
              contents: content,
              loader: getLoaderFromPath(args.path),
            };
          });

          build.onLoad({ filter: /.*/, namespace: 'zip-css' }, (args) => {
            const cssText = fileMap.get(args.path) ?? '';
            const safeCss = JSON.stringify(cssText);
            return {
              contents: `if (typeof document !== 'undefined') { var s = document.createElement('style'); s.textContent = ${safeCss}; document.head.appendChild(s); }`,
              loader: 'js',
            };
          });

          build.onLoad({ filter: /.*/, namespace: 'zip-css-stub' }, () => ({
            contents: 'export default {};',
            loader: 'js',
          }));

          build.onLoad({ filter: /.*/, namespace: 'zip-missing-stub' }, (args) => ({
            contents: `export default ${JSON.stringify(args.path)};`,
            loader: 'js',
          }));

          build.onLoad({ filter: /.*/, namespace: 'zip-node-stub' }, (args) => ({
            contents: `console.warn('Browser ZIP Sandbox stubbed Node built-in:', ${JSON.stringify(args.path)}); export default {};`,
            loader: 'js',
          }));
        },
      };

      const envDefines: Record<string, string> = {
        'process.env.NODE_ENV': '"production"',
      };
      for (const [k, v] of Object.entries(body.envVars || {})) {
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
          envDefines[`process.env.${k}`] = JSON.stringify(String(v));
          envDefines[`import.meta.env.${k}`] = JSON.stringify(String(v));
        }
      }

      const result = await esbuild.build({
        entryPoints: [actualEntryPath],
        bundle: true,
        write: false,
        format: 'esm',
        platform: 'browser',
        target: ['es2022'],
        jsx: 'automatic',
        define: envDefines,
        plugins: [vfsPlugin],
        logLevel: 'silent',
      });

      const outputJs = result.outputFiles?.[0]?.text || '';
      const importMap: Record<string, string> = {
        react: 'https://esm.sh/react@19.0.1',
        'react/': 'https://esm.sh/react@19.0.1/',
        'react-dom': 'https://esm.sh/react-dom@19.0.1',
        'react-dom/': 'https://esm.sh/react-dom@19.0.1/',
        'react/jsx-runtime': 'https://esm.sh/react@19.0.1/jsx-runtime',
      };

      for (const rawSpec of externalImports) {
        if (rawSpec in importMap) continue;
        const rootPkg = extractRootPkgName(rawSpec);
        const verRaw = declaredDeps[rootPkg];
        const ver =
          typeof verRaw === 'string'
            ? verRaw.replace(/^[~^>=<\s]+/, '').split(/\s+/)[0]
            : '';
        const pkgWithVer = ver && /^[0-9]/.test(ver) ? `${rootPkg}@${ver}` : rootPkg;
        const subPath = rawSpec.slice(rootPkg.length);
        // Pin external deps against react@19.0.1 so hooks share single React instance
        importMap[rawSpec] = `https://esm.sh/${pkgWithVer}${subPath}?external=react,react-dom`;
      }

      const endNs = process.hrtime.bigint();
      res.json({
        ok: true,
        compilerEngine: 'esbuild-vfs',
        entryPoint: resolvedEntry,
        bundleCode: outputJs,
        bundleCss: collectedCss.join('\n\n'),
        importMap,
        externalPackages: Array.from(externalImports),
        warnings: result.warnings.map((w) => w.text),
        errors: result.errors.map((e) => e.text),
        detectedEndpoints: extractDetectedEndpoints(rawFiles),
        buildDurationPs: ((endNs - startNs) * 1000n).toString(),
        fnv1a32: computeFnv1a32Hex(outputJs || resolvedEntry),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const endNs = process.hrtime.bigint();
      res.status(200).json({
        ok: false,
        compilerEngine: 'esbuild-vfs',
        entryPoint: '',
        bundleCode: '',
        bundleCss: '',
        importMap: {},
        externalPackages: [],
        warnings: [],
        errors: [msg],
        detectedEndpoints: [],
        buildDurationPs: ((endNs - startNs) * 1000n).toString(),
        fnv1a32: 'ERR00000',
      });
    }
  });
}
