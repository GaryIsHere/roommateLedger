const { call } = require('../../utils/cloud');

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
    avatarUrl: '',
    nickName: '',
    familyName: '',
    memberCount: 0,
    defaultCurrency: 'CNY',
    currencySheetVisible: false,
    currencies: CURRENCIES
  },

  onShow() {
    const app = getApp();
    if (app.globalData.userInfo) {
      this.setData({
        avatarUrl: app.globalData.userInfo.avatarUrl || '',
        nickName: app.globalData.userInfo.nickName || ''
      });
    }
    if (app.globalData.familyInfo) {
      this.setData({
        familyName: app.globalData.familyInfo.family.name,
        memberCount: app.globalData.familyInfo.members.length
      });
    }
    const dc = wx.getStorageSync('defaultCurrency');
    if (dc) this.setData({ defaultCurrency: dc });
  },

  async onChooseAvatar(e) {
    const { avatarUrl } = e.detail;
    this.setData({ avatarUrl });
    getApp().globalData.userInfo.avatarUrl = avatarUrl;
    try { await call('user.init', { avatarUrl }); } catch (e) { /* ignore */ }
  },

  onNickInput(e) { this.setData({ nickName: e.detail.value }); },

  async onNickBlur(e) {
    const nickName = e.detail.value;
    if (nickName) {
      getApp().globalData.userInfo.nickName = nickName;
      try { await call('user.init', { nickName }); } catch (e) { /* ignore */ }
    }
  },

  goFamilyManage() {
    wx.navigateTo({ url: '/pages/family-manage/family-manage' });
  },

  goCategoryManage() {
    wx.navigateTo({ url: '/pages/category-manage/category-manage' });
  },

  showCurrencySheet() { this.setData({ currencySheetVisible: true }); },
  hideCurrencySheet() { this.setData({ currencySheetVisible: false }); },

  selectCurrency(e) {
    const code = e.currentTarget.dataset.code;
    this.setData({ defaultCurrency: code, currencySheetVisible: false });
    wx.setStorageSync('defaultCurrency', code);
  }
});
