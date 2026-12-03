// Condado de Knox — Catálogo Puro de Configurações, Balanceamento, Presets Gráficos & Clima
// Mantido pelos subagentes: ui-hud-ux & renderer-perf (ver AGENTS.md)

export const CONFIG = {
  SETTINGS_STORAGE_KEY: 'knox.settings.v1',
  SETTINGS_VERSION: 2,
  WORLD: {
    CHUNK_SIZE: 64,
    ACTIVE_RADIUS_DEFAULT: 3,
    RENDER_DISTANCE_MIN: 100,
    RENDER_DISTANCE_MAX: 1000
  },
  AUDIO: {
    SPEED_OF_SOUND: 343,
    MIN_MAX_DIST: 80,
    MAX_MAX_DIST: 500
  },
  UNIFORM_COLORS: [
    { hex: '#4e5a44', name: 'Verde Oliva' },
    { hex: '#3c4a5c', name: 'Azul Tático' },
    { hex: '#7c5b3e', name: 'Areia / Deserto' },
    { hex: '#6e3636', name: 'Bordô' },
    { hex: '#3a3d40', name: 'Preto Urbano' },
    { hex: '#8b7d4b', name: 'Cáqui' }
  ],
  KEYBIND_ACTIONS: [
    { id: 'moveForward', label: 'Andar para Frente' },
    { id: 'moveBack', label: 'Andar para Trás' },
    { id: 'moveLeft', label: 'Mover Esquerda' },
    { id: 'moveRight', label: 'Mover Direita' },
    { id: 'sprint', label: 'Correr / Segurar Fôlego (ADS)' },
    { id: 'crouch', label: 'Agachar / Furtivo' },
    { id: 'prone', label: 'Deitar (Prone)' },
    { id: 'leanLeft', label: 'Inclinar Esquerda (Lean)' },
    { id: 'leanRight', label: 'Inclinar Direita (Lean)' },
    { id: 'jump', label: 'Pular / Freio de Mão' },
    { id: 'interact', label: 'Interagir / Entrar Veículo' },
    { id: 'reload', label: 'Recarregar Arma' },
    { id: 'toggleView', label: 'Alternar Câmera 1P / 3P' },
    { id: 'adsToggle', label: 'Alternar Mira (ADS)' },
    { id: 'flashlight', label: 'Lanterna / Farol' },
    { id: 'inventory', label: 'Inventário / Mochila' },
    { id: 'party', label: 'Time / Grupo (Party)' },
    { id: 'map', label: 'Mapa Tático + GPS' },
    { id: 'shoulder', label: 'Trocar Ombro (3P)' },
    { id: 'horn', label: 'Buzina do Veículo' },
    { id: 'seat', label: 'Trocar Assento no Veículo' }
  ]
};

export const BALANCE = {
  difficulty: {
    casual: {
      label: 'Casual',
      zombieDamageMult: 0.65,
      staminaDrainMult: 0.72,
      hungerMult: 0.65,
      thirstMult: 0.65,
      lootMult: 1.35
    },
    normal: {
      label: 'Normal',
      zombieDamageMult: 1.0,
      staminaDrainMult: 1.0,
      hungerMult: 1.0,
      thirstMult: 1.0,
      lootMult: 1.0
    },
    hardcore: {
      label: 'Hardcore',
      zombieDamageMult: 1.55,
      staminaDrainMult: 1.32,
      hungerMult: 1.45,
      thirstMult: 1.45,
      lootMult: 0.75
    }
  },
  noiseRadius: {
    crouchStep: 4,
    walkStep: 11,
    sprintStep: 24,
    suppressedShot: 32,
    pistolShot: 78,
    rifleShot: 120,
    shotgunShot: 135,
    sniperShot: 165,
    explosion: 220,
    carHorn: 125
  }
};

