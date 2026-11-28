import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { validateRigBoneMap } from './tactical-logic.js';

const V2_BASE_URL = '/assets/v2/';
const warnedKeys = new Set();
const _boneMapErrors = new Map();
const _hbTmpVec = new THREE.Vector3();
const _hbTmpScale = new THREE.Vector3();

function warnOnce(key, msg) {
  if (warnedKeys.has(key)) return;
  warnedKeys.add(key);
  console.warn(`[AssetLibrary] ${msg}`);
}

function reportBoneMapError(modelId, validation) {
  if (!validation || validation.valid) return;
  const key = String(modelId || 'unknown');
  if (_boneMapErrors.has(key)) return;
  const msg = `[Hitbox/Rig ERRO] Modelo '${key}' sem mapa de ossos obrigatório: faltando [${validation.missing.join(', ')}]`;
  _boneMapErrors.set(key, { modelId: key, missing: validation.missing.slice(), message: msg });
  console.error(msg);
  if (typeof globalThis.__knoxOnBoneMapError === 'function') {
    try { globalThis.__knoxOnBoneMapError(msg, validation); } catch (_) {}
  }
}

export function getAssetVersion() {
  try {
    const p = new URLSearchParams(globalThis.location ? globalThis.location.search : '').get('assets');
    if (p === 'v1' || p === '1') return 'v1';
    if (p === 'v2' || p === '2') return 'v2';
  } catch (_) {}
  return 'v2';
}

function normBoneName(name) {
  return String(name || '')
    .replace(/^mixamorig[:_]?/i, '')
    .replace(/^(armature|rig|skeleton|characterarmature)[|:_.]/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

export function normalizeClipTracks(clip, rootScene) {
  if (!clip || !rootScene) return clip;
  const exactNames = new Set();
  const normMap = new Map();
  rootScene.traverse((obj) => {
    if (!obj.name) return;
    exactNames.add(obj.name);
    const n = normBoneName(obj.name);
    if (n && !normMap.has(n)) normMap.set(n, obj.name);
  });

  let changed = false;
  const tracks = clip.tracks.map((tr) => {
    const dot = tr.name.lastIndexOf('.');
    if (dot <= 0) return tr;
    const bonePart = tr.name.slice(0, dot);
    const propPart = tr.name.slice(dot);
    if (exactNames.has(bonePart)) return tr;
    const mapped = normMap.get(normBoneName(bonePart));
    if (mapped && mapped !== bonePart) {
      changed = true;
      const cloned = tr.clone();
      cloned.name = mapped + propPart;
      return cloned;
    }
    return tr;
  });

  if (!changed) return clip;
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

function upgradeObjMaterials(obj) {
  const matCache = new Map();
  obj.traverse((child) => {
    if (!child.isMesh) return;
    if (child.geometry && !child.geometry.attributes.normal) {
      child.geometry.computeVertexNormals();
    }
    const upgradeOne = (m) => {
      if (!m) return new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.45, metalness: 0.65 });
      const key = `${m.name || ''}_${m.color ? m.color.getHexString() : '555'}`;
      if (matCache.has(key)) return matCache.get(key);
      const col = m.color ? m.color.clone() : new THREE.Color(0x3a3e44);
      const nm = String(m.name || '').toLowerCase();
      const isWood = nm.includes('wood');
      const isGlass = nm.includes('glass') || nm.includes('lens') || nm.includes('optic');
      const isDarkMetal = nm.includes('metal') || nm.includes('black') || nm.includes('grey') || nm.includes('gray') || nm.includes('main');
      const isGreen = nm.includes('green') || nm.includes('olive') || nm.includes('tan');
      // MTLs do Quaternius exportados em linear-RGB têm Kd muito baixo (ex.: 0.016); converte para gama legível sem virar silhueta preta!
      if (!isGlass) {
        const maxC = Math.max(col.r, col.g, col.b);
        if (maxC > 0.0005 && maxC < 0.25) {
          col.setRGB(
            Math.min(1, Math.pow(col.r, 1 / 2.2)),
            Math.min(1, Math.pow(col.g, 1 / 2.2)),
            Math.min(1, Math.pow(col.b, 1 / 2.2))
          );
        }
        const floorVal = isWood ? 0.12 : 0.14;
        col.r = Math.max(floorVal, col.r);
        col.g = Math.max(floorVal, col.g);
        col.b = Math.max(floorVal, col.b);
      }
      const std = isGlass
        ? new THREE.MeshStandardMaterial({
            name: m.name || 'quaternius_glass',
            color: new THREE.Color(0x0e161c),
            roughness: 0.06,
            metalness: 0.10,
            transparent: true,
            opacity: 0.06,
            depthWrite: false
          })
        : new THREE.MeshStandardMaterial({
            name: m.name || 'quaternius_gun',
            color: col,
            roughness: isWood ? 0.68 : (isGreen ? 0.58 : (isDarkMetal ? 0.44 : 0.50)),
            metalness: isWood ? 0.06 : (isGreen ? 0.16 : (isDarkMetal ? 0.34 : 0.28))
          });
      matCache.set(key, std);
      return std;
    };
    if (Array.isArray(child.material)) {
      child.material = child.material.map(upgradeOne);
    } else {
      child.material = upgradeOne(child.material);
    }
  });
}

// Os OBJ do Gun Pack trazem cores de material. Reutilize os acabamentos
// do arsenal; alguns OBJ também precisam de coordenadas para a textura.
const packSurfaceMaps = new Map();
const surfaceTextureLoader = new THREE.TextureLoader();
let _preferredTextureAnisotropy = 8;
function getPackSurfaceMap(channel, suffix = 'albedo') {
  const key = `${channel}:${suffix}`;
  if (!packSurfaceMaps.has(key)) {
    const folder = channel === 'wood' ? 'ak-74m_rifle_ak' : 'm41-t_fuzil';
    const url = `/assets/3d/weapons/01_fuzis/${folder}/textures/${channel}_${suffix}.png`;
    const texture = surfaceTextureLoader.load(url);
    texture.colorSpace = suffix === 'albedo' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = _preferredTextureAnisotropy;
    packSurfaceMaps.set(key, texture);
  }
  return packSurfaceMaps.get(key);
}

function texturePackWeapon(obj) {
  obj.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const geo = mesh.geometry;
    if (geo && !geo.getAttribute('uv')) {
      const pos = geo.getAttribute('position');
      const normal = geo.getAttribute('normal');
      if (pos && normal) {
        const uv = new Float32Array(pos.count * 2);
        const uvScale = 0.28;
        for (let i = 0; i < pos.count; i++) {
          const x = Math.abs(normal.getX(i));
          const y = Math.abs(normal.getY(i));
          const z = Math.abs(normal.getZ(i));
          uv[i * 2] = (x > y && x > z ? pos.getZ(i) : pos.getX(i)) * uvScale;
          uv[i * 2 + 1] = (y >= x && y > z ? pos.getZ(i) : pos.getY(i)) * uvScale;
        }
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat || mat.transparent || mat.map) continue;
      const isWood = /wood/i.test(mat.name);
      const isBlack = /black/i.test(mat.name);
      const channel = isWood ? 'wood' : (isBlack ? 'polymer' : 'metal');
      mat.map = getPackSurfaceMap(channel, 'albedo');
      // Mantém roughness alto ao aplicar textura sem multiplicar por roughnessMap (evita efeito espelho prateado branco no WebGPU)
      mat.roughnessMap = null;
      mat.normalMap = null;
      mat.roughness = isWood ? 0.72 : (isBlack ? 0.62 : 0.48);
      mat.metalness = isWood ? 0.05 : (isBlack ? 0.16 : 0.38);
      mat.color.setHex(isWood ? 0xd8a67c : (isBlack ? 0x8a909a : 0xc4ccd4));
      mat.needsUpdate = true;
    }
  });
}

