# 《武侠之魂》技术架构与实现详解（教学向）

这份文档以《武侠之魂》这个约 5000 行代码的 Three.js 魂类动作游戏（ACT）Demo 为蓝本，从**第一性原理**出发，系统拆解一个现代 3D 动作游戏是如何运作的。

为了让你既能看懂这个项目的每一行代码，又能建立起通往商业游戏引擎（Unreal / Unity / 自研引擎）的完整知识地图，每一章都会围绕四个问题展开：

1. **为什么需要它**（问题本质）
2. **底层原理是什么**（数学直觉、流程图与关键公式）
3. **本项目怎么实现的**（精确对应源码文件、类名与核心逻辑）
4. **与商业游戏标准做法的异同**（清楚哪些是通用标准技术，哪些是 Demo 级简化）

读完后，你将彻底理解：
- 游戏主循环如何驱动“画面”和“手感”，顿帧为什么不会卡住按键；
- 一个 3D 场景如何经过 PBR、阴影、IBL、HDR、Bloom、ACES 色调映射变成屏幕像素；
- 带骨骼的 3D 模型（GLB `SkinnedMesh`）如何加载、克隆，以及如何用四元数共轭基变换将定制动作重定向到 A-pose 骨架；
- 动作游戏的前摇/判定/后摇、无敌帧、格挡弹反、削韧处决与打击感是如何精密配合的；
- 碰撞、相机防穿墙、AI 状态机、布料物理、GPU 粒子与程序化音频的工程落地方法。

---

## 0. 全局地图：项目架构与目录

### 0.1 技术栈与设计定位

- **核心技术**：原生 JavaScript（ES Module）、Three.js r187、Vite 8、Web Audio API、HTML/CSS HUD。
- **资产策略**：
  - **角色模型**：使用标准 3D 美术资产管线，加载 3 个带 17 根人形骨骼与 PBR 贴图的开源 GLB 蒙皮模型（`public/models/player.glb`、`bandit.glb`、`boss.glb`，CC BY 4.0，来自 vinish.dev）。
  - **场景与音频**：贴图、环境道具、音效与背景音乐全部在运行时程序化生成，方便直观理解噪声贴图、法线推导、GPU 实例化与声音合成原理。
- **两个可玩场景**：
  - **竹林古道**：月夜山道、竹林与草地、篝火、牌坊、石灯笼、水塘、布幡、5 个浪人山贼、通往 Boss 场的雾门。
  - **断崖擂台**：红雾圆台、八根火盆石柱、远山剪影、双阶段 Boss「断崖血刀」。

### 0.2 分层架构图

```mermaid
flowchart TB
  Main["src/main.js 入口"] --> Game["src/game/Game.js 总控编排"]

  subgraph Core["核心层 src/core"]
    Engine["Engine.js 主循环与双轨时间"]
    Input["Input.js 键鼠三态与指针锁定"]
    Audio["Audio.js Web Audio 合成与调度"]
    Math["math.js 阻尼/角度/随机数"]
  end

  subgraph Render["渲染与表现层 src/render"]
    Pipeline["Pipeline.js HDR + Bloom + 合成"]
    Sky["Sky.js 程序化天空 + PMREM IBL"]
    Materials["Materials.js PBR / 边缘光 / 风吹 / 水面 / 雾门"]
    Textures["ProceduralTextures.js 噪声与法线贴图"]
    Models["CharacterModels.js GLB 加载与骨骼克隆"]
    Rig["CharacterRig.js 蒙皮重定向 / 武器 / 闪白"]
    Cloth["Cloth.js Verlet 布料"]
    Particles["Particles.js GPU 粒子"]
    Trail["SwordTrail.js 刀光带"]
  end

  subgraph World["世界与碰撞层 src/world"]
    Colliders["Colliders.js 静态碰撞体与边界"]
    Props["Props.js 道具与植被实例化"]
    Forest["BambooForest.js 竹林古道"]
    Arena["BossArena.js 断崖擂台"]
  end

  subgraph Gameplay["玩法与战斗层 src/game"]
    Weapons["weapons.js 武器模组表"]
    Combat["Combat.js 攻击帧表与判定盒"]
    Anim["Animation.js + animations.js 关键帧播放"]
    Fighter["Fighter.js 战斗状态机基类"]
    Actors["Player.js / Enemy.js / Boss.js"]
    Hazards["Hazards.js 冲击波与剑气"]
    Cam["CameraController.js 轨道相机与震屏"]
    Debug["DebugDraw.js F3 判定线框"]
  end

  subgraph UI["界面层 src/ui"]
    HUD["HUD.js + style.css"]
  end

  Game --> Core
  Game --> Render
  Game --> World
  Game --> Gameplay
  Game --> UI
  Actors --> Fighter
  Fighter --> Combat
  Fighter --> Anim
  Fighter --> Rig
  Rig --> Models
  Rig --> Cloth
  Fighter --> Trail
```

### 0.3 目录索引

```text
index.html                         页面骨架、标题/暂停/死亡/胜利遮罩、HUD DOM
public/models/
  player.glb                       玩家模型（Samurai Retainer，青白武士服，空手）
  bandit.glb                       山贼模型（Ronin，斗笠褐衣浪人，空手）
  boss.glb                         Boss 模型（Samurai Warrior，赤甲角盔武士，空手）
src/
  main.js                          创建 Game 并启动异步初始化
  core/
    Engine.js                      WebGLRenderer、requestAnimationFrame 主循环、时间缩放
    Input.js                       键鼠按住/按下/松开三态与 Pointer Lock
    Audio.js                       Web Audio 实时合成音效、环境音、古筝五声音阶、战鼓
    math.js                        clamp / lerp / smoothstep / damp / dampAngle / mulberry32
  render/
    Pipeline.js                    HDR 渲染目标 → 亮部提取 → 金字塔高斯模糊 → 后处理合成
    Sky.js                         天空穹顶着色器 + PMREM 环境贴图烘焙
    Materials.js                   共享 PBR 材质库、边缘光/风吹着色器注入、水面与雾门着色器
    ProceduralTextures.js          Canvas 2D 值噪声/fbm 贴图与高度场法线贴图推导
    CharacterModels.js             GLTFLoader 并行预加载与 SkeletonUtils 独立骨骼克隆
    CharacterRig.js                SkinnedMesh 骨骼重定向、弧刃长刀/战锤、披风/头巾/闪白
    Cloth.js                       Verlet 积分质点-约束布料模拟
    Particles.js                   GPU 顶点着色器驱动粒子系统（环形缓冲 + 局部上传）
    SwordTrail.js                  动态刀光带（Ribbon Mesh）
  world/
    Colliders.js                   OBB 盒、竖直圆柱、圆形/矩形边界、推出算法与相机步进检测
    Props.js                       篝火、牌坊、石灯笼、岩石、水塘、布幡、实例化竹林与草丛
    BambooForest.js                小怪场景构建与每帧阴影跟随
    BossArena.js                   Boss 擂台场景构建
  game/
    weapons.js                     武器定义表（单刀 / 铁锤）
    Combat.js                      攻击帧数据表、Hitbox / Hurtbox 相交检测
    animations.js                  20+ 套武侠与 Boss 关键帧姿态数据
    Animation.js                   关键帧采样、smoothstep 插值、剪辑交叉混合
    Fighter.js                     角色基类：状态机、攻击三阶段、受击/格挡/弹反/韧性/翻滚
    Player.js / Enemy.js / Boss.js 玩家输入翻译、山贼 FSM AI、Boss 双阶段 AI
    Hazards.js                     Boss 冲击波环与飞行月牙剑气
    CameraController.js            第三人称轨道相机、目标锁定、防穿墙、Trauma² 震屏
    DebugDraw.js                   F3 实时线框调试器
    Game.js                        全局状态机、异步初始化、场景切换与显存释放、事件分发
  ui/
    HUD.js / style.css             纯 DOM HUD（血条、体力、Boss 血条、锁定准星、提示横幅）
```

---

## 1. 时间、主循环与数学基石

### 1.1 游戏主循环与双轨时间（`Engine.js`）

普通网页只在用户点击时响应事件；3D 游戏则像电影放映机，每秒必须刷新 60 次以上。`Engine._loop` 通过浏览器提供的 `requestAnimationFrame` 在每次屏幕垂直同步前驱动一帧：

