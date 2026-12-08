import * as THREE from 'three';

// 程序化纹理：不加载任何图片，全部用噪声在 Canvas 上"画"出来。
// 好处是仓库零资源、可复现，同时能演示法线贴图是如何从高度场推导出来的。

function hash2(ix, iy, seed) {
  let n = (ix * 1619 + iy * 31337 + seed * 1013) & 0x7fffffff;
  n = (n >> 13) ^ n;
  n = (n * (n * n * 60493 + 19990303) + 1376312589) & 0x7fffffff;
  return n / 0x7fffffff;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

// 周期性值噪声：坐标按 period 取模，保证纹理四方连续
function valueNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const wrap = (n) => ((n % period) + period) % period;
  const a = hash2(wrap(xi), wrap(yi), seed);
  const b = hash2(wrap(xi + 1), wrap(yi), seed);
  const c = hash2(wrap(xi), wrap(yi + 1), seed);
  const d = hash2(wrap(xi + 1), wrap(yi + 1), seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

// 分形叠加噪声（fbm）：多个频率逐级加倍、振幅逐级减半的噪声相加
function fbm(u, v, period, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let p = period;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(u * freq * period, v * freq * period, p, seed + o * 17);
    amp *= 0.5;
    freq *= 2;
    p *= 2;
  }
  return sum;
}

// 把像素级函数画到 Canvas 上，再包装成可重复采样的纹理
function paint(size, pixel, { srgb = true, repeat = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, a = 255] = pixel(x / size, y / size, x, y);
      const i = (y * size + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = a;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 由高度场生成法线贴图：对相邻像素求差得到斜率，斜率决定法线偏向
export function normalMapFromHeight(heightFn, size = 256, strength = 2) {
  return paint(size, (u, v) => {
    const dx = heightFn(u + 1 / size, v) - heightFn(u - 1 / size, v);
    const dy = heightFn(u, v + 1 / size) - heightFn(u, v - 1 / size);
    const n = new THREE.Vector3(-dx * strength * size * 0.01, -dy * strength * size * 0.01, 1).normalize();
    return [(n.x * 0.5 + 0.5) * 255, (n.y * 0.5 + 0.5) * 255, (n.z * 0.5 + 0.5) * 255];
  }, { srgb: false });
}

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export function createTextures() {
  const textures = {};

  // 泥土 + 苔藓地面
  const groundHeight = (u, v) => fbm(u, v, 8, 4, 3) * 0.7 + fbm(u, v, 32, 2, 9) * 0.3;
  textures.ground = paint(256, (u, v) => {
    const n = fbm(u, v, 8, 4, 3);
    const moss = fbm(u, v, 4, 3, 11);
    const pebble = fbm(u, v, 48, 2, 5);
    let c = mix3([58, 52, 40], [96, 88, 66], n);
    c = mix3(c, [52, 72, 44], smooth(moss, 0.45, 0.7) * 0.8);
    if (pebble > 0.68) c = mix3(c, [120, 116, 104], 0.6);
    return c;
  }, { repeat: 24 });
  textures.groundNormal = normalMapFromHeight(groundHeight, 256, 1.5);

  // 石板
  const stoneHeight = (u, v) => fbm(u, v, 6, 4, 21) * 0.6 + (fbm(u, v, 24, 2, 23) > 0.6 ? 0.3 : 0);
  textures.stone = paint(256, (u, v) => {
    const n = fbm(u, v, 6, 4, 21);
    const crack = fbm(u, v, 24, 2, 23);
    let c = mix3([70, 72, 74], [128, 130, 128], n);
    if (crack > 0.62) c = mix3(c, [40, 42, 44], 0.7);
    return c;
  }, { repeat: 4 });
  textures.stoneNormal = normalMapFromHeight(stoneHeight, 256, 2);

  // 木头：沿 v 方向的条纹
  textures.wood = paint(256, (u, v) => {
    const grain = Math.sin(v * 60 + fbm(u, v, 8, 3, 31) * 12) * 0.5 + 0.5;
    const n = fbm(u, v, 4, 3, 33);
    return mix3(mix3([54, 36, 24], [92, 64, 40], grain), [40, 28, 20], n * 0.5);
  }, { repeat: 2 });

  // 竹竿：竖向渐变 + 横向竹节
  textures.bamboo = paint(128, (u, v) => {
    const ring = Math.pow(Math.abs(Math.sin(v * Math.PI * 6)), 30);
    const n = fbm(u, v, 8, 3, 41);
    let c = mix3([86, 118, 48], [132, 160, 70], n);
    c = mix3(c, [48, 62, 26], ring);
    return c;
  }, { repeat: 1 });

  // 屋顶瓦片
  textures.roof = paint(128, (u, v) => {
    const row = Math.floor(v * 8);
    const offset = (row % 2) * 0.5;
    const col = (u * 8 + offset) % 1;
    const arc = Math.sin(col * Math.PI);
    const shade = arc * 0.5 + (v * 8 - row) * 0.3;
    const n = fbm(u, v, 8, 2, 51);
    return mix3([34, 38, 44], [78, 84, 92], shade * 0.7 + n * 0.3);
  }, { repeat: 4 });

  // 布料：细密的经纬纹理
  textures.cloth = paint(64, (u, v) => {
    const weave = ((Math.floor(u * 32) + Math.floor(v * 32)) % 2) * 0.12 + fbm(u, v, 8, 2, 61) * 0.2;
    const base = 200 + weave * 255;
    return [base, base, base];
  }, { repeat: 6 });

  // 地裂贴花：径向裂纹，带 alpha
  textures.crack = paint(256, (u, v) => {
    const dx = u - 0.5;
    const dy = v - 0.5;
    const r = Math.sqrt(dx * dx + dy * dy) * 2;
    const angle = Math.atan2(dy, dx);
    const lines = Math.abs(Math.sin(angle * 5 + fbm(u, v, 8, 3, 71) * 4));
    const crack = smooth(lines, 0.92, 1.0) * smooth(r, 1.0, 0.2);
    const a = crack * 255;
    return [20, 16, 14, a];
  }, { srgb: true });

  // 粒子用的柔和圆点
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const sctx = sprite.getContext('2d');
  const gradient = sctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  sctx.fillStyle = gradient;
  sctx.fillRect(0, 0, 64, 64);
  textures.sprite = new THREE.CanvasTexture(sprite);

  // 竹叶：拉长的椭圆
  const leaf = document.createElement('canvas');
  leaf.width = leaf.height = 64;
  const lctx = leaf.getContext('2d');
  lctx.translate(32, 32);
  lctx.rotate(0.6);
  lctx.fillStyle = '#ffffff';
  lctx.beginPath();
  lctx.ellipse(0, 0, 30, 9, 0, 0, Math.PI * 2);
  lctx.fill();
  textures.leaf = new THREE.CanvasTexture(leaf);

  // 草叶：几根从底部向上收尖的细长叶片，带 alpha
  const grass = document.createElement('canvas');
  grass.width = grass.height = 64;
  const gctx = grass.getContext('2d');
  gctx.fillStyle = '#ffffff';
  for (let i = 0; i < 6; i++) {
    const x = 8 + i * 9 + (i % 2) * 3;
    const h = 40 + ((i * 37) % 20);
    const lean = (i % 2 ? 1 : -1) * (6 + (i * 13) % 8);
    gctx.beginPath();
    gctx.moveTo(x - 2.5, 64);
    gctx.quadraticCurveTo(x - 1 + lean * 0.5, 64 - h * 0.6, x + lean, 64 - h);
    gctx.quadraticCurveTo(x + 1 + lean * 0.5, 64 - h * 0.6, x + 2.5, 64);
    gctx.fill();
  }
  textures.grass = new THREE.CanvasTexture(grass);

  return textures;
}

function smooth(x, e0, e1) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
