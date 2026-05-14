const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const { getSubPeriods, getPeriodLevel } = require('../utils/time');
const { minTransfers } = require('../utils/settle');

async function fetchAllBills(db, queryOrOpts) {
  if (queryOrOpts.collection) {
    // 通用分页循环
    const { collection, query } = queryOrOpts;
    const pageSize = 1000;
    let skip = 0;
    const results = [];
    while (true) {
      const res = await db.collection(collection)
        .where(query)
        .limit(pageSize)
        .skip(skip)
        .get();
      results.push(...res.data);
      if (res.data.length < pageSize) break;
      skip += pageSize;
    }
    return results;
  }
  // 默认查询 bills
  const pageSize = 1000;
  let skip = 0;
  const results = [];
  while (true) {
    const res = await db.collection('bills')
      .where(queryOrOpts)
      .orderBy('recordedAt', 'asc')
      .limit(pageSize)
      .skip(skip)
      .get();
    results.push(...res.data);
    if (res.data.length < pageSize) break;
    skip += pageSize;
  }
  return results;
}

function calcNetBalance(bills, settlements, familyMembers) {
  const balance = {};
  for (const m of familyMembers) balance[m.openid] = 0;

  for (const b of bills) {
    const I = b.type === 'expense' ? 1 : -1;
    const payer = b.recorderOpenid;

    for (const p of b.participants) {
      if (!(p.openid in balance)) balance[p.openid] = 0;
      balance[p.openid] -= p.share * I;
    }
    if (!(payer in balance)) balance[payer] = 0;
    const payerShare = b.participants.find(p => p.openid === payer);
    if (payerShare) {
      balance[payer] += I * (b.amount - payerShare.share);
    } else {
      balance[payer] += I * b.amount;
    }
  }

  for (const s of settlements) {
    for (const t of s.transfers) {
      if (!(t.fromOpenid in balance)) balance[t.fromOpenid] = 0;
      if (!(t.toOpenid in balance)) balance[t.toOpenid] = 0;
      balance[t.fromOpenid] += t.amount;
      balance[t.toOpenid] -= t.amount;
    }
  }

  return balance;
}

function deriveSubPeriodStatus(bucket, subPeriod) {
  const now = Date.now();
  if (subPeriod.end >= now) return 'ongoing';

  const hasBills = bucket.bills.length > 0;
  const hasSettlements = bucket.settlements.length > 0;

  if (!hasBills && !hasSettlements) return 'no_activity';

  const subBalance = {};
  for (const b of bucket.bills) {
    const I = b.type === 'expense' ? 1 : -1;
    const payer = b.recorderOpenid;
    for (const p of b.participants) {
      if (!(p.openid in subBalance)) subBalance[p.openid] = 0;
      subBalance[p.openid] -= p.share * I;
    }
    if (!(payer in subBalance)) subBalance[payer] = 0;
    const ps = b.participants.find(p => p.openid === payer);
    if (ps) {
      subBalance[payer] += I * (b.amount - ps.share);
    } else {
      subBalance[payer] += I * b.amount;
    }
  }
  for (const s of bucket.settlements) {
    for (const t of s.transfers) {
      if (!(t.fromOpenid in subBalance)) subBalance[t.fromOpenid] = 0;
      if (!(t.toOpenid in subBalance)) subBalance[t.toOpenid] = 0;
      subBalance[t.fromOpenid] += t.amount;
      subBalance[t.toOpenid] -= t.amount;
    }
  }

  const allZero = Object.values(subBalance).every(v => v === 0);
  if (allZero) return 'settled';
  if (hasSettlements) return 'partial';
  return 'unsettled';
}

