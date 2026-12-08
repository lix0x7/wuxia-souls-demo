import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Cloth } from '../render/Cloth.js';
import { ParticleSystem } from '../render/Particles.js';
import { makeFogGateMaterial } from '../render/Materials.js';
import { mulberry32 } from '../core/math.js';

// 场景道具：每个函数返回一个 Group（以及它需要的更新函数），场景文件负责摆放和登记碰撞体。

// 地面：一张细分平面，顶点高度由 heightAt 决定
export function createGround(material, size, segments, heightAt) {
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

// 篝火：石圈、柴堆、插在地上的剑、闪烁的点光和火焰粒子
export function createBonfire(materials, textures, { position = new THREE.Vector3() } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  const rng = mulberry32(7);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 + rng() * 0.1, 0), materials.stone);
    rock.position.set(Math.cos(a) * 0.9, 0.1, Math.sin(a) * 0.9);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    rock.castShadow = true;
    group.add(rock);
  }
  for (let i = 0; i < 5; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 7), materials.wood);
    log.rotation.set(Math.PI / 2 - 0.5, (i / 5) * Math.PI * 2, 0);
    log.position.y = 0.2;
    log.castShadow = true;
    group.add(log);
  }
  const sword = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.015), materials.metal);
  blade.position.y = 0.5;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.05), materials.gold);
  guard.position.y = 1.0;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8), materials.leather);
  grip.position.y = 1.12;
  sword.add(blade, guard, grip);
  sword.position.set(0, 0.05, 0);
  sword.rotation.z = 0.12;
  sword.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  group.add(sword);

  const light = new THREE.PointLight(0xff8a3a, 40, 14, 2);
  light.position.set(0, 0.9, 0);
  light.castShadow = true;
  light.shadow.mapSize.set(512, 512);
  light.shadow.bias = -0.01;
  group.add(light);

  const fire = new ParticleSystem(group, { max: 160, texture: textures.sprite, additive: true, gravity: -1.6, renderOrder: 12 });
  const embers = new ParticleSystem(group, { max: 80, texture: textures.sprite, additive: true, gravity: -0.6, renderOrder: 12 });
  const origin = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let emitTimer = 0;
  return {
    group,
    light,
    position: group.position,
    update(dt, time) {
      light.intensity = 36 + Math.sin(time * 11.3) * 5 + Math.sin(time * 23.7) * 3;
      emitTimer -= dt;
      if (emitTimer <= 0) {
        emitTimer = 0.05;
        origin.set(0, 0.35, 0);
        fire.emit({ position: origin, count: 3, color: 0xffd080, color2: 0xff5010, speed: 1.2, spread: 0.5, direction: up, life: 0.7, size: 0.22, jitter: 0.25 });
        origin.set(0, 0.6, 0);
        embers.emit({ position: origin, count: 1, color: 0xffa040, speed: 1.8, spread: 0.8, direction: up, life: 1.6, size: 0.06, jitter: 0.2 });
      }
      fire.update(time);
      embers.update(time);
    },
  };
}

// 石灯笼：基座、柱、灯室（自发光）、灯顶
export function createStoneLantern(materials, { position = new THREE.Vector3(), light = true } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.18, 8), materials.stone);
  base.position.y = 0.09;
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 1.1, 8), materials.stone);
  pillar.position.y = 0.73;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.42), materials.stone);
  box.position.y = 1.46;
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.3), materials.emissive);
  glow.position.y = 1.46;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.3, 4), materials.stone);
  roof.position.y = 1.78;
  roof.rotation.y = Math.PI / 4;
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), materials.stone);
  top.position.y = 1.96;
  group.add(base, pillar, box, glow, roof, top);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  if (light) {
    const lamp = new THREE.PointLight(0xffb060, 14, 9, 2);
    lamp.position.y = 1.46;
    group.add(lamp);
  }
  return group;
}

