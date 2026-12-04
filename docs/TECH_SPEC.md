# 《碎境重构》技术架构与核心算法方案（TECH_SPEC）

> **文档版本**：v1.0  
> **关联文档**：[PRD.md](file:///Users/dcjojo/project/ai/photo-game/docs/PRD.md) · [DESIGN.md](file:///Users/dcjojo/project/ai/photo-game/docs/DESIGN.md) · [CHECKLIST.md](file:///Users/dcjojo/project/ai/photo-game/docs/CHECKLIST.md)

---

## 1. 技术选型与工程架构

### 1.1 技术栈清单

| 模块 | 选型方案 | 选型理由 |
| --- | --- | --- |
| **构建与语言** | `Vite 6` + `TypeScript 5` | 极速热更新、严格类型约束、原生 ES Module 与高效 Tree-Shaking |
| **2D WebGL 渲染** | `PixiJS v8` | 原生支持自定义 `MeshGeometry` 多边形 UV 映射与自动合批，Draw Call 轻松 ≤ 10 |
| **几何剖分** | `d3-delaunay` | 高性能二维 Delaunay/Voronoi 生成，毫秒级完成 60+ 碎片剖分 |
| **布尔运算与三角化** | `polygon-clipping` + `earcut` | 纯 JS 零 WASM 加载阻塞，精确处理异形器物裁剪、合并外轮廓与凹多边形三角化 |
| **UI 覆盖层** | 原生 TypeScript 组件 + 现代 CSS | 零前端框架包体开销，首屏秒开，原生兼容移动端安全区与手势隔离 |
| **音效引擎** | 原生 `Web Audio API` | 程序化合成拟真 ASMR 音效，零强制外部音频依赖，预留外部音频热覆盖 |
| **本地持久化** | `IndexedDB`（带内存降级） | 支持大体积 UGC 图像、关卡中途拓扑存档与珍宝阁裂纹记录存储 |
| **资产导入 CLI** | `Node.js (tsx)` + `sharp` | 打包发布前批量导入外部高清图，自动压缩、Alpha 异形轮廓追踪并生成配置 |
| **单元测试** | `Vitest` | 覆盖几何算法、吸附判定、评星逻辑、存档序列化与资产导入管线 |

### 1.2 工程目录结构

```text
photo-game/
├── docs/                                # 项目文档与研发跟踪
│   ├── PRD.md                           # 产品需求规格说明书
│   ├── DESIGN.md                        # 系统、视觉与交互设计文档
│   ├── TECH_SPEC.md                     # 技术架构与算法方案
│   └── CHECKLIST.md                     # 研发任务进度清单
├── tools/                               # 构建与发布辅助工具
│   ├── import-assets.ts                 # 外部图像/台面/音效导入与预处理 CLI
│   └── silhouette-extractor.ts          # Alpha 通道轮廓追踪 (Marching Squares + DP 简化)
├── assets-import/                       # 外部美术素材待导入目录（含使用说明与示例 manifest）
├── public/
│   └── assets/imported/                 # 导入工具自动生成的发布级优化素材（不手改）
├── src/
│   ├── main.ts                          # 应用入口、视口适配与生命周期引导
│   ├── config/
│   │   ├── gameConfig.ts                # 核心可配置参数定义与运行时参数中心
│   │   ├── builtinLevels.ts             # 首期 15 个精选内置关卡元数据
│   │   ├── importedLevels.generated.json# 导入工具自动生成的外部关卡清单
│   │   └── levelRegistry.ts             # 合并内置关卡与外部导入关卡的统一索引
│   ├── core/
│   │   ├── geometry/
│   │   │   ├── voronoiShatter.ts        # 应力源 Voronoi 剖分 + 异形裁剪 + 微渣合并
│   │   │   ├── topologyGraph.ts         # 邻接图与共享断裂边提取
│   │   │   ├── polygonOffset.ts         # 外延感应虚线框多边形法线扩充
│   │   │   └── snapDetector.ts          # 两级碰撞筛选 + 修正共享边重合度吸附判定
│   │   ├── physics/
│   │   │   ├── dropAnimation.ts         # 俯视伪 3D 下坠时间轴与屏震控制
│   │   │   └── scatterPhysics.ts        # 触地放射初速度、台面阻尼与安全边界反弹
│   │   ├── gameplay/
│   │   │   ├── compositeManager.ts      # 复合刚体合并、坐标对齐与链式吸附
│   │   │   ├── gameSession.ts           # 单局游戏状态机、进度、星级与存档快照
│   │   │   ├── tidyAssistant.ts         # 遮挡率评估与【重整桌面】边缘排布
│   │   │   └── hintAssistant.ts         # 【金石观微】提示检索与可配置 CD 管理
│   │   └── rendering/
│   │       ├── stageRenderer.ts         # PixiJS v8 分层渲染与 Viewport 适配
│   │       ├── fragmentMeshBuilder.ts   # 共享纹理 UV 映射 Polygon Mesh & 2.5D 厚度层
│   │       ├── kintsugiVfx.ts           # 金缮流光、永久金缝与粒子系统
│   │       ├── haloRenderer.ts          # 抗锯齿呼吸虚线外延框渲染
│   │       └── proceduralArt.ts         # 15 关内置艺术品与 3 种台面纹理生成器
│   ├── audio/
│   │   └── soundEngine.ts               # Web Audio API 拟真 ASMR 合成与外部音频加载
│   ├── storage/
│   │   └── db.ts                        # IndexedDB 封装（设置/存档/珍宝阁/UGC）
│   ├── platform/
│   │   ├── types.ts                     # 平台适配层抽象接口（震动/分享/广告）
│   │   └── webH5Adapter.ts              # 移动端 Web H5 默认实现（含 iOS 震动降级）
│   ├── ugc/
│   │   ├── imageProcessor.ts            # 本地相册选图校验与最大 1920×1080 安全下采样
│   │   └── posterGenerator.ts           # 离屏 Canvas 金缮长图海报合成与导出
│   └── ui/
│       ├── appShell.ts                  # 单页视图路由与状态绑定
│       ├── homeView.ts                  # 主界面 / 分阶段选关 / UGC 入口
│       ├── playHud.ts                   # 顶部 8% + 底部 12% HUD 与旋转浮标
│       ├── settlementModal.ts           # 通关评星与典藏结算弹窗
│       ├── galleryView.ts               # 珍宝阁列表与 300% 双态多维检视器
│       ├── ugcModal.ts                  # UGC 自定义创建弹窗
│       ├── settingsModal.ts             # 设置与策划参数实时调优面板
│       └── styles.css                   # 东方金缮视觉样式与安全区响应式布局
├── tests/                               # Vitest 单元测试
├── index.html
├── package.json
└── tsconfig.json
```

---

## 2. 核心几何与物理算法设计

### 2.1 动态 Voronoi 破碎、异形裁剪与微渣合并
1. **带应力源的种子分布**：
   - 在展品局部坐标系 $[0, W] \times [0, H]$ 内随机选定一个偏心撞击应力点 $C$（距中心 $10\% \sim 30\%$ 范围）。
   - 生成 $N$ 个种子点：约 35% 的点按极坐标放射分布在应力点周围，其余 65% 采用伪随机分层网格（Jittered Grid）采样；随后执行 1~2 次轻度 Lloyd 松弛，避免产生极窄针状碎片。
2. **Voronoi 剖分与异形器物裁剪**：
   - 使用 `Delaunay.from(seeds).voronoi([0, 0, W, H])` 生成初始凸多边形列表。
   - 若关卡具备非矩形轮廓 `silhouettePolygon`（如圆形瓷盘、梅瓶等）：对每个 Cell 与 `silhouettePolygon` 调用 `polygon-clipping.intersection()`；丢弃空交集，若切出多个独立连通环则拆分为独立候选碎片。
3. **微渣自动合并**：
   - 统计所有有效碎片总面积 $A_{\text{total}}$。若某碎片面积 $A_i < \text{min\_fragment\_area\_ratio} \times A_{\text{total}}$，将其与共享最长公共边的邻居执行 `polygon-clipping.union()` 合并，直至无过小碎渣，保证每块碎片均适合移动端手指触控。
4. **邻接图与共享边提取（`AdjacencyGraph`）**：
   - 对比任意两块碎片的边界线段（考虑坐标浮点容差 $\epsilon = 10^{-2}\text{px}$），提取重合线段作为**共享断裂边（SharedEdge）**。
   - 若共享边总长度 $> 4\text{px}$，则在邻接表中登记 `graph.addEdge(idA, idB, sharedSegments)`。

### 2.2 修正后的两级吸附判定算法（< 1ms）
为解决原策划案整块 Halo 重叠率在正确位姿下无法达到 70% 的几何缺陷，并严格保留 `halo_expand_range` ($D$) 与 `snap_overlap_threshold` ($\tau$) 的策划调优语义，设计如下两级检测流水线：

#### 第一级（Broad-Phase：扩展 AABB 筛选）
- 每个复合体维护其在世界坐标系下的外接包围盒 $\text{AABB}(G)$（向外扩张 $D$ 像素）。
- 玩家拖动激活复合体 $G_A$ 时，遍历与 $G_A$ 存在未合并共享边的候选邻居复合体 $G_B$：
  - 若 $\text{AABB}(G_A)$ 与 $\text{AABB}(G_B)$ 不相交，直接跳过（$O(1)$ 剔除）。

#### 第二级（Narrow-Phase：角度 + 共享边感应区重合率 + 防叠压校验）
1. **角度容差校验**：
   - 当 `allow_rotation === true` 时，计算标准化最小角差 $\Delta \theta = \text{wrapAngle}(\theta_A - \theta_B) \in (-\pi, \pi]$。
   - 若 $|\Delta \theta| > \text{rotation\_snap\_tolerance}$（默认 $15^\circ$），直接拒绝。
2. **理论标准位姿与位姿偏差**：
   - 所有碎片在原图中共享同一原点坐标系（Origin Space）。设复合体 $G$ 的世界变换为平移 $T_G$ 与旋转矩阵 $R(\theta_G)$，其内部任意原图点 $p_0$ 的世界坐标为：
     $$p_{\text{world}} = T_G + R(\theta_G) p_0$$
   - 若 $G_A$ 与 $G_B$ 正确拼合且对齐至 $\theta_A$，则 $G_B$ 在世界空间中相对 $G_A$ 的位移偏差向量为：
     $$\vec{\delta} = (T_B + R(\theta_B) m_0) - (T_A + R(\theta_A) m_0)$$
     其中 $m_0$ 为 $G_A$ 与 $G_B$ 所有共享断裂边 $E_{AB}$ 在原图中的加权中点。
3. **共享边感应带重合度计算（Edge Halo Band Overlap）**：
   - 对每一条共享边 $e \in E_{AB}$（长度 $L_e$，法线 $\vec{n}_e$，切线 $\vec{t}_e$）：
     - 在 $G_A$ 和 $G_B$ 上，该共享边各自向外扩张距离 $D$ 形成一个宽 $2D$、长 $L_e + 2D$ 的胶囊/矩形感应带。
     - 将偏差向量 $\vec{\delta}$ 投影到共享边的法向与切向分量：$\delta_n = |\vec{\delta} \cdot \vec{n}_e|$，$\delta_t = |\vec{\delta} \cdot \vec{t}_e|$。
     - 当处于标准拼合位姿时（$\delta_n = 0, \delta_t = 0$），两侧感应带完全重叠，理论最大重叠面积为 $2D \cdot L_e$。
     - 在当前相对偏移 $(\delta_n, \delta_t)$ 下，单条共享边感应带的有效重叠面积为：
       $$A_e^{\text{actual}} = \max(0, 2D - \delta_n) \cdot \max(0, L_e - \delta_t)$$
     - 跨所有共享边汇总得到精确重合度比率：
       $$\text{OverlapRatio}(G_A, G_B) = \frac{\sum_{e \in E_{AB}} A_e^{\text{actual}}}{\sum_{e \in E_{AB}} (2D \cdot L_e)}$$
   - **触发条件**：
     - $\text{OverlapRatio}(G_A, G_B) \ge \text{snap\_overlap\_threshold}$（默认 `0.70`），且
     - 当两块碎片在法向方向向彼此内部深度穿插（即叠压而非对接）时，校验 $\vec{\delta} \cdot \vec{n}_{A \to B} \ge -0.65 D$，防止玩家把 A 压在 B 正上方误触发。
   - **性能与调优优势**：
     - 完美对齐时 $\text{OverlapRatio} = 1.00$；偏离距离越近 $D$，比值平滑降至 $0$；
     - 增大 `halo_expand_range` ($D$) 直接线性扩大容差；调高 `snap_overlap_threshold` 直接提高精准度要求；
     - 全部为纯解析向量运算，单次判定耗时 **< 0.05ms**，同时天然兼容非可见层穿透判定（完全不依赖 Z-Index）。

### 2.3 复合刚体合并与链式吸附
- 当 $G_A$ 吸附 $G_B$ 时：
  1. 锁定输入控制，将移动方（通常为正在拖拽的 $G_A$，或当 $G_B$ 体积显著更小且被穿透抽离时拉取 $G_B$）以 `lerp_snap_duration`（120ms）Ease-Out 插值对齐至精确目标变换；
  2. 将 $G_B$ 的所有子碎片并入 $G_A$ 的碎片集合，统一变换矩阵；
  3. 遍历 $G_A$ 与 $G_B$ 间的所有共享边：从开放邻接表移除，加入 $G_A$ 的 `kintsugiSeams` 列表并触发金光穿透特效；
  4. 调用 `polygon-clipping.union()` 合并 $G_A$ 与 $G_B$ 的外轮廓环，更新外延虚线框缓存与新的 AABB；
  5. 连通分量计数 `componentsCount -= 1`；若 `componentsCount === 1`，触发通关结算流程；否则立即对新 $G_A$ 触发一次**链式吸附检测**（最多递归 4 层防异常抖动）。

### 2.4 俯视伪 3D 下坠与安全区散射物理
- **下坠运动学**：展品视觉高度 $h(t) = \max(0, h_0 - \frac{1}{2} g t^2)$，映射为缩放系数 $s(t) = 1 + 0.18 \cdot (h(t)/h_0)$ 及阴影偏移 $(18 \cdot h/h_0, 26 \cdot h/h_0)$。
- **触地弹射**：按各碎片质心相对撞击应力点的方向向量 $\hat{r}_i$ 与距离衰减赋予初速度 $\vec{v}_i = v_0 \cdot \text{shatter\_bounciness} \cdot \text{tableBounce} \cdot \hat{r}_i + \vec{\eta}$。
- **台面物理预设**：
  - `rosewood`（紫檀木案）：`bounce = 0.72`, `friction = 0.90`
  - `basalt`（玄武岩石）：`bounce = 0.92`, `friction = 0.92`
  - `velvet`（深青丝绒）：`bounce = 0.42`, `friction = 0.82`
- **安全区约束**：每帧更新位置后，若碎片包围盒中心超出中央操作台安全矩形 `[margin, W - margin] × [margin, H - margin]`，沿边界法线反向衰减反弹（$\times -0.45$），确保全部碎片最终停留在单手可达可视区域内。

---

## 3. PixiJS v8 高性能渲染架构

### 3.1 共享纹理 Polygon Mesh 渲染
- 展品原图（无论是外部导入图、内置程序化 Canvas 还是 UGC 压缩图）仅上传为**单张 GPU Texture**。
- 每块碎片的几何体通过 `earcut` 将其多边形顶点三角化，直接生成 `positions`（原图局部坐标）与 `uvs`（`x / texW, y / texH`）构建 PixiJS `Mesh`，完全避免透明 PNG 裁剪造成的 Overdraw 与显存膨胀。
- 选中与动画期间仅修改复合体 `Container` 的 `position / rotation / scale / zIndex`，零顶点重传。

### 3.2 渲染层级栈（Layer Stack）
1. `tableLayer`：动态平铺/拉伸的高质感工作台面纹理 + 柔和暗角光照遮罩（Vignette）。
2. `boardLayer`（启用 `sortableChildren = true`）：存放所有 `CompositeView`：
   - 每个 `CompositeView` 内部按顺序包含：`shadowGraphics`（动态软阴影）→ `thicknessGraphics`（仅 2.5D 瓷器渲染胎土断面厚度偏移层）→ `fragmentMeshes`（共享纹理多边形网格）→ `kintsugiGraphics`（内部永久金缮裂纹线）→ `haloGraphics`（选中态外延呼吸虚线框）。
3. `hintLayer`：【金石观微】共享边缘高亮脉动覆盖层（始终位于碎片之上，确保穿透遮挡可见）。
4. `vfxLayer`：撞击微尘粒子、吸附金光扫线与逸散金粉粒子、通关全屏流金特效。

---

## 4. 数据模型与持久化方案（IndexedDB）

数据库名：`splinters_db`（Version `1`），封装统一异步 API，并在浏览器禁用 IndexedDB（如极端隐私模式）时自动回退至内存 Map 存储：

```typescript
// 1. 运行时配置覆写（settings store）
interface PersistedSettings {
  id: 'global';
  soundEnabled: boolean;
  hapticEnabled: boolean;
  highQuality: boolean;
  tableTheme: 'rosewood' | 'basalt' | 'velvet';
  allowRotation: boolean; // 默认 false
  paramOverrides: Partial<GameConfig>; // 含 hint_cooldown_ms / tidy_cooldown_ms 等
}

// 2. 关卡中途自动存档（saves store, keyPath: 'levelId'）
interface LevelSaveSnapshot {
  levelId: string;
  updatedAt: number;
  seed: number;
  configSnapshot: GameConfig;
  fragments: SerializedFragmentGeometry[]; // 精确多边形与邻接信息
  composites: {
    id: string;
    fragmentIds: number[];
    x: number;
    y: number;
    rotation: number;
    zIndex: number;
    kintsugiEdgeIds: string[];
  }[];
  elapsedMs: number;
  moveCount: number;
  hintUsed: boolean;
}

// 3. 珍宝阁典藏记录（gallery store, keyPath: 'levelId'）
interface GalleryRecord {
  levelId: string;
  isUgc: boolean;
  bestStars: 1 | 2 | 3;
  bestTimeMs: number;
  bestMoves: number;
  playCount: number;
  lastCompletedAt: number;
  // 保存最新一次通关的金缮裂纹线段（归一化 0~1 坐标），用于珍宝阁双态切换重现
  latestKintsugiLines: [number, number, number, number][];
}

// 4. UGC【私家印记】作品（ugc_works store, keyPath: 'id'）
interface UgcWorkRecord {
  id: string; // e.g. 'ugc_1733300000000'
  title: string;
  createdAt: number;
  imageBlob: Blob; // 压缩后 WebP/JPEG，最大 1920x1080
  width: number;
  height: number;
  fragmentCount: 12 | 24 | 48;
  allowRotation: boolean;
  tableTheme: 'rosewood' | 'basalt' | 'velvet';
}
```

---

## 5. 外部图像导入与打包发布工具设计

为满足“支持外部图像导入，游戏打包发布时使用”的需求，构建独立的 Node CLI 工具 `tools/import-assets.ts`，通过 npm 脚本调用：

```bash
# 从默认目录 assets-import/ 导入并更新发布资源与配置清单
npm run assets:import

# 指定自定义素材目录、最大边长与输出格式
npm run assets:import -- --input /path/to/art-pack --max-size 1600 --format webp --clean
```

### 5.1 输入目录规范（`assets-import/`）

```text
assets-import/
├── manifest.json          # 可选：自定义关卡名、朝代、阶段、碎片数、是否覆盖内置关卡等
├── levels/                # 展品原图（.png / .jpg / .webp），透明 PNG 自动识别为 2.5D 异形器物
│   ├── 01_blue_white_vase.png
│   └── 02_mountain_scroll.jpg
├── tables/                # 可选：覆盖桌面贴图（rosewood.webp / basalt.webp / velvet.webp）
└── audio/                 # 可选：覆盖程序化音效（shatter.mp3 / snap.mp3 / victory.mp3 等）
```

### 5.2 核心处理流水线
1. **解析与合并元数据**：读取可选 `manifest.json`；若未配置某张图片的条目，自动根据文件名推断关卡 ID 与标题，并应用合理的默认阶段参数（如透明图默认设为 `2.5D` 瓷器类型，不透明图设为 `2D` 画作类型）。
2. **图像优化与尺寸规范化（`sharp`）**：
   - 自动按 EXIF 校正方向；
   - 长边等比缩放至 `--max-size`（默认 `1600px`，不超过 `1920px`）；
   - 保留透明通道输出优化后的 WebP/PNG 至 `public/assets/imported/levels/`。
3. **自动异形轮廓提取（`tools/silhouette-extractor.ts`）**：
   - 对含 Alpha 通道的图片读取降采样掩码（如 256px 网格，透明度阈值 `alpha >= 32`）；
   - 若透明像素占比 ≥ 5%，判定为**异形器物（2.5D）**，使用 **Marching Squares** 追踪主连通区域外边界，并通过 **Ramer-Douglas-Peucker** 算法将轮廓简化为 40~96 个高精度归一化顶点 `[0~1, 0~1]`，写入关卡清单的 `silhouette` 字段；
   - 运行时 Voronoi 直接读取该预计算轮廓，**零客户端图像轮廓扫描耗时**。
4. **自动生成类型清单**：
   - 输出 `src/config/importedLevels.generated.json`（含 `levels`、`tables`、`audio` 映射表）；
   - 支持配置 `"mode": "append" | "override"`：既可追加新关卡扩展至 60+ 关，也可按 ID 直接替换内置 15 关的程序化预览图；
   - 执行 `npm run build` 时 Vite 自动将 `public/assets/imported/` 与清单打包为完整静态发行包。
5. **一键校验与发布脚本**：提供 `npm run release`（依次执行 `assets:import`（若存在外部素材）→ `typecheck` → `test` → `vite build`）。

---

## 6. 平台适配层（Multi-Platform Adapter）

```typescript
export interface PlatformAdapter {
  readonly name: 'web-h5' | 'wechat-minigame' | 'douyin-minigame';
  vibrate(pattern: number | number[]): void;
  canShareFiles(): boolean;
  shareOrDownloadImage(blob: Blob, filename: string, title: string): Promise<'shared' | 'downloaded'>;
  requestRewardedAd?(placement: string): Promise<boolean>; // 预留激励视频免 CD 扩展
}
```
- **Web H5 实现**：
  - `vibrate`：安全检测 `typeof navigator.vibrate === 'function'`，Android Chrome 正常触发；iOS Safari 自动静默跳过并由引擎补充轻微视觉弹性反馈。
  - `shareOrDownloadImage`：优先检测 `navigator.canShare({ files })` 调起系统原生分享菜单，不支持时自动生成临时 ObjectURL 触发下载或弹出长按保存浮层。
