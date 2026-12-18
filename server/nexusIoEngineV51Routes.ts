import crypto from 'crypto';
import zlib from 'zlib';
import type { Express, Request, Response } from 'express';

const MASK32 = 0xffffffff;
const MASK_EVEN = 0x55555555;
const MASK_ODD = 0xaaaaaaaa;

export const CODECS = ['RAW', 'LZ4', 'ZSTD', 'SNAPPY', 'GZIP'] as const;
export type CodecVariant = (typeof CODECS)[number];

function rotl32(val: number, rBits: number): number {
  const u = val >>> 0;
  return (((u << rBits) | (u >>> (32 - rBits))) & MASK32) >>> 0;
}

function rotr32(val: number, rBits: number): number {
  const u = val >>> 0;
  return (((u >>> rBits) | (u << (32 - rBits))) & MASK32) >>> 0;
}

function interlace32(x: number, y: number): [number, number] {
  return [
    (((x & MASK_EVEN) | (y & MASK_ODD)) & MASK32) >>> 0,
    (((y & MASK_EVEN) | (x & MASK_ODD)) & MASK32) >>> 0,
  ];
}

/**
 * TypeScript port of CryptographicARXStateEngine256 from NEXUS V5.1
 */
export class CryptographicArxEngine256 {
  private slices: number[];
  private state: number[];

  constructor(seedHex?: string) {
    const hex =
      seedHex && seedHex.length >= 16
        ? seedHex
        : 'A5A5A5A5F0F0F0F00F0F0F0F55AA55AA123456789ABCDEF0FEDCBA9876543210';
    const seedVal = BigInt(`0x${hex}`);
    this.slices = [];
    for (let i = 0; i < 8; i += 1) {
      this.slices.push(Number((seedVal >> BigInt(32 * i)) & 0xffffffffn) >>> 0);
    }
    const baseIv = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    this.state = baseIv.map((iv, i) => (iv ^ this.slices[i]) >>> 0);
  }

  private computeStepPotential(word: number, step: number): number {
    const density = (((word ^ this.slices[step % 8]) >>> 0) + step) >>> 0;
    return (Math.imul(density, 214013) + 2531011) >>> 0;
  }

  private transformPotentialMatrix(forward = true): void {
    const S = this.state;
    if (forward) {
      for (let i = 0; i < 8; i += 1) {
        const idxNext = (i + 1) % 8;
        if (i % 2 === 0) {
          S[i] = (S[i] + this.computeStepPotential(S[idxNext], i)) >>> 0;
        } else {
          S[i] = (S[i] ^ this.computeStepPotential(S[idxNext], i)) >>> 0;
        }
      }
    } else {
      for (let i = 7; i >= 0; i -= 1) {
        const idxNext = (i + 1) % 8;
        if (i % 2 === 0) {
          S[i] = (S[i] - this.computeStepPotential(S[idxNext], i)) >>> 0;
        } else {
          S[i] = (S[i] ^ this.computeStepPotential(S[idxNext], i)) >>> 0;
        }
      }
    }
    this.state = S;
  }

  public stepForward(inputSignal: number): void {
    const S = this.state;
    S[0] = (S[0] + inputSignal + this.slices[0]) >>> 0;
    S[1] = (S[1] ^ rotl32(S[0], 9)) >>> 0;
    S[2] = (S[2] + S[1]) >>> 0;
    S[3] = (S[3] ^ rotr32(S[2], 13)) >>> 0;

    for (let i = 0; i < 8; i += 2) {
      const [a, b] = interlace32(S[i], S[i + 1]);
      S[i] = a;
      S[i + 1] = b;
    }
    this.state = S;
    this.transformPotentialMatrix(true);
  }

  public digest(): string {
    return this.state.map((w) => (w >>> 0).toString(16).padStart(8, '0')).join('');
  }
}

/**
 * Unbounded Bellman Q-Learning Resource Controller
 */
