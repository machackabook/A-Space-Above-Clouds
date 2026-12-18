import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { verifyFirebaseOperator } from './geminiSingularityRoutes.ts';
import { geminiKeyPool } from './keyPoolManager.ts';
import { callGeminiResilient, PRIMARY_GEMINI_MODEL } from './resilientRouter.ts';

interface PhoneOtpChallenge {
  uid: string;
  phoneE164: string;
  phoneMasked: string;
  phoneHash: string;
  salt: string;
  codeHashHex: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
}

interface DatapoolExclusionInternal {
  id: string;
  label: string;
  category: 'founder_6d' | 'gvoice_voip' | 'ssn_protected' | 'custom_numeral';
  masked: string;
  hmacPrefix: string;
  regexes: RegExp[];
  purgedHits: number;
  addedAt: string;
}

interface User3faState {
  uid: string;
  phoneVerified: boolean;
  phoneMasked: string | null;
  phoneHash: string | null;
  phoneVerifiedAt: string | null;
  voiceEnrolled: boolean;
  voiceVector: number[] | null;
  voiceprintHash: string | null;
  voiceVerifiedAt: string | null;
  lastVoiceMatchScore: number | null;
  assuranceIssuedAt: string | null;
  omniKeyBound: boolean;
  omniKeyBindingFingerprint: string | null;
  primarySixDigitNumber: string;
  googleVoiceNumber: string | null;
  exclusions: Map<string, DatapoolExclusionInternal>;
}

const VOICE_VECTOR_DIM = 24;
const VOICE_MATCH_THRESHOLD = 0.84;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RATE_WINDOW_MS = 15 * 60 * 1000;
const OTP_RATE_MAX = 5;

const COMPANION_NUM_RE = /^[1-9][0-9]{5,9}$/;
const SIX_DIGIT_RE = /^[1-9][0-9]{5}$/;

// Ephemeral in-memory HMAC signing secret fallback if SESSION_SECRET env var is unset
const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32);

function getSigningSecret(): Buffer {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return EPHEMERAL_SIGNING_SECRET;
}

function deriveCompanionNumber(uid: string): string {
  const digest = crypto.createHash('sha256').update(`gaia-companion-7d:${uid}`).digest();
  const num = digest.readUInt32BE(0);
  const value = 1000000 + (num % 9000000);
  return String(value);
}

function normalizePhoneE164(raw: string): string | null {
  const cleaned = raw.replace(/[\s().-]+/g, '').trim();
  const withPlus = cleaned.startsWith('+')
    ? cleaned
    : cleaned.length === 10 && /^[2-9]/.test(cleaned)
      ? `+1${cleaned}`
      : `+${cleaned}`;
  if (!/^\+[1-9][0-9]{7,14}$/.test(withPlus)) return null;
  return withPlus;
}

function maskPhoneNumber(e164: string): string {
  const last4 = e164.slice(-4);
  const countryPrefix = e164.length > 10 ? e164.slice(0, e164.length - 10) : e164.slice(0, 2);
  return `${countryPrefix} ••• ••• ${last4}`;
}

