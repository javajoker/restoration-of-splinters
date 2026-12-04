# 《碎境重构》（Restoration of Splinters）

> 一款融合**解压物理破碎**、**无网格边缘磁吸拼图**与**东方金缮美学**的竖屏单手 H5 休闲益智游戏。

## 快速开始

```bash
# 安装依赖
npm install

# 本地开发预览（支持移动端竖屏与 PC 桌面端居中预览）
npm run dev

# 运行全部 24 项单元与 60 块碎片满载压力测试
npm test

# 一键发布打包（外部资源导入检查 -> 清单校验 -> TypeScript 类型检查 -> 单测 -> Vite 生产构建 dist/）
npm run release
```

## 外部图像导入与打包发布工具

游戏内置 15 关精选程序化艺术品（覆盖 2D 名画与 2.5D 异形瓷器），同时提供完整的 Node.js CLI 工具支持**打包发布前导入外部高清图像、桌案纹理与音频**（详阅 [assets-import/README.md](file:///Users/dcjojo/project/ai/photo-game/assets-import/README.md)）：

```bash
# 批量导入外部目录（自动缩放、生成缩略图、离线预烘焙透明 PNG 异形轮廓）
npm run assets:import -- --input ./assets-import --max-size 1600 --format webp

# 单张快速导入为新增关卡或替换内置关卡
npm run assets:import -- --file ./my-vase.png --replace level-006 --name "明青花梅瓶"

# 校验已导入资源与打包产物完整性
npm run assets:validate && npm run build
```

## 项目文档导航

- **产品需求规格说明书**：[docs/PRD.md](file:///Users/dcjojo/project/ai/photo-game/docs/PRD.md)
- **系统、UI 与视听交互设计**：[docs/DESIGN.md](file:///Users/dcjojo/project/ai/photo-game/docs/DESIGN.md)
- **技术架构、算法与导入工具方案**：[docs/TECH_SPEC.md](file:///Users/dcjojo/project/ai/photo-game/docs/TECH_SPEC.md)
- **研发任务跟踪清单**：[docs/CHECKLIST.md](file:///Users/dcjojo/project/ai/photo-game/docs/CHECKLIST.md)

## 核心特性概览

- **俯视伪 3D 坠落与动态 Voronoi 破碎**：支持 2D 传世名画、2.5D 异形透明轮廓瓷器及本地 UGC 相册图片，三种案台材质（紫檀木案 / 玄武岩石面 / 吸光丝绒）联动物理弹跳与阻尼。
- **高自由度边缘磁吸与逻辑穿透**：基于外延虚线框（Detection Halo）与修正版共享边贴合度算法，支持多层堆叠下的非可见层穿透提取、防叠压误吸与金缮流金融合。
- **可配置玩法与辅助系统**：默认关闭碎片旋转（可在游戏设置/配置项中开启 45° 离散轻点旋转）；【金石观微】提示与【重整桌面】防死锁冷却 CD 均支持在游戏配置项中动态调整。
- **ASMR 程序化音效与触感**：内置 Web Audio API 拟真声学合成器（预留外部音频热覆盖），支持 Android 原生震动与 iOS 优雅降级。
- **珍宝阁与 UGC 私家印记**：支持最高 300% 双指/滚轮检视、无瑕原貌/金缮修复态双向平滑切换、重玩摔碎以及 `1080×1620` 金缮水印长图海报合成导出。
