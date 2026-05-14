const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.init = async (payload, context) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) throw { code: 5000, message: '无法获取用户身份' };

  const userRes = await db.collection('users').where({ openid: OPENID }).limit(1).get();

  if (userRes.data.length === 0) {
    const newUser = {
      openid: OPENID,
      nickName: '',
      avatarUrl: '',
      familyId: null,
      createdAt: Date.now()
    };
    await db.collection('users').add({ data: newUser });
    return { openid: OPENID, nickName: '', avatarUrl: '', familyId: null, isNew: true };
  }

  const user = userRes.data[0];

  if (user.familyId) {
    try {
      const familyRes = await db.collection('families').doc(user.familyId).get();
      if (!familyRes.data || familyRes.data.status === 'dissolved') {
        await db.collection('users').doc(user._id).update({ data: { familyId: null } });
        return { openid: user.openid, nickName: user.nickName, avatarUrl: user.avatarUrl, familyId: null };
      }
    } catch (e) {
      await db.collection('users').doc(user._id).update({ data: { familyId: null } });
      return { openid: user.openid, nickName: user.nickName, avatarUrl: user.avatarUrl, familyId: null };
    }
  }

  // 更新昵称和头像（如果有传入）
  if (payload.nickName || payload.avatarUrl) {
    const updates = {};
    if (payload.nickName) updates.nickName = payload.nickName;
    if (payload.avatarUrl) updates.avatarUrl = payload.avatarUrl;
    await db.collection('users').doc(user._id).update({ data: updates });
    if (payload.nickName) user.nickName = payload.nickName;
    if (payload.avatarUrl) user.avatarUrl = payload.avatarUrl;

    // 同步更新 members 表中的冗余昵称/头像
    if (user.familyId) {
      await db.collection('members').where({ familyId: user.familyId, openid: OPENID }).update({ data: updates });
    }
  }

  return {
    openid: user.openid,
    nickName: user.nickName,
    avatarUrl: user.avatarUrl,
    familyId: user.familyId || null
  };
};
