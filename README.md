# 《碎境重构》（Restoration of Splinters）

> 一款融合**趣味随机意外破碎剧情**、**500 关真实博物馆古瓷/名画有机锯齿拼图**与**破镜重圆无瑕还原体验**的竖屏单手 H5 休闲益智游戏。

## 快速开始

```bash
# 安装依赖
npm install

# 本地开发预览（支持移动端竖屏与 PC 桌面端居中预览）
npm run dev

# 运行全部 25 项单元与 60 块碎片满载压力测试
npm test

# 一键发布打包（外部资源导入检查 -> 500 关资产完整性校验 -> TypeScript -> 25 项单测 -> Vite 三分包构建 dist/）
npm run release
```

## 核心特性概览

- **500 关真实博物馆 CC0 馆藏**：精选自克利夫兰艺术博物馆（Cleveland Museum of Art）CC0 开放馆藏——包含 **320 件经 macOS Vision 精准去底的单体古瓷/琉璃器物**（通过四角全透明 + 外缘透明率 + 中轴单件连通性严格质检）与 **180 幅满幅传世名画**，全部配备中文馆藏赏析介绍，支持 40 关/批流畅加载、关键词搜索与 `1–500` 关号直达。
- **4 套全屏手绘绘本随机意外开局动画（零 SVG）**：坏笑猫咪推落、猫狗追逐撞翻边柜、好奇小宝宝踮脚碰掉、经典猫鼠大追逐，100% 满屏覆盖播放并支持轻点跳过。
- **有机多边形锯齿破碎与均匀打乱平铺**：保留真实器物光滑外轮廓的同时为内部断裂边生成镜像有机折点（10~18 边逼真瓷片断口），Fisher-Yates 打乱次序均匀平铺在**古宣素案**（及紫檀木案/玄武岩石/天青丝绒）安全区内，堆叠同坐标严格优先选中最上层碎片。
- **纤细拼合线型与无裂纹完整还原**：拼合过程中呈现 `0.95px` 纤细古瓷灰线（可选金缮细金丝），最后一片吸附后流金一闪彻底消融所有裂纹，上方完整无遮挡呈现**无裂纹真实馆藏原图**，下方滑出含完整中文赏析的典藏交代卡。
- **可配置玩法、珍宝阁与 UGC**：默认关闭碎片旋转（设置中可开启 45° 轻点旋转）；【金石观微】与【重整桌面】冷却 CD 均可配置；珍宝阁默认无瑕原貌支持 300% 缩放检视、双态切换与中文赏析阅读；UGC 支持相册选图安全下采样、私家印记存档与 `1080×1620` 分享长图导出。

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

- **产品需求规格说明书（v1.1）**：[docs/PRD.md](file:///Users/dcjojo/project/ai/photo-game/docs/PRD.md)
- **系统、UI 与视听交互设计（v1.1）**：[docs/DESIGN.md](file:///Users/dcjojo/project/ai/photo-game/docs/DESIGN.md)
- **技术架构、核心算法与资产管线方案（v1.1）**：[docs/TECH_SPEC.md](file:///Users/dcjojo/project/ai/photo-game/docs/TECH_SPEC.md)
- **研发任务跟踪清单（M0–M9 全量完成）**：[docs/CHECKLIST.md](file:///Users/dcjojo/project/ai/photo-game/docs/CHECKLIST.md)
- **外部素材导入模板说明**：[assets-import/README.md](file:///Users/dcjojo/project/ai/photo-game/assets-import/README.md)
