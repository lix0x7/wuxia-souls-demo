import * as THREE from 'three';

// 后处理管线：场景先画进 HDR 渲染目标，再经过"亮部提取 → 金字塔模糊 → 合成"输出到屏幕。
// 每一个 pass 都是一次"画一个覆盖全屏的矩形"，着色器只负责读取上一张图并计算当前像素。

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// 亮部提取 + 降采样：只保留超过阈值的亮度，供泛光使用
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tDiffuse, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tDiffuse, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float w = smoothstep(uThreshold, uThreshold + 0.6, luma);
  gl_FragColor = vec4(c * w, 1.0);
}
`;

const DOWNSAMPLE_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tDiffuse, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tDiffuse, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c * 0.25, 1.0);
}
`;

// 可分离高斯模糊：一次只沿一个方向模糊，横向 + 纵向两次即可得到二维模糊
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uDirection;
varying vec2 vUv;
void main() {
  vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
  sum += texture2D(tDiffuse, vUv + uDirection * 1.3846).rgb * 0.316216;
  sum += texture2D(tDiffuse, vUv - uDirection * 1.3846).rgb * 0.316216;
  sum += texture2D(tDiffuse, vUv + uDirection * 3.2308).rgb * 0.070270;
  sum += texture2D(tDiffuse, vUv - uDirection * 3.2308).rgb * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// 上采样并叠加：把低一级的模糊结果放大后加到当前级别上，形成由窄到宽的泛光
const UPSAMPLE_FRAG = /* glsl */ `
uniform sampler2D tLow;
uniform sampler2D tHigh;
uniform vec2 uTexel;
uniform float uRadius;
varying vec2 vUv;
void main() {
  vec2 o = uTexel * uRadius;
  vec3 sum = texture2D(tLow, vUv + vec2(-o.x, -o.y)).rgb;
  sum += texture2D(tLow, vUv + vec2(o.x, -o.y)).rgb;
  sum += texture2D(tLow, vUv + vec2(-o.x, o.y)).rgb;
  sum += texture2D(tLow, vUv + vec2(o.x, o.y)).rgb;
  sum *= 0.25;
  gl_FragColor = vec4(sum + texture2D(tHigh, vUv).rgb, 1.0);
}
`;

// 最终合成：泛光叠加、曝光、ACES 色调映射、水墨调色、暗角、受伤红闪、胶片颗粒、黑场
const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uResolution;
uniform float uBloom;
uniform float uExposure;
uniform float uTime;
uniform float uDamage;
uniform float uLowHealth;
uniform float uFade;
varying vec2 vUv;

vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 center = vUv - 0.5;
  float r2 = dot(center, center);

  // 色差：离屏幕中心越远，RGB 三个通道错位越大
  vec2 ca = center * r2 * 0.02;
  vec3 scene;
  scene.r = texture2D(tScene, vUv - ca).r;
  scene.g = texture2D(tScene, vUv).g;
  scene.b = texture2D(tScene, vUv + ca).b;

  vec3 color = scene + texture2D(tBloom, vUv).rgb * uBloom;
  color *= uExposure;
  color = aces(color);

  // 水墨感：降低饱和度并抬高暗部，让画面偏灰调
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luma), color, 0.82);
  color = color * 0.93 + 0.025;

  float vignette = smoothstep(0.95, 0.2, r2 * 1.7);
  color *= mix(1.0, vignette, 0.6);

  float pulse = uLowHealth * (0.5 + 0.5 * sin(uTime * 4.0));
  float red = clamp(uDamage * 0.7 + pulse * 0.3, 0.0, 1.0) * smoothstep(0.05, 0.5, r2 * 2.0);
  color = mix(color, vec3(0.55, 0.04, 0.04), red);

  float grain = hash(vUv * uResolution + fract(uTime) * 100.0) - 0.5;
  color += grain * 0.03;

  color *= 1.0 - uFade;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

