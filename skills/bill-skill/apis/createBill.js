const CURRENCY_SYMBOLS = {
  CNY: '¥', USD: '$', EUR: '€', JPY: '¥', HKD: 'HK$', GBP: '£', KRW: '₩'
};

async function createBill({ amount, type, currency = 'CNY', categoryName, note, recordedAt }) {
  try {
    const res = await wx.cloud.callFunction({
      name: 'api',
      data: {
        action: 'bill.createFromAI',
        payload: { amount, type, currency, categoryName, note, recordedAt }
      }
    });

    if (res.result.code !== 0) {
      return {
        isError: true,
        content: [{ type: 'text', text: res.result.message || '记账失败，请重试' }]
      };
    }

    const bill = res.result.data;
    const symbol = CURRENCY_SYMBOLS[currency] || currency;
    const typeLabel = type === 'income' ? '收入' : '支出';
    const memberCount = bill.participants ? bill.participants.length : 0;

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已记录${typeLabel} ${symbol}${amount.toFixed ? amount.toFixed(2) : amount}，分类：${bill.categoryName}，已分担给 ${memberCount} 位成员`
      }],
      structuredContent: bill
    };
  } catch (e) {
    return {
      isError: true,
      content: [{ type: 'text', text: e.message || '记账失败，请重试' }]
    };
  }
}

module.exports = createBill;
