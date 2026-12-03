// Condado de Knox — Sistema de Áudio 3D Espacial (HRTF Direcional: Tiros, Veículos, Zumbis e Mundo)
// Mantido pelo subagente: renderer-perf (ver AGENTS.md)

import { computeSpatialAudioParams, computeVehicleEngineProfile } from "../logic/vehicles-audio.js";
import { CONFIG } from "../data/game-config.js";

export class SoundEngine {
  constructor(getSettings = null) {
    this._getSettings = typeof getSettings === "function" ? getSettings : () => ({ audio: { master: 0.72, sfx: 0.85, weapons: 0.92, zombies: 0.85, steps: 0.78, ambient: 0.55, vehicles: 0.85, music: 0.15, bassBoost: false, muteOnBlur: true } });
    this.ctx = null;
    this.noise = null;
    this.buses = {};
    this.bassFilter = null;
    this.compressor = null;
    this.masterIn = null;
    this.masterGain = null;
    this.focusMuteGain = null;
    this.ambientWindVoice = null;
    this.musicDroneVoice = null;
    this.stepVolMult = this._getSettings().audio.steps;
    this.isFocusMuted = false;
    this.listenerPos = { x: 0, y: 1.6, z: 0 };
    this.listenerFwd = { x: 0, y: 0, z: -1 };
    this.listenerRight = { x: 1, y: 0, z: 0 };
    this.listenerUp = { x: 0, y: 1, z: 0 };
    this.enginePool = [];
    this.screechVoice = null;
    this.activeZombieVocals = 0;
    this.lastZombieVocalAt = 0;
    this.activeFootsteps = 0;
    this.lastFootstepAt = 0;
    this.lastSpatialDiag = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const sr = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, sr * 2, sr);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Cadeia Master: buses -> filtro passa-alta (reduzir graves) -> compressor/limitador -> masterGain -> focusMuteGain -> destination
    const bassFilter = this.ctx.createBiquadFilter();
    bassFilter.type = 'highpass';
    bassFilter.frequency.value = this._getSettings().audio.reduceBass ? 185 : 10;
    bassFilter.Q.value = 0.7;

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 18;
    comp.ratio.value = this._getSettings().audio.compressor ? 6 : 1;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;

    const mg = this.ctx.createGain();
    mg.gain.value = this._getSettings().audio.master;

    const fmg = this.ctx.createGain();
    fmg.gain.value = this.isFocusMuted ? 0 : 1;

    bassFilter.connect(comp).connect(mg).connect(fmg).connect(this.ctx.destination);
    this.bassFilter = bassFilter;
    this.compressor = comp;
    this.masterIn = bassFilter;
    this.masterGain = mg;
    this.focusMuteGain = fmg;

    // 7 barramentos independentes + master
    const busNames = ['music', 'weapons', 'steps', 'zombies', 'vehicles', 'ambient', 'ui'];
    this.buses = { master: bassFilter };
    for (const name of busNames) {
      const g = this.ctx.createGain();
      g.gain.value = this._getSettings().audio[name] ?? 0.8;
      g.connect(bassFilter);
      this.buses[name] = g;
    }

