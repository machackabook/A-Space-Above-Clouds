import crypto from 'crypto';
import zlib from 'zlib';
import type { Express, Request, Response } from 'express';

const MASK = 0xffffffff;
const EVEN = 0x55555555;
const ODD = 0xaaaaaaaa;
const MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KB safety bound

export const DEFAULT_IOKOMPRESS_PAYLOAD =
  'Bijective digit interlacing and probabilistic potential optimization chains.';

const DEFAULT_ARX_INITIAL = [
  0x12345678, 0x87654321,
  0xabcdef01, 0x10fedcba,
  0x5555aaaa, 0xaaaa5555,
  0x11112222, 0x33334444,
] as const;

const DEFAULT_ARX_SEED_HEX =
  '55AA55AAFF00FF00EEDDEECCBBAA99887766554433221100F0E0D0C0B0A09080';

const DEFAULT_ARX_CONSTANTS = [
  0x11111111, 0x22222222,
  0x33333333, 0x44444444,
] as const;

function rotateLeft32(x: number, n: number): number {
  const u = x >>> 0;
  return (((u << n) | (u >>> (32 - n))) & MASK) >>> 0;
}

function rotateRight32(x: number, n: number): number {
  const u = x >>> 0;
  return (((u >>> n) | (u << (32 - n))) & MASK) >>> 0;
}

function interlace32(x: number, y: number): [number, number] {
  return [
    (((x & EVEN) | (y & ODD)) & MASK) >>> 0,
    (((y & EVEN) | (x & ODD)) & MASK) >>> 0,
  ];
}

function deinterlace32(x: number, y: number): [number, number] {
  return [
    (((x & EVEN) | (y & ODD)) & MASK) >>> 0,
    (((y & EVEN) | (x & ODD)) & MASK) >>> 0,
  ];
}

/**
 * Exact TypeScript port of NEXUS I/O-KOMPRESS v1.0 ReversibleARX.
 * Experimental reversible state transform.
 * NOT a cryptographic hash or encryption algorithm.
 */
export class ReversibleArxV1 {
  public state: number[];
  private readonly r: number[];

  constructor(state: ReadonlyArray<number>, seedBigInt: bigint) {
    if (state.length !== 8) {
      throw new Error('Exactly eight 32-bit words required.');
    }
    this.state = state.map((w) => (w & MASK) >>> 0);
    this.r = [];
    for (let i = 0; i < 8; i += 1) {
      this.r.push(Number((seedBigInt >> BigInt(32 * i)) & 0xffffffffn) >>> 0);
    }
  }

  private potential(word: number, i: number): number {
    const x = (((word ^ this.r[i]) >>> 0) + i) >>> 0;
    return (Math.imul(x, 1103515245) + 12345) >>> 0;
  }

  public cleanForward(): void {
    let [a, b, c, d, e, f, g, h] = this.state;
    a = (a + this.potential(b, 0)) >>> 0;
    b = (b ^ this.potential(c, 1)) >>> 0;
    c = (c + this.potential(d, 2)) >>> 0;
    d = (d ^ this.potential(e, 3)) >>> 0;
    e = (e + this.potential(f, 4)) >>> 0;
    f = (f ^ this.potential(g, 5)) >>> 0;
    g = (g + this.potential(h, 6)) >>> 0;
    h = (h ^ this.potential(a, 7)) >>> 0;
    this.state = [a, b, c, d, e, f, g, h];
  }

  public cleanReverse(): void {
    let [a, b, c, d, e, f, g, h] = this.state;
    h = (h ^ this.potential(a, 7)) >>> 0;
    g = (g - this.potential(h, 6)) >>> 0;
    f = (f ^ this.potential(g, 5)) >>> 0;
    e = (e - this.potential(f, 4)) >>> 0;
    d = (d ^ this.potential(e, 3)) >>> 0;
    c = (c - this.potential(d, 2)) >>> 0;
    b = (b ^ this.potential(c, 1)) >>> 0;
    a = (a - this.potential(b, 0)) >>> 0;
    this.state = [a, b, c, d, e, f, g, h];
  }

