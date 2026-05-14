const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

// helper: write event and clean expired events for the family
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
  const { name } = payload;
  if (!name || !name.trim()) throw { code: 5000, message: '家庭名称不可为空' };
  if (name.length > 20) throw { code: 5000, message: '家庭名称不超过20字' };

  let userRes = await db.collection('users').where({ openid: OPENID }).get();
  if (userRes.data.length === 0) {
    await db.collection('users').add({
      data: { openid: OPENID, nickName: '', avatarUrl: '', familyId: null, createdAt: Date.now() }
    });
    userRes = await db.collection('users').where({ openid: OPENID }).get();
  }
  const user = userRes.data[0];
  if (user.familyId) throw { code: 4012, message: '你已有家庭，v1不支持多家庭' };

  let familyId;
  await db.runTransaction(async t => {
    const familyDoc = await t.collection('families').add({
      data: { name: name.trim(), creatorOpenid: OPENID, createdAt: Date.now(), updatedAt: Date.now(), status: 'active' }
    });
    familyId = familyDoc._id;

    await t.collection('members').add({
      data: { familyId, openid: OPENID, nickName: user.nickName, avatarUrl: user.avatarUrl, joinedAt: Date.now() }
    });

    await t.collection('users').doc(user._id).update({ data: { familyId } });
  });

  return { familyId, name: name.trim() };
};

exports.getByFamilyId = async (payload) => {
  const { familyId } = payload;
  if (!familyId) throw { code: 5000, message: '缺少 familyId' };

  let family;
  try {
    const res = await db.collection('families').doc(familyId).get();
    if (!res.data || res.data.status === 'dissolved') {
      return { exists: false };
    }
    family = res.data;
  } catch (e) {
    return { exists: false };
  }

  const membersRes = await db.collection('members').where({ familyId }).get();
  return {
    exists: true,
    family: { _id: family._id, name: family.name },
    members: membersRes.data.map(m => ({ openid: m.openid, nickName: m.nickName, avatarUrl: m.avatarUrl }))
  };
};

exports.join = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { familyId } = payload;
  if (!familyId) throw { code: 5000, message: '缺少 familyId' };

  let userRes = await db.collection('users').where({ openid: OPENID }).get();
  if (userRes.data.length === 0) {
    await db.collection('users').add({
      data: { openid: OPENID, nickName: '', avatarUrl: '', familyId: null, createdAt: Date.now() }
    });
    userRes = await db.collection('users').where({ openid: OPENID }).get();
  }
  const user = userRes.data[0];
  if (user.familyId) throw { code: 4012, message: '你已有家庭，v1不支持多家庭' };

  const familyRes = await db.collection('families').doc(familyId).get();
  if (!familyRes.data || familyRes.data.status === 'dissolved') {
    throw { code: 4004, message: '家庭不存在或已解散' };
  }

  // 幂等：检查是否已是成员
  const existRes = await db.collection('members').where({ familyId, openid: OPENID }).get();
  if (existRes.data.length > 0) {
    return { alreadyMember: true };
  }

  await db.collection('members').add({
    data: { familyId, openid: OPENID, nickName: user.nickName, avatarUrl: user.avatarUrl, joinedAt: Date.now() }
  });

  await db.collection('users').doc(user._id).update({ data: { familyId } });

  await writeEvent(familyId, 'member_joined', OPENID, { nickName: user.nickName || '新成员' });

  return { familyId, joined: true };
};

exports.updateName = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { familyId, name } = payload;
  if (!name || !name.trim()) throw { code: 5000, message: '名称不可为空' };
  if (name.length > 20) throw { code: 5000, message: '家庭名称不超过20字' };

  const familyRes = await db.collection('families').doc(familyId).get();
  if (!familyRes.data || familyRes.data.status === 'dissolved') throw { code: 4004, message: '家庭不存在' };
  if (familyRes.data.creatorOpenid !== OPENID) throw { code: 4001, message: '仅创建者可修改名称' };

  await db.collection('families').doc(familyId).update({ data: { name: name.trim(), updatedAt: Date.now() } });
  return { name: name.trim() };
};

exports.leave = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { familyId } = payload;

  const familyRes = await db.collection('families').doc(familyId).get();
  if (!familyRes.data) throw { code: 4004, message: '家庭不存在' };
  if (familyRes.data.creatorOpenid === OPENID) throw { code: 4013, message: '创建者不可退出家庭，如需离开请解散家庭' };

  await db.collection('users').where({ openid: OPENID }).update({ data: { familyId: null } });
  await db.collection('members').where({ familyId, openid: OPENID }).remove();

  return { success: true };
};

