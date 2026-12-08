import * as THREE from 'three';
import { hurtboxOf } from './Combat.js';

// 危险物：Boss 砸地产生的冲击波（向外扩散的环）和挥刀放出的剑气（飞行月牙）。
// 它们每帧检查一次是否碰到玩家，碰到就调用玩家的 receiveHit。

export class Shockwave {
  constructor(scene, position, { radius = 6, duration = 0.7, damage = 28, owner }) {
    this.position = position.clone();
    this.maxRadius = radius;
    this.duration = duration;
    this.damage = damage;
    this.owner = owner;
    this.t = 0;
    this.radius = 0.5;
    this.hit = false;
    const geometry = new THREE.RingGeometry(0.8, 1, 48);
    geometry.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: 0xff7a3a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.position.copy(position);
    this.mesh.position.y += 0.06;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  update(dt, ctx) {
    this.t += dt;
    const k = this.t / this.duration;
    this.radius = 0.5 + (this.maxRadius - 0.5) * k;
    this.mesh.scale.setScalar(this.radius);
    this.mesh.material.opacity = 0.9 * (1 - k);
    if (!this.hit && ctx.player && !ctx.player.dead) {
      const h = hurtboxOf(ctx.player);
      const d = Math.hypot(h.x - this.position.x, h.z - this.position.z);
      if (Math.abs(d - this.radius) < 0.5 + h.radius) {
        this.hit = true;
        ctx.player.receiveHit(this.owner, { damage: this.damage, poise: 60 });
      }
    }
    return this.t < this.duration;
  }
}

export class SwordWave {
  constructor(scene, position, yaw, { speed = 14, life = 1.2, damage = 26, owner }) {
    this.velocity = new THREE.Vector3(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
    this.life = life;
    this.damage = damage;
    this.owner = owner;
    this.t = 0;
    this.hit = false;
    const geometry = new THREE.RingGeometry(0.3, 0.9, 24, 1, -0.9, 1.8);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: 0xff4a3a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.position.copy(position);
    this.mesh.position.y += 1.0;
    this.mesh.rotation.y = yaw;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  update(dt, ctx) {
    this.t += dt;
    this.mesh.position.addScaledVector(this.velocity, dt);
    this.mesh.rotation.z += dt * 6;
    if (!this.hit && ctx.player && !ctx.player.dead) {
      const h = hurtboxOf(ctx.player);
      const d = Math.hypot(h.x - this.mesh.position.x, h.z - this.mesh.position.z);
      if (d < 0.6 + h.radius && this.mesh.position.y > h.y0 - 0.6 && this.mesh.position.y < h.y1 + 0.6) {
        this.hit = true;
        ctx.player.receiveHit(this.owner, { damage: this.damage, poise: 40 });
      }
    }
    const p = this.mesh.position;
    return this.t < this.life && Math.hypot(p.x, p.z) < 14.5;
  }
}

export class HazardManager {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
  }

  addShockwave(position, owner) {
    this.items.push(new Shockwave(this.scene, position, { owner }));
  }

  addWave(position, yaw, owner) {
    this.items.push(new SwordWave(this.scene, position, yaw, { owner }));
  }

  update(dt, ctx) {
    this.items = this.items.filter((h) => {
      const alive = h.update(dt, ctx);
      if (!alive) {
        this.scene.remove(h.mesh);
        h.mesh.geometry.dispose();
        h.mesh.material.dispose();
      }
      return alive;
    });
  }

  clear() {
    for (const h of this.items) {
      this.scene.remove(h.mesh);
      h.mesh.geometry.dispose();
      h.mesh.material.dispose();
    }
    this.items.length = 0;
  }
}