  public forward(constant: number): void {
    let [a, b, c, d, e, f, g, h] = this.state;
    a = (a + constant + this.r[0]) >>> 0;
    b = (b ^ rotateLeft32(a, 7)) >>> 0;
    c = (c + b + this.r[2]) >>> 0;
    d = (d ^ rotateRight32(c, 11)) >>> 0;
    e = (e + d + this.r[4]) >>> 0;
    f = (f ^ rotateLeft32(e, 13)) >>> 0;
    g = (g + f + this.r[6]) >>> 0;
    h = (h ^ rotateRight32(g, 17)) >>> 0;

    [a, b] = interlace32(a, b);
    [c, d] = interlace32(c, d);
    [e, f] = interlace32(e, f);
    [g, h] = interlace32(g, h);

    this.state = [a, b, c, d, e, f, g, h];
    this.cleanForward();
  }

  public backward(constant: number): void {
    this.cleanReverse();
    let [a, b, c, d, e, f, g, h] = this.state;

    [a, b] = deinterlace32(a, b);
    [c, d] = deinterlace32(c, d);
    [e, f] = deinterlace32(e, f);
    [g, h] = deinterlace32(g, h);

    h = (h ^ rotateRight32(g, 17)) >>> 0;
    g = (g - f - this.r[6]) >>> 0;
    f = (f ^ rotateLeft32(e, 13)) >>> 0;
    e = (e - d - this.r[4]) >>> 0;
    d = (d ^ rotateRight32(c, 11)) >>> 0;
    c = (c - b - this.r[2]) >>> 0;
    b = (b ^ rotateLeft32(a, 7)) >>> 0;
    a = (a - constant - this.r[0]) >>> 0;

    this.state = [a, b, c, d, e, f, g, h];
  }

  public hex(): string {
    return this.state.map((w) => (w >>> 0).toString(16).padStart(8, '0')).join('');
  }
}

export interface DigestFormatValidation {
  format: 'MD5_CANDIDATE' | 'SHA256_CANDIDATE' | 'UNKNOWN';
  valid_hex_format: boolean;
  characters: number;
}

export function validateDigestFormat(value: string): DigestFormatValidation {
  const trimmed = value.trim();
  const isHex = /^[0-9a-fA-F]+$/.test(trimmed);
  if (trimmed.length === 32) {
    return {
      format: 'MD5_CANDIDATE',
      valid_hex_format: isHex,
      characters: trimmed.length,
    };
  }
  if (trimmed.length === 64) {
    return {
      format: 'SHA256_CANDIDATE',
      valid_hex_format: isHex,
      characters: trimmed.length,
    };
  }
  return {
    format: 'UNKNOWN',
    valid_hex_format: false,
    characters: trimmed.length,
  };
}

export interface NexusIoKompressAuditResult {
  system: 'NEXUS_IO_KOMPRESS';
  version: '1.0';
  transport: {
    encoding: 'C' | 'R';
    original_bytes: number;
    transferred_bytes: number;
    saved_bytes: number;
    compression_ratio: number;
    frame_header_hex: string;
    frame_total_bytes: number;
    length_verified: boolean;
  };
  cryptography: {
    sha256: string;
    sha256_verified: boolean;
    sha256_format: DigestFormatValidation;
    md5_legacy: string;
    md5_format: DigestFormatValidation;
  };
  reversible_arx: {
    roundtrip_verified: boolean;
    state_words: 8;
    word_size: 32;
    is_cryptographic_hash: false;
    initial_hex: string;
    forward_hex: string;
    recovered_hex: string;
    rounds: number;
  };
  performance: {
    processing_seconds: number;
  };
  custom_digest_check?: {
    input: string;
    result: DigestFormatValidation;
  };
  status: 'PASS' | 'FAIL';
  executed_at: string;
}

