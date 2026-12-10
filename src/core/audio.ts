import { rand } from './math';

export type Surface = 'stone' | 'wood' | 'grass' | 'dirt' | 'water';

/**
 * Fully procedural audio. Nothing is sampled: fire, wind, footfalls, the score
 * and the creatures are synthesised, most of it rendered once into buffers so
 * it can be layered cheaply. Three buses: sfx, ambience and music, all sharing
 * one convolution space that changes between the open town and the caves.
 */
export class Audio {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  amb!: GainNode;
  music!: GainNode;
  reverb!: ConvolverNode;
  reverbSend!: GainNode;
  echo!: DelayNode;
  echoSend!: GainNode;
  noiseBuf!: AudioBuffer;
  whiteBuf!: AudioBuffer;
  fireBuf!: AudioBuffer;
  listenerX = 0;
  listenerY = 0;
  private ambNodes: AudioScheduledSourceNode[] = [];
  private ambOther: AudioNode[] = [];
  private loops = new Map<string, { gain: GainNode; pan: StereoPannerNode; stop: () => void }>();
  private nextAmbient = 0;
  private sceneKey = '';
  private scene: 'town' | 'abyss' | 'none' = 'none';
  private depth = 1;
  private score: Score | null = null;
  private tension = 0;
  private tensionGain: GainNode | null = null;
  private pulseNext = 0;
  private pluckCache = new Map<number, AudioBuffer>();
  private pianoCache = new Map<number, AudioBuffer>();