export const ZOMBIE_TYPES = {
  walker:   { id: 'walker',   label: 'Andarilho',    hp: 95,  speed: 2.35, damage: 16, scale: 1.0,  weight: 42 },
  runner:   { id: 'runner',   label: 'Corredor',     hp: 65,  speed: 4.95, damage: 13, scale: 0.96, weight: 20 },
  jumper:   { id: 'jumper',   label: 'Saltador',     hp: 75,  speed: 4.10, damage: 18, scale: 0.95, weight: 8  },
  brute:    { id: 'brute',    label: 'Brutamontes',  hp: 260, speed: 1.75, damage: 30, scale: 1.28, weight: 7  },
  crawler:  { id: 'crawler',  label: 'Rastejador',   hp: 55,  speed: 1.45, damage: 14, scale: 0.88, weight: 8  },
  screamer: { id: 'screamer', label: 'Gritador',     hp: 70,  speed: 3.10, damage: 12, scale: 0.96, weight: 5  },
  bloater:  { id: 'bloater',  label: 'Inchado',      hp: 150, speed: 1.80, damage: 24, scale: 1.18, weight: 5  },
  armored:  { id: 'armored',  label: 'Blindado',     hp: 190, speed: 2.15, damage: 20, scale: 1.06, weight: 5  }
};

export const DEFAULT_SETTINGS = {
  version: CONFIG.SETTINGS_VERSION,
  audio: {
    master: 0.85,
    music: 0.25,
    weapons: 0.90,
    steps: 0.65,
    zombies: 0.85,
    vehicles: 0.80,
    ambient: 0.60,
    ui: 0.70,
    spatial3d: true,
    maxDist: 440,
    muteOnBlur: true,
    compressor: true,
    reduceBass: false
  },
  graphics: {
    preset: 'medium',
    renderDistance: 220,
    shadows: 'medium',
    shadowDist: 38,
    resolutionScale: 1.0,
    dynRes: true,
    fpsCap: 60,
    fovFirst: 76,
    fovThird: 68,
    fog: 1.0,
    particles: 'medium',
    lod: 'medium',
    maxDynamicLights: 6,
    antialias: true,
    showDebug: false
  },
  controls: {
    sensitivity: 1.0,
    adsSensitivity: 0.65,
    carSensitivity: 1.0,
    invertY: false,
    aimSmoothing: 0.0,
    crouchMode: 'hold',
    aimMode: 'hold',
    sprintMode: 'hold',
    leanMode: 'hold',
    keys: {
      moveForward: 'KeyW',
      moveBack: 'KeyS',
      moveLeft: 'KeyA',
      moveRight: 'KeyD',
      sprint: 'ShiftLeft',
      crouch: 'KeyC',
      prone: 'KeyX',
      leanLeft: 'KeyQ',
      leanRight: 'KeyE',
      jump: 'Space',
      interact: 'KeyF',
      reload: 'KeyR',
      toggleView: 'KeyV',
      adsToggle: 'KeyZ',
      flashlight: 'KeyL',
      inventory: 'Tab',
      party: 'KeyP',
      map: 'KeyM',
      shoulder: 'KeyT',
      horn: 'KeyH',
      seat: 'KeyG'
    }
  },
  gameplay: {
    difficulty: 'normal',
    hud: {
      status: true,
      minimap: true,
      crosshair: true,
      weapon: true
    },
    hudScale: 1.0,
    hudOpacity: 1.0,
    units: 'metric',
    timeFormat: '24h',
    headbob: true,
    headbobIntensity: 1.0
  },
  multiplayer: {
    nick: 'Omni',
    uniformColor: '#4e5a44',
    showNames: 'allies',
    showDist: true,
    showPing: false,
    showNetDebug: false
  },
  access: {
    colorblind: 'off',
    subtitles: false,
    reduceShake: false
  }
};

// Constantes numéricas oficiais do Three.js (BasicShadowMap=0, PCFShadowMap=1) — mantém catálogo 100% puro sem acoplamento ao runtime Three.js
const SHADOW_MAP_BASIC = 0;
const SHADOW_MAP_PCF = 1;

