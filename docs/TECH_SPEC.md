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

## 5. v1.2+ 双端同源架构、零 WebP 资产与增量同步协议

### 5.1 共享核心算法打包（单源双端）
- `src/core/wxEntry.ts` 通过 `esbuild` 编译为单文件 CommonJS 模块 `miniprogram/lib/core-bundle.js`，将以下核心逻辑 100% 复用于 Web H5 与微信小程序：
  - **预裁切无漏缝 Voronoi 碎裂（`voronoiShatter.ts`）**：在凸包与器物轮廓做布尔交集之前，对共享中垂线执行规范化起点/终点排序的确定性折线扰动，随后再用同一条扰动共享边界与外轮廓求交，消除尖锐非凸器物（如 `No.005` 唐代三彩镇墓兽）的锯齿错位与细缝，同时内置碎片连通性校验。
  - **刚体复合与吸附（`CompositeManager` / `snapJudge.ts`）**：扩展 AABB 粗筛 + 拓扑邻接校验 + 共享边贴合度计算。
  - **全桌面防遮挡重整（`tidyLayout.ts`）**：`computeTidyLayoutPlan` 采用双阶段算法：
    1. **阶段 1（自适应多行货架平铺）**：遍历候选间距 `[14, 10, 7, 4, 2, 0]`，按组高度/面积降序排列后铺满整个安全桌面（含中心区域），每行水平 `space-evenly`、行间垂直 `space-evenly`，尽量使任意两组之间 **0 重叠**；
    2. **阶段 2（稠密棋盘压缩 + 24 轮成对 AABB 排斥松弛）**：当 60 块级稠密关卡的理想行总高度超过桌面高度时，按比例压缩行距并执行 24 轮成对 AABB 最小分离推开与 `safeBounds` 钳制，将遮挡率压至最低。
  - **下一关选关算法（`nextLevelPicker.ts`）**：`pickNextLevel` 无论处于随机还是顺序模式，均先过滤掉当前关及全部已通关关卡（`!clearedIds.has(l.id)`）；开启 `random_next_level`（默认 `true`）时在本地已缓存/离线可用未通关池中随机抽取（若均已通关则回退至全量未通关池），关闭时按 `order` 递增取下一未通关关卡（末尾自动回绕至更早未通关关卡），不重复已完成关卡。
  - **提示、冷却与评星（`HintAssistant` / `CooldownTracker` / `starRating.ts`）**：双端均高亮展示相邻碎片的匹配断口折线（小程序端 `renderHintEdges` 与 Web 端完全对齐）。
  - **动态增量同步引擎（`versionedCatalog.ts`）**：`computeIncrementalSyncPlan` / `applyIncrementalPacks`。

### 5.2 零 WebP 跨端资产与 20 关紧凑 ZIP 分包协议
- **零 WebP 策略**：微信 `.wxapkg` 代码包白名单拒绝 `.webp` 且部分机型离线解码不一致，因此小程序主包（`miniprogram/`）与 CDN 离线分包（`cdn-dist/`）统一采用 **PNG（保留透明通道的去底器物/立绘/Logo）+ JPG（满幅名画/场景背景/启动图）**，严格做到 0 个 `.webp` 文件。
- **打包脚本**（`npm run build:wechat` → `tools/wechat/build-wx-release.mjs`）：
  1. 编译 `miniprogram/lib/core-bundle.js`；
  2. 压制前 20 关离线 PNG/JPG、4 套意外背景/角色立绘与启动底图/Logo 至 `miniprogram/assets/`，自动审计 `miniprogram/` 总体积严格 `< 2.00 MB`（实测约 `1.44 MB`）；
  3. 输出全量 `cdn-dist/`（已加入 `.gitignore`）：
     - `catalog.index.json`（Schema v1 索引，含 `catalogZip` 全量清单包元数据与 `packs[]` 列表）；
     - `packs/catalog-all.v1.1.0.zip`（含全部 500 关元数据的单包清单）；
     - 24 个 20 关紧凑 ZIP 分包 `bundles/pack-021-040.v1.1.0.zip` … `pack-481-500.v1.1.0.zip`（每包约 1.8~2.8 MB，内含本段 20 关的 `levels.json`、`main` 与 `thumb` PNG/JPG 图片）及对应的 JSON 索引与单图文件。
- **严格隔离的双缓存模式**（默认 `zip`）：
  - **ZIP 模式（默认）**：启动页与手动“检查并同步更新”仅走 `catalog.index.json` → `catalog-all.zip` + 缺失/过期分包 `bundles/pack-xxx.zip` 增量全量抓取并原地解压至 `wx.env.USER_DATA_PATH/splinters_cache/`，绝不退回单图请求；
  - **索引-单文件模式**：仅拉取变更的 `packs/*.json` 清单，按需进入关卡时再下载单图（带 `onProgressUpdate` / `ReadableStream` 实时字节进度条）。
- **Android 兼容 Canvas 2D 图片加载（`miniprogram/pages/play/play.js`）**：对包内相对路径与缓存路径提供三层兜底（`USER_DATA_PATH` 镜像落盘 → `wx.getImageInfo` 规范化路径 → Base64 Data URI）。
- **本地模拟 CDN**：`npm run cdn:serve`（`tools/wechat/cdn-dev-server.mjs`）提供带 CORS 与可选限速延迟（`CDN_DELAY_MS`）的本地静态服（默认 `http://127.0.0.1:4180`），便于在微信开发者工具与 Web H5 直接验证增量同步与解压落盘。