export class DynamicUnboundedResourceController {
  private gamma: number;
  private alpha: number;
  private qMatrix: Map<string, number[]>;

  constructor(gamma = 0.96, alpha = 0.15) {
    this.gamma = gamma;
    this.alpha = alpha;
    this.qMatrix = new Map();
  }

  private quantizeState(state: {
    data_size_bytes: number;
    queue_depth: number;
    compute_ms: number;
    harvested_joules: number;
  }): string {
    const sizeBucket = Math.min(10, Math.floor(Math.log2(Math.max(1, state.data_size_bytes))));
    const queueBackpressure = Math.min(5, Math.floor(state.queue_depth / 2));
    const nodeThermalLoad = Math.min(4, Math.floor(state.compute_ms / 15));
    const harvestedPower = Math.min(3, Math.floor(state.harvested_joules * 20));
    return `${sizeBucket}:${queueBackpressure}:${nodeThermalLoad}:${harvestedPower}`;
  }

  public fetchQRow(keyStr: string): number[] {
    let row = this.qMatrix.get(keyStr);
    if (!row) {
      row = [15.0, 5.0, 3.0, 6.0, 8.0];
      this.qMatrix.set(keyStr, row);
    }
    return row;
  }

  public selectAction(state: {
    data_size_bytes: number;
    queue_depth: number;
    compute_ms: number;
    harvested_joules: number;
  }): CodecVariant {
    const keyStr = this.quantizeState(state);
    const row = this.fetchQRow(keyStr);
    let minIdx = 0;
    let minVal = row[0];
    for (let i = 1; i < row.length; i += 1) {
      if (row[i] < minVal) {
        minVal = row[i];
        minIdx = i;
      }
    }
    return CODECS[minIdx];
  }

  public updatePolicy(
    state: { data_size_bytes: number; queue_depth: number; compute_ms: number; harvested_joules: number },
    action: CodecVariant,
    nextState: { data_size_bytes: number; queue_depth: number; compute_ms: number; harvested_joules: number },
    actualCost: number
  ): void {
    const stateKey = this.quantizeState(state);
    const nextKey = this.quantizeState(nextState);
    const codecIdx = CODECS.indexOf(action);
    const currentRow = this.fetchQRow(stateKey);
    const nextRow = this.fetchQRow(nextKey);
    const futureMinQ = Math.min(...nextRow);
    currentRow[codecIdx] +=
      this.alpha * (actualCost + this.gamma * futureMinQ - currentRow[codecIdx]);
  }
}

export interface PipelineStageLog {
  stage: number;
  action: string;
  codec?: string;
  strategy?: string;
  latency_ms: number;
  block_hash: string;
}

export interface NexusIoEngineV51Result {
  system: 'NEXUS_ENTERPRISE_IO_ENGINE';
  version: '5.1';
  blueprint: string;
  original_bytes: number;
  final_bytes: number;
  execution_log: PipelineStageLog[];
  status: 'PROCESSED' | 'PIPELINE_FAULT' | 'SYSTEM_ERROR';
  executed_at: string;
}

