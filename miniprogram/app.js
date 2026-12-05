const storage = require('./utils/storage');
const catalogManager = require('./utils/catalogManager');

App({
  globalData: {
    statusBarHeight: 24,
    navBarHeight: 44,
    safeBottom: 0,
    windowWidth: 375,
    windowHeight: 667,
    pixelRatio: 2,
    catalogReady: false,
    lastSyncSummary: null,
  },

  onLaunch() {
    try {
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const menu = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null;
      const statusBarHeight = win.statusBarHeight || 24;
      const navBarHeight = menu
        ? (menu.top - statusBarHeight) * 2 + menu.height
        : 44;
      const safeBottom = win.safeArea
        ? Math.max(0, win.screenHeight - win.safeArea.bottom)
        : 0;

      this.globalData.statusBarHeight = statusBarHeight;
      this.globalData.navBarHeight = navBarHeight;
      this.globalData.safeBottom = safeBottom;
      this.globalData.windowWidth = win.windowWidth || 375;
      this.globalData.windowHeight = win.windowHeight || 667;
      this.globalData.pixelRatio = Math.min(2, win.pixelRatio || 2);
    } catch {
      // 忽略旧版基础库差异，使用默认安全区参数
    }

    storage.loadConfig();
    catalogManager.initLocalBaseline();
  },
});
