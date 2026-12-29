/**
 * GAIA Hybrid Mesh V9 — Gemini-only multi-pass convergence route.
 * RECONSTRUCTED_FROM_CHAT_FRAGMENTS
 *
 * Copyright (c) 2026 Brandon Hamilton / CrypticNexus.
 * Licensed under the repository's existing project license.
 *
 * OBSERVE → PROPOSE A + PROPOSE B → RED TEAM → BLUE TEAM → NEXUS MERGE.
 * All model credentials remain in the server-side Gemini key pool.
 * This route proposes structured work; it never executes generated snippets
 * or promotes changes. Final acceptance remains with the human operator.
 */
import type { Express, Request, Response } from 'express';
import { Type } from '@google/genai';
import {
  FALLBACK_GEMINI_MODEL,
  PRIMARY_GEMINI_MODEL,
} from './resilientRouter.ts';
import { geminiKeyPool, sanitizeSecretError } from './keyPoolManager.ts';

type SourceFile = { name: string; medium?: string; content: string };
type JsonRecord = Record<string, unknown>;

const stageSchema = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING },
    label: { type: Type.STRING },
    role: { type: Type.STRING },
    genus: { type: Type.STRING },
    sourceFile: { type: Type.STRING },
    plainExplanation: { type: Type.STRING },
    technicalDetail: { type: Type.STRING },
    mathEquation: { type: Type.STRING },
    pythonSnippet: { type: Type.STRING },
    jsSnippet: { type: Type.STRING },
    inputFromIds: { type: Type.ARRAY, items: { type: Type.STRING } },
    dominantFreq: { type: Type.INTEGER },
    eulerPhaseRad: { type: Type.NUMBER },
    hamiltonianEnergy: { type: Type.NUMBER },
    binaryOp: { type: Type.STRING },
    colorHex: { type: Type.STRING },
  },
  required: [
    'id', 'label', 'role', 'genus', 'sourceFile', 'plainExplanation',
    'technicalDetail', 'mathEquation', 'pythonSnippet', 'jsSnippet',
    'inputFromIds', 'dominantFreq', 'eulerPhaseRad', 'hamiltonianEnergy',
    'binaryOp', 'colorHex',
  ],
};

const proposalSchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    subtitle: { type: Type.STRING },
    plainLanguageStory: { type: Type.STRING },
    condaDependencies: { type: Type.ARRAY, items: { type: Type.STRING } },
    organizedGroups: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          genus: { type: Type.STRING },
          purpose: { type: Type.STRING },
          files: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['genus', 'purpose', 'files'],
      },
    },
    stages: { type: Type.ARRAY, items: stageSchema },
  },
  required: [
    'title', 'subtitle', 'plainLanguageStory',
    'condaDependencies', 'organizedGroups', 'stages',
  ],
};

const critiqueSchema = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    criticalIssues: { type: Type.ARRAY, items: { type: Type.STRING } },
    unsupportedClaims: { type: Type.ARRAY, items: { type: Type.STRING } },
    safetyAndExecutionRisks: { type: Type.ARRAY, items: { type: Type.STRING } },
    missingVerification: { type: Type.ARRAY, items: { type: Type.STRING } },
    recommendedMerge: { type: Type.STRING },
  },
  required: [
    'summary', 'criticalIssues', 'unsupportedClaims',
    'safetyAndExecutionRisks', 'missingVerification', 'recommendedMerge',
  ],
};

