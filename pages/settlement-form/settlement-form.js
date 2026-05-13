const { call } = require('../../utils/cloud');
const { yuanToFen } = require('../../utils/time');

Page({
  data: {
    periodType: '', periodStart: 0, periodEnd: 0, periodLabel: '', currency: 'CNY', currencySymbol: '¥',
    transfers: [], note: '', submitting: false, canSubmit: false,
    members: [],
    pickerVisible: false, pickerTitle: '', pickerIdx: -1, pickerField: '', pickerMembers: []
  },

  onLoad(options) {
    this.setData({
      periodType: options.periodType,
      periodStart: parseInt(options.periodStart),
      periodEnd: parseInt(options.periodEnd),
      periodLabel: options.periodLabel,
      currency: options.currency,
      currencySymbol: options.currencySymbol
    });

    const app = getApp();
    if (app.globalData.familyInfo) {
      this.setData({ members: app.globalData.familyInfo.members });
    }

    // 如果有 settlementSuggestions 从参数传入
    if (options.suggestions) {
      try {
        const sug = JSON.parse(decodeURIComponent(options.suggestions));
        this.setData({
          transfers: sug.map(s => ({ fromOpenid: s.fromOpenid, fromNickName: '', toOpenid: s.toOpenid, toNickName: '', amount: s.amount, amountDisplay: (s.amount / 100).toFixed(2) }))
        });
        this.resolveNames();
      } catch (e) { /* ignore */ }
    } else {
      this.setData({ transfers: [{ fromOpenid: '', fromNickName: '', toOpenid: '', toNickName: '', amount: 0, amountDisplay: '' }] });
    }
    this.updateCanSubmit();
  },

  resolveNames() {
    const members = this.data.members;
    const transfers = this.data.transfers.map(t => {
      const fromM = members.find(m => m.openid === t.fromOpenid);
      const toM = members.find(m => m.openid === t.toOpenid);
      return { ...t, fromNickName: fromM ? fromM.nickName : t.fromNickName, toNickName: toM ? toM.nickName : t.toNickName };
    });
    this.setData({ transfers });
  },

  addTransfer() {
    const transfers = [...this.data.transfers, { fromOpenid: '', fromNickName: '', toOpenid: '', toNickName: '', amount: 0, amountDisplay: '' }];
    this.setData({ transfers });
    this.updateCanSubmit();
  },

  removeTransfer(e) {
    const idx = e.currentTarget.dataset.idx;
    const transfers = this.data.transfers.filter((_, i) => i !== idx);
    this.setData({ transfers });
    this.updateCanSubmit();
  },

  onAmountInput(e) {
    const idx = e.currentTarget.dataset.idx;
    const val = e.detail.value;
    const transfers = [...this.data.transfers];
    transfers[idx] = { ...transfers[idx], amountDisplay: val, amount: yuanToFen(parseFloat(val) || 0) };
    this.setData({ transfers });
    this.updateCanSubmit();
  },

  pickFrom(e) { this.showPicker(e.currentTarget.dataset.idx, 'from'); },
  pickTo(e) { this.showPicker(e.currentTarget.dataset.idx, 'to'); },

  showPicker(idx, field) {
    this.setData({
      pickerVisible: true,
      pickerTitle: field === 'from' ? '付款人' : '收款人',
      pickerIdx: idx, pickerField: field,
      pickerMembers: this.data.members
    });
  },

  hidePicker() { this.setData({ pickerVisible: false }); },

  onPickerSelect(e) {
    const openid = e.currentTarget.dataset.openid;
    const nick = e.currentTarget.dataset.nick;
    const idx = this.data.pickerIdx;
    const field = this.data.pickerField;
    const transfers = [...this.data.transfers];
    transfers[idx] = { ...transfers[idx], [field + 'Openid']: openid, [field + 'NickName']: nick };
    this.setData({ transfers, pickerVisible: false });
    this.updateCanSubmit();
  },

  onNoteInput(e) { this.setData({ note: e.detail.value }); },

  updateCanSubmit() {
    const canSubmit = this.data.transfers.length > 0 && this.data.transfers.every(t =>
      t.fromOpenid && t.toOpenid && t.fromOpenid !== t.toOpenid && t.amount > 0
    );
    this.setData({ canSubmit });
  },

  async submit() {
    if (!this.data.canSubmit) return;
    this.setData({ submitting: true });
    try {
      const levelMap = { day: 0, week: 1, month: 2, quarter: 3, year: 4 };
      await call('settlement.create', {
        familyId: getApp().globalData.familyId,
        settlingPeriodType: this.data.periodType,
        settlingPeriodStart: this.data.periodStart,
        settlingPeriodEnd: this.data.periodEnd,
        currency: this.data.currency,
        transfers: this.data.transfers.map(t => ({
          fromOpenid: t.fromOpenid, fromNickName: t.fromNickName,
          toOpenid: t.toOpenid, toNickName: t.toNickName, amount: t.amount
        })),
        note: this.data.note
      });
      wx.showToast({ title: '结账记录已保存', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ submitting: false });
  }
});
