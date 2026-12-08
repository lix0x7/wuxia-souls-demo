import * as THREE from 'three';
import { makeRimMaterial } from './Materials.js';
import { Cloth } from './Cloth.js';

// 角色骨架：用一组互相嵌套的 Object3D 当作"骨骼"，网格挂在骨骼下面。
// 动画系统每帧只负责给这些骨骼写旋转角，网格会跟着骨骼一起动。
//
// 层级（括号内是相对父级的局部位置）：
// root(脚底) → turn(扭腰) → pitch(绕脚底前后倾) → rollPivot(y=0.6) → body(y=-0.6)
//   → hips(y=0.90) → spine(+0.12) → chest(+0.18) → neck(+0.22) → head(+0.08)
// chest 下挂 armL/armR(±0.2, 0.14, 0) → forearm(−0.28) → hand(−0.26)
// hips 下挂 thighL/thighR(±0.1, 0, 0) → shin(−0.42) → foot(−0.42)

export const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'armL', 'armR', 'forearmL', 'forearmR', 'handL', 'handR',
  'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR',
];

const DEG = Math.PI / 180;
const _world = new THREE.Vector3();

const LOOK_DEFAULTS = {
  clothColor: 0x2b3a4a,
  clothRim: 0x9fd0ff,
  skin: 0xc9a27e,
  hair: 0x14100e,
  scale: 1,
  hat: false,
  helmet: false,
  horns: false,
  redEyes: false,
  shoulderPads: false,
  bladeLength: 0.74,
  bladeColor: 0xb8c0c8,
  bladeRim: 0xbfe4ff,
  bladeRimStrength: 0.8,
  cape: false,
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

    // 每个角色各自持有材质实例，这样受击闪白时不会影响别的角色
    const clothMat = this._own(makeRimMaterial(
      { map: textures.cloth, color: L.clothColor, roughness: 0.9, side: THREE.DoubleSide },
      { color: L.clothRim, strength: 0.35 },
    ));
    const skinMat = this._own(new THREE.MeshStandardMaterial({ color: L.skin, roughness: 0.8 }));
    const hairMat = this._own(new THREE.MeshStandardMaterial({ color: L.hair, roughness: 0.9 }));
    const leatherMat = this._own(new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.85 }));
    const trimMat = this._own(new THREE.MeshStandardMaterial({ color: 0x8a7a5a, roughness: 0.4, metalness: 0.6 }));
    const darkMetalMat = this._own(new THREE.MeshStandardMaterial({ color: 0x2a2c32, roughness: 0.5, metalness: 0.8 }));
    // 锤头用亮一些的钢色，夜色里也能看清轮廓
    const hammerHeadMat = this._own(new THREE.MeshStandardMaterial({ color: 0x8a8e98, roughness: 0.4, metalness: 0.85 }));
    const bladeMat = this._own(makeRimMaterial(
      { color: L.bladeColor, roughness: 0.25, metalness: 1 },
      { color: L.bladeRim, strength: L.bladeRimStrength, power: 3 },
    ));
    const eyeMat = this._own(new THREE.MeshStandardMaterial({
      color: 0x101010, emissive: L.redEyes ? 0xff2020 : 0x000000, emissiveIntensity: 2,
    }));
    this.eyeMat = eyeMat;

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

    this.bones = {};
    const bone = (name, parent, x, y, z) => {
      const o = new THREE.Object3D();
      o.position.set(x, y, z);
      parent.add(o);
      this.bones[name] = o;
      return o;
    };
    const hips = bone('hips', this.body, 0, 0.9, 0);
    const spine = bone('spine', hips, 0, 0.12, 0);
    const chest = bone('chest', spine, 0, 0.18, 0);
    const neck = bone('neck', chest, 0, 0.22, 0);
    const head = bone('head', neck, 0, 0.08, 0);
    const armL = bone('armL', chest, -0.2, 0.14, 0);
    const armR = bone('armR', chest, 0.2, 0.14, 0);
    const forearmL = bone('forearmL', armL, 0, -0.28, 0);
    const forearmR = bone('forearmR', armR, 0, -0.28, 0);
    const handL = bone('handL', forearmL, 0, -0.26, 0);
    const handR = bone('handR', forearmR, 0, -0.26, 0);
    const thighL = bone('thighL', hips, -0.1, 0, 0);
    const thighR = bone('thighR', hips, 0.1, 0, 0);
    const shinL = bone('shinL', thighL, 0, -0.42, 0);
    const shinR = bone('shinR', thighR, 0, -0.42, 0);
    const footL = bone('footL', shinL, 0, -0.42, 0);
    const footR = bone('footR', shinR, 0, -0.42, 0);

    // 躯干
    this._box(hips, 0.3, 0.16, 0.18, clothMat, 0, 0.02, 0);
    this._box(hips, 0.32, 0.05, 0.2, trimMat, 0, 0.08, 0);
    this._box(spine, 0.28, 0.16, 0.17, clothMat, 0, 0.06, 0);
    this._box(chest, 0.36, 0.22, 0.2, clothMat, 0, 0.1, 0);
    this._cylinder(neck, 0.05, 0.06, 0.1, skinMat, 0, 0.03, 0);
    this._sphere(chest, 0.07, clothMat, -0.2, 0.14, 0);
    this._sphere(chest, 0.07, clothMat, 0.2, 0.14, 0);

    // 头部
    const headMesh = this._sphere(head, 0.115, skinMat, 0, 0.12, 0);
    headMesh.scale.set(0.95, 1.1, 1);
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.122, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
    hairCap.position.set(0, 0.13, -0.01);
    head.add(hairCap);
    this._sphere(head, 0.05, hairMat, 0, 0.21, -0.08);
    this._sphere(head, 0.016, eyeMat, -0.045, 0.12, 0.1);
    this._sphere(head, 0.016, eyeMat, 0.045, 0.12, 0.1);

    if (L.headband) {
      const bandMat = this._own(new THREE.MeshStandardMaterial({ color: L.headbandColor, roughness: 0.9 }));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.014, 6, 20), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.1;
      head.add(band);
      const tailMat = this._own(new THREE.MeshStandardMaterial({ color: L.headbandColor, roughness: 0.9, side: THREE.DoubleSide }));
      const tails = new Cloth({ cols: 2, rows: 5, width: 0.08, height: 0.3, material: tailMat, wind: 1.4, damping: 0.95 });
      this.cloths.push({
        cloth: tails,
        anchors: [this._anchor(head, -0.03, 0.02, -0.1), this._anchor(head, 0.03, 0.02, -0.1)],
      });
    }
    if (L.hat) {
      const strawMat = this._own(new THREE.MeshStandardMaterial({ color: 0x8a7a4a, roughness: 0.95 }));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.14, 16), strawMat);
      cone.position.y = 0.2;
      head.add(cone);
      const brim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.012, 6, 24), strawMat);
      brim.rotation.x = Math.PI / 2;
      brim.position.y = 0.14;
      head.add(brim);
    }
    if (L.helmet) {
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), darkMetalMat);
      helm.position.y = 0.14;
      head.add(helm);
      this._box(head, 0.2, 0.05, 0.04, darkMetalMat, 0, 0.06, 0.1);
      if (L.horns) {
        for (const side of [-1, 1]) {
          const horn = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.2, 8), trimMat);
          horn.position.set(side * 0.1, 0.24, 0);
          horn.rotation.z = side * -0.5;
          head.add(horn);
        }
      }
    }

    // 四肢：胶囊体顶端对齐关节，向下悬挂
    this._limb(armL, 0.055, 0.28, clothMat);
    this._limb(armR, 0.055, 0.28, clothMat);
    this._limb(forearmL, 0.05, 0.26, clothMat);
    this._limb(forearmR, 0.05, 0.26, clothMat);
    this._limb(handL, 0.045, 0.1, skinMat);
    this._limb(handR, 0.045, 0.1, skinMat);
    this._limb(thighL, 0.08, 0.42, clothMat);
    this._limb(thighR, 0.08, 0.42, clothMat);
    this._limb(shinL, 0.065, 0.42, leatherMat);
    this._limb(shinR, 0.065, 0.42, leatherMat);
    this._box(footL, 0.1, 0.06, 0.22, leatherMat, 0, -0.02, 0.05);
    this._box(footR, 0.1, 0.06, 0.22, leatherMat, 0, -0.02, 0.05);
    if (L.shoulderPads) {
      for (const side of [-1, 1]) {
        const pad = this._sphere(chest, 0.1, darkMetalMat, side * 0.22, 0.16, 0);
        pad.scale.set(1.2, 0.6, 1.2);
      }
    }

    // 刀和锤同时挂在右手，setWeapon 只切换显示，切换时不重建网格
    this.weapons = {
      blade: this._buildBlade(handR, leatherMat, trimMat, bladeMat, L.bladeLength),
      hammer: this._buildHammer(handR, leatherMat, trimMat, hammerHeadMat),
    };
    this.setWeapon('blade');

    if (L.cape) {
      const cape = new Cloth({ cols: 5, rows: 7, width: 0.5, height: 0.9, material: clothMat, wind: 0.6, damping: 0.96 });
      const anchors = [];
      for (let i = 0; i < 5; i++) anchors.push(this._anchor(chest, -0.2 + i * 0.1, 0.1, -0.12));
      this.cloths.push({ cloth: cape, anchors });
    }

    this.root.scale.setScalar(L.scale);
    this.root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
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
    return this._mesh(parent, new THREE.SphereGeometry(radius, 14, 10), material, x, y, z);
  }

  _cylinder(parent, rTop, rBottom, h, material, x, y, z) {
    return this._mesh(parent, new THREE.CylinderGeometry(rTop, rBottom, h, 10), material, x, y, z);
  }

  _limb(parent, radius, span, material) {
    const length = Math.max(0.01, span - radius * 2);
    const mesh = this._mesh(parent, new THREE.CapsuleGeometry(radius, length, 4, 10), material, 0, -span / 2, 0);
    return mesh;
  }

  _anchor(parent, x, y, z) {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  }

  // 刀：刀刃沿手部 +Z 方向，手部旋转 x=+90 时刀沿手臂延伸
  _buildBlade(hand, leatherMat, trimMat, bladeMat, bladeLen) {
    const weapon = new THREE.Object3D();
    weapon.position.set(0, -0.05, 0);
    hand.add(weapon);
    const handle = this._cylinder(weapon, 0.018, 0.018, 0.22, leatherMat, 0, 0, 0);
    handle.rotation.x = Math.PI / 2;
    this._box(weapon, 0.14, 0.035, 0.03, trimMat, 0, 0, 0.11);
    this._box(weapon, 0.055, 0.012, bladeLen, bladeMat, 0, 0, 0.12 + bladeLen / 2);
    return {
      group: weapon,
      markers: {
        weaponBase: this._anchor(weapon, 0, 0, 0.12),
        weaponMid: this._anchor(weapon, 0, 0, 0.12 + bladeLen * 0.5),
        weaponTip: this._anchor(weapon, 0, 0, 0.12 + bladeLen),
      },
    };
  }

  // 锤：长柄 + 横置锤头，锤头中心在 z=0.9，判定以锤头为球心
  _buildHammer(hand, leatherMat, trimMat, headMat) {
    const weapon = new THREE.Object3D();
    weapon.position.set(0, -0.05, 0);
    hand.add(weapon);
    const handle = this._cylinder(weapon, 0.025, 0.03, 0.95, leatherMat, 0, 0, 0.4);
    handle.rotation.x = Math.PI / 2;
    const collar = this._cylinder(weapon, 0.04, 0.04, 0.06, trimMat, 0, 0, 0.78);
    collar.rotation.x = Math.PI / 2;
    this._box(weapon, 0.32, 0.24, 0.28, headMat, 0, 0, 0.9);
    this._box(weapon, 0.36, 0.07, 0.32, trimMat, 0, 0, 0.9);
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

  // 把动画姿态写到骨骼上。缺失的骨骼视为 0
  applyPose(pose) {
    for (const name of BONES) {
      const r = pose[name];
      this.bones[name].rotation.set((r?.[0] ?? 0) * DEG, (r?.[1] ?? 0) * DEG, (r?.[2] ?? 0) * DEG, 'XYZ');
    }
    this.bones.hips.position.y = 0.9 + (pose.hipsY ?? 0);
    this.turn.rotation.y = (pose.turn ?? 0) * DEG;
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

const _white = new THREE.Color(0xffffff);
