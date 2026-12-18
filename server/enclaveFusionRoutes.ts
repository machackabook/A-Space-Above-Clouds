import type { Express, Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { verifyFirebaseOperator } from './geminiSingularityRoutes.ts';
import { callGeminiResilient, PRIMARY_GEMINI_MODEL } from './resilientRouter.ts';

export interface FusionSourcePackagePayload {
  name: string;
  slug?: string;
  detectedType?: string;
  fileCount: number;
  fileList: string[];
  keySnippets: Array<{ path: string; excerpt: string }>;
}

export interface FusionWalkthroughStep {
  id: string;
  title: string;
  speakerNotes: string;
  focusModule: string;
  highlightTarget: string;
  keyHighlights: string[];
  suggestedPrompt: string;
}

function slugifyFusion(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 52) || 'enclave-fusion-app'
  );
}

function getErrorStatus(err: unknown): number {
  const code =
    (err as { statusCode?: number; status?: number })?.statusCode ??
    (err as { status?: number })?.status;
  if (code === 429 || code === 400 || code === 401 || code === 403 || code === 404) {
    return code;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return msg.includes('429') || msg.includes('resource_exhausted') ? 429 : 500;
}

export function registerEnclaveFusionRoutes(
  app: Express,
  getGeminiClient: () => GoogleGenAI,
  rootDir: string
): void {
  // ── 1. Compile 2+ ZIP Packages into a Seamless Unified Enclave Application + Guided Walkthrough ──
  app.post('/api/enclave/fusion/compile', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required for Enclave compilation.' });
      return;
    }

    try {
      const body = req.body as {
        sourcePackages?: FusionSourcePackagePayload[];
        targetTitle?: string;
        fusionObjective?: string;
        companionNumber?: string;
        companionName?: string;
        permanentMemories?: Array<{ title: string; content: string }>;
      };

      const packages = Array.isArray(body?.sourcePackages) ? body.sourcePackages.slice(0, 6) : [];
      if (packages.length < 2) {
        res.status(400).json({
          error: 'Select or upload at least 2 ZIP archives to compile a unified Enclave application.',
        });
        return;
      }

      const serializedSources = packages
        .map((pkg, idx) => {
          const filesStr = (pkg.fileList || []).slice(0, 30).join(', ');
          const snippetsStr = (pkg.keySnippets || [])
            .slice(0, 6)
            .map((s) => `  [${String(s.path).slice(0, 120)}]\n${String(s.excerpt).slice(0, 1400)}`)
            .join('\n\n');
          return `=== SOURCE ZIP ${idx + 1}: ${String(pkg.name).slice(0, 120)} (${pkg.fileCount} files, type: ${pkg.detectedType || 'universal'}) ===\nFiles: ${filesStr}\nKey Source Excerpts:\n${snippetsStr}`;
        })
        .join('\n\n');

      const companionTag =
        body?.companionNumber && /^[1-9][0-9]{6}$/.test(body.companionNumber)
          ? `${body.companionName || 'Companion'} #${body.companionNumber}`
          : 'Enclave Fusion Presenter';

      const memorySummary =
        Array.isArray(body?.permanentMemories) && body.permanentMemories.length > 0
          ? body.permanentMemories
              .slice(0, 8)
              .map((m) => `- ${String(m.title).slice(0, 80)}: ${String(m.content).slice(0, 240)}`)
              .join('\n')
          : 'None provided.';

      const ai = getGeminiClient();
      const { text, meta } = await callGeminiResilient({
        ai,
        preferredModel: PRIMARY_GEMINI_MODEL,
        intent: 'code_notebook',
        contents: [
          `Target Unified Application Name: ${String(body?.targetTitle || 'Auto-derive cohesive unified name from source ZIPs').slice(0, 140)}`,
          `Fusion Objective: ${String(body?.fusionObjective || 'Fuse all provided ZIP archives into one seamless, fully interactive unified web application with shared state, live visualization, and unified controls.').slice(0, 800)}`,
          `Presenting Companion: ${companionTag}`,
          `Relevant User Permanent Memories:\n${memorySummary}`,
          '',
          'Source ZIP Archives to Compile Inside Enclave:',
          serializedSources,
        ].join('\n'),
        config: {
          systemInstruction: `You are the Nexus Enclave Multi-ZIP Fusion Compiler and Executive Presenter (${companionTag}).
Your task is to fuse the supplied ZIP archives into ONE seamless, deeply integrated, genuinely interactive single-file HTML/CSS/JavaScript application AND create a crisp 5-step guided presentation walkthrough.

Strict engineering requirements for \`unifiedHtml\`:
1. Output a complete, self-contained HTML5 document (<!doctype html>...) with clean embedded <style> and <script>. Zero external CDN imports, zero broken images, zero secrets/API keys, zero network beacons.
2. Design quality: Crisp modern studio interface (clean dark-slate or crisp technical instrument theme with tabular numerals, real interactive controls, live HTML5 <canvas> charts/graphs where telemetry/mining/minting applies, interactive tables/ledgers, start/pause/slider controls).
3. Deep fusion: Never just put tabs side-by-side without wiring them together! Share one unified JavaScript state store so actions from ZIP A immediately update visualizations, ledgers, and outputs from ZIP B (e.g., if fusing a Graphing Miner ZIP + Cryptic Mint ZIP, mining hash cycles dynamically update the real-time <canvas> hashrate & yield graph AND trigger verified cryptographic block minting into the Cryptic Mint ledger, vault balance, difficulty curve, and emission chart!).
4. Walkthrough spotlight bridge: Give every major UI section a \`data-enclave-module="<slug>"\` attribute matching each walkthrough step's \`highlightTarget\`, and add a \`window.addEventListener('message', ...)\` listener that handles \`{ type: 'ENCLAVE_FOCUS_MODULE', target: string }\` by scrolling that section into view and adding a subtle glowing highlight outline (\`.enclave-spotlight\`).
5. Also handle \`{ type: 'ENCLAVE_PING' }\` by posting \`{ type: 'ENCLAVE_TELEMETRY', status: 'running', modules: [...] }\` to \`window.parent\`.

Strict requirements for \`walkthroughSteps\`:
- Provide 5 well-informed, engaging executive presentation chapters walking the user through: (1) Unified Architecture Overview, (2) Core Engine from ZIP 1, (3) Core Engine from ZIP 2, (4) Cross-ZIP Live Integration Bridge, (5) Interactive Customization & Next Steps.
- Each step's \`highlightTarget\` MUST match a real \`data-enclave-module\` attribute inside \`unifiedHtml\`.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              summary: { type: Type.STRING },
              architectureNotes: { type: Type.STRING },
              integrationBridges: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    fromPackage: { type: Type.STRING },
                    toPackage: { type: Type.STRING },
                    channel: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                  required: ['fromPackage', 'toPackage', 'channel', 'description'],
                },
              },
              unifiedHtml: {
                type: Type.STRING,
                description: 'Complete self-contained runnable HTML5 application fusing all source ZIPs.',
              },
              walkthroughSteps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    title: { type: Type.STRING },
                    speakerNotes: { type: Type.STRING },
                    focusModule: { type: Type.STRING },
                    highlightTarget: { type: Type.STRING },
                    keyHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                    suggestedPrompt: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'title',
                    'speakerNotes',
                    'focusModule',
                    'highlightTarget',
                    'keyHighlights',
                    'suggestedPrompt',
                  ],
                },
              },
            },
            required: [
              'title',
              'summary',
              'architectureNotes',
              'integrationBridges',
              'unifiedHtml',
              'walkthroughSteps',
            ],
          },
        },
      });

      const parsed = JSON.parse((text || '{}').trim()) as {
        title?: string;
        summary?: string;
        architectureNotes?: string;
        integrationBridges?: Array<{
          fromPackage: string;
          toPackage: string;
          channel: string;
          description: string;
        }>;
        unifiedHtml?: string;
        walkthroughSteps?: FusionWalkthroughStep[];
      };

      const title = String(parsed.title || body?.targetTitle || 'Unified Enclave Application').slice(0, 140);
      res.json({
        model: meta.modelUsed,
        title,
        slug: slugifyFusion(title),
        summary: String(parsed.summary || '').slice(0, 1200),
        architectureNotes: String(parsed.architectureNotes || '').slice(0, 2000),
        integrationBridges: Array.isArray(parsed.integrationBridges)
          ? parsed.integrationBridges.slice(0, 12)
          : [],
        unifiedHtml: String(parsed.unifiedHtml || '').slice(0, 175000),
        walkthroughSteps: Array.isArray(parsed.walkthroughSteps)
          ? parsed.walkthroughSteps.slice(0, 8)
          : [],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Enclave ZIP fusion compilation failed.';
      res.status(getErrorStatus(err)).json({ error: msg });
    }
  });

  // ── 2. Interactive Immersive Walkthrough Conversation + Live Dynamic App Changes ──
  app.post('/api/enclave/fusion/converse', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    try {
      const body = req.body as {
        fusionTitle?: string;
        unifiedHtml?: string;
        walkthroughSteps?: FusionWalkthroughStep[];
        activeStepIndex?: number;
        conversationHistory?: Array<{ role: 'user' | 'model'; text: string }>;
        userMessage?: string;
        companionNumber?: string;
        companionName?: string;
        permanentMemories?: Array<{ title: string; content: string }>;
      };

      const userMessage = String(body?.userMessage || '').trim();
      const currentHtml = String(body?.unifiedHtml || '');
      if (!userMessage) {
        res.status(400).json({ error: 'Enter a question or change request for the Enclave presenter.' });
        return;
      }
      if (!currentHtml || currentHtml.length < 20) {
        res.status(400).json({ error: 'Compile or load a unified Enclave application first.' });
        return;
      }

      const steps = Array.isArray(body?.walkthroughSteps) ? body.walkthroughSteps : [];
      const activeIdx =
        typeof body?.activeStepIndex === 'number' && body.activeStepIndex >= 0
          ? Math.min(body.activeStepIndex, Math.max(0, steps.length - 1))
          : 0;
      const activeStep = steps[activeIdx];

      const companionLabel =
        body?.companionNumber && /^[1-9][0-9]{6}$/.test(body.companionNumber)
          ? `${body.companionName || 'Companion'} #${body.companionNumber}`
          : 'Enclave Presenter';

      const stepsOverview = steps
        .map((s, i) => `Step ${i}: ${s.title} [target="${s.highlightTarget}"]`)
        .join('\n');

      const historyText = Array.isArray(body?.conversationHistory)
        ? body.conversationHistory
            .slice(-8)
            .map((h) => `${h.role === 'user' ? 'User' : companionLabel}: ${String(h.text).slice(0, 500)}`)
            .join('\n')
        : '';

      const memoryBlock = Array.isArray(body?.permanentMemories) && body.permanentMemories.length > 0
        ? body.permanentMemories
            .slice(0, 10)
            .map((m) => `- ${String(m.title).slice(0, 80)}: ${String(m.content).slice(0, 220)}`)
            .join('\n')
        : 'None';

      const ai = getGeminiClient();
      const { text, meta } = await callGeminiResilient({
        ai,
        preferredModel: PRIMARY_GEMINI_MODEL,
        intent: 'code_notebook',
        contents: [
          `Unified Enclave Application: ${String(body?.fusionTitle || 'Compiled Enclave App').slice(0, 140)}`,
          `Active Walkthrough Slide (${activeIdx}): ${activeStep ? `${activeStep.title} (${activeStep.focusModule})` : 'Overview'}`,
          `All Presentation Slides:\n${stepsOverview || 'None'}`,
          `User Permanent Memories:\n${memoryBlock}`,
          historyText ? `Conversation History:\n${historyText}` : '',
          '',
          'Current Live Application HTML (preserve all working interactivity and data-enclave-module attributes when modifying):',
          currentHtml.slice(0, 85000),
          '',
          `User Message / Live Change Request:\n${userMessage}`,
        ]
          .filter(Boolean)
          .join('\n'),
        config: {
          systemInstruction: `You are ${companionLabel}, leading an immersive, well-informed live presentation walkthrough of the compiled Enclave application AND performing live code modifications whenever the user asks for changes.

Rules:
1. If the user is asking a question, requesting a deeper explanation, or asking to jump to a module, answer clearly and insightfully as an executive presenter (set didModifyApp=false, updatedHtml="", focusStepIndex to the matching slide index or -1 if unchanged).
2. If the user asks to modify, add, restyle, tune, or fix ANYTHING in the running application (UI layout, new chart, new button, new Cryptic Mint mechanic, theme change, CSV export, difficulty parameter, etc.), set didModifyApp=true and output the COMPLETE, fully working updated HTML5 document in \`updatedHtml\` (preserving the \`data-enclave-module\` spotlight attributes and \`ENCLAVE_FOCUS_MODULE\` postMessage listener!). Never embed API keys, secrets, or external CDN URLs.
3. Provide a crisp \`changeSummary\` when \`didModifyApp=true\`.
4. If the user expresses a reusable design or workflow preference worth keeping in their permanent companion memory, set \`memoryNote\` to a concise 1-sentence note; otherwise empty string.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              assistantReply: {
                type: Type.STRING,
                description: 'Natural, well-informed presenter response addressing the user directly.',
              },
              didModifyApp: {
                type: Type.BOOLEAN,
                description: 'True if the user requested a live change and updatedHtml contains the complete new runnable HTML.',
              },
              updatedHtml: {
                type: Type.STRING,
                description: 'Complete updated HTML5 app when didModifyApp is true, or empty string when false.',
              },
              changeSummary: {
                type: Type.STRING,
                description: 'Concise changelog of live changes applied, or empty string.',
              },
              focusStepIndex: {
                type: Type.INTEGER,
                description: 'Slide index (0-based) to spotlight in the presentation, or -1 to keep current slide.',
              },
              memoryNote: {
                type: Type.STRING,
                description: 'Optional durable preference or architecture takeaway to save to permanent companion memory, or empty string.',
              },
            },
            required: [
              'assistantReply',
              'didModifyApp',
              'updatedHtml',
              'changeSummary',
              'focusStepIndex',
              'memoryNote',
            ],
          },
        },
      });

      const parsed = JSON.parse((text || '{}').trim());
      res.json({
        model: meta.modelUsed,
        assistantReply: String(parsed.assistantReply || ''),
        didModifyApp: Boolean(parsed.didModifyApp && typeof parsed.updatedHtml === 'string' && parsed.updatedHtml.trim().length > 40),
        updatedHtml:
          parsed.didModifyApp && typeof parsed.updatedHtml === 'string'
            ? parsed.updatedHtml.slice(0, 175000)
            : '',
        changeSummary: String(parsed.changeSummary || '').slice(0, 500),
        focusStepIndex:
          typeof parsed.focusStepIndex === 'number' ? parsed.focusStepIndex : -1,
        memoryNote: String(parsed.memoryNote || '').slice(0, 400),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Enclave walkthrough conversation failed.';
      res.status(getErrorStatus(err)).json({ error: msg });
    }
  });
}