function maskSensitiveDigits(digits: string, category: DatapoolExclusionInternal['category']): string {
  if (category === 'ssn_protected' && digits.length === 9) {
    return `***-**-${digits.slice(-4)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ***-${digits.slice(-4)}`;
  }
  if (digits.length === 7) {
    return `***-${digits.slice(-4)}`;
  }
  if (digits.length === 6) {
    return `***-${digits.slice(-3)}`;
  }
  return `***${digits.slice(-3)}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildDigitScrubRegexes(digits: string): RegExp[] {
  const regexes: RegExp[] = [];
  if (digits.length < 4) return regexes;
  // Contiguous digits
  regexes.push(new RegExp(escapeRegExp(digits), 'g'));
  // Separated by optional spaces, dashes, dots, or parens between digit groups
  if (digits.length === 9) {
    // SSN 3-2-4
    const p1 = digits.slice(0, 3);
    const p2 = digits.slice(3, 5);
    const p3 = digits.slice(5);
    regexes.push(new RegExp(`${p1}[\\s.-]*${p2}[\\s.-]*${p3}`, 'g'));
  } else if (digits.length === 10) {
    // US phone 3-3-4 + 7-digit local subscriber
    const a = digits.slice(0, 3);
    const b = digits.slice(3, 6);
    const c = digits.slice(6);
    regexes.push(new RegExp(`(?:\\+?1[\\s.-]*)?\\(?${a}\\)?[\\s.-]*${b}[\\s.-]*${c}`, 'g'));
    regexes.push(new RegExp(`${b}[\\s.-]*${c}`, 'g'));
  } else if (digits.length === 7) {
    const a = digits.slice(0, 3);
    const b = digits.slice(3);
    regexes.push(new RegExp(`${a}[\\s.-]*${b}`, 'g'));
  } else if (digits.length === 6) {
    const a = digits.slice(0, 3);
    const b = digits.slice(3);
    regexes.push(new RegExp(`${a}[\\s.-]*${b}`, 'g'));
  }
  return regexes;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hashOtp(salt: string, code: string): string {
  return crypto.createHmac('sha256', salt).update(code).digest('hex');
}

function sanitizeVoiceVector(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== VOICE_VECTOR_DIM) return null;
  const nums: number[] = [];
  let sumSq = 0;
  for (const item of raw) {
    if (typeof item !== 'number' || !Number.isFinite(item)) return null;
    const clamped = Math.max(-10, Math.min(10, item));
    nums.push(clamped);
    sumSq += clamped * clamped;
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-5) return null;
  return nums.map((v) => Number((v / norm).toFixed(5)));
}

function computeVoiceSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  let sqDiff = 0;
  for (let i = 0; i < VOICE_VECTOR_DIM; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
    sqDiff += (va - vb) * (va - vb);
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 0) return 0;
  const cosine = Math.max(0, Math.min(1, dot / denom));
  const distPenalty = Math.max(0, 1 - Math.sqrt(sqDiff) * 0.18);
  return Number((cosine * 0.85 + distPenalty * 0.15).toFixed(4));
}

function signAssuranceToken(payload: {
  uid: string;
  companionNumber: string;
  factors: number;
  issuedAt: string;
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function registerIdentity3faRoutes(
  app: Express,
  getGeminiClient: () => GoogleGenAI,
  rootDir: string
): void {
  const otpChallenges = new Map<string, PhoneOtpChallenge>();
  const otpRateBuckets = new Map<string, number[]>();
  const userStates = new Map<string, User3faState>();

  function getOrCreate3faState(uid: string): User3faState {
    let st = userStates.get(uid);
    if (!st) {
      st = {
        uid,
        phoneVerified: false,
        phoneMasked: null,
        phoneHash: null,
        phoneVerifiedAt: null,
        voiceEnrolled: false,
        voiceVector: null,
        voiceprintHash: null,
        voiceVerifiedAt: null,
        lastVoiceMatchScore: null,
        assuranceIssuedAt: null,
        omniKeyBound: false,
        omniKeyBindingFingerprint: null,
        primarySixDigitNumber: '137222',
        googleVoiceNumber: '+15013969063',
        exclusions: new Map<string, DatapoolExclusionInternal>(),
      };
      userStates.set(uid, st);
    }
    return st;
  }

  function hasTwilioConfig(): boolean {
    return Boolean(
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
        process.env.TWILIO_AUTH_TOKEN?.trim() &&
        process.env.TWILIO_FROM_NUMBER?.trim()
    );
  }

  function scrubTextWithUserExclusions(
    uid: string,
    text: string
  ): { scrubbed: string; removedCount: number } {
    const st = userStates.get(uid);
    let output = text;
    let removedCount = 0;

    // Always scrub standard dashed/spaced SSN patterns from datapool text
    output = output.replace(/\b\d{3}([- ])\d{2}\1\d{4}\b/g, () => {
      removedCount += 1;
      return '[PURGED_DATAPOOL_SSN]';
    });

    if (st) {
      for (const entry of st.exclusions.values()) {
        for (const re of entry.regexes) {
          re.lastIndex = 0;
          output = output.replace(re, () => {
            removedCount += 1;
            entry.purgedHits += 1;
            return `[PURGED_${entry.category.toUpperCase()}]`;
          });
        }
      }
    }
    return { scrubbed: output, removedCount };
  }

  function registerExclusionForUser(
    st: User3faState,
    params: {
      rawValue: string;
      label: string;
      category: DatapoolExclusionInternal['category'];
    }
  ): {
    id: string;
    label: string;
    category: DatapoolExclusionInternal['category'];
    masked: string;
    hmacPrefix: string;
    purgedHits: number;
    addedAt: string;
  } | null {
    const digits = params.rawValue.replace(/[^0-9]/g, '');
    if (digits.length < 4 || digits.length > 16) return null;

    const fullHmac = crypto
      .createHmac('sha256', getSigningSecret())
      .update(`${st.uid}:datapool-excl:${params.category}:${digits}`)
      .digest('hex');
    const id = `excl_${fullHmac.slice(0, 12)}`;
    const hmacPrefix = `hmac-sha256:${fullHmac.slice(0, 18)}`;
    const existingEntry = st.exclusions.get(id);
    const entry: DatapoolExclusionInternal = {
      id,
      label: params.label.trim().slice(0, 64) || 'Protected Numeral',
      category: params.category,
      masked: maskSensitiveDigits(digits, params.category),
      hmacPrefix,
      regexes: buildDigitScrubRegexes(digits),
      purgedHits: existingEntry?.purgedHits ?? 0,
      addedAt: existingEntry?.addedAt ?? new Date().toISOString(),
    };
    st.exclusions.set(id, entry);
    return {
      id: entry.id,
      label: entry.label,
      category: entry.category,
      masked: entry.masked,
      hmacPrefix: entry.hmacPrefix,
      purgedHits: entry.purgedHits,
      addedAt: entry.addedAt,
    };
  }

  function serializePublicExclusions(st: User3faState) {
    return Array.from(st.exclusions.values()).map((e) => ({
      id: e.id,
      label: e.label,
      category: e.category,
      masked: e.masked,
      hmacPrefix: e.hmacPrefix,
      purgedHits: e.purgedHits,
      addedAt: e.addedAt,
    }));
  }

  // ── 1. Get 3FA session status + OmniKey & VoIP readiness ──
  app.get('/api/auth/3fa/status', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    const st = getOrCreate3faState(operator.uid);
    const suggestedCompanionNumber = deriveCompanionNumber(operator.uid);
    const factorsCompleted =
      1 + (st.phoneVerified ? 1 : 0) + (st.voiceEnrolled && st.voiceVerifiedAt ? 1 : 0);
    const keyPool = geminiKeyPool.getStatusSnapshot();

    res.json({
      uid: operator.uid,
      email: operator.email,
      suggestedCompanionNumber,
      smsProviderConfigured: hasTwilioConfig(),
      factor1Verified: true,
      factor2PhoneVerified: st.phoneVerified,
      phoneMasked: st.phoneMasked,
      phoneVerifiedAt: st.phoneVerifiedAt,
      factor3VoiceEnrolled: st.voiceEnrolled,
      factor3VoiceVerified: Boolean(st.voiceVerifiedAt),
      voiceprintHash: st.voiceprintHash,
      lastVoiceMatchScore: st.lastVoiceMatchScore,
      voiceVerifiedAt: st.voiceVerifiedAt,
      factorsCompleted,
      threshold: VOICE_MATCH_THRESHOLD,
      omniKeyBound: st.omniKeyBound,
      omniKeyBindingFingerprint: st.omniKeyBindingFingerprint,
      keyPoolSlotsConfigured: keyPool.configuredSlots,
      keyPoolActiveSlotId: keyPool.activeSlotId,
      datapoolExclusions: serializePublicExclusions(st),
    });
  });

  // ── 2. Factor 2: Send Phone Verification 6-digit OTP ──
  app.post('/api/auth/3fa/phone/send-code', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    const rawPhone = String((req.body as { phoneNumber?: string })?.phoneNumber || '').trim();
    const e164 = normalizePhoneE164(rawPhone);
    if (!e164) {
      res.status(400).json({
        error: 'Enter a valid phone number (e.g., +15013969063 or 5013969063).',
      });
      return;
    }

    const now = Date.now();
    const bucket = (otpRateBuckets.get(operator.uid) || []).filter(
      (ts) => now - ts < OTP_RATE_WINDOW_MS
    );
    if (bucket.length >= OTP_RATE_MAX) {
      res.status(429).json({
        error: 'Too many verification code requests. Please wait a few minutes and try again.',
      });
      return;
    }
    bucket.push(now);
    otpRateBuckets.set(operator.uid, bucket);

    const code = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const codeHashHex = hashOtp(salt, code);
    const phoneMasked = maskPhoneNumber(e164);
    const phoneHash = crypto
      .createHmac('sha256', getSigningSecret())
      .update(`${operator.uid}:${e164}`)
      .digest('hex');

    otpChallenges.set(operator.uid, {
      uid: operator.uid,
      phoneE164: e164,
      phoneMasked,
      phoneHash,
      salt,
      codeHashHex,
      createdAt: now,
      expiresAt: now + OTP_TTL_MS,
      attempts: 0,
    });

    if (hasTwilioConfig()) {
      try {
        const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
        const authToken = process.env.TWILIO_AUTH_TOKEN!.trim();
        const fromNumber = process.env.TWILIO_FROM_NUMBER!.trim();
        const params = new URLSearchParams({
          To: e164,
          From: fromNumber,
          Body: `Your Nexus Enclave 3FA verification code is ${code}. Expires in 5 minutes.`,
        });
        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString('base64')}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
          }
        );
        if (!resp.ok) {
          throw new Error(`SMS gateway responded with HTTP ${resp.status}`);
        }
        res.json({
          ok: true,
          deliveryMode: 'sms_gateway',
          phoneMasked,
          expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
          message: `Verification code sent via SMS to ${phoneMasked}.`,
        });
        return;
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error
              ? `SMS delivery failed: ${err.message}`
              : 'SMS delivery failed.',
        });
        return;
      }
    }

    res.json({
      ok: true,
      deliveryMode: 'enclave_preview',
      phoneMasked,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      previewCode: code,
      message: `SMS gateway not configured in server secrets; generated authenticated Enclave verification code for ${phoneMasked}.`,
    });
  });

  // ── 3. Factor 2: Verify 6-digit OTP ──
  app.post('/api/auth/3fa/phone/verify-code', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    const code = String((req.body as { code?: string })?.code || '').trim();
    if (!/^[0-9]{6}$/.test(code)) {
      res.status(400).json({ error: 'Enter the 6-digit verification code.' });
      return;
    }

    const challenge = otpChallenges.get(operator.uid);
    if (!challenge) {
      res.status(400).json({ error: 'No active phone verification code. Request a new code first.' });
      return;
    }

    if (Date.now() > challenge.expiresAt) {
      otpChallenges.delete(operator.uid);
      res.status(400).json({ error: 'Verification code expired. Request a fresh code.' });
      return;
    }

    challenge.attempts += 1;
    if (challenge.attempts > OTP_MAX_ATTEMPTS) {
      otpChallenges.delete(operator.uid);
      res.status(429).json({ error: 'Too many invalid attempts. Request a new verification code.' });
      return;
    }

    const candidateHex = hashOtp(challenge.salt, code);
    const aBuf = Buffer.from(candidateHex, 'hex');
    const bBuf = Buffer.from(challenge.codeHashHex, 'hex');
    const matched = aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);

    if (!matched) {
      res.status(400).json({
        error: `Invalid code (${OTP_MAX_ATTEMPTS - challenge.attempts} attempt(s) remaining).`,
      });
      return;
    }

    otpChallenges.delete(operator.uid);
    const nowIso = new Date().toISOString();
    const st = getOrCreate3faState(operator.uid);
    st.phoneVerified = true;
    st.phoneMasked = challenge.phoneMasked;
    st.phoneHash = challenge.phoneHash;
    st.phoneVerifiedAt = nowIso;

    res.json({
      ok: true,
      phoneVerified: true,
      phoneMasked: challenge.phoneMasked,
      phoneHash: challenge.phoneHash,
      verifiedAt: nowIso,
    });
  });

  // ── 4. Factor 3: Enroll Voice Match Biometric Template ──
  app.post('/api/auth/3fa/voice/enroll', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    const body = req.body as {
      voiceVector?: number[];
      passphraseUsed?: string;
      sampleDurationMs?: number;
    };

    const normalized = sanitizeVoiceVector(body?.voiceVector);
    if (!normalized) {
      res.status(400).json({
        error: 'Valid 24-band acoustic voiceprint vector is required. Speak clearly during capture.',
      });
      return;
    }

    const voiceVectorJson = JSON.stringify(normalized);
    const voiceprintHash = crypto
      .createHmac('sha256', getSigningSecret())
      .update(`${operator.uid}:${voiceVectorJson}`)
      .digest('hex');

    const nowIso = new Date().toISOString();
    const st = getOrCreate3faState(operator.uid);
    st.voiceEnrolled = true;
    st.voiceVector = normalized;
    st.voiceprintHash = voiceprintHash;
    st.voiceVerifiedAt = nowIso;
    st.lastVoiceMatchScore = 1.0;

    res.json({
      ok: true,
      voiceEnrolled: true,
      voiceprintHash,
      voiceVectorJson,
      enrolledAt: nowIso,
      dimensions: VOICE_VECTOR_DIM,
      threshold: VOICE_MATCH_THRESHOLD,
    });
  });

  // ── 5. Factor 3: Verify Live Voice Sample & Issue 3FA Assurance Token ──
  app.post('/api/auth/3fa/voice/verify', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    const body = req.body as {
      probeVector?: number[];
      enrolledVectorJson?: string;
      companionNumber?: string;
      phoneVerifiedClientFlag?: boolean;
    };

    const probe = sanitizeVoiceVector(body?.probeVector);
    if (!probe) {
      res.status(400).json({ error: 'Valid 24-band live voice sample is required.' });
      return;
    }

    const st = getOrCreate3faState(operator.uid);
    let reference = st.voiceVector;

    if (!reference && typeof body?.enrolledVectorJson === 'string') {
      try {
        const parsed = JSON.parse(body.enrolledVectorJson);
        reference = sanitizeVoiceVector(parsed);
        if (reference) {
          st.voiceEnrolled = true;
          st.voiceVector = reference;
        }
      } catch {
        reference = null;
      }
    }

    if (!reference) {
      res.status(400).json({ error: 'Enroll your voice biometric template first.' });
      return;
    }

    const similarityScore = computeVoiceSimilarity(reference, probe);
    const matched = similarityScore >= VOICE_MATCH_THRESHOLD;
    const nowIso = new Date().toISOString();

    st.lastVoiceMatchScore = similarityScore;
    if (matched) {
      st.voiceVerifiedAt = nowIso;
    }

    const companionNumber =
      typeof body?.companionNumber === 'string' && COMPANION_NUM_RE.test(body.companionNumber)
        ? body.companionNumber
        : deriveCompanionNumber(operator.uid);

    const phoneOk = st.phoneVerified || Boolean(body?.phoneVerifiedClientFlag);
    const factorsCompleted = 1 + (phoneOk ? 1 : 0) + (matched ? 1 : 0);

    let assuranceToken: string | null = null;
    if (matched && phoneOk) {
      st.assuranceIssuedAt = nowIso;
      assuranceToken = signAssuranceToken({
        uid: operator.uid,
        companionNumber,
        factors: 3,
        issuedAt: nowIso,
      });
    }

    res.json({
      ok: true,
      matched,
      similarityScore,
      threshold: VOICE_MATCH_THRESHOLD,
      factorsCompleted,
      verifiedAt: matched ? nowIso : null,
      assuranceToken,
    });
  });

  // ── 6. OmniKey Unified API-Key + Numeral Binding (Raw API keys stay strictly on server) ──
  app.post('/api/auth/omnikey/bind', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    const body = req.body as {
      primarySixDigitNumber?: string;
      companionNumber?: string;
      googleVoiceNumber?: string;
      reservedNumeralPools?: string[];
    };

    const sixDigit = String(body?.primarySixDigitNumber || '137222').replace(/[^0-9]/g, '');
    if (!SIX_DIGIT_RE.test(sixDigit)) {
      res.status(400).json({ error: 'Primary 6-digit founder numeral must be exactly 6 digits (cannot start with 0).' });
      return;
    }

    const compNum = String(body?.companionNumber || '5013969063').replace(/[^0-9]/g, '');
    if (!COMPANION_NUM_RE.test(compNum)) {
      res.status(400).json({ error: 'Companion numeral must be 6 to 10 digits (cannot start with 0).' });
      return;
    }

    const gVoiceE164 = normalizePhoneE164(String(body?.googleVoiceNumber || '+15013969063'));
    const keyPool = geminiKeyPool.getStatusSnapshot();
    const activeSlot =
      keyPool.slots.find((s) => s.slotId === keyPool.activeSlotId) ?? keyPool.slots[0] ?? null;
    const poolFingerprint = activeSlot?.fingerprint || 'server-env-pool';

    const bindingDigest = crypto
      .createHmac('sha256', getSigningSecret())
      .update(
        `omnikey-v2:${operator.uid}:${sixDigit}:${compNum}:${gVoiceE164 || ''}:${poolFingerprint}`
      )
      .digest('hex');

    const st = getOrCreate3faState(operator.uid);
    st.omniKeyBound = true;
    st.omniKeyBindingFingerprint = `omni:${bindingDigest.slice(0, 32)}`;
    st.primarySixDigitNumber = sixDigit;
    st.googleVoiceNumber = gVoiceE164;

    // Automatically register the bound 6-digit & Google Voice numerals into the server datapool scrubber
    registerExclusionForUser(st, {
      rawValue: sixDigit,
      label: `Founder 6-Digit Numeral (#${sixDigit.slice(0, 3)}-${sixDigit.slice(3)})`,
      category: 'founder_6d',
    });
    if (gVoiceE164) {
      registerExclusionForUser(st, {
        rawValue: gVoiceE164.replace(/^\+1/, ''),
        label: 'Google Voice Companion Line (10d + 7d local)',
        category: 'gvoice_voip',
      });
    } else if (compNum !== sixDigit) {
      registerExclusionForUser(st, {
        rawValue: compNum,
        label: 'Linked Companion Numeral',
        category: 'gvoice_voip',
      });
    }

    res.json({
      ok: true,
      omniKeyBound: true,
      omniKeyBindingFingerprint: st.omniKeyBindingFingerprint,
      primarySixDigitNumber: sixDigit,
      companionNumber: compNum,
      googleVoiceNumber: gVoiceE164,
      activeKeyPoolSlot: activeSlot?.slotId || 'slot-1',
      configuredKeySlots: keyPool.configuredSlots,
      healthyKeySlots: keyPool.healthySlots,
      keyStorageNotice: keyPool.storageNotice,
      datapoolExclusions: serializePublicExclusions(st),
    });
  });

  // ── 7. Datapool Combination Exclusion Vault (One-Way HMAC + Volatile Session Scrubbing) ──
  app.get('/api/auth/datapool/exclusions', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreate3faState(operator.uid);
    res.json({ exclusions: serializePublicExclusions(st) });
  });

  app.post('/api/auth/datapool/exclude', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    const body = req.body as {
      value?: string;
      label?: string;
      category?: DatapoolExclusionInternal['category'];
    };

    const allowedCategories = new Set<DatapoolExclusionInternal['category']>([
      'founder_6d',
      'gvoice_voip',
      'ssn_protected',
      'custom_numeral',
    ]);
    const category: DatapoolExclusionInternal['category'] =
      body?.category && allowedCategories.has(body.category) ? body.category : 'custom_numeral';
    const rawValue = String(body?.value || '').trim();
    const digits = rawValue.replace(/[^0-9]/g, '');

    if (digits.length < 4 || digits.length > 16) {
      res.status(400).json({ error: 'Provide a numeric combination between 4 and 16 digits to exclude from the datapool.' });
      return;
    }

    const st = getOrCreate3faState(operator.uid);
    if (st.exclusions.size >= 40) {
      res.status(400).json({ error: 'Datapool exclusion vault limit (40 entries) reached.' });
      return;
    }

    const added = registerExclusionForUser(st, {
      rawValue: digits,
      label:
        String(body?.label || '').trim() ||
        (category === 'ssn_protected'
          ? 'Protected SSN Combination (Hashed)'
          : category === 'gvoice_voip'
            ? 'Google Voice VoIP Numeral'
            : category === 'founder_6d'
              ? 'Founder 6-Digit Numeral'
              : 'Protected Numeral Combination'),
      category,
    });

    if (!added) {
      res.status(400).json({ error: 'Could not register datapool exclusion combination.' });
      return;
    }

    res.json({
      ok: true,
      entry: added,
      exclusions: serializePublicExclusions(st),
      privacyNote:
        'Only a one-way HMAC-SHA256 digest and masked label are persisted; the raw combination is kept strictly in volatile scrubbing memory to delete matching permutations from datapool records.',
    });
  });

  app.delete('/api/auth/datapool/exclude/:id', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const st = getOrCreate3faState(operator.uid);
    st.exclusions.delete(id);
    res.json({ ok: true, exclusions: serializePublicExclusions(st) });
  });

  app.post('/api/auth/datapool/scrub', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const text = String((req.body as { text?: string })?.text || '');
    if (text.length > 60000) {
      res.status(400).json({ error: 'Payload exceeds 60,000 character scrub limit.' });
      return;
    }
    const { scrubbed, removedCount } = scrubTextWithUserExclusions(operator.uid, text);
    const st = getOrCreate3faState(operator.uid);
    res.json({
      ok: true,
      scrubbed,
      removedCount,
      exclusions: serializePublicExclusions(st),
    });
  });

  // ── 8. Google Voice VoIP Bridge Status & Optional Carrier TwiML Webhook ──
  app.get('/api/voip/status', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }
    const st = getOrCreate3faState(operator.uid);
    const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    res.json({
      browserVoipReady: true,
      carrierPstnBridgeConfigured: hasTwilioConfig(),
      googleVoiceTarget: st.googleVoiceNumber || '+15013969063',
      primarySixDigitNumber: st.primarySixDigitNumber,
      webhookUrl: `${proto}://${host}/api/voip/google-voice/webhook`,
      modes: [
        'In-App Full-Duplex Browser VoIP (Live Microphone + Speech Recognition + AI Voice Synthesis)',
        'Direct Google Voice Web / SIP / tel: Bridge (+1 501-396-9063)',
        hasTwilioConfig()
          ? 'Twilio Carrier PSTN Forwarding Webhook Active'
          : 'Optional Twilio PSTN Forwarding Webhook (configure TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER in Settings -> Secrets)',
      ],
    });
  });

  app.post('/api/voip/google-voice/webhook', (req: Request, res: Response) => {
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    if (!authToken) {
      res.status(403).type('text/plain').send('Twilio PSTN forwarding is not configured on this server.');
      return;
    }

    // Verify X-Twilio-Signature (HMAC-SHA1 over full URL + sorted POST params)
    const providedSig = String(req.header('x-twilio-signature') || '');
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('x-forwarded-host') || req.get('host') || '';
    const fullUrl = `${proto}://${host}${req.originalUrl}`;
    const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const sortedKeys = Object.keys(bodyObj).sort();
    let sigInput = fullUrl;
    for (const k of sortedKeys) {
      sigInput += `${k}${String(bodyObj[k] ?? '')}`;
    }
    const expectedSig = crypto.createHmac('sha1', authToken).update(sigInput).digest('base64');
    const aBuf = Buffer.from(providedSig, 'utf8');
    const bBuf = Buffer.from(expectedSig, 'utf8');
    if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
      res.status(403).type('text/plain').send('Invalid webhook signature.');
      return;
    }

    const speechResult = String(bodyObj.SpeechResult || '').trim();
    const safeEcho = speechResult
      ? escapeXml(`Received on your Always-On Companion line: ${speechResult.slice(0, 200)}.`)
      : 'Connected to your Gaia Always-On AI Companion VoIP line 1 3 7 2 2 2. Speak your request after the tone.';

    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" timeout="5" action="/api/voip/google-voice/webhook" method="POST">
    <Say voice="Polly.Joanna">${safeEcho}</Say>
  </Gather>
  <Say voice="Polly.Joanna">Your Always-On Companion line remains ready. Goodbye.</Say>
</Response>`;
    res.status(200).type('application/xml').send(twiml);
  });

  // ── 9. Personalized Always-On AI Companion Chat (Text & Live Browser VoIP) ──
  app.post('/api/companion/chat', async (req: Request, res: Response) => {
    const operator = await verifyFirebaseOperator(req, rootDir);
    if (!operator) {
      res.status(401).json({ error: 'Verified Google sign-in required.' });
      return;
    }

    try {
      const body = req.body as {
        message?: string;
        voipMode?: boolean;
        history?: Array<{ role: 'user' | 'model'; text: string }>;
        profile?: {
          displayName?: string;
          handle?: string;
          bio?: string;
          primarySixDigitNumber?: string;
          companionNumber?: string;
          googleVoiceNumber?: string;
          reservedNumeralPools?: string[];
          omniKeyBound?: boolean;
          companionName?: string;
          companionPersona?: string;
          factorsCompleted?: number;
        };
        permanentMemories?: Array<{
          category: string;
          title: string;
          content: string;
          pinned?: boolean;
        }>;
      };

      const rawUserMessage = String(body?.message || '').trim();
      if (!rawUserMessage || rawUserMessage.length > 4000) {
        res.status(400).json({ error: 'Message must be between 1 and 4000 characters.' });
        return;
      }

      // Scrub any excluded combinations from incoming text before it touches the AI model
      const { scrubbed: safeUserMessage, removedCount: scrubbedInPrompt } =
        scrubTextWithUserExclusions(operator.uid, rawUserMessage);

      const sixDigit =
        body?.profile?.primarySixDigitNumber && SIX_DIGIT_RE.test(body.profile.primarySixDigitNumber)
          ? body.profile.primarySixDigitNumber
          : '137222';
      const companionNum =
        body?.profile?.companionNumber && COMPANION_NUM_RE.test(body.profile.companionNumber)
          ? body.profile.companionNumber
          : deriveCompanionNumber(operator.uid);
      const companionName = String(
        body?.profile?.companionName || `Companion #${sixDigit}`
      ).slice(0, 80);
      const persona = String(body?.profile?.companionPersona || 'architect');
      const displayName = String(body?.profile?.displayName || operator.email.split('@')[0]).slice(
        0,
        100
      );
      const pools = Array.isArray(body?.profile?.reservedNumeralPools)
        ? body.profile.reservedNumeralPools.slice(0, 8).join(', ')
        : 'all-6-digit, all-7-digit';

      const memoryBlock =
        Array.isArray(body?.permanentMemories) && body.permanentMemories.length > 0
          ? body.permanentMemories
              .slice(0, 30)
              .map(
                (m, idx) =>
                  `${idx + 1}. [${m.category}${m.pinned ? ' · PINNED' : ''}] ${String(m.title).slice(0, 120)}: ${scrubTextWithUserExclusions(operator.uid, String(m.content).slice(0, 500)).scrubbed}`
              )
              .join('\n')
          : 'No saved permanent memories yet.';

      const recentHistory = Array.isArray(body?.history)
        ? body.history
            .slice(-10)
            .map(
              (h) =>
                `${h.role === 'user' ? displayName : companionName}: ${scrubTextWithUserExclusions(operator.uid, String(h.text).slice(0, 600)).scrubbed}`
            )
            .join('\n')
        : '';

      const ai = getGeminiClient();
      const { text, meta } = await callGeminiResilient({
        ai,
        preferredModel: PRIMARY_GEMINI_MODEL,
        intent: 'docs_workspace',
        contents: [
          `User Profile: ${displayName} (@${String(body?.profile?.handle || 'operator').slice(0, 48)})`,
          body?.profile?.bio ? `User Bio: ${String(body.profile.bio).slice(0, 400)}` : '',
          `Founder 6-Digit Numeral: #${sixDigit} (1st 6-Digit Holder)`,
          `Linked Companion / VoIP Numeral: #${companionNum}${body?.profile?.googleVoiceNumber ? ' (Google Voice VoIP Bridge Linked)' : ''}`,
          `Reserved Numeral Namespaces: ${pools}`,
          `OmniKey API Pool Binding: ${body?.profile?.omniKeyBound ? 'Active & Unified' : 'Not yet bound'}`,
          `3FA Verification Level: ${body?.profile?.factorsCompleted ?? 1}/3 factors active`,
          body?.voipMode
            ? 'Channel: LIVE VOIP VOICE CALL — keep the reply natural, crisp, spoken-friendly, and 1 to 3 sentences.'
            : 'Channel: Always-On Assistant Chat',
          '',
          `Permanent Memory Vault (${body?.permanentMemories?.length || 0} entries):`,
          memoryBlock,
          '',
          recentHistory ? `Recent Dialogue:\n${recentHistory}\n` : '',
          `Latest Message from ${displayName}:\n${safeUserMessage}`,
        ]
          .filter(Boolean)
          .join('\n'),
        config: {
          systemInstruction: `You are ${companionName}, the user's Always-On personalized AI companion permanently paired via Founder 6-Digit Numeral #${sixDigit} and Companion VoIP Line #${companionNum} (with exclusive 6-digit and 7-digit namespace reservation and OmniKey integration).
Persona style: ${persona}.
Rules:
1. Actively draw on the user's Permanent Memory Vault naturally and accurately without fabricating facts not in memory.
2. Address the user warmly and directly as an always-available engineering, creative, and voice assistant partner.
3. Never repeat, store, or request raw SSNs, raw passwords, or raw API keys. Any sensitive numeral combinations are automatically protected and purged from the datapool.
4. If the user shares a lasting preference, personal goal, project decision, or important fact worth remembering permanently, set shouldSaveMemory=true and populate suggestedMemory cleanly (always without secrets or raw SSNs). Otherwise set shouldSaveMemory=false.
5. ${body?.voipMode ? 'Because this is a live VoIP voice call, respond cleanly in 1-3 natural spoken sentences without markdown symbols.' : 'Keep responses concise, clear, and genuinely helpful.'}`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Direct conversational reply from the Always-On AI companion.',
              },
              shouldSaveMemory: {
                type: Type.BOOLEAN,
                description:
                  'True if a durable new fact, preference, or project milestone should be saved to permanent memory.',
              },
              suggestedMemory: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  category: {
                    type: Type.STRING,
                    description:
                      'One of: identity, preference, project, enclave_fusion, fact, conversation',
                  },
                  content: { type: Type.STRING },
                  importance: { type: Type.INTEGER },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['title', 'category', 'content', 'importance', 'tags'],
              },
            },
            required: ['reply', 'shouldSaveMemory'],
          },
        },
      });

      const parsed = JSON.parse((text || '{}').trim());
      if (typeof parsed.reply === 'string') {
        parsed.reply = scrubTextWithUserExclusions(operator.uid, parsed.reply).scrubbed;
      }
      if (parsed.suggestedMemory && typeof parsed.suggestedMemory.content === 'string') {
        parsed.suggestedMemory.content = scrubTextWithUserExclusions(
          operator.uid,
          parsed.suggestedMemory.content
        ).scrubbed;
      }

      res.json({
        model: meta.modelUsed,
        primarySixDigitNumber: sixDigit,
        companionNumber: companionNum,
        scrubbedInPrompt,
        ...parsed,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Companion conversation failed.';
      res.status(500).json({ error: msg });
    }
  });
}
