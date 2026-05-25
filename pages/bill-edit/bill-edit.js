const { call } = require('../../utils/cloud');
const { yuanToFen } = require('../../utils/time');

const CURRENCIES = [
  { code: 'CNY', symbol: '¥', label: '人民币' },
  { code: 'USD', symbol: '$', label: '美元' },
  { code: 'EUR', symbol: '€', label: '欧元' },
  { code: 'JPY', symbol: '¥', label: '日元' },
  { code: 'GBP', symbol: '£', label: '英镑' },
  { code: 'HKD', symbol: 'HK$', label: '港币' },
  { code: 'KRW', symbol: '₩', label: '韩元' }
];

Page({
  data: {
    billId: '', type: 'expense', amount: '', amountRaw: '', currency: 'CNY', currencySymbol: '¥', currencyLabel: '人民币 (CNY)',
    categoryId: '', categories: [], note: '', keyboardVisible: false, saving: false,
    currencySheetVisible: false, currencies: CURRENCIES,
    canEditParticipants: false, participants: [], familyMembers: [], memberChecks: [], perPersonAmount: '',
    payerOpenid: '', payerNickName: '', payerAvatarUrl: '',
    addCategoryVisible: false, newCategoryName: '', canCreateCategory: false, creatingCategory: false
  },

  onLoad(options) {
    this.setData({ billId: options.id });
    this.loadAll();
  },

  async loadAll() {
    const familyId = getApp().globalData.familyId;
    try {
      const [billRes, catData] = await Promise.all([
        call('bill.get', { billId: this.data.billId }),
        call('category.list', { familyId })
      ]);

      const bill = billRes.bill;
      const cur = CURRENCIES.find(c => c.code === bill.currency) || CURRENCIES[0];
      const categories = catData.categories.filter(c => !c.disabled);

      // canEditParticipants 可能因云端未部署而失败，降级为不可编辑
      let canEdit = false, members = [];
      try {
        const editRes = await call('bill.canEditParticipants', { billId: this.data.billId });
        canEdit = editRes.canEditParticipants;
        members = editRes.members || [];
      } catch (e) { /* 降级：默认不可编辑分担人 */ }

      const participantOpenids = new Set((bill.participants || []).map(p => p.openid));
      const memberChecks = members.map(m => ({
        ...m, checked: participantOpenids.has(m.openid)
      }));

      this.setData({
        type: bill.type, amount: this.fenToDisp(bill.amount), amountRaw: this.fenToDisp(bill.amount),
        currency: bill.currency, currencySymbol: cur.symbol, currencyLabel: cur.label + ' (' + cur.code + ')',
        categoryId: bill.categoryId, note: bill.note || '',
        categories, canEditParticipants: canEdit,
        participants: bill.participants || [], familyMembers: members, memberChecks,
        payerOpenid: bill.payerOpenid || bill.recorderOpenid || '',
        payerNickName: bill.payerNickName || bill.recorderNickName || '',
        payerAvatarUrl: bill.payerAvatarUrl || ''
      });
      this.calcPerPerson();
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  fenToDisp(fen) { return (fen / 100).toFixed(2); },

  // --- type / category / note ---
  switchType(e) { this.setData({ type: e.currentTarget.dataset.type, categoryId: '' }); },
  selectCategory(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ categoryId: this.data.categoryId === id ? '' : id });
  },
  onNoteInput(e) { this.setData({ note: e.detail.value }); },

  // --- keyboard ---
  showKeyboard() { this.setData({ keyboardVisible: true }); },
  hideKeyboard() { this.setData({ keyboardVisible: false }); },
  onKeyboardChange(e) {
    this.setData({ amount: e.detail.value, amountRaw: e.detail.value });
    this.calcPerPerson();
  },

  // --- currency ---
  showCurrencySheet() { this.setData({ currencySheetVisible: true }); },
  hideCurrencySheet() { this.setData({ currencySheetVisible: false }); },
  selectCurrency(e) {
    const code = e.currentTarget.dataset.code;
    const cur = CURRENCIES.find(c => c.code === code);
    this.setData({
      currency: code, currencySymbol: cur.symbol,
      currencyLabel: cur.label + ' (' + code + ')', currencySheetVisible: false
    });
  },

  // --- payer ---
  selectPayer(e) {
    if (!this.data.canEditParticipants) return;
    const { openid, nickname, avatarurl } = e.currentTarget.dataset;
    this.setData({ payerOpenid: openid, payerNickName: nickname, payerAvatarUrl: avatarurl });
  },

  // --- participants ---
  toggleMember(e) {
    if (!this.data.canEditParticipants) return;
    const openid = e.currentTarget.dataset.openid;
    const checks = this.data.memberChecks.map(m => {
      if (m.openid === openid) return { ...m, checked: !m.checked };
      return m;
    });
    if (!checks.some(m => m.checked)) return;
    this.setData({ memberChecks: checks });
    this.calcPerPerson();
  },

  calcPerPerson() {
    const checked = this.data.memberChecks.filter(m => m.checked).length;
    const amount = parseFloat(this.data.amount) || 0;
    if (checked > 0 && amount > 0) {
      const per = amount / checked;
      this.setData({ perPersonAmount: '¥' + per.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',') });
    } else {
      this.setData({ perPersonAmount: '' });
    }
  },

  // --- new category ---
  showAddCategory() { this.setData({ addCategoryVisible: true, newCategoryName: '', canCreateCategory: false }); },
  hideAddCategory() { this.setData({ addCategoryVisible: false }); },
  onCatNameInput(e) {
    this.setData({ newCategoryName: e.detail.value, canCreateCategory: !!e.detail.value.trim() });
  },
  async createCategory() {
    const name = this.data.newCategoryName.trim();
    if (!name) return;
    this.setData({ creatingCategory: true });
    try {
      const data = await call('category.create', { familyId: getApp().globalData.familyId, name });
      const cats = this.data.categories;
      cats.push({ _id: data.categoryId, name: data.name, order: data.order, disabled: false });
      this.setData({ categories: cats, addCategoryVisible: false, categoryId: data.categoryId });
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ creatingCategory: false });
  },

  // --- save ---
  async save() {
    const amount = parseFloat(this.data.amount) || 0;
    if (amount <= 0) { wx.showToast({ title: '请输入金额', icon: 'none' }); return; }
    this.setData({ saving: true });
    try {
      const payload = {
        billId: this.data.billId, type: this.data.type, amount: yuanToFen(amount),
        currency: this.data.currency, categoryId: this.data.categoryId, note: this.data.note
      };
      if (this.data.canEditParticipants) {
        payload.participants = this.data.memberChecks
          .filter(m => m.checked)
          .map(m => ({ openid: m.openid, nickName: m.nickName, avatarUrl: m.avatarUrl }));
        payload.payerOpenid = this.data.payerOpenid;
        payload.payerNickName = this.data.payerNickName;
        payload.payerAvatarUrl = this.data.payerAvatarUrl;
      }
      await call('bill.update', payload);
      wx.showToast({ title: '已更新', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 500);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ saving: false });
  }
});
