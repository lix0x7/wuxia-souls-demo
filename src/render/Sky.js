import * as THREE from 'three';

// 天空：一个包住整个场景的大球，用着色器直接算出渐变、星星、月亮和云。
// 它同时被用来生成环境贴图（PMREM），让场景里的金属、水面能"反射"到天空。

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vDir = world.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
uniform float uMoonSize;
uniform float uStars;
uniform float uClouds;
uniform vec3 uCloudColor;
uniform float uTime;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * noise2(p);
    p = p * 2.03 + 17.1;
    amp *= 0.5;
  }
  return sum;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;

  // 天顶到地平线的渐变，地平线以下压暗
  vec3 sky = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.42));
  sky = mix(uGround, sky, smoothstep(-0.12, 0.015, h));

  // 星星：把球面展开成一张方图，每个格子随机放一颗
  vec2 suv = vec2(atan(dir.z, dir.x) * 0.15915, asin(clamp(h, -1.0, 1.0)) * 0.3183);
  vec2 grid = suv * 260.0;
  vec2 cell = floor(grid);
  vec2 starPos = vec2(hash21(cell), hash21(cell + 31.7));
  float star = smoothstep(0.09, 0.0, length(fract(grid) - starPos)) * step(0.955, hash21(cell + 7.3));
  float twinkle = 0.55 + 0.45 * sin(uTime * 2.5 + hash21(cell + 3.1) * 6.283);
  sky += vec3(0.9, 0.95, 1.0) * star * twinkle * uStars * smoothstep(0.02, 0.3, h);

  // 月亮：一个边缘柔和的圆盘，外面套两层光晕
  float md = dot(dir, normalize(uMoonDir));
  float disc = smoothstep(1.0 - uMoonSize, 1.0 - uMoonSize * 0.75, md);
  float halo = pow(clamp(md, 0.0, 1.0), 90.0) * 0.5 + pow(clamp(md, 0.0, 1.0), 10.0) * 0.12;
  sky += uMoonColor * (disc * 3.0 + halo);

  // 云：把视线方向投影到平面上采样 fbm，随时间缓慢飘动
  vec2 cuv = dir.xz / max(h + 0.22, 0.06);
  float cloud = fbm(cuv * 0.55 + vec2(uTime * 0.008, uTime * 0.004));
  cloud = smoothstep(0.48, 0.78, cloud) * uClouds * smoothstep(0.0, 0.22, h);
  sky = mix(sky, uCloudColor, cloud * 0.9);

  gl_FragColor = vec4(sky, 1.0);
  #include <colorspace_fragment>
}
`;

export class Sky {
  constructor({
    top = 0x0b1a2e,
    horizon = 0x2a4a5e,
    ground = 0x05080c,
    moonDir = new THREE.Vector3(0.3, 0.35, 0.9),
    moonColor = 0xcfe3ff,
    moonSize = 0.0009,
    stars = 1,
    clouds = 0.7,
    cloudColor = 0x1c3040,
  } = {}) {
    this.uniforms = {
      uTop: { value: new THREE.Color(top) },
      uHorizon: { value: new THREE.Color(horizon) },
      uGround: { value: new THREE.Color(ground) },
      uMoonDir: { value: moonDir.clone().normalize() },
      uMoonColor: { value: new THREE.Color(moonColor) },
      uMoonSize: { value: moonSize },
      uStars: { value: stars },
      uClouds: { value: clouds },
      uCloudColor: { value: new THREE.Color(cloudColor) },
      uTime: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }

  update(time) {
    this.uniforms.uTime.value = time;
  }

  // 用 PMREM 把天空烘成一张环境贴图，供 PBR 材质做间接光照
  buildEnvironment(renderer) {
    const envScene = new THREE.Scene();
    const dome = new THREE.Mesh(this.mesh.geometry, this.material);
    dome.frustumCulled = false;
    envScene.add(dome);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = pmrem.fromScene(envScene, 0, 1, 1000);
    pmrem.dispose();
    this.envTarget = target;
    return target.texture;
  }
}
