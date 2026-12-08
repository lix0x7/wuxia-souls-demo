import * as THREE from 'three';
import { applyRimToMaterial, makeRimMaterial } from './Materials.js';
import { cloneCharacterModel } from './CharacterModels.js';
import { Cloth } from './Cloth.js';

// 角色骨架与表现层：加载并克隆带蒙皮（SkinnedMesh）的 GLB 角色模型，
// 将动画系统的 17 根标准骨骼姿态通过四元数共轭基变换重定向到 GLB 的 A-pose 骨架上，
// 同时挂载可切换的刀/锤武器、Verlet 动态布料（披风、头巾）与受击闪白效果。

export const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'armL', 'armR', 'forearmL', 'forearmR', 'handL', 'handR',
  'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR',
];

const DEG = Math.PI / 180;
const _world = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _qPose = new THREE.Quaternion();
const _white = new THREE.Color(0xffffff);

const LOOK_DEFAULTS = {
  clothColor: 0x2b3a4a,
  clothRim: 0x9fd0ff,
  rimStrength: 0.28,
  scale: 1,
  redEyes: false,
  bladeLength: 0.74,
  bladeColor: 0xc4ccd4,
  bladeRim: 0xbfe4ff,
  bladeRimStrength: 0.8,
  cape: false,
  capeWidth: 0.44,
  capeHeight: 0.9,
  capeY: 0.16,
  capeZ: -0.15,
  headband: false,
  headbandColor: 0xb03030,
};

