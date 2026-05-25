const { call } = require('../../utils/cloud');
const { yuanToFen, formatAmount } = require('../../utils/time');

const CURRENCIES = [
  { code: 'CNY', symbol: '¥', label: '人民币' },
  { code: 'USD', symbol: '$', label: '美元' },
  { code: 'EUR', symbol: '€', label: '欧元' },
  { code: 'JPY', symbol: '¥', label: '日元' },
  { code: 'GBP', symbol: '£', label: '英镑' },
  { code: 'HKD', symbol: 'HK$', label: '港币' },
  { code: 'KRW', symbol: '₩', label: '韩元' }
];

const DEFAULT_EXPENSE_CATS = ['餐饮', '购物', '交通', '住房', '娱乐', '医疗', '其他'];
const DEFAULT_INCOME_CATS = ['工资', '奖金', '投资', '退款', '其他'];

Page({
  data: {
    familyName: '',
    type: 'expense',
    amount: '',
    amountRaw: '',
    currency: 'CNY',
    currencySymbol: '¥',
    currencyLabel: '人民币 (CNY)',
    categoryId: '',
    categories: [],
    filteredCategories: [],
    memberChecks: [],
    members: [],
    payerOpenid: '',
    payerNickName: '',
    payerAvatarUrl: '',
    note: '',
    keyboardVisible: false,
    scrollInto: '',
    currencySheetVisible: false,
    addCategoryVisible: false,
    newCategoryName: '',
    canCreateCategory: false,
    creatingCategory: false,
    submitting: false,
    canSubmit: false,
    submitBtnText: '记一笔',
    submitState: '',
    currencies: CURRENCIES,
    perPersonAmount: '',
    keyboardSubmitLabel: ''
  },

  onShow() {
    this.loadData();
  },

  onShareAppMessage() {
    const app = getApp();
    return {
      title: '一起来记账吧',
      path: '/pages/launch/launch?familyId=' + app.globalData.familyId
    };
  },

  applyDefaultCurrency() {
    const code = wx.getStorageSync('defaultCurrency') || 'CNY';
    const cur = CURRENCIES.find(c => c.code === code) || CURRENCIES[0];
    this.setData({
      currency: cur.code,
      currencySymbol: cur.symbol,
      currencyLabel: `${cur.label} (${cur.code})`
    });
  },

  async loadData() {
    this.applyDefaultCurrency();
    const app = getApp();
    try {
      const familyData = await call('family.getInfo', { familyId: app.globalData.familyId });
      app.globalData.familyInfo = familyData;
      this.setData({ familyName: familyData.family.name, members: familyData.members });
      this.initMemberChecks(familyData.members);
    } catch (e) { /* ignore */ }

    try {
      const catData = await call('category.list', { familyId: app.globalData.familyId });
      app.globalData.categories = catData.categories.filter(c => !c.disabled);
      this.setData({ categories: catData.categories.filter(c => !c.disabled) });
      this.filterCategories();
    } catch (e) { /* ignore */ }
  },

  initMemberChecks(members) {
    const checks = members.map(m => ({ ...m, checked: true }));
    const me = getApp().globalData.userInfo;
    this.setData({
      memberChecks: checks,
      payerOpenid: me ? me.openid : '',
      payerNickName: me ? me.nickName : '',
      payerAvatarUrl: me ? me.avatarUrl : ''
    });
    this.calcPerPerson();
  },

  toggleMember(e) {
    const openid = e.currentTarget.dataset.openid;
    const checks = this.data.memberChecks.map(m => {
      if (m.openid === openid) return { ...m, checked: !m.checked };
      return m;
    });
    const checkedCount = checks.filter(m => m.checked).length;
    if (checkedCount === 0) return;
    this.setData({ memberChecks: checks });
    this.calcPerPerson();
    this.updateCanSubmit();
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

  switchType(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({ type, categoryId: '' });
    this.filterCategories();
  },

  filterCategories() {
    const allCats = this.data.categories || [];
    let filtered;
    if (this.data.type === 'expense') {
      filtered = allCats.filter(c => DEFAULT_EXPENSE_CATS.includes(c.name) || !DEFAULT_INCOME_CATS.includes(c.name));
    } else {
      filtered = allCats.filter(c => DEFAULT_INCOME_CATS.includes(c.name) || !DEFAULT_EXPENSE_CATS.includes(c.name));
    }
    if (filtered.length === 0 && allCats.length > 0) filtered = allCats;
    this.setData({ filteredCategories: filtered });
  },

  selectCategory(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ categoryId: this.data.categoryId === id ? '' : id });
    this.updateCanSubmit();
  },

  selectPayer(e) {
    const { openid, nickname, avatarurl } = e.currentTarget.dataset;
    this.setData({ payerOpenid: openid, payerNickName: nickname, payerAvatarUrl: avatarurl });
  },

  showKeyboard() {
    this.setData({ keyboardVisible: true });
  },

  hideKeyboard() {
    this.setData({ keyboardVisible: false, scrollInto: '' });
  },

  onKeyboardSubmit() {
    this.submit();
  },

  onKeyboardChange(e) {
    const val = e.detail.value;
    const hasAmount = parseFloat(val) > 0;
    this.setData({
      amountRaw: val, amount: val,
      keyboardSubmitLabel: hasAmount ? '提交记账' : ''
    });
    this.calcPerPerson();
    this.updateCanSubmit();
  },

  onNoteInput(e) { this.setData({ note: e.detail.value }); },

  updateCanSubmit() {
    const amount = parseFloat(this.data.amount) || 0;
    const hasParticipants = this.data.memberChecks.some(m => m.checked);
    this.setData({ canSubmit: amount > 0 && hasParticipants });
  },

  showCurrencySheet() { this.setData({ currencySheetVisible: true }); },
  hideCurrencySheet() { this.setData({ currencySheetVisible: false }); },

  selectCurrency(e) {
    const code = e.currentTarget.dataset.code;
    const cur = CURRENCIES.find(c => c.code === code);
    this.setData({
      currency: code,
      currencySymbol: cur.symbol,
      currencyLabel: cur.label + ' (' + code + ')',
      currencySheetVisible: false
    });
  },

  showAddCategory() { this.setData({ addCategoryVisible: true, newCategoryName: '', canCreateCategory: false }); },
  hideAddCategory() { this.setData({ addCategoryVisible: false }); },

  onCatNameInput(e) {
    const val = e.detail.value;
    this.setData({ newCategoryName: val, canCreateCategory: !!val.trim() });
  },

  async createCategory() {
    const name = this.data.newCategoryName.trim();
    if (!name) return;
    this.setData({ creatingCategory: true });
    try {
      const data = await call('category.create', { familyId: getApp().globalData.familyId, name });
      const cats = this.data.categories;
      cats.push({ _id: data.categoryId, name: data.name, order: data.order, disabled: false });
      this.setData({ categories: cats, addCategoryVisible: false });
      this.filterCategories();
      this.setData({ categoryId: data.categoryId });
      this.updateCanSubmit();
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ creatingCategory: false });
  },

  async submit() {
    if (!this.data.canSubmit || this.data.submitting) return;

    const amount = yuanToFen(parseFloat(this.data.amount));
    const participants = this.data.memberChecks.filter(m => m.checked).map(m => ({
      openid: m.openid, nickName: m.nickName, avatarUrl: m.avatarUrl
    }));

    this.setData({ submitting: true });

    try {
      const me = getApp().globalData.userInfo;
      await call('bill.create', {
        familyId: getApp().globalData.familyId,
        type: this.data.type,
        amount,
        currency: this.data.currency,
        categoryId: this.data.categoryId,
        participants,
        note: this.data.note,
        recorderOpenid: me.openid,
        recorderNickName: me.nickName,
        payerOpenid: this.data.payerOpenid,
        payerNickName: this.data.payerNickName,
        payerAvatarUrl: this.data.payerAvatarUrl
      });

      this.setData({ submitState: 'btn-submit--done', submitBtnText: '✓ 已记录', submitting: false });
      this.resetForm();
      setTimeout(() => {
        this.setData({ submitState: '', submitBtnText: '记一笔' });
      }, 500);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
      this.setData({ submitting: false });
    }
  },

  resetForm() {
    this.setData({
      amount: '', amountRaw: '', note: '', categoryId: '', keyboardVisible: false,
      keyboardSubmitLabel: ''
    });
    this.initMemberChecks(this.data.members);
    this.updateCanSubmit();
  }
});
