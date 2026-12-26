'use client';

/**
 * Electron Windows Desktop SpeechRecognition Polyfill
 *
 * Electron binaries do not ship Google's proprietary Web Speech API keys, so
 * window.webkitSpeechRecognition fails silently with network errors.
 *
 * This shim activates STRICTLY inside SPC Workspace Windows Desktop
 * (window.desktopApp?.isDesktop === true). Chrome, Edge, PWA, Android, and iOS
 * continue using their native SpeechRecognition unchanged.
 */

const SPEECH_RMS_THRESHOLD = 0.015;
const SILENCE_FLUSH_MS = 1200;
const MAX_SEGMENT_MS = 9000;
const MIN_FINAL_AUDIO_BYTES = 1200;
const VAD_POLL_MS = 100;

function pickSupportedMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

function createResultList(entries) {
  const list = entries.map((entry) => {
    const alt = { transcript: entry.transcript, confidence: 0.95 };
    return {
      0: alt,
      length: 1,
      isFinal: true,
      item: (i) => (i === 0 ? alt : null),
    };
  });
  list.item = (i) => list[i] || null;
  return list;
}

class DesktopSpeechRecognition {
  constructor() {
    this.continuous = false;
    this.interimResults = false;
    this.lang = 'hi-IN';
    this.maxAlternatives = 1;

    this.onstart = null;
    this.onresult = null;
    this.onerror = null;
    this.onend = null;
    this.onaudiostart = null;
    this.onaudioend = null;
    this.onspeechstart = null;
    this.onspeechend = null;

    this._listeners = new Map();
    this._active = false;
    this._stopping = false;
    this._aborted = false;
    this._stream = null;
    this._audioCtx = null;
    this._analyser = null;
    this._vadTimer = null;
    this._recorder = null;
    this._chunks = [];
    this._hasSpeech = false;
    this._speechStarted = false;
    this._lastSpeechAt = 0;
    this._segmentStartedAt = 0;
    this._rotating = false;
    this._results = [];
    this._pendingUploads = new Set();
    this._mimeType = '';
  }

  addEventListener(type, listener) {
    if (typeof listener !== 'function') return;
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(listener);
  }

  removeEventListener(type, listener) {
    this._listeners.get(type)?.delete(listener);
  }

  _emit(type, payload = {}) {
    const event = { type, target: this, currentTarget: this, ...payload };
    const propHandler = this[`on${type}`];
    if (typeof propHandler === 'function') {
      try {
        propHandler(event);
      } catch (err) {
        console.warn(`[DesktopSpeech] on${type} handler error:`, err);
      }
    }
    const listeners = this._listeners.get(type);
    if (listeners) {
      for (const fn of listeners) {
        try {
          fn(event);
        } catch (err) {
          console.warn(`[DesktopSpeech] ${type} listener error:`, err);
        }
      }
    }
  }

  _clearVadTimer() {
    if (this._vadTimer) {
      clearInterval(this._vadTimer);
      this._vadTimer = null;
    }
  }

  _releaseMedia() {
    this._clearVadTimer();
    if (this._stream) {
      try {
        this._stream.getTracks().forEach((t) => t.stop());
      } catch {}
      this._stream = null;
    }
    if (this._audioCtx) {
      try {
        void this._audioCtx.close();
      } catch {}
      this._audioCtx = null;
    }
    this._analyser = null;
  }