export const GRAPHICS_PRESETS = {
  low: {
    label: 'BAIXO (FPS)',
    shadows: 'off',
    shadowsEnabled: false,
    shadowType: SHADOW_MAP_BASIC,
    shadowMapSize: 512,
    shadowDist: 25,
    shadowHz: 0,
    treeShadows: false,
    pixelRatioCap: 0.85,
    lod: 'low',
    lodDistMult: 0.72,
    particles: 'low',
    maxParticles: 32,
    maxDynamicLights: 3,
    zombieAnimFullDist: 16
  },
  medium: {
    label: 'MÉDIO',
    shadows: 'medium',
    shadowsEnabled: true,
    shadowType: SHADOW_MAP_PCF,
    shadowMapSize: 1024,
    shadowDist: 38,
    shadowHz: 15,
    treeShadows: false,
    pixelRatioCap: 1.15,
    lod: 'medium',
    lodDistMult: 0.90,
    particles: 'medium',
    maxParticles: 64,
    maxDynamicLights: 6,
    zombieAnimFullDist: 24
  },
  high: {
    label: 'ALTO',
    shadows: 'medium',
    shadowsEnabled: true,
    shadowType: SHADOW_MAP_PCF,
    shadowMapSize: 1024,
    shadowDist: 48,
    shadowHz: 20,
    treeShadows: true,
    pixelRatioCap: 1.5,
    lod: 'high',
    lodDistMult: 1.05,
    particles: 'high',
    maxParticles: 96,
    maxDynamicLights: 8,
    zombieAnimFullDist: 30
  },
  ultra: {
    label: 'ULTRA',
    shadows: 'high',
    shadowsEnabled: true,
    shadowType: SHADOW_MAP_PCF,
    shadowMapSize: 2048,
    shadowDist: 64,
    shadowHz: 24,
    treeShadows: true,
    pixelRatioCap: 2.0,
    lod: 'high',
    lodDistMult: 1.25,
    particles: 'high',
    maxParticles: 120,
    maxDynamicLights: 10,
    zombieAnimFullDist: 38
  }
};

export const FP_ARM_PALETTES = {
  swat:          { sleeve: 0x1d293a, cuff: 0x111722, glove: 0x181b20, skin: 0xd2a27c, gloved: true },
  suit:          { sleeve: 0x191d26, cuff: 0xe6e9ef, glove: 0xd4a47e, skin: 0xd4a47e, gloved: false },
  adventurer:    { sleeve: 0x6c5439, cuff: 0x3b2c1d, glove: 0x3a2c22, skin: 0xd09e78, gloved: true },
  casual_hoodie: { sleeve: 0x4b2e66, cuff: 0x2f1c42, glove: 0xd4a580, skin: 0xd4a580, gloved: false },
  casual_2:      { sleeve: 0x7c2d2d, cuff: 0x451a1a, glove: 0xd6a782, skin: 0xd6a782, gloved: false },
  farmer:        { sleeve: 0x2f5a38, cuff: 0x243b2a, glove: 0x5c4632, skin: 0xcf9b74, gloved: true },
  worker:        { sleeve: 0xc2921e, cuff: 0x333942, glove: 0x4a3d2e, skin: 0xd09f7a, gloved: true },
  punk:          { sleeve: 0x212126, cuff: 0x8f244f, glove: 0x19191d, skin: 0xd8ad8c, gloved: true },
  beach:         { sleeve: 0xcf986e, cuff: 0x0e8da4, glove: 0xcf986e, skin: 0xcf986e, gloved: false },
  spacesuit:     { sleeve: 0xd8dce3, cuff: 0xd9661f, glove: 0x434a54, skin: 0xd2a27c, gloved: true },
  king:          { sleeve: 0x7a1c24, cuff: 0xd4a72c, glove: 0x2a1f24, skin: 0xd8ab86, gloved: true }
};

export const DRIVABLE_CAR_STYLES = [
  { label: "KNOX SEDAN '92",   color: 0x6e2c2c, maxHp: 520, maxSpeed: 26.5, accel: 15.0, isMoto: false },
  { label: "CROWN SEDAN '91",  color: 0x2c4257, maxHp: 560, maxSpeed: 27.5, accel: 15.8, isMoto: false },
  { label: "VIATURA SHERIFF",  color: 0x16181a, maxHp: 780, maxSpeed: 31.0, accel: 18.5, police: true, isMoto: false },
  { label: "RANGER 4X4 '90",   color: 0x344835, maxHp: 700, maxSpeed: 25.5, accel: 16.5, isMoto: false },
  { label: "MOTO TRAIL 450",   color: 0xb84622, maxHp: 310, maxSpeed: 33.5, accel: 22.5, isMoto: true, motoStyle: 'trail' },
  { label: "MOTO STREET 600",  color: 0x1f5c8a, maxHp: 330, maxSpeed: 36.0, accel: 24.5, isMoto: true, motoStyle: 'street' }
];

