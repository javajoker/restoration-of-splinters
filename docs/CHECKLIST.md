# 《碎境重构》研发任务跟踪清单（CHECKLIST）

> **管理规范**：每完成一个里程碑或独立任务项，必须满足验收标准（通过类型检查/单元测试/验证）、勾选本清单状态，并执行一次规范的 Git Commit（遵循 `commit task completion` 流程）。  
> **参考文档**：[PRD.md](file:///Users/dcjojo/project/ai/photo-game/docs/PRD.md) · [DESIGN.md](file:///Users/dcjojo/project/ai/photo-game/docs/DESIGN.md) · [TECH_SPEC.md](file:///Users/dcjojo/project/ai/photo-game/docs/TECH_SPEC.md)

---

## 总进度概览

| 里程碑 | 模块名称 | 状态 | 说明 |
| --- | --- | --- | --- |
| **M0** | 项目文档与管理基线 | ✅ 已完成 | PRD / DESIGN / TECH_SPEC / CHECKLIST / README |
| **M1** | 工程脚手架、配置中心与持久化基建 | ✅ 已完成 | Vite + TS + PixiJS v8 + 配置中心 + IndexedDB |
| **M2** | 核心几何破碎与修正吸附算法 | ✅ 已完成 | Voronoi + 异形裁剪 + 修正共享边重合度 + 单测 |
| **M3** | PixiJS 渲染管线、2.5D 瓷片与物理演出 | ✅ 已完成 | 共享纹理 Mesh + 俯视下坠 + 15 关程序化艺术品 |
| **M4** | 单手交互控制、辅助功能与对局闭环 | ✅ 已完成 | 拖拽/可选旋转 + 穿透吸附 + 重整/提示 CD + 存档评星 |
| **M5** | ASMR 程序化音效与触感引擎 | ✅ 已完成 | Web Audio 合成 + 外部音频覆盖 + 震动降级 |
| **M6** | 完整 UI 视图、珍宝阁与 UGC 私家印记 | ✅ 已完成 | 三段 HUD + 300% 双态检视 + UGC + 长图海报 |
| **M7** | 外部图像导入与打包发布 CLI 工具 | ✅ 已完成 | `assets:import` + Alpha 轮廓追踪 + `release` 流水线 |
| **M8** | 性能压测、全链路验证与发布验收 | ✅ 已完成 | 60 块压测 / 浏览器实测 0 报错 / 缺陷修复 / 打包回归 |
| **M9** | 500 关真实馆藏、全屏多意外动画与视觉大升级 | ✅ 已完成 | 500 关 CC0 严检去底 / 4 套绘本意外 / 锯齿瓷片 / 细线与无裂纹通关 |

---

## M0：项目文档与管理基线

- [x] **M0-01** 完成原策划案深度审核与核心设计问题确认（修正吸附公式、旋转默认关闭可配置、俯视下坠视角、星级与 CD 配置项、资产导入工具方案）
- [x] **M0-02** 输出产品需求规格说明书 [PRD.md](file:///Users/dcjojo/project/ai/photo-game/docs/PRD.md)
- [x] **M0-03** 输出系统、视觉与交互设计文档 [DESIGN.md](file:///Users/dcjojo/project/ai/photo-game/docs/DESIGN.md)
- [x] **M0-04** 输出技术架构与算法方案文档 [TECH_SPEC.md](file:///Users/dcjojo/project/ai/photo-game/docs/TECH_SPEC.md)
- [x] **M0-05** 生成研发任务清单 [CHECKLIST.md](file:///Users/dcjojo/project/ai/photo-game/docs/CHECKLIST.md) 与 [README.md](file:///Users/dcjojo/project/ai/photo-game/README.md) 并完成基线 Git Commit

---

## M1：工程脚手架、配置中心与持久化基建

- [x] **M1-01** 初始化 `Vite + TypeScript + PixiJS v8 + Vitest` 工程配置（`package.json`、`tsconfig.json`、`vite.config.ts`、`index.html`、`.gitignore`），配置移动端 `viewport` 防缩放与安全区 CSS 基线
- [x] **M1-02** 实现核心可配置参数中心 `src/config/gameConfig.ts`：包含全量可调参数（默认 `allow_rotation: false`、`hint_cooldown_seconds`、`tidy_cooldown_seconds` 等）、边界钳制校验、订阅监听与一键重置
- [x] **M1-03** 实现平台适配层 `src/platform/adapter.ts` 与 `src/platform/webAdapter.ts`（Android 震动 + iOS 优雅降级、文件下载/Web Share 分享、预留激励视频接口）
- [x] **M1-04** 实现 `IndexedDB` 本地存储层 `src/storage/db.ts`（`progress` / `gallery` / `ugc_works` 三表 + `localStorage` 配置及无痕模式内存降级），并编写单元测试验证读写与容错

> **里程碑验收**：`npm run typecheck`、`npm run test`、`npm run build` 全部通过后提交 M1 Commit。

---

## M2：核心几何破碎与修正吸附算法

- [x] **M2-01** 实现偏心应力源动态 Voronoi 破碎器 `src/core/geometry/voronoiShatter.ts`：支持种子生成、Lloyd 轻度松弛、异形多边形布尔裁剪及最小面积碎渣自动合并
- [x] **M2-02** 实现拓扑邻接图与共享断裂边提取（`buildAdjacencyGraph` 与 `SharedEdgeInfo`）：精确构建无向邻接矩阵与共享线段表
- [x] **M2-03** 实现外延感应虚线框多边形法线扩充工具 `src/core/geometry/haloOffset.ts`（含合并后凹多边形轮廓外扩）与 Alpha 轮廓提取器 `src/core/geometry/contour.ts`
- [x] **M2-04** 实现两级碰撞与修正吸附判定器 `src/core/geometry/snapJudge.ts`：AABB 粗筛 + 逻辑邻接校验 + 可选旋转角度容差 + 共享边感应带重合度公式 + 防叠压校验（单次判定 < 1ms）
- [x] **M2-05** 实现复合刚体管理器 `src/core/gameplay/compositeGroup.ts`：支持坐标对齐、刚体组合并、开放边转永久金缮接缝、轮廓重算与存档恢复
- [x] **M2-06** 编写 `tests/m2.geometry-and-snap.test.ts`：覆盖矩形/异形裁剪、微渣合并、正确位姿重合度 = 1.0、叠压误吸拦截、旋转开关校验、穿透吸附与 60 块性能基准回归测试

> **里程碑验收**：核心算法单元测试 100% 通过，性能基准校验单次判定 < 1ms，提交 M2 Commit。

---

## M3：PixiJS v8 渲染管线、2.5D 瓷片与物理演出

- [x] **M3-01** 实现 PixiJS v8 分层舞台与 9:16 响应式中央操作台视口管理 `src/render/pixiStage.ts`（支持窗口尺寸变化与高 DPR 清晰度控制）
- [x] **M3-02** 实现共享纹理 Polygon Mesh 构建器 `src/render/fragmentMesh.ts`：使用 `earcut` 三角化与 UV 映射，支持 2.5D 瓷器胎土断面厚度层与边缘微高光，控制画布 Draw Call ≤ 10
- [x] **M3-03** 实现俯视伪 3D 下坠动画与台面散射滑移物理 `src/core/physics/fallAndScatter.ts`（1.55s 亮相 → 重力下坠缩放与投影收紧 → 触地屏震 + 3 种台面弹性/阻尼 + 安全边界防丢反弹）
- [x] **M3-04** 实现外延呼吸虚线框渲染 `src/render/haloRenderer.ts`（含接近邻居时暖金渐变反馈）与金缮流光/永久金缝/粒子特效系统 `src/render/kintsugiVfx.ts`
- [x] **M3-05** 实现内置 15 个精选关卡元数据 `src/config/builtinLevels.ts`、统一关卡注册表 `src/config/levelRegistry.ts` 及程序化艺术品与 3 款台面纹理生成器 `src/render/proceduralArt.ts`

> **里程碑验收**：在浏览器运行可完整观看 15 关的展品亮相、俯视下坠、Voronoi 异形破碎弹射与 2.5D 瓷片静态呈现，提交 M3 Commit。

---

## M4：单手交互控制、辅助功能与对局闭环

- [x] **M4-01** 实现单指触控状态机与碎片交互控制（`src/core/gameplay/levelController.ts`）：支持按压 ≥ `long_press_duration` 或拖动 > 5px 进入浮起选中态（1.05× + 柔影 + 置顶 + 虚线框）、操作台安全边界钳制；支持开启旋转时轻点顺时针旋转 `rotation_step_deg`（45°）与底部辅助旋转按钮
- [x] **M4-02** 接入实时拖拽两级吸附判定（含非可见层穿透抽离底层逻辑邻居）与 `lerp_snap_duration`（120ms）Ease-Out 平滑归位、金缮融合及链式吸附演出
- [x] **M4-03** 实现【重整桌面】辅助器 `src/core/gameplay/tidyLayout.ts`：计算底层遮挡率 ≥ 40% 碎片并弧线散排至边缘空位，接入可配置 `tidy_cooldown_seconds`
- [x] **M4-04** 实现【金石观微】提示辅助器 `src/core/gameplay/hintSystem.ts`：检索并置顶高亮一对邻接碎片共享边缘 3 秒，接入可配置 `hint_cooldown_seconds`（支持 0 关闭冷却）及激励视频回调钩子
- [x] **M4-05** 实现单局核心会话控制器 `src/core/gameplay/levelController.ts` 与 `src/core/gameplay/scoringAndSave.ts`：融合进度 `k/(N-1)` 统计、关键节点自动存档至 IndexedDB 与断线续玩恢复、1~3 星评定公式、连通分量归 1 触发通关拉镜流金封存
- [x] **M4-06** 编写评星公式、CD 冷却机制、重整算法与存档序列化恢复单元测试 `tests/m4.session-tidy-hint.test.ts`

> **里程碑验收**：可完成从开局摔碎 → 拖拽/穿透吸附/重整/提示/存档续玩 → 完整通关评星的端到端闭环，提交 M4 Commit。

---

## M5：ASMR 程序化音效与触感引擎

- [x] **M5-01** 实现 `src/audio/asmrAudio.ts` Web Audio API 程序化声学合成器：覆盖坠落撞击+瓷片脆裂、按压轻摩擦、旋转轻拨、玉石咬合“叮”、整理微风滑移、古磬提示音、五声音阶古筝/大提琴通关和弦
- [x] **M5-02** 支持移动端首次交互自动解锁 `AudioContext`，支持读取外部资产清单中的自定义音频文件热覆盖程序化默认音效
- [x] **M5-03** 将音效与平台震动反馈（40ms 撞击 / 15ms 选中 / 10+10ms 吸附 / 150ms 通关波浪震）完整绑定至对局与 UI 事件，验证静音/关震设置即时生效（`tests/m5.audio.test.ts`）

> **里程碑验收**：全交互节点具备清晰层次的拟真音效与震动反馈，无音频爆音或未解锁报错，提交 M5 Commit。

---

## M6：完整 UI 视图、珍宝阁与 UGC【私家印记】

- [x] **M6-01** 实现东方金缮视觉样式 `src/ui/styles.css` 与单页视图控制器 `src/ui/appShell.ts`（禁用移动端橡皮筋滚动、长按菜单与双击放大）
- [x] **M6-02** 实现主界面与分阶段选关页（阶段一/二/三、总修复进度、未完成关卡断点续玩横幅与确认弹窗）
- [x] **M6-03** 实现局内三段式 HUD（顶部 8% 关名+环形进度+设置、底部 12% 重整/提示带 CD 倒计时/珍宝阁、旋转模式浮标）与通关结算弹窗（`src/ui/modals.ts`）
- [x] **M6-04** 实现设置与策划参数调优弹窗（音效/震动/画质/桌面材质热切换/**碎片旋转开关**/可折叠全量参数实时调优含 CD 配置）
- [x] **M6-05** 实现珍宝阁与多维检视器 `src/ui/galleryView.ts`：分类陈列、全屏无 UI 切换、双指/滚轮 100%~300% 缩放平移、“无瑕原貌 ↔ 金缮裂纹”渐变切换、“重新摔碎”重玩（通关后更新最新裂纹与最佳记录）
- [x] **M6-06** 实现 UGC 本地相册处理器 `src/ugc/imageProcessor.ts`、创作弹窗（安全下采样 ≤1920×1080、12/24/48 片 + 旋转 + 台面自选）与【私家印记】管理（预览/重玩/删除）
- [x] **M6-07** 实现离屏 Canvas 金缮长图海报生成器 `src/ugc/posterGenerator.ts`（1080×1620 排版、金缮裂纹叠加、朱砂印章与耗时星级水印）并接入下载/系统分享

> **里程碑验收**：全部视图流转顺畅，移动端 9:16 与 PC 端响应式美观无溢出，UGC 与海报分享实测可用，提交 M6 Commit。

---

## M7：外部图像导入与打包发布 CLI 工具

- [x] **M7-01** 实现 Alpha 通道自动轮廓追踪模块 `tools/asset-importer/contour.mjs`（Marching Squares 边界追踪 + Ramer-Douglas-Peucker 顶点简化，输出归一化 `[0,1]` 多边形）
- [x] **M7-02** 实现外部资产导入 CLI `tools/asset-importer/index.mjs`（`npm run assets:import`）与校验器 `tools/asset-importer/validate.mjs`（`npm run assets:validate`）：支持 `--input` / `--file` / `--replace` / `--max-size` / `--format` / `--clean` / `--dry-run`，自动压缩图片、生成缩略图、识别透明 2.5D 器物轮廓、支持台面与音频覆盖，自动维护 `src/config/importedLevels.generated.json`
- [x] **M7-03** 创建 `assets-import/README.md` 与 `assets-import/manifest.example.json` 使用模板，配置 `npm run release` 一键导入+校验+单测+打包脚本
- [x] **M7-04** 编写导入工具与轮廓追踪端到端单元测试 `tests/m7.import-assets.test.mjs`（含矩形超大图与透明异形图真实 `sharp` 导入验证）

> **里程碑验收**：通过测试图片实际跑通 `npm run assets:import` → 游戏中加载外部真图与异形碎片 → `npm run release` 产出可用发行包，提交 M7 Commit。

---

## M8：性能压测、全链路验证与发布验收

- [x] **M8-01** 验证 60 块碎片异形瓷器满载场景（`tests/m8.perf-and-e2e.test.ts`）：Voronoi 剖分、单帧吸附检测耗时 `< 1ms`、重整排布、中途存档序列化恢复与 `60 → 1` 全流程通关评星全部通过
- [x] **M8-02** 端到端全流程真实浏览器实测验收（`http://localhost:4173/`）：验证 0 控制台报错、三阶段选关、开局坠落破碎 WebGL 渲染、提示 CD 倒计时、重整桌面、设置弹窗（默认关闭旋转 + 全量参数与 CD 调优）、珍宝阁与 UGC 入口
- [x] **M8-03** 修复浏览器实测发现的【重整桌面】边缘碎片轻微裁切问题（`tidyLayout.ts` 增加碎片包围盒半宽/半高安全内缩），同步更新 [README.md](file:///Users/dcjojo/project/ai/photo-game/README.md) 与本 CHECKLIST 状态，通过 `npm run release` 并完成最终发布 Commit

---

## M9：500 关真实博物馆馆藏、全屏多意外动画与核心体验升级

- [x] **M9-01** 修补完成后呈现无裂纹完整原图（通关流金消融切换完整原图 `Sprite`、合并跳过内部斜面描边与 `0.35px` 亚像素消缝、珍宝阁默认无瑕原貌）与打碎后 Fisher-Yates 打乱次序均匀平铺、大小适中且堆叠同坐标严格优先最上层 `hitTest`（Commit `d7754a0`）
- [x] **M9-02** 接入克利夫兰艺术博物馆 CC0 开源馆藏与 macOS Vision (`remove-bg.swift`) 批量去底管线，升级内部断裂边镜像有机锯齿（10~18 边瓷片断口）、`0.95px` 纤细拼合线型、古宣素案默认台面与无遮挡通关底部典藏交代浮卡（Commit `c869af3`）
- [x] **M9-03** 制作 4 套零 SVG 手绘绘本全屏随机意外开局动画（`accidentIntroScene.ts`：猫咪推落 / 猫狗追逐撞柜 / 宝宝踮脚碰掉 / 猫鼠大追逐），修复全屏满幅播放 Bug，为全量藏品生成中文馆藏赏析并在通关交代与珍宝阁检视页完整展示，增加四角透明 + 中轴单件连通 + 防灰底四重严格质检（Commit `95b6c93`）
- [x] **M9-04** 扩充至 **500 关真实博物馆馆藏**（320 件单件去底器物 + 180 幅满幅名画），升级 500 关分批加载（40 关/批）、搜索与关号（1–500）直达、Vite 三分包优化，通过 `npm run release` 与浏览器 0 报错 / 0 404 实机验收（Commit `f22debf`）
- [x] **M9-05** 同步更新全套项目文档（[PRD.md](file:///Users/dcjojo/project/ai/photo-game/docs/PRD.md)、[DESIGN.md](file:///Users/dcjojo/project/ai/photo-game/docs/DESIGN.md)、[TECH_SPEC.md](file:///Users/dcjojo/project/ai/photo-game/docs/TECH_SPEC.md)、[CHECKLIST.md](file:///Users/dcjojo/project/ai/photo-game/docs/CHECKLIST.md)、[README.md](file:///Users/dcjojo/project/ai/photo-game/README.md)）至 v1.1 现网基线


---

## M10 · 微信小程序版本、开机页、关卡加载进度条与动态版本增量加载（v1.2）

- [x] **M10-01** 设计并实现动态关卡版本格式与增量同步核心引擎（[versionedCatalog.ts](file:///Users/dcjojo/project/ai/photo-game/src/core/catalog/versionedCatalog.ts)）：支持 `catalog.index.json`、分包独立 `version + sha256` 差异比对、0 字节跳过已缓存分包、单关 `assetVersion` 精准失效与单元测试（[m10.versioned-catalog.test.ts](file:///Users/dcjojo/project/ai/photo-game/tests/m10.versioned-catalog.test.ts)）
- [x] **M10-02** 构建单源双端核心算法包与 CDN 分包管线（[wxEntry.ts](file:///Users/dcjojo/project/ai/photo-game/src/core/wxEntry.ts)、[build-wx-release.mjs](file:///Users/dcjojo/project/ai/photo-game/tools/wechat/build-wx-release.mjs)、[cdn-dev-server.mjs](file:///Users/dcjojo/project/ai/photo-game/tools/wechat/cdn-dev-server.mjs)）：前 20 关内置进小程序主包（`< 2.00 MB`），第 21~500 关按分包输出至 `cdn-dist/` 与 `public/cdn/`
- [x] **M10-03** 实现完整原生微信小程序工程（`miniprogram/`）：含 `pages/splash` 开机增量同步页、`pages/home` 馆藏主殿与设置、`pages/play` 原生 Canvas 2D 修复台与实时关卡下载进度条、`pages/gallery` 珍宝阁赏玩及 [miniprogram/README.md](file:///Users/dcjojo/project/ai/photo-game/miniprogram/README.md)
- [x] **M10-04** 在 Web H5 同步落地开机启动页、动态版本增量同步（[webCatalogClient.ts](file:///Users/dcjojo/project/ai/photo-game/src/core/catalog/webCatalogClient.ts)）与关卡加载字节进度条，打通双端一致体验
- [x] **M10-05** 同步更新全套文档至 v1.2 并完成全量发布构建（`npm run release`）与浏览器 E2E 实测验收


---

## 里程碑 M10：微信小程序版、开机启动页、关卡进度条与动态版本增量加载（v1.2）

- [x] **M10-01** 设计并实现动态关卡版本格式与增量同步引擎（[versionedCatalog.ts](file:///Users/dcjojo/project/ai/photo-game/src/core/catalog/versionedCatalog.ts) + [m10.versioned-catalog.test.ts](file:///Users/dcjojo/project/ai/photo-game/tests/m10.versioned-catalog.test.ts)）：支持 `catalog.index.json`、分包 `version + sha256` 最小增量 Diff、跨版本 `deltas` 与单关 `assetVersion` 缓存精准失效
- [x] **M10-02** 构建双端同源核心打包与小程序/CDN 一键发布管线（[wxEntry.ts](file:///Users/dcjojo/project/ai/photo-game/src/core/wxEntry.ts)、[build-wx-release.mjs](file:///Users/dcjojo/project/ai/photo-game/tools/wechat/build-wx-release.mjs)、[cdn-dev-server.mjs](file:///Users/dcjojo/project/ai/photo-game/tools/wechat/cdn-dev-server.mjs)）：主包内置前 20 关 + 4 套意外场景严格 `< 2.00 MB`，剩余 480 关分 5 包输出至 `cdn-dist/`
- [x] **M10-03** 完成完整可导入微信开发者工具的原生微信小程序工程（`miniprogram/`）：含开机启动页（`pages/splash`）、500 关馆藏主页（`pages/home`）、Canvas 2D 修复台与实时关卡资源加载进度条（`pages/play`）、珍宝阁（`pages/gallery`）及持久化 CDN 缓存管理（`utils/catalogManager.js`）
- [x] **M10-04** Web H5 同步接入开机启动页、动态版本增量同步与实时关卡资源加载进度条（[webCatalogClient.ts](file:///Users/dcjojo/project/ai/photo-game/src/core/catalog/webCatalogClient.ts)、[appShell.ts](file:///Users/dcjojo/project/ai/photo-game/src/ui/appShell.ts)、[levelController.ts](file:///Users/dcjojo/project/ai/photo-game/src/core/gameplay/levelController.ts)）
- [ ] **M10-05** 运行 `npm run release` 全量验证（类型检查 + 27 项单测 + Vite 构建 + 小程序 2MB 包体审计）并在浏览器端完成开机页 → 增量同步 → 关卡加载进度条端到端实测
