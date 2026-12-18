import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type { Express, Request, Response } from 'express';
import { validateSafePublicHttpsUrl } from './cloudGatewayRoutes.ts';
import { verifyFirebaseOperator } from './geminiSingularityRoutes.ts';
import { executeIoKompressPipeline } from './ioKompressRoutes.ts';

const execFileAsync = promisify(execFile);

function decodeBasicEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function stripHtmlToReaderText(html: string): {
  title: string;
  description: string;
  textExcerpt: string;
  links: Array<{ label: string; href: string }>;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeBasicEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const description = descMatch ? decodeBasicEntities(descMatch[1].trim()) : '';

  const links: Array<{ label: string; href: string }> = [];
  const seenHref = new Set<string>();
  const anchorRe = /<a\b[^>]*href=["'](https:\/\/[^"'\s>]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null && links.length < 20) {
    const href = m[1].trim();
    const rawLabel = decodeBasicEntities(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (!seenHref.has(href)) {
      seenHref.add(href);
      links.push({
        label: (rawLabel || href).slice(0, 90),
        href,
      });
    }
  }

  const cleaned = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const lines = decodeBasicEntities(cleaned)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0);

  return {
    title,
    description,
    textExcerpt: lines.slice(0, 48).join('\n').slice(0, 4500),
    links,
  };
}

function normalizeCandidateUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function isSensitiveRelativePath(relPath: string): boolean {
  const base = path.basename(relPath).toLowerCase();
  if (base.startsWith('.env') || base.endsWith('.key') || base.endsWith('.pem')) {
    return true;
  }
  if (relPath.includes('..') || path.isAbsolute(relPath)) {
    return true;
  }
  return false;
}

function tokenizeArgs(commandLine: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < commandLine.length; i += 1) {
    const ch = commandLine[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

export function registerXjtermExecRoutes(app: Express, rootDir: string): void {
  // ── 1. xdg-open External Link Inspector & Safe Reader ──
  app.post('/api/xjterm/xdg-open', async (req: Request, res: Response) => {
    const rawInput = String((req.body as { url?: string })?.url || '').trim();
    if (!rawInput) {
      res.status(400).json({ error: 'URL is required for xdg-open.' });
      return;
    }

    const candidateUrl = normalizeCandidateUrl(rawInput);
    const check = validateSafePublicHttpsUrl(candidateUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const resp = await fetch(check.url.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Nexus-xjterm-xdg-open/1.0',
          Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8',
        },
      });

      const finalCheck = validateSafePublicHttpsUrl(resp.url || check.url.toString());
      if (!finalCheck.ok) {
        res.status(403).json({ error: 'Redirect target violates external link policy.' });
        return;
      }

      const contentType = resp.headers.get('content-type') || 'application/octet-stream';
      const xFrameOptions = resp.headers.get('x-frame-options') || '';
      const csp = resp.headers.get('content-security-policy') || '';
      const frameAncestorsMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
      const frameAncestors = frameAncestorsMatch ? frameAncestorsMatch[1].trim() : '';

      const blocksFrame =
        /deny|sameorigin/i.test(xFrameOptions) ||
        (frameAncestors !== '' &&
          !frameAncestors.includes('*') &&
          !/https:/i.test(frameAncestors));

      const rawText = (await resp.text()).slice(0, 262144);
      const isHtml = /html|xml/i.test(contentType);
      const parsed = isHtml
        ? stripHtmlToReaderText(rawText)
        : {
            title: finalCheck.url.hostname,
            description: contentType,
            textExcerpt: rawText.slice(0, 4500),
            links: [],
          };

      res.json({
        ok: true,
        requestedUrl: check.url.toString(),
        finalUrl: finalCheck.url.toString(),
        status: resp.status,
        statusText: resp.statusText,
        contentType,
        xFrameOptions: xFrameOptions || null,
        cspFrameAncestors: frameAncestors || null,
        iframeEmbeddable: !blocksFrame,
        title: parsed.title || finalCheck.url.hostname,
        description: parsed.description,
        textExcerpt: parsed.textExcerpt,
        links: parsed.links,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.json({
        ok: true,
        requestedUrl: check.url.toString(),
        finalUrl: check.url.toString(),
        status: 0,
        statusText: err instanceof Error ? err.message : 'Network fetch timed out',
        contentType: 'unknown',
        xFrameOptions: null,
        cspFrameAncestors: null,
        iframeEmbeddable: true,
        title: check.url.hostname,
        description: 'Remote server preview unavailable; open directly or via live frame.',
        textExcerpt: '',
        links: [],
        fetchedAt: new Date().toISOString(),
      });
    } finally {
      clearTimeout(timeoutId);
    }
  });

  // ── 2. Safe Operator-Authenticated Server Terminal Command Runner ──
  app.post('/api/xjterm/exec', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({
        error: 'Sign in with Google first to execute server terminal commands.',
      });
      return;
    }

    const rawCmd = String((req.body as { command?: string })?.command || '').trim();
    if (!rawCmd || rawCmd.length > 500) {
      res.status(400).json({ error: 'Provide a non-empty terminal command (max 500 chars).' });
      return;
    }

    // Check if the command is requested as a serial /system/bin/sh invocation or general command
    const isSystemSh = rawCmd.startsWith('/system/bin/sh') || rawCmd.startsWith('sh ');
    const commandToSpawn = isSystemSh ? rawCmd.replace(/^(\/system\/bin\/sh|sh)\s*/, '').trim() : rawCmd;

    try {
      // Execute command via /system/bin/sh (or fallback /bin/sh if /system/bin/sh doesn't exist on Linux container)
      const shellPath = fs.existsSync('/system/bin/sh') ? '/system/bin/sh' : '/bin/sh';
      
      const { stdout, stderr, exitCode } = await new Promise<{
        stdout: string;
        stderr: string;
        exitCode: number;
      }>((resolve) => {
        const { spawn } = require('child_process');
        // Java ProcessBuilder equivalent: redirectErrorStream(true)
        const child = spawn(shellPath, ['-c', commandToSpawn || rawCmd], {
          cwd: rootDir,
          timeout: 10000,
          env: { ...process.env, PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' }
        });

        let out = '';
        child.stdout.on('data', (d: Buffer) => {
          out += d.toString();
        });
        child.stderr.on('data', (d: Buffer) => {
          out += d.toString(); // redirectErrorStream(true) merges stderr into stdout stream
        });

        child.on('close', (code: number) => {
          resolve({
            stdout: out,
            stderr: '',
            exitCode: code ?? 0,
          });
        });

        child.on('error', (err: Error) => {
          resolve({
            stdout: out,
            stderr: err.message,
            exitCode: 1,
          });
        });
      });

      res.json({
        ok: exitCode === 0,
        command: rawCmd,
        stdout: stdout.trim() || (exitCode === 0 ? '(no output)' : `Process exited with code ${exitCode}`),
        stderr: stderr.trim(),
        exitCode,
      });
      return;
    } catch (err) {
      res.status(500).json({
        ok: false,
        command: rawCmd,
        stdout: '',
        stderr: err instanceof Error ? err.message : 'Terminal execution failed.',
        exitCode: 1,
      });
    }
  });
}
