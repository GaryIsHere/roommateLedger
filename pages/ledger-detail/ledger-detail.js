const { call } = require('../../utils/cloud');
const { formatAmount, formatPeriodLabel } = require('../../utils/time');

Page({
  data: {
    familyId: '', currency: '', periodStart: 0, periodEnd: 0,
    items: [], loading: false, page: 1, hasMore: true,
    myOpenid: '', isCreator: false,
    menuVisible: false, menuTargetId: '', menuTargetType: '',
    deleteConfirmVisible: false, deleteTargetId: '', deleteTargetType: ''
  },

  onLoad(options) {
    this.setData({
      familyId: options.familyId,
      currency: options.currency,
      periodStart: parseInt(options.periodStart),
      periodEnd: parseInt(options.periodEnd)
    });
    const app = getApp();
    this.setData({ myOpenid: app.globalData.userInfo ? app.globalData.userInfo.openid : '' });
    if (app.globalData.familyInfo) {
      this.setData({ isCreator: app.globalData.familyInfo.family.creatorOpenid === this.data.myOpenid });
    }
    this._initialLoad = true;
    this.loadData();
  },

  onShow() {
    if (this._initialLoad) { this._initialLoad = false; return; }
    this.setData({ page: 1, items: [], hasMore: true });
    this.loadData();
  },

  async loadData() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const [billsRes, settleRes] = await Promise.all([
        call('bill.list', {
          familyId: this.data.familyId, currency: this.data.currency,
          startTime: this.data.periodStart, endTime: this.data.periodEnd,
          page: this.data.page, pageSize: 20
        }),
        call('settlement.list', {
          familyId: this.data.familyId, currency: this.data.currency,
          settlingPeriodStart: this.data.periodStart, settlingPeriodEnd: this.data.periodEnd
        })
      ]);

      const members = (getApp().globalData.familyInfo && getApp().globalData.familyInfo.members) || [];
      const nickMap = {};
      members.forEach(m => { nickMap[m.openid] = m.nickName; });

      const billItems = (billsRes.bills || []).map(b => ({
        ...b, _type: 'bill', _key: 'b' + b._id,
        amountDisplay: formatAmount(b.amount).replace('¥', ''),
        timeStr: this.formatTime(b.recordedAt),
        recorderNickName: nickMap[b.recorderOpenid] || b.recorderNickName,
        participants: (b.participants || []).map(p => ({ ...p, nickName: nickMap[p.openid] || p.nickName, shareDisplay: formatAmount(p.share).replace('¥', '') }))
      }));

      const settleItems = (settleRes.settlements || []).map(s => ({
        ...s, _type: 'settlement', _key: 's' + s._id,
        periodLabel: formatPeriodLabel(s.settlingPeriodType, s.settlingPeriodStart, s.settlingPeriodEnd),
        recordedTimeStr: this.formatTime(s.recordedAt),
        transfers: (s.transfers || []).map(t => ({
          ...t, fromNickName: nickMap[t.fromOpenid] || t.fromNickName, toNickName: nickMap[t.toOpenid] || t.toNickName, amountDisplay: formatAmount(t.amount).replace('¥', '')
        }))
      }));

      const allItems = [...billItems, ...settleItems];
      // 按时间降序：bills 按 recordedAt，settlements 按 settlingPeriodEnd
      allItems.sort((a, b) => {
        const aTime = a._type === 'settlement' ? a.settlingPeriodEnd : a.recordedAt;
        const bTime = b._type === 'settlement' ? b.settlingPeriodEnd : b.recordedAt;
        return bTime - aTime;
      });

      this.setData({
        items: this.data.page === 1 ? allItems : [...this.data.items, ...allItems],
        hasMore: billsRes.hasMore
      });
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ loading: false });
  },

  formatTime(ts) {
    const d = new Date(ts + 8 * 60 * 60 * 1000);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  },

  loadMore() { this.setData({ page: this.data.page + 1 }); this.loadData(); },

  goBillDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/bill-detail/bill-detail?id=' + id });
  },

  goSettleDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/settlement-detail/settlement-detail?id=' + id });
  },

  showMenu(e) {
    this.setData({ menuVisible: true, menuTargetId: e.currentTarget.dataset.id, menuTargetType: e.currentTarget.dataset.type });
  },

  hideMenu() { this.setData({ menuVisible: false }); },

  editItem() {
    const id = this.data.menuTargetId;
    const type = this.data.menuTargetType;
    this.hideMenu();
    if (type === 'bill') {
      wx.navigateTo({ url: '/pages/bill-edit/bill-edit?id=' + id });
    } else {
      wx.navigateTo({ url: '/pages/settlement-form/settlement-form?settlementId=' + id });
    }
  },

  confirmDelete() {
    this.setData({ menuVisible: false, deleteConfirmVisible: true, deleteTargetId: this.data.menuTargetId, deleteTargetType: this.data.menuTargetType });
  },

  hideDeleteConfirm() { this.setData({ deleteConfirmVisible: false }); },

  async deleteItem() {
    const id = this.data.deleteTargetId;
    const type = this.data.deleteTargetType;
    this.hideDeleteConfirm();
    try {
      if (type === 'bill') {
        await call('bill.delete', { billId: id });
      } else {
        await call('settlement.delete', { settlementId: id });
      }
      wx.showToast({ title: '已删除', icon: 'success' });
      this.setData({ items: this.data.items.filter(i => i._id !== id) });
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
  }
});