```js
// src/core/Engine.js
const rawDt = Math.min(this.timer.getDelta(), 1 / 30);
let scale = this.timeScale * this.slowMotion;
if (this.hitStopTimer > 0) {
  this.hitStopTimer -= rawDt;
  scale *= 0.05;
}
const dt = rawDt * scale;
this.elapsed += dt;
this.onUpdate?.(dt, rawDt);
this.onRender?.();
```

这里藏着三个极其关键的工程设计：

1. **为什么把 `rawDt` 封顶在 `1 / 30` 秒？**
   假设用户把浏览器切到后台 5 秒再切回来，`getDelta()` 会返回 `5.0`。如果直接拿 `5.0` 去乘移动速度 `5.6 m/s`，角色这一帧会瞬间瞬移 `28` 米，直接穿透所有墙体和边界。截断到 `1/30` 秒相当于“切后台时自动暂停推进”，保证单步位移永远可控。
2. **为什么要拆分 `rawDt`（真实时间）与 `dt`（游戏时间）？**
   动作游戏极度依赖**顿帧（Hit-stop）**和**慢动作（Slow-motion）**：刀劈中敌人那一刻，把时间流速降到 `5%` 持续 `0.06` 秒，或弹反成功后降到 `30%` 持续 `0.5` 秒。
   - 如果只有一个时间，顿帧倒计时自己也会变慢 20 倍，而且 UI 淡入淡出、红闪衰减、慢动作恢复都会卡死；
   - 双轨制下，角色动画/位移/AI 吃 `dt`，而顿帧计时器、慢动作计时器、黑场淡入淡出、受伤红闪衰减、HUD 横幅吃 `rawDt`，并且**输入照常采集**——玩家在顿帧瞬间按翻滚或下一刀依然灵敏响应。
3. **教学对比：可变步长 vs 固定步长**
   本项目直接用可变步长 `dt` 推进逻辑，代码最简、高刷屏（120Hz/144Hz）画面顺滑。代价是物理积分（Verlet 布料、击退衰减）在不同帧率下会有细微偏差。商业引擎通常使用 **Fixed Timestep + Accumulator**（例如逻辑与物理恒定以 `1/60s` 步进，渲染层用剩余时间在前后两个物理状态间插值），确保 30fps 和 240fps 的手感与物理结果逐比特一致。

### 1.2 帧率无关的指数阻尼（`math.js`）

游戏里处处都需要平滑过渡：相机跟随、角色转身、障碍消失后镜头缓缓拉远。初学者最容易踩的坑是写：

```js
// 错误写法：帧率越高追得越快（120Hz 下速度是 60Hz 的两倍！）
value = lerp(value, target, 0.1);
```

正确解法是连续微分方程 $\frac{dx}{dt} = -\lambda (x - x_{\text{target}})$ 的解析解：

$$x(t + \Delta t) = \text{lerp}\left(x(t),\ x_{\text{target}},\ 1 - e^{-\lambda \Delta t}\right)$$

`src/core/math.js` 将其封装为两个核心函数：

```js
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const dampAngle = (a, b, lambda, dt) => a + shortestAngle(a, b) * (1 - Math.exp(-lambda * dt));
```

- 无论帧率是 30、60 还是 144，只要经过相同的真实秒数，剩余距离衰减的比例完全一致（$\lambda$ 越大响应越快，典型值 `4~14`）。
- 角度插值必须先通过 `shortestAngle` 把差值折回 $(-\pi, \pi]$，否则从 `350°` 转到 `10°` 时角色会原地逆向转一大圈 `340°`。

### 1.3 输入三态模型与指针锁定（`Input.js`）

浏览器原生键盘事件（`keydown`）在按住不放时会持续触发自动重复，不适合直接写进游戏逻辑。`Input.js` 把键鼠事件抽象为游戏引擎标准的**三态快照**：

| 状态集合 | 语义 | 典型用法 |
|---|---|---|
| `down`（`isDown` / `mouseDown`） | 当前帧一直按住 | WASD 持续移动、按住 Shift 疾跑、按住 F 持续格挡 |
| `pressed`（`wasPressed` / `mousePressed`） | **仅在按下那一帧为真** | 鼠标左键起招、空格翻滚、Tab 切武器、Q 切换锁定 |
| `released` | 仅在松开那一帧为真 | 蓄力释放等扩展需求 |

- `keydown` 中过滤 `if (e.repeat) return;`，确保按住按键不会反复触发 `pressed`。
- 每一帧逻辑全部跑完后，**必须在最后调用 `input.endFrame()`**，清空 `pressed`、`released` 和当帧鼠标增量 `mouse.dx / dy`。
- 窗口失焦（`blur`）或退出指针锁定（`pointerlockchange`）时立即清空 `down`，防止“切出窗口后角色一直卡死朝一个方向狂奔”的经典 Bug。

### 1.4 一帧的精确执行顺序（`Game._step`）

一帧之内各系统的执行顺序绝不是随意的，它们存在严格的因果依赖：

```text
 1. 更新全局时间 uTime、黑场淡入淡出 fade、慢动作计时 slowMotionTimer
 2. 处理目标锁定（Q 键）与脱锁距离检查（> 18m）
 3. 更新玩家：读输入 → 切状态 → 推状态机 → 位移/击退 → 碰撞推出 → 贴地 → 写骨骼 → 模拟布料 → 采刀光
 4. 消费玩家事件队列 → 播音效、发粒子、触发顿帧/震屏/换武器反馈
 5. 依次更新每个山贼和 Boss（同样推进状态机并消费事件）
 6. 更新危险物（Boss 冲击波环、飞行剑气）并检测是否命中玩家
 7. 更新场景（天空时间、篝火火焰、布幡布料、阴影正交相机跟随玩家新位置）
 8. 更新 GPU 粒子时间 uniform
 9. 更新相机（此时玩家位置已尘埃落定，否则相机永远落后角色一帧产生抖动！）
10. 处理场景交互提示（篝火休息 / 雾门切场 / 拾取掉落侠义）
11. 同步后处理 uniform、HUD DOM、音频排程、F3 调试线框、胜负状态检查
12. input.endFrame() 清空本帧边沿输入
```

---

## 2. 从 3D 世界到屏幕像素——现代实时渲染管线

### 2.1 为什么要 HDR 与线性空间光照？

肉眼与现实世界的光照强度没有 `1.0` 的上限：月光可能是 `2.6`，篝火火芯可能是 `5.0`，Boss 狂暴的红眼自发光是 `5.0`。
但普通显示器每个像素的 RGB 通道只能接受 `[0, 1]` 范围的非线性 sRGB 值。

如果直接把场景画到 8-bit 屏幕缓冲：
- 所有超过 `1.0` 的高光全部被粗暴截断成纯白 `(1, 1, 1)`，火焰内部失去黄→橙→白的层次；
- 光照计算如果在 sRGB 非线性空间做加法，暗部和亮部混合在物理上是错误的（会发灰发脏）。

因此现代游戏（包括本项目）遵循严格的**线性 HDR 渲染流**：

```text
sRGB 颜色贴图 ──(采样时自动解码)──▶ 线性空间 PBR 光照计算
                                        │
                                        ▼
                      HDR 离屏缓冲 (HalfFloat 16-bit, 4x MSAA)
                                        │
                     ┌──────────────────┴──────────────────┐
                     ▼                                     ▼
            多级金字塔 Bloom                          主场景纹理
                     └──────────────────┬──────────────────┘
                                        ▼
                  合成着色器：色差 → Bloom → 曝光 → ACES 色调映射
                            → 水墨调色 → 暗角 → 受伤红晕 → 颗粒 → 黑场
                                        │
                                        ▼
                       #include <colorspace_fragment> (转 sRGB)
                                        │
                                        ▼
                                   显示到屏幕
```

注意在 `Engine.js` 中我们做了两处对应配置：
- `antialias: false`：因为主场景先画进离屏 RenderTarget，画布本身的抗锯齿不起作用；真正的抗锯齿是在 `Pipeline.js` 的 `sceneTarget` 上设 `samples: 4`（WebGL2 离屏 4x MSAA）。
- `renderer.toneMapping = THREE.NoToneMapping`：关闭渲染器自带色调映射，把 Tone Mapping 统一推迟到后处理合成着色器的末尾，确保 Bloom 提取的是未经压缩的真实 HDR 亮度。

### 2.2 金字塔泛光（Mip-Chain Bloom）与可分离高斯模糊（`Pipeline.js`）

