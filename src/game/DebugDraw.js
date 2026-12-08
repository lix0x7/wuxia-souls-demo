import * as THREE from 'three';
import { hurtboxOf, hitboxOf } from './Combat.js';

// 调试绘制（F3）：把碰撞体、受击盒、攻击盒、危险物画成线框，方便核对判定是否与画面一致。
// 所有线框共用几个单位几何体，每帧清空重建 LineSegments，不做任何物理计算。

export class DebugDraw {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.matCollider = new THREE.LineBasicMaterial({ color: 0x40e0a0 });
    this.matHurt = new THREE.LineBasicMaterial({ color: 0x40a0ff });
    this.matHit = new THREE.LineBasicMaterial({ color: 0xff4040 });
    this.boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.cylGeo = new THREE.EdgesGeometry(new THREE.CylinderGeometry(1, 1, 1, 16));
    this.sphereGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(1, 12, 8));
    this.circleGeo = new THREE.EdgesGeometry(new THREE.CircleGeometry(1, 64));
    this.circleGeo.rotateX(-Math.PI / 2);
  }

  toggle() {
    this.group.visible = !this.group.visible;
  }

  _line(geometry, material, position, scale, yaw = 0) {
    const line = new THREE.LineSegments(geometry, material);
    line.position.copy(position);
    line.scale.set(scale.x, scale.y, scale.z);
    line.rotation.y = yaw;
    this.group.add(line);
  }

  update({ colliders, fighters, hazards }) {
    if (!this.group.visible) return;
    this.group.clear();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (const c of colliders.colliders) {
      if (c.half) {
        p.copy(c.center);
        s.set(c.half.x * 2, c.half.y * 2, c.half.z * 2);
        this._line(this.boxGeo, this.matCollider, p, s, c.yaw);
      } else {
        p.set(c.center.x, c.center.y + c.height / 2, c.center.z);
        s.set(c.radius, c.height, c.radius);
        this._line(this.cylGeo, this.matCollider, p, s);
      }
    }
    for (const b of colliders.boundaries) {
      if (b.radius) {
        p.set(b.center.x, 0.05, b.center.y);
        s.setScalar(b.radius);
        this._line(this.circleGeo, this.matCollider, p, s);
      } else {
        const points = [
          new THREE.Vector3(b.minX, 0.05, b.minZ), new THREE.Vector3(b.maxX, 0.05, b.minZ),
          new THREE.Vector3(b.maxX, 0.05, b.maxZ), new THREE.Vector3(b.minX, 0.05, b.maxZ),
        ];
        this.group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), this.matCollider));
      }
    }
    for (const f of fighters) {
      if (f.dead) continue;
      const h = hurtboxOf(f);
      p.set(h.x, (h.y0 + h.y1) / 2, h.z);
      s.set(h.radius, h.y1 - h.y0, h.radius);
      this._line(this.cylGeo, this.matHurt, p, s);
      if (f.state === 'attack' && f.attack.phase === 'active' && f.attack.def.hit.type === 'sphere') {
        const box = hitboxOf(f, f.attack.def);
        this._line(this.sphereGeo, this.matHit, box.center, new THREE.Vector3().setScalar(box.radius));
      }
    }
    for (const hz of hazards) {
      if (hz.radius !== undefined) {
        p.set(hz.position.x, 0.1, hz.position.z);
        s.setScalar(hz.radius);
        this._line(this.circleGeo, this.matHit, p, s);
      } else {
        this._line(this.sphereGeo, this.matHit, hz.mesh.position, new THREE.Vector3(0.6, 0.6, 0.6));
      }
    }
  }
}
