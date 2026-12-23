'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Phone, PhoneOff, PhoneMissed, Mic, MicOff, PhoneCall, Headphones, Minimize2, Maximize2, Loader2, ShieldAlert, GripHorizontal, X, RotateCcw, Clock, Volume2, VolumeX, PhoneForwarded, SkipForward } from 'lucide-react';
import Draggable from 'react-draggable';
import ActiveCallPanel from './ActiveCallPanel';
import { getRecentCalls } from '@/app/actions/team';
import { createClient } from '@/utils/supabase/client';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { incomingMatchesOutboundRoom, shouldAutoAnswerOutbound } from '@/app/api/plivo/outbound-intent';
import { createIncomingCallGuard, incomingCallUuid } from '@/lib/softphoneIncomingCall';
import { createSoftphoneConnectionRecovery } from '@/lib/softphoneConnectionRecovery';
import { useSoftphoneContacts } from './useSoftphoneContacts';
import { useIncomingRingtone } from './useIncomingRingtone';
import styles from './Softphone.module.css';

// Web Audio API tone generator for instant audio cues
// Authentic Indian Standard Telecom Ringback Tone Generator (400 Hz + 450 Hz Dual Frequency)
// Cadence: 0.4s ON, 0.2s OFF, 0.4s ON, 2.0s OFF (Classic "trr-trr.........trr-trr" telephone ringing tone)
class IndianRingbackController {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.timer = null;
    this.safetyTimer = null;
    this.isPlaying = false;
    this.activeRoom = null;
  }

  _burst(startTime) {
    if (!this.ctx || this.ctx.state === 'closed' || !this.masterGain || !this.isPlaying) return;
    try {
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(400, startTime);
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(450, startTime);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.masterGain);

      const dur = 0.4;
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(0.35, startTime + 0.025);
      gain.gain.setValueAtTime(0.35, startTime + dur - 0.025);
      gain.gain.linearRampToValueAtTime(0.0001, startTime + dur);

      osc1.start(startTime);
      osc2.start(startTime);
      osc1.stop(startTime + dur);
      osc2.stop(startTime + dur);
    } catch (e) {}
  }

  unlock() {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx || this.ctx.state === 'closed') {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
    } catch (e) {}
  }

  start(roomName) {
    if (typeof window === 'undefined') return;
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.activeRoom = roomName || null;

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx || this.ctx.state === 'closed') {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }

      if (this.masterGain) {
        try { this.masterGain.disconnect(); } catch (e) {}
      }
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.6, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);

      const schedule = () => {
        if (!this.isPlaying || !this.ctx || this.ctx.state === 'closed') return;
        const now = this.ctx.currentTime;
        this._burst(now);
        this._burst(now + 0.6);
        this.timer = setTimeout(schedule, 3000);
      };

      schedule();

      // 35s Hard Safety Cutoff: never ring past telecom timeout
      if (this.safetyTimer) clearTimeout(this.safetyTimer);
      this.safetyTimer = setTimeout(() => {
        this.stop(roomName);
      }, 35000);
    } catch (e) {
      console.warn("Ringback audio error:", e);
    }
  }

  stop(roomName) {
    this.isPlaying = false;
    this.activeRoom = null;

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.safetyTimer) {
      clearTimeout(this.safetyTimer);
      this.safetyTimer = null;
    }
    if (this.masterGain) {
      try {
        this.masterGain.gain.setValueAtTime(0, this.ctx?.currentTime || 0);
        this.masterGain.disconnect();
      } catch (e) {}
      this.masterGain = null;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      try {
        this.ctx.close();
      } catch (e) {}
      this.ctx = null;
    }
  }
}

// Global browser tab singleton
const globalRingController = typeof window !== 'undefined'
  ? (window.__crm_ringback_controller || (window.__crm_ringback_controller = new IndianRingbackController()))
  : new IndianRingbackController();

if (typeof window !== 'undefined') {
  window.__crm_stop_all_ringing = (room) => globalRingController.stop(room);
}

const SOFTPHONE_VERSION = 'v2.27';

// The SDK appends JSON strings synchronously, including during its import/login.
// Storage objects treat instance assignments as stored keys, so scope the
// method guard by both receiver and key, and restore it on final unmount.
let plivoLogGuard;
function protectPlivoLogs() {
  if (plivoLogGuard) {
    plivoLogGuard.users++;
    return plivoLogGuard.release;
  }
  try {
    const storage = window.localStorage;
    const proto = Object.getPrototypeOf(storage);
    const original = proto.setItem;
    if (typeof original !== 'function') return () => {};
    const key = 'PlivoLogStorage';
    function guardedSetItem(name, value) {
      if (this !== storage || name !== key) return original.apply(this, arguments);
      try {
        const parsed = JSON.parse(value);
        // Keep the newest lines and always leave the SDK valid JSON to parse.
        const tail = typeof parsed === 'string' ? parsed.slice(-32768) : '';
        const json = JSON.stringify(tail);
        original.call(storage, key, json.length <= 65536 ? json : JSON.stringify(tail.slice(-10000)));
      } catch {
        // Invalid old logs and exhausted storage must not interrupt SIP callbacks.
        try { storage.removeItem(key); } catch { /* storage disabled */ }
      }
    }
    proto.setItem = guardedSetItem;
    const guard = { users: 1, release() {
      if (--guard.users !== 0) return;
      if (proto.setItem === guardedSetItem) proto.setItem = original;
      plivoLogGuard = null;
    } };
    plivoLogGuard = guard;
    try {
      const previous = storage.getItem(key);
      if (previous !== null) guardedSetItem.call(storage, key, previous);
    } catch { /* Keep cleanup available if reading storage is restricted. */ }
    return guard.release;
  } catch { return () => {}; }
}

function protectSpeakerOutput(client, notify) {
  const speakers = client.audio?.speakerDevices;
  const media = window.navigator?.mediaDevices;
  if (!speakers?.set || !media?.enumerateDevices) return () => {};
  let outputs = new Set(), generation = 0;
  const elements = () => document.querySelectorAll('[data-devicetype="speakerDevice"]');
  const useDefault = () => {
    for (const element of elements()) {
      if (!element.sinkId || element.sinkId === 'default' || !element.setSinkId) continue;
      notify('Speaker unavailable. Switching to the default speaker.');
      void Promise.resolve().then(() => element.setSinkId(''))
        .catch(() => notify('Check your default speaker and browser audio permissions.'));
    }
    return true;
  };
  const refresh = async () => {
    const request = ++generation;
    try {
      const devices = await media.enumerateDevices();
      if (generation !== request) return;
      outputs = new Set(devices.filter(d => d.kind === 'audiooutput' && d.deviceId).map(d => d.deviceId));
      if ([...elements()].some(el => el.sinkId && el.sinkId !== 'default' && !outputs.has(el.sinkId))) useDefault();
    } catch { /* Keep browser default when enumeration is restricted. */ }
  };
  // Do not set a synthetic "default" ID on browsers that omit it.
  client.audio.speakerDevices = { ...speakers, set(id) {
    if (typeof id !== 'string' || !id.trim() || id === 'default' || !outputs.has(id)) return useDefault();
    return speakers.set(id) === false ? useDefault() : true;
  } };
  void refresh();
  media.addEventListener?.('devicechange', refresh);
  return () => {
    generation++;
    media.removeEventListener?.('devicechange', refresh);
    client.audio.speakerDevices = speakers;
  };
}

function saveSoftphonePreference(key, value) {
  try { localStorage.setItem(key, value); } catch { /* Optional UI preference. */ }
}

const LAUNCHER_STATE_EVENT = 'crm:softphone-launcher-state';
const LAUNCHER_REQUEST_EVENT = 'crm:softphone-launcher-request';
const LAUNCHER_RETRY_EVENT = 'crm:softphone-launcher-retry';

function notifySoftphoneLauncher(type, detail) {
  try { window.dispatchEvent(new CustomEvent(type, { detail })); } catch { /* Launcher feedback must not affect a call. */ }
}

// Display-only header control. The mounted widget remains the sole SDK owner.
export function SoftphoneHeaderLauncher({ userId }) {
  const [launcherState, setLauncherState] = useState(null);
  const state = launcherState?.userId === userId ? launcherState : null;
  const profileState = state?.profileState || 'loading';
  const connection = state?.connectionState || 'offline';
  const loading = profileState === 'loading';
  const retry = profileState === 'error';
  const unavailable = profileState === 'unavailable';
  const label = loading ? 'Loading CRM Softphone' : retry ? 'Retry loading CRM Softphone'
    : unavailable ? 'CRM Softphone unavailable' : 'Open CRM Softphone';

  useEffect(() => {
    if (!userId) return;
    const update = event => {
      const detail = event.detail;
      if (detail?.userId !== userId || !['loading', 'error', 'ready', 'unavailable'].includes(detail.profileState)) return;
      const next = { userId, profileState: detail.profileState,
        connectionState: ['offline', 'connecting', 'online', 'error'].includes(detail.connectionState) ? detail.connectionState : 'offline',
        isOpen: detail.isOpen === true };
      setLauncherState(previous => previous?.userId === next.userId && previous.profileState === next.profileState &&
        previous.connectionState === next.connectionState && previous.isOpen === next.isOpen ? previous : next);
    };
    window.addEventListener(LAUNCHER_STATE_EVENT, update);
    notifySoftphoneLauncher(LAUNCHER_REQUEST_EVENT, { userId });
    return () => window.removeEventListener(LAUNCHER_STATE_EVENT, update);
  }, [userId]);

  return (
    <div className={`${styles.launcherRoot} ${styles.headerLauncher}`}>
      <button
        type="button"
        className={`header-icon-btn ${styles.launcherButton} ${styles.headerLauncherButton}`}
        disabled={!userId || loading || unavailable}
        aria-busy={loading}
        aria-expanded={state?.isOpen === true}
        aria-label={label}
        title={profileState === 'ready' ? `Open CRM Softphone (${connection})` : label}
        onClick={() => {
          if (!userId || loading || unavailable) return;
          notifySoftphoneLauncher(retry ? LAUNCHER_RETRY_EVENT : 'open-softphone', { userId });
        }}
      >
        {loading ? <Loader2 size={17} className="spin" /> : retry ? <ShieldAlert size={17} /> : <PhoneCall size={17} />}
        {!loading && <span className={styles.statusDot} data-state={retry ? 'error' : connection} aria-hidden="true" />}
        <span className={styles.headerLauncherFeedback} role="status">{label}</span>
      </button>
    </div>
  );
}

function readIncomingRoutingToken(headers) {
  const values = Object.fromEntries(Object.entries(headers || {}).map(([key, value]) =>
    [key.toLowerCase().replace(/^(?:x-ph-)+/, '').replace(/^x-/, ''), value]));
  // Retain compatibility with invitations carrying the original single header.
  if (values.crminboundparts === undefined) return String(values.crminbound || '');
  if (!/^[1-8]$/.test(String(values.crminboundparts))) return '';
  const parts = Array.from({ length: Number(values.crminboundparts) }, (_, index) => values[`crminbound${index + 1}`]);
  return parts.every(part => typeof part === 'string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(part)) ? parts.join('') : '';
}

function readCachedEndpointId(userId, reference) {
  try {
    if (typeof window === 'undefined') return null;
    const cached = JSON.parse(window.sessionStorage.getItem(`crm_softphone_endpoint_v1_${userId}`) || 'null');
    return cached?.reference === reference && cached.expiresAt > Date.now() && /^[0-9]+$/.test(cached.endpointId)
      ? cached.endpointId : null;
  } catch {
    return null;
  }
}

// Pre-warm SpeechSynthesis voices on page load
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  try {
    window.speechSynthesis.getVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = () => {
        try { window.speechSynthesis.getVoices(); } catch (e) {}
      };
    }
  } catch (e) {}
}

// Web Audio API tone generator for instant audio cues
function playAudioTone(type) {
  if (typeof window === 'undefined') return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (type === 'rejected') {
      [0, 0.14, 0.28].forEach((delay, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(520 - idx * 80, ctx.currentTime + delay);
        gain.gain.setValueAtTime(0.35, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + delay + 0.12);
        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + 0.12);
      });
    } else if (type === 'busy') {
      [0, 0.18, 0.36].forEach((delay) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'square';
        osc.frequency.setValueAtTime(480, ctx.currentTime + delay);
        gain.gain.setValueAtTime(0.3, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + delay + 0.12);
        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + 0.12);
      });
    } else if (type === 'switched_off') {
      [0, 0.16, 0.32].forEach((delay, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(380 - idx * 50, ctx.currentTime + delay);
        gain.gain.setValueAtTime(0.35, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + delay + 0.14);
        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + 0.14);
      });
    } else if (type === 'disconnect') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(150, ctx.currentTime + 0.2);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.22);
    }
  } catch (e) {
    console.warn("AudioContext tone error:", e);
  }
}

