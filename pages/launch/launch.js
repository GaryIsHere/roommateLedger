Page({
  data: {},
  onLoad(options) { this.options = options; },

  async onShow() {
    const app = getApp();
    await app.waitForReady();

    const familyId = this.options.familyId;
    this.options = {};

    if (familyId && !app.globalData.familyId) {
      wx.redirectTo({ url: '/pages/invite/invite?familyId=' + familyId });
      return;
    }
    if (app.globalData.familyId) {
      wx.switchTab({ url: '/pages/record/record' });
    } else {
      wx.redirectTo({ url: '/pages/family-setup/family-setup' });
    }
  }
});
