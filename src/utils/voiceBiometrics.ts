/**
 * Browser Web Audio API Voice Biometrics Feature Extractor
 * Extracts a normalized 24-dimensional acoustic voiceprint vector from live microphone
 * capture or an uploaded audio sample (16 log-spaced mel-band energies + spectral centroid,
 * rolloff, flatness, zero-crossing rate, RMS contour, and 3 formant band ratios).
 */

export const VOICE_BIOMETRIC_DIM = 24;

export interface VoiceCaptureResult {
  vector: number[];
  voicedFrames: number;
  durationMs: number;
  averageRms: number;
  peakRms: number;
}

export interface LiveVoiceProgress {
  elapsedMs: number;
  durationMs: number;
  rms: number;
  bars: number[];
}

function normalizeVector(raw: number[]): number[] {
  const len = VOICE_BIOMETRIC_DIM;
  const out = new Array<number>(len).fill(0);
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    const val = Number.isFinite(raw[i]) ? raw[i] : 0;
    out[i] = val;
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-6) {
    return out;
  }
  return out.map((v) => Number((v / norm).toFixed(5)));
}

function extractFrameFeatures(
  freqData: Float32Array,
  timeData: Float32Array,
  sampleRate: number
): { rms: number; features: number[] } {
  // Compute RMS & zero-crossing rate in time domain
  let sumSq = 0;
  let zeroCrossings = 0;
  for (let i = 0; i < timeData.length; i += 1) {
    const s = timeData[i];
    sumSq += s * s;
    if (i > 0 && ((timeData[i - 1] >= 0 && s < 0) || (timeData[i - 1] < 0 && s >= 0))) {
      zeroCrossings += 1;
    }
  }
  const rms = Math.sqrt(sumSq / Math.max(1, timeData.length));
  const zcr = zeroCrossings / Math.max(1, timeData.length);

  // Convert dB frequency bins to linear magnitude
  const binCount = freqData.length;
  const nyquist = sampleRate / 2;
  const magnitudes = new Float32Array(binCount);
  let totalMag = 0;
  let weightedFreqSum = 0;
  let logMagSum = 0;

  for (let i = 1; i < binCount; i += 1) {
    const db = Math.max(-110, Math.min(0, freqData[i]));
    const mag = Math.pow(10, db / 20);
    magnitudes[i] = mag;
    totalMag += mag;
    const freq = (i / binCount) * nyquist;
    weightedFreqSum += mag * freq;
    logMagSum += Math.log(mag + 1e-8);
  }

  // 16 log-spaced acoustic bands from 85 Hz to 6400 Hz (human vocal spectrum)
  const minHz = 85;
  const maxHz = Math.min(6400, nyquist - 100);
  const bandEnergies = new Array<number>(16).fill(0);
  const logMin = Math.log(minHz);
  const logMax = Math.log(maxHz);

  for (let b = 0; b < 16; b += 1) {
    const fLow = Math.exp(logMin + ((logMax - logMin) * b) / 16);
    const fHigh = Math.exp(logMin + ((logMax - logMin) * (b + 1)) / 16);
    const startBin = Math.max(1, Math.floor((fLow / nyquist) * binCount));
    const endBin = Math.min(binCount - 1, Math.max(startBin + 1, Math.ceil((fHigh / nyquist) * binCount)));
    let bandSum = 0;
    for (let k = startBin; k < endBin; k += 1) {
      bandSum += magnitudes[k];
    }
    bandEnergies[b] = Math.log1p((bandSum / Math.max(1, endBin - startBin)) * 60);
  }

  // Spectral centroid (normalized 0..1)
  const centroid = totalMag > 1e-7 ? (weightedFreqSum / totalMag) / nyquist : 0;

  // Spectral rolloff (85% cumulative energy frequency, normalized 0..1)
  let rolloff = 0;
  let cumulative = 0;
  const targetEnergy = totalMag * 0.85;
  for (let i = 1; i < binCount; i += 1) {
    cumulative += magnitudes[i];
    if (cumulative >= targetEnergy) {
      rolloff = i / binCount;
      break;
    }
  }

  // Spectral flatness
  const geomMean = Math.exp(logMagSum / Math.max(1, binCount - 1));
  const arithMean = totalMag / Math.max(1, binCount - 1);
  const flatness = arithMean > 1e-8 ? Math.min(1, geomMean / arithMean) : 0;

  // Low / mid / high vocal formant ratios
  const lowBand = bandEnergies.slice(0, 5).reduce((a, b) => a + b, 0) / 5;
  const midBand = bandEnergies.slice(5, 11).reduce((a, b) => a + b, 0) / 6;
  const highBand = bandEnergies.slice(11, 16).reduce((a, b) => a + b, 0) / 5;
  const bandTotal = lowBand + midBand + highBand + 1e-6;

  return {
    rms,
    features: [
      ...bandEnergies,
      centroid * 2.5,
      rolloff * 2.0,
      flatness * 1.5,
      zcr * 3.0,
      Math.min(1, rms * 6),
      lowBand / bandTotal,
      midBand / bandTotal,
      highBand / bandTotal,
    ],
  };
}