夜景氛围的核心灵魂是**泛光（Bloom）**——让灯笼、篝火、月亮、刀光和 Boss 红眼向周围渗出柔和光晕。

`Pipeline.js` 实现了与商业引擎（如 Unity URP / Unreal）同源的三级降采样-上采样金字塔 Bloom：

1. **亮部提取（`BRIGHT_FRAG`）**：以 2×2 降采样读取 HDR 场景图，用 Rec.709 亮度公式 `luma = dot(c, vec3(0.2126, 0.7152, 0.0722))` 过滤出亮度超过阈值 `0.8` 的像素（并用 `smoothstep(0.8, 1.4, luma)` 做软过渡避免亮边闪烁），其余像素变黑。
2. **三级降采样 + 可分离高斯模糊（`DOWNSAMPLE_FRAG` + `BLUR_FRAG`）**：
   - 把亮部图逐级长宽减半（`1/2 → 1/4 → 1/8`），每一级都做一次**横向 5-tap 高斯模糊** + 一次**纵向 5-tap 高斯模糊**。
   - **为什么拆成横纵两次？** 数学上二维高斯核可分解为两个一维高斯核的外积：$G(x,y) = G(x) \cdot G(y)$。做一次 9×9 二维卷积每像素需采样 81 次，拆成横纵各一次只需要 $9+9=18$ 次（配合硬件双线性过滤技巧，本项目 5 次纹理采样就等价于 9-tap 高斯核），性能提升数倍。
   - 低分辨率级别（`1/8`）上同样半径的模糊，放大回全屏后就形成极大范围的柔和外晕；高分辨率级别（`1/2`）则保留紧贴光源的锐利内晕。
3. **上采样累加（`UPSAMPLE_FRAG`）**：从最小级 `L2` 逐级双线性放大并叠加回 `L1 → L0`，得到从窄到宽自然衰减的多层光晕。

### 2.3 最终合成着色器（`COMPOSITE_FRAG`）

每一帧最后画一个覆盖 NDC `[-1, 1]` 的全屏矩形，按精确顺序叠加电影感与游戏反馈：

| 顺序 | 效果 | 数学/工程意图 |
|---|---|---|
| 1 | **色差（Chromatic Aberration）** | R/B 通道沿距屏幕中心矢量 `center * r² * 0.02` 反向偏移，模拟镜头边缘轻微色散 |
| 2 | **Bloom 叠加 & 曝光** | `color = (scene + bloom * 0.55) * 1.1` |
| 3 | **ACES Filmic 色调映射** | Narkowicz 拟合公式 $\frac{x(2.51x+0.03)}{x(2.43x+0.59)+0.14}$，将 $[0, \infty)$ 平滑压缩到 $[0, 1]$，高光自然滚降并略带胶片对比度 |
| 4 | **东方水墨调色** | 饱和度降至 `0.82` 并略抬暗部（`color * 0.93 + 0.025`），压出沉郁古风影调 |
| 5 | **暗角（Vignette）** | 压暗四角，将视觉焦点锁在屏幕中央角色与敌人身上 |
| 6 | **受击红闪 & 低血脉动** | 受击瞬间 `uDamage = 1` 按 `rawDt` 衰减；血量 `< 30%` 时按 `sin(uTime * 4)` 呼吸泛红 |
| 7 | **胶片颗粒（Film Grain）** | 每帧随机微小噪声（`±0.015`），视觉上打散暗夜渐变区域的 8-bit 色带（Banding） |
| 8 | **黑场转场 & sRGB 编码** | 乘 `1 - uFade` 实现切场景淡出淡入，最后经 `#include <colorspace_fragment>` 转成 sRGB |

### 2.4 光照、阴影与 IBL 环境反射

#### PBR 材质（`MeshStandardMaterial`）
PBR（基于物理的渲染）的核心是能量守恒——物体反射的光不能超过入射光。你只需要按物理属性描述表面：
- `map`（反照率）：物体固有色（必须标为 `SRGBColorSpace`）。
- `normalMap`（法线贴图）：切线空间法线扰动，让低模平面展现细腻凹凸（**绝不能标为 sRGB**，它存的是向量而非颜色）。
- `roughness`（粗糙度）：`0` 为镜面、`1` 为粗糙漫反射。
- `metalness`（金属度）：非金属高光接近光源色；金属几乎无漫反射，镜面高光带自身金属色调。
- `emissive`（自发光）：直接叠加到出射光，常搭配 HDR > 1.0 触发 Bloom。

#### 三类光源的分工
- **`DirectionalLight`（月光）**：平行光，充当主光源并投射全局阴影。
- **`PointLight`（篝火、石灯笼、擂台火盆）**：点光源，按物理平方反比衰减（`decay: 2`），提供暖色局部照明与冷月光形成冷暖对比。
- **`HemisphereLight`（半球环境底光）**：按表面法线 Y 分量在“天色”和“地色”间插值，给背光面提供层次，避免背阴处死黑一片。

#### 阴影贴图与“跟随玩家的局部阴影视锥”
阴影贴图（Shadow Map）本质是**两趟渲染**：
1. 先把相机放到光源位置，只渲染所有 `castShadow = true` 物体的深度，生成一张深度图（`2048×2048`，低画质为 `1024×1024`）。
2. 正式从玩家相机渲染时，把每个片元投影回光源空间，比较“当前片元到光源的距离”和“深度图记录的最近遮挡距离”——更远就说明在阴影里。

本项目在阴影上做了三项标准工程调优：
- **PCF 软阴影（`PCFShadowMap`）**：对深度图周围像素多次采样求平均，消除锯齿状硬边。
- **双偏移消痤疮（`bias = -0.0005`, `normalBias = 0.02`）**：由于深度图分辨率有限，表面容易错误判定“自己挡住了自己”产生条纹（Shadow Acne）；沿法线与深度略微偏移即可根除。
- **紧凑跟随视锥（`BambooForest.update`）**：竹林全长 66 米，如果让一张 `2048×2048` 阴影图覆盖整张地图，阴影会非常糊。本项目把正交阴影相机范围锁紧在 `±25m`，每帧跟随玩家位置平移——这样玩家周围永远享有极高密度的清晰阴影（这就是商业引擎级联阴影 CSM 第一级的核心思想）。

#### IBL 环境反射（`Sky.buildEnvironment`）
如果没有间接环境反射，金属刀刃（`metalness: 1`）在背光面会黑得像塑料。项目启动场景时，先将程序化天空穹顶渲染到立方体贴图，再用 Three.js 的 `PMREMGenerator` 按不同粗糙度预过滤成一张环境贴图赋给 `scene.environment`。此后所有 PBR 材质自动获得来自天空的间接光与金属反射。

---

## 3. 自定义着色器、GPU 粒子与 Draw Call 优化

### 3.1 着色器注入：`onBeforeCompile`（`Materials.js`）

标准 PBR 着色器有上千行光照/阴影/IBL/雾效代码，为了加一个小特效（比如角色边缘光或竹子随风摇曳）去重写整套 PBR 得不偿失。Three.js 提供了 `onBeforeCompile` 钩子，允许在编译 GLSL 前通过 `#include` 锚点精确注入代码：

1. **菲涅尔边缘光（`applyRimToMaterial` / `makeRimMaterial`）**
   在片元着色器的 `#include <emissivemap_fragment>` 之后注入：
   ```glsl
   float ndv = saturate(dot(normalize(vViewPosition), normal));
   totalEmissiveRadiance += uRimColor * pow(1.0 - ndv, uRimPower) * uRimStrength;
   ```
   **物理直觉**：当视线几乎平行于物体轮廓切线时，`dot(viewDir, normal) ≈ 0`，`1 - ndv ≈ 1`，轮廓便泛出一圈亮边。这项技法同时作用在所有角色的 GLB 蒙皮材质与刀刃上，让暗夜中的敌我轮廓一目了然。
2. **风吹顶点摆动（`makeWindMaterial`）**
   在顶点着色器的 `#include <begin_vertex>` 之后注入：
   - 用 `smoothstep(uWindBase, uWindTop, position.y)` 保证根部纹丝不动、梢部摆幅最大；
   - 在实例化绘制（`#ifdef USE_INSTANCING`）下，读取 `instanceMatrix[3].xz`（每棵竹子/每丛草的世界坐标）作为正弦相位偏移，于是整片竹林会翻涌出连绵起伏的风浪，而不是所有竹子齐刷刷同频晃动。
