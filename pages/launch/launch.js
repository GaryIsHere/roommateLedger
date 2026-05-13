const { call } = require('../../utils/cloud');

Page({
  data: {},
  onLoad(options) { this.options = options; },

  async onShow() {
    try {
      const data = await call('user.init');
      const app = getApp();
      app.globalData.userInfo = { openid: data.openid, nickName: data.nickName, avatarUrl: data.avatarUrl };
      app.globalData.familyId = data.familyId;

      if (this.options.familyId && !data.familyId) {
        wx.redirectTo({ url: '/pages/invite/invite?familyId=' + this.options.familyId });
        return;
      }
      if (data.familyId) {
        wx.switchTab({ url: '/pages/record/record' });
      } else {
        wx.redirectTo({ url: '/pages/family-setup/family-setup' });
      }
    } catch (e) {
      wx.redirectTo({ url: '/pages/family-setup/family-setup' });
    }
  }
});