exports.summary = async (payload) => {
  const { familyId, currency, periodType, periodStart, periodEnd } = payload;

  // 拉取成员
  const membersRes = await db.collection('members').where({ familyId }).get();
  const familyMembers = membersRes.data;

  // 并发拉取
  const billsQuery = { familyId, currency, recordedAt: _.gte(periodStart).and(_.lte(periodEnd)) };

  const [allBills, settlementsInPeriod, ancestorSettlements] = await Promise.all([
    fetchAllBills(db, billsQuery),
    db.collection('settlements')
      .where({
        familyId,
        currency,
        settlingPeriodStart: _.gte(periodStart),
        settlingPeriodEnd: _.lte(periodEnd)
      })
      .orderBy('settlingPeriodEnd', 'asc')
      .limit(1000)
      .get()
      .then(r => r.data),
    db.collection('settlements')
      .where({
        familyId,
        currency,
        settlingPeriodStart: _.lte(periodStart),
        settlingPeriodEnd: _.gte(periodEnd),
        settlingPeriodLevel: _.gt(getPeriodLevel(periodType))
      })
      .limit(1000)
      .get()
      .then(r => r.data)
  ]);

  // 总收支
  let totalIncome = 0;
  let totalExpense = 0;
  for (const b of allBills) {
    if (b.type === 'income') totalIncome += b.amount;
    else totalExpense += b.amount;
  }

  // 净余额逐笔计算
  const mainBalance = calcNetBalance(allBills, settlementsInPeriod, familyMembers);

  const memberBalances = Object.entries(mainBalance).map(([openid, balance]) => {
    const member = familyMembers.find(m => m.openid === openid);
    return { openid, nickName: member ? member.nickName : '', balance };
  });

  // 子周期分桶
  const subPeriods = getSubPeriods(periodType, periodStart, periodEnd);
  const buckets = subPeriods.map(() => ({ bills: [], settlements: [] }));

  for (const bill of allBills) {
    const idx = subPeriods.findIndex(p => bill.recordedAt >= p.start && bill.recordedAt <= p.end);
    if (idx >= 0) buckets[idx].bills.push(bill);
  }
  for (const s of settlementsInPeriod) {
    const idx = subPeriods.findIndex(p => s.settlingPeriodStart >= p.start && s.settlingPeriodEnd <= p.end);
    if (idx >= 0) buckets[idx].settlements.push(s);
  }

  // 组装子周期结果
  const subPeriodResults = subPeriods.map((sp, i) => {
    const bucket = buckets[i];
    const subBalance = {};
    for (const b of bucket.bills) {
      const I = b.type === 'expense' ? 1 : -1;
      const payer = b.recorderOpenid;
      for (const p of b.participants) {
        if (!(p.openid in subBalance)) subBalance[p.openid] = 0;
        subBalance[p.openid] -= p.share * I;
      }
      if (!(payer in subBalance)) subBalance[payer] = 0;
      const ps = b.participants.find(p => p.openid === payer);
      if (ps) {
        subBalance[payer] += I * (b.amount - ps.share);
      } else {
        subBalance[payer] += I * b.amount;
      }
    }
    for (const s of bucket.settlements) {
      for (const t of s.transfers) {
        if (!(t.fromOpenid in subBalance)) subBalance[t.fromOpenid] = 0;
        if (!(t.toOpenid in subBalance)) subBalance[t.toOpenid] = 0;
        subBalance[t.fromOpenid] += t.amount;
        subBalance[t.toOpenid] -= t.amount;
      }
    }

    const subMemberBalances = Object.entries(subBalance).map(([openid, balance]) => ({
      openid, nickName: (familyMembers.find(m => m.openid === openid) || {}).nickName || '', balance
    }));

    const hasActivity = bucket.bills.length > 0 || bucket.settlements.length > 0;
    return {
      periodType: sp.type,
      periodStart: sp.start,
      periodEnd: sp.end,
      hasActivity,
      isOngoing: sp.end >= Date.now(),
      memberBalances: subMemberBalances,
      status: deriveSubPeriodStatus(bucket, sp),
      _billCount: bucket.bills.length + bucket.settlements.length
    };
  });

  // 祖先结账检测
  let anyAncestorFullySettled = false;
  let anyAncestorPartiallySettled = false;
  for (const as of ancestorSettlements) {
    const ancestorMembers = familyMembers;
    const ancestorBalance = calcNetBalance(allBills.filter(b =>
      b.recordedAt >= as.settlingPeriodStart && b.recordedAt <= as.settlingPeriodEnd
    ), [as], ancestorMembers);
    const allZero = Object.values(ancestorBalance).every(v => v === 0);
    if (allZero) anyAncestorFullySettled = true;
    else anyAncestorPartiallySettled = true;
  }

  // hasActivity
  const hasActivity = allBills.length > 0 || settlementsInPeriod.length > 0;

  // isFullySettled
  const allBalancesZero = memberBalances.every(m => m.balance === 0);
  const isFullySettled = hasActivity && allBalancesZero;

  // canSettle
  const now = Date.now();
  const canSettle = periodEnd < now && !anyAncestorFullySettled && !anyAncestorPartiallySettled;

  // 最少转账
  const settlementSuggestions = minTransfers(memberBalances.map(m => ({
    openid: m.openid,
    balance: m.balance
  })));

  return {
    totalIncome,
    totalExpense,
    memberBalances,
    settlementSuggestions,
    canSettle,
    isFullySettled,
    anyAncestorFullySettled,
    anyAncestorPartiallySettled,
    hasActivity,
    totalCount: allBills.length + settlementsInPeriod.length,
    subPeriods: subPeriodResults
  };
};

// 导出 fetchAllBills 给 family.js kickMember 使用
exports.fetchAllBills = fetchAllBills;