3. **着色器缓存键（`customProgramCacheKey`）**
   为注入的材质返回统一的缓存键（`'rim'` / `'wind'`），让共用相同逻辑的材质共享同一份 GPU Shader Program，避免画面首帧卡顿（Shader Stutter）。

> **教学补充**：`onBeforeCompile` 是 Three.js 生态特有的实用折中方案；在 Unity/Unreal 等商业引擎中，这类扩展通过材质节点图（Shader Graph）或结构化 Shader 变体系统完成，不依赖字符串替换。

### 3.2 天空、水面与雾门着色器

- **天空穹顶（`Sky.js`）**：半径 600m 的 `BackSide` 大球，关闭深度写入与雾效。片元着色器仅凭视线方向 `normalize(vDir)` 实时算出四层内容：天顶-地平线渐变、球面展开网格散列的闪烁星空、基于点积的双层光晕月亮、投影到天空平面的 fbm 流动云层。
- **水塘水面（`makeWaterMaterial`）**：对同一张法线贴图以两组互质的 UV 缩放与速度（`18x` 与 `31x`）反向滚动叠加，合成自然水波法线；用菲涅尔公式 `pow(1 - N·V, 3)` 混合深水青黑与天空蓝灰（俯看水深、平看反光）；最后用 Blinn-Phong 半程向量 `pow(N·H, 180)` 算出锐利的月光碎波高光。
- **雾门（`makeFogGateMaterial`）**：两层不同速度与尺度的噪声叠加翻涌，边缘 `smoothstep` 柔化，配合 `AdditiveBlending`（加法混合）呈现魂类标志性的发光雾墙。

### 3.3 GPU 驱动粒子系统（`Particles.js`）

篝火火星、劈砍火花、飙血、飘落竹叶、擂台余烬都由同一套 `ParticleSystem` 渲染。如果每帧在 CPU 遍历上千个粒子更新坐标并整块上传显存，JS 主线程开销会很高。

本项目的做法是**把粒子物理彻底交给 GPU 顶点着色器**：
- 每个粒子只是一组顶点属性：出生位置 `position`、初速度 `aVelocity`、出生时刻 `aBirth`、寿命 `aLife`、大小 `aSize`、颜色 `aColor`、旋转与随机种子。
- 顶点着色器每帧仅依赖一个标量 `uniform float uTime`，直接用高中物理抛体公式解析求值：
  ```glsl
  float age = uTime - aBirth;
  vec3 p = position + aVelocity * age + vec3(0.0, -0.5 * uGravity * age * age, 0.0);
  ```
- 已死亡粒子直接把裁剪坐标推到 `(2, 2, 2, 1)` 之外由硬件光栅器丢弃。
- **环形队列 + 局部显存上传**：发射新粒子时只覆盖环形游标 `cursor` 处的一小段 TypedArray，并通过 `attr.addUpdateRange(offset, length)` 告诉 WebGL 只上传这几个字节，极大降低 CPU→GPU 带宽消耗。

### 3.4 动态刀光带（`SwordTrail.js`）

挥刀时的弧形光带本质是一个动态三角带（Ribbon Mesh）：
- 攻击期间每帧采样刀根 `weaponBase` 与刀尖 `weaponTip` 的世界坐标推入队列（最多保留 22~26 组，存活 `0.16s`）。
- 每帧剔除过期点，将相邻两帧的 `[root_i, tip_i, root_{i+1}, tip_{i+1}]` 组成两个三角形写入动态顶点缓冲，越旧的采样点 `aAlpha` 越低，且刀根透明度为刀尖的 20%，配合 `AdditiveBlending` 形成凌厉的挥砍残影。

### 3.5 Draw Call 优化实战（`Props.js`）

CPU 每向 GPU 发一次绘制命令叫一次 **Draw Call**，状态切换开销远比多画几个三角形昂贵。竹林古道里有 420 根竹子和 1400 丛草，如果各自建一个 `THREE.Mesh`，每帧就会平白多出 2200+ 次 Draw Call。

`Props.js` 用两招把它们压缩到 **3 次 Draw Call**：
1. **`mergeGeometries`**：把 4 片交错的竹叶合并成 1 个叶团几何体，把 2 片垂直交叉的草片合并成 1 个草丛几何体。
2. **`THREE.InstancedMesh`**：竹竿、竹叶团、草丛各建一个实例化网格，把每棵竹子的位置/朝向/粗细/高矮写进实例矩阵缓冲，GPU 一次绘制命令批量画完上千个实例。

### 3.6 程序化纹理与由高度场推导法线（`ProceduralTextures.js`）

场景地面、石板、木纹、竹节、瓦片、地裂全部用 Canvas 2D 逐像素生成：
- **四方连续（Tileable）周期性值噪声**：把网格坐标对周期 `period` 取模，确保纹理边缘无缝拼接。
- **fbm（分形布朗运动）**：将多个频率翻倍、振幅减半的噪声叠加，模拟泥土、岩石与苔藓的多尺度自然纹理。
- **法线贴图推导（`normalMapFromHeight`）**：既然已有高度函数 $H(u, v)$，对相邻像素求中心差分即可得到斜率：
  $$\frac{\partial H}{\partial u},\ \frac{\partial H}{\partial v} \implies \vec{n} = \text{normalize}\left(-k\frac{\partial H}{\partial u},\ -k\frac{\partial H}{\partial v},\ 1\right)$$
  再把 $[-1, 1]$ 映射到 $[0, 255]$ 写入 RGB，就从同一个高度函数同时得到了颜色贴图与法线贴图。

> **教学补充**：用高度场求偏导生成法线是标准图形学数学；但在商业游戏中，纹理不会在客户端启动时靠 JS 像素循环现画，而是离线由美术或 Substance Designer 烘焙成 GPU 硬件压缩格式（BCn / ASTC / KTX2）并预生成 Mipmap。

---

## 4. 3D 角色系统：蒙皮骨骼、A-pose 重定向与布料物理

这一章是 3D 动作游戏开发最核心、也最容易踩坑的工程领域。

### 4.1 什么是 `SkinnedMesh`（蒙皮网格）与独立骨骼克隆？（`CharacterModels.js`）

最初的纯代码原型常常用方块和胶囊体直接挂在 `Object3D` 下面拼“机器人”，缺点是关节弯曲处会撕裂露缝、造型简陋。现代 3D 游戏的标准方案是 **Skeletal Skinning（骨骼蒙皮）**：

- 美术导出的一体化网格（`SkinnedMesh`）中，每个顶点除了坐标和法线，还额外存了 `JOINTS_0`（受哪 4 根骨骼影响）和 `WEIGHTS_0`（各自权重，和为 1）。
- 渲染时，顶点着色器将各骨骼当前变换矩阵与绑定逆矩阵（`inverseBindMatrix`）相乘并按权重混合，使衣服、肩膀、膝盖随骨骼弯曲产生平滑连续的软体形变。

本项目通过 `src/render/CharacterModels.js` 实现了标准的 GLB 资产加载与复用管线：
1. **启动并行预加载**：`loadCharacterModels()` 用 `GLTFLoader` 并行加载 `player.glb`、`bandit.glb`、`boss.glb`，所有模型均为 17 根标准人形骨骼（`Hips` → `Spine` → `Chest` → `Neck` → `Head`，双臂 `UpperArm/LowerArm/Hand`，双腿 `UpperLeg/LowerLeg/Foot`）。
2. **为什么必须用 `SkeletonUtils.clone`？**
   竹林里有 5 个山贼共用同一份 `bandit.glb` 模板。如果直接调用普通 `gltf.scene.clone()`，新网格内部的 `SkinnedMesh.skeleton.bones` 依然指向**模板里的旧骨骼数组**——结果 5 个山贼会全部绑在同一套骨架上同步做一模一样的动作！`SkeletonUtils.clone` 会正确重建新骨骼层级并重新绑定 `Skeleton`，让 5 个山贼完全独立运动。