const _postureAxis = new THREE.Vector3();
const _postureV1 = new THREE.Vector3();
const _postureV2 = new THREE.Vector3();
const _postureV3 = new THREE.Vector3();
const _postureQ1 = new THREE.Quaternion();
const _postureQ2 = new THREE.Quaternion();
const _postureQ3 = new THREE.Quaternion();
const _postureQLoc = new THREE.Quaternion();
const _ikS = new THREE.Vector3();
const _ikE0 = new THREE.Vector3();
const _ikW0 = new THREE.Vector3();
const _ikToT = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikBend = new THREE.Vector3();
const _ikDesE = new THREE.Vector3();
const _ikCurD = new THREE.Vector3();
const _ikDesD = new THREE.Vector3();
const _ikQW = new THREE.Quaternion();
const _ikQP = new THREE.Quaternion();
const _ikQPInv = new THREE.Quaternion();
const _ikRightTgt = new THREE.Vector3();
const _ikLeftTgt = new THREE.Vector3();
const _ikRightWristTgt = new THREE.Vector3();
const _ikLeftWristTgt = new THREE.Vector3();
const _ikPoleR = new THREE.Vector3();
const _ikPoleL = new THREE.Vector3();
const _ikShoulderR = new THREE.Vector3();
const _ikShoulderL = new THREE.Vector3();
const _ikShoulderMid = new THREE.Vector3();
const _ikGunFwd = new THREE.Vector3();
const _ikForearmDir = new THREE.Vector3();
const _ikGrpQ = new THREE.Quaternion();
const _ikHandQ = new THREE.Quaternion();
const _ikParentQ = new THREE.Quaternion();
const _ikGunQ = new THREE.Quaternion();
const _ikGunEuler = new THREE.Euler(0, 0, 0, 'YXZ');

function findBone(root, candidates) {
  const byExact = new Map();
  const byNorm = new Map();
  root.traverse((obj) => {
    if (!obj.name) return;
    const low = obj.name.toLowerCase();
    const norm = normBoneName(obj.name);
    if (!byExact.has(low) || (obj.isBone && !byExact.get(low).isBone)) {
      byExact.set(low, obj);
    }
    if (norm && (!byNorm.has(norm) || (obj.isBone && !byNorm.get(norm).isBone))) {
      byNorm.set(norm, obj);
    }
  });
  for (const cand of candidates) {
    if (!cand) continue;
    const low = String(cand).toLowerCase();
    if (byExact.has(low)) return byExact.get(low);
    const norm = normBoneName(cand);
    if (norm && byNorm.has(norm)) return byNorm.get(norm);
  }
  return null;
}

class RigController {
  constructor({ id, meta, group, model, clipsByName, isZombie }) {
    this.id = id;
    this.meta = meta;
    this.group = group;
    this.model = model;
    this.isZombie = !!isZombie;
    this.mixer = new THREE.AnimationMixer(model);
    this.clipsByName = clipsByName;
    this.actions = new Map();
    this.activeAction = null;
    this.activeClipName = null;
    this.disposed = false;
    this._savedBonePoses = new Map();

    this.bones = {
      body: findBone(model, ['Body', 'Hips', 'Pelvis']),
      hips: findBone(model, ['Hips', 'Pelvis', 'Body']),
      abdomen: findBone(model, ['Abdomen', 'Spine']),
      torso: findBone(model, ['Torso', 'Spine1', 'Spine']),
      chest: findBone(model, ['Chest', 'Spine2', 'UpperChest']),
      spine: findBone(model, ['Torso', 'Chest', 'Abdomen', 'Spine']),
      head: findBone(model, ['Head']),
      neck: findBone(model, ['Neck']),
      upperLegL: findBone(model, ['UpperLeg.L', 'LeftUpLeg', 'Thigh.L']),
      lowerLegL: findBone(model, ['LowerLeg.L', 'LeftLeg', 'Shin.L']),
      upperLegR: findBone(model, ['UpperLeg.R', 'RightUpLeg', 'Thigh.R']),
      footL: findBone(model, ['Foot.L', 'LeftFoot']),
      footR: findBone(model, ['Foot.R', 'RightFoot']),
      lowerLegR: findBone(model, ['LowerLeg.R', 'RightLeg', 'Shin.R']),
      rightHand: findBone(model, [meta.rightHandBone || 'Wrist.R', 'Hand.R', 'RightHand', 'LowerArm.R']),
      leftHand: findBone(model, ['Wrist.L', 'Hand.L', 'LeftHand', 'LowerArm.L']),
      shoulderL: findBone(model, ['Shoulder.L', 'LeftShoulder']),
      shoulderR: findBone(model, ['Shoulder.R', 'RightShoulder']),
      upperArmL: findBone(model, ['UpperArm.L', 'LeftArm']),
      lowerArmL: findBone(model, ['LowerArm.L', 'LeftForeArm']),
      upperArmR: findBone(model, ['UpperArm.R', 'RightArm']),
      lowerArmR: findBone(model, ['LowerArm.R', 'RightForeArm'])
    };

    // Valida mapa de ossos obrigatório (nunca falha em silêncio)
    this.boneValidation = validateRigBoneMap(this.bones, id);
    if (!this.boneValidation.valid) {
      reportBoneMapError(id, this.boneValidation);
    }
    this._cachedWorldBones = {};

    // Guarda pose de repouso (bind pose) dos ombros e pulsos para estabilizar o IK de 2 mãos contra o balanço dos clips Run/Walk
    this._restShoulderL = this.bones.shoulderL ? this.bones.shoulderL.quaternion.clone() : null;
    this._restShoulderR = this.bones.shoulderR ? this.bones.shoulderR.quaternion.clone() : null;
    this._restLeftHand = this.bones.leftHand ? this.bones.leftHand.quaternion.clone() : null;
    this._restRightHand = this.bones.rightHand ? this.bones.rightHand.quaternion.clone() : null;

    // Montagem de arma acoplada ao osso da mão direita (suporta modo 'gun' e 'melee')
    this.weaponMount = new THREE.Group();
    this.weaponMount.name = 'v2_weapon_mount';
    this._gunOffset = meta.weaponOffset || { pos: [0.0, 0.085, -0.015], rot: [Math.PI * 0.5, 0, Math.PI * 0.5], scale: 0.95 };
    this._gunOffsetQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(this._gunOffset.rot[0], this._gunOffset.rot[1], this._gunOffset.rot[2], 'XYZ')
    );
    this._gunOffsetQuatInv = this._gunOffsetQuat.clone().invert();
    this._meleeOffset = meta.meleeOffset || { pos: [0.0, 0.085, -0.01], rot: [0, Math.PI * 0.5, Math.PI], scale: 0.95 };
    this._weaponHoldMode = null;
    this.setWeaponHoldMode('gun');
    if (this.bones.rightHand) {
      this.bones.rightHand.add(this.weaponMount);
    } else {
      group.add(this.weaponMount);
    }