  _startVadMonitor() {
    if (!this._analyser) return;
    const data = new Uint8Array(this._analyser.fftSize);
    this._vadTimer = setInterval(() => {
      if (!this._active || this._stopping || this._aborted || !this._analyser || this._rotating) {
        return;
      }
      this._analyser.getByteTimeDomainData(data);
      let sumSq = 0;
      for (let i = 0; i < data.length; i++) {
        const centered = (data[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / data.length);
      const now = Date.now();

      if (rms >= SPEECH_RMS_THRESHOLD) {
        this._lastSpeechAt = now;
        if (!this._hasSpeech) {
          this._hasSpeech = true;
          if (!this._speechStarted) {
            this._speechStarted = true;
            this._emit('speechstart');
          }
        }
      }

      const elapsed = now - this._segmentStartedAt;
      const silenceMs = this._lastSpeechAt > 0 ? now - this._lastSpeechAt : 0;

      if (this._hasSpeech && (silenceMs >= SILENCE_FLUSH_MS || elapsed >= MAX_SEGMENT_MS)) {
        this._rotateSegment(!this.continuous);
      } else if (!this._hasSpeech && elapsed >= MAX_SEGMENT_MS) {
        // Drop silent segment cleanly without hitting /api/stt
        this._rotateSegment(false);
      }
    }, VAD_POLL_MS);
  }

  _startRecorderSegment() {
    if (!this._stream || this._stopping || this._aborted) return;
    this._chunks = [];
    this._hasSpeech = !this._analyser;
    this._lastSpeechAt = 0;
    this._segmentStartedAt = Date.now();
    this._rotating = false;

    const options = this._mimeType ? { mimeType: this._mimeType } : undefined;
    let recorder;
    try {
      recorder = new MediaRecorder(this._stream, options);
    } catch {
      recorder = new MediaRecorder(this._stream);
    }

    const hadSpeechRef = () => this._hasSpeech;
    const activeChunks = this._chunks;
    let capturedSpeech = false;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        activeChunks.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const shouldUpload = !this._aborted && (capturedSpeech || hadSpeechRef());
      const mime = recorder.mimeType || this._mimeType || 'audio/webm';
      const blob = new Blob(activeChunks, { type: mime });
      const uploadPromise =
        shouldUpload && blob.size >= MIN_FINAL_AUDIO_BYTES
          ? this._transcribeBlob(blob)
          : Promise.resolve();

      this._pendingUploads.add(uploadPromise);
      void uploadPromise.finally(() => {
        this._pendingUploads.delete(uploadPromise);
      });

      if (this._stopping) {
        this._releaseMedia();
        void Promise.allSettled([...this._pendingUploads]).finally(() => {
          const wasActive = this._active;
          this._active = false;
          this._stopping = false;
          this._recorder = null;
          if (wasActive) {
            this._emit('audioend');
            this._emit('end');
          }
        });
      } else if (!this._aborted && this._stream) {
        this._startRecorderSegment();
      }
    };

    recorder._markSpeech = () => {
      capturedSpeech = true;
    };

    this._recorder = recorder;
    try {
      recorder.start();
    } catch (err) {
      this._emit('error', { error: 'audio-capture', message: err?.message || 'Microphone recorder failed.' });
      this.abort();
    }
  }

  _rotateSegment(finishAfter) {
    if (this._rotating || !this._recorder) return;
    this._rotating = true;
    if (this._hasSpeech && typeof this._recorder._markSpeech === 'function') {
      this._recorder._markSpeech();
    }
    if (this._speechStarted) {
      this._speechStarted = false;
      this._emit('speechend');
    }
    if (finishAfter) {
      this._stopping = true;
    }
    try {
      if (this._recorder.state !== 'inactive') {
        this._recorder.stop();
      }
    } catch {
      this._rotating = false;
    }
  }

  async _transcribeBlob(blob) {
    try {
      const form = new FormData();
      form.append('audio', blob, 'dictation.webm');
      form.append('lang', this.lang || 'hi-IN');

      const res = await fetch('/api/stt', {
        method: 'POST',
        body: form,
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        const msg = errJson?.error || `Speech transcription failed (${res.status}).`;
        this._emit('error', {
          error: res.status === 401 ? 'service-not-allowed' : 'network',
          message: msg,
        });
        return;
      }

      const data = await res.json().catch(() => ({}));
      const text = typeof data?.text === 'string' ? data.text.trim() : '';
      if (!text || this._aborted) return;

      const idx = this._results.length;
      this._results.push({ transcript: text });
      this._emit('result', {
        resultIndex: idx,
        results: createResultList(this._results),
      });
    } catch (err) {
      if (!this._aborted) {
        this._emit('error', {
          error: 'network',
          message: err?.message || 'Unable to reach speech service.',
        });
      }
    }
  }

  start() {
    if (this._active) return;
    this._active = true;
    this._stopping = false;
    this._aborted = false;
    this._results = [];
    this._speechStarted = false;

    if (!navigator?.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this._active = false;
      this._emit('error', { error: 'audio-capture', message: 'Microphone recording is unavailable.' });
      this._emit('end');
      return;
    }

    this._mimeType = pickSupportedMimeType();

    void navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      .then((stream) => {
        if (this._aborted || this._stopping) {
          stream.getTracks().forEach((t) => t.stop());
          this._active = false;
          this._emit('end');
          return;
        }

        this._stream = stream;
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            this._audioCtx = new AudioCtx();
            const source = this._audioCtx.createMediaStreamSource(stream);
            const analyser = this._audioCtx.createAnalyser();
            analyser.fftSize = 512;
            source.connect(analyser);
            this._analyser = analyser;
          }
        } catch {
          // Proceed even if AudioContext analyser is unavailable
        }

        this._emit('start');
        this._emit('audiostart');
        this._startRecorderSegment();
        this._startVadMonitor();
      })
      .catch((err) => {
        this._active = false;
        const name = String(err?.name || '');
        const code =
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'not-allowed'
            : 'audio-capture';
        const message =
          code === 'not-allowed'
            ? 'Microphone permission denied. Allow microphone in Windows Settings > Privacy > Microphone.'
            : err?.message || 'Unable to access microphone.';
        this._emit('error', { error: code, message });
        this._emit('end');
      });
  }

  stop() {
    if (!this._active || this._stopping) return;
    this._stopping = true;
    this._clearVadTimer();

    if (this._recorder && this._recorder.state !== 'inactive') {
      if (this._hasSpeech && typeof this._recorder._markSpeech === 'function') {
        this._recorder._markSpeech();
      }
      try {
        this._recorder.stop();
        return;
      } catch {}
    }

    this._releaseMedia();
    void Promise.allSettled([...this._pendingUploads]).finally(() => {
      const wasActive = this._active;
      this._active = false;
      this._stopping = false;
      this._recorder = null;
      if (wasActive) {
        this._emit('audioend');
        this._emit('end');
      }
    });
  }

  abort() {
    if (!this._active && !this._stream && !this._recorder) return;
    this._aborted = true;
    this._stopping = true;
    this._clearVadTimer();
    try {
      if (this._recorder && this._recorder.state !== 'inactive') {
        this._recorder.stop();
      }
    } catch {}
    this._releaseMedia();
    const wasActive = this._active;
    this._active = false;
    this._stopping = false;
    this._recorder = null;
    if (wasActive) {
      this._emit('audioend');
      this._emit('end');
    }
  }
}

export function installDesktopSpeechPolyfill() {
  if (typeof window === 'undefined') return false;
  if (!window.desktopApp?.isDesktop) return false;
  if (window.__spcDesktopSpeechInstalled) return true;

  window.SpeechRecognition = DesktopSpeechRecognition;
  window.webkitSpeechRecognition = DesktopSpeechRecognition;
  window.__spcDesktopSpeechInstalled = true;
  return true;
}