3. **显存安全与视锥裁剪避坑**：
   - `loadCharacterModels` 在缓存模板的几何体上标记 `geometry.userData.sharedGeometry = true`；`Game.disposeCurrent()` 切换场景时跳过共享几何体，避免从竹林切到 Boss 场再切回竹林时把缓存模型销毁。
   - 克隆出的每个角色**独立克隆一份材质实例**（共享底层贴图），这样打中某一个山贼触发 `setFlash` 受击闪白时，不会让全场所有山贼一起变白。
   - 所有 `SkinnedMesh` 必须设置 `frustumCulled = false`：Three.js 的视锥裁剪默认基于静态绑定姿态的包围盒，当角色翻滚、挥砍或移动偏离原始包围盒时，如果不关闭裁剪，角色会在屏幕边缘突然闪烁消失。

### 4.2 核心数学实战：把武侠关键帧精准重定向到 A-pose 骨架（`CharacterRig.js`）

本项目拥有 20+ 套与 `Combat.js` 精确对帧的武侠与 Boss 动画（单刀三连、铁锤三连、重击、处决、弹反、旋风斩等）。而加载进来的 GLB 模型有两个与原动画约定不同的几何特征：

1. **左右手坐标系镜像**：
   在面向 `+Z`、头朝 `+Y` 的右手坐标系里，真实人体的**左手在 `+X`、右手在 `-X`**（GLB 遵循标准解剖学朝向）；而 `animations.js` 最初假设持刀手 `armR` 在 `+X`、外展为 `+Z` 旋转、向持刀侧拧腰为 `+turn`。
   设关于矢状面（$X = 0$）的镜像矩阵 $S = \text{diag}(-1, 1, 1)$，对任意旋转做相似变换 $S R S$：
   - 绕 X 轴旋转（前后摆）：$S R_x(\alpha) S = R_x(+\alpha)$（**符号不变**）
   - 绕 Y 轴旋转（左右转）：$S R_y(\beta) S = R_y(-\beta)$（**符号取反**）
   - 绕 Z 轴旋转（侧向外展）：$S R_z(\gamma) S = R_z(-\gamma)$（**符号取反**）
   因此只需将骨骼的 `ry, rz` 以及 `turn` 取反，就能把动画精准映射为真右手持刀、从右向左横斩！

2. **A-pose 绑定偏角与四元数共轭基变换**：
   检查 GLB 的 `LowerArm_R` 绑定平移 `[-0.1885, -0.2247, 0]` 可知，GLB 的双臂在静止绑定姿态下并不是垂直向下（`0°`），而是向外张开约 $\theta = \text{atan2}(|t_x|, -t_y) \approx 40^\circ$ 的 **A-pose**。

   如果直接把垂直零位动画的旋转 $R_{\text{upper}}$、$R_{\text{lower}}$ 写给骨骼：
   - 只给上臂补加一个 $+40^\circ$ 把手臂拉直后，**前臂和手部的局部坐标轴也跟着转歪了 $40^\circ$**，此时给前臂加屈肘 `Rx(-90°)`，肘关节就会斜着歪折！

   用线性代数的**基变换（Change of Basis）**可以一步到位、零误差解决：
   记把右臂从 A-pose 拉回竖直向下的旋转为 $Q_R = R_z(+\theta)$，其逆为 $Q_R^{-1} = R_z(-\theta)$：
   - **上臂（`armR`）**：先拉直再做姿态旋转
     $$q(\text{armR}) = R_{\text{upper}} \cdot Q_R$$
   - **前臂（`forearmR`）与手（`handR`）**：做共轭基变换
     $$q(\text{forearmR}) = Q_R^{-1} \cdot R_{\text{lower}} \cdot Q_R, \qquad q(\text{handR}) = Q_R^{-1} \cdot R_{\text{hand}} \cdot Q_R$$
   - **验证整条手臂的累积世界旋转**：
     $$q(\text{armR}) \cdot q(\text{forearmR}) \cdot q(\text{handR}) = R_{\text{upper}} \cdot \underbrace{Q_R \cdot Q_R^{-1}}_{I} \cdot R_{\text{lower}} \cdot \underbrace{Q_R \cdot Q_R^{-1}}_{I} \cdot R_{\text{hand}} \cdot Q_R = R_{\text{upper}} R_{\text{lower}} R_{\text{hand}} Q_R$$
   中间的 $Q_R \cdot Q_R^{-1}$ 完美抵消！最后在 `handR` 骨骼下挂一个 `weaponMount` 节点，给它固定赋上 $Q_R^{-1} = R_z(-\theta)$，末端 $Q_R \cdot Q_R^{-1}$ 再次抵消——武器挂点的世界朝向与原动画设计严格相等，**一毫米不偏，所有 20+ 套武侠攻击与武器判定点严丝合缝**！

   左臂同理，只需用 $Q_L = R_z(-\theta)$ 替换 $Q_R$ 即可。

### 4.3 关键帧动画播放器（`Animation.js` & `animations.js`）

`AnimationPlayer` 负责将离散关键帧 `{ t, pose }` 变成丝滑连续的骨骼动作：
1. **启动预补全（`prepareClips`）**：每个关键帧只写与默认零位不同的骨骼，启动时一次性补齐全部 17 根骨骼和 4 个整体标量（`hipsY`、`turn`、`pitch`、`roll`），运行时零分支判断。
2. **帧间缓动插值**：定位当前时间落点区间 `[f_i, f_{i+1}]`，用 `smoothstep(0, 1, ratio)` 替代线性插值，让挥刀与收招自带“起止慢、中段快”的力度感。
3. **剪辑交叉混合（Cross-Fade）**：从 `walk` 切到 `attack1` 时，记录旧剪辑 `from` 并在 `0.12s` 内将旧姿态平滑混合到新姿态，彻底消除动作硬切跳变。
4. **360° 翻滚防倒转**：对 `roll` 标量单独走最短角差插值，防止从翻滚末尾 `360°` 混合回待机 `0°` 时角色反向空中倒转一整圈。

> **教学补充**：本项目用欧拉角逐分量插值在单轴主导的武侠动作里足够稳定；商业引擎会在四元数空间做 `slerp`（彻底规避万向节死锁），并结合动画状态机、混合树（Blend Tree，如八方向移动混合）、Root Motion（动画驱动位移防滑步）与脚步 IK（斜坡精确踩实）。

### 4.4 Verlet 积分布料物理（`Cloth.js`）

玩家的披风、红头巾尾带、Boss 暗红披风和竹林布幡都使用经典的 **Verlet 积分（Position-Based Dynamics 的前身）** 实时模拟：

- 把一块布离散为 `cols × rows` 个质点，相邻横纵质点用“定长硬杆”约束相连。
- 与传统欧拉积分不同，Verlet **不存速度变量**，速度隐含在当前位置与上一帧位置之差 `pos - prev` 中：
  ```js
  // 1. 惯性外推 + 重力 + 正弦风力
  const vx = (p.pos.x - p.prev.x) * damping;
  p.prev.copy(p.pos);
  p.pos.x += vx + windX * dt * dt;
  p.pos.y += vy + gravity * dt * dt;
  ```
- **约束松弛（Constraint Relaxation）**：循环 4 次遍历所有相邻质点对，若当前距离偏离原长 `rest`，就把两端质点沿连线拉回/推开各一半误差（若一端是钉死点，则由另一端承担全部修正）。
- **与骨骼联动**：布料网格放在世界坐标系里（`matrixAutoUpdate = false`），每帧在骨骼更新完 `updateMatrixWorld(true)` 后，读取挂在胸骨/头骨上的锚点世界坐标，直接 `pinColumn` 钉死顶行质点，再推演布料并 `computeVertexNormals()` 重算法线。

---

## 5. 物理碰撞、角色控制与第三人称相机

### 5.1 为什么“渲染网格 ≠ 碰撞体”？（`Colliders.js`）

一个角色模型有两万个三角形、一棵竹子有复杂的曲面，拿渲染三角形逐个做碰撞检测既极慢又容易把角色卡进缝隙里。游戏开发的铁律是**渲染模型与碰撞几何完全分离**。

`Colliders.js` 实现了四类轻量数学碰撞体：

| 类型 | 用途 | 推出原理 |
|---|---|---|
| `BoxCollider`（OBB） | 雾门门柱、牌坊柱子 | 用预计算的 `cos/sin` 把角色圆心转到盒子局部坐标，Clamp 出盒子表面最近点；若重叠则沿法线推回半径距离，再旋回世界坐标 |
| `CylinderCollider` | 石灯笼、篝火、岩石、水塘、擂台石柱 | 计算 XZ 平面距离 `dist`，若小于 `r_cyl + r_actor` 则沿连线推到刚好相切 |
| `CircleBoundary` | Boss 断崖擂台边缘（半径 `14.3m`） | 若角色距圆心水平距离超过 `R - r_actor`，按比例拉回圆内 |
| `RectBoundary` | 竹林古道四周空气墙 | 直接 `clamp` 到 `[min + r, max - r]` |