export class Pipeline {
  constructor(renderer) {
    this.renderer = renderer;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.passScene = new THREE.Scene();
    this.passScene.add(this.quad);

    const make = (frag, uniforms) => new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: frag,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });

    this.brightMat = make(BRIGHT_FRAG, {
      tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0.8 },
    });
    this.downMat = make(DOWNSAMPLE_FRAG, { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.blurMat = make(BLUR_FRAG, { tDiffuse: { value: null }, uDirection: { value: new THREE.Vector2() } });
    this.upsampleMat = make(UPSAMPLE_FRAG, {
      tLow: { value: null }, tHigh: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 },
    });
    this.compositeMat = make(COMPOSITE_FRAG, {
      tScene: { value: null },
      tBloom: { value: null },
      uResolution: { value: new THREE.Vector2() },
      uBloom: { value: 0.55 },
      uExposure: { value: 1.1 },
      uTime: { value: 0 },
      uDamage: { value: 0 },
      uLowHealth: { value: 0 },
      uFade: { value: 0 },
    });

    this.levels = 3;
    this.sceneTarget = null;
    this.bloomTargets = [];
    this.width = 1;
    this.height = 1;
  }

  setSize(width, height) {
    this.width = width;
    this.height = height;
    this.disposeTargets();

    this.sceneTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 4,
      stencilBuffer: false,
    });

    this.bloomTargets = [];
    for (let i = 0; i < this.levels; i++) {
      const w = Math.max(1, width >> (i + 1));
      const h = Math.max(1, height >> (i + 1));
      const options = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false };
      this.bloomTargets.push({
        a: new THREE.WebGLRenderTarget(w, h, options),
        b: new THREE.WebGLRenderTarget(w, h, options),
        width: w,
        height: h,
      });
    }
    this.compositeMat.uniforms.uResolution.value.set(width, height);
  }

  disposeTargets() {
    this.sceneTarget?.dispose();
    for (const level of this.bloomTargets) {
      level.a.dispose();
      level.b.dispose();
    }
  }

  // 用指定材质画一次全屏矩形，输入纹理写入 tDiffuse
  _pass(material, input, target) {
    if (material.uniforms.tDiffuse) material.uniforms.tDiffuse.value = input;
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.passScene, this.camera);
  }

  _blur(level) {
    const { a, b, width, height } = level;
    this.blurMat.uniforms.uDirection.value.set(1 / width, 0);
    this._pass(this.blurMat, a.texture, b);
    this.blurMat.uniforms.uDirection.value.set(0, 1 / height);
    this._pass(this.blurMat, b.texture, a);
  }

  render(scene, camera) {
    const renderer = this.renderer;
    const [l0, l1, l2] = this.bloomTargets;

    renderer.setRenderTarget(this.sceneTarget);
    renderer.clear();
    renderer.render(scene, camera);

    this.brightMat.uniforms.uTexel.value.set(1 / this.width, 1 / this.height);
    this._pass(this.brightMat, this.sceneTarget.texture, l0.a);
    this._blur(l0);

    this.downMat.uniforms.uTexel.value.set(1 / l0.width, 1 / l0.height);
    this._pass(this.downMat, l0.a.texture, l1.a);
    this._blur(l1);

    this.downMat.uniforms.uTexel.value.set(1 / l1.width, 1 / l1.height);
    this._pass(this.downMat, l1.a.texture, l2.a);
    this._blur(l2);

    this.upsampleMat.uniforms.tLow.value = l2.a.texture;
    this.upsampleMat.uniforms.tHigh.value = l1.a.texture;
    this.upsampleMat.uniforms.uTexel.value.set(1 / l2.width, 1 / l2.height);
    this.upsampleMat.uniforms.uRadius.value = 1;
    this.quad.material = this.upsampleMat;
    renderer.setRenderTarget(l1.b);
    renderer.render(this.passScene, this.camera);

    this.upsampleMat.uniforms.tLow.value = l1.b.texture;
    this.upsampleMat.uniforms.tHigh.value = l0.a.texture;
    this.upsampleMat.uniforms.uTexel.value.set(1 / l1.width, 1 / l1.height);
    this.quad.material = this.upsampleMat;
    renderer.setRenderTarget(l0.b);
    renderer.render(this.passScene, this.camera);

    this.compositeMat.uniforms.tScene.value = this.sceneTarget.texture;
    this.compositeMat.uniforms.tBloom.value = l0.b.texture;
    this.quad.material = this.compositeMat;
    renderer.setRenderTarget(null);
    renderer.render(this.passScene, this.camera);
  }
}
