import * as THREE from 'three';
import { clamp } from '../core/math.js';

// 碰撞体全部是"数学形状"，不参与渲染。角色每帧移动后调用 resolve 把自己推出重叠区域。

// 带朝向的长方体：center 是中心，half 是半边长，yaw 是绕 Y 轴的旋转角
export class BoxCollider {
  constructor(center, half, yaw = 0) {
    this.center = new THREE.Vector3(center.x, center.y, center.z);
    this.half = new THREE.Vector3(half.x, half.y, half.z);
    this.yaw = yaw;
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
  }

  // 世界坐标差 → 盒子局部坐标（旋转 -yaw）
  toLocal(dx, dz) {
    return { x: dx * this.cos - dz * this.sin, z: dx * this.sin + dz * this.cos };
  }

  // 盒子局部坐标 → 世界坐标（旋转 +yaw）
  toWorld(px, pz) {
    return { x: px * this.cos + pz * this.sin, z: -px * this.sin + pz * this.cos };
  }

  contains(point) {
    if (Math.abs(point.y - this.center.y) > this.half.y) return false;
    const l = this.toLocal(point.x - this.center.x, point.z - this.center.z);
    return Math.abs(l.x) <= this.half.x && Math.abs(l.z) <= this.half.z;
  }

  // 把一个站在 pos、半径 radius、高 height 的圆柱体推出盒子。返回是否发生了碰撞
  resolve(pos, radius, height) {
    if (pos.y + height < this.center.y - this.half.y || pos.y > this.center.y + this.half.y) return false;
    const l = this.toLocal(pos.x - this.center.x, pos.z - this.center.z);
    const cx = clamp(l.x, -this.half.x, this.half.x);
    const cz = clamp(l.z, -this.half.z, this.half.z);
    let px = l.x;
    let pz = l.z;

    if (l.x === cx && l.z === cz) {
      // 圆心在盒子内部：沿穿透最浅的那条轴推到盒外
      const pushX = this.half.x - Math.abs(l.x) + radius;
      const pushZ = this.half.z - Math.abs(l.z) + radius;
      if (pushX < pushZ) px = Math.sign(l.x || 1) * (this.half.x + radius);
      else pz = Math.sign(l.z || 1) * (this.half.z + radius);
    } else {
      const dx = l.x - cx;
      const dz = l.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist >= radius) return false;
      const scale = radius / dist;
      px = cx + dx * scale;
      pz = cz + dz * scale;
    }

    const w = this.toWorld(px, pz);
    pos.x = this.center.x + w.x;
    pos.z = this.center.z + w.z;
    return true;
  }
}

// 竖直圆柱：center 在底面中心，向上延伸 height
export class CylinderCollider {
  constructor(center, radius, height) {
    this.center = new THREE.Vector3(center.x, center.y, center.z);
    this.radius = radius;
    this.height = height;
  }

  contains(point) {
    if (point.y < this.center.y || point.y > this.center.y + this.height) return false;
    return Math.hypot(point.x - this.center.x, point.z - this.center.z) <= this.radius;
  }

  resolve(pos, radius, height) {
    if (pos.y + height < this.center.y || pos.y > this.center.y + this.height) return false;
    const dx = pos.x - this.center.x;
    const dz = pos.z - this.center.z;
    const dist = Math.hypot(dx, dz);
    const minDist = this.radius + radius;
    if (dist >= minDist) return false;
    const nx = dist > 1e-6 ? dx / dist : 1;
    const nz = dist > 1e-6 ? dz / dist : 0;
    pos.x = this.center.x + nx * minDist;
    pos.z = this.center.z + nz * minDist;
    return true;
  }
}

// 圆形边界：让角色始终留在圆内（用于擂台边缘）
export class CircleBoundary {
  constructor(center, radius) {
    this.center = new THREE.Vector2(center.x, center.z);
    this.radius = radius;
  }

  resolve(pos, radius) {
    const dx = pos.x - this.center.x;
    const dz = pos.y - this.center.y;
    const dist = Math.hypot(dx, dz);
    const maxDist = this.radius - radius;
    if (dist <= maxDist) return false;
    const scale = maxDist / dist;
    pos.x = this.center.x + dx * scale;
    pos.z = this.center.y + dz * scale;
    return true;
  }
}

// 矩形边界：把坐标夹在范围内
export class RectBoundary {
  constructor(minX, maxX, minZ, maxZ) {
    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;
  }

  resolve(pos, radius) {
    const x = clamp(pos.x, this.minX + radius, this.maxX - radius);
    const z = clamp(pos.z, this.minZ + radius, this.maxZ - radius);
    const hit = x !== pos.x || z !== pos.z;
    pos.x = x;
    pos.z = z;
    return hit;
  }
}

// 一组碰撞体 + 边界，场景持有它，角色和相机都通过它查询
export class ColliderSet {
  constructor() {
    this.colliders = [];
    this.boundaries = [];
  }

  addBox(center, half, yaw = 0) {
    const box = new BoxCollider(center, half, yaw);
    this.colliders.push(box);
    return box;
  }

  addCylinder(center, radius, height) {
    const cylinder = new CylinderCollider(center, radius, height);
    this.colliders.push(cylinder);
    return cylinder;
  }

  addBoundary(boundary) {
    this.boundaries.push(boundary);
    return boundary;
  }

  resolve(pos, radius, height) {
    for (const c of this.colliders) c.resolve(pos, radius, height);
    for (const b of this.boundaries) b.resolve(pos, radius);
  }

  contains(point) {
    for (const c of this.colliders) if (c.contains(point)) return true;
    return false;
  }

  // 相机用：从 origin 沿 dir 步进，遇到碰撞体或地形就返回实际可用的距离
  raycast(origin, dir, maxDist, heightAt) {
    const step = 0.2;
    const p = new THREE.Vector3();
    for (let d = step; d <= maxDist; d += step) {
      p.copy(origin).addScaledVector(dir, d);
      if (this.contains(p) || p.y < heightAt(p.x, p.z) + 0.3) return d - step;
    }
    return maxDist;
  }
}
