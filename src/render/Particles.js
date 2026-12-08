import * as THREE from 'three';

// GPU 粒子系统：每个粒子的"出生位置、速度、出生时刻、寿命、大小、颜色"全部放在顶点属性里，
// 顶点着色器根据 (当前时间 - 出生时间) 直接算出粒子此刻的位置。
// CPU 每帧只更新一个 uTime，发射粒子时只写一小段属性，因此可以同时有上千个粒子。

const VERT = /* glsl */ `
attribute vec3 aVelocity;
attribute float aBirth;
attribute float aLife;
attribute float aSize;
attribute vec3 aColor;
attribute float aRotation;
attribute float aSeed;
uniform float uTime;
uniform float uScale;
uniform float uGravity;
varying vec3 vColor;
varying float vAlpha;
varying float vRotation;
void main() {
  float age = uTime - aBirth;
  float t = age / aLife;
  // 抛体运动：位置 = 起点 + 速度 * 时间 + 1/2 * 重力 * 时间²
  vec3 p = position + aVelocity * age + vec3(0.0, -0.5 * uGravity * age * age, 0.0);
  // 轻微的漂浮摆动，让火焰、灰尘不那么机械
  p.x += sin(age * 2.7 + aSeed * 6.28) * 0.1 * t;
  p.z += cos(age * 2.1 + aSeed * 3.14) * 0.1 * t;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float alive = step(0.0, age) * step(age, aLife);
  // 已死亡的粒子推到裁剪空间之外，保证不会被画出来
  if (alive < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  // 点大小随距离衰减：同样大小的粒子，越远越小
  gl_PointSize = aSize * uScale / max(-mv.z, 0.1);
  vAlpha = (1.0 - t) * min(t * 10.0, 1.0);
  vColor = aColor;
  vRotation = aRotation + age * (aSeed - 0.5) * 4.0;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec3 vColor;
varying float vAlpha;
varying float vRotation;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float c = cos(vRotation);
  float s = sin(vRotation);
  uv = mat2(c, -s, s, c) * uv + 0.5;
  float a = texture2D(uMap, uv).a * vAlpha;
  gl_FragColor = vec4(vColor, a);
  #include <colorspace_fragment>
}
`;

export class ParticleSystem {
  constructor(scene, { max = 1024, texture, additive = false, gravity = 9.8, renderOrder = 10 }) {
    this.max = max;
    this.cursor = 0;
    this.time = 0;
    this.gravity = gravity;

    const geometry = new THREE.BufferGeometry();
    this.aPosition = new Float32Array(max * 3);
    this.aVelocity = new Float32Array(max * 3);
    this.aBirth = new Float32Array(max).fill(-1e9);
    this.aLife = new Float32Array(max).fill(1);
    this.aSize = new Float32Array(max);
    this.aColor = new Float32Array(max * 3);
    this.aRotation = new Float32Array(max);
    this.aSeed = new Float32Array(max);

    const attribute = (array, size) => {
      const bufferAttribute = new THREE.BufferAttribute(array, size);
      bufferAttribute.setUsage(THREE.DynamicDrawUsage);
      return bufferAttribute;
    };
    this.attributes = {
      position: attribute(this.aPosition, 3),
      aVelocity: attribute(this.aVelocity, 3),
      aBirth: attribute(this.aBirth, 1),
      aLife: attribute(this.aLife, 1),
      aSize: attribute(this.aSize, 1),
      aColor: attribute(this.aColor, 3),
      aRotation: attribute(this.aRotation, 1),
      aSeed: attribute(this.aSeed, 1),
    };
    for (const [name, attr] of Object.entries(this.attributes)) geometry.setAttribute(name, attr);
    // 粒子位置由着色器计算，CPU 不知道包围盒，直接关闭视锥剔除
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 600 },
        uGravity: { value: gravity },
        uMap: { value: texture },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
    scene.add(this.points);
  }

  // 视口变化时更新"1 米大小的粒子在 1 米外应有多少像素"
  setViewport(height, fovDegrees) {
    this.material.uniforms.uScale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(fovDegrees) / 2));
  }

  // 发射一组粒子。direction + spread 控制喷射方向（spread 0 = 全部同向，1 = 全球随机）
  emit({
    position, count = 8, color = 0xffffff, color2 = null, speed = 2, spread = 1, direction = null,
    life = 0.6, lifeVar = 0.3, size = 0.12, sizeVar = 0.5, jitter = 0.05,
  }) {
    const c1 = new THREE.Color(color);
    const c2 = color2 !== null ? new THREE.Color(color2) : c1;
    const dir = direction ? direction.clone().normalize() : null;
    const start = this.cursor;
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      // 随机单位向量
      let rx = Math.random() * 2 - 1;
      let ry = Math.random() * 2 - 1;
      let rz = Math.random() * 2 - 1;
      const len = Math.hypot(rx, ry, rz) || 1;
      rx /= len; ry /= len; rz /= len;
      if (dir) {
        rx = dir.x + (rx - dir.x) * spread;
        ry = dir.y + (ry - dir.y) * spread;
        rz = dir.z + (rz - dir.z) * spread;
        const l2 = Math.hypot(rx, ry, rz) || 1;
        rx /= l2; ry /= l2; rz /= l2;
      }
      const v = speed * (0.4 + Math.random() * 0.6);
      this.aPosition[i * 3] = position.x + (Math.random() - 0.5) * jitter * 2;
      this.aPosition[i * 3 + 1] = position.y + (Math.random() - 0.5) * jitter * 2;
      this.aPosition[i * 3 + 2] = position.z + (Math.random() - 0.5) * jitter * 2;
      this.aVelocity[i * 3] = rx * v;
      this.aVelocity[i * 3 + 1] = ry * v;
      this.aVelocity[i * 3 + 2] = rz * v;
      this.aBirth[i] = this.time;
      this.aLife[i] = life * (1 + (Math.random() - 0.5) * lifeVar * 2);
      this.aSize[i] = size * (1 + (Math.random() - 0.5) * sizeVar * 2);
      const mix = Math.random();
      this.aColor[i * 3] = c1.r + (c2.r - c1.r) * mix;
      this.aColor[i * 3 + 1] = c1.g + (c2.g - c1.g) * mix;
      this.aColor[i * 3 + 2] = c1.b + (c2.b - c1.b) * mix;
      this.aRotation[i] = Math.random() * 6.28;
      this.aSeed[i] = Math.random();
    }
    this._touch(start, count);
  }

  // 只把本次写入的那一段标记为"需要上传到 GPU"
  _touch(start, count) {
    const end = start + count;
    const ranges = end <= this.max ? [[start, count]] : [[start, this.max - start], [0, end - this.max]];
    for (const attr of Object.values(this.attributes)) {
      for (const [offset, length] of ranges) attr.addUpdateRange(offset * attr.itemSize, length * attr.itemSize);
      attr.needsUpdate = true;
    }
  }

  update(time) {
    this.time = time;
    this.material.uniforms.uTime.value = time;
  }
}
