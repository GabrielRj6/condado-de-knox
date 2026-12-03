// Condado de Knox — Catálogo Puro de Armas 3D PBR, Munições e Attachments
// Mantido pelo subagente: combat-ballistics (ver AGENTS.md)

export const WEAPONS_BASE_URL = '/assets/3d/weapons/';

export const ATTACHMENTS_DB = {
  reddot:      { id:'reddot',      name:'Mira Red Dot Reflex',    slot:'optic',  fov:52, spreadMult:0.75, recoilMult:1.0 },
  holo:        { id:'holo',        name:'Mira Holográfica',       slot:'optic',  fov:50, spreadMult:0.72, recoilMult:1.0 },
  acog4x:      { id:'acog4x',      name:'Luneta ACOG 4x',         slot:'optic',  fov:28, spreadMult:0.35, recoilMult:0.95, overlay:'ACOG 4X // CHEVRON' },
  scope8x:     { id:'scope8x',     name:'Luneta Mil-Dot 8x',      slot:'optic',  fov:15, spreadMult:0.08, recoilMult:1.0,  overlay:'MIL-DOT 8X // SNIPER', farBoost:560 },
  scope12x:    { id:'scope12x',    name:'Luneta Balística 12x',   slot:'optic',  fov:10, spreadMult:0.04, recoilMult:1.0,  overlay:'BALÍSTICA 12X // LONGO ALCANCE', farBoost:720 },
  suppressor:  { id:'suppressor',  name:'Supressor Tático',       slot:'muzzle', spreadMult:0.92, recoilMult:0.88, suppressed:true },
  compensator: { id:'compensator', name:'Compensador de Recuo',   slot:'muzzle', spreadMult:0.95, recoilMult:0.68 },
  muzzlebrake: { id:'muzzlebrake', name:'Freio de Boca Pesado',   slot:'muzzle', spreadMult:0.88, recoilMult:0.58 },
  laser:       { id:'laser',       name:'Mira Laser Tática',      slot:'side',   spreadMult:0.65, recoilMult:0.92, hasLaser:true },
  taclight:    { id:'taclight',    name:'Lanterna Tática (Trilho)',slot:'under', spreadMult:0.94, recoilMult:0.96, hasTacLight:true },
  foregrip:    { id:'foregrip',    name:'Empunhadura Frontal',    slot:'under',  spreadMult:0.80, recoilMult:0.74 },
  bipod:       { id:'bipod',       name:'Bipé Tático (Apoio)',    slot:'under',  spreadMult:0.86, recoilMult:0.84, proneRecoilMult:0.42, crouchRecoilMult:0.68 },
  extmag:      { id:'extmag',      name:'Carregador Estendido',   slot:'under',  magBonus:1.5 }
};

export const AMMO_TYPES = {
  '556':     { id:'556',     name:'Pente 5.56x45mm NATO',      pack:30, color:0x587246 },
  '762':     { id:'762',     name:'Pente 5.45 / 7.62mm',       pack:30, color:0x8c4626 },
  '308':     { id:'308',     name:'Caixa .308 Precision',      pack:10, color:0x4a5e6e },
  '9mm':     { id:'9mm',     name:'Munição 9mm / .44 Magnum',  pack:24, color:0xc6983e },
  '12g':     { id:'12g',     name:'Cartuchos 12 Gauge',        pack:10, color:0xa82e26 },
  'rocket':  { id:'rocket',  name:'Foguete 84mm HEAT',         pack:2,  color:0x607842 },
  'grenade': { id:'grenade', name:'Granadas M67-G',            pack:2,  color:0x4d5f3b },
  'plasma':  { id:'plasma',  name:'Célula de Plasma',          pack:24, color:0x22b8e6 },
  'bolt':    { id:'bolt',    name:'Virotes Carbono 20"',       pack:8,  color:0x8c7b56 }
};

export const DEFAULT_MELEE_WEAPON = 'combat_knife';

