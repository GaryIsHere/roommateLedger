const { call } = require('../../utils/cloud');
const { yuanToFen } = require('../../utils/time');

Page({
  data: {
    billId: '', type: 'expense', amount: '', amountRaw: '', currency: 'CNY', currencySymbol: '¥',
    categoryId: '', categories: [], note: '', keyboardVisible: false, saving: false
  },

  onLoad(options) {
    this.billId = options.id;
    if (options.data) {
      try {
        const bill = JSON.parse(decodeURIComponent(options.data));
        this.setData({
          type: bill.type, amount: this.fenToDisp(bill.amount), amountRaw: this.fenToDisp(bill.amount),
          currency: bill.currency, currencySymbol: this.getSymbol(bill.currency),
          categoryId: bill.categoryId, note: bill.note || ''
        });
      } catch (e) { /* ignore */ }
    }
    this.loadCategories();
  },

  fenToDisp(fen) { return (fen / 100).toFixed(2); },
  getSymbol(c) { const m = { CNY: '¥', USD: '$', EUR: '€', JPY: '¥', GBP: '£', HKD: 'HK$', KRW: '₩' }; return m[c] || '¥'; },

  async loadCategories() {
    try {
      const data = await call('category.list', { familyId: getApp().globalData.familyId });
      this.setData({ categories: data.categories.filter(c => !c.disabled) });
    } catch (e) { /* ignore */ }
  },

  switchType(e) { this.setData({ type: e.currentTarget.dataset.type, categoryId: '' }); },
  selectCategory(e) { this.setData({ categoryId: e.currentTarget.dataset.id }); },
  onNoteInput(e) { this.setData({ note: e.detail.value }); },

  showKeyboard() { this.setData({ keyboardVisible: true }); },
  hideKeyboard() { this.setData({ keyboardVisible: false }); },
  onKeyboardChange(e) { this.setData({ amount: e.detail.value, amountRaw: e.detail.value }); },

  async save() {
    const amount = parseFloat(this.data.amount) || 0;
    if (amount <= 0) { wx.showToast({ title: '请输入金额', icon: 'none' }); return; }
    this.setData({ saving: true });
    try {
      await call('bill.update', {
        billId: this.billId, type: this.data.type, amount: yuanToFen(amount),
        currency: this.data.currency, categoryId: this.data.categoryId, note: this.data.note
      });
      wx.showToast({ title: '已更新', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 500);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ saving: false });
  }
});