### 5.2 角色控制器（`Fighter.js`）

每个角色在物理上被简化为一个竖直圆柱（玩家/山贼半径 `0.35m`、高 `1.7m`；Boss 半径 `0.6m`、高 `2.6m`）。每帧移动流程如下：

1. 玩家输入或 AI 逻辑直接累加本帧水平位移。
2. 击退速度 `velocity` 按物理指数阻尼衰减 `multiplyScalar(Math.exp(-8 * dt))` 并叠加到位置上。
3. 调用 `colliders.resolve(position, radius, height)` 推出所有重叠区域。
4. 调用 `position.y = heightAt(x, z)` 贴地——竹林地形起伏是由平滑解析三角函数定义的，查询高度是 $O(1)$ 数学计算，不需要做网格射线检测。

> **教学补充**：商业 3D 游戏使用专门物理引擎（PhysX / Jolt / Rapier）配合 BVH 空间加速，做**胶囊体扫掠检测（Capsule Sweep）**、沿墙切线滑动（Slide）、自动上台阶与陡坡滑落判定；本项目静态障碍数量少（几十个），单趟推出算法简洁且足够稳定。

### 5.3 第三人称轨道相机与 Trauma² 震屏（`CameraController.js`）

第三人称动作游戏的相机直接决定操作舒适度，`CameraController.js` 集成了四个核心机制：

1. **相对相机朝向的移动（`Player._moveDir`）**：
   W 键不是走向世界 `+Z`，而是走向**相机正前方在水平面的投影** `forward = (sin yaw, cos yaw)`，右方向为 `right = (-cos yaw, sin yaw)`。两者按输入合成并归一化，保证斜走（W+D）不会比直走快 $\sqrt{2}$ 倍。
2. **目标锁定（Lock-on，Q 键）**：
   `Game._nearestTarget` 并不是简单找“欧氏距离最近”的敌人，而是用加权分 `score = dist * (1.5 - dot(toEnemy, camForward))` 优先锁定**屏幕正前方且距离近**的目标。锁定期间相机通过 `dampAngle` 平滑追随目标方向，角色始终面朝目标方便绕背与弹反。
3. **防穿墙拉近**：
   每帧从焦点（玩家脚底上方 `1.3m`）沿相机臂方向以 `0.2m` 步长向前探测，一旦撞到碰撞体或低于地形 `heightAt + 0.3m` 就立刻截断距离。
   **手感精髓**：被挡住时**瞬时拉近**（绝不穿模看穿墙壁），障碍消失后用 `damp(..., 4, dt)` **缓慢阻尼拉远**（不突兀跳镜头）。
4. **Trauma² 震屏模型**：
   来自 GDC 经典演讲 *Math for Game Programmers: Juicing Your Cameras*。命中时叠加 `trauma ∈ [0, 1]`，线性衰减，但实际位移与滚转角和 **`s = trauma²`** 成正比——重击震撼、衰减尾部极其细腻，且混合不同素数频率正弦波（`37 / 43 / 31 / 29`）避免单调往复。

---

## 6. 魂类动作战斗系统设计

魂类游戏（《黑暗之魂》《只狼》《艾尔登法环》）之所以令人欲罢不能，本质在于**高风险、高确定性的帧数据博弈**。这一章拆解战斗核心。

### 6.1 攻击三阶段状态机与取消规则（`Fighter.js` & `Player.js`）

每一次出招都被严格切成三个时间窗口：

```text
  [ 前摇 windup ]  ──▶  [ 判定 active ]  ──▶  [ 后摇 recovery ]  ──▶  idle
     抬刀蓄力             刀刃带判定盒            收刀硬直
   · 不能取消             · 可预输入下一连段      · 立即消费预输入连段
   · 提示敌人/玩家读招    · 施加前冲 lunge        · 可被翻滚取消（Cancel）
                          · 触发 swing/技能事件
```

- **输入缓冲 / 连段队列（`attack.queued`）**：在判定帧或后摇中按左键，不会吞掉输入，而是存入 `queued`；一进入后摇便立即无缝衔接 `attack1 → attack2 → attack3`。
- **出招承诺与翻滚取消**：前摇期间无法翻滚取消（体现魂类的“出招要负责”），但一旦砍出即可用翻滚取消冗长的收刀后摇，保持攻防转换的爽快感。
- **状态机经典防坑（同帧输入覆盖）**：在 `Player.update` 中，攻击/翻滚/格挡的输入触发后，**下方的移动/待机分支必须重新检查 `if (this.state === 'idle' || this.state === 'move')`**，否则同一帧没按 WASD 时会落入 `else { this.state = 'idle'; }` 把刚刚启动的攻击或翻滚瞬间覆盖回待机！

### 6.2 数据驱动的武器模组架构（`weapons.js` & `Combat.js`）

玩家按 `Tab` 随时在**单刀**和**铁锤**之间切换（甚至在攻击中途也能切，当前招式沿用起手时锁定的帧数据打完，下一招自动切换新模组）。整个武器系统拆成四层，彻底数据驱动：

1. **武器定义表（`weapons.js`）**：声明连招链、重击名、处决名、刀光颜色。
2. **攻击帧数据表（`Combat.js` `ATTACKS`）**：定义每一招的精确节奏与数值：

| 招式 | 前摇 | 判定 | 后摇 | 伤害 | 体力 | 削韧 | 前冲 | 判定球心 / 半径 |
|---|---|---|---|---|---|---|---|---|
| 单刀 `attack1` | 0.22s | 0.12s | 0.30s | 18 | 14 | 20 | 2.2 | 刀身中点 / 0.95m |
| 单刀 `attack2` | 0.20s | 0.12s | 0.32s | 20 | 14 | 20 | 2.4 | 刀身中点 / 0.95m |
| 单刀 `attack3` | 0.30s | 0.14s | 0.45s | 30 | 18 | 40 | 3.0 | 刀尖 / 1.0m |
| 单刀 `attackHeavy` | 0.55s | 0.16s | 0.60s | 48 | 32 | 60 | 3.5 | 刀尖 / 1.1m |
| 单刀 `critical` | 0.25s | 0.10s | 0.85s | 90 | 0 | 0 | 3.0 | 刀尖 / 1.0m（仅限踉跄） |
| 铁锤 `hammer1` | 0.36s | 0.14s | 0.50s | 30 | 20 | 45 | 2.0 | 锤头 / 1.1m |
| 铁锤 `hammer2` | 0.30s | 0.14s | 0.55s | 34 | 20 | 45 | 2.2 | 锤头 / 1.1m |
| 铁锤 `hammer3` | 0.40s | 0.16s | 0.65s | 44 | 26 | 70 | 2.6 | 锤头 / 1.2m |
| 铁锤 `hammerHeavy` | 0.80s | 0.18s | 0.80s | 70 | 40 | 100 | 3.0 | 锤头 / 1.3m |
| 铁锤 `hammerCritical` | 0.30s | 0.12s | 0.90s | 120 | 0 | 0 | 3.0 | 锤头 / 1.1m（仅限踉跄） |

> **手感设计哲学**：单刀前摇短、后摇快、耗体低，主打灵动连击；铁锤慢而沉，一记重砸削韧高达 100，轻松打崩小怪甚至压制 Boss 韧性条打出踉跄，随后轻击一键触发高伤处决。改手感完全不需要动一行逻辑代码，只调表即可。

3. **动作剪辑（`animations.js`）**：所有招式的“劈到”关键帧均精准放在判定窗口（`active`）中点，保证视觉刀刃到达目标的瞬间刚好命中。
4. **模型与标记点（`CharacterRig.js`）**：单刀（弧刃长刀）与铁锤（八棱战锤）同时挂在右手 `weaponMount` 下，`setWeapon(key)` 只切 `visible` 和 `markers` 引用，零开销切换。

### 6.3 Hitbox / Hurtbox 与几何相交判定（`Combat.js`）