export function executeNexusIoEngineV51(blueprint: string, payloadText?: string): NexusIoEngineV51Result {
  const text = payloadText && payloadText.length > 0 ? payloadText : 'Multiruntime Pipeline Payload V5.1';
  const payloadBuf = Buffer.from(text, 'utf8');
  const tokens = blueprint
    .split(/\||;/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  const controller = new DynamicUnboundedResourceController();
  const sharedState = { data_size_bytes: payloadBuf.byteLength, queue_depth: 0, compute_ms: 5, harvested_joules: 0.5 };
  const executionLog: PipelineStageLog[] = [];
  const arx = new CryptographicArxEngine256();
  let currentData: Buffer = Buffer.from(payloadBuf);

  for (let idx = 0; idx < tokens.length; idx += 1) {
    const token = tokens[idx];
    const tStart = performance.now();

    if (token.startsWith('Pip') || token.startsWith('pipethru') || token.includes('adaptive')) {
      const selectedCodec = controller.selectAction(sharedState);
      let transformed: Buffer;
      if (selectedCodec === 'RAW') transformed = Buffer.from(currentData);
      else if (selectedCodec === 'GZIP' || selectedCodec === 'ZSTD') {
        transformed = zlib.deflateSync(Buffer.from(currentData), { level: 3 });
      } else {
        transformed = zlib.deflateSync(Buffer.from(currentData), { level: 1 });
      }
      const tElapsed = Math.max(0.1, performance.now() - tStart);
      const simJoules = tElapsed * 0.05 + transformed.byteLength * 0.001;
      const costScore = tElapsed * 0.7 + simJoules * 0.3;

      const nextState = {
        data_size_bytes: transformed.byteLength,
        queue_depth: Math.max(0, sharedState.queue_depth),
        compute_ms: Math.max(1, Math.floor(tElapsed)),
        harvested_joules: Math.max(0.01, Number((0.9 - simJoules).toFixed(4))),
      };
      controller.updatePolicy(sharedState, selectedCodec, nextState, costScore);
      Object.assign(sharedState, nextState);
      arx.stepForward(transformed.byteLength + idx);
      currentData = transformed;

      executionLog.push({
        stage: idx,
        action: 'Pip',
        codec: selectedCodec,
        latency_ms: Number(tElapsed.toFixed(4)),
        block_hash: arx.digest().slice(0, 16),
      });
    } else if (token.startsWith('Bun')) {
      const view = Buffer.from(currentData);
      for (let i = 0; i < view.length; i += 1) {
        if (i % 16 === 0) view[i] ^= 0x5a;
      }
      const tElapsed = Math.max(0.1, performance.now() - tStart);
      arx.stepForward(view.byteLength + 2);
      currentData = view;

      executionLog.push({
        stage: idx,
        action: 'Bun',
        strategy: 'Buffer_Normalization_Mask',
        latency_ms: Number(tElapsed.toFixed(4)),
        block_hash: arx.digest().slice(0, 16),
      });
    } else if (token.startsWith('Uv')) {
      const header = Buffer.from(`[UV_MESH_ALIGN_v5.1_LEN_${currentData.byteLength}]`, 'utf8');
      const transformed = Buffer.concat([header, currentData]);
      const tElapsed = Math.max(0.1, performance.now() - tStart);
      arx.stepForward(transformed.byteLength + 7);
      currentData = transformed;

      executionLog.push({
        stage: idx,
        action: 'Uv',
        strategy: 'Vector_Header_Chunk_Allocation',
        latency_ms: Number(tElapsed.toFixed(4)),
        block_hash: arx.digest().slice(0, 16),
      });
    } else if (token.startsWith('redirect')) {
      const tElapsed = Math.max(0.1, performance.now() - tStart);
      executionLog.push({
        stage: idx,
        action: 'redirect',
        strategy: token,
        latency_ms: Number(tElapsed.toFixed(4)),
        block_hash: arx.digest().slice(0, 16),
      });
    } else {
      throw new Error(`Invalid structural instruction parameter symbol: ${token}`);
    }
  }

  return {
    system: 'NEXUS_ENTERPRISE_IO_ENGINE',
    version: '5.1',
    blueprint,
    original_bytes: payloadBuf.byteLength,
    final_bytes: currentData.byteLength,
    execution_log: executionLog,
    status: 'PROCESSED',
    executed_at: new Date().toISOString(),
  };
}

export function registerNexusIoEngineV51Routes(app: Express): void {
  app.post('/api/htos/ioengine-v51', (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as { blueprint?: string; payloadText?: string };
      const blueprint = body.blueprint || 'Uv | Bun | Pip';
      const result = executeNexusIoEngineV51(blueprint, body.payloadText);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        status: 'PIPELINE_FAULT',
        error: err instanceof Error ? err.message : 'NEXUS I/O Engine V5.1 execution failed.',
      });
    }
  });
}
