import type { Request, Response, Express } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export function registerNexusAdvancedRoutes(app: Express) {
  // ── Galois Stride & Erasure Recovery API ──
  let galoisState = {
    N: 32,
    pitch: 1.5,
    sigma: 1,
    epsilon: 0.28,
    wilsonPhi: Math.PI / 4,
    erasedIndices: [] as number[],
  };

  app.get('/v1/galois/state', (_req: Request, res: Response) => {
    res.json({ ok: true, state: galoisState });
  });

  app.post('/v1/galois/trigger', (req: Request, res: Response) => {
    try {
      const { mode, patch, erasureByteIndices } = req.body as {
        mode?: string;
        patch?: Partial<typeof galoisState>;
        erasureByteIndices?: number[];
      };
      if (patch) {
        galoisState = { ...galoisState, ...patch };
      }
      if (erasureByteIndices) {
        galoisState.erasedIndices = erasureByteIndices;
      }
      if (mode === 'step_lineage') {
        galoisState.N = (galoisState.N * galoisState.N) % 129;
      } else if (mode === 'step_holonomy') {
        const twoPi = 2 * Math.PI;
        galoisState.wilsonPhi = Number((((2 * galoisState.wilsonPhi) % twoPi) + twoPi) % twoPi);
        galoisState.pitch = Number((2 * galoisState.pitch).toFixed(4));
      }
      res.json({
        ok: true,
        mode: mode || 'update',
        state: galoisState,
        sha256: crypto.createHash('sha256').update(JSON.stringify(galoisState)).digest('hex'),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Galois trigger failed' });
    }
  });

  app.get('/v1/galois/verify', (_req: Request, res: Response) => {
    const validN = Number.isInteger(galoisState.N) && galoisState.N >= 8 && galoisState.N <= 128;
    const validPitch = Number.isFinite(galoisState.pitch) && galoisState.pitch >= 0.5 && galoisState.pitch <= 4.0;
    const validSigma = galoisState.sigma === 1 || galoisState.sigma === -1;
    const passed = validN && validPitch && validSigma;
    res.json({
      ok: true,
      passed,
      invariants: {
        validN,
        validPitch,
        validSigma,
      },
      state: galoisState,
    });
  });

  // ── Symplectic Invariant & Phase-Space API ──
  app.post('/v1/symplectic/evaluate', (req: Request, res: Response) => {
    try {
      const { q_i, p_i, lambda_i } = req.body as { q_i: number; p_i: number; lambda_i: number };
      const q = Number(q_i) || 0;
      const p = Number(p_i) || 0;
      const l = Number(lambda_i) || 0;
      const invariant_H = q * q + p * p + l;
      res.json({
        ok: true,
        coordinates: { q_i: q, p_i: p, lambda_i: l },
        invariant_H: Number(invariant_H.toFixed(6)),
        formula: '(( q_i*q_i + p_i*p_i + lambda_i ))',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Symplectic evaluation failed' });
    }
  });

  // ── Azazel MITRE ATT&CK Navigator Layer API ──
  app.get('/v1/mitre/layer', (_req: Request, res: Response) => {
    const filePath = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'azazel_mitre_navigator_layer_ce0d3fcd.json');
    if (fs.existsSync(filePath)) {
      try {
        const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        res.json({ ok: true, layer: content });
        return;
      } catch {
        // fallback
      }
    }
    res.json({
      ok: true,
      layer: {
        name: 'AZAZEL::SEQUENTIAL MITRE ATT&CK Navigator Layer',
        description: 'Forensic lineage and tactical navigation layer for Nexus Studio.',
        domain: 'enterprise-attack',
        techniques: [],
      },
    });
  });
}