    this._initAmbientAndMusicLoops();
    this._initVehicleEnginePool();
    this.applyAudioSettings(this._getSettings().audio);
  }

  _initAmbientAndMusicLoops() {
    if (!this.ctx || !this.noise) return;
    const now = this.ctx.currentTime;

    // Vento sutil contínuo no barramento ambient
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noise;
    windSrc.loop = true;
    const windBp = this.ctx.createBiquadFilter();
    windBp.type = 'bandpass';
    windBp.frequency.value = 260;
    windBp.Q.value = 1.6;
    const windLfo = this.ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.11;
    const windLfoG = this.ctx.createGain();
    windLfoG.gain.value = 95;
    windLfo.connect(windLfoG).connect(windBp.frequency);
    const windG = this.ctx.createGain();
    windG.gain.value = 0.022;
    windSrc.connect(windBp).connect(windG).connect(this._outDest('ambient'));
    windSrc.start(now);
    windLfo.start(now);
    this.ambientWindVoice = { src: windSrc, gain: windG, filter: windBp };

    // Drone atmosférico sombrio muito sutil no barramento music
    const mOsc1 = this.ctx.createOscillator();
    mOsc1.type = 'sine';
    mOsc1.frequency.value = 55; // A1
    const mOsc2 = this.ctx.createOscillator();
    mOsc2.type = 'triangle';
    mOsc2.frequency.value = 82.41; // E2
    const mLp = this.ctx.createBiquadFilter();
    mLp.type = 'lowpass';
    mLp.frequency.value = 180;
    const mG = this.ctx.createGain();
    mG.gain.value = 0.018;
    mOsc1.connect(mLp);
    mOsc2.connect(mLp);
    mLp.connect(mG).connect(this._outDest('music'));
    mOsc1.start(now);
    mOsc2.start(now);
    this.musicDroneVoice = { osc1: mOsc1, osc2: mOsc2, gain: mG };
  }

  applyAudioSettings(audCfg = this._getSettings().audio) {
    if (!audCfg) return;
    this.stepVolMult = audCfg.steps ?? 0.65;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) this._setParam(this.masterGain.gain, Math.max(0, Math.min(1.5, audCfg.master ?? 0.85)), now);
    const busNames = ['music', 'weapons', 'steps', 'zombies', 'vehicles', 'ambient', 'ui'];
    for (const name of busNames) {
      if (this.buses[name]) {
        // 'steps' também multiplica em playFootstep; para evitar ganho duplo, o bus steps fica em 1.0 quando stepVolMult já escala ou escala diretamente
        const val = name === 'steps' ? 1.0 : Math.max(0, Math.min(1.5, audCfg[name] ?? 0.8));
        this._setParam(this.buses[name].gain, val, now);
      }
    }
    if (this.bassFilter) {
      this._setParam(this.bassFilter.frequency, audCfg.reduceBass ? 185 : 10, now);
    }
    if (this.compressor) {
      this._setParam(this.compressor.ratio, audCfg.compressor ? 6 : 1, now);
      this._setParam(this.compressor.threshold, audCfg.compressor ? -10 : 0, now);
    }
  }

  setFocusMuted(muted) {
    this.isFocusMuted = !!muted && !!this._getSettings().audio.muteOnBlur;
    if (!this.ctx || !this.focusMuteGain) return;
    this._setParam(this.focusMuteGain.gain, this.isFocusMuted ? 0 : 1, this.ctx.currentTime);
  }

  playTestSound(category = 'master') {
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    switch (category) {
      case 'weapons':
        this.playGunshot('rifle', false, false, 0.82, null);
        break;
      case 'steps':
        this.playFootstep('asphalt', true, null);
        setTimeout(() => this.playFootstep('asphalt', true, null), 220);
        break;
      case 'zombies': {
        const ahead = {
          x: this.listenerPos.x + this.listenerFwd.x * 6,
          y: this.listenerPos.y,
          z: this.listenerPos.z + this.listenerFwd.z * 6
        };
        this.playZombieVocal('alert', ahead, 1.0);
        break;
      }
      case 'vehicles':
        this.playCarHorn(false, null);
        break;
      case 'ambient':
        this.playGlassShatter(null);
        break;
      case 'music': {
        const now = this.ctx.currentTime;
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(110, now);
        o.frequency.exponentialRampToValueAtTime(164.8, now + 0.45);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.24, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        o.connect(g).connect(this._outDest('music'));
        o.start(now); o.stop(now + 0.58);
        break;
      }
      case 'ui':
      case 'master':
      default:
        this.playClick(2200, 0.24, 0, null);
        this.playClick(3000, 0.16, 0.07, null);
        break;
    }
  }

  _outDest(busName = 'master') {
    if (this.buses && this.buses[busName]) return this.buses[busName];
    return this.masterIn || (this.ctx ? this.ctx.destination : null);
  }

  _setParam(param, val, t) {
    if (!param) return;
    if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(val, t, 0.035);
    } else {
      param.value = val;
    }
  }

  _setPannerPos(panner, x, y, z, t) {
    if (!panner) return;
    if (panner.positionX) {
      panner.positionX.setValueAtTime(x, t);
      panner.positionY.setValueAtTime(y, t);
      panner.positionZ.setValueAtTime(z, t);
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(x, y, z);
    }
  }

  // Sincroniza ouvinte 3D da Web Audio com a posição e direção exatas da câmera a cada frame!
  updateListener(pos, fwd, right, up) {
    this.listenerPos.x = pos.x; this.listenerPos.y = pos.y; this.listenerPos.z = pos.z;
    this.listenerFwd.x = fwd.x; this.listenerFwd.y = fwd.y; this.listenerFwd.z = fwd.z;
    this.listenerRight.x = right.x; this.listenerRight.y = right.y; this.listenerRight.z = right.z;
    this.listenerUp.x = up.x; this.listenerUp.y = up.y; this.listenerUp.z = up.z;

    if (!this.ctx || !this.ctx.listener) return;
    const L = this.ctx.listener;
    const now = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setValueAtTime(pos.x, now);
      L.positionY.setValueAtTime(pos.y, now);
      L.positionZ.setValueAtTime(pos.z, now);
      L.forwardX.setValueAtTime(fwd.x, now);
      L.forwardY.setValueAtTime(fwd.y, now);
      L.forwardZ.setValueAtTime(fwd.z, now);
      L.upX.setValueAtTime(up.x, now);
      L.upY.setValueAtTime(up.y, now);
      L.upZ.setValueAtTime(up.z, now);
    } else {
      if (typeof L.setPosition === 'function') L.setPosition(pos.x, pos.y, pos.z);
      if (typeof L.setOrientation === 'function') L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }

  // Constrói cadeia espacial 3D HRTF + atenuação por distância + escurecimento pinna (frente vs trás!)
  _createSpatialBus(worldPos, opts = {}, busName = 'master', subtitleMeta = null) {
    if (!this.ctx) return null;
    const userMaxDist = Math.max(CONFIG.AUDIO.MIN_MAX_DIST, Math.min(CONFIG.AUDIO.MAX_MAX_DIST, this._getSettings().audio.maxDist || 440));
    const effectiveOpts = {
      ...opts,
      maxDist: Math.min(opts.maxDist || userMaxDist, userMaxDist)
    };
    const sp = computeSpatialAudioParams(this.listenerPos, this.listenerFwd, this.listenerRight, worldPos, effectiveOpts);
    if (!sp.audible) return null;

    if (subtitleMeta && this._getSettings().access.subtitles) {
      const dx = (worldPos.x || 0) - this.listenerPos.x;
      const dz = (worldPos.z || 0) - this.listenerPos.z;
      const dotFwd = dx * this.listenerFwd.x + dz * this.listenerFwd.z;
      const dotRight = dx * this.listenerRight.x + dz * this.listenerRight.z;
      let dir = '•';
      if (Math.hypot(dx, dz) > 2.0) {
        if (Math.abs(dotRight) > Math.abs(dotFwd) * 0.85) dir = dotRight > 0 ? '→' : '←';
        else dir = dotFwd >= 0 ? '↑' : '↓';
      }
      KnoxEvents.emit('audio:subtitle', {
        label: subtitleMeta.label,
        danger: !!subtitleMeta.danger,
        dir,
        dist: Math.round(sp.dist || 0)
      });
    }

    const now = this.ctx.currentTime;
    const startAt = now + (sp.delaySec || 0);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(sp.lowpassHz, startAt);
    lp.Q.value = 0.65;

    const gainNode = this.ctx.createGain();
    gainNode.gain.setValueAtTime(sp.gain, startAt);

    let spatialNode = null;
    if (this._getSettings().audio.spatial3d) {
      if (typeof this.ctx.createPanner === 'function') {
        const p = this.ctx.createPanner();
        p.panningModel = 'HRTF';
        p.distanceModel = 'linear';
        p.refDistance = 1;
        p.maxDistance = 10000;
        p.rolloffFactor = 0;
        this._setPannerPos(p, worldPos.x || 0, worldPos.y || 1.5, worldPos.z || 0, now);
        spatialNode = p;
      } else if (typeof this.ctx.createStereoPanner === 'function') {
        const p = this.ctx.createStereoPanner();
        p.pan.setValueAtTime(sp.pan, startAt);
        spatialNode = p;
      }
    }

    const destBus = this._outDest(busName);
    if (spatialNode) {
      lp.connect(gainNode).connect(spatialNode).connect(destBus);
    } else {
      lp.connect(gainNode).connect(destBus);
    }

    return { input: lp, spatial: sp, startAt, panner: spatialNode, gainNode, lp };
  }

  _initVehicleEnginePool() {
    if (!this.ctx || this.enginePool.length > 0) return;
    const now = this.ctx.currentTime;
    const POOL_SIZE = 3; // 3 motores 3D simultâneos (seu veículo + até 2 carros/motos próximos no multiplayer!)

    for (let i = 0; i < POOL_SIZE; i++) {
      const osc1 = this.ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 55;

      const osc2 = this.ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 110;

      const osc2Gain = this.ctx.createGain();
      osc2Gain.gain.value = 0.48;

      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 12;
      const lfoDepth = this.ctx.createGain();
      lfoDepth.gain.value = 0;

      const exNoise = this.ctx.createBufferSource();
      exNoise.buffer = this.noise;
      exNoise.loop = true;
      const exBp = this.ctx.createBiquadFilter();
      exBp.type = 'bandpass';
      exBp.frequency.value = 320;
      exBp.Q.value = 1.2;
      const exGain = this.ctx.createGain();
      exGain.gain.value = 0.14;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 300;
      filter.Q.value = 1.4;

      const outGain = this.ctx.createGain();
      outGain.gain.value = 0;

      const panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'linear';
      panner.refDistance = 1;
      panner.maxDistance = 10000;
      panner.rolloffFactor = 0;
      this._setPannerPos(panner, 0, -999, 0, now);

      osc1.connect(filter);
      osc2.connect(osc2Gain).connect(filter);
      exNoise.connect(exBp).connect(exGain).connect(filter);
      lfo.connect(lfoDepth).connect(outGain.gain);
      filter.connect(outGain).connect(panner).connect(this._outDest('vehicles'));

      osc1.start(now);
      osc2.start(now);
      lfo.start(now);
      exNoise.start(now);

      this.enginePool.push({
        osc1, osc2, osc2Gain, lfo, lfoDepth, exBp, exGain, filter, outGain, panner,
        vehicleId: null, active: false
      });
    }

    // Voz dedicada de cantada de pneu em derrapagem (drift de carro ou moto!)
    const scNoise = this.ctx.createBufferSource();
    scNoise.buffer = this.noise;
    scNoise.loop = true;
    const scBp = this.ctx.createBiquadFilter();
    scBp.type = 'bandpass';
    scBp.frequency.value = 1480;
    scBp.Q.value = 6.5;
    const scGain = this.ctx.createGain();
    scGain.gain.value = 0;
    const scPanner = this.ctx.createPanner();
    scPanner.panningModel = 'HRTF';
    scPanner.distanceModel = 'linear';
    scPanner.refDistance = 1;
    scPanner.maxDistance = 10000;
    scPanner.rolloffFactor = 0;
    scNoise.connect(scBp).connect(scGain).connect(scPanner).connect(this._outDest('vehicles'));
    scNoise.start(now);
    this.screechVoice = { bp: scBp, gain: scGain, panner: scPanner };
  }

  // Atualiza continuamente o som 3D dos motores de Carros e Motos (local + amigos online!)
  updateVehicleEngines(vehiclesList, localVeh, localThrottle = 0) {
    if (!this.ctx || this.ctx.state !== 'running' || this.enginePool.length === 0) return;
    const now = this.ctx.currentTime;
    const lp = this.listenerPos;
    const userMaxDist = this._getSettings().audio.maxDist || 440;

    const candidates = [];
    for (let i = 0; i < vehiclesList.length; i++) {
      const v = vehiclesList[i];
      if (!v || v.exploded) continue;
      const spd = Math.hypot(v.vx || 0, v.vz || 0);
      const occupied = !!v.driverId || (Array.isArray(v.seats) && v.seats.some(Boolean));
      if (!occupied && spd <= 0.35) continue;
      const dx = v.pos.x - lp.x, dy = v.pos.y - lp.y, dz = v.pos.z - lp.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const maxRange = Math.min(v.isMoto ? 115 : 105, userMaxDist);
      if (v !== localVeh && d2 > maxRange * maxRange) continue;
      candidates.push({ v, d2: v === localVeh ? -1 : d2, spd, occupied });
    }
    candidates.sort((a, b) => a.d2 - b.d2);

    let bestDriftVeh = null;
    let bestDriftScore = 0;

    for (let slot = 0; slot < this.enginePool.length; slot++) {
      const voice = this.enginePool[slot];
      const item = candidates[slot];
      if (!item) {
        if (voice.active) {
          this._setParam(voice.outGain.gain, 0, now);
          this._setParam(voice.lfoDepth.gain, 0, now);
          voice.active = false;
          voice.vehicleId = null;
        }
        continue;
      }

      const v = item.v;
      const isLocal = (v === localVeh);
      const thr = isLocal ? localThrottle : (item.spd > 2.5 ? 0.55 : 0.08);
      const prof = computeVehicleEngineProfile(!!v.isMoto, v.motoStyle || null, item.spd, thr, item.occupied, v.maxSpeed || 28);
      if (!prof.active) {
        this._setParam(voice.outGain.gain, 0, now);
        this._setParam(voice.lfoDepth.gain, 0, now);
        voice.active = false;
        voice.vehicleId = null;
        continue;
      }

      const sp = isLocal
        ? { audible: true, gain: 0.92, lowpassHz: 16000, dist: 1.0 }
        : computeSpatialAudioParams(this.listenerPos, this.listenerFwd, this.listenerRight, { x: v.pos.x, y: v.pos.y + 0.8, z: v.pos.z }, {
            refDist: 8,
            maxDist: Math.min(v.isMoto ? 115 : 105, userMaxDist),
            rolloff: 1.5,
            minLowpass: 420
          });

      if (!sp.audible) {
        this._setParam(voice.outGain.gain, 0, now);
        this._setParam(voice.lfoDepth.gain, 0, now);
        voice.active = false;
        continue;
      }

      voice.active = true;
      voice.vehicleId = v.id;

      if (!this._getSettings().audio.spatial3d) {
        this._setPannerPos(voice.panner, lp.x, lp.y, lp.z, now);
      } else if (isLocal) {
        const fwdX = -Math.sin(v.yaw), fwdZ = -Math.cos(v.yaw);
        this._setPannerPos(voice.panner, v.pos.x + fwdX * 0.9, v.pos.y + 0.7, v.pos.z + fwdZ * 0.9, now);
      } else {
        this._setPannerPos(voice.panner, v.pos.x, v.pos.y + 0.7, v.pos.z, now);
      }

      const targetFilter = Math.min(prof.filterHz, sp.lowpassHz);
      const targetGain = prof.gain * sp.gain;
      this._setParam(voice.osc1.frequency, prof.baseFreq, now);
      this._setParam(voice.osc2.frequency, prof.overtoneFreq, now);
      this._setParam(voice.filter.frequency, targetFilter, now);
      this._setParam(voice.exBp.frequency, Math.min(2400, prof.baseFreq * 3.8), now);
      this._setParam(voice.lfo.frequency, prof.pulseHz, now);
      const pulseAmp = v.isMoto && v.motoStyle === 'trail' ? targetGain * 0.26 : targetGain * 0.10;
      this._setParam(voice.lfoDepth.gain, pulseAmp, now);
      this._setParam(voice.outGain.gain, targetGain, now);

      if ((v.driftIntensity || 0) > 0.22) {
        const sc = (v.driftIntensity || 0) * sp.gain;
        if (sc > bestDriftScore) { bestDriftScore = sc; bestDriftVeh = v; }
      }
    }

    if (this.screechVoice) {
      if (bestDriftVeh && bestDriftScore > 0.04) {
        if (!this._getSettings().audio.spatial3d) {
          this._setPannerPos(this.screechVoice.panner, lp.x, lp.y, lp.z, now);
        } else {
          this._setPannerPos(this.screechVoice.panner, bestDriftVeh.pos.x, bestDriftVeh.pos.y + 0.35, bestDriftVeh.pos.z, now);
        }
        this._setParam(this.screechVoice.bp.frequency, bestDriftVeh.isMoto ? 1750 : 1380, now);
        this._setParam(this.screechVoice.gain.gain, Math.min(0.14, bestDriftScore * 0.16), now);
      } else {
        this._setParam(this.screechVoice.gain.gain, 0, now);
      }
    }
  }

  // Ignição / partida realista ao ligar carro ou moto!
  playEngineStart(isMoto = false, worldPos = null) {
    if (!this.ctx) return;
    let dest = this._outDest('vehicles');
    let now = this.ctx.currentTime;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 6, maxDist: 45, rolloff: 1.6 }, 'vehicles', { label: 'Motor ligado' });
      if (!bus) return;
      dest = bus.input;
      now = bus.startAt;
    }
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = isMoto ? 1200 : 640;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isMoto ? 72 : 42, now);
    osc.frequency.linearRampToValueAtTime(isMoto ? 165 : 96, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(isMoto ? 84 : 52, now + 0.42);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(isMoto ? 0.16 : 0.18, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(lp).connect(g).connect(dest);
    osc.start(now); osc.stop(now + 0.48);
  }

  playFootstep(surface = 'asphalt', running = false, worldPos = null) {
    if (!this.ctx || this.stepVolMult <= 0.01) return;
    const nowMs = performance.now();
    // Limitador de concorrência WebAudio: evita acúmulo de nós ao caminhar/correr em multiplayer
    if (this.activeFootsteps >= 4 || (worldPos && nowMs - this.lastFootstepAt < 65)) return;
    this.lastFootstepAt = nowMs;
    this.activeFootsteps++;
    let dest = this._outDest('steps');
    let now = this.ctx.currentTime;
    let spatialMult = 1.0;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 3.5, maxDist: 26, rolloff: 1.8 }, 'steps');
      if (!bus) { this.activeFootsteps = Math.max(0, this.activeFootsteps - 1); return; }
      dest = bus.input;
      now = bus.startAt;
      spatialMult = 0.85;
    }
    const vol = (running ? 0.055 : 0.028) * this.stepVolMult * spatialMult;
    const osc = this.ctx.createOscillator(), og = this.ctx.createGain();
    osc.type = 'sine';
    const f = surface === 'wood' ? 92 : (surface === 'grass' ? 64 : (surface === 'metal' ? 115 : 78));
    osc.frequency.setValueAtTime(f * (0.93 + Math.random() * 0.14), now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.055);
    og.gain.setValueAtTime(0.0001, now);
    og.gain.linearRampToValueAtTime(vol, now + 0.008);
    og.gain.exponentialRampToValueAtTime(0.0004, now + 0.06);
    osc.connect(og).connect(dest);
    osc.onended = () => { this.activeFootsteps = Math.max(0, this.activeFootsteps - 1); };
    osc.start(now); osc.stop(now + 0.065);

    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.value = surface === 'grass' ? 340 : 240;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(vol * 0.38, now + 0.01);
    ng.gain.exponentialRampToValueAtTime(0.0004, now + 0.052);
    src.connect(lp).connect(ng).connect(dest);
    src.start(now); src.stop(now + 0.058);
  }

  playReloadStage(stage = 'mag_out') {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const dest = this._outDest('weapons');
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    if (stage === 'mag_out') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.055);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(g).connect(dest);
      osc.start(now); osc.stop(now + 0.065);
    } else if (stage === 'mag_in') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.045);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(g).connect(dest);
      osc.start(now); osc.stop(now + 0.06);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(780, now);
      osc.frequency.exponentialRampToValueAtTime(1420, now + 0.05);
      g.gain.setValueAtTime(0.075, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(g).connect(dest);
      osc.start(now); osc.stop(now + 0.075);
    }
  }

  playKnifeSwing(worldPos = null, weaponId = 'combat_knife') {
    if (!this.ctx) return;
    let dest = this._outDest('weapons');
    let now = this.ctx.currentTime;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 3, maxDist: 22, rolloff: 1.8 }, 'weapons');
      if (!bus) return;
      dest = bus.input;
      now = bus.startAt;
    }
    const isKatana = weaponId === 'tactical_katana' || weaponId === 'katana';
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isKatana ? 920 : 1650, now);
    bp.frequency.exponentialRampToValueAtTime(isKatana ? 290 : 560, now + (isKatana ? 0.16 : 0.095));
    bp.Q.value = isKatana ? 1.35 : 2.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(isKatana ? 0.28 : 0.20, now + (isKatana ? 0.032 : 0.018));
    g.gain.exponentialRampToValueAtTime(0.001, now + (isKatana ? 0.17 : 0.105));
    src.connect(bp).connect(g).connect(dest);
    src.start(now); src.stop(now + (isKatana ? 0.18 : 0.115));

    if (isKatana) {
      // Ressonância metálica sutil de lâmina longa cortando o ar (Katana T10)
      const ring = this.ctx.createOscillator(), rg = this.ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(2680, now);
      ring.frequency.exponentialRampToValueAtTime(1920, now + 0.14);
      rg.gain.setValueAtTime(0.055, now);
      rg.gain.exponentialRampToValueAtTime(0.0008, now + 0.15);
      ring.connect(rg).connect(dest);
      ring.start(now); ring.stop(now + 0.16);
    }
  }

  // Estalo supersônico de projétil passando perto do jogador (direcional 3D!)
  playBulletWhiz(passPos, intensity = 1.0) {
    if (!this.ctx || !passPos) return;
    const bus = this._createSpatialBus(passPos, { refDist: 2.5, maxDist: 16, rolloff: 1.6 }, 'weapons', { label: 'Projétil próximo', danger: true });
    if (!bus) return;
    const now = bus.startAt;
    const dest = bus.input;

    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.setValueAtTime(4200, now);
    bp.frequency.exponentialRampToValueAtTime(980, now + 0.075);
    bp.Q.value = 2.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    src.connect(bp).connect(g).connect(dest);
    src.start(now); src.stop(now + 0.09);
  }

  // Disparo 3D Espacial Completo com Síntese Individual por Arma e Calibre!
  playGunshot(profile = 'assault_rifle', indoors = false, suppressed = false, distScale = 1.0, worldPos = null, endPos = null) {
    if (!this.ctx) return;

    // Normaliza aliases legados de rede/testes para o ID exato da arma
    const weaponSoundId = {
      rifle: 'assault_rifle',
      ak: 'ak_rifle',
      pistol: 'tactical_pistol',
      deagle: 'revolver_magnum',
      smg: 'compact_smg',
      lmg: 'heavy_lmg',
      dmr: 'dmr_m110',
      shotgun: 'combat_shotgun',
      sniper: 'sniper_rifle',
      antimaterial: 'heavy_sniper',
      launcher: 'rocket_launcher',
      grenade: 'frag_grenade',
      plasma: 'plasma_rifle',
      crossbow: 'tactical_crossbow'
    }[profile] || profile;

    let dest = this._outDest('weapons');
    let now = this.ctx.currentTime;
    let volScale = distScale;
    let distMeters = 0;

    // Alcance auditivo realista e independente por arma e calibre (mesmo silenciado, calibres supersônicos viajam mais longe que 9mm subsônico!)
    const baseAudibleRange = {
      tactical_crossbow: 42,
      frag_grenade: 35,
      compact_smg: 135,
      tactical_pistol: 265,
      plasma_rifle: 340,
      combat_shotgun: 385,
      double_barrel: 415,
      assault_rifle: 435,
      revolver_magnum: 445,
      ak_rifle: 465,
      mdr_rifle: 495,
      heavy_lmg: 520,
      dmr_m110: 540,
      sniper_rifle: 610,
      rocket_launcher: 630,
      heavy_sniper: 760
    }[weaponSoundId] || 435;

    const supRange = (weaponSoundId === 'tactical_pistol' || weaponSoundId === 'compact_smg') ? 95 :
      (weaponSoundId === 'heavy_sniper' ? 220 : (weaponSoundId === 'sniper_rifle' || weaponSoundId === 'dmr_m110' ? 175 : 145));

    if (worldPos) {
      const loudRange = suppressed ? supRange : baseAudibleRange;
      const bus = this._createSpatialBus(worldPos, {
        refDist: suppressed ? 7 : (weaponSoundId === 'heavy_sniper' ? 22 : (weaponSoundId === 'sniper_rifle' ? 18 : 15)),
        maxDist: loudRange,
        rolloff: suppressed ? 1.85 : (weaponSoundId === 'heavy_sniper' ? 0.96 : 1.12),
        maxLowpass: 16500,
        minLowpass: suppressed ? 620 : 860,
        useSpeedOfSound: true
      }, 'weapons', { label: suppressed ? 'Tiro silenciado' : 'Disparo', danger: !suppressed });
      if (!bus) return;
      dest = bus.input;
      now = bus.startAt;
      volScale = 1.0;
      distMeters = bus.spatial.dist;
      this.lastSpatialDiag = { type: 'gunshot', profile: weaponSoundId, suppressed: !!suppressed, ...bus.spatial };

      if (endPos && !suppressed && weaponSoundId !== 'tactical_crossbow' && weaponSoundId !== 'frag_grenade' && distMeters > 10) {
        const ax = worldPos.x, ay = worldPos.y, az = worldPos.z;
        const bx = endPos.x, by = endPos.y, bz = endPos.z;
        const abx = bx - ax, aby = by - ay, abz = bz - az;
        const len2 = abx * abx + aby * aby + abz * abz;
        if (len2 > 4) {
          const lp = this.listenerPos;
          const t = Math.max(0, Math.min(1, ((lp.x - ax) * abx + (lp.y - ay) * aby + (lp.z - az) * abz) / len2));
          const cx = ax + abx * t, cy = ay + aby * t, cz = az + abz * t;
          const passDist = Math.hypot(lp.x - cx, lp.y - cy, lp.z - cz);
          if (passDist < 12.5 && t > 0.05) {
            this.playBulletWhiz({ x: cx, y: cy, z: cz }, Math.max(0.25, 1 - passDist / 12.5));
          }
        }
      }
    } else if (volScale <= 0.01) {
      return;
    }

    if (weaponSoundId === 'plasma_rifle') {
      const osc = this.ctx.createOscillator(), og = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1480, now);
      osc.frequency.exponentialRampToValueAtTime(145, now + 0.16);
      og.gain.setValueAtTime(0.38 * volScale, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.connect(og).connect(dest);
      osc.start(now); osc.stop(now + 0.18);

      const sub = this.ctx.createOscillator(), sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(320, now);
      sub.frequency.exponentialRampToValueAtTime(44, now + 0.15);
      sg.gain.setValueAtTime(0.32 * volScale, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      sub.connect(sg).connect(dest);
      sub.start(now); sub.stop(now + 0.17);

      const hiss = this.ctx.createBufferSource(); hiss.buffer = this.noise;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 4600; hp.Q.value = 2.4;
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.20 * volScale, now);
      hg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      hiss.connect(hp).connect(hg).connect(dest);
      hiss.start(now); hiss.stop(now + 0.10);
      return;
    }

    if (weaponSoundId === 'tactical_crossbow') {
      // Vibração tensa de lâminas de fibra de carbono + clique seco do gatilho + corte de ar do virote
      const osc = this.ctx.createOscillator(), og = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(198, now);
      osc.frequency.exponentialRampToValueAtTime(64, now + 0.13);
      og.gain.setValueAtTime(0.28 * volScale, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(og).connect(dest);
      osc.start(now); osc.stop(now + 0.15);

      const wh = this.ctx.createBufferSource(); wh.buffer = this.noise;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(2400, now); bp.frequency.exponentialRampToValueAtTime(900, now + 0.075); bp.Q.value = 2.2;
      const wg = this.ctx.createGain(); wg.gain.setValueAtTime(0.16 * volScale, now); wg.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      wh.connect(bp).connect(wg).connect(dest);
      wh.start(now); wh.stop(now + 0.085);
      if (!worldPos) this.playClick(2950, 0.14 * volScale, 0.005, null, 'weapons');
      return;
    }

    if (weaponSoundId === 'rocket_launcher') {
      const osc = this.ctx.createOscillator(), og = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(22, now + 0.38);
      og.gain.setValueAtTime(0.82 * volScale, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.40);
      osc.connect(og).connect(dest);
      osc.start(now); osc.stop(now + 0.42);

      const whoosh = this.ctx.createBufferSource(); whoosh.buffer = this.noise;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(880, now);
      bp.frequency.exponentialRampToValueAtTime(230, now + 0.52);
      bp.Q.value = 0.85;
      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.72 * volScale, now);
      wg.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      whoosh.connect(bp).connect(wg).connect(dest);
      whoosh.start(now); whoosh.stop(now + 0.56);
      return;
    }

    if (weaponSoundId === 'frag_grenade') {
      this.playKnifeSwing(worldPos, 'combat_knife');
      return;
    }

    // Disparo Suprimido Diferenciado por Calibre e Arma (VX-9 9mm integrada != P9-K 9mm != 5.56 != .308 != .50 BMG!)
    if (suppressed) {
      const supCfg = {
        compact_smg:     { f0: 1550, f1: 480, dur: 0.048, q: 1.9, gain: 0.28, thumpHz: 185, thumpG: 0.14, clickHz: 2750 },
        tactical_pistol: { f0: 1850, f1: 520, dur: 0.056, q: 1.7, gain: 0.30, thumpHz: 165, thumpG: 0.16, clickHz: 3400 },
        assault_rifle:   { f0: 2550, f1: 680, dur: 0.072, q: 1.4, gain: 0.36, thumpHz: 140, thumpG: 0.22, clickHz: 2900 },
        ak_rifle:        { f0: 2100, f1: 540, dur: 0.082, q: 1.3, gain: 0.40, thumpHz: 118, thumpG: 0.28, clickHz: 2250 },
        mdr_rifle:       { f0: 2300, f1: 590, dur: 0.085, q: 1.3, gain: 0.42, thumpHz: 110, thumpG: 0.30, clickHz: 2450 },
        heavy_lmg:       { f0: 2150, f1: 560, dur: 0.088, q: 1.2, gain: 0.44, thumpHz: 105, thumpG: 0.32, clickHz: 3900 },
        dmr_m110:        { f0: 2850, f1: 720, dur: 0.095, q: 1.5, gain: 0.46, thumpHz: 102, thumpG: 0.34, clickHz: 2650 },
        sniper_rifle:    { f0: 3100, f1: 760, dur: 0.115, q: 1.5, gain: 0.50, thumpHz: 88,  thumpG: 0.38, clickHz: 2100 },
        heavy_sniper:    { f0: 2450, f1: 420, dur: 0.165, q: 1.0, gain: 0.64, thumpHz: 62,  thumpG: 0.58, clickHz: 1850 }
      }[weaponSoundId] || { f0: 2100, f1: 560, dur: 0.070, q: 1.5, gain: 0.34, thumpHz: 135, thumpG: 0.20, clickHz: 2900 };

      const src = this.ctx.createBufferSource(); src.buffer = this.noise;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(supCfg.f0, now);
      bp.frequency.exponentialRampToValueAtTime(supCfg.f1, now + supCfg.dur);
      bp.Q.value = supCfg.q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(supCfg.gain * volScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + supCfg.dur + 0.008);
      src.connect(bp).connect(g).connect(dest);
      src.start(now); src.stop(now + supCfg.dur + 0.015);

      const th = this.ctx.createOscillator(), tg = this.ctx.createGain();
      th.type = 'triangle';
      th.frequency.setValueAtTime(supCfg.thumpHz, now);
      th.frequency.exponentialRampToValueAtTime(34, now + supCfg.dur * 0.9);
      tg.gain.setValueAtTime(supCfg.thumpG * volScale, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + supCfg.dur);
      th.connect(tg).connect(dest);
      th.start(now); th.stop(now + supCfg.dur + 0.01);

      if (!worldPos) this.playClick(supCfg.clickHz, 0.13 * volScale, 0.012, null, 'weapons');
      return;
    }

    // Motor de Síntese Física PCM Individual por Arma e Calibre (11 armas de fogo com assinatura própria!)
    if (!this._weaponBuffers) this._weaponBuffers = new Map();
    const bufKey = `${weaponSoundId}:${indoors ? 'in' : 'out'}`;
    if (!this._weaponBuffers.has(bufKey)) {
      const sr = this.ctx.sampleRate || 44100;
      const WEAPON_ACOUSTIC_SPECS = {
        // 1. P9-K (9x19mm Pistola): POP estalado curto de cano de 4.5", agudo e seco, slide metálico rápido aos 28ms
        tactical_pistol: { len: 0.32, punchF0: 375, punchF1: 96,  punchT: 0.026, punchAmt: 0.56, crackHz: 2950, crackT: 0.014, crackAmt: 0.82, bodyHz: 1380, bodyT: 0.045, bodyAmt: 0.46, drive: 1.85, mechAt: 0.028, mechHz: 4150, mechAmt: 0.32, tailT: 0.14, tailHz: 1550, tailAmt: 0.14, subAmt: 0.0 },
        // 2. VX-9 (9x19mm SMG caso não suprimida): rajada seca, metálica e comprimida
        compact_smg:     { len: 0.28, punchF0: 345, punchF1: 92,  punchT: 0.022, punchAmt: 0.44, crackHz: 2450, crackT: 0.013, crackAmt: 0.68, bodyHz: 1480, bodyT: 0.038, bodyAmt: 0.50, drive: 1.65, mechAt: 0.019, mechHz: 3450, mechAmt: 0.36, tailT: 0.12, tailHz: 1350, tailAmt: 0.12, subAmt: 0.0 },
        // 3. MAG-44 (.44 Magnum Revólver): explosão quente de folga do tambor + harmônico cantante de aço (1240Hz)
        revolver_magnum: { len: 0.88, punchF0: 158, punchF1: 38,  punchT: 0.096, punchAmt: 0.98, crackHz: 1720, crackT: 0.034, crackAmt: 0.86, bodyHz: 640,  bodyT: 0.135, bodyAmt: 0.78, drive: 3.05, mechAt: 0.048, mechHz: 1520, mechAmt: 0.24, ringHz: 1240, ringAmt: 0.13, tailT: 0.58, tailHz: 900, tailAmt: 0.35, subAmt: 0.40 },
        // 4. SG-12 (12G Escopeta Pump): pancada grossa e seca tática de 18.5", sopro denso de chumbo
        combat_shotgun:  { len: 0.95, punchF0: 98,  punchF1: 24,  punchT: 0.135, punchAmt: 1.12, crackHz: 840,  crackT: 0.048, crackAmt: 0.74, bodyHz: 460,  bodyT: 0.165, bodyAmt: 1.02, drive: 3.45, mechAt: 0.0,   mechHz: 1200, mechAmt: 0.0,  tailT: 0.68, tailHz: 710,  tailAmt: 0.38, subAmt: 0.62 },
        // 5. DB-68 (12G Escopeta Cano Duplo): BOOOOM mais profundo, cavernoso e ressonante de dois canos longos paralelos
        double_barrel:   { len: 1.12, punchF0: 80,  punchF1: 19,  punchT: 0.175, punchAmt: 1.24, crackHz: 690,  crackT: 0.062, crackAmt: 0.80, bodyHz: 340,  bodyT: 0.210, bodyAmt: 1.14, drive: 3.85, ringHz: 510,   ringAmt: 0.14, tailT: 0.84, tailHz: 610,  tailAmt: 0.46, subAmt: 0.78 },
        // 6. M41-T (5.56x45mm NATO): chicote supersônico agudo (3800Hz) + mola sutil do buffer tube AR-15 (910Hz)
        assault_rifle:   { len: 0.66, punchF0: 235, punchF1: 60,  punchT: 0.048, punchAmt: 0.70, crackHz: 3820, crackT: 0.014, crackAmt: 1.00, bodyHz: 1460, bodyT: 0.066, bodyAmt: 0.58, drive: 2.25, mechAt: 0.034, mechHz: 2850, mechAmt: 0.22, ringHz: 910,  ringAmt: 0.08, tailT: 0.42, tailHz: 1280, tailAmt: 0.25, subAmt: 0.14 },
        // 7. AK-74M (Bloco Leste): latido agressivo saturado + inconfundível duplo CLACK metálico da tampa/ferrolho AK
        ak_rifle:        { len: 0.82, punchF0: 142, punchF1: 35,  punchT: 0.080, punchAmt: 0.90, crackHz: 2180, crackT: 0.023, crackAmt: 0.84, bodyHz: 840,  bodyT: 0.105, bodyAmt: 0.80, drive: 3.45, mechAt: 0.034, mechHz: 2220, mechAmt: 0.46, mech2At: 0.064, tailT: 0.56, tailHz: 960, tailAmt: 0.32, subAmt: 0.30 },
        // 8. MDR-X (7.62x51mm NATO Bullpup): câmara colada ao rosto — soco grave-seco pesado + chicote .308 + ejeção frontal em polímero
        mdr_rifle:       { len: 0.90, punchF0: 118, punchF1: 28,  punchT: 0.095, punchAmt: 0.96, crackHz: 2860, crackT: 0.020, crackAmt: 0.92, bodyHz: 680,  bodyT: 0.115, bodyAmt: 0.84, drive: 3.15, mechAt: 0.040, mechHz: 1580, mechAmt: 0.34, tailT: 0.66, tailHz: 920,  tailAmt: 0.35, subAmt: 0.42 },
        // 9. MG-240 (7.62x51mm LMG de Fita): batida densa de cano pesado + tilintar metálico agudo dos elos da fita (4800Hz)
        heavy_lmg:       { len: 0.92, punchF0: 112, punchF1: 26,  punchT: 0.096, punchAmt: 0.95, crackHz: 1980, crackT: 0.025, crackAmt: 0.80, bodyHz: 610,  bodyT: 0.122, bodyAmt: 0.86, drive: 3.20, mechAt: 0.024, mechHz: 4850, mechAmt: 0.42, mech2At: 0.050, tailT: 0.70, tailHz: 860, tailAmt: 0.36, subAmt: 0.40 },
        // 10. M110-K (7.62x51mm .308 DMR Semi-Auto): estalo cirúrgico focado de alta pressão + ciclo limpo de gás
        dmr_m110:        { len: 1.08, punchF0: 128, punchF1: 29,  punchT: 0.102, punchAmt: 0.96, crackHz: 3380, crackT: 0.021, crackAmt: 1.08, bodyHz: 980,  bodyT: 0.096, bodyAmt: 0.68, drive: 2.90, mechAt: 0.044, mechHz: 2680, mechAmt: 0.26, tailT: 0.86, tailHz: 1120, tailAmt: 0.38, subAmt: 0.36, echoSlap: 0.11 },
        // 11. SR-76 (.308 Win Bolt-Action): 100% do gás na boca do cano longo — chicote supersônico cristalino + eco longo de vale
        sniper_rifle:    { len: 1.60, punchF0: 94,  punchF1: 21,  punchT: 0.148, punchAmt: 1.12, crackHz: 3920, crackT: 0.028, crackAmt: 1.22, bodyHz: 860,  bodyT: 0.132, bodyAmt: 0.78, drive: 3.35, mechAt: 0.0,   mechHz: 2000, mechAmt: 0.0,  tailT: 1.36, tailHz: 1040, tailAmt: 0.50, subAmt: 0.56, echoSlap: 0.145 },
        // 12. Barrett M82 (.50 BMG Antimaterial): CANHÃO SÍSMICO — dupla onda de choque do freio de boca + sub-grave 38Hz + trovão de 2.15s
        heavy_sniper:    { len: 2.25, punchF0: 62,  punchF1: 15,  punchT: 0.310, punchAmt: 1.50, crackHz: 2350, crackT: 0.044, crackAmt: 1.28, bodyHz: 340,  bodyT: 0.295, bodyAmt: 1.26, drive: 4.75, brakeSlapAt: 0.021, tailT: 2.02, tailHz: 610, tailAmt: 0.68, subAmt: 1.18, echoSlap: 0.195 }
      };
      const spec = WEAPON_ACOUSTIC_SPECS[weaponSoundId] || WEAPON_ACOUSTIC_SPECS.assault_rifle;

      const totalSamples = Math.floor(sr * spec.len);
      const buf = this.ctx.createBuffer(1, totalSamples, sr);
      const out = buf.getChannelData(0);

      let phasePunch = 0, phaseSub = 0, phaseRing = 0;
      let lpCrack = 0, bpCrack = 0, lpBody = 0, lpTail = 0;
      let rng = 2166136261 >>> 0;
      for (let ci = 0; ci < weaponSoundId.length; ci++) {
        rng = Math.imul(rng ^ weaponSoundId.charCodeAt(ci), 16777619) >>> 0;
      }
      const rand = () => {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        return (rng / 2147483648) - 1.0;
      };

      const crackAlpha = Math.min(0.90, (2 * Math.PI * spec.crackHz) / sr);
      const bodyAlpha = Math.min(0.76, (2 * Math.PI * spec.bodyHz) / sr);
      const tailBaseHz = indoors ? spec.tailHz * 1.35 : spec.tailHz;
      const tailDur = indoors ? spec.tailT * 0.62 : spec.tailT;

      for (let i = 0; i < totalSamples; i++) {
        const t = i / sr;
        const n = rand();

        let sample = 0;
        if (t < spec.punchT * 3.2) {
          const pf = spec.punchF1 + (spec.punchF0 - spec.punchF1) * Math.exp(-t / (spec.punchT * 0.38));
          phasePunch += (2 * Math.PI * pf) / sr;
          sample += Math.sin(phasePunch) * Math.exp(-t / (spec.punchT * 0.52)) * spec.punchAmt;
        }

        if (spec.subAmt > 0 && t < 0.60) {
          const sf = (weaponSoundId === 'heavy_sniper' ? 42 : 58) * Math.exp(-t * 1.85);
          phaseSub += (2 * Math.PI * Math.max(20, sf)) / sr;
          sample += Math.sin(phaseSub) * Math.exp(-t / (weaponSoundId === 'heavy_sniper' ? 0.26 : 0.12)) * spec.subAmt;
        }

        lpCrack += crackAlpha * (n - lpCrack);
        bpCrack += crackAlpha * 0.55 * ((n - lpCrack) - bpCrack);
        if (t < spec.crackT * 4.5) {
          sample += (n - bpCrack) * Math.exp(-t / spec.crackT) * spec.crackAmt;
        }

        lpBody += bodyAlpha * (n - lpBody);
        if (t < spec.bodyT * 4.0) {
          sample += lpBody * Math.exp(-t / spec.bodyT) * spec.bodyAmt;
        }

        if (spec.brakeSlapAt && t >= spec.brakeSlapAt && t < spec.brakeSlapAt + 0.18) {
          const bt = t - spec.brakeSlapAt;
          sample += (lpBody * 1.20 + Math.sin(bt * 2 * Math.PI * 64) * 0.90) * Math.exp(-bt / 0.042) * 1.12;
        }

        if (spec.mechAmt > 0 && t >= spec.mechAt && t < spec.mechAt + 0.048) {
          const mt = t - spec.mechAt;
          sample += Math.sin(2 * Math.PI * spec.mechHz * mt + n * 0.85) * Math.exp(-mt / 0.0085) * spec.mechAmt;
        }
        if (spec.mech2At && t >= spec.mech2At && t < spec.mech2At + 0.048) {
          const mt2 = t - spec.mech2At;
          sample += Math.sin(2 * Math.PI * (spec.mechHz * 0.84) * mt2 + n * 0.75) * Math.exp(-mt2 / 0.009) * (spec.mechAmt * 0.86);
        }
        if (spec.ringHz && t < 0.24) {
          phaseRing += (2 * Math.PI * spec.ringHz) / sr;
          sample += Math.sin(phaseRing) * Math.exp(-t / 0.072) * (spec.ringAmt || 0.09);
        }

        sample = Math.tanh(sample * spec.drive) * 0.82;

        const dynTailAlpha = Math.min(0.65, (2 * Math.PI * Math.max(135, tailBaseHz * Math.exp(-t / (tailDur * 0.75)))) / sr);
        lpTail += dynTailAlpha * (n - lpTail);
        if (t > 0.008) {
          sample += lpTail * Math.exp(-(t - 0.008) / (tailDur * 0.42)) * spec.tailAmt;
        }
        if (spec.echoSlap && !indoors && t >= spec.echoSlap) {
          const et = t - spec.echoSlap;
          sample += lpTail * Math.exp(-et / (tailDur * 0.56)) * (spec.tailAmt * 0.60);
        }

        const rem = (totalSamples - i) / (sr * 0.015);
        out[i] = Math.max(-0.98, Math.min(0.98, sample * Math.min(1, rem)));
      }
      this._weaponBuffers.set(bufKey, buf);
    }

    const masterGainByWeapon = {
      tactical_pistol: 0.54,
      compact_smg: 0.48,
      assault_rifle: 0.74,
      ak_rifle: 0.84,
      mdr_rifle: 0.88,
      heavy_lmg: 0.90,
      revolver_magnum: 0.92,
      dmr_m110: 0.94,
      combat_shotgun: 1.00,
      double_barrel: 1.10,
      sniper_rifle: 1.16,
      heavy_sniper: 1.42
    }[weaponSoundId] || 0.76;

    const farFactor = Math.min(1, distMeters / 250);
    const shotSrc = this.ctx.createBufferSource();
    shotSrc.buffer = this._weaponBuffers.get(bufKey);
    shotSrc.playbackRate.value = 0.986 + Math.random() * 0.028;

    const distFilter = this.ctx.createBiquadFilter();
    distFilter.type = 'lowpass';
    distFilter.frequency.value = Math.max(480, 18500 - farFactor * 16000);

    const gNode = this.ctx.createGain();
    gNode.gain.setValueAtTime(masterGainByWeapon * volScale, now);

    shotSrc.connect(distFilter).connect(gNode).connect(dest);
    shotSrc.start(now);
  }

  // Vozes 3D realistas de Zumbis (duplo formante vocal gutural: idle, alert, chase, attack, hurt, death!)
  playZombieVocal(type = 'idle', worldPos = null, pitchVar = 1.0) {
    if (!this.ctx || !worldPos) return;
    const nowMs = performance.now();
    const isUrgent = (type === 'attack' || type === 'hurt' || type === 'death' || type === 'alert');
    if (this.activeZombieVocals >= (isUrgent ? 6 : 4)) return;
    if (!isUrgent && (nowMs - this.lastZombieVocalAt) < 260) return;

    const maxD = type === 'alert' || type === 'death' ? 54 : (type === 'attack' || type === 'chase' ? 42 : 34);
    const subMeta = (type === 'alert' || type === 'attack')
      ? { label: type === 'attack' ? 'Ataque de zumbi' : 'Zumbi alertado', danger: true }
      : (type === 'chase' ? { label: 'Rosnado de zumbi', danger: false } : null);
    const bus = this._createSpatialBus(worldPos, { refDist: 5.5, maxDist: maxD, rolloff: 1.55, maxLowpass: 9500, minLowpass: 620 }, 'zombies', subMeta);
    if (!bus) return;

    this.activeZombieVocals++;
    this.lastZombieVocalAt = nowMs;
    this.lastSpatialDiag = { type: 'zombie_' + type, ...bus.spatial };

    const now = bus.startAt;
    const dest = bus.input;
    const pv = Math.max(0.75, Math.min(1.32, pitchVar || 1.0));

    const presets = {
      idle:   { f0: 84,  f1: 62,  dur: 0.72, fm1: 380, fm2: 960,  vol: 0.24, rasp: 0.35 },
      alert:  { f0: 148, f1: 92,  dur: 0.64, fm1: 540, fm2: 1420, vol: 0.42, rasp: 0.58 },
      chase:  { f0: 112, f1: 82,  dur: 0.44, fm1: 460, fm2: 1180, vol: 0.32, rasp: 0.48 },
      attack: { f0: 175, f1: 74,  dur: 0.32, fm1: 620, fm2: 1650, vol: 0.50, rasp: 0.70 },
      hurt:   { f0: 132, f1: 68,  dur: 0.26, fm1: 480, fm2: 1220, vol: 0.38, rasp: 0.55 },
      death:  { f0: 116, f1: 44,  dur: 0.88, fm1: 360, fm2: 880,  vol: 0.44, rasp: 0.52 }
    };
    const cfg = presets[type] || presets.idle;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(cfg.f0 * pv, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, cfg.f1 * pv), now + cfg.dur);

    const vib = this.ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.value = 19 + Math.random() * 14;
    const vibG = this.ctx.createGain();
    vibG.gain.value = 11 * pv;
    vib.connect(vibG).connect(osc.frequency);

    const breath = this.ctx.createBufferSource();
    breath.buffer = this.noise;
    const breathG = this.ctx.createGain();
    breathG.gain.value = cfg.rasp;

    const mix = this.ctx.createGain();
    mix.gain.setValueAtTime(0.001, now);
    mix.gain.linearRampToValueAtTime(cfg.vol, now + Math.min(0.09, cfg.dur * 0.22));
    mix.gain.exponentialRampToValueAtTime(0.001, now + cfg.dur);

    const f1 = this.ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = cfg.fm1 * pv; f1.Q.value = 3.2;
    const f2 = this.ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = cfg.fm2 * pv; f2.Q.value = 4.0;

    osc.connect(mix);
    breath.connect(breathG).connect(mix);
    mix.connect(f1).connect(dest);
    mix.connect(f2).connect(dest);

    osc.start(now); vib.start(now); breath.start(now);
    const stopAt = now + cfg.dur + 0.04;
    osc.stop(stopAt); vib.stop(stopAt); breath.stop(stopAt);
    osc.onended = () => { this.activeZombieVocals = Math.max(0, this.activeZombieVocals - 1); };
  }

  playExplosion(distScale = 1.0, worldPos = null) {
    if (!this.ctx) return;
    let dest = this._outDest('weapons');
    let now = this.ctx.currentTime;
    let volScale = distScale;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 22, maxDist: 480, rolloff: 1.05, useSpeedOfSound: true }, 'weapons', { label: 'EXPLOSÃO', danger: true });
      if (!bus) return;
      dest = bus.input;
      now = bus.startAt;
      volScale = 1.0;
      this.lastSpatialDiag = { type: 'explosion', ...bus.spatial };
    } else if (volScale <= 0.01) {
      return;
    }

    const osc = this.ctx.createOscillator(), og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(18, now + 0.85);
    og.gain.setValueAtTime(0.95 * volScale, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    osc.connect(og).connect(dest);
    osc.start(now); osc.stop(now + 0.92);

    const boom = this.ctx.createBufferSource(); boom.buffer = this.noise;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(920, now);
    lp.frequency.exponentialRampToValueAtTime(95, now + 1.35);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.98 * volScale, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
    boom.connect(lp).connect(bg).connect(dest);
    boom.start(now); boom.stop(now + 1.45);
  }

  playCarHorn(isMoto = false, worldPos = null) {
    if (!this.ctx) return;
    let dest = this._outDest('vehicles');
    let now = this.ctx.currentTime;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 10, maxDist: 130, rolloff: 1.35 }, 'vehicles', { label: isMoto ? 'Buzina de moto' : 'Buzina de carro' });
      if (!bus) return;
      dest = bus.input;
      now = bus.startAt;
    }
    const freqs = isMoto ? [490, 615] : [340, 425];
    freqs.forEach((freq) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = freq;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = isMoto ? 1650 : 1100;
      g.gain.setValueAtTime(isMoto ? 0.10 : 0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isMoto ? 0.26 : 0.36));
      o.connect(lp).connect(g).connect(dest);
      o.start(now); o.stop(now + (isMoto ? 0.28 : 0.38));
    });
  }

  playCrashImpact(vol = 0.4, worldPos = null) {
    if (!this.ctx) return;
    let dest = this._outDest('vehicles');
    let now = this.ctx.currentTime;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 8, maxDist: 75, rolloff: 1.5 }, 'vehicles', { label: 'Colisão de veículo', danger: true });
      if (!bus) return;
      dest = bus.input;
      now = bus.startAt;
    }
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 540;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.85, vol), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(lp).connect(g).connect(dest);
    src.start(now); src.stop(now + 0.26);

    const thud = this.ctx.createOscillator(), tg = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(110, now);
    thud.frequency.exponentialRampToValueAtTime(28, now + 0.18);
    tg.gain.setValueAtTime(Math.min(0.6, vol * 0.75), now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    thud.connect(tg).connect(dest);
    thud.start(now); thud.stop(now + 0.22);
  }

  playClick(freq = 2400, vol = 0.16, delay = 0, worldPos = null, busName = 'ui') {
    if (!this.ctx) return;
    let dest = this._outDest(busName);
    let t = this.ctx.currentTime + delay;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 4, maxDist: 28, rolloff: 1.8 }, busName);
      if (!bus) return;
      dest = bus.input;
      t = bus.startAt + delay;
    }
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 4.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(bp).connect(g).connect(dest);
    src.start(t); src.stop(t + 0.055);
  }

  playFleshHit(headshot = false, worldPos = null) {
    if (!this.ctx) return;
    let dest = this._outDest('weapons');
    let now = this.ctx.currentTime;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 6, maxDist: 36, rolloff: 1.7 }, 'weapons');
      if (!bus) return;
      dest = bus.input;
      now = bus.startAt;
    }
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = headshot ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 340 : 145, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.08);
    g.gain.setValueAtTime(headshot ? 0.30 : 0.20, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g).connect(dest);
    osc.start(now); osc.stop(now + 0.09);
    if (headshot) this.playClick(3400, 0.22, 0.01, worldPos, 'weapons');
  }

  playGlassShatter(worldPos = null) {
    if (!this.ctx) return;
    let dest = this._outDest('ambient');
    let now = this.ctx.currentTime;
    if (worldPos) {
      const bus = this._createSpatialBus(worldPos, { refDist: 6, maxDist: 55, rolloff: 1.5 }, 'ambient', { label: 'Vidro quebrado' });
      if (!bus) return;
      dest = bus.input;
      now = bus.startAt;
    }
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.36, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    src.connect(hp).connect(g).connect(dest);
    src.start(now); src.stop(now + 0.25);
  }

  playDoorToggle(opening = true, worldPos = null) {
    if (!this.ctx) return;
    this.playClick(opening ? 1450 : 980, 0.18, 0, worldPos, 'ambient');
  }
}
