const { call } = require('../../utils/cloud');

Page({
  data: {
    familyId: '',
    exists: true,
    familyName: '',
    members: [],
    canJoin: false,
    isAlreadyMember: false,
    hasOtherFamily: false,
    joining: false
  },

  onLoad(options) {
    const familyId = options.familyId || '';
    this.setData({ familyId });
    if (familyId) this.loadFamilyInfo();
  },

  async loadFamilyInfo() {
    try {
      const data = await call('family.getByFamilyId', { familyId: this.data.familyId });
      if (!data.exists) {
        this.setData({ exists: false });
        return;
      }
      const app = getApp();
      const myOpenid = app.globalData.userInfo ? app.globalData.userInfo.openid : null;
      const isAlreadyMember = myOpenid && data.members.some(m => m.openid === myOpenid);
      const hasOtherFamily = app.globalData.familyId && app.globalData.familyId !== this.data.familyId;
      this.setData({
        familyName: data.family.name,
        members: data.members,
        canJoin: !isAlreadyMember && !hasOtherFamily,
        isAlreadyMember,
        hasOtherFamily
      });
      if (isAlreadyMember) {
        setTimeout(() => wx.switchTab({ url: '/pages/record/record' }), 1500);
      }
    } catch (e) {
      this.setData({ exists: false });
    }
  },

  async join() {
    this.setData({ joining: true });
    try {
      const data = await call('family.join', { familyId: this.data.familyId });
      if (data.joined || data.alreadyMember) {
        getApp().globalData.familyId = this.data.familyId;
        wx.showToast({ title: '已加入 ' + this.data.familyName, icon: 'success' });
        setTimeout(() => wx.switchTab({ url: '/pages/record/record' }), 800);
      }
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ joining: false });
  },

  goSetup() {
    wx.redirectTo({ url: '/pages/family-setup/family-setup' });
  }
});
