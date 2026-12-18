import {
  AudioDeviceInfo,
  AudioTelemetry,
  BusState,
  DspChainConfig,
  MixerChannelId,
  MixerChannelState,
} from '../types/audio';

function dbToGain(db: number): number {
  if (db <= -47.5) return 0;
  return Math.pow(10, db / 20);
}

function linearToDb(lin: number): number {
  return lin > 1e-5 ? 20 * Math.log10(lin) : -96;
}

type SinkAudioElement = HTMLAudioElement;

interface ChannelNodes {
  inputGain: GainNode;
  panNode: StereoPannerNode;
  meterAnalyser: AnalyserNode;
  meterBuf: Float32Array<ArrayBuffer>;
  toDsp: GainNode;
  toB1Direct: GainNode;
  toA1Direct: GainNode;
  toRecDirect: GainNode;
}

export class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private initialized = false;

  private phoneWorklet: AudioWorkletNode | null = null;
  private dspWorklet: AudioWorkletNode | null = null;
  private recProcessedTap: AudioWorkletNode | null = null;
  private recRawTap: AudioWorkletNode | null = null;
  private recSinkMute: GainNode | null = null;

  private recordingActive = false;
  private recordingDual = false;
  private recStartTimeMs = 0;
  private recProcChunksL: Float32Array[] = [];
  private recProcChunksR: Float32Array[] = [];
  private recRawChunksL: Float32Array[] = [];
  private recRawChunksR: Float32Array[] = [];
  private recProcStopResolve: (() => void) | null = null;
  private recRawStopResolve: (() => void) | null = null;

  private dspInputSum: GainNode | null = null;
  private preEqAnalyser: AnalyserNode | null = null;
  private postEqAnalyser: AnalyserNode | null = null;

  private dspToB1: GainNode | null = null;
  private dspToA1: GainNode | null = null;
  private dspToRec: GainNode | null = null;

  private busB1Master: GainNode | null = null;
  private busA1Master: GainNode | null = null;
  private busRecMaster: GainNode | null = null;

  private busB1Analyser: AnalyserNode | null = null;
  private busA1Analyser: AnalyserNode | null = null;
  private busRecAnalyser: AnalyserNode | null = null;

  private busB1Dest: MediaStreamAudioDestinationNode | null = null;
  private busA1Dest: MediaStreamAudioDestinationNode | null = null;
  private busRecDest: MediaStreamAudioDestinationNode | null = null;

  private elB1: SinkAudioElement | null = null;
  private elA1: SinkAudioElement | null = null;
  private a1DirectOutGain: GainNode | null = null;

  private channels: Partial<Record<MixerChannelId, ChannelNodes>> = {};

  private pcMicStream: MediaStream | null = null;
  private pcMicSource: MediaStreamAudioSourceNode | null = null;
  private systemStream: MediaStream | null = null;
  private systemSource: MediaStreamAudioSourceNode | null = null;

  private testOsc: OscillatorNode | null = null;
  private testGain: GainNode | null = null;

  private currentConfig: DspChainConfig | null = null;
  private currentChannels: Record<MixerChannelId, MixerChannelState> | null = null;
  private currentBuses: Record<'B1' | 'A1' | 'REC', BusState> | null = null;

  private telemetry: AudioTelemetry = {
    inputPeakDb: -96,
    inputRmsDb: -96,
    outputPeakDb: -96,
    outputRmsDb: -96,
    momentaryLufs: -70,
    gateOpen: true,
    compGrDb: 0,
    deEsserGrDb: 0,
    limiterGrDb: 0,
    agcGainDb: 0,
    rnnoiseActive: false,
    rnnoiseVad: 0,
    aiEngineActive: 'none',
    dfReady: false,
    clickSuppressedDb: 0,
    clicksBlockedCount: 0,
    jitterMs: 0,
    underruns: 0,
    overruns: 0,
    channelPeaks: { phone: -96, pcMic: -96, system: -96, soundboard: -96 },
    busPeaks: { B1: -96, A1: -96, REC: -96 },
  };

  private telemetryListeners = new Set<(t: AudioTelemetry) => void>();
  private meterTimer: number | null = null;
  private busMeterBuf = new Float32Array(256);

  public isInitialized() {
    return this.initialized;
  }

  public getSampleRate() {
    return this.ctx?.sampleRate ?? 48000;
  }

  public onTelemetry(cb: (t: AudioTelemetry) => void): () => void {
    this.telemetryListeners.add(cb);
    return () => this.telemetryListeners.delete(cb);
  }

  public getPreEqSpectrum(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.preEqAnalyser) return false;
    this.preEqAnalyser.getByteFrequencyData(target);
    return true;
  }

  public getPostEqSpectrum(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.postEqAnalyser) return false;
    this.postEqAnalyser.getByteFrequencyData(target);
    return true;
  }

  public async init(
    config: DspChainConfig,
    channels: Record<MixerChannelId, MixerChannelState>,
    buses: Record<'B1' | 'A1' | 'REC', BusState>
  ): Promise<void> {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }

    this.currentConfig = config;
    this.currentChannels = channels;
    this.currentBuses = buses;

    const ctx = new AudioContext({
      sampleRate: 48000,
      latencyHint: 'interactive',
    });
    this.ctx = ctx;

    // Load AudioWorklet module (via Electron IPC Blob for 100% file:// compatibility, with URL fallback)
    const workletBytes = await window.telmic?.readWorkletAsset('worklets/studio-dsp-processor.js');
    if (workletBytes) {
      const blob = new Blob([workletBytes], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      await ctx.audioWorklet.addModule(blobUrl);
      URL.revokeObjectURL(blobUrl);
    } else {
      const workletUrl = new URL('./worklets/studio-dsp-processor.js', window.location.href).href;
      await ctx.audioWorklet.addModule(workletUrl);
    }

    // Create Phone PCM Source Worklet
    this.phoneWorklet = new AudioWorkletNode(ctx, 'telmic-phone-source', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    this.phoneWorklet.port.onmessage = (ev) => {
      if (ev.data?.type === 'stats') {
        this.telemetry.jitterMs = ev.data.jitterMs;
        this.telemetry.underruns = ev.data.underruns;
        this.telemetry.overruns = ev.data.overruns;
      }
    };

    // Create DSP Rack Worklet
    this.dspWorklet = new AudioWorkletNode(ctx, 'telmic-dsp-rack', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    this.dspWorklet.port.onmessage = (ev) => {
      const m = ev.data;
      if (m?.type === 'telemetry') {
        this.telemetry.inputPeakDb = m.inputPeakDb;
        this.telemetry.inputRmsDb = m.inputRmsDb;
        this.telemetry.outputPeakDb = m.outputPeakDb;
        this.telemetry.outputRmsDb = m.outputRmsDb;
        this.telemetry.momentaryLufs = m.momentaryLufs;
        this.telemetry.gateOpen = m.gateOpen;
        this.telemetry.compGrDb = m.compGrDb;
        this.telemetry.deEsserGrDb = m.deEsserGrDb;
        this.telemetry.limiterGrDb = m.limiterGrDb;
        this.telemetry.agcGainDb = m.agcGainDb;
        this.telemetry.rnnoiseActive = m.rnnoiseActive;
        this.telemetry.rnnoiseVad = m.rnnoiseVad;
        this.telemetry.aiEngineActive = m.aiEngineActive ?? 'none';
        this.telemetry.dfReady = Boolean(m.dfReady);
        this.telemetry.clickSuppressedDb = m.clickSuppressedDb ?? 0;
        this.telemetry.clicksBlockedCount = m.clicksBlockedCount ?? 0;
      } else if (m?.type === 'df-status') {
        this.telemetry.dfReady = Boolean(m.ready);
        if (!m.ready && m.error) {
          console.warn('[AudioEngine] DeepFilterNet3 worklet init failed:', m.error);
        }
      }
    };

    // Load RNNoise WASM into AudioWorklet (instant ~10ms load for ultra-low-latency mode & startup fallback)
    try {
      let bytes = await window.telmic?.readWorkletAsset('worklets/rnnoise/rnnoise.wasm');
      if (!bytes) {
        const wasmUrl = new URL('./worklets/rnnoise/rnnoise.wasm', window.location.href).href;
        const resp = await fetch(wasmUrl);
        if (resp.ok) bytes = await resp.arrayBuffer();
      }
      if (bytes) {
        this.dspWorklet.port.postMessage({ type: 'rnnoise-wasm', wasmBytes: bytes }, [bytes]);
      }
    } catch (err) {
      console.warn('[AudioEngine] RNNoise WASM load fallback:', err);
    }

    // Transfer raw DeepFilterNet3 WASM ArrayBuffer directly into AudioWorklet and instantiate async there
    // (Chromium 134 / Electron 35 drops WebAssembly.Module over AudioWorklet port, whereas ArrayBuffer transfer works 100%!)
    const targetWorklet = this.dspWorklet;
    (async () => {
      try {
        let dfBytes = await window.telmic?.readWorkletAsset('worklets/deepfilternet/df_bg.wasm');
        if (!dfBytes) {
          const dfUrl = new URL('./worklets/deepfilternet/df_bg.wasm', window.location.href).href;
          const resp = await fetch(dfUrl);
          if (resp.ok) dfBytes = await resp.arrayBuffer();
        }
        if (dfBytes && targetWorklet) {
          targetWorklet.port.postMessage({ type: 'df-wasm-bytes', wasmBytes: dfBytes }, [dfBytes]);
        }
      } catch (err) {
        console.warn('[AudioEngine] DeepFilterNet3 WASM load warning:', err);
      }
    })();

    // Buses
    this.busB1Master = ctx.createGain();
    this.busA1Master = ctx.createGain();
    this.busRecMaster = ctx.createGain();

    this.busB1Analyser = ctx.createAnalyser();
    this.busB1Analyser.fftSize = 256;
    this.busA1Analyser = ctx.createAnalyser();
    this.busA1Analyser.fftSize = 256;
    this.busRecAnalyser = ctx.createAnalyser();
    this.busRecAnalyser.fftSize = 256;

    this.busB1Dest = ctx.createMediaStreamDestination();
    this.busA1Dest = ctx.createMediaStreamDestination();
    this.busRecDest = ctx.createMediaStreamDestination();

    this.busB1Master.connect(this.busB1Analyser);
    this.busB1Analyser.connect(this.busB1Dest);

    this.busA1Master.connect(this.busA1Analyser);
    this.busA1Analyser.connect(this.busA1Dest);

    // Direct WebAudio output path for A1 Monitor when using Default System Output
    // (Eliminates Chromium MediaStreamAudioDestination -> <audio> silent/autoplay dropouts!)
    this.a1DirectOutGain = ctx.createGain();
    this.a1DirectOutGain.gain.value = 1;
    this.busA1Analyser.connect(this.a1DirectOutGain);
    this.a1DirectOutGain.connect(ctx.destination);

    this.busRecMaster.connect(this.busRecAnalyser);
    this.busRecAnalyser.connect(this.busRecDest);

    // Dual-tap AudioWorklet recorders (Processed REC Bus + Pre-DSP Raw Input)
    this.recSinkMute = ctx.createGain();
    this.recSinkMute.gain.value = 0;
    this.recSinkMute.connect(ctx.destination);

    this.recProcessedTap = new AudioWorkletNode(ctx, 'telmic-recorder-tap', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    this.recProcessedTap.port.onmessage = (ev) => {
      const m = ev.data;
      if (m?.type === 'chunk') {
        this.recProcChunksL.push(m.left);
        this.recProcChunksR.push(m.right);
      } else if (m?.type === 'stopped') {
        this.recProcStopResolve?.();
        this.recProcStopResolve = null;
      }
    };
    this.busRecMaster.connect(this.recProcessedTap);
    this.recProcessedTap.connect(this.recSinkMute);

    this.recRawTap = new AudioWorkletNode(ctx, 'telmic-recorder-tap', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    this.recRawTap.port.onmessage = (ev) => {
      const m = ev.data;
      if (m?.type === 'chunk') {
        this.recRawChunksL.push(m.left);
        this.recRawChunksR.push(m.right);
      } else if (m?.type === 'stopped') {
        this.recRawStopResolve?.();
        this.recRawStopResolve = null;
      }
    };
    this.recRawTap.connect(this.recSinkMute);

    // DSP chain graph
    this.dspInputSum = ctx.createGain();
    this.preEqAnalyser = ctx.createAnalyser();
    this.preEqAnalyser.fftSize = 2048;
    this.preEqAnalyser.smoothingTimeConstant = 0.78;

    this.postEqAnalyser = ctx.createAnalyser();
    this.postEqAnalyser.fftSize = 2048;
    this.postEqAnalyser.smoothingTimeConstant = 0.78;

    this.dspToB1 = ctx.createGain();
    this.dspToA1 = ctx.createGain();
    this.dspToRec = ctx.createGain();

    this.dspInputSum.connect(this.preEqAnalyser);
    if (this.recRawTap) this.dspInputSum.connect(this.recRawTap);
    this.preEqAnalyser.connect(this.dspWorklet);
    this.dspWorklet.connect(this.postEqAnalyser);
    this.postEqAnalyser.connect(this.dspToB1);
    this.postEqAnalyser.connect(this.dspToA1);
    this.postEqAnalyser.connect(this.dspToRec);

    this.dspToB1.connect(this.busB1Master);
    this.dspToA1.connect(this.busA1Master);
    this.dspToRec.connect(this.busRecMaster);

    // Create 4 mixer strips
    const ids: MixerChannelId[] = ['phone', 'pcMic', 'system', 'soundboard'];
    for (const id of ids) {
      const inputGain = ctx.createGain();
      const panNode = ctx.createStereoPanner();
      const meterAnalyser = ctx.createAnalyser();
      meterAnalyser.fftSize = 256;

      const toDsp = ctx.createGain();
      const toB1Direct = ctx.createGain();
      const toA1Direct = ctx.createGain();
      const toRecDirect = ctx.createGain();

      inputGain.connect(panNode);
      panNode.connect(meterAnalyser);
      panNode.connect(toDsp);
      panNode.connect(toB1Direct);
      panNode.connect(toA1Direct);
      panNode.connect(toRecDirect);

      toDsp.connect(this.dspInputSum);
      toB1Direct.connect(this.busB1Master);
      toA1Direct.connect(this.busA1Master);
      toRecDirect.connect(this.busRecMaster);

      this.channels[id] = {
        inputGain,
        panNode,
        meterAnalyser,
        meterBuf: new Float32Array(256),
        toDsp,
        toB1Direct,
        toA1Direct,
        toRecDirect,
      };
    }

    // Wire Phone Worklet into 'phone' channel
    this.phoneWorklet.connect(this.channels.phone!.inputGain);

    // Create DOM-attached hidden output audio elements for B1 (Virtual Mic) & A1 (custom setSinkId Headphone Monitor)
    this.elB1 = document.createElement('audio') as SinkAudioElement;
    this.elB1.autoplay = true;
    this.elB1.style.display = 'none';
    this.elB1.srcObject = this.busB1Dest.stream;
    document.body.appendChild(this.elB1);

    this.elA1 = document.createElement('audio') as SinkAudioElement;
    this.elA1.autoplay = true;
    this.elA1.style.display = 'none';
    this.elA1.srcObject = this.busA1Dest.stream;
    document.body.appendChild(this.elA1);

    await this.applyBusStates(buses);
    this.applyMixerStates(channels);
    this.updateDspConfig(config);

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Start meter polling loop (30fps)
    this.meterTimer = window.setInterval(() => this.sampleChannelAndBusMeters(), 33);
    this.initialized = true;
  }

  public pushPhonePcmInt16(buffer: ArrayBuffer, sampleRate: number, channels: 1 | 2 = 1) {
    if (!this.phoneWorklet) return;
    const int16 = new Int16Array(buffer);
    const floats = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      floats[i] = int16[i] / 32768;
    }
    this.phoneWorklet.port.postMessage(
      { type: 'pcm', samples: floats, sampleRate, channels },
      [floats.buffer]
    );
  }

  public setPhoneJitterMs(ms: number) {
    this.phoneWorklet?.port.postMessage({ type: 'jitter', ms });
  }

  public updateDspConfig(config: DspChainConfig) {
    this.currentConfig = config;
    this.dspWorklet?.port.postMessage({ type: 'config', config });
  }

  public applyMixerStates(channels: Record<MixerChannelId, MixerChannelState>) {
    this.currentChannels = channels;
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => { /* ignore */ });
    }
    const now = this.ctx.currentTime;
    const anySolo = Object.values(channels).some((c) => c.solo);

    let dspSendB1 = false;
    let dspSendA1 = false;
    let dspSendRec = false;

    for (const id of Object.keys(channels) as MixerChannelId[]) {
      const st = channels[id];
      const nodes = this.channels[id];
      if (!nodes) continue;

      const effectiveMute = st.muted || (anySolo && !st.solo);
      const gain = effectiveMute ? 0 : dbToGain(st.gainDb);

      nodes.inputGain.gain.setTargetAtTime(gain, now, 0.008);
      nodes.panNode.pan.setTargetAtTime(st.pan, now, 0.008);

      if (st.dspEnabled) {
        nodes.toDsp.gain.setTargetAtTime(1, now, 0.008);
        nodes.toB1Direct.gain.setTargetAtTime(0, now, 0.008);
        nodes.toA1Direct.gain.setTargetAtTime(0, now, 0.008);
        nodes.toRecDirect.gain.setTargetAtTime(0, now, 0.008);

        if (!effectiveMute) {
          if (st.routeB1) dspSendB1 = true;
          if (st.routeA1) dspSendA1 = true;
          if (st.routeRec) dspSendRec = true;
        }
      } else {
        nodes.toDsp.gain.setTargetAtTime(0, now, 0.008);
        nodes.toB1Direct.gain.setTargetAtTime(st.routeB1 ? 1 : 0, now, 0.008);
        nodes.toA1Direct.gain.setTargetAtTime(st.routeA1 ? 1 : 0, now, 0.008);
        nodes.toRecDirect.gain.setTargetAtTime(st.routeRec ? 1 : 0, now, 0.008);
      }
    }

    this.dspToB1?.gain.setTargetAtTime(dspSendB1 ? 1 : 0, now, 0.008);
    this.dspToA1?.gain.setTargetAtTime(dspSendA1 ? 1 : 0, now, 0.008);
    this.dspToRec?.gain.setTargetAtTime(dspSendRec ? 1 : 0, now, 0.008);

    // Ensure non-muted output sink elements stay playing after user gestures
    if (this.elA1 && !this.elA1.muted && this.elA1.paused) {
      this.elA1.play().catch(() => { /* ignore */ });
    }
    if (this.elB1 && !this.elB1.muted && this.elB1.paused) {
      this.elB1.play().catch(() => { /* ignore */ });
    }
  }

  public async applyBusStates(buses: Record<'B1' | 'A1' | 'REC', BusState>) {
    this.currentBuses = buses;
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* ignore */ }
    }
    const now = this.ctx.currentTime;

    const gB1 = buses.B1.muted ? 0 : dbToGain(buses.B1.gainDb);
    const gA1 = buses.A1.muted ? 0 : dbToGain(buses.A1.gainDb);
    const gRec = buses.REC.muted ? 0 : dbToGain(buses.REC.gainDb);

    this.busB1Master?.gain.setTargetAtTime(gB1, now, 0.01);
    this.busA1Master?.gain.setTargetAtTime(gA1, now, 0.01);
    this.busRecMaster?.gain.setTargetAtTime(gRec, now, 0.01);

    // Apply physical output device routing via setSinkId
    if (this.elB1) {
      if (!buses.B1.deviceId) {
        // Safety: do not feed virtual mic bus into default speakers if no virtual cable is assigned!
        this.elB1.muted = true;
      } else {
        this.elB1.muted = false;
        if (this.elB1.setSinkId) {
          try {
            await this.elB1.setSinkId(buses.B1.deviceId);
          } catch (err) {
            console.warn('[AudioEngine] B1 setSinkId failed:', err);
          }
        }
        try { await this.elB1.play(); } catch { /* ignore */ }
      }
    }

    // A1 Headphone Monitor:
    // Use direct ctx.destination for Default System Output (rock-solid & zero extra buffering latency!),
    // and switch cleanly to <audio>.setSinkId() when a specific non-default output device is selected.
    const useDirectDefaultA1 = !buses.A1.deviceId || buses.A1.deviceId === 'default';
    if (useDirectDefaultA1) {
      this.a1DirectOutGain?.gain.setTargetAtTime(1, now, 0.008);
      if (this.elA1) {
        this.elA1.muted = true;
      }
    } else if (this.elA1) {
      this.a1DirectOutGain?.gain.setTargetAtTime(0, now, 0.008);
      this.elA1.muted = false;
      if (this.elA1.setSinkId) {
        try {
          await this.elA1.setSinkId(buses.A1.deviceId);
        } catch (err) {
          console.warn('[AudioEngine] A1 setSinkId failed, falling back to default output:', err);
          this.a1DirectOutGain?.gain.setTargetAtTime(1, now, 0.008);
          this.elA1.muted = true;
          return;
        }
      }
      try { await this.elA1.play(); } catch { /* ignore */ }
    }
  }

  public async setPcMicInput(
    enabled: boolean,
    deviceId?: string
  ): Promise<{ ok: boolean; deviceId?: string; label?: string; error?: string }> {
    if (!this.ctx || !this.channels.pcMic) return { ok: false, error: 'Audio engine not ready' };
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* ignore */ }
    }

    if (this.pcMicSource) {
      try { this.pcMicSource.disconnect(); } catch { /* ignore */ }
      this.pcMicSource = null;
    }
    if (this.pcMicStream) {
      this.pcMicStream.getTracks().forEach((t) => t.stop());
      this.pcMicStream = null;
    }

    if (!enabled) return { ok: true };

    const cleanId = deviceId && deviceId !== 'default' ? deviceId : undefined;
    // 3-tier constraint fallback: supports mono mics, stereo USB condensers, Bluetooth headsets & audio interfaces!
    const attempts: MediaStreamConstraints[] = [
      {
        audio: {
          ...(cleanId ? { deviceId: { exact: cleanId } } : {}),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      },
      {
        audio: {
          ...(cleanId ? { deviceId: { ideal: cleanId } } : {}),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      },
      { audio: true, video: false },
    ];

    let stream: MediaStream | null = null;
    let lastErr = '';
    for (const constraints of attempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (stream && stream.getAudioTracks().length > 0) break;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }

    if (!stream || stream.getAudioTracks().length === 0) {
      console.error('[AudioEngine] PC Mic open error:', lastErr);
      return { ok: false, error: lastErr || 'Mikrofon açılamadı' };
    }

    const track = stream.getAudioTracks()[0];
    track.enabled = true;
    const settings = track.getSettings ? track.getSettings() : {};

    this.pcMicStream = stream;
    this.pcMicSource = this.ctx.createMediaStreamSource(stream);
    this.pcMicSource.connect(this.channels.pcMic.inputGain);

    // Re-apply current mixer & bus states so A1/B1/DSP routes are guaranteed live immediately
    if (this.currentChannels) this.applyMixerStates(this.currentChannels);
    if (this.currentBuses) await this.applyBusStates(this.currentBuses);

    return {
      ok: true,
      deviceId: settings.deviceId || deviceId || '',
      label: track.label || '',
    };
  }

  public async setSystemAudioInput(enabled: boolean): Promise<boolean> {
    if (!this.ctx || !this.channels.system) return false;
    if (this.systemSource) {
      try { this.systemSource.disconnect(); } catch { /* ignore */ }
      this.systemSource = null;
    }
    if (this.systemStream) {
      this.systemStream.getTracks().forEach((t) => t.stop());
      this.systemStream = null;
    }

    if (!enabled) return true;

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
      // Stop unnecessary video track immediately; keep loopback audio track
      stream.getVideoTracks().forEach((t) => t.stop());
      if (stream.getAudioTracks().length === 0) {
        return false;
      }
      this.systemStream = stream;
      this.systemSource = this.ctx.createMediaStreamSource(stream);
      this.systemSource.connect(this.channels.system.inputGain);
      return true;
    } catch (err) {
      console.error('[AudioEngine] System loopback error:', err);
      return false;
    }
  }

  public toggleTestTone(on: boolean) {
    if (!this.ctx || !this.channels.phone) return;
    if (this.testOsc) {
      try { this.testOsc.stop(); this.testOsc.disconnect(); } catch { /* ignore */ }
      this.testOsc = null;
    }
    if (this.testGain) {
      try { this.testGain.disconnect(); } catch { /* ignore */ }
      this.testGain = null;
    }
    if (!on) return;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 180;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(this.channels.phone.inputGain);
    osc.start();
    this.testOsc = osc;
    this.testGain = gain;
  }

  public async listAudioDevices(): Promise<AudioDeviceInfo[]> {
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      return devs
        .filter((d) => d.kind === 'audioinput' || d.kind === 'audiooutput')
        .map((d) => ({
          deviceId: d.deviceId,
          label:
            d.label ||
            (d.kind === 'audioinput'
              ? d.deviceId === 'default'
                ? 'Varsayılan Mikrofon'
                : 'Mikrofon'
              : d.deviceId === 'default'
                ? 'Varsayılan Hoparlör / Kulaklık'
                : 'Çıkış Cihazı'),
          kind: d.kind as 'audioinput' | 'audiooutput',
          isVbCable: /cable\s*(input|output)|vb-audio|virtual\s*cable/i.test(d.label),
        }));
    } catch {
      return [];
    }
  }

  private samplePeakDb(analyser: AnalyserNode | null, buf: Float32Array<ArrayBuffer>): number {
    if (!analyser) return -96;
    analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      const a = Math.abs(buf[i]);
      if (a > peak) peak = a;
    }
    return linearToDb(peak);
  }

  private sampleChannelAndBusMeters() {
    for (const id of ['phone', 'pcMic', 'system', 'soundboard'] as MixerChannelId[]) {
      const node = this.channels[id];
      if (node) {
        this.telemetry.channelPeaks[id] = this.samplePeakDb(node.meterAnalyser, node.meterBuf);
      }
    }
    this.telemetry.busPeaks.B1 = this.samplePeakDb(this.busB1Analyser, this.busMeterBuf);
    this.telemetry.busPeaks.A1 = this.samplePeakDb(this.busA1Analyser, this.busMeterBuf);
    this.telemetry.busPeaks.REC = this.samplePeakDb(this.busRecAnalyser, this.busMeterBuf);

    const snap: AudioTelemetry = {
      ...this.telemetry,
      channelPeaks: { ...this.telemetry.channelPeaks },
      busPeaks: { ...this.telemetry.busPeaks },
    };
    for (const cb of this.telemetryListeners) cb(snap);
  }

  public isRecording() {
    return this.recordingActive;
  }

  public getRecordingDurationSec(): number {
    if (!this.recordingActive) return 0;
    return Math.max(0, (Date.now() - this.recStartTimeMs) / 1000);
  }

  public startRecording(dualRawAndProcessed = false): boolean {
    if (!this.initialized || !this.recProcessedTap) return false;
    if (this.recordingActive) return true;
    this.recProcChunksL = [];
    this.recProcChunksR = [];
    this.recRawChunksL = [];
    this.recRawChunksR = [];
    this.recordingDual = dualRawAndProcessed;
    this.recordingActive = true;
    this.recStartTimeMs = Date.now();
    this.recProcessedTap.port.postMessage({ type: 'start' });
    if (dualRawAndProcessed && this.recRawTap) {
      this.recRawTap.port.postMessage({ type: 'start' });
    }
    return true;
  }

  public async stopRecording(): Promise<{
    processed: { left: Float32Array; right: Float32Array; sampleRate: number; durationSec: number };
    raw?: { left: Float32Array; right: Float32Array; sampleRate: number; durationSec: number };
  }> {
    const sr = this.getSampleRate();
    if (!this.recordingActive) {
      return { processed: { left: new Float32Array(0), right: new Float32Array(0), sampleRate: sr, durationSec: 0 } };
    }
    this.recordingActive = false;

    const waits: Promise<void>[] = [];
    if (this.recProcessedTap) {
      waits.push(
        new Promise<void>((resolve) => {
          this.recProcStopResolve = resolve;
          setTimeout(resolve, 250);
          this.recProcessedTap!.port.postMessage({ type: 'stop' });
        })
      );
    }
    if (this.recordingDual && this.recRawTap) {
      waits.push(
        new Promise<void>((resolve) => {
          this.recRawStopResolve = resolve;
          setTimeout(resolve, 250);
          this.recRawTap!.port.postMessage({ type: 'stop' });
        })
      );
    }
    await Promise.all(waits);

    const merge = (chunks: Float32Array[]) => {
      let total = 0;
      for (const c of chunks) total += c.length;
      const out = new Float32Array(total);
      let off = 0;
      for (const c of chunks) {
        out.set(c, off);
        off += c.length;
      }
      return out;
    };

    const procL = merge(this.recProcChunksL);
    const procR = merge(this.recProcChunksR);
    this.recProcChunksL = [];
    this.recProcChunksR = [];

    const result: {
      processed: { left: Float32Array; right: Float32Array; sampleRate: number; durationSec: number };
      raw?: { left: Float32Array; right: Float32Array; sampleRate: number; durationSec: number };
    } = {
      processed: {
        left: procL,
        right: procR,
        sampleRate: sr,
        durationSec: procL.length / sr,
      },
    };

    if (this.recordingDual && this.recRawChunksL.length > 0) {
      const rawL = merge(this.recRawChunksL);
      const rawR = merge(this.recRawChunksR);
      result.raw = {
        left: rawL,
        right: rawR,
        sampleRate: sr,
        durationSec: rawL.length / sr,
      };
    }
    this.recRawChunksL = [];
    this.recRawChunksR = [];
    return result;
  }

  public getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  public destroy() {
    if (this.meterTimer !== null) clearInterval(this.meterTimer);
    this.toggleTestTone(false);
    this.pcMicStream?.getTracks().forEach((t) => t.stop());
    this.systemStream?.getTracks().forEach((t) => t.stop());
    try { this.elB1?.remove(); } catch { /* ignore */ }
    try { this.elA1?.remove(); } catch { /* ignore */ }
    try { this.ctx?.close(); } catch { /* ignore */ }
    this.initialized = false;
  }
}

export const studioAudioEngine = new StudioAudioEngine();