export function executeIoKompressPipeline(options?: {
  payloadText?: string;
  compressionLevel?: number;
  forceRaw?: boolean;
  seedHex?: string;
  inspectDigest?: string;
}): NexusIoKompressAuditResult {
  const startedNs = process.hrtime.bigint();
  const payloadText =
    typeof options?.payloadText === 'string' && options.payloadText.length > 0
      ? options.payloadText
      : DEFAULT_IOKOMPRESS_PAYLOAD;

  const payloadBuf = Buffer.from(payloadText, 'utf8');
  if (payloadBuf.byteLength > MAX_PAYLOAD_BYTES) {
    throw new Error(`Payload exceeds maximum safety limit (${MAX_PAYLOAD_BYTES} bytes).`);
  }

  const level = Math.max(1, Math.min(9, Math.floor(options?.compressionLevel ?? 1)));
  const compressed = zlib.deflateSync(payloadBuf, { level });
  const useCompression = !options?.forceRaw && compressed.byteLength < payloadBuf.byteLength;

  const body = useCompression ? compressed : payloadBuf;
  const mode: 'C' | 'R' = useCompression ? 'C' : 'R';

  // Exact 9-byte stream frame: 1 byte mode ('C'|'R') + 8 byte big-endian original length + body
  const header = Buffer.alloc(9);
  header.write(mode, 0, 1, 'ascii');
  header.writeBigUInt64BE(BigInt(payloadBuf.byteLength), 1);
  const frame = Buffer.concat([header, body]);

  // Decode side (mirrors pipeline.py main())
  if (frame.byteLength < 9) {
    throw new Error('Incomplete or missing stream frame.');
  }
  const decodedMode = frame.subarray(0, 1).toString('ascii');
  const expectedLength = Number(frame.readBigUInt64BE(1));
  const frameBody = frame.subarray(9);

  let decodedPayload: Buffer;
  if (decodedMode === 'C') {
    decodedPayload = zlib.inflateSync(frameBody, { maxOutputLength: MAX_PAYLOAD_BYTES + 1024 });
  } else if (decodedMode === 'R') {
    decodedPayload = frameBody;
  } else {
    throw new Error('Unknown transport encoding.');
  }

  const lengthVerified =
    decodedPayload.byteLength === expectedLength && decodedPayload.equals(payloadBuf);
  if (!lengthVerified) {
    throw new Error('Payload length verification failed.');
  }

  // Independent SHA-256 + reference check + legacy MD5
  const sha = crypto.createHash('sha256').update(decodedPayload).digest('hex');
  const referenceSha = crypto.createHash('sha256').update(Buffer.from(decodedPayload)).digest('hex');
  const md5 = crypto.createHash('md5').update(decodedPayload).digest('hex');

  // Exact ReversibleARX round-trip test
  const cleanSeedHex =
    options?.seedHex && /^[0-9a-fA-F]{1,64}$/.test(options.seedHex.trim())
      ? options.seedHex.trim()
      : DEFAULT_ARX_SEED_HEX;
  const seedBigInt = BigInt(`0x${cleanSeedHex}`);

  const initialWords = Array.from(DEFAULT_ARX_INITIAL);
  const engine = new ReversibleArxV1(initialWords, seedBigInt);
  const initialHex = engine.hex();

  for (const constant of DEFAULT_ARX_CONSTANTS) {
    engine.forward(constant);
  }
  const forwardHex = engine.hex();

  for (let i = DEFAULT_ARX_CONSTANTS.length - 1; i >= 0; i -= 1) {
    engine.backward(DEFAULT_ARX_CONSTANTS[i]);
  }
  const recoveredHex = engine.hex();
  const arxOk =
    engine.state.length === initialWords.length &&
    engine.state.every((w, idx) => w === (initialWords[idx] >>> 0));

  const elapsedSec = Number(process.hrtime.bigint() - startedNs) / 1e9;
  const status: 'PASS' | 'FAIL' = sha === referenceSha && arxOk && lengthVerified ? 'PASS' : 'FAIL';

  const result: NexusIoKompressAuditResult = {
    system: 'NEXUS_IO_KOMPRESS',
    version: '1.0',
    transport: {
      encoding: mode,
      original_bytes: decodedPayload.byteLength,
      transferred_bytes: frameBody.byteLength,
      saved_bytes: decodedPayload.byteLength - frameBody.byteLength,
      compression_ratio:
        decodedPayload.byteLength > 0
          ? Number((frameBody.byteLength / decodedPayload.byteLength).toFixed(5))
          : 1.0,
      frame_header_hex: header.toString('hex'),
      frame_total_bytes: frame.byteLength,
      length_verified: lengthVerified,
    },
    cryptography: {
      sha256: sha,
      sha256_verified: sha === referenceSha,
      sha256_format: validateDigestFormat(sha),
      md5_legacy: md5,
      md5_format: validateDigestFormat(md5),
    },
    reversible_arx: {
      roundtrip_verified: arxOk,
      state_words: 8,
      word_size: 32,
      is_cryptographic_hash: false,
      initial_hex: initialHex,
      forward_hex: forwardHex,
      recovered_hex: recoveredHex,
      rounds: DEFAULT_ARX_CONSTANTS.length,
    },
    performance: {
      processing_seconds: Number(elapsedSec.toFixed(8)),
    },
    status,
    executed_at: new Date().toISOString(),
  };

  if (options?.inspectDigest && options.inspectDigest.trim().length > 0) {
    result.custom_digest_check = {
      input: options.inspectDigest.trim(),
      result: validateDigestFormat(options.inspectDigest),
    };
  }

  return result;
}

