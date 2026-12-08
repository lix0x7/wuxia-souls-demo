import * as THREE from 'three';
import { clamp, damp, dampAngle, yawOf } from '../core/math.js';

// 第三人称轨道相机：围绕玩家头顶 1.3 米处的焦点旋转，鼠标控制 yaw / pitch。
// 相机与焦点之间做一次步进射线检测，被墙或地形挡住时自动拉近。
// trauma 是 0~1 的"震动强度"，命中时增加，随时间衰减，实际位移与 trauma 的平方成正比。

export class CameraController {
  constructor(camera, colliders, heightAt) {
    this.camera = camera;
    this.colliders = colliders;
    this.heightAt = heightAt;
    this.yaw = 0;
    this.pitch = 0.32;
    this.dist = 5.2;
    this.currentDist = 5.2;
    this.trauma = 0;
    this.shakeTime = 0;
    this.focus = new THREE.Vector3();
    this.dir = new THREE.Vector3();
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  snap() {
    this.currentDist = this.dist;
  }

  update(dt, input, target, { locked, lockTarget, look = true }) {
    if (look) {
      if (locked && lockTarget && !lockTarget.dead) {
        const desired = yawOf(lockTarget.position.x - target.position.x, lockTarget.position.z - target.position.z);
        this.yaw = dampAngle(this.yaw, desired, 5, dt);
        this.pitch = damp(this.pitch, 0.28, 4, dt);
      } else {
        this.yaw -= input.mouse.dx * 0.0024;
        this.pitch = clamp(this.pitch + input.mouse.dy * 0.0024, -0.2, 1.1);
      }
    }
    this.focus.set(target.position.x, target.position.y + 1.3, target.position.z);

    // 从焦点指向相机的方向
    const cp = Math.cos(this.pitch);
    this.dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const hit = this.colliders.raycast(this.focus, this.dir, this.dist, this.heightAt);
    const want = Math.max(0.8, hit);
    // 被挡住时立刻拉近，恢复时缓慢拉远
    this.currentDist = want < this.currentDist ? want : damp(this.currentDist, want, 4, dt);
    this.camera.position.copy(this.focus).addScaledVector(this.dir, this.currentDist);

    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.shakeTime += dt;
    const s = this.trauma * this.trauma;
    if (s > 0) {
      const t = this.shakeTime;
      this.camera.position.x += Math.sin(t * 37) * 0.25 * s;
      this.camera.position.y += Math.sin(t * 43 + 1) * 0.2 * s;
      this.camera.position.z += Math.cos(t * 31) * 0.25 * s;
    }
    this.camera.lookAt(this.focus);
    if (s > 0) this.camera.rotateZ(Math.sin(this.shakeTime * 29) * 0.03 * s);
  }
}
