// Saját, eredeti lézerhangok – kizárólag Web Audio API-val generálva, hangfájlok nélkül.
//
// Egy lövés rétegei:
//   1) kattanás:   ~20 ms szűrt fehérzaj (sáváteresztő + felüláteresztő)
//   2) fő hang:    fűrész + szinusz, exponenciálisan eső hangmagasság (1800 → 200 Hz, 0,2 s)
//   3) elhangolás: a szinusz pár centtel a fűrész fölött → lebegés, „vastagabb" hang
//   4) visszhang:  közös, halk, rövid késleltetett busz (szűrt visszacsatolás)
// Minden lövés hangmagassága véletlenszerűen ±5%-kal tér el.
//
// Hangprofilok:
//   player – saját fegyver: teltebb (szub-szinusz + mély „ütés"), közeli, kevés visszhang,
//            sztereóban a bal/jobb szárnyágyúhoz igazítva (StereoPannerNode)
//   ally   – kísérő gépek: a saját hangzás könnyebb változata, térben (PannerNode, HRTF)
//   enemy  – ellenséges elfogó: mélyebb, sötétebb, térben (PannerNode, HRTF)
//   turret – felszíni löveg: még mélyebb és hosszabb, térben (PannerNode, HRTF)
//
// Torzítás elleni védelem gyors tüzelésnél:
//   – minden hang egy DynamicsCompressorNode-on megy át, utána egy második, gyors „limiter"-en
//   – a hangok száma korlátozott (max. MAX_VOICES egyszerre), a legrégebbi gyorsan elhalkul
//   – profilonként minimális időköz két lövés között

export const PROFILES = {
  player: { base: 1.00, end: 1.00, dur: 0.20, gain: 0.55, sawMix: 0.55, sineMix: 0.75, detune: 9,
            sub: 0.55, thump: 0.6, click: 0.55, clickHz: 4200, lp: 7500, echo: 0.10, spatial: false, minGap: 0.035 },
  ally:   { base: 1.04, end: 1.00, dur: 0.20, gain: 0.45, sawMix: 0.55, sineMix: 0.65, detune: 11,
            sub: 0.15, thump: 0.0, click: 0.40, clickHz: 4800, lp: 6500, echo: 0.20, spatial: true, ref: 25, minGap: 0.03 },
  enemy:  { base: 0.70, end: 0.85, dur: 0.24, gain: 0.55, sawMix: 0.70, sineMix: 0.55, detune: 16,
            sub: 0.30, thump: 0.0, click: 0.45, clickHz: 2600, lp: 3200, echo: 0.22, spatial: true, ref: 30, minGap: 0.04 },
  turret: { base: 0.55, end: 0.70, dur: 0.30, gain: 0.60, sawMix: 0.75, sineMix: 0.50, detune: 20,
            sub: 0.40, thump: 0.0, click: 0.50, clickHz: 1900, lp: 2400, echo: 0.28, spatial: true, ref: 45, minGap: 0.05 },
};

const F_START = 1800, F_END = 200;   // Hz
const MAX_VOICES = 24;

export class LaserAudio {
  constructor() {
    this.ctx = null;
    this.voices = [];
    this.lastShot = {};
    this.playerSide = 1;
    this.panningModel = 'HRTF';   // 'equalpower' gyengébb eszközökön
  }

  // Felhasználói interakcióra kell hívni (ENTER VR / kattintás) – a böngészők ezt megkövetelik.
  start(ctxOverride = null) {
    if (this.ctx) { if (this.ctx.resume) this.ctx.resume(); return; }
    this.offline = !!ctxOverride;   // teszteléshez OfflineAudioContext is átadható
    const ctx = this.ctx = ctxOverride || new (window.AudioContext || window.webkitAudioContext)();

    // ---- kimeneti lánc: busz → kompresszor → limiter → hangszóró ----
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -20; this.comp.knee.value = 12; this.comp.ratio.value = 5;
    this.comp.attack.value = 0.003; this.comp.release.value = 0.22;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001; this.limiter.release.value = 0.08;
    this.out = ctx.createGain(); this.out.gain.value = 0.85;
    this.comp.connect(this.limiter).connect(this.out).connect(ctx.destination);

    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.comp);

