# 外部艺术品与素材导入使用指南

本目录用于**打包发布前**向《碎境重构》批量或单张导入外部高清文物、名画图像、桌面纹理及自定义 ASMR 音效。

## 目录结构约定

```text
assets-import/
├── manifest.json          # 可选：自定义元数据（参考 manifest.example.json）
├── levels/                # 展品原图（支持 .png / .jpg / .webp）
│   ├── meiping.png        # 透明背景 PNG 将自动识别为 2.5D 异形瓷器并预烘焙轮廓
│   └── scroll.jpg         # 不透明图片自动识别为 2D 名画
├── tables/                # 可选：覆盖案台背景纹理（rosewood / basalt / velvet）
└── audio/                 # 可选：覆盖程序化音效（impact / pickup / rotate / snap / tidy / hint / victory）
```

## 常用 CLI 命令

```bash
# 1. 批量导入 assets-import/ 目录下的素材并生成发布级优化资源
npm run assets:import

# 2. 清空旧导入并指定自定义外部目录与最大边长
npm run assets:import -- --input /path/to/my-art --max-size 1600 --format webp --clean

# 3. 单张快速导入为新增关卡
npm run assets:import -- --file ./my-vase.png --id custom-016 --name "明青花龙纹瓶" --era "明 · 永乐" --stage 2 --fragments 24 --category ceramic

# 4. 覆盖替换内置关卡的程序化图像（例如替换 No.006 梅瓶为真实博物馆高清抠图）
npm run assets:import -- --file ./real-meiping.png --replace level-006

# 5. 校验全部导入资源的完整性
npm run assets:validate

# 6. 一键发布打包（自动导入校验 + 类型检查 + 单元测试 + Vite 生产打包输出 dist/）
npm run release
```
