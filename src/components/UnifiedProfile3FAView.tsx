import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AudioWaveform,
  Brain,
  CheckCircle2,
  Crown,
  Eraser,
  ExternalLink,
  Fingerprint,
  Headphones,
  KeyRound,
  Lock,
  MessageSquare,
  Mic,
  Phone,
  PhoneCall,
  Pin,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  COMPANION_NUMERAL_RE,
  CompanionMemoryCategory,
  CompanionMemoryRecord,
  CompanionPersona,
  DatapoolExclusionSummary,
  extractLocal7Digit,
  format6DigitNumber,
  format7DigitNumber,
  FOUNDER_GVOICE_COMPANION_DEFAULT,
  FOUNDER_GVOICE_E164_DEFAULT,
  FOUNDER_SIX_DIGIT_DEFAULT,
  ReservedNumeralPoolId,
  SIX_DIGIT_NUMERAL_RE,
  UnifiedUserProfileRecord,
} from '../utils/identityProfileFirestore';
import {
  registerDatapoolExclusionValue,
  removeDatapoolExclusionValue,
} from '../utils/forensicScanner';
import {
  captureLiveVoiceprint,
  extractVoiceprintFromAudioFile,
} from '../utils/voiceBiometrics';

type ProfileSubTab = 'overview' | 'omnikey-voip' | 'security-3fa' | 'companion-chat' | 'memory-vault';

interface CompanionChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  suggestedMemory?: {
    title: string;
    category: CompanionMemoryCategory;
    content: string;
    importance: number;
    tags: string[];
  };
  memorySaved?: boolean;
}

interface VoipStatusPayload {
  browserVoipReady: boolean;
  carrierPstnBridgeConfigured: boolean;
  googleVoiceTarget: string;
  primarySixDigitNumber: string;
  webhookUrl: string;
  modes: string[];
}

export interface UnifiedProfile3FAViewProps {
  firebaseUser: User | null;
  profile: UnifiedUserProfileRecord | null;
  memories: CompanionMemoryRecord[];
  isLoadingProfile: boolean;
  assuranceToken: string | null;
  onSignIn: () => Promise<void>;
  onSaveProfile: (next: UnifiedUserProfileRecord) => Promise<void>;
  onAddMemory: (
    memory: Omit<CompanionMemoryRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onTogglePinMemory: (memory: CompanionMemoryRecord) => Promise<void>;
  onDeleteMemory: (memoryId: string) => Promise<void>;
  onPurgeDatapool?: () => Promise<{ memoriesScrubbed: number; snapshotsScrubbed: number; totalRedactions: number }>;
  onAssuranceTokenIssued: (token: string | null) => void;
}

const PERSONA_OPTIONS: Array<{ id: CompanionPersona; label: string; detail: string }> = [
  { id: 'architect', label: 'Systems Architect', detail: 'Structured, technical, systems-minded' },
  { id: 'analyst', label: 'Forensic Analyst', detail: 'Evidence-driven, thorough, methodical' },
  { id: 'mentor', label: 'Collaborative Mentor', detail: 'Supportive, clear walkthrough style' },
  { id: 'concise', label: 'Executive Concise', detail: 'Brief, action-oriented answers' },
];

const VOICE_OPTIONS = ['Kore', 'Zephyr', 'Puck', 'Fenrir', 'Aoede'];

const MEMORY_CATEGORIES: Array<{ id: 'all' | CompanionMemoryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'identity', label: 'Identity' },
  { id: 'preference', label: 'Preferences' },
  { id: 'project', label: 'Projects' },
  { id: 'enclave_fusion', label: 'Enclave Fusions' },
  { id: 'fact', label: 'Facts' },
  { id: 'conversation', label: 'Dialogue' },
];

const RESERVED_POOL_OPTIONS: Array<{ id: ReservedNumeralPoolId; label: string; detail: string }> = [
  {
    id: 'all-6-digit',
    label: 'All 6-Digit Numerals (100000–999999)',
    detail: 'Exclusive 6-digit namespace reserved for Founder & AI system',
  },
  {
    id: 'all-7-digit',
    label: 'All 7-Digit Numerals (1000000–9999999)',
    detail: 'Exclusive 7-digit namespace reserved for Founder & AI system',
  },
  {
    id: 'founder-137222',
    label: 'Founder Primary #137-222',
    detail: '1st 6-digit holder anchor bound to profile & companion',
  },
  {
    id: 'gvoice-5013969063',
    label: 'Google Voice Line (501) 396-9063',
    detail: 'Linked 10-digit / 7-digit local (396-9063) VoIP companion route',
  },
];

