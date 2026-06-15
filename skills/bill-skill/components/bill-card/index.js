const CURRENCY_SYMBOLS = {
  CNY: '¥', USD: '$', EUR: '€', JPY: '¥', HKD: 'HK$', GBP: '£', KRW: '₩'
};

Component({
  data: {
    bill: null,
    amountDisplay: '',
    typeLabel: '',
    dateStr: '',
    memberCount: 0
  },

  lifetimes: {
    attached() {
      const ctx = wx.modelContext.getContext();
      const bill = ctx && ctx.structuredContent ? ctx.structuredContent : null;
      if (!bill) return;

      const symbol = CURRENCY_SYMBOLS[bill.currency] || bill.currency || '¥';
      const yuan = (bill.amount / 100).toFixed(2);
      const typeLabel = bill.type === 'income' ? '收入' : '支出';
      const date = new Date(bill.recordedAt);
      const dateStr = `${date.getMonth() + 1}/${date.getDate()}`;

      this.setData({
        bill,
        amountDisplay: `${symbol}${yuan}`,
        typeLabel,
        dateStr,
        memberCount: bill.participants ? bill.participants.length : 0
      });
    }
  },

  methods: {
    onTap() {
      const { bill } = this.data;
      if (bill && bill._id) {
        wx.navigateTo({ url: `/pages/bill-detail/bill-detail?id=${bill._id}` });
      }
    }
  }
});