/**
 * Captures live microphone audio for `durationMs` (default 3200ms) and extracts
 * a normalized 24-dim acoustic voiceprint vector.
 */
export async function captureLiveVoiceprint(options?: {
  durationMs?: number;
  onProgress?: (progress: LiveVoiceProgress) => void;
  signal?: AbortSignal;
}): Promise<VoiceCaptureResult> {
  const durationMs = options?.durationMs ?? 3200;

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new Error('Microphone capture is not available in this browser context. Use audio file upload instead.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
    },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('Web Audio API is unavailable in this browser.');
  }

  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.55;
  source.connect(analyser);

  const freqData = new Float32Array(analyser.frequencyBinCount);
  const timeData = new Float32Array(analyser.fftSize);

  const accum = new Array<number>(VOICE_BIOMETRIC_DIM).fill(0);
  const allAccum = new Array<number>(VOICE_BIOMETRIC_DIM).fill(0);
  let voicedFrames = 0;
  let totalFrames = 0;
  let rmsSum = 0;
  let peakRms = 0;

  const startTime = performance.now();

  try {
    await new Promise<void>((resolve, reject) => {
      const sampleLoop = () => {
        if (options?.signal?.aborted) {
          reject(new Error('Voice capture cancelled.'));
          return;
        }
        const elapsedMs = performance.now() - startTime;
        analyser.getFloatFrequencyData(freqData);
        analyser.getFloatTimeDomainData(timeData);

        const { rms, features } = extractFrameFeatures(freqData, timeData, audioCtx.sampleRate);
        totalFrames += 1;
        rmsSum += rms;
        if (rms > peakRms) peakRms = rms;

        for (let i = 0; i < VOICE_BIOMETRIC_DIM; i += 1) {
          allAccum[i] += features[i];
        }

        // Voice activity threshold so silence does not dilute voiceprint signature
        if (rms >= 0.012) {
          voicedFrames += 1;
          for (let i = 0; i < VOICE_BIOMETRIC_DIM; i += 1) {
            accum[i] += features[i];
          }
        }

        if (options?.onProgress) {
          const bars = features.slice(0, 16).map((v) => Math.max(0.08, Math.min(1, v / 3.4)));
          options.onProgress({
            elapsedMs: Math.min(durationMs, elapsedMs),
            durationMs,
            rms,
            bars,
          });
        }

        if (elapsedMs >= durationMs) {
          resolve();
          return;
        }
        window.setTimeout(sampleLoop, 45);
      };

      sampleLoop();
    });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    await audioCtx.close().catch(() => {});
  }

  if (peakRms < 0.008) {
    throw new Error('No voice audio detected. Check your microphone input and speak the passphrase clearly.');
  }

  const divisor = voicedFrames >= 4 ? voicedFrames : Math.max(1, totalFrames);
  const sourceAccum = voicedFrames >= 4 ? accum : allAccum;
  const meanVec = sourceAccum.map((v) => v / divisor);

  return {
    vector: normalizeVector(meanVec),
    voicedFrames,
    durationMs,
    averageRms: Number((rmsSum / Math.max(1, totalFrames)).toFixed(4)),
    peakRms: Number(peakRms.toFixed(4)),
  };
}

