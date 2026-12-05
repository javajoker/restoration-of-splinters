# 《碎境重构》微信小程序版（Restoration of Splinters）

本目录为可直接导入 **微信开发者工具** 运行与发布的原生微信小程序工程，严格遵循微信 2 MB 主包规范并内置动态版本增量同步引擎。

## 核心特性

1. **主包 20 关离线可玩 + 480 关 CDN 动态加载**：
   - 主包内置前 20 关（`No.001 ~ No.020`）、4 套手绘意外背景与角色立绘、以及共享核心算法包 `lib/core-bundle.js`，**整包体积仅约 0.85 MB**（远低于微信 2.00 MB 上限）。
   - 第 `No.021 ~ No.500` 关拆分为 5 个版本化分包（每 80–100 关一包）托管于 CDN，首次或版本更新后自动增量同步。
2. **游戏开机页面 (`pages/splash`)**：
   - 宋韵金缮启动动画 + 实时增量版本同步进度条（`内置20关 → 版本校验 → 增量同步 → 开馆就绪`）。
   - 无网/弱网环境自动回退至离线模式，内置 20 关及本地已缓存关卡仍可即开即玩。
3. **关卡资源加载进度条 (`pages/play`)**：
   - 点击未缓存的 CDN 关卡时，实时监听 `wx.downloadFile(...).onProgressUpdate` 显示 `0% ~ 100%` 与已下载 KB 数，并持久化缓存至 `wx.env.USER_DATA_PATH/splinters_cache/`。
   - 内置关卡与已缓存关卡 `0ms` 秒开。
4. **动态关卡版本格式 & 增量更新 (`catalog.index.json`)**：
   - 根索引 `catalog.index.json` 包含 `catalogVersion`、各分包独立的 `version + sha256 + sizeBytes + url` 及跨版本 `deltas` 变更记录。
   - 每次启动仅拉取版本号或 SHA-256 变更的分包；未变更分包 **0 字节跳过**；单关 `assetVersion` 变更时自动精准清理该关旧版图片缓存。

---

## 本地联调与发布流程

### 1. 构建小程序核心包与 CDN 分包
在仓库根目录执行：
```bash
npm run build:wechat
```
可自定义版本号与生产 CDN 域名：
```bash
node tools/wechat/build-wx-release.mjs --version 1.2.0 --prev-version 1.1.0 --cdn-base https://cdn.your-domain.com/splinters
```
该命令会自动生成：
- `miniprogram/lib/core-bundle.js`（与 Web H5 100% 同源的碎裂、吸附、平铺、重整、提示与增量同步引擎）
- `miniprogram/data/bundled-pack.js`（主包前 20 关基线清单）
- `miniprogram/assets/`（轻量化压缩的前 20 关及 4 套意外场景）
- `cdn-dist/`（需上传至对象存储 COS/OSS/R2 的 `catalog.index.json`、`packs/*.json` 与 500 关高清 WebP）

### 2. 启动本地模拟 CDN（本地开发联调）
```bash
npm run cdn:serve
```
默认监听 `http://127.0.0.1:4180`，支持 CORS 与限速模拟（`CDN_DELAY_MS=120 npm run cdn:serve` 可更清晰地观察开机同步与关卡加载进度条）。

### 3. 在微信开发者工具中打开
1. 打开 **微信开发者工具** → 导入项目 → 目录选择 `miniprogram/`。
2. 本地调试时勾选「详情 → 本地设置 → 不校验合法域名、web-view、TLS 版本以及 HTTPS 证书」。
3. 点击编译即可依次体验：**开机页增量同步 → 500 关馆藏主殿 → 点击第 21~500 关查看实时加载进度条 → 4 套随机意外动画 → 碎裂修复 → 无裂纹完好藏品交代与珍宝阁**。

### 4. 上线配置
1. 将根目录 `cdn-dist/` 目录全量上传至你的 HTTPS CDN（腾讯云 COS / 阿里云 OSS / Cloudflare R2）。
2. 在微信公众平台 → 开发管理 → 开发设置 → 服务器域名中，将该 HTTPS 域名同时添加到 `request 合法域名` 与 `downloadFile 合法域名`。
3. 重新运行 `node tools/wechat/build-wx-release.mjs --cdn-base https://你的CDN域名` 更新 `miniprogram/data/cdn-config.js` 后即可提交审核发布。
