import { rand } from './math';

/**
 * Fully procedural audio. Nothing is sampled: drones, wind, drips, footfalls
 * and creature sounds are synthesised so the abyss can breathe on its own.
 */
export class Audio {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  amb!: GainNode;
  reverb!: ConvolverNode;
  reverbSend!: GainNode;
  noiseBuf!: AudioBuffer;
  listenerX = 0;
  listenerY = 0;
  private ambNodes: AudioNode[] = [];
  private loops = new Map<string, { gain: GainNode; stop: () => void }>();
  private nextDrip = 0;
  private scene: 'town' | 'abyss' | 'none' = 'none';

  init() {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(3.2, 2.6);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.55;
    this.reverbSend.connect(this.reverb);
    this.reverb.connect(this.master);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.sfx.connect(this.reverbSend);
    this.amb = ctx.createGain();
    this.amb.gain.value = 0.0;
    this.amb.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // slightly brown noise
      const w = Math.random() * 2 - 1;
      last = (last + 0.04 * w) / 1.04;
      d[i] = w * 0.5 + last * 3;
    }
  }

  private makeImpulse(seconds: number, decay: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  setAmbience(scene: 'town' | 'abyss', depth = 1) {
    if (!this.ctx) return;
    if (this.scene === scene) return;
    this.scene = scene;
    const ctx = this.ctx;
    for (const n of this.ambNodes) {
      try { (n as OscillatorNode).stop?.(); } catch { /* */ }
      n.disconnect();
    }
    this.ambNodes = [];
    const t = ctx.currentTime;
    this.amb.gain.cancelScheduledValues(t);
    this.amb.gain.setValueAtTime(0, t);
    this.amb.gain.linearRampToValueAtTime(scene === 'abyss' ? 0.5 : 0.35, t + 4);

    // wind / air: filtered noise with slow LFO on cutoff
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    noise.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = scene === 'town' ? 420 : 180;
    lp.Q.value = 0.6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = scene === 'town' ? 260 : 90;
    lfo.connect(lfoGain).connect(lp.frequency);
    const ng = ctx.createGain();
    ng.gain.value = scene === 'town' ? 0.22 : 0.15;
    noise.connect(lp).connect(ng).connect(this.amb);
    noise.start();
    lfo.start();
    this.ambNodes.push(noise, lp, lfo, lfoGain, ng);

    // drone: detuned low oscillators
    const base = scene === 'town' ? 55 : 41.2 - Math.min(depth, 6) * 1.5;
    const freqs = scene === 'town' ? [base, base * 1.5] : [base, base * 1.007, base * 1.498, base * 2.01];
    for (const f of freqs) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 140;
      const g = ctx.createGain();
      g.gain.value = scene === 'town' ? 0.025 : 0.04;
      const l2 = ctx.createOscillator();
      l2.frequency.value = rand(0.03, 0.09);
      const l2g = ctx.createGain();
      l2g.gain.value = 0.02;
      l2.connect(l2g).connect(g.gain);
      o.connect(flt).connect(g).connect(this.amb);
      g.connect(this.reverbSend);
      o.start();
      l2.start();
      this.ambNodes.push(o, flt, g, l2, l2g);
    }
  }

  /** Called every frame for random ambient one-shots. */
  update(time: number) {
    if (!this.ctx) return;
    if (time > this.nextDrip) {
      this.nextDrip = time + (this.scene === 'abyss' ? rand(1.5, 6) : rand(6, 16));
      if (this.scene === 'abyss') {
        const r = Math.random();
        if (r < 0.65) this.drip();
        else if (r < 0.85) this.groan();
        else this.distantStone();
      } else if (this.scene === 'town') {
        if (Math.random() < 0.4) this.bell();
        else this.creak(0.08);
      }
    }
  }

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

  private noiseBurst(dur: number, freq: number, q: number, gain: number, x?: number, y?: number, type: BiquadFilterType = 'bandpass', sweepTo?: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = gain * this.vol(x, y);
    if (v < 0.003) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = rand(0.8, 1.2);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.pan(x)).connect(this.sfx);
    src.start(t, rand(0, 1.5));
    src.stop(t + dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', endFreq?: number, x?: number, y?: number, attack = 0.005) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = gain * this.vol(x, y);
    if (v < 0.003) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.pan(x)).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // ---- named sounds ----
  step(x: number, y: number, heavy = 1, wet = false) {
    if (wet) this.noiseBurst(0.18, 900, 1.2, 0.12 * heavy, x, y, 'bandpass', 400);
    else this.noiseBurst(0.09, 260 + rand(-40, 40), 1.5, 0.12 * heavy, x, y);
  }
  swing(x: number, y: number, heavy = 1) {
    this.noiseBurst(0.25 + heavy * 0.1, 500, 0.8, 0.18, x, y, 'bandpass', 2400);
  }
  hit(x: number, y: number, kind: 'flesh' | 'wood' | 'stone' | 'metal' = 'flesh', force = 1) {
    const f = Math.min(1.5, force);
    if (kind === 'flesh') { this.noiseBurst(0.18, 200, 1, 0.4 * f, x, y, 'lowpass'); this.tone(90, 0.2, 0.25 * f, 'sine', 40, x, y); }
    else if (kind === 'wood') { this.noiseBurst(0.12, 700, 3, 0.35 * f, x, y); this.tone(180, 0.1, 0.15 * f, 'triangle', 120, x, y); }
    else if (kind === 'metal') { this.tone(rand(900, 1300), 0.4, 0.12 * f, 'triangle', 700, x, y); this.noiseBurst(0.1, 3000, 2, 0.15 * f, x, y); }
    else { this.noiseBurst(0.15, 400, 1.5, 0.3 * f, x, y); }
  }
  sever(x: number, y: number) {
    this.noiseBurst(0.35, 1600, 0.7, 0.35, x, y, 'bandpass', 300);
    this.tone(70, 0.3, 0.3, 'sine', 35, x, y);
  }
  thud(x: number, y: number, force = 1) {
    this.tone(60, 0.35, 0.4 * Math.min(force, 1.5), 'sine', 30, x, y);
    this.noiseBurst(0.2, 150, 1, 0.3 * Math.min(force, 1.5), x, y, 'lowpass');
  }
  creak(g = 0.12, x?: number, y?: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = g * this.vol(x, y);
    if (v < 0.003) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const base = rand(70, 140);
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * rand(0.7, 1.4), t + 0.6);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 600;
    f.Q.value = 6;
    const gg = ctx.createGain();
    gg.gain.setValueAtTime(0.0001, t);
    gg.gain.linearRampToValueAtTime(v, t + 0.1);
    gg.gain.linearRampToValueAtTime(0.0001, t + 0.7);
    o.connect(f).connect(gg).connect(this.pan(x)).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.8);
  }
  drip() {
    const f = rand(900, 1800);
    this.tone(f, 0.18, 0.06, 'sine', f * 0.5, this.listenerX + rand(-300, 300), this.listenerY + rand(-300, 300));
  }
  groan() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const f0 = rand(30, 55);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * rand(0.6, 0.9), t + 3);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.08, t + 1.2);
    g.gain.linearRampToValueAtTime(0.0001, t + 3.2);
    o.connect(f).connect(g).connect(this.pan(this.listenerX + rand(-500, 500))).connect(this.reverbSend);
    o.start(t);
    o.stop(t + 3.3);
  }
  distantStone() {
    for (let i = 0; i < 4; i++) setTimeout(() => this.noiseBurst(0.2, 300, 1, 0.05, this.listenerX + 200, this.listenerY), i * rand(80, 220));
  }
  bell() {
    const f = rand(180, 240);
    for (const m of [1, 2.76, 5.4]) this.tone(f * m, 4 / m, 0.04 / m, 'sine', undefined, this.listenerX + rand(-600, 600), this.listenerY - 300);
  }
  skitter(x: number, y: number) {
    for (let i = 0; i < 3; i++) setTimeout(() => this.noiseBurst(0.03, 3500, 4, 0.08, x, y, 'bandpass'), i * rand(20, 60));
  }
  wormSound(x: number, y: number) {
    this.noiseBurst(0.6, 120, 2, 0.18, x, y, 'bandpass', 60);
  }
  moan(x: number, y: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = 0.12 * this.vol(x, y, 700);
    if (v < 0.003) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    const f0 = rand(110, 160);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * 0.7, t + 1.6);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5;
    const vg = ctx.createGain();
    vg.gain.value = 4;
    vib.connect(vg).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.7);
    o.connect(g).connect(this.pan(x)).connect(this.sfx);
    o.start(t); vib.start(t);
    o.stop(t + 1.8); vib.stop(t + 1.8);
  }
  ignite(x: number, y: number) {
    this.noiseBurst(0.5, 800, 0.5, 0.25, x, y, 'lowpass', 3000);
  }
  explode(x: number, y: number) {
    this.noiseBurst(1.4, 400, 0.4, 0.8, x, y, 'lowpass', 60);
    this.tone(50, 1.2, 0.6, 'sine', 25, x, y);
  }
  coin() {
    this.tone(rand(1800, 2400), 0.25, 0.06, 'triangle');
    setTimeout(() => this.tone(rand(2400, 3000), 0.2, 0.04, 'triangle'), 60);
  }
  pickup() {
    this.noiseBurst(0.08, 1400, 2, 0.12);
  }
  chest(x: number, y: number) {
    this.creak(0.2, x, y);
    this.thud(x, y, 0.4);
  }
  heart(intensity: number) {
    this.tone(55, 0.15, 0.25 * intensity, 'sine', 35);
    setTimeout(() => this.tone(50, 0.15, 0.18 * intensity, 'sine', 32), 180);
  }
  breath(intensity: number) {
    this.noiseBurst(0.6, 900, 0.8, 0.05 * intensity, undefined, undefined, 'bandpass', 500);
  }
  rune(step: number, x: number, y: number) {
    this.tone(110 * Math.pow(2, step / 12), 2.5, 0.12, 'sine', undefined, x, y, 0.3);
    this.tone(220 * Math.pow(2, step / 12) * 1.003, 2.5, 0.05, 'triangle', undefined, x, y, 0.3);
  }
  whoosh() {
    this.noiseBurst(2.0, 200, 0.6, 0.5, undefined, undefined, 'bandpass', 2000);
  }
  noiseShuffle(x: number, y: number) {
    for (let i = 0; i < 3; i++) setTimeout(() => this.noiseBurst(0.12, 1800, 1, 0.08, x, y), i * 90);
  }
  ui() {
    this.tone(320, 0.08, 0.04, 'triangle');
  }

  /** Continuous positional loop (fire crackle, runes). Volume set each frame. */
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
        src.buffer = this.noiseBuf;
        src.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = 1200;
        const am = ctx.createGain();
        const lfo = ctx.createBufferSource();
        lfo.buffer = this.noiseBuf;
        lfo.loop = true;
        lfo.playbackRate.value = 0.02;
        lfo.connect(am.gain);
        src.connect(f).connect(am).connect(g);
        src.start(0, rand(0, 1.5));
        lfo.start();
        l = { gain: g, stop: () => { src.stop(); lfo.stop(); g.disconnect(); } };
      } else {
        const o = ctx.createOscillator();
        o.frequency.value = 73.4;
        const o2 = ctx.createOscillator();
        o2.frequency.value = 110.3;
        o.connect(g); o2.connect(g);
        o.start(); o2.start();
        l = { gain: g, stop: () => { o.stop(); o2.stop(); g.disconnect(); } };
      }
      (l as { pan?: StereoPannerNode }).pan = p;
      this.loops.set(id, l);
    }
    const v = gain * this.vol(x, y, 500);
    l.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.1);
    const pan = (l as { pan?: StereoPannerNode }).pan;
    if (pan) pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, (x - this.listenerX) / 400)), ctx.currentTime, 0.1);
  }
  stopLoop(id: string) {
    const l = this.loops.get(id);
    if (l) { l.stop(); this.loops.delete(id); }
  }
  stopAllLoops() {
    for (const id of [...this.loops.keys()]) this.stopLoop(id);
  }
}

export const audio = new Audio();
