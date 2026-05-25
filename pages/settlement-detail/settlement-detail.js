const { call } = require('../../utils/cloud');
const { formatAmount, formatPeriodLabel } = require('../../utils/time');

Page({
  data: {
    settlement: null, periodLabel: '', timeStr: '', canEdit: false, deleteVisible: false, loading: true
  },

  onLoad(options) {
    this.settlementId = options.id;
    this.loadSettlement();
  },

  async loadSettlement() {
    try {
      const data = await call('settlement.get', { settlementId: this.settlementId });
      const s = data.settlement;
      const app = getApp();
      const myOpenid = app.globalData.userInfo.openid;
      const creatorOpenid = app.globalData.familyInfo ? app.globalData.familyInfo.family.creatorOpenid : null;

      const members = (app.globalData.familyInfo && app.globalData.familyInfo.members) || [];
      const nickMap = {};
      members.forEach(m => { nickMap[m.openid] = m.nickName; });

      const transfers = (s.transfers || []).map(t => ({ ...t, fromNickName: nickMap[t.fromOpenid] || t.fromNickName, toNickName: nickMap[t.toOpenid] || t.toNickName, amountDisplay: formatAmount(t.amount).replace('¥', '') }));
      const d = new Date((s.recordedAt || 0) + 8 * 60 * 60 * 1000);
      const timeStr = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');

      this.setData({
        settlement: { ...s, transfers },
        periodLabel: formatPeriodLabel(s.settlingPeriodType, s.settlingPeriodStart, s.settlingPeriodEnd),
        timeStr,
        canEdit: s.recorderOpenid === myOpenid || creatorOpenid === myOpenid,
        loading: false
      });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
      this.setData({ loading: false });
    }
  },

  editSettle() {
    wx.navigateTo({ url: '/pages/settlement-form/settlement-form?settlementId=' + this.settlementId });
  },

  confirmDelete() { this.setData({ deleteVisible: true }); },
  hideDelete() { this.setData({ deleteVisible: false }); },

  async deleteSettle() {
    try {
      await call('settlement.delete', { settlementId: this.settlementId });
      wx.showToast({ title: '已删除', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.hideDelete();
  }
});