- **受击盒（Hurtbox）**：竖直胶囊体 `(x, z, y0..y1, radius)`，贴合角色躯干。
- **攻击盒（Hitbox）**：
  - **球体（`sphere`）**：实时读取武器标记点世界坐标 `rig.markerWorld('weaponMid' | 'weaponTip')` 作为球心，严格跟随骨骼动作轨迹。
  - **环形（`ring`）**：以攻击者为中心、带内外径与高度区间的环带，用于 Boss 360° 旋风斩（`bossSpin`）。
- **球 vs 竖直胶囊精确相交**：只需把球心 Y 坐标夹紧到胶囊轴线区间 `cy = clamp(center.y, c.y0, c.y1)`，得到轴线上离球心最近的点，再判断欧氏距离平方 $\le (r_{\text{hit}} + r_{\text{hurt}})^2$（用平方比较避免开方）。
- **防重复命中（`hitSet`）**：一次攻击的 `active` 窗口会持续 7~10 帧，将已命中的目标写入 `hitSet`，保证一刀对同一目标只结算一次伤害。

### 6.4 受击结算全流程（`Fighter.receiveHit`）

一次攻击判定重叠后，按严格优先级进入结算流水线：

```mermaid
flowchart TD
  Hit["Hitbox 命中 Hurtbox"] --> Dead{"目标已死亡?"}
  Dead -- 是 --> End0["忽略"]
  Dead -- 否 --> IFrame{"处于翻滚无敌帧? (iframes > 0)"}
  IFrame -- 是 --> Dodge["闪避成功：触发 dodge 事件，无伤"]
  IFrame -- 否 --> Guard{"正在格挡且面向攻击者?\n(点积 facing > 0，覆盖正面 180°)"}
  Guard -- 是 --> Parry{"格挡开始 ≤ 0.2s?\n(精准弹反窗口)"}
  Parry -- 是 --> ParryOK["弹反成功！\n攻击者踉跄 1.6s\n0.12s 顿帧 + 0.5s 慢动作"]
  Parry -- 否 --> BlockOK["普通格挡：\n扣除 damage×0.5 体力 + 击退"]
  BlockOK --> GuardBreak{"体力 ≤ 0?"}
  GuardBreak -- 是 --> StaggerGB["破防踉跄 1.2s"]
  GuardBreak -- 否 --> End1["格挡结束"]
  Guard -- 否 --> Damage["扣血、扣韧性、闪白(flash=1)、按削韧击退"]
  Damage --> HP0{"血量 ≤ 0?"}
  HP0 -- 是 --> Die["死亡：播放 death，掉落侠义/加魂"]
  HP0 -- 否 --> Poise0{"韧性 ≤ 0?"}
  Poise0 -- 是 --> Stagger["重置韧性，进入踉跄 1.0s\n(可被玩家近身左键处决！)"]
  Poise0 -- 否 --> Hurt["进入受击硬直 0.35s"]
```

### 6.5 打击感与事件解耦（`Game._handleEvents`）

“刀砍在空气上”还是“砍在血肉铁甲上”，区别全在**打击感（Game Feel / Juice）**。但战斗类 `Fighter` 本身完全不引用音频、粒子或相机，而是往 `this.events` 数组推轻量语义事件（`swing`、`hit`、`block`、`parry`、`death`、`swap` 等），由 `Game._handleEvents` 统一编排视听反馈：

- **普通命中**：`0.06~0.08s` 顿帧 + `trauma +0.35` 震屏 + 受击闪白 + 血花/火花粒子 + 闷响音效。
- **精准弹反**：`0.12s` 重顿帧 + `0.5s` 慢动作（30% 流速） + 金色大火花爆发 + 三音和弦金属鸣响。
- **Boss 破半血咆哮 / 击杀**：强震屏 + 大规模火花 + `0.8s` 终结慢动作。

这种事件解耦让战斗核心逻辑极其纯粹，也便于自动化测试直接验证状态流转。

### 6.6 场景危险物（`Hazards.js`）

Boss 砸地（`bossSlam`）与远距离斩击（`bossWave`）在进入 `active` 帧时通过 `onActive` 事件通知 `HazardManager` 生成独立实体：
- **`Shockwave`**：随时间线性扩张的地面火环，检测玩家水平距离是否落在环带 `|d - radius| < 0.5 + hurtRadius` 内（可用翻滚无敌帧穿环躲避）。
- **`SwordWave`**：以 `14 m/s` 高速飞行的旋转红月牙剑气，飞出擂台半径 `14.5m` 或寿命结束自动销毁并释放 GPU 几何体与材质。

---

## 7. AI、关卡流程、HUD、音频与调试工具

### 7.1 小怪与 Boss AI（`Enemy.js` & `Boss.js`）

#### 山贼 AI：分帧思考 + 四态 FSM + 群体分离
- **分帧思考（Throttled AI Tick）**：不是每帧都重新做决策（否则距离刚好卡在阈值时敌人会鬼畜抖动），而是每 `0.15s` 调用一次 `_think` 切换模式，每帧在 `_act` 中执行平滑移动：
  - `patrol`（在家附近 `6×6m` 随机踱步） → 玩家 `< 9m` → `chase`
  - `chase`（直线追击） → `< 2m` 进 `attack`；`> 14m` 脱战回 `patrol`；25% 概率切 `strafe`
  - `strafe`（绕玩家切线侧移，模拟对峙拉扯感） → 计时结束回 `chase`
  - `attack`（出招后转短暂 `strafe`，避免无脑连砍）
- **群体分离力（Boids Separation）**：遍历其他存活山贼，若距离 `< 1.2m` 施加排斥速度，避免多个山贼重叠成一个重合模型。

#### Boss「断崖血刀」：距离分档 + 二阶段变身
- **距离分档选招**：`< 3.5m` 横斩（有概率连发反手二连 `bossSlash2`）、`3.5~6m` 随机旋风斩或砸地冲击波、`6~10m` 高速突刺（`lunge = 12 m/s`）、`> 10m` 远距离释放月牙剑气。
- **二阶段机制（`hp ≤ 50%`）**：立刻中断当前行为进入 `roar` 咆哮、头盔下红眼自发光由 `2` 飙升到 `5`、攻击冷却从 `1.2s` 缩至 `0.7s`、横斩 100% 必接二连击。

### 7.2 魂类关卡循环（`Game.js`）

- **篝火（Bonfire）**：靠近按 `E` 回满血与 3 瓶金疮药，同时重生竹林全部山贼。
- **雾门（Fog Gate）**：按 `E` 触发黑场淡出 → `disposeCurrent()` 清理旧场景显存 → `loadScene()` 重建目标场景 → 黑场淡入。
- **死亡掉落（Souls Retrieval）**：击杀山贼获 `50` 侠义、击杀 Boss 获 `500` 侠义；玩家死亡时将当前侠义以发光光球掉落在死亡点，复活后跑回原处可捡回；若中途再次死亡则永久丢失。

### 7.3 DOM HUD 与 3D→2D 屏幕投影（`HUD.js`）

血条和体力条采用 GPU 合成层友好的 `transform: scaleX(...)` 缩放，避免触发浏览器 Layout 重排。最值得学习的是**锁定准星定位**：

```js
// src/ui/HUD.js
this._v.set(lockTarget.position.x, lockTarget.position.y + 1.1, lockTarget.position.z).project(camera);
if (this._v.z < 1) {
  this.reticle.style.left = `${((this._v.x + 1) / 2) * width}px`;
  this.reticle.style.top = `${((1 - this._v.y) / 2) * height}px`;
}
```

`vector.project(camera)` 把敌人胸口的世界坐标乘以视图矩阵与投影矩阵并做透视除法，变换到 NDC（归一化设备坐标 `[-1, 1]`）；检查 `z < 1` 确认目标在相机前方后，映射成屏幕像素坐标即可精确贴在目标胸口。

### 7.4 Web Audio 实时声音合成（`Audio.js`）

所有声音均由浏览器内置 Web Audio DSP 图实时合成（必须在用户首次点击手势后创建 `AudioContext`）：
- **音效**：挥刀 = 带通滤波扫频白噪声（500→2500Hz）；命中 = 低频正弦下滑（140→45Hz）叠低通噪声；格挡/弹反 = 高频金属泛音振荡器叠高通脆响。
- **环境音**：循环白噪声过低通滤波器，再用 `0.09Hz` 低频振荡器（LFO）缓慢调制截止频率模拟山谷夜风起伏；随机短高通脉冲模拟篝火噼啪声。
- **古筝味五声音阶音乐（Karplus-Strong 算法）**：预先为五声音阶（D 宫五声）各生成一段 1.4 秒音频缓冲——先用随机白噪声填满一个基频周期，再反复将延迟线相邻两点取平均并乘衰减系数 `0.996`。由于平均操作等价于低通滤波，高频谐波迅速衰减而基频保留，物理上酷似拨动琴弦的震动！
- **无卡顿排程**：`AudioSystem.update()` 每帧检查 `AudioContext.currentTime`，提前 `0.5s` 把接下来的拨弦或 Boss 战鼓精准排进硬件音频时钟，即使画面掉帧，音乐节拍也绝不紊乱。