// 牌坊：两根立柱 + 横梁 + 两层屋顶
export function createPaifang(materials, colliders, { position = new THREE.Vector3(), yaw = 0 } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = yaw;
  const span = 3.6;
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 5.2, 10), materials.wood);
    pillar.position.set(side * span, 2.6, 0);
    pillar.castShadow = true;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.4, 0.9), materials.stone);
    foot.position.set(side * span, 0.2, 0);
    foot.castShadow = true;
    group.add(pillar, foot);
    colliders.addCylinder({ x: position.x + side * span * Math.cos(yaw), y: position.y, z: position.z - side * span * Math.sin(yaw) }, 0.45, 5);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1.2, 0.36, 0.4), materials.wood);
  beam.position.y = 4.6;
  beam.castShadow = true;
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.7, 0.12), materials.banner);
  plaque.position.set(0, 4.0, 0.2);
  group.add(beam, plaque);
  for (const [y, w] of [[5.1, span * 2 + 2.2], [5.9, span * 1.2]]) {
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.5, 0.9, 4), materials.roof);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, 0.35);
    roof.position.y = y;
    roof.castShadow = true;
    group.add(roof);
  }
  return group;
}

// 岩石：随机拉伸的十二面体
export function createRock(materials, rng, { position = new THREE.Vector3(), size = 1 } = {}) {
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), materials.stone);
  rock.position.copy(position);
  rock.position.y += size * 0.35;
  rock.scale.set(1 + rng() * 0.6, 0.6 + rng() * 0.5, 1 + rng() * 0.6);
  rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
  rock.castShadow = true;
  rock.receiveShadow = true;
  return rock;
}

// 雾门：石框 + 一圈竖直的半透明噪声圆柱
export function createFogGate(materials, shared, { position = new THREE.Vector3(), radius = 2.2, height = 3.6, color = 0xbfe8ff } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  const material = makeFogGateMaterial(shared, color);
  const fog = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 40, 1, true), material);
  fog.position.y = height / 2;
  fog.renderOrder = 8;
  group.add(fog);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, height + 0.6, 0.5), materials.stone);
    post.position.set(side * (radius + 0.3), (height + 0.6) / 2, 0);
    post.castShadow = true;
    group.add(post);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(radius * 2 + 1.1, 0.5, 0.6), materials.stone);
  lintel.position.y = height + 0.35;
  lintel.castShadow = true;
  group.add(lintel);
  return group;
}

// 布幡：立杆 + 横杆 + 一块 Verlet 布料，布料顶边钉在横杆上
export function createBanner(materials, { position = new THREE.Vector3(), yaw = 0, color = 0x8c2f2f } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = yaw;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.2, 8), materials.wood);
  pole.position.y = 2.1;
  pole.castShadow = true;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6), materials.wood);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0.6, 3.9, 0);
  bar.castShadow = true;
  group.add(pole, bar);
  const material = new THREE.MeshStandardMaterial({ map: materials.banner.map, color, roughness: 0.95, side: THREE.DoubleSide });
  const cloth = new Cloth({ cols: 5, rows: 7, width: 1.2, height: 1.8, material, wind: 0.9, damping: 0.96 });
  const anchors = [];
  for (let i = 0; i < 5; i++) {
    const a = new THREE.Object3D();
    a.position.set(0.05 + i * 0.28, 3.88, 0);
    group.add(a);
    anchors.push(a);
  }
  const world = new THREE.Vector3();
  return {
    group,
    cloth,
    update(dt, time) {
      group.updateMatrixWorld(true);
      if (!cloth.initialized) cloth.initialize(anchors[0].getWorldPosition(world));
      for (let i = 0; i < anchors.length; i++) cloth.pinColumn(i, anchors[i].getWorldPosition(world));
      cloth.update(dt, time);
    },
  };
}

// 水塘：圆形水面 + 石头围边
export function createPond(materials, waterMaterial, { position = new THREE.Vector3(), radius = 3 } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  const water = new THREE.Mesh(new THREE.CircleGeometry(radius, 40), waterMaterial);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.12;
  water.receiveShadow = true;
  group.add(water);
  const rng = mulberry32(21);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3 + rng() * 0.2, 0), materials.stone);
    rock.position.set(Math.cos(a) * (radius + 0.1), 0.1, Math.sin(a) * (radius + 0.1));
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    rock.castShadow = true;
    group.add(rock);
  }
  return group;
}

