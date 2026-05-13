async function assertMember(db, familyId, openid) {
  if (!familyId) {
    const err = new Error('非家庭成员');
    err.code = 4001;
    throw err;
  }
  const res = await db.collection('members').where({ familyId, openid }).limit(1).get();
  if (res.data.length === 0) {
    const err = new Error('非家庭成员');
    err.code = 4001;
    throw err;
  }
}

function assertCreator(family, openid) {
  if (family.creatorOpenid !== openid) {
    const err = new Error('仅创建者可操作');
    err.code = 4001;
    throw err;
  }
}

function assertRecorderOrCreator(doc, callerOpenid, creatorOpenid) {
  if (doc.recorderOpenid !== callerOpenid && creatorOpenid !== callerOpenid) {
    const err = new Error('仅记账人或创建者可操作');
    err.code = 4001;
    throw err;
  }
}

function assertFamilyActive(family) {
  if (family.status === 'dissolved') {
    const err = new Error('家庭已解散');
    err.code = 4004;
    throw err;
  }
}

module.exports = { assertMember, assertCreator, assertRecorderOrCreator, assertFamilyActive };