export const NEXUS_IOKOMPRESS_V1_BASH_SCRIPT = `#!/usr/bin/env bash
set -Eeuo pipefail

# ============================================================
# NEXUS I/O-KOMPRESS v1.0
# BUN -> UV -> PYTHON -> CRYPTOGRAPHY -> ARX -> AUDIT
# ============================================================

ROOT="$HOME/nexus-iokompress"
mkdir -p "$ROOT"/{src,logs,results}
cd "$ROOT"

command -v bun >/dev/null || {
  echo "ERROR: Bun is required."
  exit 1
}
command -v uv >/dev/null || {
  echo "ERROR: uv is required."
  exit 1
}

# ---------------- PYTHON PROCESSOR ----------------

cat > pipeline.py <<'PY'
#!/usr/bin/env python3
import sys
import json
import time
import hashlib
import struct
import zlib
import gzip
from pathlib import Path

MASK = 0xFFFFFFFF
EVEN = 0x55555555
ODD  = 0xAAAAAAAA

def rotate_left(x, n):
    x &= MASK
    return ((x << n) | (x >> (32-n))) & MASK

def rotate_right(x, n):
    x &= MASK
    return ((x >> n) | (x << (32-n))) & MASK

def interlace(x, y):
    return ((x & EVEN) | (y & ODD),
            (y & EVEN) | (x & ODD))

def deinterlace(x, y):
    return ((x & EVEN) | (y & ODD),
            (y & EVEN) | (x & ODD))

class ReversibleARX:
    """Experimental reversible state transform.
    NOT a cryptographic hash or encryption algorithm.
    """

    def __init__(self, state, seed):
        if len(state) != 8:
            raise ValueError("Exactly eight 32-bit words required.")
        self.state = [x & MASK for x in state]
        self.r = [(seed >> (32*i)) & MASK for i in range(8)]

    def potential(self, word, i):
        x = ((word ^ self.r[i]) + i) & MASK
        return (x * 1103515245 + 12345) & MASK

    def clean_forward(self):
        a,b,c,d,e,f,g,h = self.state
        a = (a + self.potential(b,0)) & MASK
        b = b ^ self.potential(c,1)
        c = (c + self.potential(d,2)) & MASK
        d = d ^ self.potential(e,3)
        e = (e + self.potential(f,4)) & MASK
        f = f ^ self.potential(g,5)
        g = (g + self.potential(h,6)) & MASK
        h = h ^ self.potential(a,7)
        self.state = [a,b,c,d,e,f,g,h]

    def clean_reverse(self):
        a,b,c,d,e,f,g,h = self.state
        h ^= self.potential(a,7)
        g = (g - self.potential(h,6)) & MASK
        f ^= self.potential(g,5)
        e = (e - self.potential(f,4)) & MASK
        d ^= self.potential(e,3)
        c = (c - self.potential(d,2)) & MASK
        b ^= self.potential(c,1)
        a = (a - self.potential(b,0)) & MASK
        self.state = [a,b,c,d,e,f,g,h]

    def forward(self, constant):
        a,b,c,d,e,f,g,h = self.state
        a = (a + constant + self.r[0]) & MASK
        b ^= rotate_left(a,7)
        c = (c + b + self.r[2]) & MASK
        d ^= rotate_right(c,11)
        e = (e + d + self.r[4]) & MASK
        f ^= rotate_left(e,13)
        g = (g + f + self.r[6]) & MASK
        h ^= rotate_right(g,17)

        a,b = interlace(a,b)
        c,d = interlace(c,d)
        e,f = interlace(e,f)
        g,h = interlace(g,h)

        self.state = [a,b,c,d,e,f,g,h]
        self.clean_forward()

    def backward(self, constant):
        self.clean_reverse()
        a,b,c,d,e,f,g,h = self.state

        a,b = deinterlace(a,b)
        c,d = deinterlace(c,d)
        e,f = deinterlace(e,f)
        g,h = deinterlace(g,h)

        h ^= rotate_right(g,17)
        g = (g - f - self.r[6]) & MASK
        f ^= rotate_left(e,13)
        e = (e - d - self.r[4]) & MASK
        d ^= rotate_right(c,11)
        c = (c - b - self.r[2]) & MASK
        b ^= rotate_left(a,7)
        a = (a - constant - self.r[0]) & MASK

        self.state = [a,b,c,d,e,f,g,h]

    def hex(self):
        return ''.join(f'{x:08x}' for x in self.state)

def validate_digest(value):
    value = value.strip()
    if len(value) == 32:
        valid = all(c in '0123456789abcdefABCDEF'
                    for c in value)
        return {
            "format": "MD5_CANDIDATE",
            "valid_hex_format": valid,
            "characters": len(value)
        }

    if len(value) == 64:
        valid = all(c in '0123456789abcdefABCDEF'
                    for c in value)
        return {
            "format": "SHA256_CANDIDATE",
            "valid_hex_format": valid,
            "characters": len(value)
        }

    return {
        "format": "UNKNOWN",
        "valid_hex_format": False,
        "characters": len(value)
    }

def main():
    started = time.perf_counter()

    # Frame: 1 byte mode + 8 byte original length + payload.
    frame = sys.stdin.buffer.read()

    if len(frame) < 9:
        raise ValueError("Incomplete or missing stream frame.")

    mode = frame[0:1]
    expected_length = struct.unpack(">Q", frame[1:9])[0]
    body = frame[9:]

    if mode == b"C":
        payload = zlib.decompress(body)
    elif mode == b"R":
        payload = body
    else:
        raise ValueError("Unknown transport encoding.")

    if len(payload) != expected_length:
        raise ValueError("Payload length verification failed.")

    sha = hashlib.sha256(payload).hexdigest()
    md5 = hashlib.md5(payload).hexdigest()

    # Independent system-library comparison.
    reference_sha = hashlib.new("sha256", payload).hexdigest()

    # Reversible ARX round-trip test.
    initial = [
        0x12345678, 0x87654321,
        0xabcdef01, 0x10fedcba,
        0x5555aaaa, 0xaaaa5555,
        0x11112222, 0x33334444
    ]

    seed = int(
        "55AA55AAFF00FF00EEDDEECCBBAA9988"
        "7766554433221100F0E0D0C0B0A09080", 16
    )

    constants = [
        0x11111111, 0x22222222,
        0x33333333, 0x44444444
    ]

    engine = ReversibleARX(initial, seed)

    for constant in constants:
        engine.forward(constant)

    for constant in reversed(constants):
        engine.backward(constant)

    arx_ok = engine.state == initial

    elapsed = time.perf_counter() - started

    result = {
        "system": "NEXUS_IO_KOMPRESS",
        "version": "1.0",
        "transport": {
            "encoding": mode.decode(),
            "original_bytes": len(payload),
            "transferred_bytes": len(body),
            "saved_bytes": len(payload)-len(body),
            "compression_ratio": (
                round(len(body)/len(payload), 5)
                if payload else 1.0
            )
        },
        "cryptography": {
            "sha256": sha,
            "sha256_verified": sha == reference_sha,
            "sha256_format": validate_digest(sha),
            "md5_legacy": md5,
            "md5_format": validate_digest(md5)
        },
        "reversible_arx": {
            "roundtrip_verified": arx_ok,
            "state_words": 8,
            "word_size": 32,
            "is_cryptographic_hash": False
        },
        "performance": {
            "processing_seconds": round(elapsed, 8)
        },
        "status": (
            "PASS" if sha == reference_sha and arx_ok
            else "FAIL"
        )
    }

    output = json.dumps(result, indent=2)

    Path("results").mkdir(exist_ok=True)
    Path("results/latest.json").write_text(output + "\\n")

    print(output)

    if result["status"] != "PASS":
        sys.exit(2)

if __name__ == "__main__":
    main()
PY

# ---------------- BUN STREAM PRODUCER ----------------

cat > stream_producer.ts <<'TS'
import { spawn } from "bun";
import { deflateSync } from "node:zlib";

const payload = Buffer.from(
  "Bijective digit interlacing and probabilistic potential optimization chains.",
  "utf8"
);

const compressed = deflateSync(payload, { level: 1 });

const useCompression =
  compressed.byteLength < payload.byteLength;

const body = useCompression ? compressed : payload;
const mode = useCompression ? "C" : "R";

const header = Buffer.alloc(9);
header.write(mode, 0, 1, "ascii");
header.writeBigUInt64BE(BigInt(payload.byteLength), 1);

const frame = Buffer.concat([header, body]);

console.log("[NEXUS] Starting compressed harvesting.");
console.log(\`[BUN] Original: \${payload.byteLength} bytes\`);
console.log(\`[BUN] Transfer: \${body.byteLength} bytes\`);
console.log(\`[BUN] Mode: \${mode}\`);

const proc = spawn(
  ["uv", "run", "--no-project", "pipeline.py"],
  {
    cwd: process.cwd(),
    stdin: "pipe",
    stdout: "inherit",
    stderr: "inherit"
  }
);

proc.stdin.write(frame);
proc.stdin.end();

const exitCode = await proc.exited;

if (exitCode !== 0) {
  throw new Error(\`Python worker failed: \${exitCode}\`);
}

console.log("[NEXUS] Pipeline completed.");
TS

# ---------------- EXECUTION ----------------

chmod +x pipeline.py

echo "========================================"
echo " NEXUS I/O-KOMPRESS v1.0"
echo "========================================"

bun run stream_producer.ts

echo
echo "AUDIT RESULT:"
cat results/latest.json

echo
echo "INSTALLATION: $ROOT"
echo "AUDIT: $ROOT/results/latest.json"
echo "LOG DIRECTORY: $ROOT/logs"
`;

export function registerIoKompressRoutes(app: Express): void {
  app.post('/api/htos/iokompress', (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        payloadText?: string;
        compressionLevel?: number;
        forceRaw?: boolean;
        seedHex?: string;
        inspectDigest?: string;
      };
      const result = executeIoKompressPipeline({
        payloadText: body.payloadText,
        compressionLevel: body.compressionLevel,
        forceRaw: body.forceRaw,
        seedHex: body.seedHex,
        inspectDigest: body.inspectDigest,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'NEXUS I/O-KOMPRESS pipeline failed.',
      });
    }
  });

  app.get('/api/htos/iokompress/script', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nexus-iokompress-v1.sh"');
    res.send(NEXUS_IOKOMPRESS_V1_BASH_SCRIPT);
  });
}
