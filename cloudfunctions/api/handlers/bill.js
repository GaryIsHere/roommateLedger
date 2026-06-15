const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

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
  const { familyId, type, amount, currency, categoryId, participants, note } = payload;

  // 参数校验
  if (!familyId) throw { code: 5000, message: '缺少 familyId' };
  if (!type || !['expense', 'income'].includes(type)) throw { code: 5000, message: '无效的类型' };
  if (!amount || amount <= 0 || amount > 99999999) throw { code: 5000, message: '金额范围 0.01 ~ 999999.99' };
  if (!currency) throw { code: 5000, message: '缺少币种' };
  if (!participants || participants.length === 0) throw { code: 5000, message: '至少1个分担人' };

  let categoryName = '未分类';
  if (categoryId) {
    const catRes = await db.collection('categories').doc(categoryId).get();
    if (!catRes.data || catRes.data.disabled || catRes.data.familyId !== familyId) {
      throw { code: 5000, message: '分类无效或已禁用' };
    }
    categoryName = catRes.data.name;
  }

  const now = Date.now();

  // 尾差计算
  const perShare = Math.floor(amount / participants.length);
  const remainder = amount - perShare * participants.length;

  const participantsWithShare = participants.map((p, i) => ({
    openid: p.openid,
    nickName: p.nickName || '',
    avatarUrl: p.avatarUrl || '',
    share: perShare + (i === 0 ? remainder : 0)
  }));

  const recorderOpenid = payload.recorderOpenid || OPENID;
  const recorderNickName = payload.recorderNickName || '';
  const payerOpenid = payload.payerOpenid || recorderOpenid;
  const payerNickName = payload.payerNickName || recorderNickName;
  const payerAvatarUrl = payload.payerAvatarUrl || '';

  const bill = {
    familyId,
    type,
    amount,
    currency,
    categoryId,
    categoryName,
    participants: participantsWithShare,
    recorderOpenid,
    recorderNickName,
    payerOpenid,
    payerNickName,
    payerAvatarUrl,
    note: note || '',
    recordedAt: now,
    createdAt: now
  };

  const res = await db.collection('bills').add({ data: bill });
  await writeEvent(familyId, 'bill_created', OPENID, {
    billId: res._id,
    recorderNickName,
    amount,
    currency,
    categoryName,
    type
  });

  return { billId: res._id };
};

exports.update = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { billId, type, amount, currency, categoryId, participants, note } = payload;

  const billRes = await db.collection('bills').doc(billId).get();
  if (!billRes.data) throw { code: 4004, message: '账单不存在' };

  const bill = billRes.data;
  const familyRes = await db.collection('families').doc(bill.familyId).get();
  const creatorOpenid = familyRes.data ? familyRes.data.creatorOpenid : null;

  const billPayerOpenid = bill.payerOpenid || null;
  if (bill.recorderOpenid !== OPENID && creatorOpenid !== OPENID && billPayerOpenid !== OPENID) {
    throw { code: 4001, message: '仅记账人、付款人或创建者可修改' };
  }

  const updates = { updatedAt: Date.now() };
  if (type !== undefined) updates.type = type;
  if (currency !== undefined) updates.currency = currency;
  if (categoryId !== undefined) {
    if (categoryId) {
      const catRes = await db.collection('categories').doc(categoryId).get();
      if (!catRes.data || catRes.data.disabled || catRes.data.familyId !== bill.familyId) {
        throw { code: 5000, message: '分类无效' };
      }
      updates.categoryId = categoryId;
      updates.categoryName = catRes.data.name;
    } else {
      updates.categoryId = '';
      updates.categoryName = '未分类';
    }
  }
  if (note !== undefined) updates.note = note;

  const { payerOpenid, payerNickName, payerAvatarUrl } = payload;
  if (payerOpenid !== undefined || payerNickName !== undefined || payerAvatarUrl !== undefined) {
    const payerSettlementCount = await db.collection('settlements')
      .where({
        familyId: bill.familyId,
        currency: currency !== undefined ? currency : bill.currency,
        settlingPeriodStart: _.lte(bill.recordedAt),
        settlingPeriodEnd: _.gte(bill.recordedAt)
      })
      .limit(1)
      .count();
    if (payerSettlementCount.total > 0) {
      throw { code: 4016, message: '该账单已有结账记录，不可修改付款人' };
    }
    if (payerOpenid !== undefined) updates.payerOpenid = payerOpenid;
    if (payerNickName !== undefined) updates.payerNickName = payerNickName;
    if (payerAvatarUrl !== undefined) updates.payerAvatarUrl = payerAvatarUrl;
  }

  const newParticipants = participants || bill.participants;
  const newAmount = amount !== undefined ? amount : bill.amount;

  if (amount !== undefined || participants !== undefined) {
    if (participants !== undefined) {
      const settlementCount = await db.collection('settlements')
        .where({
          familyId: bill.familyId,
          currency: currency !== undefined ? currency : bill.currency,
          settlingPeriodStart: _.lte(bill.recordedAt),
          settlingPeriodEnd: _.gte(bill.recordedAt)
        })
        .limit(1)
        .count();
      if (settlementCount.total > 0) {
        throw { code: 4016, message: '该账单已有结账记录，不可修改分担人' };
      }
    }

    updates.amount = newAmount;
    const perShare = Math.floor(newAmount / newParticipants.length);
    const remainder = newAmount - perShare * newParticipants.length;
    updates.participants = newParticipants.map((p, i) => ({
      openid: p.openid,
      nickName: p.nickName || '',
      avatarUrl: p.avatarUrl || '',
      share: perShare + (i === 0 ? remainder : 0)
    }));
  }

  await db.collection('bills').doc(billId).update({ data: updates });
  await writeEvent(bill.familyId, 'bill_updated', OPENID, { billId });

  return { billId };
};

