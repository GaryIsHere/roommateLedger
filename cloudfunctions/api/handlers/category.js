const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

exports.list = async (payload) => {
  const { familyId } = payload;
  const res = await db.collection('categories')
    .where({ familyId })
    .orderBy('order', 'asc')
    .get();
  return { categories: res.data };
};

exports.create = async (payload, context) => {
  const { familyId, name } = payload;
  if (!name || !name.trim()) throw { code: 5000, message: '分类名称不可为空' };
  if (name.trim().length > 10) throw { code: 5000, message: '分类名称不超过10字' };

  const trimmedName = name.trim();

  // 查同名已禁用分类
  const existRes = await db.collection('categories')
    .where({ familyId, name: trimmedName, disabled: true })
    .limit(1)
    .get();

  if (existRes.data.length > 0) {
    // 启用已禁用分类，计算最大 order（仅启用分类）
    const maxRes = await db.collection('categories')
      .where({ familyId, disabled: false })
      .orderBy('order', 'desc')
      .limit(1)
      .get();
    const newOrder = maxRes.data.length > 0 ? maxRes.data[0].order + 1 : 0;
    await db.collection('categories').doc(existRes.data[0]._id).update({
      data: { disabled: false, order: newOrder }
    });
    return { categoryId: existRes.data[0]._id, name: trimmedName, reEnabled: true };
  }

  // 计算新建分类的 order
  const maxRes = await db.collection('categories')
    .where({ familyId, disabled: false })
    .orderBy('order', 'desc')
    .limit(1)
    .get();
  const order = maxRes.data.length > 0 ? maxRes.data[0].order + 1 : 0;

  const res = await db.collection('categories').add({
    data: { familyId, name: trimmedName, order, disabled: false, createdAt: Date.now() }
  });

  return { categoryId: res._id, name: trimmedName, order };
};

exports.reorder = async (payload) => {
  const { items } = payload; // [{ id, order }]
  if (!items || items.length === 0) throw { code: 5000, message: '缺少排序项' };

  const ops = items.map(item =>
    db.collection('categories').doc(item.id).update({ data: { order: item.order } })
  );
  await Promise.all(ops);
  return { success: true };
};

exports.disable = async (payload) => {
  const { categoryId } = payload;
  await db.collection('categories').doc(categoryId).update({ data: { disabled: true } });
  return { categoryId, disabled: true };
};

exports.delete = async (payload) => {
  const { categoryId } = payload;

  const catRes = await db.collection('categories').doc(categoryId).get();
  if (!catRes.data) throw { code: 4004, message: '分类不存在' };

  const billRes = await db.collection('bills')
    .where({ categoryId })
    .limit(1)
    .count();
  if (billRes.total > 0) {
    throw { code: 4014, message: '该分类下有账单，不可删除' };
  }

  await db.collection('categories').doc(categoryId).remove();
  return { categoryId };
};
