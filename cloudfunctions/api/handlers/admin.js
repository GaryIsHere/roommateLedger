const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.initDB = async () => {
  const results = [];
  const collections = ['users', 'families', 'members', 'bills', 'settlements', 'categories', 'events'];

  for (const name of collections) {
    try {
      await db.createCollection(name);
      results.push({ collection: name, status: 'created' });
    } catch (e) {
      if (e.errCode === -502005) {
        results.push({ collection: name, status: 'exists' });
      } else {
        results.push({ collection: name, status: 'error', message: e.message });
      }
    }
  }

  // 创建 categories 的唯一索引 (familyId, name)
  try {
    await db.collection('categories').createIndex({
      keys: { familyId: 1, name: 1 },
      unique: true,
      name: 'idx_family_name'
    });
    results.push({ index: 'categories.idx_family_name', status: 'created' });
  } catch (e) {
    results.push({ index: 'categories.idx_family_name', status: 'error', message: e.message });
  }

  // members 唯一索引 (familyId, openid)
  try {
    await db.collection('members').createIndex({
      keys: { familyId: 1, openid: 1 },
      unique: true,
      name: 'idx_family_openid'
    });
    results.push({ index: 'members.idx_family_openid', status: 'created' });
  } catch (e) {
    results.push({ index: 'members.idx_family_openid', status: 'error', message: e.message });
  }

  // bills 复合索引 (familyId, currency, recordedAt)
  try {
    await db.collection('bills').createIndex({
      keys: { familyId: 1, currency: 1, recordedAt: 1 },
      name: 'idx_family_currency_time'
    });
    results.push({ index: 'bills.idx_family_currency_time', status: 'created' });
  } catch (e) {
    results.push({ index: 'bills.idx_family_currency_time', status: 'error', message: e.message });
  }

  // settlements 复合索引 (familyId, currency, settlingPeriodStart, settlingPeriodEnd)
  try {
    await db.collection('settlements').createIndex({
      keys: { familyId: 1, currency: 1, settlingPeriodStart: 1, settlingPeriodEnd: 1 },
      name: 'idx_family_currency_period'
    });
    results.push({ index: 'settlements.idx_family_currency_period', status: 'created' });
  } catch (e) {
    results.push({ index: 'settlements.idx_family_currency_period', status: 'error', message: e.message });
  }

  // events 索引 (familyId, expireAt)
  try {
    await db.collection('events').createIndex({
      keys: { familyId: 1, expireAt: 1 },
      name: 'idx_family_expire'
    });
    results.push({ index: 'events.idx_family_expire', status: 'created' });
  } catch (e) {
    results.push({ index: 'events.idx_family_expire', status: 'error', message: e.message });
  }

  return { results };
};