export const SKY_PRESETS = [
  {
    name: 'DIA LIMPO AZUL', clock: '11:30', isNight: false, nightFactor: 0,
    zenith: '#164d94', mid: '#4b8fd1', horizon: '#c8dfef', ground: '#4a5543',
    cloudLight: '#ffffff', cloudShadow: '#8da7c2', cloudCoverage: 0.44, cloudDensity: 0.78,
    sunColor: '#fff8e0', sunGlow: '#ffe5ad', mieStrength: 0.52, starIntensity: 0.0, isMoon: false,
    fogHex: 0xbcd4e4, fogNearMult: 0.62, sun: 0xfff4de, sunI: 1.52, hS: 0x9ec8f0, hG: 0x3b4832, sunOff: [44, 70, 26]
  },
  {
    name: 'MANHÃ DOURADA', clock: '07:15', isNight: false, nightFactor: 0,
    zenith: '#21487a', mid: '#7198be', horizon: '#f3c28a', ground: '#484035',
    cloudLight: '#ffe7be', cloudShadow: '#8f7d84', cloudCoverage: 0.40, cloudDensity: 0.72,
    sunColor: '#ffebc2', sunGlow: '#ffb464', mieStrength: 0.85, starIntensity: 0.0, isMoon: false,
    fogHex: 0xdcc19e, fogNearMult: 0.58, sun: 0xffd59c, sunI: 1.42, hS: 0xc2c8d8, hG: 0x423a2c, sunOff: [64, 30, 24]
  },
  {
    name: 'PÔR DO SOL CARMESIM', clock: '18:05', isNight: false, nightFactor: 0,
    zenith: '#1a1e42', mid: '#84425c', horizon: '#ef864c', ground: '#2e2420',
    cloudLight: '#ffad70', cloudShadow: '#4d2c44', cloudCoverage: 0.48, cloudDensity: 0.82,
    sunColor: '#ffcb80', sunGlow: '#ff6f38', mieStrength: 1.05, starIntensity: 0.14, isMoon: false,
    fogHex: 0xc67c5c, fogNearMult: 0.56, sun: 0xff9b5e, sunI: 1.32, hS: 0xb4747e, hG: 0x352822, sunOff: [-68, 20, -34]
  },
  {
    name: 'CREPÚSCULO ROXO', clock: '19:40', isNight: true, nightFactor: 0.78,
    zenith: '#0c1029', mid: '#322a5a', horizon: '#a65e72', ground: '#1a1922',
    cloudLight: '#c486a8', cloudShadow: '#231b3c', cloudCoverage: 0.36, cloudDensity: 0.65,
    sunColor: '#f4eeff', sunGlow: '#b8a8f0', mieStrength: 0.42, starIntensity: 0.62, isMoon: true,
    fogHex: 0x52405c, fogNearMult: 0.54, sun: 0xc9a8e6, sunI: 0.82, hS: 0x625488, hG: 0x1d1a26, sunOff: [-44, 38, 36]
  },
  {
    name: 'NOITE LUA CHEIA', clock: '23:10', isNight: true, nightFactor: 1.0,
    zenith: '#03060f', mid: '#0b152a', horizon: '#1d2d46', ground: '#090e13',
    cloudLight: '#4e698d', cloudShadow: '#0b1222', cloudCoverage: 0.32, cloudDensity: 0.56,
    sunColor: '#eef5ff', sunGlow: '#8db8f2', mieStrength: 0.36, starIntensity: 1.0, isMoon: true,
    fogHex: 0x172334, fogNearMult: 0.52, sun: 0xa6c4eb, sunI: 0.62, hS: 0x33496b, hG: 0x10161e, sunOff: [36, 54, -40]
  },
  {
    name: 'TEMPESTADE DRAMÁTICA', clock: '15:20', isNight: false, nightFactor: 0,
    zenith: '#232e3b', mid: '#485662', horizon: '#869299', ground: '#2a3029',
    cloudLight: '#c2ccd4', cloudShadow: '#29323b', cloudCoverage: 0.72, cloudDensity: 0.94,
    sunColor: '#e8ece6', sunGlow: '#bcc8d0', mieStrength: 0.25, starIntensity: 0.0, isMoon: false,
    fogHex: 0x7a858c, fogNearMult: 0.52, sun: 0xcbd4dc, sunI: 0.98, hS: 0x8493a0, hG: 0x2c3329, sunOff: [30, 50, 32]
  }
];