// Web Speech API Voice Announcer for Hindi / Indian English voice announcement
function speakOutcome(hindiText, englishText) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
    }

    setTimeout(() => {
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }

        const voices = window.speechSynthesis.getVoices() || [];
        const hindiVoice = voices.find(v => v.lang === 'hi-IN' || v.lang.startsWith('hi'));
        const indianVoice = voices.find(v => v.lang === 'en-IN');
        const fallbackVoice = voices.length > 0 ? voices[0] : null;

        let selectedVoice = null;
        let selectedLang = 'en-US';
        let textToSpeak = englishText || hindiText;

        if (hindiVoice) {
          selectedVoice = hindiVoice;
          selectedLang = 'hi-IN';
          textToSpeak = hindiText || englishText;
        } else if (indianVoice) {
          selectedVoice = indianVoice;
          selectedLang = 'en-IN';
          textToSpeak = hindiText || englishText;
        } else {
          // On Windows with standard English voices (Microsoft David, Mark, Zira, etc.),
          // setting lang: 'hi-IN' throws language-unavailable error and silences the audio.
          // Using fallbackVoice.lang and clear English phrasing ensures loud, 100% reliable voice output.
          selectedVoice = fallbackVoice;
          selectedLang = fallbackVoice?.lang || 'en-US';
          textToSpeak = englishText || hindiText;
        }

        const utterance = new SpeechSynthesisUtterance(textToSpeak);
        utterance.rate = 0.95;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;
        if (selectedVoice) utterance.voice = selectedVoice;
        utterance.lang = selectedLang;

        // Prevent V8 Garbage Collection bug in Chrome
        window.__crm_speech_utterance = utterance;
        utterance.onend = () => {
          window.__crm_speech_utterance = null;
        };
        utterance.onerror = (e) => {
          console.warn("SpeechSynthesis error:", e?.error || e);
          window.__crm_speech_utterance = null;
        };

        window.speechSynthesis.speak(utterance);
      } catch (innerErr) {
        console.warn("SpeechSynthesis inner speak error:", innerErr);
      }
    }, 200);
  } catch (e) {
    console.warn("Speech synthesis error:", e);
  }
}

