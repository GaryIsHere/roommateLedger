const { call } = require('../../utils/cloud');

Page({
  data: {
    familyName: '', members: [], creatorOpenid: '', isCreator: false,
    nameEditVisible: false, newName: '',
    dissolveConfirmVisible: false, leaveConfirmVisible: false,
    kickConfirmVisible: false,
    kickPendingVisible: false, kickTargetName: '', kickTargetOpenid: '', kickPendingCurrencies: []
  },

  onShow() { this.loadData(); },

  async loadData() {
    const app = getApp();
    try {
      const data = await call('family.getInfo', { familyId: app.globalData.familyId });
      app.globalData.familyInfo = data;
      const myOpenid = app.globalData.userInfo.openid;
      this.setData({
        familyName: data.family.name,
        members: data.members,
        creatorOpenid: data.family.creatorOpenid,
        isCreator: data.family.creatorOpenid === myOpenid
      });
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },

  editName() { this.setData({ nameEditVisible: true, newName: this.data.familyName }); },
  hideNameEdit() { this.setData({ nameEditVisible: false }); },
  onNewNameInput(e) { this.setData({ newName: e.detail.value }); },

  async saveName() {
    const name = this.data.newName.trim();
    if (!name) { wx.showToast({ title: '请输入名称', icon: 'none' }); return; }
    try {
      await call('family.updateName', { familyId: getApp().globalData.familyId, name });
      this.setData({ familyName: name, nameEditVisible: false });
      wx.showToast({ title: '已更新', icon: 'success' });
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
  },

  confirmDissolve() { this.setData({ dissolveConfirmVisible: true }); },
  hideDissolveConfirm() { this.setData({ dissolveConfirmVisible: false }); },

  async dissolveFamily() {
    try {
      await call('family.dissolve', { familyId: getApp().globalData.familyId });
      getApp().globalData.familyId = null;
      getApp().globalData.familyInfo = null;
      wx.showToast({ title: '家庭已解散', icon: 'success' });
      setTimeout(() => wx.reLaunch({ url: '/pages/family-setup/family-setup' }), 800);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.hideDissolveConfirm();
  },

  confirmLeave() { this.setData({ leaveConfirmVisible: true }); },
  hideLeaveConfirm() { this.setData({ leaveConfirmVisible: false }); },

  confirmKick(e) {
    const openid = e.currentTarget.dataset.openid;
    const name = e.currentTarget.dataset.name;
    this.setData({ kickConfirmVisible: true, kickTargetName: name, kickTargetOpenid: openid });
  },

  hideKickConfirm() { this.setData({ kickConfirmVisible: false }); },

  async kickMember() {
    const { kickTargetOpenid: openid, kickTargetName: name } = this.data;
    this.hideKickConfirm();
    try {
      await call('family.kickMember', { familyId: getApp().globalData.familyId, targetOpenid: openid });
      wx.showToast({ title: name + ' 已被移出家庭', icon: 'success' });
      this.loadData();
    } catch (err) {
      if (err.code === 4015 && err.data) {
        this.setData({
          kickPendingVisible: true,
          kickPendingCurrencies: err.data.pendingCurrencies
        });
      } else {
        wx.showToast({ title: err.message, icon: 'none' });
      }
    }
  },

  hideKickPending() { this.setData({ kickPendingVisible: false }); },

  onShareAppMessage() {
    const familyId = getApp().globalData.familyId;
    return {
      title: '「' + this.data.familyName + '」邀请你一起记账',
      path: '/pages/launch/launch?familyId=' + familyId
    };
  },

  goSettleFromKick(e) {
    const { type, start, end, currency } = e.currentTarget.dataset;
    this.hideKickPending();
    wx.navigateTo({
      url: '/pages/settlement-form/settlement-form?' +
        'periodType=' + type +
        '&periodStart=' + start +
        '&periodEnd=' + end +
        '&periodLabel=' + type +
        '&currency=' + currency +
        '&currencySymbol=¥'
    });
  },

  async leaveFamily() {
    try {
      await call('family.leave', { familyId: getApp().globalData.familyId });
      getApp().globalData.familyId = null;
      getApp().globalData.familyInfo = null;
      wx.showToast({ title: '已退出家庭', icon: 'success' });
      setTimeout(() => wx.reLaunch({ url: '/pages/family-setup/family-setup' }), 800);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.hideLeaveConfirm();
  }
});
