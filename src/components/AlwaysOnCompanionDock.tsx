import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Brain,
  CheckCircle2,
  ExternalLink,
  Headphones,
  KeyRound,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneOff,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CompanionMemoryCategory,
  CompanionMemoryRecord,
  extractLocal7Digit,
  format6DigitNumber,
  format7DigitNumber,
  UnifiedUserProfileRecord,
} from '../utils/identityProfileFirestore';

interface DockMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  viaVoip?: boolean;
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

export interface AlwaysOnCompanionDockProps {
  firebaseUser: User | null;
  profile: UnifiedUserProfileRecord | null;
  memories: CompanionMemoryRecord[];
  onOpenIdentityHub: () => void;
  onAddMemory: (
    memory: Omit<CompanionMemoryRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function createSpeechRecognition(): SpeechRecognitionLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = 'en-US';
  return rec;
}

export const AlwaysOnCompanionDock: React.FC<AlwaysOnCompanionDockProps> = ({
  firebaseUser,
  profile,
  memories,
  onOpenIdentityHub,
  onAddMemory,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<'voip' | 'chat'>('voip');
  const [messages, setMessages] = useState<DockMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  // Live full-duplex Browser VoIP call state
  const [callActive, setCallActive] = useState(false);
  const [callMuted, setCallMuted] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [callSeconds, setCallSeconds] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [micLevel, setMicLevel] = useState(0.08);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const callActiveRef = useRef(false);
  const callMutedRef = useRef(false);
  const speakerEnabledRef = useRef(true);
  const messagesRef = useRef<DockMessage[]>([]);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    callMutedRef.current = callMuted;
  }, [callMuted]);

  useEffect(() => {
    speakerEnabledRef.current = speakerEnabled;
  }, [speakerEnabled]);

  useEffect(() => {
    if (!callActive) {
      setCallSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callActive]);

  const speakText = useCallback((text: string) => {
    if (!speakerEnabledRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.03;
      utter.pitch = 1.0;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors on unsupported browsers
    }
  }, []);

  const stopVoipCall = useCallback(() => {
    callActiveRef.current = false;
    setCallActive(false);
    setLiveTranscript('');
    setMicLevel(0.08);

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  useEffect(() => {
    return () => {
      stopVoipCall();
    };
  }, [stopVoipCall]);

  const sendMessageToCompanion = useCallback(
    async (rawText: string, viaVoip: boolean) => {
      if (!firebaseUser || !profile) return;
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const userTurn: DockMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: trimmed,
        viaVoip,
        timestamp: new Date().toISOString(),
      };
      const nextHistory = [...messagesRef.current, userTurn];
      setMessages(nextHistory);
      setIsSending(true);
      setErrorText(null);

      try {
        const token = await firebaseUser.getIdToken();
        const resp = await fetch('/api/companion/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            message: trimmed,
            voipMode: viaVoip,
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

        const replyText = String(data.reply || '');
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

        setMessages((prev) => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: 'model',
            text: replyText,
            viaVoip,
            timestamp: new Date().toISOString(),
            suggestedMemory: suggested,
          },
        ]);

        if (viaVoip && replyText) {
          speakText(replyText);
        }
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : 'Companion request failed.');
      } finally {
        setIsSending(false);
      }
    },
    [firebaseUser, memories, profile, speakText]
  );

  const startVoipCall = async () => {
    if (!firebaseUser || !profile) return;
    setErrorText(null);
    setExpanded(true);
    setMode('voip');

    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        mediaStreamRef.current = stream;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const dataArr = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          if (!callActiveRef.current) return;
          analyser.getByteTimeDomainData(dataArr);
          let sum = 0;
          for (let i = 0; i < dataArr.length; i += 1) {
            const v = (dataArr[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / dataArr.length);
          setMicLevel(callMutedRef.current ? 0.04 : Math.min(1, Math.max(0.08, rms * 4.5)));
          rafRef.current = requestAnimationFrame(tick);
        };
        callActiveRef.current = true;
        setCallActive(true);
        rafRef.current = requestAnimationFrame(tick);
      } else {
        callActiveRef.current = true;
        setCallActive(true);
      }

      const rec = createSpeechRecognition();
      if (rec) {
        recognitionRef.current = rec;
        rec.onresult = (event) => {
          if (callMutedRef.current) return;
          let interim = '';
          let finalSegment = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const r = event.results[i];
            if (r.isFinal) {
              finalSegment += r[0].transcript;
            } else {
              interim += r[0].transcript;
            }
          }
          setLiveTranscript(interim.trim());
          if (finalSegment.trim()) {
            setLiveTranscript('');
            void sendMessageToCompanion(finalSegment.trim(), true);
          }
        };
        rec.onerror = (evt) => {
          if (evt.error && evt.error !== 'no-speech' && evt.error !== 'aborted') {
            setErrorText(`Voice recognition notice: ${evt.error}. You can also type below.`);
          }
        };
        rec.onend = () => {
          if (callActiveRef.current && recognitionRef.current) {
            try {
              recognitionRef.current.start();
            } catch {
              // ignore restart overlap
            }
          }
        };
        rec.start();
      } else {
        setErrorText(
          'Live browser speech recognition is unavailable in this browser; use the quick message box or Google Voice Web dialer.'
        );
      }