### 7.5 可视化调试与自动化回归（`DebugDraw.js` & URL 参数）

- **F3 实时线框（`DebugDraw.js`）**：用绿色画出所有静态碰撞体与边界、蓝色画出角色受击胶囊、红色画出激活中的武器攻击球与 Boss 危险物——排查“明明砍到了却没掉血”或“空气墙位置不对”的终极武器。
- **URL 调试参数**：如 `?scene=boss&autostart=1&freeze=1&who=boss&pose=bossSlash&t=0.675&dist=4.5`，支持任意时刻冻结并定格在某帧姿态，可配合 `playwright-core` 自动化做视觉截图检查、坐标核验与真实输入战斗回归测试。

---

## 8. 工程标尺：行业标准技术 vs Demo 简化实现

学会辨别“**哪些做法可以直接带进商业项目，哪些是为了轻量化而做的妥协**”，比死记代码本身更重要。

### 8.1 本仓库已落地的游戏开发标准技术
- **图形与渲染**：HDR 离屏缓冲 + 线性光照空间 + ACES 色调映射 + Mip 金字塔可分离高斯 Bloom、PBR + PMREM IBL、PCF 阴影 + 跟随玩家的紧凑阴影视锥、GPU Instancing + 几何合并、GPU 粒子环形缓冲 + 局部上传、动态刀光带、Verlet 布料、显式 GPU 显存生命周期管理。
- **角色资产**：带骨骼的 GLB `SkinnedMesh`、`SkeletonUtils` 独立骨骼克隆、四元数共轭基变换骨骼重定向、独立材质克隆与受击闪白。
- **动作战斗与手感**：三阶段攻击状态机、数据驱动攻击表与武器模组分离、Hitbox/Hurtbox 分离 + `hitSet` 防重判、无敌帧/弹反/韧性/处决、双轨时间顿帧与慢动作、Trauma² 震屏、帧率无关指数阻尼、事件解耦、F3 调试线框、确定性伪随机数（Mulberry32）。

### 8.2 概念标准、但本项目做了简化（商业引擎进阶方向）

| 模块 | 本项目实现 | 商业游戏标准进阶方案 |
|---|---|---|
| **时间步长** | 可变步长 `Math.min(delta, 1/30)` | Fixed Timestep（60Hz）+ Accumulator + 渲染状态插值 |
| **动画系统** | 欧拉角插值 + 硬编码关键帧表 | 四元数 `slerp`、状态机与混合树（Blend Tree）、Root Motion、脚步 IK、动画事件轨道（Notify） |
| **碰撞与物理** | $O(N)$ 静态几何推出 + 解析高度场 | 物理引擎（PhysX / Jolt / Rapier）+ BVH 空间划分 + 胶囊体扫掠滑墙/爬台阶 |
| **攻击判定** | 单帧离散球/环检测 | 帧间扫掠胶囊（Swept Hitbox）或子步插值，防高速挥砍穿模漏判 |
| **布料模拟** | 仅结构约束，无角色身体碰撞体 | 增加剪切/弯曲约束 + 角色胶囊防穿模碰撞 + 固定步长或 Compute Shader |
| **输入系统** | 直接读取硬件按键码、仅连段队列 | Input Action 映射层（改键/手柄）+ 全局输入缓冲（硬直末期预输入翻滚/格挡） |
| **AI 寻路决策** | 4 状态 FSM + 直线追击 + 距离选招 | NavMesh + A* 寻路避障、行为树（BT）/ 效用 AI、视觉与听觉感知系统 |
| **对象架构** | OOP 继承（`Fighter` 子类）+ 单体 `Game` | 组件化架构或 ECS + Prefab 场景序列化 + 异步流式资源管理 |
| **着色器扩展** | Three.js `onBeforeCompile` 字符串注入 | Shader Graph 材质节点图或模块化着色器变体编译系统 |

### 8.3 纯零资源 / Web 原型手段（非传统游戏标准）
- **场景道具与贴图**：仍采用代码拼装基础几何体与 Canvas 2D 运行时像素噪声生图（正式项目走 Blender/Substance 建模烘焙 + GPU 压缩纹理 + LOD 管线）。
- **音频系统**：纯 Web Audio 代码合成且无 3D 空间化衰减（正式项目使用录音资产 + Wwise/FMOD 中间件 + HRTF 空间音频）。
- **HUD**：HTML DOM + CSS 渲染（Web 游戏常见实践；原生引擎采用引擎内 GPU 图集 UI 系统如 UMG / Canvas UI）。
- **无持久化存档**：刷新浏览器进度归零。

---

## 9. 动手扩展指南

想基于这个仓库继续练手？以下是最顺手的几个扩展切入点：

1. **调手感 / 新增一招**：在 `src/game/Combat.js` 的 `ATTACKS` 表新增一行（设好 `windup / active / recovery / damage / poise / lunge`），在 `src/game/animations.js` 补一个同节奏剪辑（“劈到”帧对齐 `active` 中点），即可直接调用 `fighter.startAttack('newSkill')`。
2. **新增第三把武器（例如长枪）**：
   - 在 `src/game/weapons.js` 新增 `spear` 配置并加入 `WEAPON_ORDER`；
   - 在 `Combat.js` 添加长枪三段突刺、重击、处决数值；
   - 在 `animations.js` 添加对应突刺动作剪辑；
   - 在 `CharacterRig.js` 参照 `_buildHammer` 添加 `_buildSpear` 并登记到 `this.weapons`。
3. **替换或新增角色模型**：放入新的 17 根标准人形骨骼 GLB 到 `public/models/`，在 `CharacterModels.js` 注册路径并在对应角色构造函数传入 `model` 即可复用全套重定向与战斗系统。
4. **新增一个敌人或场景**：复制 `Enemy.js` 改外观与 AI 模式；参考 `BambooForest.js` 实现返回 `{ name, scene, sky, colliders, heightAt, spawn, spawnYaw, fogGate, enemies, boss, update }` 的场景工厂并在 `Game.loadScene` 中接入。

---

## 10. 术语速查表

| 术语 | 含义 |
|---|---|
| **Draw Call** | CPU 向 GPU 发出的一次绘制指令，合批与实例化都是为了压低它 |
| **HDR / Tone Mapping** | 允许光强超过 `1.0` 的高动态范围渲染，以及将其压缩回 `[0, 1]` 显示范围的映射曲线（如 ACES） |
| **PBR / IBL / PMREM** | 基于物理的材质渲染 / 基于环境贴图的间接光照 / 面向不同粗糙度预过滤的环境贴图格式 |
| **Shadow Acne** | 阴影贴图精度不足导致的“表面自己给自己投阴影”的条纹伪影，靠 `bias/normalBias` 消除 |
| **SkinnedMesh** | 顶点带骨骼索引与权重、随骨骼矩阵平滑形变的蒙皮网格 |
| **Retargeting（骨骼重定向）** | 将一套动画数据经坐标系与绑定姿态（如 A-pose）转换后驱动另一套骨架的技术 |
| **Verlet 积分** | 通过前后帧位置差隐含速度的数值积分方法，天然适合位置约束类物理（布料、绳索） |
| **Hitbox / Hurtbox** | 攻击判定盒 / 受击判定盒，分离管理便于精确控制打击范围与公平性 |
| **前摇 / 判定 / 后摇** | 动作游戏出招的三个相位（`windup / active / recovery`），决定读招、命中与取消节奏 |
| **i-frames（无敌帧）** | 翻滚期间免疫伤害判定的时间窗口（本项目为 `0.38s`） |
| **Poise（韧性 / 削韧）** | 角色承受攻击而不进入踉跄的平衡值；归零时破防踉跄，开放高伤处决 |
| **Hit-stop（顿帧）** | 命中瞬间把游戏时间近乎冻结几十毫秒，是动作游戏最核心的打击感放大器 |