exports.kickMember = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { familyId, targetOpenid } = payload;
  if (!targetOpenid) throw { code: 5000, message: '缺少 targetOpenid' };

  const familyRes = await db.collection('families').doc(familyId).get();
  if (!familyRes.data || familyRes.data.status === 'dissolved') throw { code: 4004, message: '家庭不存在' };
  if (familyRes.data.creatorOpenid !== OPENID) throw { code: 4001, message: '仅创建者可操作' };
  if (targetOpenid === OPENID) throw { code: 5000, message: '不能踢出自己' };

  const memberRes = await db.collection('members').where({ familyId, openid: targetOpenid }).get();
  if (memberRes.data.length === 0) throw { code: 4004, message: '该用户不是家庭成员' };

  const familyCreatedAt = familyRes.data.createdAt;
  const now = Date.now();

  // 全量加载 bills 和 settlements
  const { fetchAllBills } = require('./ledger');
  const allBills = await fetchAllBills(db, { familyId });
  const allSettlements = await fetchAllBills(db, {
    collection: 'settlements',
    query: { familyId }
  });

  // 收集所有币种
  const currencies = new Set();
  for (const b of allBills) {
    if (b.currency) currencies.add(b.currency);
  }

  const { getPeriodBoundary, getSubPeriods, getPeriodLevel } = require('../utils/time');
  const pendingCurrencies = [];

  for (const currency of currencies) {
    const currencyBills = allBills.filter(b => b.currency === currency);
    const currencySettlements = allSettlements.filter(s => s.currency === currency);

    function calcBalance(bills, settlements, openid) {
      let balance = 0;
      for (const b of bills) {
        const I = b.type === 'expense' ? 1 : -1;
        const isRecorder = b.recorderOpenid === openid;
        const isParticipant = b.participants.find(p => p.openid === openid);

        if (isParticipant) {
          balance -= isParticipant.share * I;
        }
        if (isRecorder) {
          const recorderShare = b.participants.find(p => p.openid === openid);
          if (recorderShare) {
            balance += I * (b.amount - recorderShare.share);
          } else {
            balance += I * b.amount;
          }
        }
      }
      for (const s of settlements) {
        for (const t of s.transfers) {
          if (t.fromOpenid === openid) balance += t.amount;
          if (t.toOpenid === openid) balance -= t.amount;
        }
      }
      return balance;
    }

    function findPendingPeriods(periodType, periodStart, periodEnd) {
      const results = [];
      if (periodEnd >= now) {
        const subs = getSubPeriods(periodType, periodStart, periodEnd);
        for (const sub of subs) {
          results.push(...findPendingPeriods(sub.type, sub.start, sub.end));
        }
        return results;
      }

      const balance = calcBalance(currencyBills, currencySettlements.filter(s =>
        s.settlingPeriodStart >= periodStart && s.settlingPeriodEnd <= periodEnd
      ), targetOpenid);

      if (balance === 0) return [];

      const currentLevel = getPeriodLevel(periodType);
      const hasAncestorSettlement = currencySettlements.some(s =>
        s.settlingPeriodStart <= periodStart &&
        s.settlingPeriodEnd >= periodEnd &&
        s.settlingPeriodLevel > currentLevel
      );
      if (hasAncestorSettlement) return [];

      return [{ periodType, periodStart, periodEnd }];
    }

    const firstYear = new Date(familyCreatedAt).getFullYear();
    const currentYear = new Date().getFullYear();
    const periods = [];

    for (let y = firstYear; y <= currentYear; y++) {
      const yearDate = new Date(y + '-06-01T00:00:00+08:00');
      const yearBounds = getPeriodBoundary('year', yearDate);
      const yearPeriods = findPendingPeriods('year', yearBounds.start, Math.min(yearBounds.end, now));
      periods.push(...yearPeriods);
    }

    // 检查整体净余额是否非零
    const overallBalance = calcBalance(currencyBills, currencySettlements.filter(s =>
      s.settlingPeriodStart >= new Date(familyCreatedAt).getTime() &&
      s.settlingPeriodEnd <= now
    ), targetOpenid);

    if (periods.length > 0 || overallBalance !== 0) {
      pendingCurrencies.push({ currency, pendingPeriods: periods.length > 0 ? periods : [] });
    }
  }

  if (pendingCurrencies.length > 0) {
    const err = new Error('该成员有未结清余额，需先完成结账');
    err.code = 4015;
    err.data = { pendingCurrencies };
    throw err;
  }

  await db.collection('members').where({ familyId, openid: targetOpenid }).remove();
  await db.collection('users').where({ openid: targetOpenid }).update({ data: { familyId: null } });
  await writeEvent(familyId, 'member_kicked', OPENID, { targetOpenid });

  return { success: true };
};

exports.dissolve = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  const { familyId } = payload;

  const familyRes = await db.collection('families').doc(familyId).get();
  if (!familyRes.data) throw { code: 4004, message: '家庭不存在' };
  if (familyRes.data.creatorOpenid !== OPENID) throw { code: 4001, message: '仅创建者可解散家庭' };

  // Phase 1: 标记 dissolved + 批量清空成员 familyId
  await db.collection('families').doc(familyId).update({ data: { status: 'dissolved', updatedAt: Date.now() } });

  const membersRes = await db.collection('members').where({ familyId }).get();
  const updates = membersRes.data.map(m =>
    db.collection('users').where({ openid: m.openid }).update({ data: { familyId: null } })
  );
  await Promise.all(updates);

  // Phase 2: 后台清理
  await db.collection('bills').where({ familyId }).remove();
  await db.collection('settlements').where({ familyId }).remove();
  await db.collection('categories').where({ familyId }).remove();
  await db.collection('events').where({ familyId }).remove();
  await db.collection('members').where({ familyId }).remove();
  await db.collection('families').doc(familyId).remove();

  return { success: true };
};

exports.getInfo = async (payload) => {
  const { familyId } = payload;
  if (!familyId) throw { code: 5000, message: '缺少 familyId' };

  const familyRes = await db.collection('families').doc(familyId).get();
  if (!familyRes.data) throw { code: 4004, message: '家庭不存在' };

  const membersRes = await db.collection('members').where({ familyId }).get();

  return {
    family: {
      _id: familyRes.data._id,
      name: familyRes.data.name,
      creatorOpenid: familyRes.data.creatorOpenid,
      status: familyRes.data.status,
      createdAt: familyRes.data.createdAt
    },
    members: membersRes.data.map(m => ({
      openid: m.openid,
      nickName: m.nickName,
      avatarUrl: m.avatarUrl,
      joinedAt: m.joinedAt
    }))
  };
};