  init() {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    // gentle glue so layered sounds don't clip
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(3.2, 0.6, 0.35);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.5;
    this.reverbSend.connect(this.reverb);
    this.reverb.connect(this.master);

    // a slow cave echo, fed only by a few sounds
    this.echo = ctx.createDelay(2);
    this.echo.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = 'lowpass';
    echoLp.frequency.value = 1800;
    this.echo.connect(echoLp).connect(fb).connect(this.echo);
    echoLp.connect(this.reverbSend);
    echoLp.connect(this.master);
    this.echoSend = ctx.createGain();
    this.echoSend.gain.value = 0;
    this.echoSend.connect(this.echo);

    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.sfx.connect(this.reverbSend);
    this.amb = ctx.createGain();
    this.amb.gain.value = 0.0;
    this.amb.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.55;
    this.music.connect(this.master);
    const musicVerb = ctx.createGain();
    musicVerb.gain.value = 0.9;
    this.music.connect(musicVerb).connect(this.reverbSend);

    const sr = ctx.sampleRate;
    const len = sr * 3;
    this.noiseBuf = ctx.createBuffer(1, len, sr);
    this.whiteBuf = ctx.createBuffer(1, len, sr);
    const d = this.noiseBuf.getChannelData(0), w = this.whiteBuf.getChannelData(0);
    // pink-ish noise (Paul Kellet's economy filter) and plain white
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const x = Math.random() * 2 - 1;
      w[i] = x;
      b0 = 0.99765 * b0 + x * 0.099046;
      b1 = 0.963 * b1 + x * 0.2965164;
      b2 = 0.57 * b2 + x * 1.0526913;
      d[i] = (b0 + b1 + b2 + x * 0.1848) * 0.22;
    }
    this.fireBuf = this.renderFire(7);
  }

  /** Impulse response: early reflections, then a tail that darkens as it decays. */
  private makeImpulse(seconds: number, brightness: number, early: number) {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // cutoff falls with time: air and stone eat the highs first
        const a = brightness * (1 - t) ** 2 * 0.9 + 0.02;
        lp += a * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.pow(1 - t, 2.2) * (1.4 - brightness * 0.6);
      }
      for (let k = 0; k < 9; k++) {
        const at = Math.floor(sr * rand(0.008, 0.09));
        if (at < len) d[at] += (Math.random() < 0.5 ? -1 : 1) * early * rand(0.4, 1) * (1 - k / 12);
      }
    }
    return buf;
  }

  /**
   * Fire, rendered once: a breathing low roar, hissing gas, and crackles:
   * each a tiny resonant body excited by a click, many small and a few large.
   */
  private renderFire(seconds: number) {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const fade = Math.floor(sr * 0.25);
    const n = Math.floor(sr * seconds) + fade;
    const out = new Float32Array(n);
    // roar: brown noise with slow swells
    let br = 0, lp2 = 0, hs = 0, hsLp = 0;
    const ph = [rand(0, 6), rand(0, 6), rand(0, 6)];
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const x = Math.random() * 2 - 1;
      br = (br + 0.02 * x) / 1.02;
      lp2 += 0.05 * (br - lp2);
      const swell = 0.55 + 0.25 * Math.sin(t * 0.9 + ph[0]) + 0.15 * Math.sin(t * 2.3 + ph[1]) + 0.08 * Math.sin(t * 5.1 + ph[2]);
      // gassy hiss, band-limited
      hsLp += 0.35 * (x - hsLp);
      hs = hsLp - hs * 0.2;
      out[i] = lp2 * 2.4 * swell + hs * 0.018 * (0.6 + swell * 0.6);
    }
    // crackles
    const addCrackle = (at: number, amp: number, freq: number, decayMs: number) => {
      const r = Math.exp(-1 / (sr * decayMs / 1000));
      const w = 2 * Math.PI * freq / sr;
      const c1 = 2 * r * Math.cos(w), c2 = -r * r;
      let y1 = 0, y2 = 0;
      // longer, lower resonances ring louder; keep each crackle's peak near amp
      const norm = 0.45 * Math.sqrt((1 - r) / 0.01);
      const dur = Math.floor(sr * decayMs / 1000 * 6);
      for (let k = 0; k < dur && at + k < n; k++) {
        const ex = k < 12 ? (Math.random() * 2 - 1) * (1 - k / 12) : 0;
        const y = c1 * y1 + c2 * y2 + ex;
        y2 = y1; y1 = y;
        out[at + k] += y * amp * norm;
      }
    };
    let t = 0;
    while (t < seconds + 0.2) {
      t += -Math.log(Math.random()) / 22;
      const big = Math.random();
      const amp = big < 0.85 ? rand(0.08, 0.25) : big < 0.97 ? rand(0.25, 0.45) : rand(0.45, 0.7);
      addCrackle(Math.floor(t * sr), amp, rand(1400, 5200), rand(1.2, 4));
      if (Math.random() < 0.07) {
        // a pop: wood splitting, lower and longer
        addCrackle(Math.floor(t * sr), rand(0.2, 0.45), rand(260, 900), rand(8, 22));
      }
      if (Math.random() < 0.03) {
        // a sputtering run of embers
        let tt = t;
        for (let k = 0; k < randInt(5, 14); k++) {
          tt += rand(0.006, 0.03);
          addCrackle(Math.floor(tt * sr), rand(0.05, 0.3), rand(2500, 6500), rand(0.8, 2));
        }
      }
    }
    // loop seam: crossfade the tail into the head
    const len = n - fade;
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = out[i];
    for (let i = 0; i < fade; i++) {
      const a = i / fade;
      d[i] = out[i] * a + out[len + i] * (1 - a);
    }
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    for (let i = 0; i < len; i++) d[i] /= peak * 1.1;
    return buf;
  }

  /** Karplus-Strong string, cached per pitch: a lute or harp heard through a wall. */
  private pluckBuf(freq: number) {
    const key = Math.round(freq * 10);
    let b = this.pluckCache.get(key);
    if (b) return b;
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 3.2);
    b = ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    const N = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(N);
    let lp = 0;
    for (let i = 0; i < N; i++) { lp += 0.5 * ((Math.random() * 2 - 1) - lp); ring[i] = lp; }
    let idx = 0, body = 0;
    const damp = 0.996 - Math.min(0.006, freq / 200000);
    for (let i = 0; i < len; i++) {
      const nxt = (idx + 1) % N;
      const v = (ring[idx] + ring[nxt]) * 0.5 * damp;
      ring[idx] = v;
      idx = nxt;
      body += 0.25 * (v - body);
      d[i] = v * 0.6 + body * 0.5;
    }
    this.pluckCache.set(key, b);
    return b;
  }

  /** A soft, slightly stretched piano-like tone, cached per pitch. */
  private pianoBuf(freq: number) {
    const key = Math.round(freq * 10);
    let b = this.pianoCache.get(key);
    if (b) return b;
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 5);
    b = ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    const partials = [[1, 1, 1.6], [2.003, 0.45, 2.4], [3.01, 0.22, 3.2], [4.03, 0.1, 4.2], [5.06, 0.05, 5], [6.1, 0.03, 6]];
    for (const [m, a, dec] of partials) {
      const f = freq * m;
      if (f > sr / 2.2) continue;
      const w = 2 * Math.PI * f / sr;
      const det = 2 * Math.PI * f * 1.0015 / sr;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.exp(-t * dec * 0.55) * Math.min(1, t * 400);
        d[i] += (Math.sin(w * i) + Math.sin(det * i) * 0.5) * a * env * 0.3;
      }
    }
    // hammer felt
    for (let i = 0; i < 300; i++) d[i] += (Math.random() * 2 - 1) * 0.05 * (1 - i / 300);
    this.pianoCache.set(key, b);
    return b;
  }

  // =========================================================== ambience
  setAmbience(scene: 'town' | 'abyss', depth = 1) {
    if (!this.ctx) return;
    const key = scene + (scene === 'abyss' ? Math.min(depth, 6) : '');
    if (this.sceneKey === key) return;
    this.sceneKey = key;
    this.scene = scene;
    this.depth = depth;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // fade the old bed out, then free it
    const oldNodes = this.ambNodes, oldOther = this.ambOther;
    const oldBus = this.amb;
    oldBus.gain.cancelScheduledValues(t);
    oldBus.gain.setTargetAtTime(0, t, 0.8);
    setTimeout(() => {
      for (const n of oldNodes) { try { n.stop(); } catch { /* */ } n.disconnect(); }
      for (const n of oldOther) n.disconnect();
      oldBus.disconnect();
    }, 4000);
    this.tensionGain?.gain.setTargetAtTime(0, t, 0.5);
    this.ambNodes = [];
    this.ambOther = [];
    this.amb = ctx.createGain();
    this.amb.gain.value = 0;
    this.amb.connect(this.master);
    this.amb.gain.setTargetAtTime(scene === 'abyss' ? 0.55 : 0.45, t + 0.5, 1.5);

    // the space itself
    this.reverb.buffer = scene === 'town' ? this.makeImpulse(2.4, 0.75, 0.2) : this.makeImpulse(4.5 + Math.min(depth, 6) * 0.25, 0.4, 0.5);
    this.echoSend.gain.setTargetAtTime(scene === 'abyss' ? 0.35 : 0, t, 0.5);

    if (scene === 'town') {
      // wind in layers: a low body and a whistle at the eaves, each with its own gusts
      this.windLayer(380, 0.7, 0.2, 0.045, 260);
      this.windLayer(1400, 3, 0.05, 0.11, 700);
      this.windLayer(120, 0.5, 0.25, 0.03, 60);
    } else {
      // cave air: a held breath, a far rumble, water somewhere
      this.windLayer(160, 0.8, 0.18, 0.03, 70);
      this.windLayer(55, 0.6, 0.28, 0.02, 20);
      this.windLayer(2400, 4, 0.012, 0.07, 600);
    }
    this.score?.stop();
    this.score = scene === 'town' ? new TownScore(this) : new AbyssScore(this, depth);
    this.buildTension();
  }

  private windLayer(freq: number, q: number, gain: number, rate: number, sweep: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = rand(0.9, 1.1);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate;
    const lg = ctx.createGain();
    lg.gain.value = sweep;
    lfo.connect(lg).connect(f.frequency);
    // gusts: a second, slower and irregular LFO on the level
    const gust = ctx.createOscillator();
    gust.frequency.value = rate * 1.7;
    const gg = ctx.createGain();
    gg.gain.value = gain * 0.6;
    const g = ctx.createGain();
    g.gain.value = gain;
    gust.connect(gg).connect(g.gain);
    const pan = ctx.createStereoPanner();
    pan.pan.value = rand(-0.5, 0.5);
    src.connect(f).connect(g).connect(pan).connect(this.amb);
    src.start(0, rand(0, 2));
    lfo.start(); gust.start();
    this.ambNodes.push(src, lfo, gust);
    this.ambOther.push(f, lg, gg, g, pan);
  }

  /** A layer that rises when something is hunting you: low pulse and a trembling string cluster. */
  private buildTension() {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(this.music);
    const base = this.scene === 'town' ? 146.8 : 138.6;
    for (const m of [1, 1.06, 1.5, 2.12]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = base * m * 2;
      o.detune.value = rand(-8, 8);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800;
      bp.Q.value = 1.2;
      const trem = ctx.createOscillator();
      trem.frequency.value = rand(7, 10);
      const tg = ctx.createGain();
      tg.gain.value = 0.5;
      const vg = ctx.createGain();
      vg.gain.value = 0.5;
      trem.connect(tg).connect(vg.gain);
      o.connect(bp).connect(vg).connect(g);
      o.start(); trem.start();
      this.ambNodes.push(o, trem);
      this.ambOther.push(bp, tg, vg);
    }
    this.ambOther.push(g);
    this.tensionGain = g;
  }

  /** 0..1: how close and how certain the danger is. Smoothed here. */
  setTension(v: number) {
    if (!this.ctx) return;
    this.tension += (v - this.tension) * 0.03;
    if (this.tensionGain) this.tensionGain.gain.setTargetAtTime(this.tension * this.tension * 0.035, this.ctx.currentTime, 0.3);
  }

  /** Called every frame: the score, ambient one-shots, the danger pulse. */
  update(time: number) {
    if (!this.ctx) return;
    this.score?.update(this.ctx.currentTime);
    if (this.tension > 0.25 && time > this.pulseNext) {
      this.pulseNext = time + 1.1 - this.tension * 0.5;
      this.tone(48, 0.35, 0.12 * this.tension, 'sine', 32, undefined, undefined, 0.01, this.music);
    }
    if (time > this.nextAmbient) {
      if (this.scene === 'abyss') {
        this.nextAmbient = time + rand(1.2, 5);
        const r = Math.random();
        if (r < 0.5) this.drip();
        else if (r < 0.68) this.groan();
        else if (r < 0.82) this.distantStone();
        else if (r < 0.92) this.chain();
        else this.farCry();
      } else if (this.scene === 'town') {
        this.nextAmbient = time + rand(4, 11);
        const r = Math.random();
        if (r < 0.25) this.bell();
        else if (r < 0.5) this.creak(0.07, this.listenerX + rand(-500, 500), this.listenerY + rand(-400, 400));
        else if (r < 0.7) this.crow();
        else if (r < 0.85) this.shutter();
        else this.chimes();
      }
    }
  }

  // =========================================================== primitives
  private vol(x?: number, y?: number, range = 600) {
    if (x === undefined || y === undefined) return 1;
    const d = Math.hypot(x - this.listenerX, y - this.listenerY);
    return Math.max(0, 1 - d / range) ** 1.6;
  }

  private pan(x?: number) {
    const ctx = this.ctx!;
    const p = ctx.createStereoPanner();
    if (x !== undefined) p.pan.value = Math.max(-1, Math.min(1, (x - this.listenerX) / 400));
    return p;
  }

  noiseBurst(dur: number, freq: number, q: number, gain: number, x?: number, y?: number, type: BiquadFilterType = 'bandpass', sweepTo?: number, opts: { white?: boolean; attack?: number; delay?: number; dest?: AudioNode; rate?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = gain * this.vol(x, y);
    if (v < 0.002) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = opts.white ? this.whiteBuf : this.noiseBuf;
    src.playbackRate.value = opts.rate ?? rand(0.85, 1.15);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    const at = opts.attack ?? Math.min(0.008, dur * 0.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + at);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.pan(x)).connect(opts.dest ?? this.sfx);
    src.start(t, rand(0, 2.5));
    src.stop(t + dur + 0.05);
  }

  tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', endFreq?: number, x?: number, y?: number, attack = 0.005, dest?: AudioNode, delay = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = gain * this.vol(x, y);
    if (v < 0.002) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.pan(x)).connect(dest ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Inharmonic struck metal: partials with independent decays. */
  private ring(freq: number, dur: number, gain: number, ratios: number[], x?: number, y?: number, dest?: AudioNode, delay = 0) {
    ratios.forEach((m, i) => this.tone(freq * m * rand(0.995, 1.005), dur / (1 + i * 0.45), gain / (1 + i * 0.8), 'sine', undefined, x, y, 0.002, dest, delay));
  }

  /** Play a cached buffer (pluck, piano) into a bus. */
  playBuf(buf: AudioBuffer, gain: number, when: number, dest: AudioNode, opts: { pan?: number; lp?: number; rate?: number; dur?: number } = {}) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = opts.rate ?? 1;
    const g = ctx.createGain();
    g.gain.value = gain;
    let node: AudioNode = s;
    if (opts.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.lp;
      node = node.connect(f);
    }
    const p = ctx.createStereoPanner();
    p.pan.value = opts.pan ?? 0;
    node.connect(g).connect(p).connect(dest);
    s.start(when);
    if (opts.dur) { g.gain.setTargetAtTime(0, when + opts.dur, 0.3); s.stop(when + opts.dur + 2); }
  }

  pluck(freq: number, gain: number, when: number, dest: AudioNode, pan = 0) {
    this.playBuf(this.pluckBuf(freq), gain, when, dest, { pan, lp: 2600 });
  }
  piano(freq: number, gain: number, when: number, dest: AudioNode, pan = 0) {
    this.playBuf(this.pianoBuf(freq), gain, when, dest, { pan, lp: 1800 });
  }

  /** A sustained voice for pads and choirs; returns nothing, schedules its own end. */
  voice(freq: number, when: number, dur: number, gain: number, dest: AudioNode, kind: 'pad' | 'choir' | 'bow', pan = 0) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const att = kind === 'bow' ? dur * 0.4 : Math.min(3.5, dur * 0.35);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain, when + att);
    g.gain.setValueAtTime(gain, when + dur - Math.min(3.5, dur * 0.4));
    g.gain.linearRampToValueAtTime(0.0001, when + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(dest);
    const oscs: OscillatorNode[] = [];
    const vib = ctx.createOscillator();
    vib.frequency.value = kind === 'choir' ? 4.8 : kind === 'bow' ? 5.3 : 0.15;
    const vg = ctx.createGain();
    vg.gain.value = kind === 'pad' ? 3 : 6;
    vib.connect(vg);
    if (kind === 'choir') {
      // sawtooth through vowel formants ("ah" drifting to "oh")
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      vg.connect(o.detune);
      const sum = ctx.createGain();
      sum.gain.value = 0.5;
      for (const [f1, f2, a] of [[700, 520, 1], [1150, 880, 0.5], [2500, 2400, 0.18]]) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 9;
        bp.frequency.setValueAtTime(f1, when);
        bp.frequency.linearRampToValueAtTime(f2, when + dur);
        const ag = ctx.createGain();
        ag.gain.value = a * 3;
        o.connect(bp).connect(ag).connect(sum);
      }
      sum.connect(g);
      oscs.push(o);
    } else {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(kind === 'bow' ? 500 : 300, when);
      lp.frequency.linearRampToValueAtTime(kind === 'bow' ? 1400 : 900, when + att);
      lp.frequency.linearRampToValueAtTime(300, when + dur);
      lp.Q.value = 0.8;
      lp.connect(g);
      for (const det of kind === 'pad' ? [-7, 0, 6] : [-3, 4]) {
        const o = ctx.createOscillator();
        o.type = kind === 'pad' ? 'triangle' : 'sawtooth';
        o.frequency.value = freq;
        o.detune.value = det;
        vg.connect(o.detune);
        const og = ctx.createGain();
        og.gain.value = kind === 'pad' ? 0.6 : 0.35;
        o.connect(og).connect(lp);
        oscs.push(o);
      }
      if (kind === 'pad') {
        const s = ctx.createOscillator();
        s.type = 'sawtooth';
        s.frequency.value = freq * 2;
        s.detune.value = 3;
        const sg = ctx.createGain();
        sg.gain.value = 0.12;
        s.connect(sg).connect(lp);
        oscs.push(s);
      }
    }
    for (const o of oscs) { o.start(when); o.stop(when + dur + 0.1); }
    vib.start(when); vib.stop(when + dur + 0.1);
  }

  // =========================================================== named sounds
  step(x: number, y: number, heavy = 1, surface: Surface | boolean = 'stone') {
    const s: Surface = surface === true ? 'water' : surface === false ? 'stone' : surface;
    const h = heavy;
    switch (s) {
      case 'water':
        this.noiseBurst(0.22, 1600, 1.1, 0.13 * h, x, y, 'bandpass', 450);
        this.tone(rand(500, 900), 0.08, 0.03 * h, 'sine', rand(900, 1400), x, y, 0.004, undefined, 0.05);
        break;
      case 'wood':
        this.noiseBurst(0.07, 2200, 2, 0.05 * h, x, y, 'bandpass', undefined, { white: true });
        this.noiseBurst(0.16, 240, 6, 0.22 * h, x, y);
        if (Math.random() < 0.08) this.creak(0.04 * h, x, y);
        break;
      case 'grass':
        this.noiseBurst(0.14, 3800, 0.8, 0.05 * h, x, y, 'highpass', undefined, { white: true, attack: 0.03 });
        this.noiseBurst(0.08, 180, 1, 0.07 * h, x, y, 'lowpass');
        break;
      case 'dirt':
        for (let i = 0; i < 3; i++) this.noiseBurst(0.04, rand(1200, 2400), 2, 0.05 * h, x, y, 'bandpass', undefined, { white: true, delay: i * rand(0.01, 0.03) });
        this.noiseBurst(0.1, 160, 1, 0.1 * h, x, y, 'lowpass');
        break;
      default:
        this.noiseBurst(0.03, 3200, 1.5, 0.05 * h, x, y, 'bandpass', undefined, { white: true });
        this.noiseBurst(0.1, 220 + rand(-30, 30), 1.8, 0.14 * h, x, y);
        this.tone(95, 0.08, 0.05 * h, 'sine', 60, x, y);
    }
  }
  swing(x: number, y: number, heavy = 1) {
    // rises as the blade gathers speed, falls away as it passes
    const ctx = this.ctx;
    if (!ctx) return;
    const v = 0.2 * Math.min(1.6, heavy) * this.vol(x, y);
    const dur = 0.22 + heavy * 0.1;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 2.2;
    const lo = 300 / Math.sqrt(heavy);
    f.frequency.setValueAtTime(lo, t);
    f.frequency.exponentialRampToValueAtTime(lo * 5, t + dur * 0.55);
    f.frequency.exponentialRampToValueAtTime(lo * 1.5, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.pan(x)).connect(this.sfx);
    src.start(t, rand(0, 2));
    src.stop(t + dur + 0.05);
  }
  hit(x: number, y: number, kind: 'flesh' | 'wood' | 'stone' | 'metal' = 'flesh', force = 1) {
    const f = Math.min(1.6, force);
    if (kind === 'flesh') {
      this.noiseBurst(0.02, 2500, 1, 0.15 * f, x, y, 'bandpass', undefined, { white: true });
      this.noiseBurst(0.22, 900, 2.5, 0.3 * f, x, y, 'bandpass', 180);
      this.tone(120, 0.22, 0.3 * f, 'sine', 42, x, y);
    } else if (kind === 'wood') {
      // a hollow knock with two body modes, and a splintery crack on hard blows
      this.noiseBurst(0.025, 3000, 1, 0.18 * f, x, y, 'bandpass', undefined, { white: true });
      this.noiseBurst(0.2, rand(190, 240), 12, 0.6 * f, x, y);
      this.noiseBurst(0.14, rand(420, 520), 10, 0.3 * f, x, y);
      this.tone(rand(110, 140), 0.16, 0.2 * f, 'sine', 70, x, y);
      if (force > 0.9) for (let i = 0; i < 4; i++) this.noiseBurst(0.03, rand(1800, 4000), 3, 0.05 * f, x, y, 'bandpass', undefined, { white: true, delay: 0.03 + i * rand(0.015, 0.04) });
    } else if (kind === 'metal') {
      this.noiseBurst(0.03, 4000, 1.5, 0.2 * f, x, y, 'highpass', undefined, { white: true });
      this.ring(rand(520, 720), 0.9, 0.12 * f, [1, 2.76, 5.4, 8.93], x, y);
    } else {
      this.noiseBurst(0.04, 2600, 1.2, 0.15 * f, x, y, 'bandpass', undefined, { white: true });
      this.noiseBurst(0.2, 380, 1.5, 0.35 * f, x, y, 'bandpass', 150);
      this.tone(80, 0.18, 0.2 * f, 'sine', 45, x, y);
      for (let i = 0; i < 3; i++) this.noiseBurst(0.04, rand(1500, 3000), 2, 0.04 * f, x, y, 'bandpass', undefined, { delay: 0.05 + i * 0.04 });
    }
  }
  /** Weapon meets weapon or shield and turns the blow aside. */
  block(x: number, y: number, shield: boolean) {
    if (shield) {
      this.noiseBurst(0.18, 300, 4, 0.5, x, y);
      this.tone(140, 0.25, 0.3, 'sine', 70, x, y);
      this.ring(330, 0.5, 0.06, [1, 2.4, 4.1], x, y);
    } else {
      this.noiseBurst(0.05, 3500, 1.5, 0.25, x, y, 'highpass', undefined, { white: true });
      this.ring(rand(640, 760), 0.6, 0.14, [1, 2.76, 5.4], x, y);
      this.tone(160, 0.12, 0.2, 'sine', 80, x, y);
    }
  }
  /** The perfect turn: a bright, held ring and a breath of the world stopping. */
  parry(x: number, y: number) {
    this.noiseBurst(0.05, 5000, 1, 0.35, x, y, 'highpass', undefined, { white: true });
    this.ring(880, 2.2, 0.16, [1, 2.0, 2.76, 4.07, 5.4], x, y);
    this.ring(1320, 1.6, 0.06, [1, 1.5, 2.76], x, y, undefined, 0.02);
    this.tone(70, 0.6, 0.4, 'sine', 35, x, y);
    this.noiseBurst(1.2, 6000, 0.5, 0.05, x, y, 'bandpass', 1800, { attack: 0.05 });
  }
  stun(x: number, y: number) {
    for (let i = 0; i < 3; i++) this.tone(rand(1500, 2200), 0.4, 0.025, 'sine', undefined, x, y, 0.01, undefined, 0.1 + i * 0.12);
  }
  sever(x: number, y: number) {
    this.noiseBurst(0.35, 1800, 0.9, 0.35, x, y, 'bandpass', 300);
    this.noiseBurst(0.5, 500, 2, 0.2, x, y, 'bandpass', 120, { delay: 0.05 });
    this.tone(75, 0.3, 0.3, 'sine', 35, x, y);
  }
  thud(x: number, y: number, force = 1) {
    const f = Math.min(force, 1.5);
    this.tone(62, 0.35, 0.4 * f, 'sine', 30, x, y);
    this.noiseBurst(0.22, 160, 1, 0.3 * f, x, y, 'lowpass');
    this.noiseBurst(0.05, 1500, 1, 0.05 * f, x, y, 'bandpass', undefined, { white: true });
  }
  creak(g = 0.12, x?: number, y?: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = g * this.vol(x, y);
    if (v < 0.002) return;
    const t = ctx.currentTime;
    // stick-slip: a sawtooth whose pitch and level stutter
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const base = rand(60, 120);
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * rand(0.7, 1.5), t + 0.7);
    const am = ctx.createOscillator();
    am.type = 'square';
    am.frequency.value = rand(18, 34);
    const amg = ctx.createGain();
    amg.gain.value = 0.5;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = rand(500, 900);
    f.Q.value = 7;
    const gg = ctx.createGain();
    gg.gain.setValueAtTime(0.0001, t);
    gg.gain.linearRampToValueAtTime(v, t + 0.12);
    gg.gain.linearRampToValueAtTime(0.0001, t + 0.8);
    const vca = ctx.createGain();
    vca.gain.value = 0.5;
    am.connect(amg).connect(vca.gain);
    o.connect(f).connect(vca).connect(gg).connect(this.pan(x)).connect(this.sfx);
    o.start(t); am.start(t);
    o.stop(t + 0.85); am.stop(t + 0.85);
  }
  drip() {
    const x = this.listenerX + rand(-350, 350), y = this.listenerY + rand(-350, 350);
    const f = rand(700, 1600);
    this.tone(f, 0.12, 0.05, 'sine', f * 1.8, x, y, 0.002, this.echoSend);
    this.tone(f, 0.12, 0.05, 'sine', f * 1.8, x, y, 0.002);
  }
  groan() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const f0 = rand(28, 50);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * rand(0.6, 0.9), t + 3.5);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 180;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07, t + 1.4);
    g.gain.linearRampToValueAtTime(0.0001, t + 3.6);
    o.connect(f).connect(g).connect(this.pan(this.listenerX + rand(-500, 500))).connect(this.reverbSend);
    o.start(t);
    o.stop(t + 3.7);
  }
  distantStone() {
    const x = this.listenerX + rand(-300, 300);
    for (let i = 0; i < 5; i++) this.noiseBurst(0.18, rand(250, 500), 1, 0.05, x, this.listenerY, 'bandpass', undefined, { delay: i * rand(0.06, 0.2), dest: this.echoSend });
  }
  chain() {
    const x = this.listenerX + rand(-400, 400), y = this.listenerY + rand(-400, 400);
    for (let i = 0; i < randInt(3, 6); i++) this.ring(rand(1800, 2600), 0.25, 0.015, [1, 1.7], x, y, this.echoSend, i * rand(0.08, 0.16));
  }
  farCry() {
    const x = this.listenerX + rand(-500, 500);
    this.tone(rand(300, 420), 1.4, 0.025, 'triangle', rand(160, 220), x, this.listenerY - 200, 0.3, this.echoSend);
  }
  bell() {
    const f = rand(150, 210);
    this.ring(f, 6, 0.05, [0.5, 1, 1.19, 1.5, 2, 2.5, 2.66], this.listenerX + rand(-600, 600), this.listenerY - 300);
  }
  crow() {
    const x = this.listenerX + rand(-500, 500), y = this.listenerY - rand(200, 400);
    for (let i = 0; i < randInt(1, 3); i++) {
      const d = i * 0.4;
      this.noiseBurst(0.22, 1300, 4, 0.05, x, y, 'bandpass', 900, { delay: d });
      this.tone(rand(500, 650), 0.22, 0.02, 'sawtooth', 380, x, y, 0.02, undefined, d);
    }
  }
  shutter() {
    const x = this.listenerX + rand(-500, 500), y = this.listenerY + rand(-400, 400);
    this.hit(x, y, 'wood', 0.5);
    this.creak(0.05, x, y);
  }
  chimes() {
    const x = this.listenerX + rand(-400, 400), y = this.listenerY + rand(-400, 400);
    const notes = [1174, 1318, 1567, 1760, 1975];
    for (let i = 0; i < randInt(3, 6); i++) this.ring(notes[randInt(0, notes.length - 1)], 2, 0.012, [1, 2.76], x, y, undefined, i * rand(0.1, 0.35));
  }
  skitter(x: number, y: number) {
    for (let i = 0; i < 5; i++) this.noiseBurst(0.025, rand(2800, 4500), 4, 0.08, x, y, 'bandpass', undefined, { white: true, delay: i * rand(0.02, 0.05) });
  }
  wormSound(x: number, y: number) {
    this.noiseBurst(0.7, 140, 3, 0.2, x, y, 'bandpass', 60);
    this.noiseBurst(0.4, 600, 5, 0.05, x, y, 'bandpass', 300, { delay: 0.15 });
  }
  moan(x: number, y: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = 0.12 * this.vol(x, y, 700);
    if (v < 0.002) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const f0 = rand(100, 150);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * 0.68, t + 1.8);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.5;
    const vg = ctx.createGain();
    vg.gain.value = 5;
    vib.connect(vg).connect(o.frequency);
    // throat: an "oh" formant
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass'; f1.frequency.value = 480; f1.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 3, t + 0.5);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.9);
    o.connect(f1).connect(g).connect(this.pan(x)).connect(this.sfx);
    o.start(t); vib.start(t);
    o.stop(t + 2); vib.stop(t + 2);
  }
  ignite(x: number, y: number) {
    this.noiseBurst(0.6, 600, 0.5, 0.3, x, y, 'lowpass', 3500, { attack: 0.08 });
    this.noiseBurst(0.15, 120, 1, 0.2, x, y, 'lowpass');
  }
  explode(x: number, y: number) {
    this.noiseBurst(1.6, 500, 0.4, 0.9, x, y, 'lowpass', 50);
    this.noiseBurst(0.1, 3000, 0.5, 0.4, x, y, 'lowpass', 800, { white: true });
    this.tone(48, 1.4, 0.7, 'sine', 22, x, y);
    for (let i = 0; i < 6; i++) this.noiseBurst(0.08, rand(1500, 3500), 2, 0.06, x + rand(-80, 80), y, 'bandpass', undefined, { delay: 0.3 + i * rand(0.05, 0.2) });
  }
  coin() {
    this.ring(rand(2000, 2400), 0.35, 0.05, [1, 2.76]);
    this.ring(rand(2500, 2900), 0.3, 0.035, [1, 2.76], undefined, undefined, undefined, 0.07);
  }
  pickup() {
    this.noiseBurst(0.1, 2000, 1.2, 0.08, undefined, undefined, 'bandpass', 900);
    this.noiseBurst(0.08, 260, 2, 0.08, undefined, undefined, 'bandpass', undefined, { delay: 0.05 });
  }
  chest(x: number, y: number) {
    this.creak(0.2, x, y);
    this.thud(x, y, 0.4);
  }
  heart(intensity: number) {
    this.tone(55, 0.15, 0.25 * intensity, 'sine', 35);
    this.tone(50, 0.15, 0.18 * intensity, 'sine', 32, undefined, undefined, 0.005, undefined, 0.18);
  }
  breath(intensity: number) {
    this.noiseBurst(0.7, 900, 0.8, 0.05 * intensity, undefined, undefined, 'bandpass', 500, { attack: 0.2 });
  }
  rune(step: number, x: number, y: number) {
    const f = 110 * Math.pow(2, step / 12);
    this.tone(f, 2.5, 0.1, 'sine', undefined, x, y, 0.3);
    this.tone(f * 2 * 1.003, 2.5, 0.04, 'triangle', undefined, x, y, 0.3);
    this.ring(f * 4, 1.5, 0.02, [1, 2.76], x, y, undefined, 0.05);
  }
  whoosh() {
    this.noiseBurst(2.2, 180, 0.7, 0.5, undefined, undefined, 'bandpass', 2400, { attack: 0.6 });
    this.tone(55, 2.2, 0.2, 'sine', 30, undefined, undefined, 0.5);
  }
  noiseShuffle(x: number, y: number) {
    for (let i = 0; i < 3; i++) this.noiseBurst(0.12, 1800, 1, 0.08, x, y, 'bandpass', undefined, { delay: i * 0.09 });
  }

  // ---- the hands: what touching your own things sounds like
  ui() {
    this.noiseBurst(0.05, 1800, 2, 0.04, undefined, undefined, 'bandpass', undefined, { white: true });
  }
  paper() {
    for (let i = 0; i < 3; i++) this.noiseBurst(0.12, rand(2500, 4500), 1.2, 0.035, undefined, undefined, 'bandpass', 1500, { white: true, delay: i * rand(0.03, 0.07), attack: 0.03 });
  }
  bag(open: boolean) {
    this.noiseBurst(0.3, open ? 700 : 500, 1.2, 0.08, undefined, undefined, 'bandpass', open ? 1400 : 300, { attack: 0.05 });
    this.noiseBurst(0.15, 180, 2, 0.06, undefined, undefined, 'bandpass', undefined, { delay: 0.08 });
  }
  lift() {
    this.noiseBurst(0.08, 1600, 1, 0.04, undefined, undefined, 'bandpass', 2400, { white: true });
  }
  place(heavy = 1) {
    this.noiseBurst(0.1, 260, 3, 0.12 * heavy, undefined, undefined, 'bandpass');
    this.noiseBurst(0.04, 2500, 1, 0.03, undefined, undefined, 'bandpass', undefined, { white: true });
  }
  equipSound() {
    this.ring(rand(1100, 1400), 0.3, 0.03, [1, 2.76]);
    this.noiseBurst(0.2, 600, 1.5, 0.08, undefined, undefined, 'bandpass', 300, { delay: 0.03 });
  }
  scribble() {
    for (let i = 0; i < 2; i++) this.noiseBurst(0.06, rand(3500, 6000), 3, 0.025, undefined, undefined, 'bandpass', undefined, { white: true, delay: i * 0.05 });
  }

  // =========================================================== loops
  /** Continuous positional loop (fire, runes). Volume set each frame. */
  loop(id: string, kind: 'fire' | 'hum', x: number, y: number, gain: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    let l = this.loops.get(id);
    if (!l) {
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = ctx.createStereoPanner();
      g.connect(p).connect(this.sfx);
      if (kind === 'fire') {
        const src = ctx.createBufferSource();
        src.buffer = this.fireBuf;
        src.loop = true;
        src.playbackRate.value = rand(0.85, 1.12);
        const tone = ctx.createBiquadFilter();
        tone.type = 'lowshelf';
        tone.frequency.value = 300;
        tone.gain.value = rand(-2, 4);
        src.connect(tone).connect(g);
        src.start(0, rand(0, this.fireBuf.duration));
        l = { gain: g, pan: p, stop: () => { try { src.stop(); } catch { /* */ } g.disconnect(); } };
      } else {
        const oscs = [73.4, 110.3, 146.4, 220.9].map((f, i) => {
          const o = ctx.createOscillator();
          o.frequency.value = f;
          const og = ctx.createGain();
          og.gain.value = 1 / (1 + i);
          o.connect(og).connect(g);
          o.start();
          return o;
        });
        l = { gain: g, pan: p, stop: () => { for (const o of oscs) o.stop(); g.disconnect(); } };
      }
      this.loops.set(id, l);
    }
    const v = gain * 2.2 * this.vol(x, y, 520);
    l.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.1);
    l.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, (x - this.listenerX) / 400)), ctx.currentTime, 0.1);
  }
  stopLoop(id: string) {
    const l = this.loops.get(id);
    if (l) { l.stop(); this.loops.delete(id); }
  }
  stopAllLoops() {
    for (const id of [...this.loops.keys()]) this.stopLoop(id);
  }
}

