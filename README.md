# 《碎境重构》（Restoration of Splinters）

> 一款融合**趣味随机意外破碎剧情**、**500 关真实博物馆古瓷/名画有机锯齿拼图**、**破镜重圆无瑕还原体验**与**微信小程序 20 关内置 + 480 关 CDN 动态版本增量加载**的竖屏单手休闲益智游戏（Web H5 + 原生微信小程序双端同源）。

## 快速开始

```bash
# 安装依赖
npm install

# 本地开发预览 Web H5（含开机启动页、动态版本增量同步与关卡加载进度条）
npm run dev

# 运行全部 27 项单元、60 块碎片满载压力测试及动态版本增量同步单测
npm test

# 构建微信小程序主包（20 关内置 < 2MB）与 CDN 增量分包目录（cdn-dist/ & public/cdn/）
npm run build:wechat

# 启动本地模拟 CDN 服务（默认 http://127.0.0.1:4180，供微信开发者工具联调）
npm run cdn:serve

# 一键全量发布打包（资源校验 -> TypeScript -> 27 项单测 -> Web dist/ -> 小程序包与 CDN 分包）
npm run release
```

## 核心特性概览

- **微信小程序双端同源版本 (`miniprogram/`)**：
  - **默认前 20 关主包内置 + 后 480 关 CDN 动态加载**：小程序主包内含 `No.001 ~ No.020` 轻量化 WebP、4 套手绘意外场景及共享核心引擎 `lib/core-bundle.js`，整包体积约 **0.9 MB**（远低于微信 2.00 MB 主包限制）；打开小程序后从 CDN 按版本增量同步第 `No.021 ~ No.500` 关。
  - **游戏开机启动页面**：宋韵金缮启动视觉 + 实时 4 阶段增量同步进度条（`内置20关 → 版本校验 → 增量同步 → 开馆就绪`），无网环境自动回退至离线 20 关可玩模式。
  - **关卡资源加载进度条**：加载未缓存的 CDN 关卡时实时展示 `0% ~ 100%` 与已下载 KB 数，并持久化缓存至本地文件系统（内置与已缓存关卡 `0ms` 秒开）。
  - **动态关卡版本格式与按版本增量更新**：基于 `catalog.index.json`（含 `catalogVersion`、各分包 `version + sha256 + sizeBytes + url` 及跨版本 `deltas`），仅拉取新增或指纹变更的分包，未变更分包 **0 字节跳过**，单关 `assetVersion` 变更时自动清理旧缓存。
- **500 关真实博物馆 CC0 馆藏**：精选自克利夫兰艺术博物馆（Cleveland Museum of Art）CC0 开放馆藏——包含 **320 件经 macOS Vision 精准去底的单体古瓷/琉璃器物** 与 **180 幅满幅传世名画**，全部配备中文馆藏赏析介绍，支持 40 关/批流畅加载、关键词搜索与 `1–500` 关号直达。
- **4 套全屏手绘绘本随机意外开局动画（零 SVG）**：坏笑猫咪推落、猫狗追逐撞翻边柜、好奇小宝宝踮脚碰掉、经典猫鼠大追逐，100% 满屏覆盖播放并支持轻点跳过。
- **有机多边形锯齿破碎与均匀打乱平铺**：保留真实器物光滑外轮廓的同时为内部断裂边生成镜像有机折点（10~18 边逼真瓷片断口），Fisher-Yates 打乱次序均匀平铺在**古宣素案**（及紫檀木案/玄武岩石/天青丝绒）安全区内，堆叠同坐标严格优先选中最上层碎片。
- **纤细拼合线型与无裂纹完整还原**：拼合过程中呈现 `0.95px` 纤细古瓷灰线（可选金缮细金丝），最后一片吸附后流金一闪彻底消融所有裂纹，上方完整无遮挡呈现**无裂纹真实馆藏原图**，下方滑出含完整中文赏析的典藏交代卡。
- **可配置玩法、珍宝阁与 UGC**：默认关闭碎片旋转（设置中可开启 45° 轻点旋转）；【金石观微】与【重整桌面】冷却 CD 均可配置；珍宝阁默认无瑕原貌支持 300% 缩放检视与中文赏析阅读；Web 端支持 UGC 相册导入与 `1080×1620` 分享长图导出。

## 博物馆采集与外部图像导入工具

```bash
# 重新采集并生成指定关数的 CC0 真实博物馆馆藏（macOS Vision 自动去背景 + 严格质检）
node tools/asset-importer/fetch-museum-100.mjs --count 500

# 批量导入自定义外部目录图片/案台/音频（详阅 assets-import/README.md）
npm run assets:import -- --input ./assets-import --max-size 1600 --format webp

# 单张替换或新增关卡
npm run assets:import -- --file ./my-vase.png --replace museum-001 --name "青花龙纹瓶"

# 校验 500 关清单与全部静态资源完整性
npm run assets:validate
```

## 项目文档导航

- **微信小程序接入与 CDN 发布指南**：[miniprogram/README.md](file:///Users/dcjojo/project/ai/photo-game/miniprogram/README.md)
- **产品需求规格说明书（v1.2）**：[docs/PRD.md](file:///Users/dcjojo/project/ai/photo-game/docs/PRD.md)
- **系统、UI 与视听交互设计（v1.2）**：[docs/DESIGN.md](file:///Users/dcjojo/project/ai/photo-game/docs/DESIGN.md)
- **技术架构、核心算法与资产管线方案（v1.2）**：[docs/TECH_SPEC.md](file:///Users/dcjojo/project/ai/photo-game/docs/TECH_SPEC.md)
- **研发任务跟踪清单（M0–M10 全量完成）**：[docs/CHECKLIST.md](file:///Users/dcjojo/project/ai/photo-game/docs/CHECKLIST.md)
- **外部素材导入模板说明**：[assets-import/README.md](file:///Users/dcjojo/project/ai/photo-game/assets-import/README.md)
