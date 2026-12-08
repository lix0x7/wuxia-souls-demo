import * as THREE from 'three';

// 刀光：每帧记录刀根和刀尖的世界坐标，把最近 N 个采样点连成一条带状网格（ribbon）。
// 越早的采样点 alpha 越低，于是挥刀时留下一条会渐渐消散的光带。

const VERT = /* glsl */ `
attribute float aAlpha;
varying float vAlpha;
varying vec2 vUv;
void main() {
  vAlpha = aAlpha;
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
varying vec2 vUv;
void main() {
  // 带子左右两侧渐隐，中间最亮
  float edge = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.65, vUv.x);
  gl_FragColor = vec4(uColor, vAlpha * edge * uOpacity);
  #include <colorspace_fragment>
}
`;

export class SwordTrail {
  constructor(scene, { color = 0xcfe8ff, samples = 22, opacity = 0.85 } = {}) {
    this.max = samples;
    this.samples = [];
    this.opacity = opacity;

    const geometry = new THREE.BufferGeometry();
    this.positions = new Float32Array(samples * 2 * 3);
    this.alphas = new Float32Array(samples * 2);
    const uvs = new Float32Array(samples * 2 * 2);
    const indices = [];
    for (let i = 0; i < samples; i++) {
      uvs[i * 4] = 0; uvs[i * 4 + 1] = i / (samples - 1);
      uvs[i * 4 + 2] = 1; uvs[i * 4 + 3] = i / (samples - 1);
      if (i < samples - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.setDrawRange(0, 0);
    this.geometry = geometry;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  push(root, tip, time) {
    this.samples.push({ root: root.clone(), tip: tip.clone(), time });
    if (this.samples.length > this.max) this.samples.shift();
  }

  clear() {
    this.samples.length = 0;
    this.geometry.setDrawRange(0, 0);
  }

  setColor(color) {
    this.material.uniforms.uColor.value.set(color);
  }

  // 每帧调用：丢弃过期采样点，把剩下的写入顶点缓冲
  update(time, lifetime = 0.16) {
    while (this.samples.length && time - this.samples[0].time > lifetime) this.samples.shift();
    const n = this.samples.length;
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const alpha = 1 - (time - s.time) / lifetime;
      this.positions.set([s.root.x, s.root.y, s.root.z], i * 6);
      this.positions.set([s.tip.x, s.tip.y, s.tip.z], i * 6 + 3);
      this.alphas[i * 2] = alpha * 0.2;
      this.alphas[i * 2 + 1] = alpha;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.setDrawRange(0, Math.max(0, (n - 1) * 6));
  }
}