function randInt(a: number, b: number) {
  return Math.floor(rand(a, b + 1));
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface Score { update(now: number): void; stop(): void }

/**
 * Burgenweist: slow modal chords in D minor, a lute that plays to itself now
 * and then, long silences. Nothing loops; phrases are drawn fresh each time.
 */
class TownScore implements Score {
  private nextChord = 0;
  private nextPhrase = 0;
  private chordIdx = 0;
  private bus: GainNode;
  private chords = [
    [50, 57, 62, 65, 69], // Dm add9-ish
    [46, 53, 58, 62, 65], // Bb
    [41, 48, 57, 60, 64], // F/A
    [48, 55, 60, 64, 67], // C
    [43, 50, 58, 62, 67], // Gm
    [45, 52, 57, 60, 64], // Am
  ];
  private progressions = [[0, 1, 2, 3], [0, 4, 1, 5], [0, 3, 1, 0], [4, 1, 0, 5]];
  private prog = this.progressions[0];
  private scale = [62, 64, 65, 67, 69, 70, 72, 74, 76, 77];
  constructor(private a: Audio) {
    const ctx = a.ctx!;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.gain.setTargetAtTime(1, ctx.currentTime + 2, 3);
    this.bus.connect(a.music);
    this.nextChord = ctx.currentTime + 3;
    this.nextPhrase = ctx.currentTime + rand(8, 14);
  }
  update(now: number) {
    if (now > this.nextChord - 0.2) {
      const len = rand(10, 15);
      if (this.chordIdx % 4 === 0) this.prog = this.progressions[randInt(0, this.progressions.length - 1)];
      const c = this.chords[this.prog[this.chordIdx % 4]];
      this.chordIdx++;
      const when = Math.max(now, this.nextChord);
      // root low, the rest spread wide
      this.a.voice(mtof(c[0] - 12), when, len + 3, 0.05, this.bus, 'pad', 0);
      for (let i = 1; i < c.length; i++) if (Math.random() < 0.8) this.a.voice(mtof(c[i]), when + rand(0, 1.5), len + 3, 0.022, this.bus, 'pad', rand(-0.6, 0.6));
      this.nextChord = when + len;
    }
    if (now > this.nextPhrase) {
      // a few notes, rubato, falling at the end
      const when = now + 0.1;
      let t = 0;
      let idx = randInt(2, 6);
      const n = randInt(3, 8);
      for (let i = 0; i < n; i++) {
        idx = Math.max(0, Math.min(this.scale.length - 1, idx + (i === n - 1 ? -randInt(1, 2) : randInt(-2, 2))));
        this.a.pluck(mtof(this.scale[idx]), 0.22, when + t, this.bus, rand(-0.3, 0.3));
        if (Math.random() < 0.2) this.a.pluck(mtof(this.scale[Math.max(0, idx - 2)]), 0.12, when + t + 0.02, this.bus);
        t += [0.45, 0.6, 0.9, 1.2][randInt(0, 3)] * rand(0.9, 1.15);
      }
      this.nextPhrase = now + t + rand(14, 30);
    }
  }
  stop() {
    const ctx = this.a.ctx!;
    this.bus.gain.setTargetAtTime(0, ctx.currentTime, 1.2);
    setTimeout(() => this.bus.disconnect(), 6000);
  }
}

/**
 * The Abyss: bowed low clusters that grow more dissonant with depth, a distant
 * choir that is not quite there, and single piano notes like stones dropped down a well.
 */
class AbyssScore implements Score {
  private nextSwell = 0;
  private nextNote = 0;
  private nextChoir = 0;
  private bus: GainNode;
  private root: number;
  constructor(private a: Audio, private depth: number) {
    const ctx = a.ctx!;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.gain.setTargetAtTime(1, ctx.currentTime + 1, 3);
    this.bus.connect(a.music);
    this.root = 38 - Math.min(depth, 6) % 3; // D, C#, C: the floor slips
    const t = ctx.currentTime;
    this.nextSwell = t + 2;
    this.nextNote = t + rand(6, 12);
    this.nextChoir = t + rand(25, 50);
  }
  update(now: number) {
    const r = this.root;
    if (now > this.nextSwell) {
      const len = rand(14, 22);
      // phrygian colour; deeper adds the minor second and the tritone
      const pool = [0, 7, 12, 15, 19];
      if (this.depth >= 2) pool.push(13);
      if (this.depth >= 4) pool.push(18, 1);
      this.a.voice(mtof(r), now, len, 0.05, this.bus, 'bow', 0);
      const k = randInt(2, 3);
      for (let i = 0; i < k; i++) this.a.voice(mtof(r + 12 + pool[randInt(0, pool.length - 1)]), now + rand(1, 5), len - 3, 0.02, this.bus, 'bow', rand(-0.7, 0.7));
      this.nextSwell = now + len * rand(0.75, 1.1) + rand(2, 10);
    }
    if (now > this.nextNote) {
      const pool = [0, 3, 5, 7, 8, 10, 12, 13, 15];
      const m = r + 24 + pool[randInt(0, pool.length - 1)];
      this.a.piano(mtof(m), 0.25, now, this.bus, rand(-0.5, 0.5));
      if (Math.random() < 0.3) this.a.piano(mtof(m - 12 + (Math.random() < 0.5 ? 1 : 6)), 0.12, now + rand(1.5, 3), this.bus, rand(-0.5, 0.5));
      this.nextNote = now + rand(9, 22);
    }
    if (now > this.nextChoir) {
      const m = r + 24 + [0, 7, 12, 15][randInt(0, 3)];
      this.a.voice(mtof(m), now, rand(9, 14), 0.012, this.bus, 'choir', rand(-0.8, 0.8));
      if (Math.random() < 0.5) this.a.voice(mtof(m + 7), now + rand(1, 3), rand(8, 11), 0.008, this.bus, 'choir', rand(-0.8, 0.8));
      this.nextChoir = now + rand(35, 70);
    }
  }
  stop() {
    const ctx = this.a.ctx!;
    this.bus.gain.setTargetAtTime(0, ctx.currentTime, 1.2);
    setTimeout(() => this.bus.disconnect(), 6000);
  }
}

export const audio = new Audio();