export default function GlobalSoftphoneWidget({ userId, launcherPlacement = 'floating', tenantId = null, adminCompanyFilter = 'All' }) {
  const [isMinimized, setIsMinimized] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('softphone_minimized');
        if (saved !== null) return saved === 'true';
      } catch (e) {}
    }
    return false;
  });

  const [isHidden, setIsHidden] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('softphone_hidden');
        if (saved !== null) return saved === 'true';
      } catch (e) {}
    }
    return true; // Default to docked pill so softphone never intrudes or flashes on refresh
  });

  const supabase = createClient();
  const [plivoClient, setPlivoClient] = useState(null);
  const [connectionState, setConnectionState] = useState('offline'); // offline, connecting, online, error
  const [errorMessage, setErrorMessage] = useState('');
  const [activeCall, setActiveCall] = useState(null);
  const [optimisticCall, setOptimisticCall] = useState(null);
  const [incomingCall, setIncomingCall] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [activeSession, setActiveSession] = useState(null);
  const hasActiveSession = !!activeSession;
  const activeSessionStatus = activeSession?.status;
  const customerAnswerTime = activeSession?.customer_answer_time;
  const activeCallDirection = activeCall?.direction;
  const [callAnnouncement, setCallAnnouncement] = useState(null);
  const [sdkStatus, setSdkStatus] = useState({ isRegistered: false, isConnected: false });
  const [agentDataState, setAgentData] = useState(null);
  const agentData = agentDataState?.user_id && agentDataState.user_id !== userId ? null : agentDataState;
  // Dialer state
  const [customerNumber, setCustomerNumber] = useState('');
  const [callingMode, setCallingMode] = useState('browser_webrtc');
  const [agentMobile, setAgentMobile] = useState('');
  const [position, setPosition] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const savedPos = localStorage.getItem('softphone_position');
        if (savedPos) {
          const parsed = JSON.parse(savedPos);
          if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
            return { x: parsed.x, y: parsed.y };
          }
        }
      } catch (e) {}
    }
    return { x: 0, y: 0 };
  });

  const durationTimerRef = useRef(null);
  const plivoClientRef = useRef(null);
  const connectionRecoveryRef = useRef(null);
  const incomingGuardRef = useRef(createIncomingCallGuard());
  const incomingRoutingRef = useRef({ inFlight: null, handled: new Map() });
  const nodeRef = useRef(null);
  const callShortcutControlsRef = useRef(null);
  const activeSessionRef = useRef(null);
  const optimisticCallRef = useRef(null);
  const pendingOutboundCallRef = useRef(null);
  const startCallInFlightRef = useRef(null);
  const cancelledOutboundRoomsRef = useRef(new Set());
  const agentDataRef = useRef(null);
  const announcementTimerRef = useRef(null);
  const handleSessionTerminationAnnouncementRef = useRef(null);
  const lastAnnouncedRoomRef = useRef(null);
  const recentEndedSessionRef = useRef(null);
  const pendingOutcomeRoomsRef = useRef(new Set());
  const announcedOutcomeRoomsRef = useRef(new Set());

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  useEffect(() => {
    optimisticCallRef.current = optimisticCall;
  }, [optimisticCall]);

  useEffect(() => {
    agentDataRef.current = agentData;
  }, [agentData]);

  const stopRingingAudio = useCallback((roomName) => {
    const target = roomName || activeSessionRef.current?.room_name || optimisticCallRef.current?.roomName;
    globalRingController.stop(target);
  }, []);

  useEffect(() => {
    return () => {
      globalRingController.stop();
    };
  }, []);

  const triggerAnnouncement = useCallback(({ type, title, subtitle, speech, speechEnglish, customerNumber }) => {
    setIsHidden(false);
    stopRingingAudio();

    if (type === 'rejected') playAudioTone('rejected');
    else if (type === 'busy') playAudioTone('busy');
    else if (type === 'switched_off') playAudioTone('switched_off');
    else if (type === 'no_answer') playAudioTone('rejected');
    else playAudioTone('disconnect');

    if (speech || speechEnglish) {
      speakOutcome(speech, speechEnglish);
    }

    setCallAnnouncement({
      type,
      title,
      subtitle,
      customerNumber,
      timestamp: Date.now()
    });

    if (announcementTimerRef.current) clearTimeout(announcementTimerRef.current);
    announcementTimerRef.current = setTimeout(() => {
      setCallAnnouncement(null);
    }, 12000);
  }, [stopRingingAudio]);

  const hangupCall = useCallback(async () => {
    connectionRecoveryRef.current?.cancelWait();
    const currentRoom = activeSessionRef.current?.room_name || optimisticCallRef.current?.roomName;
    if (currentRoom) {
      recentEndedSessionRef.current = { roomName: currentRoom, session: activeSessionRef.current, time: Date.now() };
    }
    if (currentRoom && startCallInFlightRef.current === currentRoom) {
      cancelledOutboundRoomsRef.current.add(currentRoom);
      setTimeout(() => cancelledOutboundRoomsRef.current.delete(currentRoom), 120000);
    }

    // Stop ringback audio immediately
    stopRingingAudio();

    // 1. INSTANT UI RESET (0 ms latency!)
    setActiveCall(null);
    setActiveSession(null);
    setOptimisticCall(null);
    optimisticCallRef.current = null;
    pendingOutboundCallRef.current = null;
    setIncomingCall(null);
    setCallDuration(0);

    // Stop duration timer immediately
    if (durationTimerRef.current) {
      clearInterval(durationTimerRef.current);
    }

    // Play instant disconnect tone
    playAudioTone('disconnect');

    // 2. Hangup WebRTC client immediately
    if (plivoClientRef.current) {
      try {
        plivoClientRef.current.hangup();
      } catch (e) {
        console.error("Error during WebRTC hangup:", e);
      }
    }

    // 3. Inform backend to terminate conference and cancel any ringing customer leg immediately
    if (currentRoom) {
      try {
        fetch('/api/plivo/controls/hangup-conference', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomName: currentRoom })
        }).catch(err => console.error("Error ending conference:", err));
      } catch (e) {
        console.error(e);
      }
    }

    if (typeof window !== 'undefined') {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('crm:call-ended', { detail: { roomName: currentRoom } }));
      }, 700);
    }
  }, [stopRingingAudio]);

  const updateActiveSession = useCallback((newSession) => {
    if (newSession && (newSession.status === 'connected' || newSession.customer_answer_time)) {
      stopRingingAudio();
    }

    setActiveSession(prev => {
      if (!prev && !newSession) return null;
      if (!prev && newSession) return newSession;
      if (prev && !newSession) {
        // Session ended from backend! Clean up local browser call WITHOUT re-calling hangup API
        if (plivoClientRef.current) {
          try { plivoClientRef.current.hangup(); } catch (e) {}
        }
        setActiveCall(null);
        if (!optimisticCallRef.current || (Date.now() - (optimisticCallRef.current.startTime || 0) > 25000)) {
          setOptimisticCall(null);
        }
        setCallDuration(0);
        stopRingingAudio();
        if (typeof window !== 'undefined') {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('crm:call-ended', { detail: { session: prev } }));
          }, 700);
        }
        return null;
      }
      if (prev.id === newSession.id && prev.status === newSession.status && prev.customer_member_id === newSession.customer_member_id) {
        return prev;
      }
      if (prev.id === newSession.id) {
        const order = ['initiated', 'ringing', 'agent_answered', 'customer_ringing', 'connected', 'ended'];
        const previousStage = order.indexOf(prev.status);
        const nextStage = order.indexOf(newSession.status);
        if (previousStage >= 0 && nextStage >= 0 && nextStage < previousStage) return prev;
      }
      return newSession;
    });
  }, [stopRingingAudio]);

  // Auto-stop ringing immediately as soon as activeSession is connected or answered
  useEffect(() => {
    if (hasActiveSession && (activeSessionStatus === 'connected' || customerAnswerTime)) {
      stopRingingAudio();
    }
  }, [hasActiveSession, activeSessionStatus, customerAnswerTime, stopRingingAudio]);

  const [bounds, setBounds] = useState({ left: -1000, top: -1000, right: 12, bottom: 12 });
  const [endpointIdLookup, setEndpointIdLookup] = useState(null);
  const [profileLoad, setProfileLoad] = useState(null);
  const [profileReloadAttempt, setProfileReloadAttempt] = useState(0);
  const [incomingOptions, setIncomingOptions] = useState(null);
  const [incomingActionState, setIncomingActionState] = useState(null);
  const [incomingOptionsRetry, setIncomingOptionsRetry] = useState(0);
  const [incomingAgentPicker, setIncomingAgentPicker] = useState(null);
  const [directCallChoice, setDirectCallChoice] = useState(null);
  const directCallOriginRef = useRef(null);
  const directChoiceRef = useRef(null);
  const directChoiceScope = `${tenantId || ''}:${userId || ''}`;
  const dialScopeRef = useRef(null);
  useEffect(() => {
    dialScopeRef.current = { scope: directChoiceScope, branch: adminCompanyFilter };
    return () => { dialScopeRef.current = null; };
  }, [directChoiceScope, adminCompanyFilter]);
  const closeDirectChoice = () => {
    directChoiceRef.current = null;
    setDirectCallChoice(null);
    const origin = directCallOriginRef.current;
    directCallOriginRef.current = null;
    if (origin?.isConnected) origin.focus?.();
  };
  const profileLoadState = profileLoad?.userId === userId ? profileLoad.status : 'loading';
  const contactFor = useSoftphoneContacts(agentData?.id ? userId : null, [
    incomingCall?.callerNumber, activeSession?.customer_number, optimisticCall?.customerNumber,
    activeCall?.direction === 'inbound' ? activeCall.remote : null
  ], agentData?.id || '');
  const incomingRingtone = useIncomingRingtone(agentData?.id ? userId : null,
    connectionState === 'online' ? incomingCallUuid(incomingCall) : null);
  const incomingUuid = incomingCallUuid(incomingCall);
  const incomingToken = readIncomingRoutingToken(incomingCall?.extraHeaders);
  const routingOptions = incomingOptions?.uuid === incomingUuid && incomingOptions.userId === userId && incomingOptions.token === incomingToken ? incomingOptions : null;
  const incomingActionPending = incomingActionState?.uuid === incomingUuid && incomingActionState.userId === userId &&
    ['pending', 'unconfirmed'].includes(incomingActionState.status);
  const showIncomingAgents = incomingAgentPicker?.uuid === incomingUuid && incomingAgentPicker.userId === userId;
  const incomingAgents = routingOptions?.agents || [];
  useEffect(() => () => { incomingRoutingRef.current.inFlight = null; }, [userId]);
  useEffect(() => {
    if (incomingActionState?.status !== 'success') return;
    const feedback = incomingActionState;
    const timer = setTimeout(() => setIncomingActionState(previous => previous === feedback ? null : previous), 5000);
    return () => clearTimeout(timer);
  }, [incomingActionState]);
  useEffect(() => {
    if (!incomingUuid || !incomingToken || !userId) return;
    let cancelled = false, retryTimer = null, activeController = null;
    const loadIncomingOptions = async (attempt = 1) => {
      const controller = new AbortController();
      activeController = controller;
      const deadline = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch('/api/plivo/incoming-control', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'options', token: incomingToken, userId }), signal: controller.signal
        });
        const result = await response.json();
        if (!response.ok) {
          const error = new Error(result.error || 'Call options could not be loaded.');
          error.retryable = response.status === 429 || response.status >= 500;
          throw error;
        }
        if (!cancelled) setIncomingOptions({ uuid: incomingUuid, userId, token: incomingToken, ...result });
      } catch (error) {
        if (cancelled) return;
        if (attempt < 2 && error.retryable !== false) {
          setIncomingOptions({ uuid: incomingUuid, userId, token: incomingToken, retrying: true, error: 'Connection interrupted. Retrying call options…' });
          retryTimer = setTimeout(() => loadIncomingOptions(attempt + 1), 500);
        } else {
          setIncomingOptions({ uuid: incomingUuid, userId, token: incomingToken, error: error.message || 'Call options could not be loaded.' });
        }
      } finally {
        clearTimeout(deadline);
        if (activeController === controller) activeController = null;
      }
    };
    loadIncomingOptions();
    return () => { cancelled = true; clearTimeout(retryTimer); activeController?.abort(); };
  }, [incomingUuid, incomingToken, userId, incomingOptionsRetry]);
  const assignedEndpointKey = String(agentData?.plivo_endpoint_key || '').trim();
  const endpointReference = JSON.stringify([userId, agentData?.id, assignedEndpointKey, agentData?.plivo_username, agentData?.plivo_sip_uri]);
  const displayEndpointId = /^[0-9]+$/.test(assignedEndpointKey)
    ? assignedEndpointKey
    : (endpointIdLookup?.reference === endpointReference ? endpointIdLookup.endpointId : null);

  // Dynamically calculate strict screen boundaries based on current window size and widget dimensions
  const updateBounds = useCallback(() => {
    if (typeof window === 'undefined') return;
    const el = nodeRef.current;
    const width = el?.offsetWidth || (isMinimized ? 280 : 380);
    const height = el?.offsetHeight || (isMinimized ? 50 : 520);
    const margin = 8; // Keep at least 8px padding from all viewport edges

    const minX = -(window.innerWidth - width - 20 - margin);
    const minY = -(window.innerHeight - height - 20 - margin);
    const maxX = 20 - margin;
    const maxY = 20 - margin;

    setBounds({ left: minX, top: minY, right: maxX, bottom: maxY });
  }, [isMinimized]);

  useEffect(() => {
    updateBounds();
    window.addEventListener('resize', updateBounds);
    return () => window.removeEventListener('resize', updateBounds);
  }, [updateBounds]);

  // Keep saved position clamped within screen boundaries on mount or resize
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const savedPos = localStorage.getItem('softphone_position');
        if (savedPos) {
          const parsed = JSON.parse(savedPos);
          if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
            const width = isMinimized ? 280 : 380;
            const height = isMinimized ? 50 : 520;
            const margin = 8;
            const minX = -(window.innerWidth - width - 20 - margin);
            const minY = -(window.innerHeight - height - 20 - margin);
            const maxX = 20 - margin;
            const maxY = 20 - margin;
            const safeX = Math.max(minX, Math.min(maxX, parsed.x));
            const safeY = Math.max(minY, Math.min(maxY, parsed.y));
            if (safeX !== parsed.x || safeY !== parsed.y) {
              setPosition({ x: safeX, y: safeY });
            }
          }
        }
      } catch (e) {
        console.error("Error clamping softphone position:", e);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isMinimized]);

  // Listen for custom events to toggle or open softphone from anywhere in the app
  useEffect(() => {
    const handleOpen = (e) => {
      setIsHidden(false);
      setIsMinimized(false);
      saveSoftphonePreference('softphone_hidden', 'false');
      if (e?.detail?.number) {
        const clean = String(e.detail.number).replace(/[^0-9]/g, '').slice(-10);
        if (clean.length === 10) {
          setCustomerNumber(clean);
        }
      }
    };
    const handleToggle = () => {
      setIsHidden(prev => {
        const next = !prev;
        saveSoftphonePreference('softphone_hidden', String(next));
        return next;
      });
    };
    window.addEventListener('open-softphone', handleOpen);
    window.addEventListener('toggle-softphone', handleToggle);
    return () => {
      window.removeEventListener('open-softphone', handleOpen);
      window.removeEventListener('toggle-softphone', handleToggle);
    };
  }, []);

  const handleDrag = (e, data) => {
    setPosition({ x: data.x, y: data.y });
  };

  const handleDragStop = (e, data) => {
    const el = nodeRef.current;
    const width = el?.offsetWidth || (isMinimized ? 280 : 380);
    const height = el?.offsetHeight || (isMinimized ? 50 : 520);
    const margin = 8;

    const minX = -(window.innerWidth - width - 20 - margin);
    const minY = -(window.innerHeight - height - 20 - margin);
    const maxX = 20 - margin;
    const maxY = 20 - margin;

    const clampedX = Math.max(minX, Math.min(maxX, data.x));
    const clampedY = Math.max(minY, Math.min(maxY, data.y));

    const finalPos = { x: clampedX, y: clampedY };
    setPosition(finalPos);
    try {
      localStorage.setItem('softphone_position', JSON.stringify(finalPos));
    } catch (err) {
      console.error("Error saving softphone position:", err);
    }
  };

  const handleToggleMinimize = (e) => {
    e?.stopPropagation?.();
    setIsMinimized(prev => {
      const next = !prev;
      saveSoftphonePreference('softphone_minimized', String(next));
      return next;
    });
  };

  const handleHideWidget = (e) => {
    e?.stopPropagation?.();
    setIsHidden(true);
    saveSoftphonePreference('softphone_hidden', 'true');
  };

  const handleUnhideWidget = () => {
    setIsHidden(false);
    saveSoftphonePreference('softphone_hidden', 'false');
  };

  // Read independently of the Server Action queue used by other CRM modules.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const controller = new AbortController();
    const fetchAgent = async () => {
      try {
        const response = await fetch(`/api/plivo/agent-profile?userId=${encodeURIComponent(userId)}`, {
          credentials: 'same-origin', cache: 'no-store', signal: controller.signal
        });
        if (!response.ok) throw new Error('Softphone profile could not be loaded.');
        const { data } = await response.json();
        if (cancelled) return;
        setAgentData(data || null);
        if (data) {
          const reference = JSON.stringify([userId, data.id, String(data.plivo_endpoint_key || '').trim(), data.plivo_username, data.plivo_sip_uri]);
          setEndpointIdLookup({ reference, endpointId: readCachedEndpointId(userId, reference) });
          if (data.default_calling_mode) {
             setCallingMode(data.default_calling_mode);
          }
          const landingMobile = normalizeIndianPhoneNumber(data.user_landing_mobile);
          setAgentMobile(landingMobile ? landingMobile.slice(-10) : '');
        }
        setProfileLoad({ userId, status: 'ready' });
      } catch (err) {
        if (!cancelled) setProfileLoad({ userId, status: 'error' });
      }
    };
    fetchAgent();
    return () => { cancelled = true; controller.abort(); };
  }, [userId, profileReloadAttempt]);

  // Resolve the numeric Plivo ID separately so metadata cannot block connecting or dialing.
  useEffect(() => {
    if (!userId || !agentData?.id || /^[0-9]+$/.test(assignedEndpointKey)) return;
    const cachedId = readCachedEndpointId(userId, endpointReference);
    if (cachedId) return;
    let cancelled = false;
    const controller = new AbortController();
    const resolveEndpointId = async () => {
      try {
        const response = await fetch(`/api/plivo/agent-endpoint-id?userId=${encodeURIComponent(userId)}`, {
          credentials: 'same-origin', cache: 'no-store', signal: controller.signal
        });
        if (!response.ok) throw new Error('Endpoint ID could not be loaded.');
        const result = await response.json();
        if (cancelled) return;
        const endpointId = /^[0-9]+$/.test(String(result.endpointId || '')) ? String(result.endpointId) : null;
        setEndpointIdLookup({ reference: endpointReference, endpointId });
        if (endpointId) {
          try {
            window.sessionStorage.setItem(`crm_softphone_endpoint_v1_${userId}`, JSON.stringify({
              reference: endpointReference, endpointId, expiresAt: Date.now() + 5 * 60 * 1000
            }));
          } catch { /* Display metadata caching is optional. Never cache SIP credentials. */ }
        }
      } catch {
        if (!cancelled) setEndpointIdLookup({ reference: endpointReference, endpointId: null });
      }
    };
    resolveEndpointId();
    return () => { cancelled = true; controller.abort(); };
  }, [userId, agentData?.id, assignedEndpointKey, endpointReference]);

  const handleSessionTerminationAnnouncement = useCallback((sessionData, allowGeneric = false) => {
    if (!sessionData) return;
    const room = sessionData.room_name;
    const cause = (sessionData.hangup_cause || '').toLowerCase();
    const cleanNum = (sessionData.customer_number || '').replace(/[^0-9]/g, '').slice(-10);
    const needsDetails = (cause, row) => ['setup_error', 'capacity_error', 'network_error', 'agent_dial_error'].includes(cause) ||
      (cause === 'agent_unavailable' && row.calling_mode === 'browser_webrtc' && row.call_direction !== 'inbound' && !row.agent_answer_time);

    if (room && announcedOutcomeRoomsRef.current.has(room)) return;
    if (room && !allowGeneric && !sessionData.customer_answer_time && sessionData.hangup_source !== 'agent' &&
        (['', 'failed', 'initiated', 'call_cancelled'].includes(cause) ||
          (needsDetails(cause, sessionData) && !sessionData.failure_details))) {
      if (pendingOutcomeRoomsRef.current.has(room)) return;
      pendingOutcomeRoomsRef.current.add(room);
      const checkCarrierCause = async (attempt = 1) => {
        if (announcedOutcomeRoomsRef.current.has(room)) return;
        let latest = sessionData;
        try {
          const response = await fetch(`/api/plivo/session-status?room=${encodeURIComponent(room)}`, { cache: 'no-store' });
          if (response.ok) {
            const result = await response.json();
            latest = result?.activeSession || latest;
          }
        } catch (_error) {}
        const latestCause = (latest.hangup_cause || '').toLowerCase();
        if (!['', 'failed', 'initiated', 'call_cancelled'].includes(latestCause) &&
            (!needsDetails(latestCause, latest) || latest.failure_details)) {
          pendingOutcomeRoomsRef.current.delete(room);
          handleSessionTerminationAnnouncementRef.current?.(latest);
        } else if (attempt < 5) {
          setTimeout(() => checkCarrierCause(attempt + 1), attempt * 500);
        } else {
          pendingOutcomeRoomsRef.current.delete(room);
          handleSessionTerminationAnnouncementRef.current?.(latest, true);
        }
      };
      setTimeout(checkCarrierCause, 300);
      return;
    }

    // Guard: Prevent duplicate announcements for the same room
    const announceKey = `${room || 'room'}_${cause || 'ended'}`;
    if (room && lastAnnouncedRoomRef.current === announceKey) {
      return;
    }
    if (room) {
      lastAnnouncedRoomRef.current = announceKey;
      announcedOutcomeRoomsRef.current.add(room);
      pendingOutcomeRoomsRef.current.delete(room);
    }

    if (cause === 'agent_hangup') {
      return;
    }

    if (cause === 'agent_unavailable' || cause === 'agent_dial_error') {
      const latestRoom = optimisticCallRef.current?.roomName || activeSessionRef.current?.room_name || recentEndedSessionRef.current?.roomName;
      if (room && latestRoom !== room) return;
      if (pendingOutboundCallRef.current?.roomName === room) pendingOutboundCallRef.current = null;
    }
    if (sessionData.failure_details?.message) {
      setErrorMessage(`${sessionData.failure_details.code}: ${sessionData.failure_details.message}`);
    }

    if (cause === 'agent_unavailable' || cause === 'agent_dial_error') {
      if (sessionData.failure_details?.code === 'ENDPOINT_NOT_REGISTERED') {
        // A real dial already failed. Restore registration only, never redial.
        void connectionRecoveryRef.current?.recoverRegistration(true);
      }
      triggerAnnouncement({
        type: 'failed',
        title: 'Agent Softphone Connect नहीं हुआ',
        subtitle: sessionData.failure_details?.message || 'Apna browser softphone, SIP app ya agent mobile connection check karein.',
        speech: 'Agent softphone connect nahi ho paya.',
        speechEnglish: 'The agent softphone could not connect.',
        customerNumber: cleanNum
      });
      return;
    }

    if (cause === 'customer_hangup') {
      triggerAnnouncement({
        type: 'ended',
        title: 'Customer ने Call Disconnect कर दिया',
        subtitle: 'Customer ne call end kar diya.',
        speech: 'Customer ne call disconnect kar diya.',
        speechEnglish: 'Customer disconnected the call.',
        customerNumber: cleanNum
      });
      return;
    }

    if (cause === 'invalid_number') {
      triggerAnnouncement({
        type: 'failed',
        title: 'Number उपलब्ध नहीं है',
        subtitle: 'Carrier ne number invalid ya unallocated bataya.',
        speech: 'Yeh number uplabdh nahi hai.',
        speechEnglish: 'This number is unavailable.',
        customerNumber: cleanNum
      });
      return;
    }

    if (sessionData.customer_answer_time) {
      triggerAnnouncement({
        type: 'ended',
        title: 'Call End हुई',
        subtitle: 'Connected call end ho gayi.',
        speech: 'Call end ho gayi.',
        speechEnglish: 'The call has ended.',
        customerNumber: cleanNum
      });
      return;
    }

    if (cause === 'unreachable' || cause === 'switched_off') {
      triggerAnnouncement({
        type: 'switched_off',
        title: 'Number Switched Off / Unreachable',
        subtitle: 'Carrier ke mutabik number abhi service ya network par available nahi hai.',
        speech: 'Number switched off ya unreachable hai.',
        speechEnglish: 'This number is currently unreachable.',
        customerNumber: cleanNum
      });
      return;
    }

    // Customer cut / rejected while ringing
    if (cause === 'rejected' || cause.includes('reject') || cause.includes('abandon')) {
      triggerAnnouncement({
        type: 'rejected',
        title: 'Call Decline / Busy',
        subtitle: 'Customer ne call decline kar di ya line busy hai.',
        speech: 'Customer ne call decline kar di, line busy hai.',
        speechEnglish: 'The call was declined or line is busy.',
        customerNumber: cleanNum
      });
    } else if (cause === 'busy' || cause.includes('busy')) {
      triggerAnnouncement({
        type: 'busy',
        title: 'Line Busy Hai',
        subtitle: 'Customer doosri call par vyast hai ya line busy hai.',
        speech: 'Line busy hai.',
        speechEnglish: 'The line is busy.',
        customerNumber: cleanNum
      });
    } else if (cause === 'no_answer' || cause.includes('timeout') || cause.includes('no-answer')) {
      triggerAnnouncement({
        type: 'no_answer',
        title: 'Call का Answer नहीं मिला',
        subtitle: 'Carrier ne no answer ya ring timeout bataya.',
        speech: 'Call ka answer nahi mila.',
        speechEnglish: 'The call was not answered.',
        customerNumber: cleanNum
      });
    } else if (cause === 'call_cancelled') {
      triggerAnnouncement({
        type: 'failed',
        title: 'Call Cancel हुई',
        subtitle: 'Call answer hone se pehle cancel ho gayi.',
        speech: 'Call answer hone se pehle cancel ho gayi.',
        speechEnglish: 'The call was cancelled before answer.',
        customerNumber: cleanNum
      });
    } else if (cause === 'network_error') {
      triggerAnnouncement({
        type: 'failed',
        title: 'Network के कारण Call नहीं लगी',
        subtitle: sessionData.failure_details?.message || 'Carrier ne network ya routing error bataya.',
        speech: 'Network ke karan call connect nahi ho payi.',
        speechEnglish: 'The call failed due to a network issue.',
        customerNumber: cleanNum
      });
    } else if (cause === 'capacity_error' || cause === 'setup_error') {
      triggerAnnouncement({
        type: 'failed',
        title: cause === 'capacity_error' ? 'Call Capacity Limit आया' : 'Call Setup में दिक्कत आई',
        subtitle: sessionData.failure_details?.message || (cause === 'capacity_error' ? 'Provider ki call limit ya balance check karein.' : 'Provider settings ya call route check karein.'),
        speech: cause === 'capacity_error' ? 'Call limit ki wajah se call nahi lagi.' : 'Call setup mein dikkat aayi.',
        speechEnglish: cause === 'capacity_error' ? 'The call limit was reached.' : 'The call could not be set up.',
        customerNumber: cleanNum
      });
    } else {
      triggerAnnouncement({
        type: 'failed',
        title: 'Call Connect नहीं हो सका',
        subtitle: 'Carrier ne exact reason confirm nahi kiya.',
        speech: 'Call connect nahi ho paya.',
        speechEnglish: 'Call could not connect.',
        customerNumber: cleanNum
      });
    }
  }, [triggerAnnouncement]);

  useEffect(() => {
    handleSessionTerminationAnnouncementRef.current = handleSessionTerminationAnnouncement;
  }, [handleSessionTerminationAnnouncement]);

  const handleActivePanelCallEnded = useCallback((endedSession) => {
    stopRingingAudio();
    const s = endedSession || activeSessionRef.current;
    if (s) {
      recentEndedSessionRef.current = { roomName: s.room_name, session: s, time: Date.now() };
      handleSessionTerminationAnnouncement(s);
    }
    updateActiveSession(null);
    setOptimisticCall(null);
  }, [handleSessionTerminationAnnouncement, updateActiveSession, stopRingingAudio]);

  const getCurrentSessionRoom = useCallback(() => (
    optimisticCallRef.current?.roomName || activeSessionRef.current?.room_name || null
  ), []);

  const fetchSession = useCallback(async () => {
    if (!agentData) return;
    try {
      const activeRoom = getCurrentSessionRoom();
      const isCurrentRequest = () => agentDataRef.current?.id === agentData.id && getCurrentSessionRoom() === activeRoom;
      let url = `/api/plivo/session-status?agent_id=${agentData.id}`;
      if (activeRoom) {
        url += `&room=${encodeURIComponent(activeRoom)}`;
      }

      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json')) return;
      const statusData = await res.json();
      if (!isCurrentRequest()) return;
      const responseRoom = statusData?.activeSession?.room_name;
      if (responseRoom && ((activeRoom && responseRoom !== activeRoom) || cancelledOutboundRoomsRef.current.has(responseRoom))) return;

      if (statusData?.activeSession && !statusData.isEnded) {
        const s = statusData.activeSession;
        const recentlyEnded = recentEndedSessionRef.current;
        if (recentlyEnded?.roomName === s.room_name && Date.now() - recentlyEnded.time < 120000) return;
        // A carrier ring callback does not prove the handset is alerting.
        stopRingingAudio(s.room_name);
        setOptimisticCall(null);
        updateActiveSession(s);
      } else if (statusData?.isEnded) {
        // Prevent stale ended sessions from wiping out a fresh (< 25s) optimistic call
        const isFreshOptimistic = optimisticCallRef.current && (Date.now() - (optimisticCallRef.current.startTime || 0) < 25000);
        if (!isFreshOptimistic || (statusData.activeSession?.room_name === activeRoom)) {
          stopRingingAudio(activeRoom);
          const prev = activeSessionRef.current;
          const endedData = statusData.activeSession || prev || (activeRoom ? { room_name: activeRoom, hangup_cause: statusData.hangupCause } : null);
          if (endedData) {
            recentEndedSessionRef.current = { roomName: endedData.room_name || activeRoom, session: endedData, time: Date.now() };
            // Guard: Stale sessions from prior calls on page load/refresh must never trigger announcement or unhide
            if (activeSessionRef.current || optimisticCallRef.current || activeRoom) {
              handleSessionTerminationAnnouncement(endedData);
            }
          }
          updateActiveSession(null);
          setOptimisticCall(null);
        }
      } else {
        // statusData is { activeSession: null }
        // CRITICAL ZERO-FLICKER GUARD:
        // When start-call is in-flight (< 25s), sessionData is null on the server until Plivo responds.
        // NEVER clear optimisticCall or revert to dialpad here!
        const isFreshOptimistic = optimisticCallRef.current && (Date.now() - (optimisticCallRef.current.startTime || 0) < 25000);
        if (isFreshOptimistic) {
          return;
        }

        // Only run getRecentCalls fallback if we previously had an active session that we might have lost track of
        if (activeSessionRef.current) {
          const { data } = await getRecentCalls(agentData.id);
          if (!isCurrentRequest()) return;
          if (data) {
            const active = data.find(c => {
              if (c.room_name !== activeRoom) return false;
              const isStatusActive = ['initiated', 'ringing', 'agent_answered', 'connected', 'customer_ringing'].includes(c.status);
              const ageInMs = Date.now() - new Date(c.created_at).getTime();
              if (['initiated', 'ringing', 'customer_ringing', 'agent_answered'].includes(c.status) && ageInMs > 90000) return false;
              const isRecent = ageInMs < 1000 * 60 * 10;
              const recentlyEnded = recentEndedSessionRef.current;
              const wasEndedLocally = recentlyEnded?.roomName === c.room_name && Date.now() - recentlyEnded.time < 120000;
              return isStatusActive && isRecent && !wasEndedLocally;
            });

            if (active) {
              stopRingingAudio(active.room_name);
              setOptimisticCall(null);
              updateActiveSession(active);
            } else {
              const prev = activeSessionRef.current;
              if (prev) {
                stopRingingAudio(prev.room_name);
                const latest = data.find(c => c.id === prev.id);
                if (latest && (latest.status === 'ended' || latest.status === 'failed')) {
                  recentEndedSessionRef.current = { roomName: latest.room_name, session: latest, time: Date.now() };
                  handleSessionTerminationAnnouncement(latest);
                }
                updateActiveSession(null);
                setOptimisticCall(null);
              }
            }
          }
        }
      }
    } catch (err) {
      console.error('Error fetching softphone session:', err);
    }
  }, [agentData, getCurrentSessionRoom, updateActiveSession, stopRingingAudio, handleSessionTerminationAnnouncement]);

  // Realtime handles immediate changes; polling recovers missed events.
  const isSessionPollEngaged = !!(activeCall || activeSession || optimisticCall);
  useEffect(() => {
    if (!agentData) return;
    const initialRefresh = setTimeout(fetchSession, 0);

    const intervalMs = isSessionPollEngaged ? 2000 : 60000;
    const interval = setInterval(fetchSession, intervalMs);

    return () => {
      clearTimeout(initialRefresh);
      clearInterval(interval);
    };
  }, [agentData, activeCall, activeSessionStatus, optimisticCall, isSessionPollEngaged, fetchSession]);

  // Realtime Active Session listener
  useEffect(() => {
    if (!agentData) return;

    const channel = supabase
      .channel(`agent_call_sessions_${agentData.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'call_sessions',
        filter: `agent_id=eq.${agentData.id}`
      }, (payload) => {
        if (agentDataRef.current?.id !== agentData.id) return;
        const currentRoom = getCurrentSessionRoom();
        const updated = payload.new;
        if (updated?.room_name && cancelledOutboundRoomsRef.current.has(updated.room_name)) {
          if (updated.status === 'ended' || updated.status === 'failed') cancelledOutboundRoomsRef.current.delete(updated.room_name);
          return;
        }
        if (payload.eventType === 'DELETE') {
          const previousSession = payload.old;
          const active = activeSessionRef.current;
          const matchesActiveId = previousSession?.id && active?.id === previousSession.id && active.room_name === currentRoom;
          if (!currentRoom || (previousSession?.room_name !== currentRoom && !matchesActiveId)) return;
          updateActiveSession(null);
          setOptimisticCall(null);
          stopRingingAudio();
          return;
        }
        if (!updated?.room_name || (currentRoom && updated.room_name !== currentRoom)) return;

        const isStatusActive = ['initiated', 'ringing', 'agent_answered', 'connected', 'customer_ringing'].includes(updated.status);
        const ageInMs = Date.now() - new Date(updated.created_at).getTime();
        const isRecent = ageInMs < 1000 * 60 * 60;

        if (isStatusActive && isRecent) {
          const recentlyEnded = recentEndedSessionRef.current;
          if (recentlyEnded?.roomName === updated.room_name && Date.now() - recentlyEnded.time < 120000) return;
          stopRingingAudio();
          setOptimisticCall(null);
          updateActiveSession(updated);
        } else {
          const recentEnded = recentEndedSessionRef.current;
          const isRecentEndedMatch = recentEnded && 
            (Date.now() - recentEnded.time < 15000) && 
            (recentEnded.roomName === updated.room_name || (recentEnded.session && recentEnded.session.id === updated.id));

          if (!currentRoom && !isRecentEndedMatch) return;
          stopRingingAudio(updated.room_name);
          recentEndedSessionRef.current = { roomName: updated.room_name, session: updated, time: Date.now() };
          handleSessionTerminationAnnouncement(updated);
          if (!currentRoom) return;
          updateActiveSession(null);
          setOptimisticCall(null);
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [agentData, supabase, getCurrentSessionRoom, updateActiveSession, stopRingingAudio, handleSessionTerminationAnnouncement]);

  const connectSoftphone = useCallback(async (clientInstance, { isCurrent = () => true } = {}) => {
    if (!clientInstance) return;
    setConnectionState('connecting');
    setErrorMessage('');
    try {
      const res = await fetch('/api/plivo/token', { method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (plivoClientRef.current !== clientInstance || !isCurrent()) return;
      const contentType = res.headers.get('content-type') || '';

      if (!res.ok || !contentType.includes('application/json')) {
        let errMsg = res.status === 401 
          ? 'Session expired. Please log in again.' 
          : `Connection endpoint unavailable (${res.status})`;
        try {
          if (contentType.includes('application/json')) {
            const errJson = await res.json();
            errMsg = errJson.error || errJson.message || errMsg;
          }
        } catch (_) {}
        return { fatal: [401, 403].includes(res.status), retry: true, error: errMsg };
      }

      const data = await res.json();
      if (plivoClientRef.current !== clientInstance || !isCurrent()) return;
      if (data.username && data.password) {
        return { accepted: clientInstance.login(data.username, data.password) !== false };
      } else if (data.token) {
        return { accepted: clientInstance.loginWithAccessToken(data.token) !== false };
      } else if (data.enabled === false) {
        return { disabled: true };
      } else {
        return { fatal: true, error: data.error || 'Failed to fetch credentials' };
      }
    } catch (err) {
      if (plivoClientRef.current !== clientInstance || !isCurrent()) return;
      return { retry: true, error: err.message || 'Failed to fetch credentials' };
    }
  }, []);

  useEffect(() => {
    let activeClient = null;
    let recovery = null;
    let detachRecovery = () => {};
    let disposed = false;
    const incomingGuard = incomingGuardRef.current;
    if (!userId) return;
    const releaseLogs = protectPlivoLogs();
    let releaseSpeaker = () => {};
    const initPlivo = async () => {
      try {
        const PlivoModule = await import('plivo-browser-sdk');
        if (disposed) return;
        const Plivo = PlivoModule.default || PlivoModule;
        
        const plivoObj = new Plivo({
          enableTracking: true,
          closeProtection: true,
          debug: 'ALL',
          clientRegion: 'south_asia'
        });
        const client = plivoObj.client;
        activeClient = client;
        plivoClientRef.current = client;
        releaseSpeaker = protectSpeakerOutput(client, message => {
          if (!disposed && plivoClientRef.current === client) setErrorMessage(message);
        });
        // Let Plivo's real carrier media through. Local ringback can mask
        // switched-off or busy announcements during outbound dialing.
        if (typeof client.setRingTone === 'function') client.setRingTone(false);
        if (typeof client.setRingToneBack === 'function') client.setRingToneBack(false);

        recovery = createSoftphoneConnectionRecovery({ client,
          busy: () => !!(incomingGuard.current() ||
            (pendingOutboundCallRef.current && pendingOutboundCallRef.current.roomName === optimisticCallRef.current?.roomName) ||
            (activeSessionRef.current && activeSessionRef.current.room_name !== recentEndedSessionRef.current?.roomName)),
          schedule: setTimeout, cancel: clearTimeout,
          online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
          authenticate: isCurrent => connectSoftphone(client, { isCurrent }),
          onState: state => {
            if (disposed || plivoClientRef.current !== client) return;
            setConnectionState(state.status); setErrorMessage(state.error);
            setSdkStatus({ isRegistered: state.isRegistered, isConnected: state.isConnected });
          },
          onReady: () => {
            if (agentDataRef.current?.id) {
              const session = activeSessionRef.current;
              const busy = session && !['ended', 'failed'].includes(session.status);
              fetch('/api/plivo/session-status', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ agentId: agentDataRef.current.id, status: busy ? 'busy' : 'available' })
              }).catch(() => {});
            }
          }
        });
        connectionRecoveryRef.current = recovery;
        const resume = () => recovery.resume();
        const offline = () => recovery.offline();
        const visible = () => { if (document.visibilityState === 'visible') recovery.resume(); };
        window.addEventListener?.('online', resume);
        window.addEventListener?.('offline', offline);
        window.addEventListener?.('focus', resume);
        window.addEventListener?.('pageshow', resume);
        const check = window.setInterval?.(() => recovery.checkConnection(), 15000);
        if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', visible);
        detachRecovery = () => {
          window.clearInterval?.(check);
          window.removeEventListener?.('pageshow', resume);
          window.removeEventListener?.('online', resume); window.removeEventListener?.('offline', offline);
          window.removeEventListener?.('focus', resume);
          if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', visible);
        };

        client.on('onLogin', () => {
          if (plivoClientRef.current === client) recovery.registered();
        });

        client.on('onLoginFailed', (reason) => {
          if (plivoClientRef.current !== client) return;
          recovery.loginFailed(reason);
        });

        client.on('onLogout', () => {
          if (plivoClientRef.current && plivoClientRef.current !== client) return;
          incomingGuardRef.current.clear(client);
          incomingRoutingRef.current.inFlight = null;
          setIncomingActionState(null);
          setIncomingCall(null);
          recovery.loggedOut();
          if (agentDataRef.current?.id) {
            fetch('/api/plivo/session-status', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ agentId: agentDataRef.current.id, status: 'offline' })
            }).catch(() => {});
          }
        });

        client.on('onConnectionChange', (state) => {
          if (plivoClientRef.current !== client) return;
          recovery.connectionChanged(state);
        });

        client.on('onIncomingCall', async (callerName, extraHeaders, callInfo, incomingCallerName) => {
          if (plivoClientRef.current !== client) return;
          const guard = incomingGuardRef.current;
          const ticket = guard.begin(client, callInfo);
          if (!ticket) return;
          const resolvedCaller = callerName || incomingCallerName || '';
          const pending = pendingOutboundCallRef.current;
          const activeRoom = optimisticCallRef.current?.roomName || activeSessionRef.current?.room_name || pending?.roomName;
          const isCancelledOutbound = [...cancelledOutboundRoomsRef.current].some((room) =>
            incomingMatchesOutboundRoom(room, extraHeaders, resolvedCaller)
          );
          if (isCancelledOutbound) {
            guard.act(client, callInfo, 'reject');
            return;
          }
          // An unrelated incoming invitation during the registration check must
          // never be answered as the outbound agent leg.
          const matchesOutbound = shouldAutoAnswerOutbound(pending, activeRoom, extraHeaders, resolvedCaller);
          if (matchesOutbound) {
            pendingOutboundCallRef.current = null;
            try {
              if (typeof client.stopRingTone === 'function') client.stopRingTone();
              if (guard.act(client, callInfo, 'answer').success) {
                setActiveCall({ direction: 'inbound', remote: callerName });
                setIncomingCall(null);
                return;
              }
            } catch (e) { console.error('Outbound auto-answer failed:', e); }
            return;
          }
          if (pending && Date.now() - pending.startedAt >= 20000) pendingOutboundCallRef.current = null;
          recovery.cancelWait();

          let leadName = '';
          let leadCompany = '';
          let leadId = '';
          const callerNumber = callerName || '';

          // 1. Try parsing from extraHeaders
          if (extraHeaders) {
            try {
              leadName = decodeURIComponent(extraHeaders['X-Lead-Name'] || extraHeaders['x-lead-name'] || '');
              leadCompany = decodeURIComponent(extraHeaders['X-Lead-Company'] || extraHeaders['x-lead-company'] || '');
              leadId = extraHeaders['X-Lead-Id'] || extraHeaders['x-lead-id'] || '';
            } catch (e) {}
          }

          // Show the live invitation immediately. Lead lookup only enriches
          // this exact invite; it cannot recreate a cancelled/answered one.
          incomingRoutingRef.current.inFlight = null;
          setIncomingActionState(null);
          setIncomingCall({ callerName, callerNumber, leadName, leadCompany, leadId, extraHeaders, callInfo });
          setIsMinimized(false);

          // Optional names are resolved separately by useSoftphoneContacts,
          // using the authenticated tenant instead of an unscoped browser query.

          if (plivoClientRef.current !== client || !guard.isCurrent(ticket)) {
            if (guard.current() === ticket) {
              guard.clear(client, callInfo);
              setIncomingCall(previous => incomingCallUuid(previous) === ticket.uuid ? null : previous);
            }
            return;
          }
          setIncomingCall(previous => incomingCallUuid(previous) === ticket.uuid
            ? { ...previous, leadName, leadCompany, leadId } : previous);
        });

        client.on('onIncomingCallCanceled', (callInfo) => {
          if (plivoClientRef.current !== client) return;
          if (incomingGuardRef.current.clear(client, callInfo)) {
            const uuid = incomingCallUuid(callInfo);
            setIncomingCall(previous => !uuid || incomingCallUuid(previous) === uuid ? null : previous);
          }
        });

        client.on('onMediaPermission', (event) => {
          if (plivoClientRef.current !== client) return;
          if (event?.error) {
            setErrorMessage('Microphone permission nahi mili. Browser settings check karein.');
          }
        });

        client.on('onCallFailed', (reason, callInfo) => {
          if (plivoClientRef.current !== client) return;
          const failedUuid = incomingCallUuid(callInfo);
          const handled = incomingRoutingRef.current.handled.get(failedUuid);
          const cause = String(reason?.message || reason?.cause || reason || '').toLowerCase();
          if (handled && Date.now() - handled.at < 90000 && /reject|cancel|terminat/.test(cause)) {
            incomingGuardRef.current.clear(client, callInfo);
            setIncomingCall(previous => incomingCallUuid(previous) === failedUuid ? null : previous);
            return;
          }
          incomingGuardRef.current.clear(client, callInfo);
          stopRingingAudio();
          setActiveCall(null);
          const uuid = incomingCallUuid(callInfo);
          setIncomingCall(previous => !uuid || incomingCallUuid(previous) === uuid ? null : previous);
          setErrorMessage(`Call failed: ${String(reason?.message || reason?.cause || reason || 'connection error')}`);
        });

        client.on('onCallAnswered', (callInfo) => {
          if (plivoClientRef.current !== client) return;
          incomingGuardRef.current.clear(client, callInfo);
          const uuid = incomingCallUuid(callInfo);
          setIncomingCall(previous => !uuid || incomingCallUuid(previous) === uuid ? null : previous);
        });

        client.on('onCallTerminated', async (callInfo) => {
          if (plivoClientRef.current !== client) return;
          incomingGuardRef.current.clear(client, callInfo);
          pendingOutboundCallRef.current = null;
          stopRingingAudio();
          setActiveCall(null);
          const uuid = incomingCallUuid(callInfo);
          setIncomingCall(previous => !uuid || incomingCallUuid(previous) === uuid ? null : previous);
          setCallDuration(0);

          const currentSession = activeSessionRef.current;
          const currentOptimistic = optimisticCallRef.current;
          const endedRoom = currentSession?.room_name || currentOptimistic?.roomName;

          if (endedRoom) {
            recentEndedSessionRef.current = {
              roomName: endedRoom,
              session: currentSession,
              time: Date.now()
            };
          }

          setActiveSession(null);
          setOptimisticCall(null);
          optimisticCallRef.current = null;

          if (endedRoom) {
            let attempts = 0;
            const pollEndedCause = async () => {
              attempts++;
              try {
                const res = await fetch(`/api/plivo/session-status?room=${encodeURIComponent(endedRoom)}&agent_id=${agentDataRef.current?.id}`, { cache: 'no-store' });
                if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json')) return;
                const statusData = await res.json();
                const sessionResult = statusData?.activeSession;
                const cause = sessionResult?.hangup_cause;
                // Give the carrier CDR a moment to replace a generic end reason.
                if (cause && !['initiated', 'ringing', 'agent_answered', 'failed', 'agent_hangup', 'call_cancelled'].includes(cause)) {
                  handleSessionTerminationAnnouncementRef.current?.(sessionResult);
                } else if (attempts < 5) {
                  setTimeout(pollEndedCause, attempts * 400);
                } else {
                  handleSessionTerminationAnnouncementRef.current?.(sessionResult || currentSession);
                }
              } catch (e) {
                if (attempts < 5) {
                  setTimeout(pollEndedCause, attempts * 400);
                } else if (currentSession) {
                  handleSessionTerminationAnnouncementRef.current?.(currentSession);
                }
              }
            };
            setTimeout(pollEndedCause, 200);
          }
        });

        setPlivoClient(client);
        
        // Auto connect after initialization
        void recovery.start();
      } catch (err) {
        if (disposed) return;
        setConnectionState('error');
        setErrorMessage('Failed to load SDK');
      }
    };

    initPlivo();

    return () => {
      disposed = true;
      detachRecovery();
      recovery?.destroy();
      if (connectionRecoveryRef.current === recovery) connectionRecoveryRef.current = null;
      releaseSpeaker();
      try {
        if (activeClient) {
          incomingGuard.clear(activeClient);
          if (plivoClientRef.current === activeClient) plivoClientRef.current = null;
          activeClient.logout();
        }
      } finally { releaseLogs(); }
    };
  }, [userId, connectSoftphone, stopRingingAudio]);

  // Declarative Call Duration Timer based on activeSession status or customer_answer_time
  useEffect(() => {
    let timerInterval = null;
    const isConnected = (hasActiveSession && (activeSessionStatus === 'connected' || !!customerAnswerTime)) ||
      activeCallDirection === 'inbound';

    // Synchronize the external call clock after commit; cleanup cancels stale resets.
    const initialUpdate = setTimeout(() => {
      if (isConnected && customerAnswerTime) {
        const elapsed = Math.floor((Date.now() - new Date(customerAnswerTime).getTime()) / 1000);
        setCallDuration(Math.max(0, elapsed));
      } else if (!isConnected) {
        setCallDuration(0);
      }
    }, 0);

    if (isConnected) {
      timerInterval = setInterval(() => {
        setCallDuration(prev => prev + 1);
      }, 1000);
    }

    return () => {
      clearTimeout(initialUpdate);
      if (timerInterval) clearInterval(timerInterval);
    };
  }, [hasActiveSession, activeSessionStatus, customerAnswerTime, activeCallDirection]);

  const formatDuration = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const disconnectSoftphone = () => {
    connectionRecoveryRef.current?.disconnect();
  };

  const answerCall = () => {
    const client = plivoClientRef.current;
    if (client && incomingCall) {
      const uuid = incomingCallUuid(incomingCall);
      if (incomingRoutingRef.current.inFlight?.uuid === uuid) return;
      incomingRingtone.stop(uuid);
      const result = incomingGuardRef.current.act(client, incomingCall, 'answer');
      if (result.success) {
        setActiveCall({ direction: 'inbound', remote: incomingCall.callerName });
        startDurationTimer();
      } else if (result.reason === 'failed') {
        setErrorMessage('Call could not be answered. Please try a fresh call.');
      }
      setIncomingCall(previous => incomingCallUuid(previous) === uuid ? null : previous);
    }
  };

  const routeIncomingCall = async (action, targetAgentId = null) => {
    const client = plivoClientRef.current;
    const uuid = incomingCallUuid(incomingCall);
    const guard = incomingGuardRef.current;
    const ticket = guard.current();
    const allowed = action === 'decline' ? routingOptions?.canDecline : action === 'next' ? routingOptions?.canNext : routingOptions?.canForward;
    if (!client || !uuid || !incomingToken || !allowed || incomingRoutingRef.current.inFlight || ticket?.uuid !== uuid || !guard.isCurrent(ticket)) return;
    let operationId;
    try { operationId = crypto.randomUUID(); }
    catch { setIncomingActionState({ uuid, userId, status: 'error', message: 'Call controls are unavailable in this browser.' }); return; }
    const operation = { uuid, action, operationId, userId };
    incomingRoutingRef.current.inFlight = operation;
    incomingRoutingRef.current.handled.set(uuid, { at: Date.now(), action });
    if (incomingRoutingRef.current.handled.size > 32) incomingRoutingRef.current.handled.delete(incomingRoutingRef.current.handled.keys().next().value);
    setIncomingActionState({ ...operation, status: 'pending', message: 'Processing call action…' });
    const request = async requestedAction => {
      const response = await fetch('/api/plivo/incoming-control', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: requestedAction, userId, token: incomingToken, inviteUuid: uuid, operationId: operation.operationId,
          ...(action === 'next' && targetAgentId ? { targetAgentId } : {}) }),
        signal: AbortSignal.timeout(12000)
      });
      const data = await response.json();
      if (!response.ok) {
        const error = new Error(data.error || 'Call action could not be completed.');
        error.confirmedFailure = requestedAction !== 'status' && response.status >= 400 && response.status < 500;
        throw error;
      }
      return data;
    };
    try {
      let result;
      try { result = await request(action); }
      catch (error) { if (error.confirmedFailure) throw error; result = await request('status'); }
      for (let attempt = 0; result.pending && attempt < 4; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 750));
        if (incomingRoutingRef.current.inFlight !== operation) return;
        result = await request('status');
      }
      if (incomingRoutingRef.current.inFlight !== operation) return;
      if (!result.success) {
        setIncomingActionState({ ...operation, status: 'unconfirmed', message: 'Call action is awaiting confirmation.' });
        return;
      }
      incomingRingtone.stop(uuid);
      guard.clear(client, incomingCall);
      setIncomingCall(previous => incomingCallUuid(previous) === uuid ? null : previous);
      setErrorMessage('');
      setIncomingActionState({ ...operation, status: 'success', message: result.message });
      incomingRoutingRef.current.inFlight = null;
    } catch (error) {
      if (incomingRoutingRef.current.inFlight !== operation) return;
      if (!error.confirmedFailure) {
        setIncomingActionState({ ...operation, status: 'unconfirmed', message: 'Call action is awaiting confirmation.' });
        return;
      }
      incomingRoutingRef.current.inFlight = null;
      incomingRoutingRef.current.handled.delete(uuid);
      setIncomingActionState({ ...operation, status: 'error', message: error.message || 'Call action could not be confirmed.' });
    }
  };

  const toggleMute = () => {
    if (plivoClient && activeCall) {
      if (isMuted) plivoClient.unmute();
      else plivoClient.mute();
      setIsMuted(!isMuted);
    }
  };

  useEffect(() => {
    const handleCallShortcut = event => {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing) return;
      const key = String(event.key || '').toLowerCase();
      if (!['m', 'h', 'e'].includes(key)) return;
      const hasSession = activeSession && !['ended', 'failed'].includes(activeSession.status);
      if (!hasSession && !activeCall && !optimisticCall) return;
      // Own these shortcuts only during this CRM call. Browser defaults are
      // left intact when there is no call, and held keys never repeat actions.
      event.preventDefault();
      event.stopPropagation();
      const controls = callShortcutControlsRef.current;
      if (event.repeat || controls?.modalOpen || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      try {
        if (hasSession) {
          if (!controls) return;
          if (key === 'm' && controls.canMute) void controls.mute();
          if (key === 'h' && controls.canHold) void controls.hold();
          if (key === 'e' && controls.canEnd) {
            if (controls.requiresEndConfirmation) {
              setIsHidden(false);
              setIsMinimized(false);
            }
            void controls.end();
          }
        } else if (key === 'm' && activeCall) toggleMute();
        else if (key === 'e') void hangupCall();
      } catch (error) {
        setErrorMessage(error.message || 'Call shortcut could not complete.');
      }
    };
    window.addEventListener('keydown', handleCallShortcut, true);
    return () => window.removeEventListener('keydown', handleCallShortcut, true);
  });

  const handleStartCall = async (e, directNumber = null, choice = null) => {
    e?.preventDefault?.();
    const selectedMode = choice?.method || callingMode;
    const landingNumber = choice?.mobile ?? agentMobile;
    const contactRef = choice?.contactRef;
    const rawTarget = directNumber || customerNumber;
    if (!rawTarget && !contactRef) return;
    if (startCallInFlightRef.current || optimisticCallRef.current || activeSessionRef.current || activeCall || incomingCall) return;
    if (choice && choice.scope !== directChoiceScope) return;
    if (contactRef && choice.branch !== adminCompanyFilter) return;
    if (selectedMode === 'mobile' && !normalizeIndianPhoneNumber(landingNumber)) {
      setErrorMessage('Valid agent mobile landing number required.');
      return;
    }
    if (selectedMode === 'browser_webrtc' && !['online', 'connecting'].includes(connectionState)) {
      alert('Browser softphone connect hone ke baad call karein.');
      return;
    }

    const formattedE164 = contactRef ? null : normalizeIndianPhoneNumber(rawTarget);
    if (!contactRef && !formattedE164) {
      alert('Valid 10-digit Indian phone number required');
      return;
    }
    const display10Digit = formattedE164?.slice(-10);
    if (!contactRef) setCustomerNumber(display10Digit);

    // Unhide and unminimize softphone so agent sees the call progress
    setIsHidden(false);
    setIsMinimized(false);

    // Dismiss previous announcement
    setCallAnnouncement(null);
    setErrorMessage('');
    if (choice?.requestId) {
      directChoiceRef.current = null;
      setDirectCallChoice(null);
      directCallOriginRef.current = null;
      setCallingMode(selectedMode);
      setAgentMobile(landingNumber);
      try { localStorage.setItem(`softphone_call_method:${directChoiceScope}`, selectedMode); } catch { /* Calling still works without storage. */ }
    }

    const clientRoomName = contactRef ? choice.roomName : `room_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    startCallInFlightRef.current = clientRoomName;

    // 1. Set immediate optimistic UI state! (0 ms latency, completely steady)
    const optimisticState = {
      roomName: clientRoomName,
      customerNumber: display10Digit,
      ...(contactRef && { contactDisplay: choice.display, contactName: choice.name }),
      callingMode: selectedMode,
      status: 'initiating',
      startTime: Date.now()
    };
    setOptimisticCall(optimisticState);
    optimisticCallRef.current = optimisticState;

    try {
      const recovery = connectionRecoveryRef.current;
      const agentId = agentDataRef.current?.id;
      const browser = selectedMode === 'browser_webrtc';
      const request = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomName: clientRoomName,
          ...(contactRef ? { contactRef } : { customerNumber: formattedE164 }),
          callingMode: selectedMode,
          agentEndpoint: agentData?.plivo_sip_uri,
          agentMobile: selectedMode === 'mobile' ? landingNumber : undefined
        })
      };
      const stopBeforeDial = message => {
        if (optimisticCallRef.current?.roomName !== clientRoomName) return;
        stopRingingAudio(clientRoomName);
        setOptimisticCall(null);
        optimisticCallRef.current = null;
        setErrorMessage(message);
      };
      let result, rejected = false, recovered = false;
      for (;;) {
        if (browser && (rejected || !recovery?.readyForCall())) {
          // Keep the original click claimed while reconnecting. Drop it after
          // cancellation, a new invitation, a long sleep or a workspace change.
          const ok = await recovery?.recoverRegistration(rejected);
          if (cancelledOutboundRoomsRef.current.has(clientRoomName)) return;
          if (!ok || !recovery.readyForCall() || Date.now() - optimisticState.startTime > 16000 ||
              connectionRecoveryRef.current !== recovery || agentDataRef.current?.id !== agentId ||
              dialScopeRef.current?.scope !== directChoiceScope || dialScopeRef.current?.branch !== adminCompanyFilter ||
              incomingGuardRef.current.current() || activeSessionRef.current ||
              optimisticCallRef.current?.roomName !== clientRoomName) {
            stopBeforeDial('Call not placed. Check Softphone registration and try again.');
            return;
          }
          recovered = true;
        }
        if (browser) pendingOutboundCallRef.current = { roomName: clientRoomName, startedAt: Date.now() };
        const res = await fetch('/api/plivo/start-call', request);
        const json = res.headers.get('content-type')?.includes('application/json');
        result = json ? await res.json() : null;
        if (res.ok && result) break;
        pendingOutboundCallRef.current = null;
        if (cancelledOutboundRoomsRef.current.has(clientRoomName)) return;
        // Retry ONLY this explicit pre-session rejection. Never replay a
        // provider request, a timeout, a generic conflict or a dropped response.
        rejected = browser && res.status === 409 && result?.code === 'ENDPOINT_NOT_REGISTERED' && result.dialStarted === false;
        if (rejected && recovery === connectionRecoveryRef.current && optimisticCallRef.current?.roomName === clientRoomName) {
          if (!recovered) continue;
          recovery.registrationFailed();
        }
        stopBeforeDial(result?.error || result?.message || `Call failed (${res.status})`);
        return;
      }
      if (cancelledOutboundRoomsRef.current.has(clientRoomName)) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const cleanup = await fetch('/api/plivo/controls/hangup-conference', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ roomName: clientRoomName })
            });
            if (cleanup.ok) break;
          } catch (cleanupError) {
            console.error('Failed to cancel outbound call:', cleanupError);
          }
        }
        return;
      }
      if (result.error) {
        pendingOutboundCallRef.current = null;
        stopRingingAudio(clientRoomName);
        setOptimisticCall(null);
        optimisticCallRef.current = null;
        setErrorMessage(result.error);
        alert("Call Error: " + result.error);
      } else {
        if (!directNumber) setCustomerNumber('');
        if (result.session) {
          if (['ended', 'failed'].includes(result.session.status)) {
            pendingOutboundCallRef.current = null;
            recentEndedSessionRef.current = { roomName: result.session.room_name, session: result.session, time: Date.now() };
            handleSessionTerminationAnnouncement(result.session);
          } else {
            updateActiveSession(result.session);
          }
          setOptimisticCall(null);
          optimisticCallRef.current = null;
        }
      }
    } catch (err) {
      if (cancelledOutboundRoomsRef.current.has(clientRoomName)) {
        return;
      }
      pendingOutboundCallRef.current = null;
      stopRingingAudio(clientRoomName);
      setOptimisticCall(null);
      optimisticCallRef.current = null;
      console.error('[Softphone] Outbound start-call error:', err);
      const errDetail = err?.message || 'Server connection error';
      setErrorMessage(`Failed to start call: ${errDetail}`);
      alert(`Failed to start call: ${errDetail}`);
    } finally {
      if (startCallInFlightRef.current === clientRoomName) startCallInFlightRef.current = null;
    }
  };

  const handleStartCallRef = useRef(handleStartCall);
  useEffect(() => {
    handleStartCallRef.current = handleStartCall;
  });

  // Global direct dial listener for table click-to-call actions
  useEffect(() => {
    const handleMakeCallEvent = (e, startDesktopLeadCall = false) => {
      const selection = e?.detail?.contactRef ? e.detail : null;
      if (selection && (selection.viewer !== userId || (selection.tenantId || null) !== (tenantId || null) ||
          selection.branch !== adminCompanyFilter || typeof selection.contactRef !== 'string' ||
          !/^[A-Za-z0-9_-]{32,1024}$/.test(selection.contactRef) || !/^room_[A-Za-z0-9_]{1,64}$/.test(selection.roomName) ||
          !/^•{6}\d{4}$/.test(selection.display))) return;
      const rawNum = e?.detail?.number || e?.detail?.phoneNumber || e?.detail;
      if (!rawNum) return;

      if (!agentDataRef.current) {
        alert("Softphone agent profile configure nahi hai ya load ho raha hai. Kripya thoda intezar karein.");
        return;
      }

      setIsHidden(false);
      setIsMinimized(false);

      if (activeCall || incomingCall || (activeSessionRef.current && activeSessionRef.current.status !== 'ended')) {
        alert("Ek call pehle se chal rahi hai. Kripya doosri call lagane se pehle use end karein.");
        return;
      }

      if (startCallInFlightRef.current || optimisticCallRef.current) return;
      const number = selection ? null : normalizeIndianPhoneNumber(String(rawNum));
      if (!selection && !number) { setErrorMessage('Valid 10-digit Indian phone number required.'); return; }
      const target = selection ? {
        contactRef: selection.contactRef, roomName: selection.roomName, display: selection.display,
        name: typeof selection.name === 'string' ? selection.name.slice(0, 120) : '', branch: selection.branch,
      } : { number: number.slice(-10) };
      if (selection?.startImmediately === true || startDesktopLeadCall) {
        directChoiceRef.current = null;
        directCallOriginRef.current = null;
        setDirectCallChoice(null);
        void handleStartCallRef.current(null, target.number ?? null, {
          ...target, method: callingMode === 'mobile' ? 'mobile' : 'browser_webrtc',
          scope: directChoiceScope,
        });
        return;
      }
      let method = 'browser_webrtc';
      try {
        if (localStorage.getItem(`softphone_call_method:${directChoiceScope}`) === 'mobile') method = 'mobile';
      } catch { /* Default method remains available when storage is blocked. */ }
      directCallOriginRef.current = typeof document === 'undefined' ? null : document.activeElement;
      const choice = { requestId: `${Date.now()}_${Math.random().toString(36).slice(2)}`, ...target, method, mobile: agentMobile, scope: directChoiceScope };
      directChoiceRef.current = choice.requestId;
      setDirectCallChoice(choice);
    };

    window.addEventListener('crm:make-call', handleMakeCallEvent);
    window.__crm_direct_call = (num, options) => {
      const device = window.navigator;
      const startDesktopLeadCall = options?.source === 'lead-data' && !(
        device.userAgentData?.mobile === true ||
        device.userAgentData?.platform === 'Android' ||
        /Android|iPhone|iPad|iPod|Mobi/i.test(device.userAgent) ||
        (device.platform === 'MacIntel' && device.maxTouchPoints > 1)
      );
      handleMakeCallEvent({ detail: { number: num } }, startDesktopLeadCall);
    };

    return () => {
      window.removeEventListener('crm:make-call', handleMakeCallEvent);
      delete window.__crm_direct_call;
    };
  }, [activeCall, incomingCall, directChoiceScope, callingMode, agentMobile, userId, tenantId, adminCompanyFilter]);

  useEffect(() => {
    if (!directCallChoice) return;
    if (directCallChoice.scope !== directChoiceScope ||
        (directCallChoice.contactRef && directCallChoice.branch !== adminCompanyFilter) ||
        activeCall || incomingCall || activeSession || optimisticCall) {
      directChoiceRef.current = null;
      directCallOriginRef.current = null;
      const reset = setTimeout(() => setDirectCallChoice(null), 0);
      return () => clearTimeout(reset);
    }
  }, [directCallChoice, directChoiceScope, adminCompanyFilter, activeCall, incomingCall, activeSession, optimisticCall]);

  const directChoiceNumber = directCallChoice?.scope === directChoiceScope
    ? directCallChoice.number || directCallChoice.contactRef : null;
  useEffect(() => {
    if (!directChoiceNumber) return;
    const frame = window.requestAnimationFrame(() => nodeRef.current?.querySelector('[data-direct-choice]')?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [directChoiceNumber]);

  const launcherProfileState = agentData ? 'ready' : profileLoadState === 'ready' ? 'unavailable' : profileLoadState;
  const launcherIsOpen = !!agentData && (!isHidden || !!incomingUuid);
  useEffect(() => {
    if (launcherPlacement !== 'header' || !userId) return;
    const publish = () => notifySoftphoneLauncher(LAUNCHER_STATE_EVENT, {
      userId, profileState: launcherProfileState, connectionState, isOpen: launcherIsOpen
    });
    const requested = event => { if (event.detail?.userId === userId) publish(); };
    const retry = event => {
      if (event.detail?.userId !== userId || launcherProfileState !== 'error') return;
      setProfileLoad(null);
      setAgentData(null);
      setProfileReloadAttempt(value => value + 1);
    };
    window.addEventListener(LAUNCHER_REQUEST_EVENT, requested);
    window.addEventListener(LAUNCHER_RETRY_EVENT, retry);
    publish();
    return () => {
      window.removeEventListener(LAUNCHER_REQUEST_EVENT, requested);
      window.removeEventListener(LAUNCHER_RETRY_EVENT, retry);
    };
  }, [userId, launcherPlacement, launcherProfileState, connectionState, launcherIsOpen]);

  if (!userId) return null;
  if (!agentData) {
    if (profileLoadState === 'ready' || launcherPlacement === 'header') return null; // Header owns loading/retry feedback when opted in.
    return (
      <div className={styles.launcherRoot}>
        <button
          type="button"
          className={styles.launcherButton}
          disabled={profileLoadState === 'loading'}
          aria-busy={profileLoadState === 'loading'}
          onClick={() => { setProfileLoad(null); setAgentData(null); setProfileReloadAttempt(value => value + 1); }}
          title={profileLoadState === 'error' ? 'Retry loading CRM Softphone' : 'Loading CRM Softphone'}
          aria-label={profileLoadState === 'error' ? 'Retry loading CRM Softphone' : 'Loading CRM Softphone'}
        >
          <PhoneCall size={15} />
          <span role="status">{profileLoadState === 'error' ? 'Retry' : 'Loading…'}</span>
        </button>
      </div>
    );
  }

  const hasActiveInteraction = !!(activeCall || incomingCall || (activeSession && activeSession.status !== 'ended') || optimisticCall);

  // Keep active controls mounted while docked/minimized so shortcuts retain
  // the live participant state and conference confirmation behavior.
  return (
    <>
      {isHidden && !incomingCall && launcherPlacement !== 'header' && (
      <div className={styles.launcherRoot}>
        <button
          type="button"
          onClick={handleUnhideWidget}
          className={styles.launcherButton}
          title="Click to open CRM Softphone"
          aria-label="Open CRM Softphone"
        >
          <PhoneCall size={15} />
          <span className={styles.statusDot} data-state={connectionState} />
        </button>
      </div>
      )}
    <Draggable 
      nodeRef={nodeRef} 
      handle=".drag-handle" 
      position={position}
      bounds={bounds}
      onDrag={handleDrag}
      onStop={handleDragStop}
    >
      <div ref={nodeRef} className={styles.shell} data-minimized={isMinimized} style={{ width: isMinimized ? '280px' : 'min(360px, calc(100vw - 16px))', display: isHidden && !incomingCall ? 'none' : undefined }}>
      {/* Widget Header (Click to toggle) */}
      <div className={styles.header}>
        <div className={styles.headerBrand}>
          <div className={`drag-handle ${styles.dragHandle}`}>
            <GripHorizontal size={16} />
          </div>
          <span className={styles.brandMark}><PhoneCall size={18} /></span>
          <span className={styles.headerTitle}>
            {isMinimized && callAnnouncement ? callAnnouncement.title : 'CRM Softphone'}
          </span>
          <span className={styles.version}>
            {SOFTPHONE_VERSION}
          </span>
          <span className={styles.statusDot} data-state={connectionState} />
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.iconButton}
            onClick={incomingRingtone.toggleEnabled}
            aria-label={`Incoming ringtone: ${incomingRingtone.enabled ? 'Sound On' : 'Silent'}`}
            aria-pressed={incomingRingtone.enabled}
            title={incomingRingtone.enabled ? 'Incoming sound: On — click for Silent' : 'Incoming sound: Silent — click for Sound On'}
          >
            {incomingRingtone.enabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
          <button 
            type="button"
            className={styles.iconButton}
            onClick={handleToggleMinimize}
            title={isMinimized ? "Expand" : "Minimize"}
          >
            {isMinimized ? <Maximize2 size={16} /> : <Minimize2 size={16} />}
          </button>
          <button 
            type="button"
            className={styles.iconButton}
            onClick={handleHideWidget}
            title="Hide Softphone"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Widget Body */}
        <div className={styles.body} style={{ display: isMinimized ? 'none' : undefined }}>
          {/* Connection Controls */}
          <div className={styles.connection}>
            <div className={styles.connectionInfo}>
              <span className={styles.connectionState} data-state={connectionState}>
                <span className={styles.statusDot} data-state={connectionState} />
                {connectionState === 'online' ? 'Online' : 
                 connectionState === 'connecting' ? 'Connecting...' : 
                 connectionState === 'error' ? 'Connection Error' : 'Offline'}
              </span>
              <span className={styles.endpoint}>
                Endpoint ID: {displayEndpointId || 'N/A'}
              </span>
            </div>
            <div style={{ flexShrink: 0 }}>
              {connectionState !== 'online' ? (
                <button 
                  onClick={() => connectionRecoveryRef.current?.connect()}
                  disabled={connectionState === 'connecting'}
                  className={`${styles.primaryButton} ${styles.compactButton}`}
                >
                  {connectionState === 'connecting' ? <Loader2 size={14} className="spin" /> : <ShieldAlert size={14} />} Connect
                </button>
              ) : (
                <button 
                  onClick={disconnectSoftphone}
                  className={`${styles.secondaryButton} ${styles.compactButton}`}
                >
                  Disconnect
                </button>
              )}
            </div>
          </div>

          {errorMessage && (
            <div className={styles.error} role="alert">
              <span>{errorMessage}</span>
              <button type="button" className={styles.iconButton} aria-label="Dismiss calling error" onClick={() => setErrorMessage('')}><X size={14} /></button>
            </div>
          )}
          {incomingActionState?.userId === userId && (!incomingUuid || incomingActionState.uuid === incomingUuid) && (
            <div role="status" style={{ fontSize: '12px', marginBottom: '12px', color: incomingActionState.status === 'error' ? 'var(--sp-danger)' : 'var(--sp-muted)' }}>
              {incomingActionState.message}
            </div>
          )}

          {/* Incoming Call Popup with Live Lead Identification */}
          {incomingCall && (
            <div className={styles.incoming}>
              <div className={styles.incomingEyebrow}>
                Incoming Call
              </div>

              {/* Lead Name / Identifier */}
              <div className={styles.incomingName}>
                {contactFor(incomingCall.callerNumber).name}
              </div>

              {/* Contact metadata is verified within the current tenant. */}
              <div style={{ marginBottom: '0.5rem' }}>
                {contactFor(incomingCall.callerNumber).source ? (
                  <span className={styles.leadBadge}>
                    ✓ Known Contact
                  </span>
                ) : (
                  <span className={styles.leadBadge}>
                    UnKnow Person
                  </span>
                )}
              </div>

              {/* Phone Number */}
              <div className={styles.incomingNumber}>
                +91 {incomingCall.callerNumber?.replace(/\D/g, '').slice(-10) || incomingCall.callerName}
              </div>

              <div className={styles.incomingHistory} role="status">
                {routingOptions?.lastOutboundCall ? <>
                  <span>Last called by </span><strong>{routingOptions.lastOutboundCall.agentName}</strong>
                  {routingOptions.lastOutboundCall.employeeCode && <span> · {routingOptions.lastOutboundCall.employeeCode}</span>}
                  <div className={styles.consultationHint}>
                    {Number.isFinite(Date.parse(routingOptions.lastOutboundCall.at)) && new Date(routingOptions.lastOutboundCall.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                    {' · '}{({ connected: 'Connected', no_answer: 'No answer', busy: 'Busy', rejected: 'Declined' })[routingOptions.lastOutboundCall.outcome] || 'Call attempted'}
                  </div>
                </> : routingOptions?.historyUnavailable ? 'Last call history is temporarily unavailable.'
                  : routingOptions && !routingOptions.error ? 'No verified outbound call history.'
                    : incomingToken ? 'Loading last call details…' : 'Last call details are unavailable for this invitation.'}
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginBottom: '12px' }}>
                <button
                  type="button"
                  className={`${styles.secondaryButton} ${styles.compactButton}`}
                  onClick={incomingRingtone.silence}
                  disabled={!incomingRingtone.enabled || incomingRingtone.isSilenced}
                >
                  <VolumeX size={14} />
                  {!incomingRingtone.enabled ? 'Ringtone Silent' : incomingRingtone.isSilenced ? 'Silenced' : 'Silence this call'}
                </button>
                {incomingRingtone.enabled && incomingRingtone.blocked && !incomingRingtone.isSilenced && (
                  <button type="button" className={`${styles.secondaryButton} ${styles.compactButton}`} onClick={incomingRingtone.enableSound}>
                    <Volume2 size={14} /> Enable sound
                  </button>
                )}
              </div>
              {!routingOptions && <div style={{ fontSize: '11px', marginBottom: '10px' }}>
                {incomingToken ? 'Loading call options…' : 'Routing options are unavailable for this invitation.'}
              </div>}
              {routingOptions?.error && <div role="status" className={styles.consultationHint}>
                <div>{routingOptions.error}</div>
                {!routingOptions.retrying && <button type="button" className={`${styles.secondaryButton} ${styles.compactButton}`} onClick={() => setIncomingOptionsRetry(value => value + 1)} disabled={incomingActionPending}>
                  <RotateCcw size={14} /> Retry call options
                </button>}
              </div>}
              <div className={styles.incomingActions} style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <button
                  type="button"
                  onClick={() => routeIncomingCall('forward')}
                  aria-busy={incomingActionPending && incomingActionState.action === 'forward'}
                  disabled={incomingActionPending || !routingOptions?.canForward}
                  title={routingOptions?.forwardError || (!routingOptions?.canForward ? 'No usable default forwarding number is available.' : 'Forward to the configured mobile number')}
                  className={styles.secondaryButton}
                >
                  {incomingActionPending && incomingActionState.action === 'forward' ? <><Loader2 size={15} className="spin" /> Forwarding…</> : <><PhoneForwarded size={15} /> Default Forward Call</>}
                </button>
                <button type="button" onClick={() => setIncomingAgentPicker({ uuid: incomingUuid, userId, selectedId: '' })} aria-busy={incomingActionPending && incomingActionState.action === 'next'} disabled={incomingActionPending || !routingOptions || !!routingOptions.error} className={styles.secondaryButton}>
                  {incomingActionPending && incomingActionState.action === 'next' ? <><Loader2 size={15} className="spin" /> Finding next agent…</> : <><SkipForward size={15} /> Next Agent</>}
                </button>
                <button
                  type="button"
                  onClick={() => routeIncomingCall('decline')}
                  aria-busy={incomingActionPending && incomingActionState.action === 'decline'}
                  disabled={incomingActionPending || !routingOptions?.canDecline}
                  className={styles.dangerButton}
                >
                  {incomingActionPending && incomingActionState.action === 'decline' ? <><Loader2 size={15} className="spin" /> Declining…</> : <><PhoneOff size={15} /> Decline Call</>}
                </button>
                <button
                  type="button"
                  onClick={answerCall}
                  disabled={incomingActionPending}
                  className={styles.primaryButton}
                >
                  <Phone size={15} /> Answer
                </button>
              </div>
              {showIncomingAgents && !incomingActionPending && <div className={styles.agentPicker}>
                <div className={styles.agentPickerHeader}>
                  <strong>Choose an online agent</strong>
                  <button type="button" className={styles.iconButton} aria-label="Refresh online agents" onClick={() => setIncomingOptionsRetry(value => value + 1)}><RotateCcw size={14} /></button>
                </div>
                {routingOptions?.agentError && <div role="status" className={styles.inlineError}>{routingOptions.agentError}</div>}
                <div className={styles.agentChoices}>
                  {incomingAgents.length ? incomingAgents.map(agent => <label key={agent.id} className={styles.agentChoice}>
                    <input type="radio" name="incoming-agent" checked={incomingAgentPicker.selectedId === agent.id}
                      onChange={() => setIncomingAgentPicker({ uuid: incomingUuid, userId, selectedId: agent.id })} />
                    <span><strong>{agent.name}</strong>{agent.employeeCode && <small>{agent.employeeCode}</small>}</span>
                    <span className={styles.onlineLabel}>Online</span>
                  </label>) : <div role="status" className={styles.consultationHint}>No other eligible online agent is available. You can still answer this call.</div>}
                </div>
                <div className={styles.consultationActions}>
                  <button type="button" className={styles.secondaryButton} onClick={() => setIncomingAgentPicker(null)}>Cancel selection</button>
                  <button type="button" className={styles.primaryButton} disabled={!incomingAgents.some(agent => agent.id === incomingAgentPicker.selectedId)}
                    onClick={() => routeIncomingCall('next', incomingAgentPicker.selectedId)}>Transfer to selected agent</button>
                </div>
              </div>}
            </div>
          )}

          {/* Call Outcome Announcement Banner */}
          {callAnnouncement && (
            <div className={styles.announcement} data-outcome={callAnnouncement.type}>
              <div className={styles.announcementHeader}>
                <div className={styles.announcementInfo}>
                  <div className={styles.announcementIcon}>
                    {callAnnouncement.type === 'rejected' ? <PhoneOff size={16} /> :
                     callAnnouncement.type === 'switched_off' ? <PhoneOff size={16} /> :
                     callAnnouncement.type === 'busy' ? <Clock size={16} /> :
                     <PhoneMissed size={16} />}
                  </div>
                  <div>
                    <div className={styles.announcementTitle}>
                      {callAnnouncement.title}
                    </div>
                    <div className={styles.announcementSubtitle}>
                      {callAnnouncement.subtitle} • +91 {callAnnouncement.customerNumber}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCallAnnouncement(null)}
                  className={styles.iconButton}
                  title="Dismiss"
                >
                  <X size={15} />
                </button>
              </div>

              {/* Quick Redial button */}
              {callAnnouncement.customerNumber && (
                <div className={styles.announcementActions}>
                  <button
                    type="button"
                    onClick={() => {
                      const num = callAnnouncement.customerNumber;
                      handleStartCall(null, num);
                    }}
                    className={styles.primaryButton}
                  >
                    <RotateCcw size={13} /> Dobara Call Lagayein (Redial)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCallAnnouncement(null)}
                    className={styles.secondaryButton}
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Active Call Status & Controls (Only rendered when there is no ActiveCallPanel activeSession, e.g. optimistic outbound connecting or direct inbound call) */}
          {(!activeSession || activeSession.status === 'ended') && (optimisticCall || (activeCall && activeCall.direction === 'inbound')) && (
            <div className={styles.directCall}>
              <div className={styles.callState} style={{ justifyContent: 'center' }} data-connected={!!(activeSession?.status === 'connected' || activeSession?.customer_answer_time || (activeCall && activeCall.direction === 'inbound'))}>
                <span className={styles.callStateDot} />
                {(activeSession?.status === 'connected' || activeSession?.customer_answer_time || (activeCall && activeCall.direction === 'inbound'))
                  ? 'Call Connected'
                  : (activeSession?.status === 'customer_ringing'
                      ? 'Carrier is trying customer line...'
                      : 'Connecting to Line...')}
              </div>

              {/* Target Number */}
              <div className={styles.incomingName}>
                {optimisticCall?.contactName || contactFor(optimisticCall?.customerNumber || activeSession?.customer_number || activeCall?.remote).name}
              </div>
              <div className={styles.directNumber}>
                +91 {optimisticCall?.contactDisplay || String(optimisticCall?.customerNumber || activeSession?.customer_number || activeCall?.remote || '').replace(/[^0-9]/g, '').slice(-10) || 'Customer'}
              </div>

              <div className={styles.duration}>
                {(activeSession?.status === 'connected' || activeSession?.customer_answer_time || (activeCall && activeCall.direction === 'inbound')) ? formatDuration(callDuration) : '00:00'}
              </div>
              <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center' }}>
                {activeCall && (
                  <button 
                    onClick={toggleMute}
                    className={styles.participantButton}
                    aria-pressed={isMuted}
                    title={isMuted ? "Unmute" : "Mute"}
                  >
                    {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
                  </button>
                )}
                <button 
                  onClick={hangupCall}
                  className={styles.dangerButton}
                  title="End Call (Hang Up)"
                >
                  <PhoneOff size={18} />
                </button>
              </div>
            </div>
          )}

          {/* Call Center Active Session Panel (Merge, Mute Participants, etc.) */}
          {activeSession && activeSession.status !== 'ended' && (
            <div>
              <ActiveCallPanel session={activeSession} agentData={agentData} userId={userId} onCallEnded={handleActivePanelCallEnded}
                tenantId={tenantId} adminCompanyFilter={adminCompanyFilter}
                durationLabel={formatDuration(callDuration)}
                onToggleMute={activeCall && plivoClient && activeSession.calling_mode === 'browser_webrtc' ? toggleMute : undefined}
                microphoneMuted={isMuted} shortcutControlsRef={callShortcutControlsRef} />
            </div>
          )}

          {/* Outbound Dialer (Only visible when no active calls) */}
          {!hasActiveInteraction && directCallChoice?.scope === directChoiceScope && (
            <div className={styles.callChooser} role="dialog" aria-labelledby="crm-direct-call-title"
              onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeDirectChoice(); } }}>
              <strong id="crm-direct-call-title">Choose calling method</strong>
              <span className={styles.directChoiceNumber}>
                {directCallChoice.name && `${directCallChoice.name} · `}+91 {directCallChoice.display || directCallChoice.number}
              </span>
              <form onSubmit={event => {
                event.preventDefault();
                if (directChoiceRef.current !== directCallChoice.requestId) return;
                void handleStartCallRef.current?.(null, directCallChoice.number, directCallChoice);
              }}>
                <div className={styles.methodToggle} role="group" aria-label="Direct call method">
                  {['browser_webrtc', 'mobile'].map(method => (
                    <button key={method} type="button" data-direct-choice={method === 'browser_webrtc' ? true : undefined}
                      aria-pressed={directCallChoice.method === method}
                      onClick={() => setDirectCallChoice(previous => previous ? { ...previous, method } : null)}>{method === 'mobile' ? <Phone size={15} /> : <Headphones size={15} />}
                      {method === 'mobile' ? 'Via Mobile' : 'Browser / WebRTC'}</button>
                  ))}
                </div>
                {directCallChoice.method === 'mobile' ? (
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="crm-direct-agent-mobile">Agent mobile landing number</label>
                    <div className={styles.numberField}><span className={styles.countryCode}>+91</span>
                      <input id="crm-direct-agent-mobile" className={styles.textInput} inputMode="numeric" maxLength={10}
                        value={directCallChoice.mobile} placeholder="Agent Mobile Number"
                        onChange={event => {
                          const mobile = event.target.value.replace(/[^0-9]/g, '');
                          setDirectCallChoice(previous => previous ? { ...previous, mobile } : null);
                        }} />
                    </div>
                    <small>Your mobile rings first, then the customer.</small>
                  </div>
                ) : <p className={styles.chooserHint} role="status">{connectionState === 'online'
                  ? 'Browser ready. Allow microphone access when your browser asks.' : 'Connect the browser softphone above to use WebRTC.'}</p>}
                <div className={styles.choiceActions}>
                  <button type="button" className={styles.secondaryButton} onClick={closeDirectChoice}>Cancel</button>
                  <button type="submit" className={styles.primaryButton}
                    disabled={directCallChoice.method === 'browser_webrtc' ? connectionState !== 'online' : !normalizeIndianPhoneNumber(directCallChoice.mobile)}>
                    <Phone size={15} /> Start call
                  </button>
                </div>
              </form>
            </div>
          )}
          {!hasActiveInteraction && directCallChoice?.scope !== directChoiceScope && (
            <div className={styles.dialer}>
              <form onSubmit={handleStartCall}>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="crm-softphone-customer-number">Customer number</label>
                  <div className={styles.numberField}>
                    <span className={styles.countryCode}>+91</span>
                    <input 
                      type="text" 
                      id="crm-softphone-customer-number"
                      inputMode="numeric"
                      value={customerNumber}
                      onChange={(e) => setCustomerNumber(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder="Mobile Number"
                      className={styles.textInput}
                      maxLength={10}
                    />
                  </div>
                </div>

                <div className={styles.field}>
                  <span className={styles.label} id="crm-softphone-calling-mode-label">Calling method</span>
                  <div className={styles.methodToggle} role="group" aria-labelledby="crm-softphone-calling-mode-label">
                    <button type="button" aria-pressed={callingMode === 'browser_webrtc'}
                      onClick={() => setCallingMode('browser_webrtc')}>
                      <Headphones size={15} /> Browser
                    </button>
                    <button type="button" aria-pressed={callingMode === 'mobile'}
                      onClick={() => setCallingMode('mobile')}>
                      <Phone size={15} /> Via Mobile
                    </button>
                  </div>
                </div>

                {callingMode === 'mobile' && (
                  <div className={styles.field}>
                    <label className={styles.label} htmlFor="crm-softphone-agent-mobile">Agent Mobile (Call Landing Number)</label>
                    <div className={styles.numberField}>
                      <span className={styles.countryCode}>+91</span>
                      <input 
                        type="text" 
                        id="crm-softphone-agent-mobile"
                        inputMode="numeric"
                        value={agentMobile}
                        onChange={(e) => setAgentMobile(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="Agent Mobile Number"
                        className={styles.textInput}
                        maxLength={10}
                      />
                    </div>
                  </div>
                )}

                <button 
                  type="submit"
                  disabled={
                    !customerNumber || 
                    customerNumber.length < 10 || 
                    (callingMode === 'browser_webrtc' && connectionState !== 'online') ||
                    (callingMode === 'mobile' && (!agentMobile || agentMobile.length < 10))
                  }
                  className={`${styles.primaryButton} ${styles.callButton}`}
                >
                  <PhoneCall size={16} />
                  {callingMode === 'browser_webrtc' && connectionState !== 'online' 
                    ? 'Connect Softphone First' 
                    : 'Call Customer'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </Draggable>
    </>
  );
}