function cleanJson(text: string): JsonRecord {
  const cleaned = text
    .trim()
    .replace(/^\`\`\`(?:json)?\s*/i, '')
    .replace(/\s*\`\`\`$/, '');
  const parsed = JSON.parse(cleaned) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Model pass did not return a JSON object.');
  }
  return parsed as JsonRecord;
}

async function generateJsonPass(
  contents: string,
  systemInstruction: string,
  responseSchema: Record<string, unknown>,
  modelOrder: string[],
  seed?: number,
): Promise<{
  value: JsonRecord;
  model: string;
  slotId: string;
}> {
  const { result, slot } = await geminiKeyPool.executeWithKeyPool(
    async (client) => {
      let lastError: unknown;
      for (const model of modelOrder) {
        try {
          const response = await client.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema,
              ...(seed === undefined ? {} : { seed }),
              temperature: 0.35,
            } as never,
          });
          const text = response.text?.trim();
          if (!text) throw new Error('Model returned an empty structured response.');
          return { value: cleanJson(text), model };
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError instanceof Error
        ? lastError
        : new Error('All configured Gemini model variants failed.');
    },
  );
  return { value: result.value, model: result.model, slotId: slot.slotId };
}

function boundedText(value: unknown, max: number, fallback = ''): string {
  return String(value ?? fallback).trim().slice(0, max);
}

export function registerHybridMeshRoutes(app: Express): void {
  app.post('/api/gemini/ffee-hybrid-synthesize', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        files?: SourceFile[];
        focusPrompt?: string;
        seed?: string | number;
      };
      if (!Array.isArray(body.files) || body.files.length === 0) {
        res.status(400).json({ error: 'Provide at least one source file for hybrid synthesis.' });
        return;
      }

      const files = body.files.slice(0, 10).map((file, index) => ({
        name: boundedText(file?.name, 120, `source_${index + 1}`),
        medium: boundedText(file?.medium, 48, 'source'),
        content: boundedText(file?.content, 3200),
      }));
      const objective = boundedText(
        body.focusPrompt,
        4000,
        'Organize the source files into a mathematically grounded, executable FF-EE Universal Hamiltonian Binary Ledger Mesh.',
      );
      const sourceBlock = files
        .map((file, index) =>
          `--- SOURCE ${index + 1}: ${file.name} [${file.medium}] ---\n${file.content}`,
        )
        .join('\n\n');
      const sharedContext = `OPERATOR OBJECTIVE:\n${objective}\n\nSOURCE MATERIAL:\n${sourceBlock}`;
      const numericSeed = Number(body.seed ?? req.header('x-nexus-seed'));
      const seed = Number.isSafeInteger(numericSeed) ? numericSeed : undefined;
      const primaryFirst = [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];
      const fallbackFirst = [FALLBACK_GEMINI_MODEL, PRIMARY_GEMINI_MODEL];

      const proposalSystem = `You are an independent architecture cell in GAIA/NEXUS.
Return a complete structured FF-EE procedure using only evidence in the supplied source material.
Create 6–8 stages. Every stage must contain valid plain-language explanation, technical detail,
LaTeX equation, Python and JavaScript snippets, dependency IDs, frequency 1..15, phase 0..6.28,
energy 0.7..2.3, binary operation label, and six-digit hex color.
Do not claim code was executed, tested, certified, or promoted. Keep uncertain claims explicitly uncertain.`;

      // Two independent candidate cells are deliberately generated before critique.
      const [proposalA, proposalB] = await Promise.all([
        generateJsonPass(
          sharedContext + '\n\nCELL A: Produce your independent best proposal. Do not assume another cell exists.',
          proposalSystem + '\nRole: BLUE CANDIDATE A. Favor clarity, evidence traceability, and composable stages.',
          proposalSchema,
          primaryFirst,
          seed,
        ),
        generateJsonPass(
          sharedContext + '\n\nCELL B: Produce a genuinely independent alternative proposal. Do not copy CELL A.',
          proposalSystem + '\nRole: RED CANDIDATE B. Challenge hidden assumptions and propose a distinct architecture.',
          proposalSchema,
          fallbackFirst,
          seed,
        ),
      ]);

      const critique = await generateJsonPass(
        `OPERATOR OBJECTIVE:\n${objective}\n\nPROPOSAL A:\n${JSON.stringify(proposalA.value)}\n\nPROPOSAL B:\n${JSON.stringify(proposalB.value)}`,
        `You are the independent RED TEAM reviewer. Do not write a replacement procedure.
Compare both proposals adversarially. Identify contradictions, unsupported source claims,
unsafe or non-executable snippets, missing dependencies, mathematical inconsistencies, and
verification gaps. Recommend what should survive the merge. Return only the requested JSON object.`,
        critiqueSchema,
        primaryFirst,
        seed,
      );

      const blueRevision = await generateJsonPass(
        `OPERATOR OBJECTIVE:\n${objective}\n\nSOURCE MATERIAL:\n${sourceBlock}\n\nPROPOSAL A:\n${JSON.stringify(proposalA.value)}\n\nPROPOSAL B:\n${JSON.stringify(proposalB.value)}\n\nRED TEAM REVIEW:\n${JSON.stringify(critique.value)}`,
        `You are the BLUE TEAM refinement cell. Repair the concrete issues identified by the red team.
Retain the strongest compatible ideas from both proposals. Do not invent source evidence.
Return a complete structured FF-EE procedure. Keep all generated snippets non-destructive and
free of secrets, external network calls, and automatic execution.`,
        proposalSchema,
        fallbackFirst,
        seed,
      );

      const nexusMerge = await generateJsonPass(
        `FINAL MERGE REQUEST:\n${objective}\n\nSOURCE MATERIAL:\n${sourceBlock}\n\nCANDIDATE A:\n${JSON.stringify(proposalA.value)}\n\nCANDIDATE B:\n${JSON.stringify(proposalB.value)}\n\nRED TEAM FINDINGS:\n${JSON.stringify(critique.value)}\n\nBLUE TEAM REFINEMENT:\n${JSON.stringify(blueRevision.value)}`,
        `You are the NEXUS convergence cell. Produce one seamline merge that preserves the best
compatible ideas from A and B, incorporates the red-team findings, and improves the blue-team
revision. Prefer evidence-backed stages, remove unsupported claims, and maintain dependency order.
Do not claim runtime verification. The output will be locally evaluated by the FF-EE engine and
must remain pending human acceptance and ADAM proof gates. Return only the complete structured JSON.`,
        proposalSchema,
        primaryFirst,
        seed,
      );

      const final = nexusMerge.value;
      const passes = [
        { role: 'PROPOSAL_A', model: proposalA.model, slotId: proposalA.slotId, status: 'COMPLETE' },
        { role: 'PROPOSAL_B', model: proposalB.model, slotId: proposalB.slotId, status: 'COMPLETE' },
        { role: 'RED_TEAM', model: critique.model, slotId: critique.slotId, status: 'COMPLETE' },
        { role: 'BLUE_TEAM', model: blueRevision.model, slotId: blueRevision.slotId, status: 'COMPLETE' },
        { role: 'NEXUS_MERGE', model: nexusMerge.model, slotId: nexusMerge.slotId, status: 'COMPLETE' },
      ];
      const uniqueModels = [...new Set(passes.map((pass) => pass.model))];
      const hybridTrace = {
        schema: 'gaia.hybrid.mesh.trace/1',
        sequence: passes.map((pass) => pass.role),
        passes,
        modelDiversity: uniqueModels.length,
        completedAt: new Date().toISOString(),
        decision: 'PENDING_USER_ACCEPTANCE',
        promotion: 'NOT_PROMOTED',
        verification: 'PENDING_LOCAL_FFEE_PROOF',
        redTeamFindings: critique.value,
      };

      final.subtitle = `${boundedText(final.subtitle, 220)} · 2 proposals / red-team / blue-team / Nexus merge`;
      final.plainLanguageStory = `${boundedText(final.plainLanguageStory, 1400)} Hybrid path completed: two independent proposals were challenged by a red-team pass, refined by a blue-team pass, and merged by the Nexus cell. The result is awaiting human acceptance and local proof gates; nothing was automatically executed or promoted.`;

      res.json({
        ...final,
        hybridTrace,
        model: nexusMerge.model,
        routeMeta: {
          mode: 'gemini-key-pool-hybrid',
          passCount: passes.length,
          modelDiversity: uniqueModels.length,
          keyPool: geminiKeyPool.getStatusSnapshot().configuredSlots,
          seed: seed ?? null,
        },
      });
    } catch (error) {
      const message = sanitizeSecretError(error);
      res.status(500).json({ error: message || 'Hybrid FF-EE synthesis failed.' });
    }
  });
}