      const greeting = `VoIP line connected on Founder #${format6DigitNumber(profile.primarySixDigitNumber)} and Google Voice ${format7DigitNumber(profile.companionNumber)}. I'm listening.`;
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          role: 'model',
          text: greeting,
          viaVoip: true,
          timestamp: new Date().toISOString(),
        },
      ]);
      speakText(greeting);
    } catch (err) {
      stopVoipCall();
      setErrorText(
        err instanceof Error
          ? `Could not access microphone for live VoIP: ${err.message}`
          : 'Could not start live VoIP line.'
      );
    }
  };

  if (!firebaseUser || !profile || !profile.alwaysOnAssistantEnabled) {
    return null;
  }

  const sixDigitFormatted = format6DigitNumber(profile.primarySixDigitNumber);
  const voiceLineFormatted = format7DigitNumber(profile.companionNumber);
  const local7 = extractLocal7Digit(profile.companionNumber);
  const cleanE164 = profile.googleVoiceNumber || `+1${profile.companionNumber.replace(/[^0-9]/g, '')}`;
  const mins = String(Math.floor(callSeconds / 60)).padStart(2, '0');
  const secs = String(callSeconds % 60).padStart(2, '0');

  if (!expanded) {
    return (
      <div className="fixed bottom-4 left-4 z-40 flex items-center gap-2 bg-slate-950 text-white border border-slate-800 rounded-xl px-3.5 py-2 shadow-xl">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span
              className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                callActive ? 'bg-emerald-400 animate-ping' : 'bg-teal-400'
              }`}
            />
            <span
              className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                callActive ? 'bg-emerald-400' : 'bg-teal-400'
              }`}
            />
          </span>
          <div className="leading-tight">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <span>{profile.companionName}</span>
              <span className="font-mono text-teal-300">#{sixDigitFormatted}</span>
            </div>
            <div className="text-[11px] text-slate-400 font-mono">
              {callActive ? `VoIP Live · ${mins}:${secs}` : `VoIP ${voiceLineFormatted}`}
            </div>
          </div>
        </button>

        <div className="h-6 w-px bg-slate-800 mx-0.5" />

        <button
          type="button"
          onClick={() => (callActive ? stopVoipCall() : void startVoipCall())}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            callActive
              ? 'bg-rose-600 hover:bg-rose-700 text-white'
              : 'bg-teal-600 hover:bg-teal-500 text-white'
          }`}
          title={callActive ? 'End VoIP Call' : 'Start Live VoIP Call'}
        >
          {callActive ? <PhoneOff className="w-3.5 h-3.5" /> : <PhoneCall className="w-3.5 h-3.5" />}
          <span>{callActive ? 'End' : 'VoIP'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-4 left-4 z-40 w-[min(420px,calc(100vw-2rem))] bg-white border border-slate-300 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[min(620px,calc(100vh-5rem))]">
      {/* Header */}
      <div className="bg-slate-950 text-white px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-teal-400 shrink-0" />
            <span className="truncate">{profile.companionName}</span>
            <span className="font-mono text-teal-300 shrink-0">#{sixDigitFormatted}</span>
          </div>
          <div className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
            Google Voice {voiceLineFormatted} · 7d {local7} · {profile.omniKeyBound ? 'OmniKey Unified' : 'OmniKey Ready'}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenIdentityHub}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            title="Open Unified Profile & OmniKey Settings"
          >
            <KeyRound className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            title="Minimize Always-On Dock"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('voip')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
              mode === 'voip' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            VoIP Line
          </button>
          <button
            type="button"
            onClick={() => setMode('chat')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
              mode === 'chat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Assistant Chat
          </button>
        </div>
        <span className="text-[11px] text-slate-500 flex items-center gap-1">
          <Brain className="w-3 h-3 text-teal-600" />
          {memories.length} memories
        </span>
      </div>

      {/* VoIP Call Console Strip */}
      {mode === 'voip' && (
        <div className="p-3.5 bg-slate-900 text-white space-y-3 border-b border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold flex items-center gap-2">
                <span>{callActive ? 'Full-Duplex VoIP Active' : 'Google Voice & Browser VoIP Ready'}</span>
                {callActive && (
                  <span className="font-mono text-emerald-400 tabular-nums">
                    {mins}:{secs}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400">
                Direct Line: <span className="font-mono text-slate-200">{cleanE164}</span> · Founder{' '}
                <span className="font-mono text-teal-300">#{sixDigitFormatted}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => (callActive ? stopVoipCall() : void startVoipCall())}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                callActive
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {callActive ? <PhoneOff className="w-3.5 h-3.5" /> : <PhoneCall className="w-3.5 h-3.5" />}
              {callActive ? 'Hang Up' : 'Connect VoIP'}
            </button>
          </div>

          {/* Live mic bar + controls */}
          <div className="flex items-center gap-2">
            <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  callActive ? 'bg-emerald-400' : 'bg-slate-600'
                }`}
                style={{ width: `${Math.round(micLevel * 100)}%` }}
              />
            </div>
            <button
              type="button"
              disabled={!callActive}
              onClick={() => setCallMuted((m) => !m)}
              className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title={callMuted ? 'Unmute Mic' : 'Mute Mic'}
            >
              {callMuted ? <MicOff className="w-3.5 h-3.5 text-rose-400" /> : <Mic className="w-3.5 h-3.5 text-teal-300" />}
            </button>
            <button
              type="button"
              onClick={() => setSpeakerEnabled((s) => !s)}
              className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 cursor-pointer"
              title={speakerEnabled ? 'Mute AI Voice' : 'Enable AI Voice'}
            >
              {speakerEnabled ? <Volume2 className="w-3.5 h-3.5 text-teal-300" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
            </button>
          </div>

          {liveTranscript && (
            <div className="text-xs text-teal-200 bg-slate-800/80 rounded-md px-2.5 py-1.5 italic">
              Listening: “{liveTranscript}”
            </div>
          )}

          {/* Direct Google Voice / Carrier Launchers */}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
            <a
              href="https://voice.google.com/u/0/calls"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              <ExternalLink className="w-3 h-3" />
              Google Voice Web
            </a>
            <a
              href={`tel:${cleanE164}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              <Phone className="w-3 h-3" />
              Dial {voiceLineFormatted}
            </a>
            <a
              href={`sms:${cleanE164}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              <MessageSquare className="w-3 h-3" />
              SMS Bridge
            </a>
          </div>
        </div>
      )}

      {errorText && (
        <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
          <span>{errorText}</span>
          <button
            type="button"
            onClick={() => setErrorText(null)}
            className="underline text-[11px] shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Conversation / VoIP Transcript Feed */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-white min-h-[180px]">
        {messages.length === 0 ? (
          <div className="text-center py-6 space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <ShieldCheck className="w-4 h-4 text-teal-600" />
              Always-On Companion Ready
            </div>
            <p className="text-xs text-slate-500 max-w-xs mx-auto">
              Start a hands-free VoIP call above or type any request below. Protected datapool
              combinations are automatically scrubbed before every turn.
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[88%] rounded-xl px-3 py-2 text-xs whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-800 border border-slate-200'
                }`}
              >
                {m.text}
              </div>
              {m.suggestedMemory && (
                <div className="mt-1.5 max-w-[88%] p-2 rounded-lg bg-teal-50 border border-teal-200 text-[11px] text-teal-950 flex items-center justify-between gap-2">
                  <span className="truncate font-medium">Memory: {m.suggestedMemory.title}</span>
                  {m.memorySaved ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 shrink-0">
                      <CheckCircle2 className="w-3 h-3" /> Saved
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (!m.suggestedMemory) return;
                        void onAddMemory({
                          companionNumber: profile.companionNumber,
                          category: m.suggestedMemory.category,
                          title: m.suggestedMemory.title,
                          content: m.suggestedMemory.content,
                          importance: m.suggestedMemory.importance,
                          pinned: m.suggestedMemory.importance >= 4,
                          sourceContext: `Always-On VoIP #${sixDigitFormatted}`,
                          tags: m.suggestedMemory.tags,
                        }).then(() => {
                          setMessages((prev) =>
                            prev.map((x) => (x.id === m.id ? { ...x, memorySaved: true } : x))
                          );
                        });
                      }}
                      className="px-2 py-0.5 rounded bg-teal-700 text-white font-medium shrink-0 cursor-pointer"
                    >
                      Save
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={listEndRef} />
      </div>

      {/* Quick Text Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!inputText.trim() || isSending) return;
          const t = inputText;
          setInputText('');
          void sendMessageToCompanion(t, mode === 'voip' && callActive);
        }}
        className="p-2.5 border-t border-slate-200 bg-slate-50 flex items-center gap-2"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={`Ask ${profile.companionName} (#${sixDigitFormatted})...`}
          className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
        />
        <button
          type="submit"
          disabled={isSending || !inputText.trim()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
        >
          <Send className="w-3 h-3" />
          {isSending ? '...' : 'Send'}
        </button>
      </form>
    </div>
  );
};
