const { call } = require('../../utils/cloud');
const { formatAmount, formatPeriodLabel } = require('../../utils/time');

Page({
  data: {
    settlement: null, periodLabel: '', timeStr: '', canEdit: false, deleteVisible: false
  },

  onLoad(options) {
    this.settlementId = options.id;
    if (options.data) {
      try {
        const s = JSON.parse(decodeURIComponent(options.data));
        const transfers = (s.transfers || []).map(t => ({ ...t, amountDisplay: formatAmount(t.amount).replace('¥', '') }));
        const d = new Date((s.recordedAt || 0) + 8 * 60 * 60 * 1000);
        const timeStr = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
        const app = getApp();
        const myOpenid = app.globalData.userInfo.openid;
        const creatorOpenid = app.globalData.familyInfo ? app.globalData.familyInfo.family.creatorOpenid : null;
        this.setData({
          settlement: { ...s, transfers },
          periodLabel: formatPeriodLabel(s.settlingPeriodType, s.settlingPeriodStart),
          timeStr,
          canEdit: s.recorderOpenid === myOpenid || creatorOpenid === myOpenid
        });
      } catch (e) { /* ignore */ }
    }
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