export const UnifiedProfile3FAView: React.FC<UnifiedProfile3FAViewProps> = ({
  firebaseUser,
  profile,
  memories,
  isLoadingProfile,
  assuranceToken,
  onSignIn,
  onSaveProfile,
  onAddMemory,
  onTogglePinMemory,
  onDeleteMemory,
  onPurgeDatapool,
  onAssuranceTokenIssued,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<ProfileSubTab>('overview');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Profile editor state
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [bio, setBio] = useState('');
  const [primarySixDigitNumber, setPrimarySixDigitNumber] = useState(FOUNDER_SIX_DIGIT_DEFAULT);
  const [companionNumber, setCompanionNumber] = useState(FOUNDER_GVOICE_COMPANION_DEFAULT);
  const [googleVoiceNumber, setGoogleVoiceNumber] = useState(FOUNDER_GVOICE_E164_DEFAULT);
  const [reservedPools, setReservedPools] = useState<ReservedNumeralPoolId[]>([
    'all-6-digit',
    'all-7-digit',
    'founder-137222',
    'gvoice-5013969063',
  ]);
  const [alwaysOnEnabled, setAlwaysOnEnabled] = useState(true);
  const [voipBridgeEnabled, setVoipBridgeEnabled] = useState(true);
  const [companionName, setCompanionName] = useState('');
  const [companionPersona, setCompanionPersona] = useState<CompanionPersona>('architect');
  const [companionVoice, setCompanionVoice] = useState('Kore');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // OmniKey, Datapool Exclusion & VoIP state
  const [isBindingOmniKey, setIsBindingOmniKey] = useState(false);
  const [keyPoolMeta, setKeyPoolMeta] = useState<{
    configuredSlots: number;
    activeSlotId: string | null;
  } | null>(null);
  const [voipStatus, setVoipStatus] = useState<VoipStatusPayload | null>(null);
  const [exclValueInput, setExclValueInput] = useState('');
  const [exclLabelInput, setExclLabelInput] = useState('');
  const [exclCategoryInput, setExclCategoryInput] =
    useState<DatapoolExclusionSummary['category']>('ssn_protected');
  const [isRegisteringExcl, setIsRegisteringExcl] = useState(false);
  const [isPurgingDatapool, setIsPurgingDatapool] = useState(false);

  // Factor 2: Phone OTP state
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSentInfo, setOtpSentInfo] = useState<{
    phoneMasked: string;
    deliveryMode: string;
    previewCode?: string;
  } | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);

  // Factor 3: Voice Biometrics state
  const [voiceBusy, setVoiceBusy] = useState<'enroll' | 'verify' | null>(null);
  const [voiceBars, setVoiceBars] = useState<number[]>(() => new Array(16).fill(0.12));
  const [voiceProgressPct, setVoiceProgressPct] = useState(0);
  const [voiceMatchFeedback, setVoiceMatchFeedback] = useState<{
    matched: boolean;
    score: number;
    threshold: number;
  } | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);
  const [audioUploadMode, setAudioUploadMode] = useState<'enroll' | 'verify'>('enroll');

  // Companion chat state
  const [chatMessages, setChatMessages] = useState<CompanionChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isChatSending, setIsChatSending] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Permanent memory vault state
  const [memorySearch, setMemorySearch] = useState('');
  const [memoryCategoryFilter, setMemoryCategoryFilter] = useState<'all' | CompanionMemoryCategory>('all');
  const [newMemTitle, setNewMemTitle] = useState('');
  const [newMemContent, setNewMemContent] = useState('');
  const [newMemCategory, setNewMemCategory] = useState<CompanionMemoryCategory>('fact');
  const [newMemImportance, setNewMemImportance] = useState(4);
  const [newMemTags, setNewMemTags] = useState('');
  const [isSavingMemory, setIsSavingMemory] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setHandle(profile.handle);
    setBio(profile.bio);
    setPrimarySixDigitNumber(profile.primarySixDigitNumber || FOUNDER_SIX_DIGIT_DEFAULT);
    setCompanionNumber(profile.companionNumber || FOUNDER_GVOICE_COMPANION_DEFAULT);
    setGoogleVoiceNumber(profile.googleVoiceNumber || FOUNDER_GVOICE_E164_DEFAULT);
    setReservedPools(
      profile.reservedNumeralPools?.length
        ? profile.reservedNumeralPools
        : ['all-6-digit', 'all-7-digit', 'founder-137222', 'gvoice-5013969063']
    );
    setAlwaysOnEnabled(profile.alwaysOnAssistantEnabled);
    setVoipBridgeEnabled(profile.voipBridgeEnabled);
    setCompanionName(profile.companionName);
    setCompanionPersona(profile.companionPersona);
    setCompanionVoice(profile.companionVoice);
    if (!phoneInput && profile.googleVoiceNumber) {
      setPhoneInput(profile.googleVoiceNumber);
    }
  }, [profile]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length]);

  const getIdToken = async (): Promise<string> => {
    if (!firebaseUser) {
      throw new Error('Sign in with Google first.');
    }
    return firebaseUser.getIdToken();
  };

  useEffect(() => {
    if (!firebaseUser) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await firebaseUser.getIdToken();
        const [statusRes, voipRes] = await Promise.all([
          fetch('/api/auth/3fa/status', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/voip/status', { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        if (!cancelled && statusRes.ok) {
          const st = await statusRes.json();
          setKeyPoolMeta({
            configuredSlots: Number(st.keyPoolSlotsConfigured || 0),
            activeSlotId: st.keyPoolActiveSlotId || null,
          });
        }
        if (!cancelled && voipRes.ok) {
          const vp = (await voipRes.json()) as VoipStatusPayload;
          setVoipStatus(vp);
        }
      } catch {
        // Non-blocking telemetry hydration
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  const formattedSixDigit = useMemo(
    () => format6DigitNumber(profile?.primarySixDigitNumber || FOUNDER_SIX_DIGIT_DEFAULT),
    [profile]
  );

  const formattedPairNumber = useMemo(
    () => (profile ? format7DigitNumber(profile.companionNumber) : '--- ----'),
    [profile]
  );

  const local7DigitNumber = useMemo(
    () => (profile ? extractLocal7Digit(profile.companionNumber) : '396-9063'),
    [profile]
  );

  const filteredMemories = useMemo(() => {
    const q = memorySearch.trim().toLowerCase();
    return memories.filter((m) => {
      if (memoryCategoryFilter !== 'all' && m.category !== memoryCategoryFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [memories, memoryCategoryFilter, memorySearch]);

  const toggleReservedPool = (poolId: ReservedNumeralPoolId) => {
    setReservedPools((prev) =>
      prev.includes(poolId) ? prev.filter((p) => p !== poolId) : [...prev, poolId]
    );
  };

  const handleApplyFounderPreset = async () => {
    if (!profile) return;
    setIsSavingProfile(true);
    setNotice(null);
    const nextPools: ReservedNumeralPoolId[] = [
      'all-6-digit',
      'all-7-digit',
      'founder-137222',
      'gvoice-5013969063',
      'omnikey-bound',
      'voip-direct',
    ];
    try {
      const token = await getIdToken();
      const bindResp = await fetch('/api/auth/omnikey/bind', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          primarySixDigitNumber: FOUNDER_SIX_DIGIT_DEFAULT,
          companionNumber: FOUNDER_GVOICE_COMPANION_DEFAULT,
          googleVoiceNumber: FOUNDER_GVOICE_E164_DEFAULT,
          reservedNumeralPools: nextPools,
        }),
      });
      const bindData = await bindResp.json();
      if (!bindResp.ok) throw new Error(bindData.error || 'Could not bind OmniKey.');

      // Register volatile client-side datapool scrubbing for both numerals immediately
      registerDatapoolExclusionValue('founder-6d', FOUNDER_SIX_DIGIT_DEFAULT, 'FOUNDER_6D', 'PII');
      registerDatapoolExclusionValue(
        'gvoice-voip',
        FOUNDER_GVOICE_COMPANION_DEFAULT,
        'GVOICE_VOIP',
        'PII'
      );

      const serverExclusions = Array.isArray(bindData.datapoolExclusions)
        ? (bindData.datapoolExclusions as DatapoolExclusionSummary[])
        : profile.datapoolExclusions;

      const updated: UnifiedUserProfileRecord = {
        ...profile,
        primarySixDigitNumber: FOUNDER_SIX_DIGIT_DEFAULT,
        companionNumber: FOUNDER_GVOICE_COMPANION_DEFAULT,
        googleVoiceNumber: FOUNDER_GVOICE_E164_DEFAULT,
        reservedNumeralPools: nextPools,
        omniKeyBound: true,
        omniKeyBindingFingerprint: String(bindData.omniKeyBindingFingerprint || ''),
        datapoolExclusions: serverExclusions,
        datapoolExclusionCount: serverExclusions.length,
        alwaysOnAssistantEnabled: true,
        voipBridgeEnabled: true,
        companionName: `Gaia Companion #${format6DigitNumber(FOUNDER_SIX_DIGIT_DEFAULT)}`,
      };
      await onSaveProfile(updated);
      setKeyPoolMeta({
        configuredSlots: Number(bindData.configuredKeySlots || 0),
        activeSlotId: bindData.activeKeyPoolSlot || null,
      });
      setNotice({
        kind: 'ok',
        text: 'Founder Preset applied: #137-222 (1st 6-Digit) + Google Voice (501) 396-9063 (7d: 396-9063), All 6-Digit & 7-Digit pools reserved, OmniKey unified, Always-On VoIP active, and numerals registered for datapool scrubbing.',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not apply Founder Preset.',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cleanSix = primarySixDigitNumber.replace(/[^0-9]/g, '');
    if (!SIX_DIGIT_NUMERAL_RE.test(cleanSix)) {
      setNotice({
        kind: 'err',
        text: 'Founder 6-digit matching numeral must be exactly 6 digits and cannot start with 0 (e.g., 137222).',
      });
      return;
    }
    const cleanComp = companionNumber.replace(/[^0-9]/g, '');
    if (!COMPANION_NUMERAL_RE.test(cleanComp)) {
      setNotice({
        kind: 'err',
        text: 'Companion / Google Voice numeral must be 6 to 10 digits and cannot start with 0 (e.g., 5013969063 or 3969063).',
      });
      return;
    }

    const gVoiceClean = googleVoiceNumber.trim() || `+1${cleanComp}`;
    setIsSavingProfile(true);
    setNotice(null);
    try {
      await onSaveProfile({
        ...profile,
        displayName: displayName.trim() || profile.displayName,
        handle: handle.trim() || profile.handle,
        bio: bio.trim(),
        primarySixDigitNumber: cleanSix,
        companionNumber: cleanComp,
        googleVoiceNumber: gVoiceClean,
        reservedNumeralPools: reservedPools,
        alwaysOnAssistantEnabled: alwaysOnEnabled,
        voipBridgeEnabled,
        companionName: companionName.trim() || `Gaia Companion #${format6DigitNumber(cleanSix)}`,
        companionPersona,
        companionVoice,
      });
      setNotice({
        kind: 'ok',
        text: `Saved unified profile: Founder #${format6DigitNumber(cleanSix)} + Companion Line ${format7DigitNumber(cleanComp)} with ${reservedPools.length} reserved namespace locks.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not save unified profile.',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleBindOmniKey = async () => {
    if (!profile) return;
    setIsBindingOmniKey(true);
    setNotice(null);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/auth/omnikey/bind', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          primarySixDigitNumber: profile.primarySixDigitNumber,
          companionNumber: profile.companionNumber,
          googleVoiceNumber: profile.googleVoiceNumber,
          reservedNumeralPools: profile.reservedNumeralPools,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'OmniKey binding failed.');

      registerDatapoolExclusionValue('founder-6d', profile.primarySixDigitNumber, 'FOUNDER_6D', 'PII');
      registerDatapoolExclusionValue('gvoice-voip', profile.companionNumber, 'GVOICE_VOIP', 'PII');

      const mergedPools: ReservedNumeralPoolId[] = Array.from(
        new Set([...profile.reservedNumeralPools, 'omnikey-bound', 'voip-direct'])
      );
      const serverExclusions = Array.isArray(data.datapoolExclusions)
        ? (data.datapoolExclusions as DatapoolExclusionSummary[])
        : profile.datapoolExclusions;

      await onSaveProfile({
        ...profile,
        omniKeyBound: true,
        omniKeyBindingFingerprint: String(data.omniKeyBindingFingerprint || ''),
        reservedNumeralPools: mergedPools,
        datapoolExclusions: serverExclusions,
        datapoolExclusionCount: serverExclusions.length,
      });
      setKeyPoolMeta({
        configuredSlots: Number(data.configuredKeySlots || 0),
        activeSlotId: data.activeKeyPoolSlot || null,
      });
      setNotice({
        kind: 'ok',
        text: `OmniKey unified with server API key pool (${data.activeKeyPoolSlot}) and bound to #${format6DigitNumber(profile.primarySixDigitNumber)} & ${format7DigitNumber(profile.companionNumber)}. Raw API keys remain strictly on the server.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not bind OmniKey.',
      });
    } finally {
      setIsBindingOmniKey(false);
    }
  };

  const handleRegisterDatapoolExclusion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const raw = exclValueInput.trim();
    const digits = raw.replace(/[^0-9]/g, '');
    if (digits.length < 4 || digits.length > 16) {
      setNotice({
        kind: 'err',
        text: 'Enter a 4-to-16 digit combination (e.g., SSN, Google Voice number, or 6/7-digit numeral) to exclude and delete from the datapool.',
      });
      return;
    }

    setIsRegisteringExcl(true);
    setNotice(null);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/auth/datapool/exclude', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          value: digits,
          label: exclLabelInput.trim() || undefined,
          category: exclCategoryInput,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not register datapool exclusion.');

      // Register volatile client-side scrubbing immediately (never written to storage)
      if (data.entry?.id) {
        registerDatapoolExclusionValue(
          String(data.entry.id),
          digits,
          exclCategoryInput.toUpperCase(),
          exclCategoryInput === 'ssn_protected' ? 'SSN' : 'PII'
        );
      }

      const nextList = Array.isArray(data.exclusions)
        ? (data.exclusions as DatapoolExclusionSummary[])
        : [...profile.datapoolExclusions, data.entry];

      await onSaveProfile({
        ...profile,
        datapoolExclusions: nextList,
        datapoolExclusionCount: nextList.length,
      });

      // Immediately clear raw input from component state
      setExclValueInput('');
      setExclLabelInput('');

      // Automatically trigger active datapool purge if wired
      if (onPurgeDatapool) {
        const purgeRes = await onPurgeDatapool();
        setNotice({
          kind: 'ok',
          text: `Protected combination hashed (${data.entry?.masked}) & added to Datapool Exclusion Vault. Active purge scrubbed ${purgeRes.totalRedactions} match(es) across ${purgeRes.memoriesScrubbed} memories and ${purgeRes.snapshotsScrubbed} snapshots.`,
        });
      } else {
        setNotice({
          kind: 'ok',
          text: `Protected combination hashed (${data.entry?.masked}) & added to Datapool Exclusion Vault. Only the one-way HMAC digest is saved.`,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to register datapool exclusion.',
      });
    } finally {
      setIsRegisteringExcl(false);
    }
  };

  const handleRemoveDatapoolExclusion = async (exclId: string) => {
    if (!profile) return;
    try {
      const token = await getIdToken();
      await fetch(`/api/auth/datapool/exclude/${encodeURIComponent(exclId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      removeDatapoolExclusionValue(exclId);
      const nextList = profile.datapoolExclusions.filter((x) => x.id !== exclId);
      await onSaveProfile({
        ...profile,
        datapoolExclusions: nextList,
        datapoolExclusionCount: nextList.length,
      });
      setNotice({ kind: 'ok', text: 'Removed entry from Datapool Exclusion Vault.' });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not remove exclusion entry.',
      });
    }
  };

  const handleRunDatapoolPurgeNow = async () => {
    if (!onPurgeDatapool) return;
    setIsPurgingDatapool(true);
    setNotice(null);
    try {
      const res = await onPurgeDatapool();
      setNotice({
        kind: 'ok',
        text: `Datapool structure purge complete: removed ${res.totalRedactions} matching combination(s) across ${res.memoriesScrubbed} companion memories and ${res.snapshotsScrubbed} cached tab snapshots.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Datapool purge failed.',
      });
    } finally {
      setIsPurgingDatapool(false);
    }
  };

  const handleSendPhoneOtp = async () => {
    setIsSendingOtp(true);
    setNotice(null);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/auth/3fa/phone/send-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ phoneNumber: phoneInput.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not send verification code.');
      setOtpSentInfo({
        phoneMasked: data.phoneMasked,
        deliveryMode: data.deliveryMode,
        previewCode: data.previewCode,
      });
      setNotice({
        kind: 'ok',
        text: data.message || `Verification code generated for ${data.phoneMasked}.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to send verification code.',
      });
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    if (!profile) return;
    setIsVerifyingOtp(true);
    setNotice(null);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/auth/3fa/phone/verify-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: otpInput.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Code verification failed.');

      const nextFactors = Math.max(
        2,
        1 + 1 + (profile.voiceEnrolled && profile.voiceVerifiedAt ? 1 : 0)
      );
      await onSaveProfile({
        ...profile,
        phoneVerified: true,
        phoneMasked: data.phoneMasked || profile.phoneMasked,
        phoneHash: data.phoneHash || profile.phoneHash,
        factorsCompleted: nextFactors,
      });
      setOtpInput('');
      setOtpSentInfo(null);
      setNotice({
        kind: 'ok',
        text: `Factor 2 complete: phone ${data.phoneMasked} verified and linked to your profile.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not verify code.',
      });
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const submitVoiceVector = async (mode: 'enroll' | 'verify', vector: number[]) => {
    if (!profile) return;
    const token = await getIdToken();

    if (mode === 'enroll') {
      const resp = await fetch('/api/auth/3fa/voice/enroll', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          voiceVector: vector,
          passphraseUsed: `Verify Nexus Enclave identity ${profile.companionNumber}`,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Voice biometric enrollment failed.');

      const nextFactors = 1 + (profile.phoneVerified ? 1 : 0) + 1;
      await onSaveProfile({
        ...profile,
        voiceEnrolled: true,
        voiceprintHash: data.voiceprintHash,
        voiceVectorJson: data.voiceVectorJson,
        voiceMatchScore: 1,
        voiceVerifiedAt: data.enrolledAt,
        factorsCompleted: nextFactors,
      });
      setVoiceMatchFeedback({ matched: true, score: 1, threshold: data.threshold || 0.84 });
      setNotice({
        kind: 'ok',
        text: 'Voice biometric voiceprint enrolled and saved to your private profile. You can now verify live voice matches anytime.',
      });
    } else {
      const resp = await fetch('/api/auth/3fa/voice/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          probeVector: vector,
          enrolledVectorJson: profile.voiceVectorJson,
          companionNumber: profile.companionNumber,
          phoneVerifiedClientFlag: profile.phoneVerified,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Voice verification failed.');

      setVoiceMatchFeedback({
        matched: Boolean(data.matched),
        score: Number(data.similarityScore || 0),
        threshold: Number(data.threshold || 0.84),
      });

      if (data.matched) {
        await onSaveProfile({
          ...profile,
          voiceEnrolled: true,
          voiceMatchScore: Number(data.similarityScore || 0),
          voiceVerifiedAt: data.verifiedAt || new Date().toISOString(),
          factorsCompleted: Math.max(profile.factorsCompleted, data.factorsCompleted || 2),
        });
        if (data.assuranceToken) {
          onAssuranceTokenIssued(data.assuranceToken);
        }
        setNotice({
          kind: 'ok',
          text: data.assuranceToken
            ? `Voice match verified (${Math.round(data.similarityScore * 100)}%). Full 3FA Enclave Clearance active.`
            : `Voice match verified (${Math.round(data.similarityScore * 100)}%). Complete Factor 2 phone verification to activate full 3FA clearance.`,
        });
      } else {
        setNotice({
          kind: 'warn',
          text: `Voice similarity was ${Math.round(data.similarityScore * 100)}% (requires at least ${Math.round(data.threshold * 100)}%). Try speaking the same passphrase in a steady tone.`,
        });
      }
    }
  };

  const handleLiveVoiceCapture = async (mode: 'enroll' | 'verify') => {
    setVoiceBusy(mode);
    setNotice(null);
    setVoiceProgressPct(0);
    try {
      const result = await captureLiveVoiceprint({
        durationMs: 3200,
        onProgress: (p) => {
          setVoiceBars(p.bars);
          setVoiceProgressPct(Math.round((p.elapsedMs / p.durationMs) * 100));
        },
      });
      await submitVoiceVector(mode, result.vector);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Voice capture failed.',
      });
    } finally {
      setVoiceBusy(null);
      setVoiceProgressPct(0);
      setVoiceBars(new Array(16).fill(0.12));
    }
  };

  const handleAudioFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVoiceBusy(audioUploadMode);
    setNotice(null);
    try {
      const result = await extractVoiceprintFromAudioFile(file);
      await submitVoiceVector(audioUploadMode, result.vector);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not analyze audio sample.',
      });
    } finally {
      setVoiceBusy(null);
    }
  };

  const handleSendCompanionChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !chatInput.trim() || isChatSending) return;
    const text = chatInput.trim();
    const userMsg: CompanionChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatInput('');
    setIsChatSending(true);
    setNotice(null);

    try {
      const token = await getIdToken();
      const resp = await fetch('/api/companion/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: text,
          history: nextHistory.slice(-10).map((m) => ({ role: m.role, text: m.text })),
          profile: {
            displayName: profile.displayName,
            handle: profile.handle,
            bio: profile.bio,
            primarySixDigitNumber: profile.primarySixDigitNumber,
            companionNumber: profile.companionNumber,
            googleVoiceNumber: profile.googleVoiceNumber,
            reservedNumeralPools: profile.reservedNumeralPools,
            omniKeyBound: profile.omniKeyBound,
            companionName: profile.companionName,
            companionPersona: profile.companionPersona,
            factorsCompleted: profile.factorsCompleted,
          },
          permanentMemories: memories.slice(0, 30).map((m) => ({
            category: m.category,
            title: m.title,
            content: m.content,
            pinned: m.pinned,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Companion response failed.');

      const validCategories = new Set<CompanionMemoryCategory>([
        'identity',
        'preference',
        'project',
        'enclave_fusion',
        'fact',
        'conversation',
      ]);
      const suggested =
        data.shouldSaveMemory && data.suggestedMemory?.title && data.suggestedMemory?.content
          ? {
              title: String(data.suggestedMemory.title).slice(0, 140),
              category: validCategories.has(data.suggestedMemory.category)
                ? (data.suggestedMemory.category as CompanionMemoryCategory)
                : 'conversation',
              content: String(data.suggestedMemory.content).slice(0, 2000),
              importance: Math.max(1, Math.min(5, Number(data.suggestedMemory.importance || 3))),
              tags: Array.isArray(data.suggestedMemory.tags)
                ? data.suggestedMemory.tags.slice(0, 6).map(String)
                : [],
            }
          : undefined;

      setChatMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: String(data.reply || ''),
          timestamp: new Date().toISOString(),
          suggestedMemory: suggested,
        },
      ]);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Companion chat request failed.',
      });
    } finally {
      setIsChatSending(false);
    }
  };

  const handleSaveSuggestedMemory = async (msgId: string) => {
    if (!profile) return;
    const target = chatMessages.find((m) => m.id === msgId);
    if (!target?.suggestedMemory) return;
    try {
      await onAddMemory({
        companionNumber: profile.companionNumber,
        category: target.suggestedMemory.category,
        title: target.suggestedMemory.title,
        content: target.suggestedMemory.content,
        importance: target.suggestedMemory.importance,
        pinned: target.suggestedMemory.importance >= 4,
        sourceContext: `Companion #${profile.companionNumber} Chat`,
        tags: target.suggestedMemory.tags,
      });
      setChatMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, memorySaved: true } : m))
      );
      setNotice({
        kind: 'ok',
        text: `Saved "${target.suggestedMemory.title}" to permanent memory.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not save memory.',
      });
    }
  };

  const handleCreateManualMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !newMemTitle.trim() || !newMemContent.trim()) return;
    setIsSavingMemory(true);
    setNotice(null);
    try {
      await onAddMemory({
        companionNumber: profile.companionNumber,
        category: newMemCategory,
        title: newMemTitle.trim(),
        content: newMemContent.trim(),
        importance: newMemImportance,
        pinned: newMemImportance >= 4,
        sourceContext: 'Manual Permanent Memory Entry',
        tags: newMemTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 8),
      });
      setNewMemTitle('');
      setNewMemContent('');
      setNewMemTags('');
      setNotice({ kind: 'ok', text: 'Permanent memory saved to Firestore.' });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not add permanent memory.',
      });
    } finally {
      setIsSavingMemory(false);
    }
  };

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto py-12 px-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center mx-auto">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-slate-900">
              Unified Profile, 3FA Biometrics & 7-Digit AI Companion
            </h2>
            <p className="text-sm text-slate-600 max-w-lg mx-auto">
              Sign in with your Google account (Factor 1) to create your unified profile, verify your
              phone number (Factor 2), enroll voice match biometrics (Factor 3), and pair your
              personalized 7-digit AI companion with permanent Firestore memory.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <UserCheck className="w-4 h-4" />
            Sign In with Google (Factor 1)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-slate-700">Unified Identity, OmniKey & VoIP</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-900 font-semibold">
              Founder #{formattedSixDigit} (1st 6-Digit)
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-teal-700 font-semibold">
              VoIP {formattedPairNumber}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {profile ? `${profile.factorsCompleted}/3 Factors Verified` : 'Loading profile...'}
            </span>
            {assuranceToken && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 font-medium">Tier-3 Biometric Clearance</span>
              </>
            )}
          </div>
          <h1 className="text-xl font-semibold text-slate-900">
            {profile?.displayName || firebaseUser.displayName || 'Unified Operator Profile'}
          </h1>
          <p className="text-sm text-slate-600">
            Paired with{' '}
            <span className="font-medium text-slate-900">
              {profile?.companionName || `Companion #${formattedSixDigit}`}
            </span>{' '}
            · All 6-Digit &amp; 7-Digit Pools Reserved · {memories.length} permanent{' '}
            {memories.length === 1 ? 'memory' : 'memories'}
          </p>
        </div>

        {/* Sub-tab Segmented Control */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start xl:self-auto">
          {[
            { id: 'overview' as ProfileSubTab, label: 'Profile & Numerals', icon: UserCheck },
            { id: 'omnikey-voip' as ProfileSubTab, label: 'OmniKey, VoIP & Datapool', icon: KeyRound },
            { id: 'security-3fa' as ProfileSubTab, label: '3FA & Voice Match', icon: Fingerprint },
            { id: 'companion-chat' as ProfileSubTab, label: 'Companion Chat', icon: MessageSquare },
            { id: 'memory-vault' as ProfileSubTab, label: `Memory (${memories.length})`, icon: Brain },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-3 ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.kind === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {isLoadingProfile || !profile ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Synchronizing unified profile and permanent memories from Firestore...
        </div>
      ) : (
        <>
          {/* ── TAB 1: UNIFIED PROFILE, FOUNDER 6-DIGIT #137-222 & RESERVED 6/7-DIGIT POOLS ── */}
          {activeSubTab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Founder Identity Card + 3FA Summary */}
              <div className="lg:col-span-5 space-y-5">
                <div className="bg-slate-900 text-white rounded-xl p-6 space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs text-amber-300 font-medium flex items-center gap-1.5">
                        <Crown className="w-3.5 h-3.5" />
                        1st 6-Digit Holder · Exclusive 6 &amp; 7-Digit Reserve
                      </p>
                      <h2 className="text-lg font-semibold mt-0.5">
                        User &amp; Always-On AI Companion
                      </h2>
                    </div>
                    <Sparkles className="w-5 h-5 text-teal-400 shrink-0" />
                  </div>

                  <div className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-800">
                    <div>
                      <div className="text-xs text-slate-400">Primary 6-Digit Founder ID</div>
                      <div className="font-mono tabular-nums text-2xl font-bold tracking-wider text-white mt-1">
                        #{formattedSixDigit}
                      </div>
                      <div className="text-xs text-slate-400 mt-1 truncate">
                        @{profile.handle} · First 6-Digit
                      </div>
                    </div>
                    <div className="border-l border-slate-800 pl-4">
                      <div className="text-xs text-slate-400">Google Voice / VoIP Companion</div>
                      <div className="font-mono tabular-nums text-lg font-bold tracking-wide text-teal-300 mt-1.5">
                        {formattedPairNumber}
                      </div>
                      <div className="text-xs text-slate-400 mt-1 font-mono">
                        7-Digit Local: {local7DigitNumber}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Reserved Numeral Namespace</span>
                      <span className="font-mono text-amber-300">
                        {profile.reservedNumeralPools.includes('all-6-digit') &&
                        profile.reservedNumeralPools.includes('all-7-digit')
                          ? 'ALL 6-Digit & ALL 7-Digit'
                          : `${profile.reservedNumeralPools.length} pool lock(s)`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>OmniKey Unified Binding</span>
                      <span className="font-mono text-teal-300">
                        {profile.omniKeyBound
                          ? profile.omniKeyBindingFingerprint.slice(0, 18) + '…'
                          : 'Ready to bind'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Datapool Scrubbed Combinations</span>
                      <span className="font-mono text-emerald-300">
                        {profile.datapoolExclusions.length} active exclusion(s)
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => void handleApplyFounderPreset()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      <Crown className="w-3.5 h-3.5" />
                      {isSavingProfile
                        ? 'Applying...'
                        : 'Lock #137-222 + (501) 396-9063 & Bind OmniKey'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('omnikey-voip')}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                    >
                      VoIP &amp; Datapool
                    </button>
                  </div>
                </div>

                {/* 3FA Checklist Summary */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">
                      3-Factor Authentication Status
                    </h3>
                    <span className="font-mono tabular-nums text-xs text-slate-600">
                      {profile.factorsCompleted} / 3 Active
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100 text-sm">
                    <div className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-slate-900">1. Google Account Auth</div>
                        <div className="text-xs text-slate-500">{profile.email}</div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" /> Verified
                      </span>
                    </div>

                    <div className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-slate-900">2. Phone / Google Voice OTP</div>
                        <div className="text-xs text-slate-500">
                          {profile.phoneVerified && profile.phoneMasked
                            ? profile.phoneMasked
                            : `Ready to verify ${profile.googleVoiceNumber}`}
                        </div>
                      </div>
                      {profile.phoneVerified ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" /> Verified
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveSubTab('security-3fa')}
                          className="text-xs font-medium text-teal-700 hover:text-teal-800 underline cursor-pointer"
                        >
                          Verify Phone
                        </button>
                      )}
                    </div>

                    <div className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-slate-900">3. Voice Match Biometrics</div>
                        <div className="text-xs text-slate-500">
                          {profile.voiceEnrolled
                            ? `Enrolled · Last match ${Math.round(profile.voiceMatchScore * 100)}%`
                            : 'Not enrolled yet'}
                        </div>
                      </div>
                      {profile.voiceEnrolled && profile.voiceVerifiedAt ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" /> Matched
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveSubTab('security-3fa')}
                          className="text-xs font-medium text-teal-700 hover:text-teal-800 underline cursor-pointer"
                        >
                          Enroll Voice
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Editable Unified Profile, 6/7-Digit Numerals & Always-On Settings */}
              <form
                onSubmit={(e) => void handleProfileSubmit(e)}
                className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
              >
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Unified Profile, Founder Numerals &amp; Always-On Companion
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Changes persist to Firestore and synchronize across OmniKey, VoIP, and Enclave sessions.
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {isSavingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-700">Display Name</span>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={120}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-700">Operator Handle</span>
                    <input
                      type="text"
                      value={handle}
                      onChange={(e) => setHandle(e.target.value)}
                      maxLength={64}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    />
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Profile Bio &amp; Goals (Shared with your Always-On Companion)
                  </span>
                  <textarea
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    rows={2}
                    maxLength={600}
                    placeholder="Describe your projects, architecture focus, or preferences your companion should always keep in mind..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </label>

                <div className="pt-4 border-t border-slate-100 space-y-4">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      6-Digit Founder Anchor &amp; 7/10-Digit Google Voice Companion Binding
                    </h4>
                    <p className="text-xs text-slate-500">
                      Pair your 6-digit founder numeral (137222) alongside your Google Voice VoIP
                      companion number (5013969063 / local 7-digit 396-9063).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700">
                        Primary 6-Digit Numeral
                      </span>
                      <input
                        type="text"
                        value={primarySixDigitNumber}
                        onChange={(e) =>
                          setPrimarySixDigitNumber(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                        }
                        placeholder="137222"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums tracking-widest border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700">
                        7/10-Digit Companion Numeral
                      </span>
                      <input
                        type="text"
                        value={companionNumber}
                        onChange={(e) =>
                          setCompanionNumber(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))
                        }
                        placeholder="5013969063"
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums tracking-wider border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700">
                        Google Voice E.164 Bridge
                      </span>
                      <input
                        type="tel"
                        value={googleVoiceNumber}
                        onChange={(e) => setGoogleVoiceNumber(e.target.value.slice(0, 20))}
                        placeholder="+15013969063"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                      />
                    </label>
                  </div>

                  {/* Exclusive 6-Digit & 7-Digit Namespace Reservations */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-700">
                      Reserved Numeral Pools (Owner &amp; AI System Exclusive)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {RESERVED_POOL_OPTIONS.map((pool) => {
                        const checked = reservedPools.includes(pool.id);
                        return (
                          <label
                            key={pool.id}
                            className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs cursor-pointer transition-colors ${
                              checked
                                ? 'bg-slate-50 border-slate-900 text-slate-900'
                                : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleReservedPool(pool.id)}
                              className="mt-0.5 accent-slate-900"
                            />
                            <div>
                              <div className="font-semibold">{pool.label}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">{pool.detail}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700">Companion Name</span>
                      <input
                        type="text"
                        value={companionName}
                        onChange={(e) => setCompanionName(e.target.value)}
                        maxLength={80}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700">Companion Persona</span>
                      <select
                        value={companionPersona}
                        onChange={(e) => setCompanionPersona(e.target.value as CompanionPersona)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900"
                      >
                        {PERSONA_OPTIONS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700">Voice Profile</span>
                      <select
                        value={companionVoice}
                        onChange={(e) => setCompanionVoice(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900"
                      >
                        {VOICE_OPTIONS.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Always-On Assistant & VoIP Switches */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Always-On AI Assistant Dock
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Keep companion reachable on every workspace tab
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={alwaysOnEnabled}
                        onChange={(e) => setAlwaysOnEnabled(e.target.checked)}
                        className="h-4 w-4 accent-teal-700"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Google Voice VoIP Bridge
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Enable live browser VoIP + Google Voice call controls
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={voipBridgeEnabled}
                        onChange={(e) => setVoipBridgeEnabled(e.target.checked)}
                        className="h-4 w-4 accent-teal-700"
                      />
                    </label>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* ── TAB 2: OMNIKEY BINDING, GOOGLE VOICE VOIP & DATAPOOL COMBINATION EXCLUSION ── */}
          {activeSubTab === 'omnikey-voip' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: OmniKey Unified API-Key Binding + Google Voice VoIP */}
              <div className="lg:col-span-6 space-y-6">
                {/* OmniKey Binding Card */}
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-slate-700" />
                        <span>Server-Side OmniKey Pool Unification</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                        Unite OmniKey API Key Pool with #{formattedSixDigit} &amp; {formattedPairNumber}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1">
                        Cryptographically binds your Founder 6-Digit numeral, Google Voice 7/10-digit
                        companion numeral, and active server-side Gemini API key pool into a single
                        verified OmniKey identity fingerprint. Raw API keys never leave the server.
                      </p>
                    </div>
                    {profile.omniKeyBound && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 shrink-0">
                        <CheckCircle2 className="w-4 h-4" /> Unified
                      </span>
                    )}
                  </div>

                  <div className="p-4 rounded-lg bg-slate-950 text-slate-100 space-y-2 text-xs font-mono">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Founder 6-Digit Anchor</span>
                      <span className="text-amber-300">#{formattedSixDigit} (1st 6-Digit)</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Google Voice / 7-Digit</span>
                      <span className="text-teal-300">
                        {formattedPairNumber} (7d: {local7DigitNumber})
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Server API Key Pool</span>
                      <span className="text-slate-200">
                        {keyPoolMeta
                          ? `${keyPoolMeta.configuredSlots} slot(s) · Active ${keyPoolMeta.activeSlotId || 'slot-1'}`
                          : 'Server-managed environment pool'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                      <span className="text-slate-400">OmniKey Binding Digest</span>
                      <span className="text-emerald-300 truncate max-w-[220px]">
                        {profile.omniKeyBindingFingerprint || 'Not bound yet'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={isBindingOmniKey}
                      onClick={() => void handleBindOmniKey()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      {isBindingOmniKey
                        ? 'Binding OmniKey...'
                        : profile.omniKeyBound
                          ? 'Refresh OmniKey Binding'
                          : 'Unite & Bind OmniKey Now'}
                    </button>
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => void handleApplyFounderPreset()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Sync Founder Preset
                    </button>
                  </div>
                </div>

                {/* Google Voice VoIP Connection Card */}
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500 flex items-center gap-1.5">
                        <Headphones className="w-3.5 h-3.5 text-teal-700" />
                        <span>Always-On Assistant &amp; Google Voice VoIP Bridge</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                        VoIP Line to {profile.companionName}
                      </h3>
                      <p className="text-xs text-slate-600 mt-1">
                        Use the bottom-left <strong>Always-On Companion Dock</strong> for instant
                        hands-free full-duplex browser VoIP calls from any screen, or connect
                        directly through Google Voice on{' '}
                        <span className="font-mono font-medium text-slate-900">
                          {profile.googleVoiceNumber}
                        </span>
                        .
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <a
                      href="https://voice.google.com/u/0/calls"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 text-white text-xs font-medium hover:bg-teal-800"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Google Voice Web
                    </a>
                    <a
                      href={`tel:${profile.googleVoiceNumber}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      Call {formattedPairNumber}
                    </a>
                    <a
                      href={`sms:${profile.googleVoiceNumber}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      SMS {formattedPairNumber}
                    </a>
                  </div>

                  {voipStatus && (
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                      <div className="font-semibold text-slate-800">Active VoIP Channels</div>
                      <ul className="space-y-1 text-slate-600 list-disc pl-4">
                        {voipStatus.modes.map((m, idx) => (
                          <li key={idx}>{m}</li>
                        ))}
                      </ul>
                      <div className="pt-2 border-t border-slate-200">
                        <div className="text-[11px] text-slate-500">
                          Optional Carrier / Google Voice Forwarding Webhook (Twilio TwiML):
                        </div>
                        <div className="font-mono text-[11px] text-slate-800 break-all mt-0.5">
                          {voipStatus.webhookUrl}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Datapool Combination Exclusion & Purge Vault */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                      <span>Zero-Retention Datapool Scrubber</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                      Datapool Combination Exclusion &amp; Purge Vault
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      Register protected numeral combinations (your 6-digit founder ID, Google Voice
                      number, or Social Security Number) so every permutation is actively deleted
                      from datapool records, memory vaults, and AI context. Only a non-reversible
                      one-way HMAC-SHA256 digest and masked label are saved—raw SSNs are never
                      stored in Firestore or logs.
                    </p>
                  </div>
                </div>

                <form onSubmit={(e) => void handleRegisterDatapoolExclusion(e)} className="space-y-3 p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">Combination Category</span>
                      <select
                        value={exclCategoryInput}
                        onChange={(e) =>
                          setExclCategoryInput(
                            e.target.value as DatapoolExclusionSummary['category']
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="ssn_protected">Social Security Number (Hashed Only)</option>
                        <option value="gvoice_voip">Google Voice / 7-Digit Numeral</option>
                        <option value="founder_6d">Founder 6-Digit Numeral</option>
                        <option value="custom_numeral">Custom Protected Numeral</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">Label (Optional)</span>
                      <input
                        type="text"
                        value={exclLabelInput}
                        onChange={(e) => setExclLabelInput(e.target.value)}
                        maxLength={64}
                        placeholder="e.g., Protected SSN or Google Voice"
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">
                      Protected Numeral Combination (Masked Input — Immediately Hashed &amp; Cleared)
                    </span>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        autoComplete="off"
                        value={exclValueInput}
                        onChange={(e) => setExclValueInput(e.target.value)}
                        placeholder="Enter digits to hash & purge from datapool..."
                        className="flex-1 px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900"
                      />
                      <button
                        type="submit"
                        disabled={isRegisteringExcl || !exclValueInput.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        {isRegisteringExcl ? 'Hashing...' : 'Exclude & Purge'}
                      </button>
                    </div>
                  </label>
                </form>

                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-slate-900">
                    Active Hashed Exclusions ({profile.datapoolExclusions.length})
                  </div>
                  <button
                    type="button"
                    disabled={isPurgingDatapool}
                    onClick={() => void handleRunDatapoolPurgeNow()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    {isPurgingDatapool ? 'Purging...' : 'Run Datapool Purge Now'}
                  </button>
                </div>

                {profile.datapoolExclusions.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                    Click <strong>Unite &amp; Bind OmniKey Now</strong> on the left to automatically
                    register #137-222 and (501) 396-9063, or add a protected combination above.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {profile.datapoolExclusions.map((entry) => (
                      <div
                        key={entry.id}
                        className="p-3.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-slate-900 flex items-center gap-2">
                            <span className="truncate">{entry.label}</span>
                            <span className="font-mono text-teal-700 shrink-0">{entry.masked}</span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 truncate">
                            {entry.hmacPrefix}… · {entry.category}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRemoveDatapoolExclusion(entry.id)}
                          className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:text-rose-700 hover:border-rose-200 cursor-pointer shrink-0"
                          title="Remove exclusion"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── TAB 2: 3FA PHONE VERIFICATION & VOICE MATCH BIOMETRICS ── */}
          {activeSubTab === 'security-3fa' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* Factor 2: Phone Number Verification */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Phone className="w-3.5 h-3.5 text-slate-700" />
                      <span>Factor 2 of 3 · Server-Verified OTP</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Phone Number Verification
                    </h3>
                    <p className="text-xs text-slate-600">
                      Verify your phone number with a time-limited 6-digit HMAC-hashed code. Only
                      your masked number and verification hash are stored in your private profile.
                    </p>
                  </div>
                  {profile.phoneVerified && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 shrink-0">
                      <CheckCircle2 className="w-4 h-4" /> Verified
                    </span>
                  )}
                </div>

                {profile.phoneVerified && profile.phoneMasked && (
                  <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
                    <span>
                      Verified Phone: <strong className="font-mono">{profile.phoneMasked}</strong>
                    </span>
                    <span className="font-mono text-emerald-700">SHA-256 Bound</span>
                  </div>
                )}

                <div className="space-y-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-700">
                      Mobile Number (International E.164 format)
                    </span>
                    <div className="flex gap-2">
                      <input
                        type="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="+1 555 234 5678"
                        className="flex-1 px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSendPhoneOtp()}
                        disabled={isSendingOtp || !phoneInput.trim()}
                        className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isSendingOtp ? 'Sending...' : 'Send Code'}
                      </button>
                    </div>
                  </label>

                  {otpSentInfo && (
                    <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                      <div className="text-xs text-slate-700">
                        Code active for <strong className="font-mono">{otpSentInfo.phoneMasked}</strong>{' '}
                        (valid for 5 minutes).
                      </div>
                      {otpSentInfo.previewCode && (
                        <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                          <span>
                            Enclave preview channel code:{' '}
                            <strong className="font-mono text-sm tracking-widest">
                              {otpSentInfo.previewCode}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => setOtpInput(otpSentInfo.previewCode || '')}
                            className="underline font-medium cursor-pointer shrink-0"
                          >
                            Fill Code
                          </button>
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otpInput}
                          onChange={(e) =>
                            setOtpInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                          }
                          placeholder="Enter 6-digit code"
                          className="flex-1 px-3 py-2 text-sm font-mono tracking-widest border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => void handleVerifyPhoneOtp()}
                          disabled={isVerifyingOtp || otpInput.length !== 6}
                          className="px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {isVerifyingOtp ? 'Verifying...' : 'Verify Code'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Factor 3: Voice Match Biometrics */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <AudioWaveform className="w-3.5 h-3.5 text-slate-700" />
                      <span>Factor 3 of 3 · 24-Band Acoustic Voiceprint</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Voice Match Biometrics
                    </h3>
                    <p className="text-xs text-slate-600">
                      Speak your passphrase for 3 seconds to extract a 24-band acoustic voiceprint
                      and verify identity matches on the server.
                    </p>
                  </div>
                  {profile.voiceEnrolled && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 shrink-0">
                      <Fingerprint className="w-4 h-4" /> Enrolled
                    </span>
                  )}
                </div>

                {/* Spoken Passphrase Prompt */}
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-xs text-slate-500">Spoken Passphrase</div>
                  <div className="text-sm font-medium text-slate-900">
                    “Verify my Nexus Enclave identity and bind companion{' '}
                    <span className="font-mono">{format7DigitNumber(profile.companionNumber)}</span>.”
                  </div>
                </div>

                {/* Live 16-Band Acoustic Spectrum Visualizer */}
                <div className="bg-slate-950 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {voiceBusy === 'enroll'
                        ? 'Recording enrollment voiceprint...'
                        : voiceBusy === 'verify'
                          ? 'Listening for live voice match...'
                          : 'Acoustic Voiceprint Analyzer Ready'}
                    </span>
                    <span className="font-mono tabular-nums text-teal-300">
                      {voiceBusy ? `${voiceProgressPct}%` : '24-dim L2'}
                    </span>
                  </div>
                  <div className="h-16 flex items-end justify-between gap-1.5 px-1">
                    {voiceBars.map((level, idx) => (
                      <div
                        key={idx}
                        className="flex-1 rounded-t bg-teal-400/90 transition-all duration-75"
                        style={{ height: `${Math.max(10, Math.round(level * 100))}%` }}
                      />
                    ))}
                  </div>
                </div>

                {/* Voice Match Result Readout */}
                {voiceMatchFeedback && (
                  <div
                    className={`p-3.5 rounded-lg border text-xs flex items-center justify-between ${
                      voiceMatchFeedback.matched
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <span>
                      {voiceMatchFeedback.matched ? 'Voice Biometric Match Confirmed' : 'Voice Match Below Threshold'}
                    </span>
                    <span className="font-mono tabular-nums font-semibold">
                      {(voiceMatchFeedback.score * 100).toFixed(1)}% (min{' '}
                      {(voiceMatchFeedback.threshold * 100).toFixed(0)}%)
                    </span>
                  </div>
                )}

                {profile.voiceprintHash && (
                  <div className="text-xs text-slate-500 font-mono truncate">
                    Voiceprint Hash: {profile.voiceprintHash.slice(0, 36)}…
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={voiceBusy !== null}
                    onClick={() => void handleLiveVoiceCapture('enroll')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    {profile.voiceEnrolled ? 'Re-Enroll Voiceprint' : 'Enroll Voiceprint'}
                  </button>

                  <button
                    type="button"
                    disabled={voiceBusy !== null || !profile.voiceEnrolled}
                    onClick={() => void handleLiveVoiceCapture('verify')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Verify Live Voice Match
                  </button>

                  <button
                    type="button"
                    disabled={voiceBusy !== null}
                    onClick={() => {
                      setAudioUploadMode(profile.voiceEnrolled ? 'verify' : 'enroll');
                      audioFileInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {profile.voiceEnrolled ? 'Verify Audio File' : 'Enroll Audio File'}
                  </button>
                  <input
                    ref={audioFileInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => void handleAudioFileSelected(e)}
                  />
                </div>

                {/* 3FA Assurance Banner */}
                <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-slate-600">
                    {assuranceToken ? (
                      <KeyRound className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Lock className="w-4 h-4 text-slate-400" />
                    )}
                    <span>
                      {assuranceToken
                        ? 'Signed 3FA Enclave Assurance Token held in session memory'
                        : 'Verify Factor 2 (Phone) + Factor 3 (Voice) to issue 3FA Assurance Token'}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {profile.factorsCompleted}/3
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 3: MATCHING 7-DIGIT AI COMPANION CHAT ── */}
          {activeSubTab === 'companion-chat' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col h-[560px]">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {profile.companionName}
                    </div>
                    <div className="text-xs text-slate-500">
                      Matching Pair #{formattedPairNumber} · Persona: {profile.companionPersona} ·
                      Recalling {memories.length} permanent memories
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {chatMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3">
                      <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
                        <Brain className="w-5 h-5" />
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        Connected to {profile.companionName} (#{formattedPairNumber})
                      </div>
                      <p className="text-xs text-slate-500">
                        Share preferences, architectural goals, or questions. Your companion recalls
                        every saved permanent memory across sessions and offers to save new durable
                        insights automatically.
                      </p>
                    </div>
                  ) : (
                    chatMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          msg.role === 'user' ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap ${
                            msg.role === 'user'
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-50 border border-slate-200 text-slate-800'
                          }`}
                        >
                          {msg.text}
                        </div>

                        {msg.suggestedMemory && (
                          <div className="mt-2 max-w-[85%] p-3 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-950 flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-semibold">
                                Permanent Memory Candidate: {msg.suggestedMemory.title}
                              </div>
                              <div className="text-teal-800 mt-0.5">
                                {msg.suggestedMemory.content}
                              </div>
                            </div>
                            {msg.memorySaved ? (
                              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 shrink-0">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Saved
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleSaveSuggestedMemory(msg.id)}
                                className="px-3 py-1.5 rounded-md bg-teal-700 text-white font-medium hover:bg-teal-800 shrink-0 cursor-pointer"
                              >
                                Save Permanently
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} />
                </div>

                <form
                  onSubmit={(e) => void handleSendCompanionChat(e)}
                  className="p-3.5 border-t border-slate-200 flex gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={`Message ${profile.companionName} (#${formattedPairNumber})...`}
                    className="flex-1 px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={isChatSending || !chatInput.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {isChatSending ? 'Thinking...' : 'Send'}
                  </button>
                </form>
              </div>

              {/* Right: Pinned Permanent Memories Quick Context */}
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">Active Memory Recall</h3>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('memory-vault')}
                    className="text-xs text-teal-700 hover:underline cursor-pointer"
                  >
                    Manage All
                  </button>
                </div>
                {memories.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No permanent memories saved yet. Add memories in the Permanent Memory tab or
                    chat with your companion to capture durable insights.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {memories.slice(0, 6).map((m) => (
                      <div key={m.id} className="py-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {m.title}
                          </span>
                          {m.pinned && <Pin className="w-3 h-3 text-teal-600 shrink-0" />}
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-2">{m.content}</p>
                        <div className="text-[11px] text-slate-400">
                          {m.category} · Priority {m.importance}/5
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── TAB 4: PERMANENT MEMORY VAULT ── */}
          {activeSubTab === 'memory-vault' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Add Memory Form */}
              <form
                onSubmit={(e) => void handleCreateManualMemory(e)}
                className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Add Permanent Memory</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Bound permanently to Companion #{formattedPairNumber} in Firestore.
                  </p>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Title</span>
                  <input
                    type="text"
                    value={newMemTitle}
                    onChange={(e) => setNewMemTitle(e.target.value)}
                    maxLength={160}
                    placeholder="e.g., Cryptic Mint graphing preferences"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">Category</span>
                    <select
                      value={newMemCategory}
                      onChange={(e) =>
                        setNewMemCategory(e.target.value as CompanionMemoryCategory)
                      }
                      className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      {MEMORY_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">Importance (1–5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={newMemImportance}
                      onChange={(e) =>
                        setNewMemImportance(Math.max(1, Math.min(5, Number(e.target.value) || 3)))
                      }
                      className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Memory Content</span>
                  <textarea
                    value={newMemContent}
                    onChange={(e) => setNewMemContent(e.target.value)}
                    rows={4}
                    maxLength={6000}
                    placeholder="Write the permanent fact, design rule, or project context..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">
                    Tags (comma-separated)
                  </span>
                  <input
                    type="text"
                    value={newMemTags}
                    onChange={(e) => setNewMemTags(e.target.value)}
                    placeholder="architecture, enclave, mining"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </label>

                <button
                  type="submit"
                  disabled={isSavingMemory || !newMemTitle.trim() || !newMemContent.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {isSavingMemory ? 'Saving...' : 'Save Permanent Memory'}
                </button>
              </form>

              {/* Permanent Memory Ledger */}
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={memorySearch}
                      onChange={(e) => setMemorySearch(e.target.value)}
                      placeholder="Search permanent memories..."
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
                    {MEMORY_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setMemoryCategoryFilter(cat.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          memoryCategoryFilter === cat.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredMemories.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500">
                    No matching permanent memories found. Add a memory on the left or chat with
                    Companion #{formattedPairNumber}.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredMemories.map((mem) => (
                      <div key={mem.id} className="py-4 flex items-start justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="font-medium text-slate-700 capitalize">
                              {mem.category.replace('_', ' ')}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              #{format7DigitNumber(mem.companionNumber)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Priority {mem.importance}/5</span>
                            <span aria-hidden="true">·</span>
                            <span>{mem.sourceContext}</span>
                          </div>
                          <h4 className="text-sm font-semibold text-slate-900">{mem.title}</h4>
                          <p className="text-sm text-slate-600 whitespace-pre-wrap">
                            {mem.content}
                          </p>
                          {mem.tags.length > 0 && (
                            <div className="text-xs text-slate-400">
                              Tags: {mem.tags.join(' · ')}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title={mem.pinned ? 'Unpin memory' : 'Pin memory'}
                            onClick={() => void onTogglePinMemory(mem)}
                            className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                              mem.pinned
                                ? 'bg-teal-50 border-teal-200 text-teal-700'
                                : 'border-slate-200 text-slate-500 hover:text-slate-900'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete memory"
                            onClick={() => void onDeleteMemory(mem.id)}
                            className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-700 hover:border-rose-200 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
