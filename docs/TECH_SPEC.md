# 《碎境重构》技术架构、核心算法与资产管线方案（TECH_SPEC）

- **文档版本**：v1.1（同步 500 关真实博物馆馆藏、macOS Vision 去底质检与全屏多意外引擎）
- **关联文档**：[PRD.md](file:///Users/dcjojo/project/ai/photo-game/docs/PRD.md) | [DESIGN.md](file:///Users/dcjojo/project/ai/photo-game/docs/DESIGN.md) | [CHECKLIST.md](file:///Users/dcjojo/project/ai/photo-game/docs/CHECKLIST.md)

---

## 1. 技术选型与分包策略

| 层次 | 选型方案 | 说明 |
| --- | --- | --- |
| 构建与语言 | **Vite 6 + TypeScript 5 (Strict)** | 通过 `manualChunks` 拆分为 `index`（67 KB gz）、`museum-catalog`（500 关元数据与轮廓，110 KB gz）、`vendor-pixi`（175 KB gz）三块独立缓存包 |
| 2D WebGL 渲染 | **PixiJS v8** | 共享单纹理 `MeshGeometry` + `earcut` 三角化，全场 Draw Call ≤ 10 |
| 几何与剖分 | **d3-delaunay + polygon-clipping + earcut** | 应力源 Voronoi、异形轮廓布尔裁剪、镜像有机锯齿折点与外延 Halo |
| 持久化存储 | **IndexedDB (`idb`) + `localStorage`** | `progress` / `gallery` / `ugc_works` 三表存储，支持 Blob 与配额容错 |
| 音效引擎 | **Web Audio API** | 程序化 ASMR 声学建模合成 + 外部音频热覆盖 |
| 博物馆采集与去底工具 | **Node.js ESM + `sharp` + macOS Vision Swift (`VNGenerateForegroundInstanceMaskRequest`)** | 自动化采集 500 关 CC0 馆藏、神经引擎批量去底、四重质检、压缩轮廓并纳入发布构建 |
| 自动化测试 | **Vitest + fake-indexeddb** | 8 个测试套件 / 25 项核心测试覆盖几何、吸附、物理、存档、音效、UGC、导入工具与 60 片压力回归 |

---

## 2. 实际工程目录结构

```text
photo-game/
├── docs/
│   ├── PRD.md                     # 产品需求规格说明书 (v1.1)
│   ├── DESIGN.md                  # 系统、UI 与视听交互设计 (v1.1)
│   ├── TECH_SPEC.md               # 技术架构、核心算法与工具方案 (v1.1)
│   └── CHECKLIST.md               # 研发任务跟踪清单 (M0~M9)
├── tools/asset-importer/
│   ├── index.mjs                  # 外部图像批量/单图导入 CLI (npm run assets:import)
│   ├── validate.mjs               # 500 关清单与静态资源完整性校验 CLI (npm run assets:validate)
│   ├── contour.mjs                # 离线 Marching Squares + RDP 轮廓提取器
│   ├── remove-bg.swift            # macOS Vision Neural Engine 批量去背景与紧凑裁切工具
│   └── fetch-museum-100.mjs       # 克利夫兰博物馆 CC0 馆藏批量采集/去底/质检脚本 (--count 500)
├── assets-import/                 # 外部素材手动导入目录（含 README 与 manifest.example.json）
├── public/assets/
│   ├── accidents/                 # 4 套全屏手绘绘本背景图 + 3 套去底动画角色精灵 (WebP)
│   ├── ui/                        # 奶牛猫去底角色精灵 (mischievous-cat.webp)
│   └── imported/levels/           # 500 关优化 WebP 大图（≤800px）与缩略图（≤220px），总计 ~27 MB
├── src/
│   ├── main.ts                    # 应用入口
│   ├── config/
│   │   ├── gameConfig.ts          # 核心可配置参数中心（含允许旋转/CD/案台/线型开关）
│   │   ├── tables.ts              # 4 款案台材质与物理预设（古宣素案/紫檀木/玄武岩/天青丝绒）
│   │   ├── builtinLevels.ts       # 15 关内置程序化兜底关卡定义
│   │   ├── importedLevels.generated.json # 500 关真实博物馆馆藏清单（replaceBuiltins: true）
│   │   └── levelRegistry.ts       # 统一关卡注册与顺序索引
│   ├── core/
│   │   ├── geometry/
│   │   │   ├── types.ts           # Vec2 / Polygon / AABB / Segment / SeededRNG
│   │   │   ├── contour.ts         # 运行期 Alpha 轮廓提取（UGC/程序化）
│   │   │   ├── voronoiShatter.ts  # 应力源 Voronoi + 异形裁剪 + 微渣合并 + 镜像有机锯齿断裂边
│   │   │   ├── haloOffset.ts      # 外延虚线框法线扩展与复合体并集外轮廓
│   │   │   └── snapJudge.ts       # 两级碰撞筛选 + 修正版共享边贴合度吸附判定
│   │   ├── physics/
│   │   │   └── fallAndScatter.ts  # Fisher-Yates 打乱均匀平铺 + 二次贝塞尔爆发落位 + 安全区约束
│   │   └── gameplay/
│   │       ├── compositeGroup.ts  # 复合刚体管理、双阶段最上层优先 hitTest、链式吸附与存档恢复
│   │       ├── levelController.ts # 单局会话主控、全屏意外演出调度、手势状态机与无裂纹通关过渡
│   │       ├── tidyLayout.ts      # 【重整桌面】遮挡率计算与按碎片半宽/半高防裁切排布
│   │       ├── hintSystem.ts      # 【金石观微】可配置 CD 与最佳邻接对高亮
│   │       └── scoringAndSave.ts  # 1~3 星评定公式与进度快照序列化
│   ├── render/
│   │   ├── pixiStage.ts           # PixiJS v8 分层全屏舞台、syncSizeNow() 与 ResizeObserver
│   │   ├── accidentIntroScene.ts  # 4 套全屏写实绘本随机意外多帧动画引擎（支持动态 resize cover）
│   │   ├── fragmentMesh.ts        # 共享纹理合批 Mesh（0.35px 消缝）、外露边精细轮廓（跳过已融合边）
│   │   ├── haloRenderer.ts        # 呼吸微光外延虚线框
│   │   ├── kintsugiVfx.ts         # 0.95px 纤细拼合线型 + 流金瞬态扫光与粒子系统
│   │   └── proceduralArt.ts       # 4 款案台程序化纹理（含古宣素案青花角饰）与 15 关兜底艺术品
│   ├── audio/asmrAudio.ts         # Web Audio API 拟真 ASMR 合成引擎
│   ├── platform/                  # IPlatformAdapter 与 Web H5 适配实现
│   ├── storage/db.ts              # IndexedDB 持久化封装
│   ├── ugc/                       # 本地相册安全下采样与 1080×1620 典藏海报合成
│   └── ui/                        # styles.css / appShell.ts / galleryView.ts / modals.ts / thumbCache.ts
└── tests/                         # M1~M8 共 8 组 25 项自动化测试
```

---

## 3. 核心算法与工程机制

### 3.1 有机多边形锯齿 Voronoi 破碎（`voronoiShatter.ts`）
1. 在展品有效边界（矩形或预烘焙器物轮廓 `contourPolygon`）内采用带应力源偏移的种子采样 + 1 轮温和 Lloyd 松弛，调用 `d3-delaunay` 生成基础 Voronoi 单元并与外轮廓做布尔交集。
2. **微渣合并**：设定 `minShardArea = max(avgArea * 0.32, min(avgArea * 0.45, 420))`，自动将过小碎渣合并至共享最长边的邻居，保证移动端单指点选舒适。
3. **规范边缓存的镜像有机锯齿（`applyOrganicCeramicFracture`）**：
   - 判断每条多边形边中点到外轮廓的距离：贴近外轮廓的器物边界保持原样光滑；
   - 内部断裂边按 0.5px 量化端点生成规范缓存键 `key(P0, P1)`，依据边长生成 1~3 个垂向折点（振幅上限 `min(7.5px, 0.11 * len)` 且校验落在边界内）；
   - 相邻两块碎片分别正向/逆向读取同一缓存折点列表，使每块碎片自然呈现 **10~18 边逼真瓷片断口**且相邻块严丝合缝咬合。

### 3.2 打乱次序均匀平铺（`fallAndScatter.ts`）
- 撞击瞬间根据中央 80% 安全区宽高比构建均匀网格泊位（自动按平均碎片半宽/半高内缩边界），通过 **Fisher-Yates 算法**彻底打乱碎片槽位与 `zIndex` 层级次序。
- 通过 Ease-Out Cubic 驱动的二次贝塞尔曲线完成「径向瞬间爆发 → 平滑落位均匀平铺」，并对每块碎片按自身包围盒半宽/半高钳制在可视区域内，杜绝边缘裁切。

### 3.3 堆叠同坐标严格顶层命中（`compositeGroup.ts`）
- `hitTest(worldX, worldY, touchSlopPx = 8)` 采用双阶段严格排序判定：
  - **Pass 1（精确多边形包含）**：按 `b.zIndex - a.zIndex || b.groupId - a.groupId` 严格降序遍历，堆叠于同一坐标时绝对命中视觉最上层碎片；
  - **Pass 2（8px 手指边缘容错）**：仅在 Pass 1 未命中任何多边形内部时触发，仍保持最上层优先；
- 每次 `bringToFront` / 合并后立即调用 `stage.boardLayer.sortChildren()`，确保 WebGL 渲染次序与命中次序零延迟同步。

### 3.4 修正版共享边贴合度吸附判定（`snapJudge.ts`）
- 第一级扩展 AABB 粗筛 → 第二级拓扑邻接校验 + 可选角度容差（`±15°`）+ 共享边理论感应带重合度计算（完美拼合得 `1.00`，叠加防向内叠压误吸惩罚）；
- 与渲染层级解耦实现非可见层逻辑穿透，吸附完成后支持最多 4 层链式吸附；60 块满载场景单帧判定耗时 `< 0.2ms`。

### 3.5 拼合纤细线型与通关无裂纹还原（`fragmentMesh.ts` / `kintsugiVfx.ts` / `levelController.ts`）
- 碎片 `MeshGeometry` 顶点做 `0.35px` 极微外扩（UV 钳制 `[0,1]`）消除 WebGL 多边形拼接亚像素细缝；`redrawGroupBevel` 自动跳过已融合的内部共享边，仅绘制外露边界轮廓。
- 拼合过程中通过 `redrawKintsugiSeams` 绘制 `0.95px` 纤细古瓷灰线（或 `1.05px` 细金丝）。
- 连通分量归 1 时，`beginVictorySequence` 预建完整高清原图 `Sprite`，前半段流金闪过修复接缝，后半段将碎片容器淡出为 0、完整原图平滑淡入至 `alpha = 1`，呈现 **100% 无裂纹完整原图**并伴随底部典藏交代浮卡。

---

## 4. 500 关博物馆采集、macOS Vision 去底与外部导入管线

### 4.1 500 关 CC0 馆藏批量采集（`tools/asset-importer/fetch-museum-100.mjs`）
```bash
# 重新采集并生成指定关数的真实博物馆馆藏（默认 500 关）
node tools/asset-importer/fetch-museum-100.mjs --count 500
```
- **数据源**：Cleveland Museum of Art Open Access API（CC0 1.0 Public Domain），分页拉取中国/世界陶瓷、玻璃器、欧美油画与日本浮世绘。
- **macOS Vision 神经引擎去底（`remove-bg.swift`）**：编译原生 Swift 可执行程序调用 `VNGenerateForegroundInstanceMaskRequest` 批量去除器物背景并紧凑裁切透明白边。
- **四重自动化质检**：
  1. 器物四角 `6×6` 全透明校验（`avgAlpha < 10`）；
  2. 外缘 2px 边框透明率 `≥ 72%` 且实心面积占比 `18%~86%`；
  3. **中轴单件连通性校验**（中轴 8% 宽竖带不透明占比 `≥ 10%`），自动剔除左右并排双件陶俑/对瓶；
  4. 名画满幅防灰底校验（拒绝贝壳/扇面/立轴及四角低方差低饱和度棚拍背景）。
- **压缩与元数据**：输出 `≤800px` 主图 WebP、`≤220px` 缩略图 WebP、≤58 顶点 3 位小数紧凑轮廓及完整中文赏析描述至 `src/config/importedLevels.generated.json`。

### 4.2 外部自定义图像导入与发布命令
```bash
# 批量导入 assets-import/ 外部图片、案台或音频
npm run assets:import -- --input ./assets-import --max-size 1600 --format webp

# 单张替换或新增关卡
npm run assets:import -- --file ./my-vase.png --replace museum-001 --name "青花龙纹瓶"

# 校验 500 关全部资源完整性 + TypeScript + 25 项单测 + Vite 生产分包构建
npm run release
```


---

## 9. v1.2 微信小程序架构与动态版本增量同步协议

### 9.1 共享核心算法打包（单源双端）
- `src/core/wxEntry.ts` 通过 `esbuild` 编译为 CommonJS 模块 `miniprogram/lib/core-bundle.js`，将 Voronoi 有机碎裂、外延检测光环、修正版共享边吸附、`CompositeManager`、打乱平铺物理、重整桌面、提示冷却、星级评定及版本增量同步引擎 100% 复用于微信小程序，避免双端逻辑分叉。
- 打包脚本：`tools/wechat/build-wx-release.mjs`（`npm run build:wechat`）自动完成：
  1. 编译 `miniprogram/lib/core-bundle.js`；
  2. 为小程序主包轻量化压缩前 20 关（`<=640px` WebP）及 4 套意外背景/角色立绘，并校验 `miniprogram/` 总字节数严格 `< 2.00 MB`；
  3. 生成 6 个版本化分包（`pack-001-020`、`pack-021-100`、`pack-101-200`、`pack-201-300`、`pack-301-400`、`pack-401-500`）及根索引 `catalog.index.json`，同步输出至 `cdn-dist/`（供上传 COS/OSS/R2）和 `public/cdn/`（供 Web H5 同步体验）。
- 本地模拟 CDN：`tools/wechat/cdn-dev-server.mjs`（`npm run cdn:serve`），支持 CORS 与 `CDN_DELAY_MS` 限速模拟。

### 9.2 动态关卡版本格式（Schema v1）
CDN 根目录提供 `catalog.index.json`：
```json
{
  "schemaVersion": 1,
  "catalogVersion": "1.1.0",
  "minClientVersion": "1.0.0",
  "cdnBaseUrl": "https://cdn.example.com/splinters",
  "bundledCount": 20,
  "totalLevels": 500,
  "packs": [
    {
      "packId": "pack-001-020",
      "version": "1.0.0",
      "range": [1, 20],
      "levelCount": 20,
      "bundled": true,
      "sha256": "...",
      "sizeBytes": 27848,
      "url": "packs/pack-001-020.v1.0.0.json"
    }
  ],
  "deltas": [
    {
      "fromVersion": "1.0.0",
      "toVersion": "1.1.0",
      "addedPackIds": ["pack-021-100", "pack-101-200", "pack-201-300", "pack-301-400", "pack-401-500"],
      "updatedPackIds": [],
      "removedPackIds": [],
      "removedLevelIds": []
    }
  ]
}
```
- **增量同步算法** (`src/core/catalog/versionedCatalog.ts`)：
  - `computeIncrementalSyncPlan(localState, remoteIndex)` 对比每个分包的 `(version, sha256, levelCount)`，仅筛选新增或变更分包，一致分包 0 字节跳过。
  - `applyIncrementalPacks(...)` 合并最新分包并比对每关 `assetVersion`，返回 `invalidatedLevelIds` 供客户端精准删除旧版图片缓存（小程序端清理 `wx.env.USER_DATA_PATH/splinters_cache/`，Web 端撤销对应 Blob URL 缓存）。
- **关卡资源实时进度加载**：
  - 微信小程序端（`miniprogram/utils/catalogManager.js`）：未缓存 CDN 关卡调用 `wx.downloadFile` 并绑定 `onProgressUpdate` 实时回调百分比与传输 KB 数，完成后 `fs.saveFileSync` 持久化落盘。
  - Web H5 端（`src/core/catalog/webCatalogClient.ts`）：使用 `fetch` + `ReadableStream` 按字节统计 `received / content-length` 实时驱动关卡加载进度条，并缓存至内存 Blob URL 表。


---

## 8. 微信小程序双端同源架构与动态版本增量协议（v1.2 新增）

### 8.1 同源核心算法打包 (`src/core/wxEntry.ts` → `miniprogram/lib/core-bundle.js`)
- 使用 `esbuild` 将 `src/core/wxEntry.ts` 编译为单文件 CommonJS 模块 `miniprogram/lib/core-bundle.js`，直接向微信小程序暴露与 Web H5 100% 一致的几何碎裂（`generateVoronoiShatter`）、刚体复合与吸附（`CompositeManager`）、均匀打乱平铺（`createScatterVelocities` / `stepScatterPhysics`）、重整桌面（`computeTidyLayoutPlan`）、提示与冷却（`HintAssistant` / `CooldownTracker`）、评星（`calculateStarRating`）及增量同步算法（`computeIncrementalSyncPlan` / `applyIncrementalPacks`）。

### 8.2 动态版本增量同步格式 (`src/core/catalog/versionedCatalog.ts`)
```json
{
  "schemaVersion": 1,
  "catalogVersion": "1.1.0",
  "minClientVersion": "1.0.0",
  "cdnBaseUrl": "https://cdn.example.com/splinters",
  "bundledCount": 20,
  "totalLevels": 500,
  "packs": [
    {
      "packId": "pack-001-020",
      "version": "1.0.0",
      "range": [1, 20],
      "levelCount": 20,
      "bundled": true,
      "sha256": "52368dec9589bb49",
      "sizeBytes": 27894,
      "url": "packs/pack-001-020.v1.0.0.json"
    }
  ],
  "deltas": [
    {
      "fromVersion": "1.0.0",
      "toVersion": "1.1.0",
      "addedPackIds": ["pack-021-100", "pack-101-200", "pack-201-300", "pack-301-400", "pack-401-500"],
      "updatedPackIds": [],
      "removedPackIds": [],
      "removedLevelIds": []
    }
  ]
}
```
- **增量 Diff 规则**：`computeIncrementalSyncPlan(localState, remoteIndex)` 对比每个分包的 `version`、`sha256`、`levelCount`，一致则 0 字节跳过；仅拉取新增或变更分包，并结合 `deltas[].removedLevelIds` 与单关 `assetVersion` 变更自动返回 `invalidatedLevelIds` 触发精准清缓存。

### 8.3 小程序构建与本地 CDN 模拟工具
- `npm run build:wechat`（`tools/wechat/build-wx-release.mjs`）：
  1. 编译 `miniprogram/lib/core-bundle.js`；
  2. 压缩前 20 关 WebP（`<=640px`）与 4 套意外背景/立绘至 `miniprogram/assets/`，自动审计 `miniprogram/` 总体积严格 `< 2.00 MB`；
  3. 输出全量 `cdn-dist/`（`catalog.index.json` + 6 个版本分包 + 500 关高清 WebP，已加入 `.gitignore`）并同步元数据分包至 `public/cdn/` 供 Web H5 端开箱体验增量同步。
- `npm run cdn:serve`（`tools/wechat/cdn-dev-server.mjs`）：启动本地带 CORS 与可选限速延迟（`CDN_DELAY_MS`）的模拟 CDN 服务器（默认 `http://127.0.0.1:4180`），方便在微信开发者工具中直接验证增量同步与加载进度条。