export const WEAPON_DEFS = {
  // === 05_scifi_e_melee (Arma inicial corpo-a-corpo no Slot 1) ===
  combat_knife: {
    id:'combat_knife', code:'K-BAR', category:'scifi_melee', categoryLabel:'Corpo a Corpo',
    name:'FACA TÁTICA K-BAR', cal:'AÇO 1095 CARBONO // MELEE', ammoType:null,
    folder:'05_scifi_e_melee/k-bar_faca', objFile:'k-bar_game_ready.obj', hudIcon:'k-bar_hud_icon.png',
    texChannels:['accent','metal','grip'], lengthCm:30, targetLenM:0.34,
    melee:true, mode:'semi', sound:'combat_knife', twoHand:false, animType:'melee',
    dmg:60, delay:0.42, rDur:0, range:2.45, pellets:1, spread:0, adsSpread:0, recoil:0, noise:4, magSize:0, shellCol:0,
    hipPos:[0.19,-0.17,-0.30], sightY:0.045, adsZ:-0.25, allowedSlots:[],
    sockets:{ muzzle:[1.05,0.02,0], grip:[-0.26,0,0], ejection:[0.06,0,0], optic:[0.35,0.12,0] }
  },
  tactical_katana: {
    id:'tactical_katana', code:'KAT-0', category:'scifi_melee', categoryLabel:'Lâmina Longa',
    name:'KATANA TÁTICA KAT-0', cal:'AÇO FORJADO T10 // MELEE', ammoType:null,
    folder:'05_scifi_e_melee/kat-0_katana', objFile:'kat-0_game_ready.obj', hudIcon:'kat-0_hud_icon.png',
    texChannels:['accent','metal','grip'], lengthCm:102, targetLenM:0.96,
    melee:true, mode:'semi', sound:'tactical_katana', twoHand:true, animType:'melee',
    dmg:118, delay:0.58, rDur:0, range:3.35, pellets:1, spread:0, adsSpread:0, recoil:0, noise:6, magSize:0, shellCol:0,
    hipPos:[0.23,-0.18,-0.32], sightY:0.055, adsZ:-0.25, allowedSlots:[],
    sockets:{ muzzle:[1.55,0.06,0], grip:[-0.72,-0.02,0], ejection:[-0.34,0,0], optic:[0.2,0.1,0] }
  },

  // === 01_fuzis ===
  assault_rifle: {
    id:'assault_rifle', nativeSightLabel:'Reflex integrada', code:'M41-T', category:'rifles', categoryLabel:'Fuzis',
    name:'FUZIL DE ASSALTO M41-T', cal:'5.56x45MM // AUTO 750 RPM', ammoType:'556',
    folder:'01_fuzis/m41-t_fuzil', objFile:'m41-t_game_ready.obj', hudIcon:'m41-t_hud_icon.png',
    texChannels:['metal','accent','polymer','grip'], lengthCm:84, targetLenM:0.86,
    melee:false, mode:'auto', sound:'assault_rifle', twoHand:true, animType:'auto',
    dmg:48, delay:0.080, rDur:2.10, range:215, pellets:1, spread:0.016, adsSpread:0.0022, recoil:0.022, noise:58, magSize:30, shellCol:0xc89d46,
    hipPos:[0.22,-0.20,-0.36], sightY:0.085, adsZ:-0.25, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[1.55,0.125,0], grip:[-0.32,-0.24,0], ejection:[0.08,0.12,0.08], optic:[0.02,0.34,0], side:[0.82,0.12,0.09], under:[0.78,0.01,0] }
  },
  ak_rifle: {
    id:'ak_rifle', code:'AK-74M', category:'rifles', categoryLabel:'Fuzis',
    name:'RIFLE CLÁSSICO AK-74M', cal:'5.45 / 7.62MM // AUTO 600 RPM', ammoType:'762',
    folder:'01_fuzis/ak-74m_rifle_ak', objFile:'ak-74m_game_ready.obj', hudIcon:'ak-74m_hud_icon.png',
    texChannels:['metal','accent','wood','polymer','grip'], lengthCm:94, targetLenM:0.92,
    melee:false, mode:'auto', sound:'ak_rifle', twoHand:true, animType:'auto',
    dmg:58, delay:0.100, rDur:2.30, range:205, pellets:1, spread:0.020, adsSpread:0.0030, recoil:0.028, noise:64, magSize:30, shellCol:0xb59a4a,
    hipPos:[0.22,-0.20,-0.36], sightY:0.080, adsZ:-0.25, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[1.62,0.11,0], grip:[-0.36,-0.22,0], ejection:[0.06,0.11,0.075], optic:[-0.04,0.25,0], side:[0.76,0.11,0.075], under:[0.72,0.01,0] }
  },
  sniper_rifle: {
    id:'sniper_rifle', nativeScope:'scope8x', packModel:true, hudIconUrl:'/assets/v2/weapons/heavy_sniper_hud_icon.png', code:'SR-76', category:'rifles', categoryLabel:'Fuzis',
    name:'RIFLE DE PRECISÃO SR-76', cal:'.308 WIN // BOLT-ACTION', ammoType:'308',
    folder:'01_fuzis/sr-76_sniper', objFile:'sr-76_game_ready.obj', hudIcon:'sr-76_hud_icon.png',
    texChannels:['metal','accent','polymer','grip'], lengthCm:124, targetLenM:1.12,
    melee:false, mode:'semi', sound:'sniper_rifle', twoHand:true, animType:'bolt', isPrecision:true, muzzleVelocity:840,
    dmg:185, delay:1.10, rDur:2.60, range:460, pellets:1, spread:0.024, adsSpread:0.00035, recoil:0.078, noise:96, magSize:5, shellCol:0xc89d46,
    hipPos:[0.24,-0.21,-0.37], sightY:0.095, adsZ:-0.26, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[2.02,0.115,0], grip:[-0.4, -0.24,0], ejection:[-0.14,0.12,0.08], optic:[0.08,0.31,0], side:[0.58,0.06,0.085], under:[0.92,-0.02,0] }
  },
  dmr_m110: {
    id:'dmr_m110', packModel:true, hudIconUrl:'/assets/v2/weapons/dmr_m110.png', code:'M110-K', category:'rifles', categoryLabel:'Fuzis DMR',
    name:'DMR TÁTICO M110-K', cal:'7.62x51MM .308 // SEMI-AUTO', ammoType:'308',
    folder:'01_fuzis/m41-t_fuzil', objFile:'m41-t_game_ready.obj', hudIcon:'m41-t_hud_icon.png',
    texChannels:['metal','accent','polymer','grip'], lengthCm:102, targetLenM:0.98,
    melee:false, mode:'semi', sound:'dmr_m110', twoHand:true, animType:'auto', isPrecision:true, muzzleVelocity:790,
    dmg:108, delay:0.24, rDur:2.35, range:380, pellets:1, spread:0.015, adsSpread:0.0008, recoil:0.044, noise:78, magSize:20, shellCol:0xc89d46,
    hipPos:[0.23,-0.20,-0.36], sightY:0.088, adsZ:-0.25, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[1.55,0.125,0], grip:[-0.32,-0.24,0], ejection:[0.08,0.12,0.08], optic:[0.02,0.34,0], side:[0.82,0.12,0.09], under:[0.78,0.01,0] }
  },
  mdr_rifle: {
    id:'mdr_rifle', packModel:true, hudIconUrl:'/assets/v2/weapons/mdr_rifle.png', code:'MDR-X', category:'rifles', categoryLabel:'Fuzis',
    name:'RIFLE DE COMBATE MDR-X', cal:'7.62 NATO // AUTO 580 RPM', ammoType:'762',
    folder:'01_fuzis/m41-t_fuzil', objFile:'m41-t_game_ready.obj', hudIcon:'m41-t_hud_icon.png',
    texChannels:['metal','accent','polymer','grip'], lengthCm:88, targetLenM:0.89,
    melee:false, mode:'auto', sound:'mdr_rifle', twoHand:true, animType:'auto', muzzleVelocity:760,
    dmg:64, delay:0.104, rDur:2.20, range:260, pellets:1, spread:0.014, adsSpread:0.0018, recoil:0.026, noise:68, magSize:25, shellCol:0xc89d46,
    hipPos:[0.22,-0.20,-0.36], sightY:0.085, adsZ:-0.25, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[1.55,0.125,0], grip:[-0.32,-0.24,0], ejection:[0.08,0.12,0.08], optic:[0.02,0.34,0], side:[0.82,0.12,0.09], under:[0.78,0.01,0] }
  },
  heavy_sniper: {
    id:'heavy_sniper', nativeScope:'scope12x', code:'M82-.50', category:'rifles', categoryLabel:'Sniper Pesada',
    name:'SNIPER ANTIMATERIAL M82 .50', cal:'.50 BMG // SEMI-AUTO ANTIMATERIAL', ammoType:'308',
    folder:'01_fuzis/sr-76_sniper', objFile:'sr-76_game_ready.obj', hudIcon:'sr-76_hud_icon.png',
    texChannels:['metal','accent','polymer','grip'], lengthCm:142, targetLenM:1.28,
    melee:false, mode:'semi', sound:'heavy_sniper', twoHand:true, animType:'auto', isPrecision:true, muzzleVelocity:940,
    dmg:295, delay:0.62, rDur:3.25, range:640, pellets:1, spread:0.032, adsSpread:0.00025, recoil:0.175, noise:135, magSize:10, shellCol:0xd4ad52,
    hipPos:[0.25,-0.21,-0.38], sightY:0.098, adsZ:-0.26, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[2.02,0.115,0], grip:[-0.4, -0.24,0], ejection:[-0.14,0.12,0.08], optic:[0.08,0.31,0], side:[0.58,0.06,0.085], under:[0.96,-0.02,0] }
  },

  // === 02_pistolas ===
  tactical_pistol: {
    id:'tactical_pistol', code:'P9-K', category:'sidearms', categoryLabel:'Pistolas',
    name:'PISTOLA TÁTICA P9-K', cal:'9x19MM // SEMI 420 RPM', ammoType:'9mm',
    folder:'02_pistolas/p9-k_pistola', objFile:'p9-k_game_ready.obj', hudIcon:'p9-k_hud_icon.png',
    texChannels:['metal','accent','polymer','grip'], lengthCm:21, targetLenM:0.27,
    melee:false, mode:'semi', sound:'tactical_pistol', twoHand:false, animType:'slide',
    dmg:38, delay:0.143, rDur:1.55, range:105, pellets:1, spread:0.013, adsSpread:0.0022, recoil:0.020, noise:42, magSize:15, shellCol:0xc89d46,
    hipPos:[0.19,-0.18,-0.35], sightY:0.070, adsZ:-0.26, allowedSlots:['optic','muzzle','side'],
    sockets:{ muzzle:[0.76,0.19,0], grip:[-0.34,-0.28,0], ejection:[0.06,0.22,0.09], optic:[-0.12,0.31,0], side:[0.34,0.02,0.095] }
  },
  revolver_magnum: {
    id:'revolver_magnum', code:'MAG-44', category:'sidearms', categoryLabel:'Pistolas',
    name:'REVÓLVER MAGNUM .44', cal:'.44 MAGNUM // REVOLVER', ammoType:'9mm',
    folder:'02_pistolas/mag-44_revolver', objFile:'mag-44_game_ready.obj', hudIcon:'mag-44_hud_icon.png',
    texChannels:['metal','accent','wood'], lengthCm:31, targetLenM:0.34,
    melee:false, mode:'semi', sound:'revolver_magnum', twoHand:false, animType:'revolver',
    dmg:86, delay:0.41, rDur:2.35, range:125, pellets:1, spread:0.014, adsSpread:0.0018, recoil:0.052, noise:58, magSize:6, shellCol:0xd4ad52,
    hipPos:[0.20,-0.18,-0.35], sightY:0.072, adsZ:-0.25, allowedSlots:['optic','muzzle','side'],
    sockets:{ muzzle:[0.98,0.2,0], grip:[-0.46,-0.24,0], ejection:[-0.04,0.12,0.11], optic:[0.18,0.32,0], side:[0.46,0.12,0.075] }
  },

  // === 03_cqb ===
  combat_shotgun: {
    id:'combat_shotgun', code:'SG-12', category:'cqb', categoryLabel:'CQB',
    name:'ESCOPETA DE COMBATE SG-12', cal:'12 GAUGE // PUMP', ammoType:'12g',
    folder:'03_cqb/sg-12_escopeta', objFile:'sg-12_game_ready.obj', hudIcon:'sg-12_hud_icon.png',
    texChannels:['metal','accent','grip','polymer'], lengthCm:98, targetLenM:0.94,
    melee:false, mode:'semi', sound:'combat_shotgun', twoHand:true, animType:'pump',
    dmg:32, delay:0.71, rDur:2.50, range:60, pellets:8, spread:0.052, adsSpread:0.028, recoil:0.068, noise:74, magSize:8, shellCol:0xa83228,
    hipPos:[0.23,-0.20,-0.35], sightY:0.072, adsZ:-0.25, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[1.58,0.125,0], grip:[-0.52,-0.05,0], ejection:[0.08,0.09,0.08], optic:[-0.06,0.24,0], side:[1.18,0.08,0.075], under:[1.18,-0.04,0] }
  },
  double_barrel: {
    id:'double_barrel', code:'DB-68', category:'cqb', categoryLabel:'CQB',
    name:'ESCOPETA CANO DUPLO DB-68', cal:'12 GAUGE // BREAK-ACTION', ammoType:'12g',
    folder:'03_cqb/db-68_cano_duplo', objFile:'db-68_game_ready.obj', hudIcon:'db-68_hud_icon.png',
    texChannels:['accent','metal','wood','grip'], lengthCm:92, targetLenM:0.90,
    melee:false, mode:'semi', sound:'double_barrel', twoHand:true, animType:'break',
    dmg:36, delay:0.25, rDur:1.95, range:52, pellets:9, spread:0.064, adsSpread:0.036, recoil:0.084, noise:78, magSize:2, shellCol:0xa83228,
    hipPos:[0.23,-0.20,-0.35], sightY:0.066, adsZ:-0.25, allowedSlots:['optic','under'],
    sockets:{ muzzle:[1.46,0.12,0], grip:[-0.46,-0.04,0], ejection:[-0.12,0.12,0], optic:[-0.06,0.22,0], under:[0.76,0,0] }
  },
  compact_smg: {
    id:'compact_smg', nativeSightLabel:'Reflex integrada', code:'VX-9', category:'cqb', categoryLabel:'CQB',
    name:'SUBMETRALHADORA VX-9', cal:'9x19MM // SUPRIMIDA 920 RPM', ammoType:'9mm',
    folder:'03_cqb/vx-9_smg', objFile:'vx-9_game_ready.obj', hudIcon:'vx-9_hud_icon.png',
    texChannels:['metal','accent','grip','polymer'], lengthCm:62, targetLenM:0.64,
    melee:false, mode:'auto', sound:'compact_smg', twoHand:true, animType:'auto', builtInSuppressed:true,
    dmg:32, delay:0.065, rDur:1.85, range:120, pellets:1, spread:0.020, adsSpread:0.0040, recoil:0.016, noise:18, magSize:32, shellCol:0xc89d46,
    hipPos:[0.21,-0.19,-0.35], sightY:0.082, adsZ:-0.25, allowedSlots:['optic','side','under'],
    sockets:{ muzzle:[1.24,0.11,0], grip:[-0.26,-0.24,0], ejection:[0.14,0.12,0.08], optic:[0.02,0.34,0], side:[0.34,0.07,-0.095], under:[0.46,-0.08,0] }
  },

  // === 04_pesadas ===
  heavy_lmg: {
    id:'heavy_lmg', code:'MG-240', category:'heavy', categoryLabel:'Pesadas',
    name:'METRALHADORA PESADA MG-240', cal:'7.62 NATO // LMG 680 RPM', ammoType:'762',
    folder:'04_pesadas/mg-240_lmg', objFile:'mg-240_game_ready.obj', hudIcon:'mg-240_hud_icon.png',
    texChannels:['metal','accent','grip','olive','polymer'], lengthCm:112, targetLenM:1.06,
    melee:false, mode:'auto', sound:'heavy_lmg', twoHand:true, animType:'auto',
    dmg:52, delay:0.088, rDur:3.10, range:230, pellets:1, spread:0.024, adsSpread:0.0045, recoil:0.028, noise:80, magSize:50, shellCol:0xc89d46,
    hipPos:[0.24,-0.22,-0.36], sightY:0.092, adsZ:-0.25, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[1.74,0.12,0], grip:[-0.44,-0.24,0], ejection:[0.12,0.14,0.12], optic:[-0.02,0.32,0], side:[0.84,0.1,0.11], under:[0.88,-0.04,0] }
  },
  rocket_launcher: {
    id:'rocket_launcher', scopeOverlayOnly:true, nativeScope:'acog4x', code:'RL-84', category:'heavy', categoryLabel:'Pesadas',
    name:'LANÇADOR ANTITANQUE RL-84', cal:'84MM HEAT // EXPLOSIVO', ammoType:'rocket',
    folder:'04_pesadas/rl-84_lancador', objFile:'rl-84_game_ready.obj', hudIcon:'rl-84_hud_icon.png',
    texChannels:['olive','metal','grip'], lengthCm:108, targetLenM:1.08,
    melee:false, mode:'semi', sound:'rocket_launcher', twoHand:true, animType:'launcher', projectileType:'rocket',
    dmg:280, blastRadius:9.5, delay:2.14, rDur:2.80, range:260, pellets:1, spread:0.006, adsSpread:0.001, recoil:0.095, noise:110, magSize:1, shellCol:0,
    hipPos:[0.25,-0.16,-0.28], sightY:0.105, adsZ:-0.22, allowedSlots:['optic','side'],
    sockets:{ muzzle:[1.62,0.1,0], grip:[0.22,-0.22,0], ejection:[-1.42,0.1,0], optic:[0.28,0.24,0.2], side:[0.68,0.1,0.17] }
  },
  frag_grenade: {
    id:'frag_grenade', code:'M67-G', category:'heavy', categoryLabel:'Pesadas',
    name:'GRANADA TÁTICA M67-G', cal:'FRAGMENTAÇÃO // ARREMESSO', ammoType:'grenade',
    folder:'04_pesadas/m67-g_granada', objFile:'m67-g_game_ready.obj', hudIcon:'m67-g_hud_icon.png',
    texChannels:['olive','metal','accent'], lengthCm:11, targetLenM:0.15,
    melee:false, mode:'semi', sound:'frag_grenade', twoHand:false, animType:'throwable', projectileType:'grenade',
    dmg:220, blastRadius:7.5, delay:1.00, rDur:1.15, range:45, pellets:1, spread:0.01, adsSpread:0.01, recoil:0.02, noise:8, magSize:1, shellCol:0,
    hipPos:[0.20,-0.18,-0.34], sightY:0.06, adsZ:-0.26, allowedSlots:[],
    sockets:{ muzzle:[0,0.48,0], grip:[0,0,0], ejection:[-0.26,0.42,0], optic:[0,0.56,0] }
  },

  // === 05_scifi_e_melee (Armas Sci-Fi e Furtivas) ===
  plasma_rifle: {
    id:'plasma_rifle', nativeSightLabel:'Retículo integrado', code:'PL-09', category:'scifi_melee', categoryLabel:'Sci-Fi',
    name:'RIFLE DE PLASMA PL-09', cal:'CÉLULA PLASMA // 480 RPM', ammoType:'plasma',
    folder:'05_scifi_e_melee/pl-09_plasma', objFile:'pl-09_game_ready.obj', hudIcon:'pl-09_hud_icon.png',
    texChannels:['metal','accent','polymer','grip'], lengthCm:88, targetLenM:0.88,
    melee:false, mode:'auto', sound:'plasma_rifle', twoHand:true, animType:'auto', isPlasma:true,
    dmg:66, delay:0.125, rDur:2.15, range:240, pellets:1, spread:0.011, adsSpread:0.0014, recoil:0.016, noise:46, magSize:24, shellCol:0,
    hipPos:[0.22,-0.20,-0.36], sightY:0.090, adsZ:-0.25, allowedSlots:['optic','muzzle','side','under'],
    sockets:{ muzzle:[1.46,0.13,0], grip:[-0.36,-0.22,0], ejection:[0.24,0.18,0.1], optic:[0.06,0.34,0], side:[0.76,0.14,0.11], under:[0.72,-0.03,0] }
  },
  tactical_crossbow: {
    id:'tactical_crossbow', scopeOverlayOnly:true, nativeScope:'acog4x', code:'CB-X', category:'scifi_melee', categoryLabel:'Furtiva / Precisão',
    name:'BESTA TÁTICA CB-X', cal:'VIROTE CARBONO 20" // FURTIVA', ammoType:'bolt',
    folder:'05_scifi_e_melee/cb-x_besta', objFile:'cb-x_game_ready.obj', hudIcon:'cb-x_hud_icon.png',
    texChannels:['metal','polymer','grip','accent'], lengthCm:86, targetLenM:0.86,
    melee:false, mode:'semi', sound:'tactical_crossbow', twoHand:true, animType:'bolt', builtInSuppressed:true, isCrossbow:true, muzzleVelocity:115,
    dmg:155, delay:1.33, rDur:1.65, range:180, pellets:1, spread:0.008, adsSpread:0.0006, recoil:0.014, noise:6, magSize:1, shellCol:0,
    hipPos:[0.22,-0.20,-0.36], sightY:0.092, adsZ:-0.25, allowedSlots:['optic','side','under'],
    sockets:{ muzzle:[1.34,0.14,0], grip:[-0.24,-0.24,0], ejection:[0.1,0.14,0], optic:[-0.04,0.3,0], side:[0.58,0.08,0.085], under:[0.56,-0.02,0] }
  }
};
