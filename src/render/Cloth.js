import * as THREE from 'three';

// Verlet 布料：把一块布看成由质点组成的网格，相邻质点之间用"固定长度的杆"连接。
// 每帧：1) 按惯性外推位置 2) 反复拉伸杆让它回到原长 3) 固定住被钉住的点。
// 布料网格直接放在世界坐标里，钉点由外部每帧传入（例如头顶、肩膀）。

export class Cloth {
  constructor({
    cols = 4, rows = 6, width = 0.2, height = 0.5, material, gravity = -9.8,
    damping = 0.97, wind = 0.5, iterations = 4,
  }) {
    this.cols = cols;
    this.rows = rows;
    this.gravity = gravity;
    this.damping = damping;
    this.wind = wind;
    this.iterations = iterations;
    this.dx = width / (cols - 1);
    this.dy = height / (rows - 1);

    this.particles = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        this.particles.push({
          pos: new THREE.Vector3((c - (cols - 1) / 2) * this.dx, -r * this.dy, 0),
          prev: new THREE.Vector3((c - (cols - 1) / 2) * this.dx, -r * this.dy, 0),
          pinned: r === 0,
        });
      }
    }
    // 结构约束：横向和纵向相邻质点
    this.constraints = [];
    const index = (r, c) => r * cols + c;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c < cols - 1) this.constraints.push({ a: index(r, c), b: index(r, c + 1), rest: this.dx });
        if (r < rows - 1) this.constraints.push({ a: index(r, c), b: index(r + 1, c), rest: this.dy });
      }
    }

    const geometry = new THREE.BufferGeometry();
    this.positions = new Float32Array(cols * rows * 3);
    const uvs = new Float32Array(cols * rows * 2);
    const indices = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = index(r, c);
        uvs[i * 2] = c / (cols - 1);
        uvs[i * 2 + 1] = 1 - r / (rows - 1);
        if (r < rows - 1 && c < cols - 1) {
          indices.push(i, i + 1, i + cols, i + 1, i + cols + 1, i + cols);
        }
      }
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    this.geometry = geometry;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.initialized = false;
  }

  // 把第 c 列的顶行质点钉在一个世界坐标上
  pinColumn(c, worldPos) {
    const p = this.particles[c];
    p.pos.copy(worldPos);
    p.prev.copy(worldPos);
  }

  // 第一次调用时把整块布摆到钉点下方，避免从原点飞过去
  initialize(anchor) {
    for (const p of this.particles) {
      p.pos.add(anchor);
      p.prev.copy(p.pos);
    }
    this.initialized = true;
  }

  update(dt, time) {
    const step = Math.min(dt, 1 / 30);
    const step2 = step * step;
    const windX = Math.sin(time * 1.7) * this.wind;
    const windZ = Math.cos(time * 1.1 + 0.7) * this.wind * 0.6;

    for (const p of this.particles) {
      if (p.pinned) continue;
      const vx = (p.pos.x - p.prev.x) * this.damping;
      const vy = (p.pos.y - p.prev.y) * this.damping;
      const vz = (p.pos.z - p.prev.z) * this.damping;
      p.prev.copy(p.pos);
      p.pos.x += vx + windX * step2;
      p.pos.y += vy + this.gravity * step2;
      p.pos.z += vz + windZ * step2;
    }

    // 反复拉伸约束：迭代次数越多布越硬
    for (let it = 0; it < this.iterations; it++) {
      for (const c of this.constraints) {
        const a = this.particles[c.a];
        const b = this.particles[c.b];
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dz = b.pos.z - a.pos.z;
        const dist = Math.hypot(dx, dy, dz) || 1e-6;
        const diff = (dist - c.rest) / dist;
        if (a.pinned && b.pinned) continue;
        if (a.pinned) {
          b.pos.x -= dx * diff; b.pos.y -= dy * diff; b.pos.z -= dz * diff;
        } else if (b.pinned) {
          a.pos.x += dx * diff; a.pos.y += dy * diff; a.pos.z += dz * diff;
        } else {
          const half = diff * 0.5;
          a.pos.x += dx * half; a.pos.y += dy * half; a.pos.z += dz * half;
          b.pos.x -= dx * half; b.pos.y -= dy * half; b.pos.z -= dz * half;
        }
      }
    }

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      this.positions[i * 3] = p.pos.x;
      this.positions[i * 3 + 1] = p.pos.y;
      this.positions[i * 3 + 2] = p.pos.z;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
