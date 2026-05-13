App({
  globalData: {
    userInfo: null,
    familyId: null,
    familyInfo: null,
    categories: []
  },

  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return;
    }

    wx.cloud.init({
      env: 'cloud1-d5gb9sg253631fd03',
      traceUser: true
    });

    this.initUser();
  },

  async initUser() {
    try {
      const cloudUtils = require('./utils/cloud');
      const data = await cloudUtils.call('user.init');
      this.globalData.userInfo = { openid: data.openid, nickName: data.nickName, avatarUrl: data.avatarUrl };
      this.globalData.familyId = data.familyId;

      if (data.familyId) {
        wx.switchTab({ url: '/pages/record/record' });
      } else {
        wx.navigateTo({ url: '/pages/family-setup/family-setup' });
      }
    } catch (e) {
      wx.navigateTo({ url: '/pages/family-setup/family-setup' });
    }
  }
});
