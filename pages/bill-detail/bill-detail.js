const { call } = require('../../utils/cloud');
const { formatAmount } = require('../../utils/time');

Page({
  data: {
    bill: null, amountDisplay: '', timeStr: '', canEdit: false, deleteVisible: false, loading: true
  },

  onLoad(options) {
    this.billId = options.id;
    this.loadBill();
  },

  async loadBill() {
    try {
      const data = await call('bill.get', { billId: this.billId });
      const bill = data.bill;
      const app = getApp();
      const myOpenid = app.globalData.userInfo.openid;
      const creatorOpenid = app.globalData.familyInfo ? app.globalData.familyInfo.family.creatorOpenid : null;

      const members = (app.globalData.familyInfo && app.globalData.familyInfo.members) || [];
      const nickMap = {};
      members.forEach(m => { nickMap[m.openid] = m.nickName; });

      const participants = (bill.participants || []).map((p, i) => ({
        ...p,
        nickName: nickMap[p.openid] || p.nickName,
        shareDisplay: formatAmount(p.share).replace('¥', ''),
        _hasRemainder: i === 0
      }));

      const d = new Date((bill.recordedAt || 0) + 8 * 60 * 60 * 1000);
      const timeStr = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');

      this.setData({
        bill: { ...bill, participants, recorderNickName: nickMap[bill.recorderOpenid] || bill.recorderNickName },
        amountDisplay: formatAmount(bill.amount || 0).replace('¥', ''),
        timeStr,
        canEdit: bill.recorderOpenid === myOpenid || creatorOpenid === myOpenid,
        loading: false
      });
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
      this.setData({ loading: false });
    }
  },

  editBill() {
    wx.navigateTo({ url: '/pages/bill-edit/bill-edit?id=' + this.billId + '&data=' + encodeURIComponent(JSON.stringify(this.data.bill)) });
  },

  confirmDelete() { this.setData({ deleteVisible: true }); },
  hideDelete() { this.setData({ deleteVisible: false }); },

  async deleteBill() {
    try {
      await call('bill.delete', { billId: this.billId });
      wx.showToast({ title: '已删除', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.hideDelete();
  }
});