// 竹林：竹竿和叶团各用一个 InstancedMesh，一次 draw call 画完几百根竹子。
// 竹竿几何 y∈[0,1]，实例 scale.y = 竹高；叶团几何平移到局部 y=1，实例放在 (竹高 - 1) 处，与竿顶同相位摆动
export function createBambooField(materials, { count, area, rng, heightAt, avoid }) {
  const stalkGeometry = new THREE.CylinderGeometry(0.05, 0.09, 1, 6);
  stalkGeometry.translate(0, 0.5, 0);
  const leafPlane = new THREE.PlaneGeometry(1.6, 1.1);
  const leafParts = [];
  for (let i = 0; i < 3; i++) {
    const p = leafPlane.clone();
    p.rotateY((i / 3) * Math.PI);
    p.rotateZ((i - 1) * 0.5);
    leafParts.push(p);
  }
  const leafGeometry = mergeGeometries(leafParts);
  leafGeometry.translate(0, 1, 0);

  const stalks = new THREE.InstancedMesh(stalkGeometry, materials.bambooWind, count);
  const leaves = new THREE.InstancedMesh(leafGeometry, materials.leafWind, count);
  stalks.castShadow = true;
  leaves.castShadow = true;
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 1, 0);
  let placed = 0;
  let attempts = 0;
  while (placed < count && attempts < count * 4) {
    attempts++;
    const x = area.minX + rng() * (area.maxX - area.minX);
    const z = area.minZ + rng() * (area.maxZ - area.minZ);
    if (avoid(x, z)) continue;
    const h = heightAt(x, z);
    const height = 7 + rng() * 6;
    quat.setFromAxisAngle(axis, rng() * Math.PI * 2);
    pos.set(x, h, z);
    scale.set(1, height, 1);
    matrix.compose(pos, quat, scale);
    stalks.setMatrixAt(placed, matrix);
    pos.set(x, h + height - 1, z);
    scale.set(1, 1, 1);
    matrix.compose(pos, quat, scale);
    leaves.setMatrixAt(placed, matrix);
    placed++;
  }
  stalks.count = placed;
  leaves.count = placed;
  stalks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  const group = new THREE.Group();
  group.add(stalks, leaves);
  return group;
}

// 草丛：两片交叉的平面，底不动顶摆动
export function createGrass(materials, { count, area, rng, heightAt, avoid }) {
  const plane = new THREE.PlaneGeometry(0.5, 0.5);
  const cross = mergeGeometries([plane, plane.clone().rotateY(Math.PI / 2)]);
  const grass = new THREE.InstancedMesh(cross, materials.grassWind, count);
  grass.receiveShadow = true;
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 1, 0);
  let placed = 0;
  let attempts = 0;
  while (placed < count && attempts < count * 4) {
    attempts++;
    const x = area.minX + rng() * (area.maxX - area.minX);
    const z = area.minZ + rng() * (area.maxZ - area.minZ);
    if (avoid(x, z)) continue;
    quat.setFromAxisAngle(axis, rng() * Math.PI);
    pos.set(x, heightAt(x, z) + 0.25, z);
    const s = 0.7 + rng() * 0.8;
    scale.set(s, s, s);
    matrix.compose(pos, quat, scale);
    grass.setMatrixAt(placed, matrix);
    placed++;
  }
  grass.count = placed;
  grass.instanceMatrix.needsUpdate = true;
  return grass;
}

// 石柱：擂台周围的柱子，可附带火盆
export function createPillar(materials, textures, { position = new THREE.Vector3(), height = 6, radius = 0.5, fire = false } = {}) {
  const group = new THREE.Group();
  group.position.copy(position);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.85, radius, height, 10), materials.stone);
  shaft.position.y = height / 2;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.4, radius * 1.6, 0.5, 10), materials.stone);
  base.position.y = 0.25;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.6, 0.4, radius * 2.6), materials.stone);
  cap.position.y = height + 0.2;
  group.add(shaft, base, cap);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  let update = null;
  if (fire) {
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.35, 0.4, 10), materials.darkMetal);
    bowl.position.y = height + 0.6;
    group.add(bowl);
    const light = new THREE.PointLight(0xff6a2a, 30, 16, 2);
    light.position.y = height + 1.2;
    group.add(light);
    const flames = new ParticleSystem(group, { max: 120, texture: textures.sprite, additive: true, gravity: -1.4, renderOrder: 12 });
    const origin = new THREE.Vector3(0, height + 0.8, 0);
    const up = new THREE.Vector3(0, 1, 0);
    let timer = 0;
    update = (dt, time) => {
      light.intensity = 26 + Math.sin(time * 9.1 + position.x) * 5;
      timer -= dt;
      if (timer <= 0) {
        timer = 0.06;
        flames.emit({ position: origin, count: 2, color: 0xffb060, color2: 0xff4010, speed: 1.0, spread: 0.5, direction: up, life: 0.6, size: 0.2, jitter: 0.3 });
      }
      flames.update(time);
    };
  }
  return { group, update };
}