export const TOD_KEYFRAMES = [
  { h: 0.0,  z:'#03060f', m:'#0b152a', ho:'#1d2d46', g:'#090e13', cl:'#4e698d', cs:'#0b1222', sc:'#eef5ff', sg:'#8db8f2', fog:0x172334, sun:0xa6c4eb, sunI:0.62, hS:0x33496b, hG:0x10161e, mie:0.36, star:1.0,  cc:0.32, cd:0.56, fogN:0.52 },
  { h: 4.8,  z:'#060a1c', m:'#172040', ho:'#3b3a5c', g:'#12141a', cl:'#6c6e92', cs:'#14172b', sc:'#f2eeff', sg:'#a5a8e6', fog:0x272d44, sun:0x9eb4df, sunI:0.64, hS:0x3e4c73, hG:0x151924, mie:0.42, star:0.82, cc:0.36, cd:0.62, fogN:0.54 },
  { h: 6.0,  z:'#1c3464', m:'#6d6a8e', ho:'#f2a674', g:'#362d26', cl:'#ffd29e', cs:'#6d5466', sc:'#ffdfad', sg:'#ff9452', fog:0xc99374, sun:0xffb878, sunI:1.12, hS:0xa296ae, hG:0x382f26, mie:0.95, star:0.18, cc:0.40, cd:0.70, fogN:0.56 },
  { h: 7.5,  z:'#21487a', m:'#7198be', ho:'#f3c28a', g:'#484035', cl:'#ffe7be', cs:'#8f7d84', sc:'#ffebc2', sg:'#ffb464', fog:0xdcc19e, sun:0xffd59c, sunI:1.42, hS:0xc2c8d8, hG:0x423a2c, mie:0.85, star:0.0,  cc:0.40, cd:0.72, fogN:0.58 },
  { h: 12.0, z:'#164d94', m:'#4b8fd1', ho:'#c8dfef', g:'#4a5543', cl:'#ffffff', cs:'#8da7c2', sc:'#fff8e0', sg:'#ffe5ad', fog:0xbcd4e4, sun:0xfff4de, sunI:1.54, hS:0x9ec8f0, hG:0x3b4832, mie:0.52, star:0.0,  cc:0.44, cd:0.78, fogN:0.62 },
  { h: 16.0, z:'#1b4e8e', m:'#5a91c4', ho:'#dfd8c8', g:'#484f3d', cl:'#fff4e2', cs:'#8c9bb0', sc:'#fff0cf', sg:'#ffd18e', fog:0xc8cfd2, sun:0xffe9c2, sunI:1.48, hS:0xa8c4e0, hG:0x3f4630, mie:0.64, star:0.0,  cc:0.45, cd:0.78, fogN:0.60 },
  { h: 17.9, z:'#1a1e42', m:'#84425c', ho:'#ef864c', g:'#2e2420', cl:'#ffad70', cs:'#4d2c44', sc:'#ffcb80', sg:'#ff6f38', fog:0xc67c5c, sun:0xff9b5e, sunI:1.28, hS:0xb4747e, hG:0x352822, mie:1.05, star:0.15, cc:0.48, cd:0.82, fogN:0.56 },
  { h: 19.6, z:'#0c1029', m:'#322a5a', ho:'#a65e72', g:'#1a1922', cl:'#c486a8', cs:'#231b3c', sc:'#f4eeff', sg:'#b8a8f0', fog:0x52405c, sun:0xc9a8e6, sunI:0.80, hS:0x625488, hG:0x1d1a26, mie:0.42, star:0.65, cc:0.36, cd:0.65, fogN:0.54 },
  { h: 21.8, z:'#03060f', m:'#0b152a', ho:'#1d2d46', g:'#090e13', cl:'#4e698d', cs:'#0b1222', sc:'#eef5ff', sg:'#8db8f2', fog:0x172334, sun:0xa6c4eb, sunI:0.62, hS:0x33496b, hG:0x10161e, mie:0.36, star:1.0,  cc:0.32, cd:0.56, fogN:0.52 },
  { h: 24.0, z:'#03060f', m:'#0b152a', ho:'#1d2d46', g:'#090e13', cl:'#4e698d', cs:'#0b1222', sc:'#eef5ff', sg:'#8db8f2', fog:0x172334, sun:0xa6c4eb, sunI:0.62, hS:0x33496b, hG:0x10161e, mie:0.36, star:1.0,  cc:0.32, cd:0.56, fogN:0.52 }
];

export const MAP_PIN_STYLES = {
  tactical: { color: '#f2b857', label: 'PONTO' },
  loot:     { color: '#6de07a', label: 'LOOT' },
  danger:   { color: '#e8544b', label: 'PERIGO' },
  base:     { color: '#52b8f5', label: 'BASE' }
};
