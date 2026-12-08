import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

// 角色 GLB 模型资源加载与骨骼克隆。
// 模型来源（CC BY 4.0）："Samurai Retainer"、"Ronin"、"Samurai Warrior" by vinish.dev (https://vinish.dev/free-3d-models/)

const MODEL_PATHS = {
  player: 'models/player.glb',
  bandit: 'models/bandit.glb',
  boss: 'models/boss.glb',
};

// GLB 骨骼名与动画系统骨骼名的映射表
const GLB_BONE_MAP = {
  Hips: 'hips',
  Spine: 'spine',
  Chest: 'chest',
  Neck: 'neck',
  Head: 'head',
  UpperArm_L: 'armL',
  LowerArm_L: 'forearmL',
  Hand_L: 'handL',
  UpperArm_R: 'armR',
  LowerArm_R: 'forearmR',
  Hand_R: 'handR',
  UpperLeg_L: 'thighL',
  LowerLeg_L: 'shinL',
  Foot_L: 'footL',
  UpperLeg_R: 'thighR',
  LowerLeg_R: 'shinR',
  Foot_R: 'footR',
};

// 并行预加载所有角色 GLB 模板，并标记共享几何体避免切场景时被销毁
export async function loadCharacterModels() {
  const loader = new GLTFLoader();
  const base = import.meta.env.BASE_URL || './';
  const entries = await Promise.all(
    Object.entries(MODEL_PATHS).map(async ([key, relPath]) => {
      const url = `${base}${relPath}`;
      const start = performance.now();
      console.info(`[CharacterModels] loading model key=${key} url=${url}`);
      try {
        const gltf = await loader.loadAsync(url);
        gltf.scene.traverse((o) => {
          if (o.isMesh && o.geometry) o.geometry.userData.sharedGeometry = true;
        });
        console.info(`[CharacterModels] loaded model key=${key} elapsedMs=${Math.round(performance.now() - start)}`);
        return [key, gltf];
      } catch (err) {
        console.error(`[CharacterModels] failed to load model key=${key} url=${url}`, err);
        throw err;
      }
    }),
  );
  return Object.fromEntries(entries);
}

// 克隆一份带独立 Skeleton 的角色实例，并提取 17 根标准骨骼和 A-pose 上臂夹角
export function cloneCharacterModel(template) {
  const root = cloneSkinned(template.scene);
  const bones = {};
  root.traverse((o) => {
    const mapped = GLB_BONE_MAP[o.name];
    if (mapped) bones[mapped] = o;
  });
  // 从 LowerArm_R 的绑定平移推导 A-pose 相对竖直向下的偏角（约 40°）
  const armOffset = bones.forearmR.position;
  const armAngle = Math.atan2(Math.abs(armOffset.x), Math.max(1e-4, -armOffset.y));
  return { root, bones, armAngle, baseHipsY: bones.hips.position.y };
}