export class CharacterRig {
  constructor(textures, look = {}) {
    const L = { ...LOOK_DEFAULTS, ...look };
    this.look = L;
    this.materials = [];
    this.cloths = [];
    this.scale = L.scale;

    this.root = new THREE.Object3D();
    this.turn = new THREE.Object3D();
    this.pitch = new THREE.Object3D();
    this.rollPivot = new THREE.Object3D();
    this.rollPivot.position.y = 0.6;
    this.body = new THREE.Object3D();
    this.body.position.y = -0.6;
    this.root.add(this.turn);
    this.turn.add(this.pitch);
    this.pitch.add(this.rollPivot);
    this.rollPivot.add(this.body);

    // 克隆独立骨骼实例，并按实测 A-pose 夹角预计算左右臂的基变换四元数
    const cloned = cloneCharacterModel(L.model);
    this.body.add(cloned.root);
    this.bones = cloned.bones;
    this.baseHipsY = cloned.baseHipsY;
    this._qZeroR = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), cloned.armAngle);
    this._qZeroRInv = this._qZeroR.clone().invert();
    this._qZeroL = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -cloned.armAngle);
    this._qZeroLInv = this._qZeroL.clone().invert();

    // 克隆角色网格材质以便独立受击闪白，并注入轻度边缘光提升暗夜轮廓清晰度
    cloned.root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      const cloneMat = (src) => {
        const m = src.clone();
        if (m.isMeshStandardMaterial) {
          applyRimToMaterial(m, { color: L.clothRim, strength: L.rimStrength, power: 2.8 });
          this._own(m);
        }
        return m;
      };
      o.material = Array.isArray(o.material) ? o.material.map(cloneMat) : cloneMat(o.material);
    });

    const clothMat = this._own(makeRimMaterial(
      { map: textures.cloth, color: L.clothColor, roughness: 0.9, side: THREE.DoubleSide },
      { color: L.clothRim, strength: 0.35 },
    ));
    const leatherMat = this._own(new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.85 }));
    const trimMat = this._own(new THREE.MeshStandardMaterial({ color: 0x9c8656, roughness: 0.38, metalness: 0.7 }));
    const hammerHeadMat = this._own(new THREE.MeshStandardMaterial({ color: 0x8a8e98, roughness: 0.38, metalness: 0.88 }));
    const bladeMat = this._own(makeRimMaterial(
      { color: L.bladeColor, roughness: 0.22, metalness: 1 },
      { color: L.bladeRim, strength: L.bladeRimStrength, power: 3 },
    ));
    this.eyeMat = this._own(new THREE.MeshStandardMaterial({
      color: 0x101010, emissive: L.redEyes ? 0xff2020 : 0x000000, emissiveIntensity: 2,
    }));

    // Boss 发光红眼挂在真实头部骨骼的眼部位置
    if (L.redEyes) {
      this._sphere(this.bones.head, 0.015, this.eyeMat, -0.034, 0.105, 0.108);
      this._sphere(this.bones.head, 0.015, this.eyeMat, 0.034, 0.105, 0.108);
    }

    // 玩家红头巾与飘动尾带
    if (L.headband) {
      const bandMat = this._own(new THREE.MeshStandardMaterial({ color: L.headbandColor, roughness: 0.9 }));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.011, 6, 20), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.set(0, 0.13, 0.005);
      this.bones.head.add(band);
      const tailMat = this._own(new THREE.MeshStandardMaterial({ color: L.headbandColor, roughness: 0.9, side: THREE.DoubleSide }));
      const tails = new Cloth({ cols: 2, rows: 5, width: 0.07, height: 0.3, material: tailMat, wind: 1.4, damping: 0.95 });
      this.cloths.push({
        cloth: tails,
        anchors: [this._anchor(this.bones.head, -0.026, 0.12, -0.092), this._anchor(this.bones.head, 0.026, 0.12, -0.092)],
      });
    }

    // 武器挂点：对齐右拳中心，并用 Rz(-armAngle) 抵消绑定姿态偏角，保持刀刃严格沿局部 +Z 延伸
    const weaponMount = new THREE.Object3D();
    weaponMount.position.set(-0.045, -0.055, 0.005);
    weaponMount.quaternion.copy(this._qZeroRInv);
    this.bones.handR.add(weaponMount);

    // 刀和锤同时挂在右手，setWeapon 只切换显示，切换时不重建网格
    this.weapons = {
      blade: this._buildBlade(weaponMount, leatherMat, trimMat, bladeMat, L.bladeLength),
      hammer: this._buildHammer(weaponMount, leatherMat, trimMat, hammerHeadMat),
    };
    this.setWeapon('blade');

    // 动态披风：钉在胸部骨骼背部肩线上
    if (L.cape) {
      const cape = new Cloth({ cols: 5, rows: 7, width: L.capeWidth, height: L.capeHeight, material: clothMat, wind: 0.6, damping: 0.96 });
      const anchors = [];
      for (let i = 0; i < 5; i++) {
        const x = -L.capeWidth / 2 + (L.capeWidth * i) / 4;
        anchors.push(this._anchor(this.bones.chest, x, L.capeY, L.capeZ));
      }
      this.cloths.push({ cloth: cape, anchors });
    }

    this.root.scale.setScalar(L.scale);
    weaponMount.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
    });
  }

  // 登记一个角色专属材质，并记下它原本的自发光，供受击闪白恢复
  _own(material) {
    this.materials.push({ material, emissive: material.emissive.clone(), intensity: material.emissiveIntensity });
    return material;
  }

  _mesh(parent, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  _box(parent, w, h, d, material, x, y, z) {
    return this._mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  }

  _sphere(parent, radius, material, x, y, z) {
    return this._mesh(parent, new THREE.SphereGeometry(radius, 12, 8), material, x, y, z);
  }

  _cylinder(parent, rTop, rBottom, h, material, x, y, z, radialSegments = 10) {
    return this._mesh(parent, new THREE.CylinderGeometry(rTop, rBottom, h, radialSegments), material, x, y, z);
  }

  _anchor(parent, x, y, z) {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  }

  // 弧刃武侠长刀：保留原版 weaponBase/Mid/Tip 标记点位置，确保判定完全一致
  _buildBlade(mount, leatherMat, trimMat, bladeMat, bladeLen) {
    const weapon = new THREE.Object3D();
    mount.add(weapon);

    // 刀柄 + 柄首铜箍
    const handle = this._cylinder(weapon, 0.017, 0.019, 0.24, leatherMat, 0, 0, -0.01);
    handle.rotation.x = Math.PI / 2;
    const pommel = this._cylinder(weapon, 0.022, 0.02, 0.035, trimMat, 0, 0, -0.13);
    pommel.rotation.x = Math.PI / 2;

    // 圆形刀镡（护手盘）与刀镞
    const guard = this._cylinder(weapon, 0.055, 0.055, 0.014, trimMat, 0, 0, 0.11, 16);
    guard.rotation.x = Math.PI / 2;
    const habaki = this._box(weapon, 0.024, 0.04, 0.035, trimMat, 0, 0, 0.13);
    habaki.scale.set(0.8, 1, 1);

    // 刀身：沿 +Z 延伸并带微微背弧与收尖刀锋
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.016);
    shape.quadraticCurveTo(bladeLen * 0.55, -0.024, bladeLen * 0.88, -0.012);
    shape.lineTo(bladeLen, 0.018);
    shape.quadraticCurveTo(bladeLen * 0.55, 0.012, 0, 0.018);
    shape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1 });
    bladeGeo.translate(0, 0, -0.004);
    bladeGeo.rotateY(-Math.PI / 2);
    this._mesh(weapon, bladeGeo, bladeMat, 0, 0, 0.12);

    return {
      group: weapon,
      markers: {
        weaponBase: this._anchor(weapon, 0, 0, 0.12),
        weaponMid: this._anchor(weapon, 0, 0, 0.12 + bladeLen * 0.5),
        weaponTip: this._anchor(weapon, 0, 0, 0.12 + bladeLen),
      },
    };
  }

  // 重型八棱战锤：长柄 + 八棱锤头 + 铜箍 + 尾配重，锤头中心在 z=0.9
  _buildHammer(mount, leatherMat, trimMat, headMat) {
    const weapon = new THREE.Object3D();
    mount.add(weapon);

    const handle = this._cylinder(weapon, 0.022, 0.026, 0.96, leatherMat, 0, 0, 0.4);
    handle.rotation.x = Math.PI / 2;
    this._sphere(weapon, 0.038, trimMat, 0, 0, -0.09);
    const collar = this._cylinder(weapon, 0.038, 0.034, 0.07, trimMat, 0, 0, 0.75);
    collar.rotation.x = Math.PI / 2;

    // 八棱横置锤头 + 两侧打击端面 + 铜箍加固带
    const head = this._cylinder(weapon, 0.13, 0.13, 0.34, headMat, 0, 0, 0.9, 8);
    head.rotation.z = Math.PI / 2;
    for (const side of [-1, 1]) {
      const cap = this._cylinder(weapon, 0.11, 0.135, 0.05, trimMat, side * 0.19, 0, 0.9, 8);
      cap.rotation.z = -side * Math.PI / 2;
    }
    const band = this._cylinder(weapon, 0.142, 0.142, 0.08, trimMat, 0, 0, 0.9, 8);
    band.rotation.z = Math.PI / 2;
    const spike = this._cylinder(weapon, 0.0, 0.045, 0.11, headMat, 0, 0, 1.08, 6);
    spike.rotation.x = Math.PI / 2;

    return {
      group: weapon,
      markers: {
        weaponBase: this._anchor(weapon, 0, 0, 0.1),
        weaponMid: this._anchor(weapon, 0, 0, 0.5),
        weaponTip: this._anchor(weapon, 0, 0, 0.9),
      },
    };
  }

  // 切换当前武器：隐藏其它武器网格，并把判定用的标记点指向新武器
  setWeapon(key) {
    for (const [name, w] of Object.entries(this.weapons)) w.group.visible = name === key;
    this.weapon = key;
    this.markers = this.weapons[key].markers;
  }

  addTo(scene) {
    scene.add(this.root);
    for (const { cloth } of this.cloths) scene.add(cloth.mesh);
  }

  removeFrom(scene) {
    scene.remove(this.root);
    for (const { cloth } of this.cloths) scene.remove(cloth.mesh);
  }

  // 把动画姿态重定向到 GLB 骨骼上：
  // 1) GLB 为标准右手解剖朝向（左 +X / 右 -X），与原动画 X 轴镜像，故 Y/Z 旋转角及 turn 取反；
  // 2) 左右臂为 A-pose 绑定，使用四元数共轭基变换将竖直零位旋转精确映射到 A-pose 骨骼上。
  applyPose(pose) {
    for (const name of BONES) {
      const r = pose[name];
      const rx = (r?.[0] ?? 0) * DEG;
      const ry = -(r?.[1] ?? 0) * DEG;
      const rz = -(r?.[2] ?? 0) * DEG;
      const bone = this.bones[name];
      if (name === 'armR') {
        _qPose.setFromEuler(_euler.set(rx, ry, rz, 'XYZ'));
        bone.quaternion.copy(_qPose).multiply(this._qZeroR);
      } else if (name === 'forearmR' || name === 'handR') {
        _qPose.setFromEuler(_euler.set(rx, ry, rz, 'XYZ'));
        bone.quaternion.copy(this._qZeroRInv).multiply(_qPose).multiply(this._qZeroR);
      } else if (name === 'armL') {
        _qPose.setFromEuler(_euler.set(rx, ry, rz, 'XYZ'));
        bone.quaternion.copy(_qPose).multiply(this._qZeroL);
      } else if (name === 'forearmL' || name === 'handL') {
        _qPose.setFromEuler(_euler.set(rx, ry, rz, 'XYZ'));
        bone.quaternion.copy(this._qZeroLInv).multiply(_qPose).multiply(this._qZeroL);
      } else {
        bone.rotation.set(rx, ry, rz, 'XYZ');
      }
    }
    this.bones.hips.position.y = this.baseHipsY + (pose.hipsY ?? 0);
    this.turn.rotation.y = -(pose.turn ?? 0) * DEG;
    this.pitch.rotation.x = (pose.pitch ?? 0) * DEG;
    this.rollPivot.rotation.x = (pose.roll ?? 0) * DEG;
  }

  setFlash(amount) {
    for (const { material, emissive, intensity } of this.materials) {
      material.emissive.copy(emissive).lerp(_white, amount);
      material.emissiveIntensity = intensity + amount * 1.5;
    }
  }

  setEyeIntensity(value) {
    this.eyeMat.emissiveIntensity = value;
  }

  markerWorld(name, target) {
    return this.markers[name].getWorldPosition(target);
  }

  // 布料网格放在世界坐标里，每帧先用骨骼的世界矩阵求出钉点位置，再模拟布料
  update(dt, time) {
    this.root.updateMatrixWorld(true);
    for (const { cloth, anchors } of this.cloths) {
      if (!cloth.initialized) cloth.initialize(anchors[0].getWorldPosition(_world));
      for (let i = 0; i < anchors.length; i++) cloth.pinColumn(i, anchors[i].getWorldPosition(_world));
      cloth.update(dt, time);
    }
  }
}
