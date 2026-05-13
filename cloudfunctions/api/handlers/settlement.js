const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const LEVEL_MAP = { day: 0, week: 1, month: 2, quarter: 3, year: 4 };

async function writeEvent(familyId, type, senderOpenid, payload = {}) {
  const now = Date.now();
  await db.collection('events').add({
    data: { familyId, type, senderOpenid, payload, createdAt: now, expireAt: now + 3600000 }
  });
  await db.collection('events')
    .where({ familyId, expireAt: _.lt(now) })
    .remove();
}

exports.create = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { familyId, settlingPeriodType, settlingPeriodStart, settlingPeriodEnd, currency, transfers, note } = payload;

  if (!familyId || !settlingPeriodType || !settlingPeriodStart || !settlingPeriodEnd || !currency) {
    throw { code: 5000, message: '缺少必填字段' };
  }
  if (!transfers || transfers.length === 0) throw { code: 5000, message: '至少一条转账' };

  const now = Date.now();
  if (settlingPeriodEnd >= now) throw { code: 4010, message: '该周期尚未结束，不可结账' };

  const settlingPeriodLevel = LEVEL_MAP[settlingPeriodType];
  if (settlingPeriodLevel === undefined) throw { code: 5000, message: '无效的周期类型' };

  // 祖先冲突检测（模式 B）
  const ancestorRes = await db.collection('settlements')
    .where({
      familyId,
      currency,
      settlingPeriodStart: _.lte(settlingPeriodStart),
      settlingPeriodEnd: _.gte(settlingPeriodEnd),
      settlingPeriodLevel: _.gt(settlingPeriodLevel)
    })
    .limit(1000)
    .get();

  if (ancestorRes.data.length > 0) {
    throw { code: 4011, message: '该周期已在更大周期层面有结账记录' };
  }

  // 获取成员列表校验 transfers
  const membersRes = await db.collection('members').where({ familyId }).get();
  const memberOpenids = new Set(membersRes.data.map(m => m.openid));

  for (const t of transfers) {
    if (t.fromOpenid === t.toOpenid) throw { code: 5000, message: '付款人和收款人不可相同' };
    if (!t.amount || t.amount <= 0) throw { code: 5000, message: '转账金额需大于0' };
    if (!memberOpenids.has(t.fromOpenid) || !memberOpenids.has(t.toOpenid)) {
      throw { code: 5000, message: '转账双方须为家庭成员' };
    }
  }

  const settlement = {
    familyId,
    currency,
    settlingPeriodType,
    settlingPeriodLevel,
    settlingPeriodStart,
    settlingPeriodEnd,
    transfers,
    note: note || '',
    recorderOpenid: OPENID,
    recordedAt: now,
    createdAt: now
  };

  const res = await db.collection('settlements').add({ data: settlement });
  await writeEvent(familyId, 'settlement_created', OPENID, { settlementId: res._id });

  return { settlementId: res._id };
};

exports.update = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { settlementId, transfers, note } = payload;

  const settleRes = await db.collection('settlements').doc(settlementId).get();
  if (!settleRes.data) throw { code: 4004, message: '结账记录不存在' };

  const settle = settleRes.data;
  const familyRes = await db.collection('families').doc(settle.familyId).get();
  const creatorOpenid = familyRes.data ? familyRes.data.creatorOpenid : null;

  if (settle.recorderOpenid !== OPENID && creatorOpenid !== OPENID) {
    throw { code: 4001, message: '仅记账人或创建者可修改' };
  }

  if (transfers) {
    if (transfers.length === 0) throw { code: 5000, message: '至少一条转账' };
    const membersRes = await db.collection('members').where({ familyId: settle.familyId }).get();
    const memberOpenids = new Set(membersRes.data.map(m => m.openid));
    for (const t of transfers) {
      if (t.fromOpenid === t.toOpenid) throw { code: 5000, message: '付款人和收款人不可相同' };
      if (!t.amount || t.amount <= 0) throw { code: 5000, message: '转账金额需大于0' };
      if (!memberOpenids.has(t.fromOpenid) || !memberOpenids.has(t.toOpenid)) {
        throw { code: 5000, message: '转账双方须为家庭成员' };
      }
    }
  }

  const updates = { updatedAt: Date.now() };
  if (transfers) updates.transfers = transfers;
  if (note !== undefined) updates.note = note;

  await db.collection('settlements').doc(settlementId).update({ data: updates });
  await writeEvent(settle.familyId, 'settlement_updated', OPENID, { settlementId });

  return { settlementId };
};

exports.delete = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { settlementId } = payload;

  const settleRes = await db.collection('settlements').doc(settlementId).get();
  if (!settleRes.data) throw { code: 4004, message: '结账记录不存在' };

  const settle = settleRes.data;
  const familyRes = await db.collection('families').doc(settle.familyId).get();
  const creatorOpenid = familyRes.data ? familyRes.data.creatorOpenid : null;

  if (settle.recorderOpenid !== OPENID && creatorOpenid !== OPENID) {
    throw { code: 4001, message: '仅记账人或创建者可删除' };
  }

  await db.collection('settlements').doc(settlementId).remove();
  await writeEvent(settle.familyId, 'settlement_deleted', OPENID, { settlementId });

  return { settlementId };
};

exports.get = async (payload) => {
  const { settlementId } = payload;
  if (!settlementId) throw { code: 5000, message: '缺少 settlementId' };
  const res = await db.collection('settlements').doc(settlementId).get();
  if (!res.data) throw { code: 4004, message: '结账记录不存在' };
  return { settlement: res.data };
};

exports.list = async (payload) => {
  const { familyId, currency, settlingPeriodStart, settlingPeriodEnd } = payload;

  const query = { familyId };
  if (currency) query.currency = currency;
  if (settlingPeriodStart) query.settlingPeriodStart = _.gte(settlingPeriodStart);
  if (settlingPeriodEnd) query.settlingPeriodEnd = _.lte(settlingPeriodEnd);

  const res = await db.collection('settlements')
    .where(query)
    .orderBy('settlingPeriodEnd', 'asc')
    .limit(1000)
    .get();

  return { settlements: res.data };
};
