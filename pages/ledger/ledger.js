const { call } = require('../../utils/cloud');
const { buildPeriodBoundary, formatPeriodLabel, formatPeriodRange, formatAmount, isOngoing } = require('../../utils/time');

const PERIOD_TYPES = [
  { value: 'day', label: '天' },
  { value: 'week', label: '周' },
  { value: 'month', label: '月' },
  { value: 'quarter', label: '季度' },
  { value: 'year', label: '年' }
];

const CURRENCIES = [
  { code: 'CNY', symbol: '¥', label: '人民币' },
  { code: 'USD', symbol: '$', label: '美元' },
  { code: 'EUR', symbol: '€', label: '欧元' },
  { code: 'JPY', symbol: '¥', label: '日元' },
  { code: 'GBP', symbol: '£', label: '英镑' },
  { code: 'HKD', symbol: 'HK$', label: '港币' }
];

Page({
  data: {
    periodType: 'week',
    currency: 'CNY',
    currencySymbol: '¥',
    periodStart: 0,
    periodEnd: 0,
    periodLabel: '周',
    currentPeriodTitle: '',
    currentPeriodRange: '',
    periodHint: '',
    canPrev: true,
    canNext: false,
    totalExpenseDisplay: '¥0.00',
    totalIncomeDisplay: '¥0.00',
    memberBalances: [],
    members: [],
    canSettle: false,
    isFullySettled: false,
    settlementSuggestions: [],
    summary: {},
    billCount: 0,
    loading: false,
    now: Date.now(),
    periodMenuVisible: false,
    currencyMenuVisible: false,
    periodTypes: PERIOD_TYPES,
    currencies: CURRENCIES
  },

  applyDefaultCurrency() {
    const code = wx.getStorageSync('defaultCurrency') || 'CNY';
    const cur = CURRENCIES.find(c => c.code === code) || CURRENCIES[0];
    this.setData({
      currency: cur.code,
      currencySymbol: cur.symbol
    });
  },

  resetToCurrentPeriod() {
    const now = new Date();
    const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    const { start, end } = buildPeriodBoundary(this.data.periodType, today);
    this.setData({ periodStart: start, periodEnd: end, now: Date.now() });
  },

  onShareAppMessage() {
    const app = getApp();
    return {
      title: '一起来记账吧',
      path: '/pages/launch/launch?familyId=' + app.globalData.familyId
    };
  },

  onShow() {
    if (!this._fromChild) {
      this.applyDefaultCurrency();
      this.resetToCurrentPeriod();
    }
    this._fromChild = false;
    this.updateNavState();
    this.loadData();
  },

  async loadData() {
    if (this.data.loading) return;
    this.setData({ loading: true });

    const app = getApp();
    try {
      const summary = await call('ledger.summary', {
        familyId: app.globalData.familyId,
        currency: this.data.currency,
        periodType: this.data.periodType,
        periodStart: this.data.periodStart,
        periodEnd: this.data.periodEnd
      });

      const members = app.globalData.familyInfo ? app.globalData.familyInfo.members : [];
      const memberBalances = summary.memberBalances.map(mb => {
        const member = members.find(m => m.openid === mb.openid);
        return {
          ...mb,
          nickName: member ? member.nickName : mb.nickName,
          avatarUrl: member ? member.avatarUrl : '',
          balanceDisplay: formatAmount(Math.abs(mb.balance)).replace('¥', '')
        };
      });

      const suggestionNames = summary.settlementSuggestions.map(s => {
        const fromM = memberBalances.find(m => m.openid === s.fromOpenid);
        const toM = memberBalances.find(m => m.openid === s.toOpenid);
        return { ...s, fromName: fromM ? fromM.nickName : '', toName: toM ? toM.nickName : '', amountDisplay: formatAmount(s.amount).replace('¥', '') };
      });

      const subPeriods = (summary.subPeriods || []).map(sp => ({
        ...sp,
        label: formatPeriodLabel(sp.periodType, sp.periodStart, sp.periodEnd),
        statusLabel: {
          ongoing: '未结束', no_activity: '无账单 ✓', settled: '已结清 ✓',
          partial: '未结清', unsettled: '未结清'
        }[sp.status] || '',
        memberBalances: (sp.memberBalances || []).map(mb => ({
          ...mb,
          balanceDisplay: formatAmount(Math.abs(mb.balance)).replace('¥', '')
        }))
      }));

      this.setData({
        summary: { ...summary, subPeriods, settlementSuggestions: suggestionNames },
        memberBalances,
        settlementSuggestions: suggestionNames,
        canSettle: summary.canSettle,
        isFullySettled: summary.isFullySettled,
        totalExpenseDisplay: formatAmount(summary.totalExpense || 0, this.data.currencySymbol),
        totalIncomeDisplay: formatAmount(summary.totalIncome || 0, this.data.currencySymbol),
        billCount: summary.totalCount || 0,
        members
      });
    } catch (e) {
      /* ignore */
    }
    this.setData({ loading: false });
  },

  updateNavState() {
    const hintLabels = { day: '今天', week: '本周', month: '本月', quarter: '本季度', year: '本年' };
    this.setData({
      canPrev: true,
      canNext: !isOngoing(this.data.periodEnd),
      currentPeriodTitle: formatPeriodLabel(this.data.periodType, this.data.periodStart, this.data.periodEnd),
      currentPeriodRange: formatPeriodRange(this.data.periodType, this.data.periodStart, this.data.periodEnd),
      periodHint: (hintLabels[this.data.periodType] || '本期') + '结束后可结账'
    });
  },

  goPrev() {
    if (!this.data.canPrev) return;
    const prevDay = new Date(this.data.periodStart - 24 * 60 * 60 * 1000);
    const d = new Date(prevDay.getTime() + 8 * 60 * 60 * 1000);
    const dateStr = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    const { start, end } = buildPeriodBoundary(this.data.periodType, dateStr);
    this.setData({ periodStart: start, periodEnd: end });
    this.updateNavState();
    this.loadData();
  },

  goNext() {
    if (!this.data.canNext) return;
    const nextDay = new Date(this.data.periodEnd + 24 * 60 * 60 * 1000);
    const d = new Date(nextDay.getTime() + 8 * 60 * 60 * 1000);
    const dateStr = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    const { start, end } = buildPeriodBoundary(this.data.periodType, dateStr);
    this.setData({ periodStart: start, periodEnd: end });
    this.updateNavState();
    this.loadData();
  },

  showPeriodMenu() { this.setData({ periodMenuVisible: true }); },
  hidePeriodMenu() { this.setData({ periodMenuVisible: false }); },

  selectPeriod(e) {
    const pt = e.currentTarget.dataset.value;
    const ptype = PERIOD_TYPES.find(p => p.value === pt);
    if (pt === this.data.periodType) { this.hidePeriodMenu(); return; }
    this.setData({ periodType: pt, periodLabel: ptype.label, periodMenuVisible: false });
    this.resetToCurrentPeriod();
    this.updateNavState();
    this.loadData();
  },

  showCurrencyMenu() { this.setData({ currencyMenuVisible: true }); },
  hideCurrencyMenu() { this.setData({ currencyMenuVisible: false }); },

  selectCurrency(e) {
    const code = e.currentTarget.dataset.code;
    if (code === this.data.currency) { this.hideCurrencyMenu(); return; }
    const cur = CURRENCIES.find(c => c.code === code);
    this.setData({ currency: code, currencySymbol: cur.symbol, currencyMenuVisible: false });
    this.loadData();
  },

  goSettle() {
    this._fromChild = true;
    const suggestions = (this.data.settlementSuggestions || []).map(s => ({
      fromOpenid: s.fromOpenid, toOpenid: s.toOpenid, amount: s.amount
    }));
    wx.navigateTo({
      url: '/pages/settlement-form/settlement-form?' +
        'periodType=' + this.data.periodType +
        '&periodStart=' + this.data.periodStart +
        '&periodEnd=' + this.data.periodEnd +
        '&periodLabel=' + this.data.currentPeriodTitle +
        '&currency=' + this.data.currency +
        '&currencySymbol=' + this.data.currencySymbol +
        '&suggestions=' + encodeURIComponent(JSON.stringify(suggestions))
    });
  },

  goDetail() {
    this._fromChild = true;
    wx.navigateTo({
      url: '/pages/ledger-detail/ledger-detail?' +
        'periodStart=' + this.data.periodStart +
        '&periodEnd=' + this.data.periodEnd +
        '&currency=' + this.data.currency +
        '&familyId=' + getApp().globalData.familyId
    });
  },

  goRecord() { wx.switchTab({ url: '/pages/record/record' }); }
});