    // ---- közös visszhang-busz (rövid, halk, sötétedő ismétlések) ----
    this.echoIn = ctx.createGain(); this.echoIn.gain.value = 1;
    const d = ctx.createDelay(1.0); d.delayTime.value = 0.105;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
    this.echoIn.connect(d); d.connect(lp).connect(hp).connect(fb).connect(d);
    const wet = ctx.createGain(); wet.gain.value = 0.6;
    hp.connect(wet).connect(this.comp);

    // ---- zajbufferek (kattanás + robbanás + hajtómű) ----
    const sr = ctx.sampleRate;
    this.white = ctx.createBuffer(1, Math.floor(sr * 0.1), sr);
    const w = this.white.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    this.brown = ctx.createBuffer(1, sr * 2, sr);
    const b = this.brown.getChannelData(0); let last = 0;
    for (let i = 0; i < b.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }

    // ---- hajtómű-alapzaj (a kompresszor előtt, de alacsony szinten) ----
    const eng = ctx.createBufferSource(); eng.buffer = this.brown; eng.loop = true;
    this.engineLP = ctx.createBiquadFilter(); this.engineLP.type = 'lowpass'; this.engineLP.frequency.value = 200;
    const eg = this.engineGain = ctx.createGain(); eg.gain.value = 0.4;
    eng.connect(this.engineLP).connect(eg); eg.connect(this.comp); eng.start();
    const hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 46;
    const hlp = ctx.createBiquadFilter(); hlp.type = 'lowpass'; hlp.frequency.value = 260;
    const hg = ctx.createGain(); hg.gain.value = 0.075;
    hum.connect(hlp).connect(hg).connect(eg); hum.start();
  }

  get ready() { return !!this.ctx && (this.offline || this.ctx.state === 'running'); }

  setEngine(speed) { if (this.engineLP) this.engineLP.frequency.value = 150 + speed * 0.25; }

  // A hallgató (fej) követése – minden képkockán hívandó a kamera világtérbeli adataival.
  updateListener(pos, fwd, up) {
    if (!this.ctx) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(pos.x, t, 0.01); L.positionY.setTargetAtTime(pos.y, t, 0.01); L.positionZ.setTargetAtTime(pos.z, t, 0.01);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.01); L.forwardY.setTargetAtTime(fwd.y, t, 0.01); L.forwardZ.setTargetAtTime(fwd.z, t, 0.01);
      L.upX.setTargetAtTime(up.x, t, 0.01); L.upY.setTargetAtTime(up.y, t, 0.01); L.upZ.setTargetAtTime(up.z, t, 0.01);
    } else {
      L.setPosition(pos.x, pos.y, pos.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }

  _voiceSlot(endTime, gainNode) {
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter(v => v.end > now);
    if (this.voices.length >= MAX_VOICES) {
      const old = this.voices.shift();          // a legrégebbi hang gyors, kattanásmentes lekeverése
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + 0.015);
    }
    this.voices.push({ end: endTime, gain: gainNode });
  }

  /**
   * Lézerlövés.
   * @param {'player'|'ally'|'enemy'|'turret'} kind
   * @param {{x,y,z}} [worldPos]  a lövés forrása világtérben (térbeli profiloknál)
   * @param {number} [vol=1]
   * @param {number} [when=0]  opcionális ütemezés (AudioContext-idő)
   */
  laser(kind, worldPos = null, vol = 1, when = 0) {
    if (!this.ready) return;
    const ctx = this.ctx, p = PROFILES[kind], now = Math.max(ctx.currentTime, when);
    if (now - (this.lastShot[kind] ?? -1) < p.minGap) return;
    this.lastShot[kind] = now;

    const t = now + 0.005;
    const rnd = 1 + (Math.random() * 2 - 1) * 0.05;          // ±5% hangmagasság-eltérés
    const f0 = F_START * p.base * rnd, f1 = F_END * p.end * rnd;
    const dur = p.dur * (0.95 + Math.random() * 0.1);
    const end = t + dur + 0.06;

    // ---- lövésbusz + térbeli elhelyezés ----
    const shot = ctx.createGain(); shot.gain.value = p.gain * vol;
    let tail = shot;
    if (p.spatial && worldPos) {
      const pan = ctx.createPanner();
      pan.panningModel = this.panningModel; pan.distanceModel = 'inverse';
      pan.refDistance = p.ref; pan.rolloffFactor = 1.1; pan.maxDistance = 20000;
      if (pan.positionX) { pan.positionX.value = worldPos.x; pan.positionY.value = worldPos.y; pan.positionZ.value = worldPos.z; }
      else pan.setPosition(worldPos.x, worldPos.y, worldPos.z);
      tail = tail.connect(pan);
    } else if (kind === 'player') {
      const sp = ctx.createStereoPanner(); this.playerSide *= -1;
      sp.pan.value = 0.32 * this.playerSide;                 // váltakozó bal/jobb szárnyágyú
      tail = tail.connect(sp);
    }
    tail.connect(this.sfx);
    const send = ctx.createGain(); send.gain.value = p.echo;
    tail.connect(send).connect(this.echoIn);
    this._voiceSlot(end, shot);

    // ---- 1) kattanás: ~20 ms szűrt zaj ----
    const n = ctx.createBufferSource(); n.buffer = this.white;
    n.playbackRate.value = 0.9 + Math.random() * 0.2;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = p.clickHz * rnd; bp.Q.value = 0.9;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(p.click, t + 0.001);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
    n.connect(bp).connect(hp).connect(ng).connect(shot);
    n.start(t, Math.random() * 0.07, 0.025);

    // ---- 2–3) fűrész + szinusz, eső hangmagasság, enyhe elhangolás ----
    const tone = ctx.createGain();
    tone.gain.setValueAtTime(0, t);
    tone.gain.linearRampToValueAtTime(1, t + 0.003);
    tone.gain.setTargetAtTime(0.55, t + 0.003, dur * 0.25);
    tone.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.5;
    lp.frequency.setValueAtTime(p.lp, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(400, p.lp * 0.18), t + dur);
    lp.connect(tone).connect(shot);

    const saw = ctx.createOscillator(); saw.type = 'sawtooth';
    const sine = ctx.createOscillator(); sine.type = 'sine';
    for (const o of [saw, sine]) {
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    }
    saw.detune.value = -p.detune / 2; sine.detune.value = +p.detune / 2;
    const sg = ctx.createGain(); sg.gain.value = p.sawMix * 0.5;   // a fűrész felharmonikus-gazdag → halkabban
    const ig = ctx.createGain(); ig.gain.value = p.sineMix;
    saw.connect(sg).connect(lp); sine.connect(ig).connect(lp);
    saw.start(t); sine.start(t); saw.stop(end); sine.stop(end);

    // ---- teltség: szub-szinusz egy oktávval lejjebb ----
    if (p.sub > 0) {
      const sub = ctx.createOscillator(); sub.type = 'sine';
      sub.frequency.setValueAtTime(f0 / 2, t);
      sub.frequency.exponentialRampToValueAtTime(f1 / 2, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(p.sub, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur * 0.8);
      sub.connect(g).connect(shot); sub.start(t); sub.stop(end);
    }
    // ---- közelség: rövid, mély „ütés" a lövés pillanatában (csak saját fegyver) ----
    if (p.thump > 0) {
      const th = ctx.createOscillator(); th.type = 'sine';
      th.frequency.setValueAtTime(150, t); th.frequency.exponentialRampToValueAtTime(55, t + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(p.thump, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      th.connect(g).connect(shot); th.start(t); th.stop(t + 0.1);
    }
  }

  // Robbanás (szűrt barna zaj), opcionálisan térben
  boom(worldPos = null, vol = 0.5, dur = 1.4) {
    if (!this.ready || vol < 0.02) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.brown;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(70, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(Math.min(1.2, vol), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let tail = s.connect(f).connect(g);
    if (worldPos) {
      const pan = ctx.createPanner(); pan.panningModel = this.panningModel; pan.distanceModel = 'inverse';
      pan.refDistance = 150; pan.rolloffFactor = 0.8; pan.maxDistance = 30000;
      if (pan.positionX) { pan.positionX.value = worldPos.x; pan.positionY.value = worldPos.y; pan.positionZ.value = worldPos.z; }
      else pan.setPosition(worldPos.x, worldPos.y, worldPos.z);
      tail = tail.connect(pan);
    }
    tail.connect(this.sfx);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
    this._voiceSlot(t + dur, g);
  }
}