exports.delete = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { billId } = payload;

  const billRes = await db.collection('bills').doc(billId).get();
  if (!billRes.data) throw { code: 4004, message: '账单不存在' };

  const bill = billRes.data;
  const familyRes = await db.collection('families').doc(bill.familyId).get();
  const creatorOpenid = familyRes.data ? familyRes.data.creatorOpenid : null;

  const deleteBillPayerOpenid = bill.payerOpenid || null;
  if (bill.recorderOpenid !== OPENID && creatorOpenid !== OPENID && deleteBillPayerOpenid !== OPENID) {
    throw { code: 4001, message: '仅记账人、付款人或创建者可删除' };
  }

  await db.collection('bills').doc(billId).remove();
  await writeEvent(bill.familyId, 'bill_deleted', OPENID, { billId });

  return { billId };
};

exports.get = async (payload) => {
  const { billId } = payload;
  if (!billId) throw { code: 5000, message: '缺少 billId' };
  const res = await db.collection('bills').doc(billId).get();
  if (!res.data) throw { code: 4004, message: '账单不存在' };
  return { bill: res.data };
};

exports.canEditParticipants = async (payload) => {
  const { billId } = payload;
  if (!billId) throw { code: 5000, message: '缺少 billId' };

  const billRes = await db.collection('bills').doc(billId).get();
  if (!billRes.data) throw { code: 4004, message: '账单不存在' };

  const bill = billRes.data;

  const settlementCount = await db.collection('settlements')
    .where({
      familyId: bill.familyId,
      currency: bill.currency,
      settlingPeriodStart: _.lte(bill.recordedAt),
      settlingPeriodEnd: _.gte(bill.recordedAt)
    })
    .limit(1)
    .count();

  const membersRes = await db.collection('members').where({ familyId: bill.familyId }).get();

  return {
    canEditParticipants: settlementCount.total === 0,
    members: membersRes.data.map(m => ({
      openid: m.openid,
      nickName: m.nickName,
      avatarUrl: m.avatarUrl
    }))
  };
};

exports.createFromAI = async (payload) => {
  const { OPENID } = cloud.getWXContext();
  const { type = 'expense', currency = 'CNY', categoryName, note, recordedAt } = payload;
  const amountYuan = payload.amount;

  if (!amountYuan || amountYuan <= 0 || amountYuan > 999999.99) throw { code: 5000, message: '金额无效，需在 0.01 ~ 999999.99 元之间' };
  if (!['expense', 'income'].includes(type)) throw { code: 5000, message: '类型无效' };

  const amount = Math.round(amountYuan * 100);

  const userRes = await db.collection('users').where({ openid: OPENID }).limit(1).get();
  if (!userRes.data.length) throw { code: 4001, message: '用户不存在，请先打开小程序完成初始化' };
  const user = userRes.data[0];
  if (!user.familyId) throw { code: 4001, message: '你还没有加入家庭，请先打开小程序创建或加入家庭' };
  const familyId = user.familyId;

  const [membersRes, categoryRes] = await Promise.all([
    db.collection('members').where({ familyId }).get(),
    categoryName
      ? db.collection('categories').where({ familyId, name: categoryName, disabled: false }).limit(1).get()
      : Promise.resolve({ data: [] })
  ]);

  const members = membersRes.data;
  if (!members.length) throw { code: 5000, message: '家庭成员为空' };

  const matchedCategory = categoryRes.data[0] || null;
  const resolvedCategoryId = matchedCategory ? matchedCategory._id : null;
  const resolvedCategoryName = matchedCategory ? matchedCategory.name : (categoryName || '未分类');

  const perShare = Math.floor(amount / members.length);
  const remainder = amount - perShare * members.length;
  const participants = members.map((m, i) => ({
    openid: m.openid,
    nickName: m.nickName || '',
    avatarUrl: m.avatarUrl || '',
    share: perShare + (i === 0 ? remainder : 0)
  }));

  const recorder = members.find(m => m.openid === OPENID) || {};
  const now = Date.now();

  const bill = {
    familyId,
    type,
    amount,
    currency,
    categoryId: resolvedCategoryId,
    categoryName: resolvedCategoryName,
    participants,
    recorderOpenid: OPENID,
    recorderNickName: recorder.nickName || '',
    payerOpenid: OPENID,
    payerNickName: recorder.nickName || '',
    payerAvatarUrl: recorder.avatarUrl || '',
    note: note || '',
    recordedAt: recordedAt || now,
    createdAt: now
  };

  const res = await db.collection('bills').add({ data: bill });

  await writeEvent(familyId, 'bill_created', OPENID, {
    billId: res._id,
    recorderNickName: recorder.nickName || '',
    amount,
    currency,
    categoryName: resolvedCategoryName,
    type
  });

  return { ...bill, _id: res._id };
};

exports.list = async (payload) => {
  const { familyId, currency, startTime, endTime, page = 1, pageSize = 20 } = payload;

  const query = { familyId };
  if (currency) query.currency = currency;
  if (startTime || endTime) {
    query.recordedAt = {};
    if (startTime) query.recordedAt = _.gte(startTime);
    if (endTime) query.recordedAt = _.and(query.recordedAt, _.lte(endTime));
  }

  const totalRes = await db.collection('bills').where(query).count();
  const skip = (page - 1) * pageSize;
  const res = await db.collection('bills')
    .where(query)
    .orderBy('recordedAt', 'desc')
    .skip(skip)
    .limit(pageSize)
    .get();

  return {
    bills: res.data,
    total: totalRes.total,
    page,
    pageSize,
    hasMore: skip + res.data.length < totalRes.total
  };
};
