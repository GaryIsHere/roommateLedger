function minTransfers(balances) {
  const creditors = balances.filter(b => b.balance > 0).sort((a, b) => b.balance - a.balance);
  const debtors = balances.filter(b => b.balance < 0).sort((a, b) => a.balance - b.balance);

  const transfers = [];

  while (creditors.length && debtors.length) {
    const c = creditors[0];
    const d = debtors[0];
    const amount = Math.min(c.balance, -d.balance);
    transfers.push({ fromOpenid: d.openid, toOpenid: c.openid, amount });
    c.balance -= amount;
    d.balance += amount;
    if (c.balance === 0) creditors.shift();
    if (d.balance === 0) debtors.shift();
  }

  return transfers;
}

module.exports = { minTransfers };