    // Configura sombras, desativa frustumCulled em SkinnedMeshes e oculta armas embutidas nos GLBs (ex.: Pistol / Pistol_1..3 em swat/suit)
    this._renderMeshes = [];
    this._castShadow = !this.isZombie;
    const BAKED_WEAPON_RE = /^(pistol|gun|rifle|sword|knife|weapon|dagger|shotgun)([._\-\s]\d+)?$/i;
    model.traverse((obj) => {
      const cleanName = String(obj.name || '').trim();
      if (BAKED_WEAPON_RE.test(cleanName)) {
        obj.visible = false;
        obj.traverse((sub) => {
          sub.visible = false;
          if (sub.isMesh || sub.isSkinnedMesh) {
            sub.castShadow = false;
            sub.receiveShadow = false;
          }
        });
        return;
      }
      if (obj.isSkinnedMesh || obj.isMesh) {
        let p = obj.parent;
        while (p && p !== model) {
          if (BAKED_WEAPON_RE.test(String(p.name || '').trim())) {
            obj.visible = false;
            obj.castShadow = false;
            obj.receiveShadow = false;
            return;
          }
          p = p.parent;
        }
        obj.castShadow = this._castShadow;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        this._renderMeshes.push(obj);
      }
    });
  }

  setShadowCasting(castShadow) {
    const want = !!castShadow;
    if (this._castShadow === want) return;
    this._castShadow = want;
    const list = this._renderMeshes;
    for (let i = 0; i < list.length; i++) {
      list[i].castShadow = want;
    }
  }

  /**
   * Atualiza matriz de mundo e skeletons imediatamente antes de um teste balístico,
   * garantindo que a pose testada seja idêntica à pose desenhada na tela (mesmo sob LOD).
   */
  syncPoseForHitbox() {
    if (this.disposed || !this.group) return false;
    if (this.group.parent) {
      this.group.parent.updateMatrixWorld(true);
    } else {
      this.group.updateMatrixWorld(true);
    }
    const list = this._renderMeshes;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (m && m.isSkinnedMesh && m.skeleton) {
        m.skeleton.update();
      }
    }
    return true;
  }

  /**
   * Extrai as coordenadas de mundo atuais de todos os ossos mapeados e a escala efetiva do rig.
   */
  getWorldBonePositions(forceSync = true) {
    if (this.disposed || !this.group) return null;
    if (forceSync) this.syncPoseForHitbox();
    const out = this._cachedWorldBones;
    const b = this.bones;
    for (const key in b) {
      const bone = b[key];
      if (!bone) {
        out[key] = null;
        continue;
      }
      bone.getWorldPosition(_hbTmpVec);
      let slot = out[key];
      if (!slot) {
        slot = { x: _hbTmpVec.x, y: _hbTmpVec.y, z: _hbTmpVec.z };
        out[key] = slot;
      } else {
        slot.x = _hbTmpVec.x;
        slot.y = _hbTmpVec.y;
        slot.z = _hbTmpVec.z;
      }
    }
    this.model.getWorldScale(_hbTmpScale);
    const worldScale = (_hbTmpScale.x + _hbTmpScale.y + _hbTmpScale.z) / 3;
    return {
      positions: out,
      worldScale: Number.isFinite(worldScale) && worldScale > 0.1 ? worldScale : (this.meta?.scale || 1.0),
      valid: this.boneValidation ? this.boneValidation.valid : true
    };
  }

  getArmorAttachBones() {
    return {
      headBone: this.bones.head || this.bones.neck || null,
      chestBone: this.bones.chest || this.bones.torso || this.bones.spine || this.bones.abdomen || null
    };
  }

  _restorePostureOverrides() {
    if (this._savedBonePoses.size === 0) return;
    for (const [bone, saved] of this._savedBonePoses) {
      bone.position.copy(saved.pos);
      bone.quaternion.copy(saved.quat);
    }
    this._savedBonePoses.clear();
  }

  _saveBonePose(bone) {
    if (!bone || this._savedBonePoses.has(bone)) return;
    this._savedBonePoses.set(bone, {
      pos: bone.position.clone(),
      quat: bone.quaternion.clone()
    });
  }

  _rotateBoneModelAxis(bone, ax, ay, az, angleRad) {
    if (!bone || !bone.parent || !Number.isFinite(angleRad) || Math.abs(angleRad) < 1e-4) return;
    this._saveBonePose(bone);
    this.model.getWorldQuaternion(_postureQ1);
    bone.parent.getWorldQuaternion(_postureQ2);
    _postureQ3.copy(_postureQ2).invert().multiply(_postureQ1);
    _postureAxis.set(ax, ay, az).applyQuaternion(_postureQ3).normalize();
    _postureQLoc.setFromAxisAngle(_postureAxis, angleRad);
    bone.quaternion.premultiply(_postureQLoc);
    bone.updateMatrixWorld(true);
  }

  _solveArmWorldIK(upperBone, lowerBone, endBone, targetWorld, poleDirWorld) {
    if (!upperBone || !lowerBone || !endBone || !upperBone.parent) return;
    this._saveBonePose(upperBone);
    this._saveBonePose(lowerBone);

    upperBone.getWorldPosition(_ikS);
    lowerBone.getWorldPosition(_ikE0);
    endBone.getWorldPosition(_ikW0);
    const L1 = _ikS.distanceTo(_ikE0);
    const L2 = _ikE0.distanceTo(_ikW0);
    if (L1 < 1e-4 || L2 < 1e-4) return;

    _ikToT.copy(targetWorld).sub(_ikS);
    const rawDist = _ikToT.length();
    const minD = Math.abs(L1 - L2) + 0.015;
    const maxD = (L1 + L2) * 0.992;
    const d = THREE.MathUtils.clamp(rawDist, minD, maxD);
    if (rawDist > 1e-5) _ikDir.copy(_ikToT).divideScalar(rawDist);
    else _ikDir.set(0, 0, -1);

    const cosA = THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

    _ikBend.copy(poleDirWorld).addScaledVector(_ikDir, -poleDirWorld.dot(_ikDir));
    if (_ikBend.lengthSq() < 1e-6) {
      _ikBend.set(0, -1, 0).addScaledVector(_ikDir, -_ikDir.y);
    }
    _ikBend.normalize();

    _ikDesE.copy(_ikS).addScaledVector(_ikDir, L1 * cosA).addScaledVector(_ikBend, L1 * sinA);

    _ikCurD.copy(_ikE0).sub(_ikS).normalize();
    _ikDesD.copy(_ikDesE).sub(_ikS).normalize();
    _ikQW.setFromUnitVectors(_ikCurD, _ikDesD);
    upperBone.parent.getWorldQuaternion(_ikQP);
    _ikQPInv.copy(_ikQP).invert();
    upperBone.quaternion.premultiply(_ikQPInv.multiply(_ikQW).multiply(_ikQP));
    upperBone.updateMatrixWorld(true);

    lowerBone.getWorldPosition(_ikE0);
    endBone.getWorldPosition(_ikW0);
    _ikCurD.copy(_ikW0).sub(_ikE0).normalize();
    _ikDesD.copy(targetWorld).sub(_ikE0).normalize();
    _ikQW.setFromUnitVectors(_ikCurD, _ikDesD);
    lowerBone.parent.getWorldQuaternion(_ikQP);
    _ikQPInv.copy(_ikQP).invert();
    lowerBone.quaternion.premultiply(_ikQPInv.multiply(_ikQW).multiply(_ikQP));
    lowerBone.updateMatrixWorld(true);
  }

  applyZombieCrawlOverlay({
    atkPhase = 0,
    staggerAlpha = 0,
    phase = 0,
    isMoving = false
  } = {}) {
    if (this.disposed || !this.isZombie) return;
    const b = this.bones;
    const hasAtk = atkPhase > 0.001;
    const hasStag = staggerAlpha > 0.001;

    // O clip ZombieCrawl não traz trilha de altura para o quadril (Body continua em ~0.88m):
    // apoia o corpo rastejante rente ao chão em todos os frames (parado, andando ou atacando)!
    this.group.position.y = 0;
    this.group.updateMatrixWorld(true);
    const rootWorldY = this.group.getWorldPosition(_postureV1).y;
    const parentScaleY = this.group.parent?.getWorldScale(_postureV2).y || 1;
    let lowestBoneY = Infinity;
    const crawlSupportBones = [
      b.body, b.abdomen, b.torso, b.chest,
      b.lowerArmL, b.lowerArmR, b.leftHand, b.rightHand,
      b.upperLegL, b.upperLegR, b.lowerLegL, b.lowerLegR, b.footL, b.footR
    ];
    for (let i = 0; i < crawlSupportBones.length; i++) {
      const jb = crawlSupportBones[i];
      if (!jb) continue;
      const wy = jb.getWorldPosition(_postureV3).y;
      if (wy < lowestBoneY) lowestBoneY = wy;
    }
    if (Number.isFinite(lowestBoneY)) {
      const groundTargetY = rootWorldY + 0.07;
      this.group.position.y = (groundTargetY - lowestBoneY) / parentScaleY;
      this.group.updateMatrixWorld(true);
    }

    if (!hasAtk && !hasStag && isMoving) return;

    // Mantém o corpo colado no chão durante o ataque/dano, erguendo apenas peito, cabeça e braços para rasgar as pernas do jogador!
    if (hasAtk) {
      const windup = atkPhase < 0.38 ? Math.sin((atkPhase / 0.38) * Math.PI * 0.5) : 0;
      const strike = atkPhase >= 0.38 ? Math.sin(((atkPhase - 0.38) / 0.62) * Math.PI) : 0;
      // Leve elevação do tronco superior (sem levantar o Body/quadril!) + bote frontal na mordida/garrada
      this._rotateBoneModelAxis(b.torso, 1, 0, 0, -0.18 * windup + 0.14 * strike);
      this._rotateBoneModelAxis(b.chest, 1, 0, 0, -0.22 * windup + 0.24 * strike);
      this._rotateBoneModelAxis(b.chest, 0, 1, 0, -0.26 * windup + 0.32 * strike);
      this._rotateBoneModelAxis(b.head, 1, 0, 0, -0.24 * windup + 0.28 * strike);
      // Braço direito dá o golpe principal do chão; braço esquerdo se apoia/varre junto
      this._rotateBoneModelAxis(b.upperArmR, 1, 0, 0, -0.82 * windup + 0.98 * strike);
      this._rotateBoneModelAxis(b.upperArmR, 0, 1, 0, 0.35 * windup - 0.52 * strike);
      this._rotateBoneModelAxis(b.lowerArmR, 1, 0, 0, -0.45 * windup + 0.30 * strike);
      this._rotateBoneModelAxis(b.upperArmL, 1, 0, 0, -0.32 * windup + 0.52 * strike);
      this._rotateBoneModelAxis(b.lowerArmL, 1, 0, 0, -0.25 * windup + 0.18 * strike);
    }

    if (hasStag) {
      const s = THREE.MathUtils.clamp(staggerAlpha, 0, 1);
      // Recuo curto de impacto rente ao chão (nunca levanta!)
      this._rotateBoneModelAxis(b.chest, 1, 0, 0, -0.22 * s);
      this._rotateBoneModelAxis(b.head, 1, 0, 0, -0.34 * s);
      this._rotateBoneModelAxis(b.head, 0, 0, 1, 0.24 * s);
    }

    if (!isMoving && !hasAtk) {
      // Respiração/contorção sutil no chão quando parado perto do alvo
      const breath = Math.sin(phase || 0) * 0.06;
      this._rotateBoneModelAxis(b.chest, 1, 0, 0, breath);
      this._rotateBoneModelAxis(b.head, 0, 1, 0, breath * 1.4);
    }
  }

  applyStancePosture({
    crouchAlpha = 0,
    proneAlpha = 0,
    isMoving = false,
    isSprinting = false,
    inCombat = false,
    isMelee = false,
    isTwoHand = false,
    isThrow = false,
    weaponId = '',
    pitch = 0,
    recoilKick = 0,
    reloading = false,
    reloadProgress = 0,
    walkPhase = 0,
    crawlPhase = 0,
    dt = 1 / 60
  } = {}) {
    if (this.disposed || this.isZombie) return;
    const safeDt = THREE.MathUtils.clamp(Number.isFinite(dt) ? dt : (1 / 60), 0.001, 0.08);
    const p = THREE.MathUtils.clamp(proneAlpha || 0, 0, 1);
    const c = THREE.MathUtils.clamp(crouchAlpha || 0, 0, 1) * (1 - p);
    const holdGun3P = !isMelee && !isThrow && p < 0.5;
    if (!holdGun3P) {
      const decay = 1 - Math.exp(-14 * safeDt);
      this._sprintBlend = THREE.MathUtils.lerp(this._sprintBlend ?? 0, 0, decay);
      this._aimBlend = THREE.MathUtils.lerp(this._aimBlend ?? 0, 0, decay);
    }
    if (c < 0.005 && p < 0.005 && !holdGun3P) return;

    const b = this.bones;
    this.group.updateMatrixWorld(true);

    if (c >= 0.005) {
      if (b.body) {
        this._saveBonePose(b.body);
        b.body.position.y -= 0.34 * c;
        b.body.position.z -= 0.05 * c;
        b.body.updateMatrixWorld(true);
      }
      // Dobra real de quadril e joelhos mantendo os pés plantados no chão (y = 0)
      this._rotateBoneModelAxis(b.upperLegL, 1, 0, 0, -0.98 * c);
      this._rotateBoneModelAxis(b.lowerLegL, 1, 0, 0, 1.58 * c);
      this._rotateBoneModelAxis(b.upperLegR, 1, 0, 0, -0.98 * c);
      this._rotateBoneModelAxis(b.lowerLegR, 1, 0, 0, 1.58 * c);
      this._rotateBoneModelAxis(b.torso, 1, 0, 0, 0.24 * c);
      this._rotateBoneModelAxis(b.head, 1, 0, 0, -0.20 * c);
    }

    // Empunhadura tática de DUAS MÃOS em 3ª pessoa (Mirando + Guarda de Lado + Correndo com a Arma de Lado no Peito!)
    if (holdGun3P && b.upperArmR && b.lowerArmR && b.rightHand && b.upperArmL && b.lowerArmL && b.leftHand) {
      const targetSprint = (isMoving && isSprinting && !inCombat && !reloading) ? 1 : 0;
      const targetAim = (inCombat && !targetSprint) ? 1 : 0;
      const spAlpha = 1 - Math.exp(-12.5 * safeDt);
      const aimAlpha = 1 - Math.exp(-14.0 * safeDt);
      this._sprintBlend = THREE.MathUtils.lerp(this._sprintBlend ?? 0, targetSprint, spAlpha);
      this._aimBlend = THREE.MathUtils.lerp(this._aimBlend ?? 0, targetAim, aimAlpha);
      const spB = this._sprintBlend;
      const aimB = this._aimBlend * (1 - spB);
      const lowB = Math.max(0, 1 - spB - aimB);

      // Estabiliza clavículas (Shoulder.L / Shoulder.R) contra o balanço amplo dos clips Run/Walk antes do IK!
      if (b.shoulderR && this._restShoulderR) {
        this._saveBonePose(b.shoulderR);
        b.shoulderR.quaternion.slerp(this._restShoulderR, 0.80);
      }
      if (b.shoulderL && this._restShoulderL) {
        this._saveBonePose(b.shoulderL);
        b.shoulderL.quaternion.slerp(this._restShoulderL, 0.80);
      }

      const aimPitch = THREE.MathUtils.clamp(pitch || 0, -0.88, 0.88) * aimB;
      if (Math.abs(aimPitch) > 0.005) {
        // No model Quaternius (+Z = frente do personagem), rotacionar em -X inclina peito/cabeça para cima quando pitch > 0
        this._rotateBoneModelAxis(b.torso, 1, 0, 0, -aimPitch * 0.30);
        this._rotateBoneModelAxis(b.chest, 1, 0, 0, -aimPitch * 0.34);
        this._rotateBoneModelAxis(b.head, 1, 0, 0, -aimPitch * 0.32);
      }

      this.group.updateMatrixWorld(true);

      // Âncora dinâmica na altura real dos ombros do esqueleto (imune a escala de skin, agachar ou inclinar tronco!)
      b.upperArmR.getWorldPosition(_ikShoulderR);
      b.upperArmL.getWorldPosition(_ikShoulderL);
      _ikShoulderMid.copy(_ikShoulderR).add(_ikShoulderL).multiplyScalar(0.5);
      this.group.worldToLocal(_ikShoulderMid);
      const chestBaseY = THREE.MathUtils.clamp(_ikShoulderMid.y - 0.11, 0.62, 1.55);
      const chestBaseZ = THREE.MathUtils.clamp(_ikShoulderMid.z, -0.18, 0.18);

      const bob = isMoving ? Math.sin((walkPhase || 0) * (isSprinting ? 1.0 : 0.85)) : 0;

      // Posição desejada da PALMA/EMPUNHADURA direita no espaço de this.group (+X = direita, -X = esquerda, +Y = cima, -Z = frente)
      let rhX, rhY, rhZ, gunPitch, gunYaw, gunRoll;
      if (isTwoHand) {
        rhX = 0.15 * aimB + 0.15 * lowB + (0.12 + bob * 0.014) * spB;
        rhY = (chestBaseY + 0.07 + Math.sin(aimPitch) * 0.09) * aimB
            + (chestBaseY - 0.06 + Math.abs(bob) * 0.008) * lowB
            + (chestBaseY - 0.03 + bob * 0.016) * spB;
        rhZ = chestBaseZ
            + (-0.25 + recoilKick * 0.08) * aimB
            + (-0.24) * lowB
            + (-0.23) * spB;

        // Orientação da arma:
        // - aimB: reta para o alvo (-Z) com pitch real!
        // - lowB (parado/andando): segurada com as 2 mãos levemente de lado (~28° p/ esquerda) em guarda baixa!
        // - spB (correndo): segurada com as 2 mãos atravessada de lado no peito (~50° p/ esquerda + cano estável)!
        gunPitch = (aimPitch + recoilKick * 0.42) * aimB + (-0.16) * lowB + (0.14 + bob * 0.04) * spB;
        gunYaw   = (0.04) * aimB + (0.48) * lowB + (0.86 + bob * 0.035) * spB;
        gunRoll  = (0.0) * aimB + (0.10) * lowB + (0.20) * spB;
      } else {
        // Pistolas / Revólver: empunhadura dupla (2 mãos juntas no punho!) tanto mirando quanto parado/correndo
        rhX = 0.05 * aimB + 0.07 * lowB + (0.06 + bob * 0.012) * spB;
        rhY = (chestBaseY + 0.10 + Math.sin(aimPitch) * 0.12) * aimB
            + (chestBaseY - 0.05) * lowB
            + (chestBaseY + 0.00 + bob * 0.015) * spB;
        rhZ = chestBaseZ
            + (-0.36 + recoilKick * 0.07) * aimB
            + (-0.27) * lowB
            + (-0.24) * spB;

        gunPitch = (aimPitch + recoilKick * 0.52) * aimB + (-0.22) * lowB + (0.28 + bob * 0.045) * spB;
        gunYaw   = (0.02) * aimB + (0.22) * lowB + (0.44) * spB;
        gunRoll  = 0.0;
      }

      this.group.getWorldQuaternion(_ikGrpQ);
      _ikGunEuler.set(gunPitch, gunYaw, gunRoll, 'YXZ');
      _ikGunQ.copy(_ikGrpQ).multiply(_postureQLoc.setFromEuler(_ikGunEuler));

      // Converte alvo da palma direita para alvo do osso Wrist.R (recuando o comprimento punho->palma ao longo do eixo do cano!)
      const palmReachR = this._gunOffset.pos ? Math.abs(this._gunOffset.pos[1] || 0.085) : 0.085;
      _ikRightTgt.set(rhX, rhY, rhZ);
      this.group.localToWorld(_ikRightTgt);
      _ikGunFwd.set(0, 0, -1).applyQuaternion(_ikGunQ).normalize();
      _ikRightWristTgt.copy(_ikRightTgt).addScaledVector(_ikGunFwd, -palmReachR * 0.85);
      _ikPoleR.set(0.46, -1.0, 0.34).applyQuaternion(_ikGrpQ).normalize();

      // 1) Resolve Braço Direito levando Wrist.R exatamente atrás da empunhadura!
      this._solveArmWorldIK(b.upperArmR, b.lowerArmR, b.rightHand, _ikRightWristTgt, _ikPoleR);

      // 2) Alinha Wrist.R exatamente para segurar o punho sem torção do clip, mantendo weaponMount no offset calibrado!
      if (b.rightHand.parent) {
        this._saveBonePose(b.rightHand);
        _ikHandQ.copy(_ikGunQ).multiply(this._gunOffsetQuatInv);
        b.rightHand.parent.getWorldQuaternion(_ikParentQ);
        b.rightHand.quaternion.copy(_ikParentQ).invert().multiply(_ikHandQ);
        b.rightHand.updateMatrixWorld(true);
      }
      const gOff = this._gunOffset;
      this.weaponMount.position.set(gOff.pos[0], gOff.pos[1], gOff.pos[2]);
      this.weaponMount.quaternion.copy(this._gunOffsetQuat);
      this.weaponMount.scale.setScalar(gOff.scale || 0.95);
      this.weaponMount.updateMatrixWorld(true);
      this._weaponHoldMode = 'gun_ik';

      // 3) Calcula o ponto exato do guarda-mão (ou punho duplo em pistola) na arma equipada e resolve IK do Braço Esquerdo!
      const activeAsm = (this.weaponMap && weaponId) ? this.weaponMap[weaponId] : null;
      if (isTwoHand) {
        const u = activeAsm && activeAsm.underPos ? activeAsm.underPos : null;
        const fx = u ? THREE.MathUtils.clamp(u.x, -0.04, 0.04) : 0;
        const fy = u ? THREE.MathUtils.clamp(u.y - 0.018, -0.04, 0.055) : 0.005;
        const fz = u ? THREE.MathUtils.clamp(u.z, -0.34, -0.15) : -0.24;
        // Durante a recarga, a mão esquerda desce até o carregador e sobe de volta!
        if (reloading && reloadProgress > 0.10 && reloadProgress < 0.85) {
          const dip = Math.sin(((reloadProgress - 0.10) / 0.75) * Math.PI);
          _ikLeftTgt.set(fx, THREE.MathUtils.lerp(fy, -0.12, dip), THREE.MathUtils.lerp(fz, -0.05, dip));
        } else {
          _ikLeftTgt.set(fx, fy, fz);
        }
      } else {
        // Pistola: mão esquerda envolvendo o punho junto à mão direita!
        if (reloading && reloadProgress > 0.12 && reloadProgress < 0.82) {
          const dip = Math.sin(((reloadProgress - 0.12) / 0.70) * Math.PI);
          _ikLeftTgt.set(-0.02, -0.02 - dip * 0.14, 0.01 + dip * 0.04);
        } else {
          _ikLeftTgt.set(-0.022, -0.016, 0.018);
        }
      }
      this.weaponMount.localToWorld(_ikLeftTgt);
      // Recua levemente do ponto de apoio para o pulso esquerdo (Wrist.L) para a PALMA esquerda envolver o guarda-mão!
      _ikForearmDir.copy(_ikLeftTgt).sub(_ikShoulderL);
      const lDist = _ikForearmDir.length();
      if (lDist > 0.08) {
        _ikForearmDir.divideScalar(lDist);
        _ikLeftWristTgt.copy(_ikLeftTgt).addScaledVector(_ikForearmDir, -0.055);
      } else {
        _ikLeftWristTgt.copy(_ikLeftTgt);
      }
      _ikPoleL.set(-0.48, -1.0, 0.30).applyQuaternion(_ikGrpQ).normalize();
      this._solveArmWorldIK(b.upperArmL, b.lowerArmL, b.leftHand, _ikLeftWristTgt, _ikPoleL);

      // Estabiliza o pulso esquerdo para a mão acompanhar o antebraço sem dobrar para trás durante o Run/Walk
      if (b.leftHand && this._restLeftHand) {
        this._saveBonePose(b.leftHand);
        b.leftHand.quaternion.slerp(this._restLeftHand, 0.85);
        b.leftHand.updateMatrixWorld(true);
      }
    }

    if (p >= 0.005) {
      const wave = isMoving ? Math.sin(crawlPhase || 0) : 0;
      // Ergue tórax e cabeça para olhar e mirar à frente deitado (sem enfiar o rosto/arma no asfalto)
      this._rotateBoneModelAxis(b.torso, 1, 0, 0, -0.22 * p);
      this._rotateBoneModelAxis(b.chest, 1, 0, 0, -0.20 * p);
      this._rotateBoneModelAxis(b.neck, 1, 0, 0, -0.34 * p);
      this._rotateBoneModelAxis(b.head, 1, 0, 0, -0.34 * p);
      this._rotateBoneModelAxis(b.upperArmR, 1, 0, 0, (-0.98 + wave * 0.14) * p);
      this._rotateBoneModelAxis(b.upperArmL, 1, 0, 0, (-1.05 - wave * 0.18) * p);
      this._rotateBoneModelAxis(b.upperLegL, 0, 0, 1, -0.14 * p);
      this._rotateBoneModelAxis(b.upperLegR, 0, 0, 1, 0.14 * p);
      if (isMoving) {
        this._rotateBoneModelAxis(b.lowerLegL, 1, 0, 0, (0.18 + Math.max(0, wave) * 0.34) * p);
        this._rotateBoneModelAxis(b.lowerLegR, 1, 0, 0, (0.18 + Math.max(0, -wave) * 0.34) * p);
      }
    }
  }

  setWeaponHoldMode(mode = 'gun') {
    const nextMode = mode === 'melee' ? 'melee' : 'gun';
    if (this._weaponHoldMode === nextMode) return;
    this._weaponHoldMode = nextMode;
    const off = nextMode === 'melee' ? this._meleeOffset : this._gunOffset;
    this.weaponMount.position.set(off.pos[0], off.pos[1], off.pos[2]);
    this.weaponMount.rotation.set(off.rot[0], off.rot[1], off.rot[2]);
    this.weaponMount.scale.setScalar(off.scale || 0.95);
  }

  _resolveClipName(key) {
    const map = this.meta.clips || {};
    let entry = map[key];
    if (Array.isArray(entry) && entry.length > 0) {
      entry = entry[0];
    }
    if (entry && this.clipsByName.has(entry)) return entry;

    // Fallbacks seguros quando um clip específico não existe no pacote
    const fallbacks = {
      crouchIdle: ['idleGun', 'idle', 'idleNeutral'],
      crouchWalk: ['walk', 'idle'],
      prone: ['idleNeutral', 'idle'],
      jump: ['roll', 'run', 'idle'],
      crawl: ['walk', 'idle'],
      runShoot: ['run', 'idleGunShoot', 'walk'],
      idleGunAim: ['idleGun', 'idle'],
      idleGunShoot: ['idleGunAim', 'idleGun', 'idle'],
      idleMelee: ['idle', 'idleNeutral'],
      runBack: ['walk', 'run'],
      runLeft: ['walk', 'run'],
      runRight: ['walk', 'run']
    };
    if (entry === null) {
      warnOnce(`missing_clip:${this.id}:${key}`, `Clip '${key}' ausente em '${this.id}', usando fallback seguro.`);
    }
    const cands = fallbacks[key] || ['idle', 'idleNeutral', 'walk'];
    for (const c of cands) {
      let fb = map[c];
      if (Array.isArray(fb)) fb = fb[0];
      if (fb && this.clipsByName.has(fb)) return fb;
    }
    const first = this.clipsByName.keys().next().value;
    return first || null;
  }

  _getAction(clipName) {
    if (!clipName || !this.clipsByName.has(clipName)) return null;
    let act = this.actions.get(clipName);
    if (!act) {
      act = this.mixer.clipAction(this.clipsByName.get(clipName));
      this.actions.set(clipName, act);
    }
    return act;
  }

  play(key, { fade = 0.16, loop = THREE.LoopRepeat, clampWhenFinished = false, timeScale = 1.0, variantIndex = null, forceRestart = false } = {}) {
    if (this.disposed) return null;
    let clipName = null;
    const raw = (this.meta.clips || {})[key];
    if (Array.isArray(raw) && raw.length > 0) {
      const idx = variantIndex !== null ? (Math.abs(variantIndex) % raw.length) : 0;
      if (this.clipsByName.has(raw[idx])) clipName = raw[idx];
    }
    if (!clipName) clipName = this._resolveClipName(key);
    if (!clipName) return null;

    const next = this._getAction(clipName);
    if (!next) return null;

    next.setLoop(loop, loop === THREE.LoopOnce ? 1 : Infinity);
    next.clampWhenFinished = !!clampWhenFinished;
    next.timeScale = Number.isFinite(timeScale) ? timeScale : 1.0;

    if (this.activeClipName === clipName && this.activeAction === next && !forceRestart) {
      if (!next.isRunning() && !clampWhenFinished) next.play();
      return next;
    }

    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (this.activeAction && this.activeAction !== next) {
      this.activeAction.crossFadeTo(next, Math.max(0.02, fade), false);
    }
    this.activeAction = next;
    this.activeClipName = clipName;
    return next;
  }

  applyVehiclePosture({ isMoto, carSeat, carLeanAlpha }, vehicle) {
    const frame = vehicle.bodyGroup;
    const b = this.bones;
    if (!b.body) return;
    const driver = carSeat === 0;
    const aiming = !driver && carLeanAlpha > 0.15;
    const seat = vehicle.seatOffsets?.[carSeat];
    if (!seat) return;
    const world = (x, y, z) => frame.localToWorld(new THREE.Vector3(x, y, z));
    this.group.updateWorldMatrix(true, true);
    const hipHeight = isMoto ? (driver ? 0.94 : 1.03) : 0.65;
    const pelvis = world(seat.x + (!isMoto ? seat.side * carLeanAlpha * 0.50 : 0), hipHeight, seat.z);
    const hip = this.group.parent.worldToLocal(b.body.getWorldPosition(new THREE.Vector3()));
    this.group.position.add(this.group.parent.worldToLocal(pelvis).sub(hip));
    if (isMoto && driver) this._rotateBoneModelAxis(b.abdomen || b.torso, 1, 0, 0, 0.62);
    const aimBone = (bone, from, to) => {
      this._saveBonePose(bone);
      const inv = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      const rotation = new THREE.Quaternion().setFromUnitVectors(from.normalize().applyQuaternion(inv), to.normalize().applyQuaternion(inv));
      bone.quaternion.premultiply(rotation);
      bone.updateWorldMatrix(false, true);
    };
    const reach = (upper, lower, end, target, bendPoint) => {
      if (!upper || !lower || !end) return;
      const start = upper.getWorldPosition(new THREE.Vector3());
      const knee = lower.getWorldPosition(new THREE.Vector3());
      const tip = end.getWorldPosition(new THREE.Vector3());
      const first = start.distanceTo(knee), second = knee.distanceTo(tip);
      if (Math.min(first, second) < 0.01) return;
      const tipLocal = lower.worldToLocal(tip.clone());
      const along = target.clone().sub(start);
      const distance = THREE.MathUtils.clamp(along.length(), Math.abs(first - second) + 0.001, first + second - 0.001);
      along.normalize();
      const bend = bendPoint.sub(start);
      bend.addScaledVector(along, -bend.dot(along)).normalize();
      const projection = (first * first + distance * distance - second * second) / (2 * distance);
      const towardKnee = along.clone().multiplyScalar(projection).addScaledVector(bend, Math.sqrt(Math.max(0, first * first - projection * projection)));
      aimBone(upper, knee.sub(start), towardKnee);
      lower.getWorldPosition(knee);
      aimBone(lower, lower.localToWorld(tipLocal.clone()).sub(knee), start.addScaledVector(along, distance).sub(knee));
      if (end.parent !== lower) {
        this._saveBonePose(end);
        end.position.copy(end.parent.worldToLocal(lower.localToWorld(tipLocal)));
      }
    };
    for (const [side, sign, hand] of [['L', -1, b.leftHand], ['R', 1, b.rightHand]]) {
      const footX = seat.x + sign * (isMoto ? 0.25 : 0.14);
      reach(b['upperLeg' + side], b['lowerLeg' + side], b['foot' + side],
        world(footX, isMoto ? (driver ? 0.40 : 0.52) : 0.21, seat.z - (isMoto ? 0.04 : 0.35)),
        world(footX + (isMoto ? sign * 0.18 : 0), hipHeight, seat.z - 1));
      if (aiming) continue;
      const handle = isMoto && driver && vehicle.wheels.find(wheel => wheel.isFront)?.steerPivot;
      let grip = world(seat.x + sign * 0.19, hipHeight + 0.12, seat.z - 0.12);
      if (handle) grip = handle.localToWorld(new THREE.Vector3(sign * 0.31, 0.74, 0.27));
      else if (driver && vehicle.steerWheel) grip = vehicle.steerWheel.localToWorld(new THREE.Vector3(sign * 0.15, 0, 0));
      reach(b['upperArm' + side], b['lowerArm' + side], hand, grip,
        world(seat.x + sign * 0.42, hipHeight, seat.z + 0.18));
    }
  }

  prepareZombieFall() {
    if (this.mixer) this.mixer.stopAllAction();
    this._restorePostureOverrides();

    const meshes = [];
    const bones = new Set();
    this.model.traverseVisible(mesh => {
      if (!mesh.isSkinnedMesh) return;
      meshes.push(mesh);
      for (const bone of mesh.skeleton.bones) bones.add(bone);
    });

    // Zera qualquer offset anterior (ex.: zumbi rastejante) antes de capturar a pose inicial e medir o chão real
    const prevY = this.group.position.y;
    this.group.position.y = 0;
    this.group.rotation.x = 0;
    this.group.updateMatrixWorld(true);
    const groundY = this.group.getWorldPosition(new THREE.Vector3()).y;

    const pose = Array.from(bones, bone => ({
      bone, startPosition: bone.position.clone(), startRotation: bone.quaternion.clone()
    }));
    this._fallStartOffsetY = prevY;

    for (const mesh of meshes) mesh.skeleton.pose();
    this.model.updateMatrixWorld(true);

    // Com o modelo em pé (yawOffset = PI, frente do modelo aponta para -Z do group):
    // ao inclinar group.rotation.x = +PI/2, o eixo -Y do group vai para -Z (horizontal) e -Z do group vai para +Y (cima).
    // Alinha braços, coxas e canelas esticados rente ao chão para nunca ficarem dobrados para o alto!
    const groupQuat = this.group.getWorldQuaternion(new THREE.Quaternion());
    const relaxLimb = (bone, end, gx, gz) => {
      if (!bone || !end || !bone.parent) return;
      bone.parent.updateWorldMatrix(true, false);
      bone.updateMatrixWorld(true);
      const diff = end.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3()));
      if (diff.lengthSq() < 1e-6) return;
      const direction = diff.normalize();
      const target = new THREE.Vector3(gx, -1, gz).normalize().applyQuaternion(groupQuat);
      if (direction.dot(target) < -0.9995) return;
      const worldRotation = bone.getWorldQuaternion(new THREE.Quaternion());
      const inverseParent = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      bone.quaternion.setFromUnitVectors(direction, target).multiply(worldRotation).premultiply(inverseParent);
      bone.updateMatrixWorld(true);
    };
    const b = this.bones;
    relaxLimb(b.upperArmL, b.lowerArmL, -0.34, 0.02);
    relaxLimb(b.lowerArmL, b.leftHand, -0.22, -0.04);
    relaxLimb(b.upperArmR, b.lowerArmR, 0.30, 0.02);
    relaxLimb(b.lowerArmR, b.rightHand, 0.18, -0.04);
    relaxLimb(b.upperLegL, b.lowerLegL, -0.12, 0.0);
    relaxLimb(b.lowerLegL, b.footL, -0.10, -0.02);
    relaxLimb(b.upperLegR, b.lowerLegR, 0.14, 0.0);
    relaxLimb(b.lowerLegR, b.footR, 0.12, -0.02);

    for (const joint of pose) {
      joint.restPosition = joint.bone.position.clone();
      joint.restRotation = joint.bone.quaternion.clone();
    }

    this.group.rotation.x = Math.PI / 2;
    this.group.updateMatrixWorld(true);
    for (const mesh of meshes) mesh.skeleton.update();

    // Mede a altura real da coluna/quadril/pernas na pose deitada para apoiar as costas coladas no chão (zero flutuação!)
    let minBackY = Infinity;
    const backBones = [b.body, b.abdomen, b.torso, b.chest, b.head, b.upperLegL, b.upperLegR, b.lowerLegL, b.lowerLegR];
    const tmpP = new THREE.Vector3();
    for (const jb of backBones) {
      if (!jb) continue;
      const wy = jb.getWorldPosition(tmpP).y;
      if (wy < minBackY) minBackY = wy;
    }
    const parentScale = this.group.parent?.getWorldScale(new THREE.Vector3()).y || 1;
    // O raio do tronco/costas além do osso central é ~0.09m: posiciona minBackY a groundY + 0.09m
    this.fallClearance = Number.isFinite(minBackY)
      ? ((groundY + 0.09) - minBackY) / parentScale
      : 0.09;
    this.fallPose = pose;
  }

  updateZombieFall(progress) {
    if (this.fallSettled) return;
    if (!this.fallPose) this.prepareZombieFall();
    const tilt = THREE.MathUtils.smoothstep(progress, 0, 0.88);
    const relax = THREE.MathUtils.smoothstep(progress, 0.08, 1);
    for (const joint of this.fallPose) {
      joint.bone.position.lerpVectors(joint.startPosition, joint.restPosition, relax);
      joint.bone.quaternion.slerpQuaternions(joint.startRotation, joint.restRotation, relax);
    }
    this.group.rotation.x = tilt * Math.PI / 2;
    const startY = this._fallStartOffsetY || 0;
    this.group.position.y = THREE.MathUtils.lerp(startY, this.fallClearance, tilt);
    if (progress >= 1) {
      this.fallSettled = true;
      this.fallPose = null;
    }
  }

  setTimeScale(scale) {
    if (this.activeAction && Number.isFinite(scale)) {
      this.activeAction.timeScale = scale;
    }
  }

  update(dt) {
    if (this.disposed || !this.mixer) return;
    this._restorePostureOverrides();
    if (Number.isFinite(dt) && dt > 0) {
      this.mixer.update(Math.min(0.12, dt));
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this._savedBonePoses.clear();
    try {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.model);
    } catch (_) {}
    this.actions.clear();
    if (this.group && this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}

export class AssetLibrary {
  constructor() {
    this.version = getAssetVersion();
    this.manifest = null;
    this._manifestPromise = null;
    this.gltfLoader = new GLTFLoader();
    this.objLoader = new OBJLoader();
    this.mtlLoader = new MTLLoader();
    this._glbCache = new Map();
    this._glbPromises = new Map();
    this._weaponCache = new Map();
    this._weaponPromises = new Map();
    this._accessoryCache = new Map();
    this._accessoryPromises = new Map();
    this.loadProgress = { loaded: 0, total: 0 };
  }

  getBoneMapErrors() {
    return Array.from(_boneMapErrors.values());
  }

  isV2() {
    return this.version === 'v2';
  }

  async loadManifest() {
    if (this.manifest) return this.manifest;
    if (this._manifestPromise) return this._manifestPromise;
    this._manifestPromise = fetch(`${V2_BASE_URL}manifest.json`, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} ao carregar manifest.json`);
        return res.json();
      })
      .then((data) => {
        if (!data || !Array.isArray(data.characters) || data.characters.length === 0) {
          throw new Error('manifest.json inválido (sem lista characters)');
        }
        // Valida IDs únicos
        const seen = new Set();
        for (const c of data.characters) {
          if (seen.has(c.id)) warnOnce(`dup_char:${c.id}`, `ID duplicado em manifest.characters: ${c.id}`);
          seen.add(c.id);
        }
        this.manifest = data;
        return data;
      })
      .catch((err) => {
        warnOnce('manifest_err', `Falha ao carregar ${V2_BASE_URL}manifest.json: ${err.message}`);
        this._manifestPromise = null;
        return null;
      });
    return this._manifestPromise;
  }

  getCharacters() {
    return (this.manifest && Array.isArray(this.manifest.characters)) ? this.manifest.characters : [];
  }

  getCharacterMeta(charId) {
    const list = this.getCharacters();
    if (!list.length) return null;
    if (!charId) return list[0];
    const found = list.find((c) => c.id === charId);
    if (found) return found;
    warnOnce(`unknown_char:${charId}`, `Personagem '${charId}' não encontrado no manifesto; usando '${list[0].id}'.`);
    return list[0];
  }

  getZombieMeta(archetypeIdx = 0) {
    const list = (this.manifest && Array.isArray(this.manifest.zombies)) ? this.manifest.zombies : [];
    if (!list.length) return null;
    return list[Math.abs(Math.floor(archetypeIdx)) % list.length];
  }

  getWeaponMeta(weaponId) {
    if (!this.manifest || !this.manifest.weapons) return null;
    const entry = this.manifest.weapons[weaponId];
    if (!entry || entry.fallbackV1 || !entry.file) return null;
    return entry;
  }

  getAccessoryMeta(attId) {
    if (!this.isV2() || !this.manifest || !this.manifest.accessories) return null;
    return this.manifest.accessories[attId] || null;
  }

  async _loadGlbAsset(cacheKey, relFile, boneNormalize = true) {
    if (this._glbCache.has(cacheKey)) return this._glbCache.get(cacheKey);
    if (this._glbPromises.has(cacheKey)) return this._glbPromises.get(cacheKey);

    const urls = [
      `${V2_BASE_URL}${relFile}`,
      `https://raw.githubusercontent.com/GabrielRj6/condado-de-knox/master/public/assets/v2/${relFile}`,
      `https://cdn.jsdelivr.net/gh/GabrielRj6/condado-de-knox@master/public/assets/v2/${relFile}`
    ];
    this.loadProgress.total++;
    const p = (async () => {
      let lastErr = null;
      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = await res.arrayBuffer();
          // Confirma magic header binário 'glTF' (0x46546C67); rejeita ponteiros LFS de 132B ou HTML 404 do preview
          if (buf.byteLength < 64 || new DataView(buf).getUint32(0, true) !== 0x46546C67) {
            throw new Error(`GLB inválido (${buf.byteLength} bytes)`);
          }
          const gltf = await new Promise((resolve, reject) => {
            this.gltfLoader.parse(buf, url.slice(0, url.lastIndexOf('/') + 1), resolve, reject);
          });
          const clipsByName = new Map();
          for (const rawClip of (gltf.animations || [])) {
            const clip = boneNormalize ? normalizeClipTracks(rawClip, gltf.scene) : rawClip;
            clipsByName.set(clip.name, clip);
          }
          const rec = { gltf, clipsByName };
          this._glbCache.set(cacheKey, rec);
          this.loadProgress.loaded++;
          return rec;
        } catch (err) {
          lastErr = err;
        }
      }
      warnOnce(`glb_err:${relFile}`, `Erro ao carregar ${relFile}: ${lastErr && lastErr.message ? lastErr.message : lastErr}`);
      this._glbPromises.delete(cacheKey);
      this.loadProgress.loaded++;
      return null;
    })();
    this._glbPromises.set(cacheKey, p);
    return p;
  }

  async preloadCoreAssets(selectedCharId = 'swat') {
    if (!this.isV2()) return false;
    const m = await this.loadManifest();
    if (!m) return false;
    const tasks = [];
    const ch = this.getCharacterMeta(selectedCharId);
    if (ch) tasks.push(this._loadGlbAsset(`char:${ch.id}`, ch.file, ch.boneNormalize !== false));
    tasks.push(this.loadZombiePack());
    await Promise.allSettled(tasks);
    return true;
  }

  async spawnCharacterInstance(charId) {
    if (!this.isV2()) return null;
    await this.loadManifest();
    const meta = this.getCharacterMeta(charId);
    if (!meta) return null;
    const rec = await this._loadGlbAsset(`char:${meta.id}`, meta.file, meta.boneNormalize !== false);
    if (!rec) return null;

    const model = SkeletonUtils.clone(rec.gltf.scene);
    const group = new THREE.Group();
    group.name = `v2_char_${meta.id}`;
    model.scale.setScalar(meta.scale || 1.0);
    model.rotation.y = meta.yawOffset || 0;
    group.add(model);

    return new RigController({
      id: meta.id,
      meta,
      group,
      model,
      clipsByName: rec.clipsByName,
      isZombie: false
    });
  }

  loadZombiePack() {
    if (!this.zombiePack) {
      this.zombiePack = fetch('/assets/v2/zombies/quaternius-clips.json').then(response => {
        if (!response.ok) throw new Error('Falha ao carregar movimentos Quaternius');
        return response.json();
      }).then(pack => {
        const clips = new Map();
        for (const { name, times, tracks, positions } of pack) {
          const rotations = Object.entries(tracks).map(([bone, values]) =>
            new THREE.QuaternionKeyframeTrack(THREE.PropertyBinding.sanitizeNodeName(bone) + '.quaternion', times, values));
          for (const [bone, values] of Object.entries(positions || {})) {
            rotations.push(new THREE.VectorKeyframeTrack(THREE.PropertyBinding.sanitizeNodeName(bone) + '.position', times, values));
          }
          clips.set(name, new THREE.AnimationClip(name, -1, rotations));
        }
        return clips;
      }).catch(error => {
        this.zombiePack = null;
        warnOnce('zombie_pack', String(error));
        return null;
      });
    }
    return this.zombiePack;
  }

  async spawnZombieInstance(archetypeIdx = 0) {
    if (!this.isV2()) return null;
    await this.loadManifest();
    const meta = this.getZombieMeta(archetypeIdx);
    if (!meta) return null;
    const [rec, clips] = await Promise.all([
      this._loadGlbAsset('zombie:' + meta.id, meta.file, meta.boneNormalize !== false),
      this.loadZombiePack()
    ]);
    if (!rec || !clips) return null;

    const model = SkeletonUtils.clone(rec.gltf.scene);
    // Estes GLBs foram salvos em pose de ação; o retarget usa a pose de bind.
    model.traverse(mesh => { if (mesh.isSkinnedMesh) mesh.skeleton.pose(); });
    const group = new THREE.Group();
    group.name = `v2_zombie_${meta.id}`;
    model.scale.setScalar(meta.scale || 1.0);
    model.rotation.y = meta.yawOffset || 0;
    group.add(model);

    return new RigController({
      id: meta.id,
      meta: { ...meta, clips: { idle: 'ZombieIdle', walk: 'ZombieWalk', run: 'ZombieRun', crawl: 'ZombieCrawl',
        attack: ['ZombieAttack', 'ZombieBite'], hit: 'ZombieIdle' } },
      group,
      model,
      clipsByName: clips,
      isZombie: true
    });
  }

  async loadWeaponObjMtl(weaponId) {
    await this.loadManifest();
    const meta = this.getWeaponMeta(weaponId);
    if (!meta) return null;
    const cacheKey = meta.file;
    if (this._weaponCache.has(cacheKey)) return { obj: this._weaponCache.get(cacheKey), meta };
    if (this._weaponPromises.has(cacheKey)) {
      const obj = await this._weaponPromises.get(cacheKey);
      return obj ? { obj, meta } : null;
    }

    const p = (async () => {
      try {
        const mtlUrl = `${V2_BASE_URL}${meta.mtl}`;
        const objUrl = `${V2_BASE_URL}${meta.file}`;
        const [mtlText, objText] = await Promise.all([
          fetch(mtlUrl).then((r) => { if (!r.ok) throw new Error(`MTL HTTP ${r.status}`); return r.text(); }),
          fetch(objUrl).then((r) => { if (!r.ok) throw new Error(`OBJ HTTP ${r.status}`); return r.text(); })
        ]);
        const materials = this.mtlLoader.parse(mtlText, `${V2_BASE_URL}weapons/`);
        materials.preload();
        const loader = new OBJLoader();
        loader.setMaterials(materials);
        const obj = loader.parse(objText);
        upgradeObjMaterials(obj);
        texturePackWeapon(obj);
        this._weaponCache.set(cacheKey, obj);
        return obj;
      } catch (err) {
        warnOnce(`weapon_err:${weaponId}`, `Falha ao carregar arma v2 '${weaponId}': ${err.message}`);
        this._weaponPromises.delete(cacheKey);
        return null;
      }
    })();

    this._weaponPromises.set(cacheKey, p);
    const obj = await p;
    return obj ? { obj, meta } : null;
  }

  async loadAccessoryObjMtl(attId) {
    if (!this.isV2()) return null;
    await this.loadManifest();
    const meta = this.getAccessoryMeta(attId);
    if (!meta) return null;
    const cacheKey = meta.file;
    if (this._accessoryCache.has(cacheKey)) return this._accessoryCache.get(cacheKey);
    if (this._accessoryPromises.has(cacheKey)) return this._accessoryPromises.get(cacheKey);

    const p = (async () => {
      try {
        const mtlUrl = `${V2_BASE_URL}${meta.mtl}`;
        const objUrl = `${V2_BASE_URL}${meta.file}`;
        const [mtlText, objText] = await Promise.all([
          fetch(mtlUrl).then((r) => { if (!r.ok) throw new Error(`MTL HTTP ${r.status}`); return r.text(); }),
          fetch(objUrl).then((r) => { if (!r.ok) throw new Error(`OBJ HTTP ${r.status}`); return r.text(); })
        ]);
        const materials = this.mtlLoader.parse(mtlText, `${V2_BASE_URL}accessories/`);
        materials.preload();
        const loader = new OBJLoader();
        loader.setMaterials(materials);
        const obj = loader.parse(objText);
        upgradeObjMaterials(obj);
        texturePackWeapon(obj);
        this._accessoryCache.set(cacheKey, obj);
        return obj;
      } catch (err) {
        warnOnce(`acc_err:${attId}`, `Falha ao carregar acessório v2 '${attId}': ${err.message}`);
        this._accessoryPromises.delete(cacheKey);
        return null;
      }
    })();

    this._accessoryPromises.set(cacheKey, p);
    return p;
  }

  setTextureAnisotropy(aniso = 8) {
    const target = Math.max(1, Math.min(16, Math.round(Number(aniso) || 4)));
    _preferredTextureAnisotropy = target;
    for (const tex of packSurfaceMaps.values()) {
      if (tex && tex.isTexture && tex.anisotropy !== target) {
        tex.anisotropy = target;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
      }
    }
  }

  disposeInstance(inst) {
    if (inst && typeof inst.dispose === 'function') {
      inst.dispose();
    }
  }
}

export const assetLibrary = new AssetLibrary();