/**
 * Extracts a normalized 24-dim acoustic voiceprint vector from an uploaded audio file (WAV/MP3/WebM/OGG)
 * for devices without live microphone access.
 */
export async function extractVoiceprintFromAudioFile(file: File): Promise<VoiceCaptureResult> {
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Audio sample must be under 12 MB.');
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is unavailable in this browser.');
  }

  const audioCtx = new AudioCtx();
  try {
    const buffer = await file.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(buffer);
    const channelData = decoded.getChannelData(0);
    const sampleRate = decoded.sampleRate;
    const frameSize = 1024;
    const hop = 512;

    const accum = new Array<number>(VOICE_BIOMETRIC_DIM).fill(0);
    let voicedFrames = 0;
    let rmsSum = 0;
    let peakRms = 0;
    let totalFrames = 0;

    // Simple radix-independent DFT over 16 log-spaced vocal bands for deterministic offline decoding
    const minHz = 85;
    const maxHz = Math.min(6400, sampleRate / 2 - 100);
    const logMin = Math.log(minHz);
    const logMax = Math.log(maxHz);
    const bandFreqs = Array.from({ length: 16 }, (_, b) =>
      Math.exp(logMin + ((logMax - logMin) * (b + 0.5)) / 16)
    );

    const maxSamples = Math.min(channelData.length, sampleRate * 8);
    for (let offset = 0; offset + frameSize <= maxSamples; offset += hop) {
      let sumSq = 0;
      let zc = 0;
      for (let i = 0; i < frameSize; i += 1) {
        const s = channelData[offset + i];
        sumSq += s * s;
        if (i > 0) {
          const prev = channelData[offset + i - 1];
          if ((prev >= 0 && s < 0) || (prev < 0 && s >= 0)) zc += 1;
        }
      }
      const rms = Math.sqrt(sumSq / frameSize);
      totalFrames += 1;
      rmsSum += rms;
      if (rms > peakRms) peakRms = rms;
      if (rms < 0.01) continue;

      voicedFrames += 1;
      // Goertzel-style band magnitude estimation
      const bandEnergies = bandFreqs.map((freq) => {
        const omega = (2 * Math.PI * freq) / sampleRate;
        let re = 0;
        let im = 0;
        for (let n = 0; n < frameSize; n += 4) {
          const sample = channelData[offset + n];
          const angle = omega * n;
          re += sample * Math.cos(angle);
          im -= sample * Math.sin(angle);
        }
        const mag = Math.sqrt(re * re + im * im) / (frameSize / 4);
        return Math.log1p(mag * 60);
      });

      let weightedBand = 0;
      let bandSum = 0;
      for (let b = 0; b < 16; b += 1) {
        weightedBand += bandEnergies[b] * (b / 15);
        bandSum += bandEnergies[b];
      }
      const centroid = bandSum > 1e-6 ? weightedBand / bandSum : 0;
      const lowBand = bandEnergies.slice(0, 5).reduce((a, b) => a + b, 0) / 5;
      const midBand = bandEnergies.slice(5, 11).reduce((a, b) => a + b, 0) / 6;
      const highBand = bandEnergies.slice(11, 16).reduce((a, b) => a + b, 0) / 5;
      const bandTotal = lowBand + midBand + highBand + 1e-6;

      const feats = [
        ...bandEnergies,
        centroid * 2.5,
        Math.min(1, centroid * 1.3) * 2.0,
        Math.min(1, (highBand + 0.05) / (lowBand + 0.2)) * 1.5,
        (zc / frameSize) * 3.0,
        Math.min(1, rms * 6),
        lowBand / bandTotal,
        midBand / bandTotal,
        highBand / bandTotal,
      ];

      for (let i = 0; i < VOICE_BIOMETRIC_DIM; i += 1) {
        accum[i] += feats[i];
      }
    }

    if (voicedFrames < 2) {
      throw new Error('Audio clip did not contain enough voiced speech to compute a voiceprint.');
    }

    return {
      vector: normalizeVector(accum.map((v) => v / voicedFrames)),
      voicedFrames,
      durationMs: Math.round(decoded.duration * 1000),
      averageRms: Number((rmsSum / Math.max(1, totalFrames)).toFixed(4)),
      peakRms: Number(peakRms.toFixed(4)),
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}
