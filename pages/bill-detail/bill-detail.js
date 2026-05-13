const { call } = require('../../utils/cloud');
const { formatAmount } = require('../../utils/time');

Page({
  data: {
    bill: null, amountDisplay: '', timeStr: '', canEdit: false, deleteVisible: false
  },

  onLoad(options) {
    this.billId = options.id;
    this.loadBill();
  },

  async loadBill() {
    // bills 没有单独的 get 接口，通过 list 获取
    try {
      const res = await call('bill.list', {
        familyId: getApp().globalData.familyId, page: 1, pageSize: 1
      });
      // 无法单独查询，需要通过全局缓存或其他方式
      // 实际做法：通过页面参数传递或 list 查询
    } catch (e) { /* ignore */ }

    // 从全局或参数读取
    const bill = this.billData || {};
    const app = getApp();
    const myOpenid = app.globalData.userInfo.openid;
    const creatorOpenid = app.globalData.familyInfo ? app.globalData.familyInfo.family.creatorOpenid : null;

    const participants = (bill.participants || []).map((p, i) => ({
      ...p,
      shareDisplay: formatAmount(p.share).replace('¥', ''),
      _hasRemainder: i === 0
    }));

    const d = new Date((bill.recordedAt || 0) + 8 * 60 * 60 * 1000);
    const timeStr = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');

    this.setData({
      bill: { ...bill, participants },
      amountDisplay: formatAmount(bill.amount || 0).replace('¥', ''),
      timeStr,
      canEdit: bill.recorderOpenid === myOpenid || creatorOpenid === myOpenid
    });
  },

  editBill() {
    wx.navigateTo({ url: '/pages/bill-edit/bill-edit?id=' + this.billId });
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
