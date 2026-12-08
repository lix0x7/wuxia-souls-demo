import * as THREE from 'three';

// 材质库：所有物体共用的材质都从这里创建，避免每个物体各建一份导致着色器重复编译。
// 另外提供两个"着色器注入"工具：边缘光（rim）和风吹摆动（wind）。

export function createSharedUniforms() {
  return { uTime: { value: 0 } };
}

// 给已有标准材质注入边缘光（支持 SkinnedMesh 与普通网格）
export function applyRimToMaterial(material, { color = 0x88ccff, strength = 0.5, power = 2.5 } = {}) {
  const uniforms = {
    uRimColor: { value: new THREE.Color(color) },
    uRimStrength: { value: strength },
    uRimPower: { value: power },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;\nuniform float uRimPower;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float ndv = saturate(dot(normalize(vViewPosition), normal));
          totalEmissiveRadiance += uRimColor * pow(1.0 - ndv, uRimPower) * uRimStrength;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'rim';
  return material;
}

// 边缘光：在片元着色器里按"视线与法线的夹角"给物体轮廓加一层亮边
export function makeRimMaterial(params, rim) {
  return applyRimToMaterial(new THREE.MeshStandardMaterial(params), rim);
}

// 风吹摆动：在顶点着色器里按高度给顶点加位移，越高摆得越大
export function makeWindMaterial(params, shared, { strength = 0.08, base = 0, top = 6, speed = 1.2 } = {}) {
  const material = new THREE.MeshStandardMaterial(params);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uWindStrength = { value: strength };
    shader.uniforms.uWindBase = { value: base };
    shader.uniforms.uWindTop = { value: top };
    shader.uniforms.uWindSpeed = { value: speed };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uWindBase;
        uniform float uWindTop;
        uniform float uWindSpeed;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 windPhase = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
        #else
          vec2 windPhase = vec2(0.0);
        #endif
        float windWeight = smoothstep(uWindBase, uWindTop, position.y);
        float sway = sin(uTime * uWindSpeed + windPhase.x * 0.6 + windPhase.y * 0.4)
                   + 0.4 * sin(uTime * uWindSpeed * 2.7 + position.y * 1.3);
        transformed.x += sway * uWindStrength * windWeight;
        transformed.z += cos(uTime * uWindSpeed * 0.9 + windPhase.y * 0.5) * uWindStrength * 0.7 * windWeight;`,
      );
  };
  material.customProgramCacheKey = () => 'wind';
  return material;
}

export function createMaterials(textures, shared) {
  const materials = {
    ground: new THREE.MeshStandardMaterial({
      map: textures.ground,
      normalMap: textures.groundNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.95,
      metalness: 0,
    }),
    stone: new THREE.MeshStandardMaterial({
      map: textures.stone,
      normalMap: textures.stoneNormal,
      roughness: 0.85,
      metalness: 0.05,
    }),
    wood: new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.8, metalness: 0 }),
    bamboo: new THREE.MeshStandardMaterial({ map: textures.bamboo, roughness: 0.6, metalness: 0 }),
    roof: new THREE.MeshStandardMaterial({ map: textures.roof, roughness: 0.7, metalness: 0.1 }),
    cloth: new THREE.MeshStandardMaterial({ map: textures.cloth, roughness: 0.95, metalness: 0, side: THREE.DoubleSide }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8a8f98, roughness: 0.35, metalness: 0.9 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.8 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xc9a27e, roughness: 0.8, metalness: 0 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x14100e, roughness: 0.9, metalness: 0 }),
    leather: new THREE.MeshStandardMaterial({ color: 0x4a3226, roughness: 0.85, metalness: 0 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xb08d57, roughness: 0.4, metalness: 0.85 }),
    emissive: new THREE.MeshStandardMaterial({ color: 0x201a12, emissive: 0xffb060, emissiveIntensity: 2.2 }),
    leaf: new THREE.MeshStandardMaterial({
      map: textures.leaf,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.8,
      color: 0x7fae5a,
    }),
    grass: new THREE.MeshStandardMaterial({
      map: textures.grass,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.9,
      color: 0x6d8f4e,
    }),
  };

  // 角色用的布料带一点边缘光，逆光时轮廓更清楚
  materials.playerCloth = makeRimMaterial({ color: 0x2b3a4a, roughness: 0.9 }, { color: 0x9fd0ff, strength: 0.35 });
  materials.enemyCloth = makeRimMaterial({ color: 0x4a2a24, roughness: 0.9 }, { color: 0xffb090, strength: 0.3 });
  materials.bossCloth = makeRimMaterial({ color: 0x3a0f14, roughness: 0.85 }, { color: 0xff5a4a, strength: 0.6 });
  materials.blade = makeRimMaterial({ color: 0xb8c0c8, roughness: 0.25, metalness: 1 }, { color: 0xbfe4ff, strength: 0.8, power: 3 });
  materials.bossBlade = makeRimMaterial({ color: 0x6a2020, roughness: 0.3, metalness: 1 }, { color: 0xff3a2a, strength: 1.2, power: 2.5 });

  // 竹竿几何是单位高度（y ∈ [0,1]），实例矩阵再把它拉高，所以权重范围是 0→1
  materials.bambooWind = makeWindMaterial({ map: textures.bamboo, roughness: 0.6 }, shared, { strength: 0.12, base: 0, top: 1, speed: 0.9 });
  // 叶团几何的局部原点上移到 y=1（与竹竿顶端同高），这样叶子和竹竿顶端用同一个摆动相位
  materials.leafWind = makeWindMaterial(
    { map: textures.leaf, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, color: 0x86b45e },
    shared,
    { strength: 0.12, base: 0, top: 1, speed: 0.9 },
  );
  // 草叶是中心在原点的交叉平面，底不动、顶摆动
  materials.grassWind = makeWindMaterial(
    { map: textures.grass, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9, color: 0x6d8f4e },
    shared,
    { strength: 0.06, base: -0.5, top: 0.5, speed: 1.8 },
  );
  materials.banner = new THREE.MeshStandardMaterial({
    map: textures.cloth, color: 0x8c2f2f, roughness: 0.95, metalness: 0, side: THREE.DoubleSide,
  });
  return materials;
}

// 水面：两层滚动的法线噪声叠加出波纹，用菲涅尔混合深水色和天空色，再加高光
export function makeWaterMaterial(textures, shared) {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uNormalMap: { value: textures.groundNormal },
      uDeep: { value: new THREE.Color(0x0a1a22) },
      uSky: { value: new THREE.Color(0x6f93b0) },
      uLightDir: { value: new THREE.Vector3(0.3, 0.6, 0.7) },
    },
  ]);
  uniforms.uTime = shared.uTime;
  const material = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    transparent: true,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uNormalMap;
      uniform vec3 uDeep;
      uniform vec3 uSky;
      uniform vec3 uLightDir;
      varying vec3 vWorld;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      void main() {
        vec2 uv1 = vUv * 18.0 + vec2(uTime * 0.02, uTime * 0.013);
        vec2 uv2 = vUv * 31.0 - vec2(uTime * 0.017, uTime * 0.024);
        vec3 n1 = texture2D(uNormalMap, uv1).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(uNormalMap, uv2).xyz * 2.0 - 1.0;
        vec3 normal = normalize(vec3(n1.xy + n2.xy, 3.0));

        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fresnel = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 3.0);
        vec3 color = mix(uDeep, uSky, fresnel * 0.85 + 0.1);

        vec3 halfDir = normalize(normalize(uLightDir) + viewDir);
        float specular = pow(clamp(dot(normal, halfDir), 0.0, 1.0), 180.0);
        color += vec3(0.9, 0.95, 1.0) * specular * 1.6;

        gl_FragColor = vec4(color, 0.92);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return material;
}

// 雾门：一片竖直的半透明噪声，靠近时像水波一样翻涌
export function makeFogGateMaterial(shared, color = 0xbfe8ff) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uColor: { value: new THREE.Color(color) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        vec2 uv = vUv * vec2(3.0, 4.0);
        float n = noise(uv * 3.0 + vec2(0.0, uTime * 0.35)) * 0.6 + noise(uv * 7.0 - vec2(uTime * 0.2, 0.0)) * 0.4;
        float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.2, vUv.y);
        float alpha = smoothstep(0.35, 0.85, n) * edge * 0.55;
        gl_FragColor = vec4(uColor * (0.6 + n * 0.8), alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  return material;
}
