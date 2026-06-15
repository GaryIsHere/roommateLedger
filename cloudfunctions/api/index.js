const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const handlers = {
  'user.init':           require('./handlers/user').init,
  'family.create':       require('./handlers/family').create,
  'family.getByFamilyId': require('./handlers/family').getByFamilyId,
  'family.join':         require('./handlers/family').join,
  'family.updateName':   require('./handlers/family').updateName,
  'family.leave':        require('./handlers/family').leave,
  'family.kickMember':   require('./handlers/family').kickMember,
  'family.dissolve':     require('./handlers/family').dissolve,
  'family.getInfo':      require('./handlers/family').getInfo,
  'bill.create':         require('./handlers/bill').create,
  'bill.get':            require('./handlers/bill').get,
  'bill.update':         require('./handlers/bill').update,
  'bill.delete':         require('./handlers/bill').delete,
  'bill.list':           require('./handlers/bill').list,
  'bill.canEditParticipants': require('./handlers/bill').canEditParticipants,
  'bill.createFromAI':       require('./handlers/bill').createFromAI,
  'settlement.create':   require('./handlers/settlement').create,
  'settlement.get':      require('./handlers/settlement').get,
  'settlement.update':   require('./handlers/settlement').update,
  'settlement.delete':   require('./handlers/settlement').delete,
  'settlement.list':     require('./handlers/settlement').list,
  'admin.initDB':        require('./handlers/admin').initDB,
  'category.list':       require('./handlers/category').list,
  'category.create':     require('./handlers/category').create,
  'category.reorder':    require('./handlers/category').reorder,
  'category.disable':    require('./handlers/category').disable,
  'category.delete':     require('./handlers/category').delete,
  'ledger.summary':      require('./handlers/ledger').summary
};

exports.main = async (event, context) => {
  const { action, payload = {} } = event;
  const handler = handlers[action];
  if (!handler) return { code: 4040, message: '未知 action: ' + action };
  try {
    const data = await handler(payload, context);
    return { code: 0, data };
  } catch (e) {
    return { code: e.code || 5000, message: e.message || '服务端错误' };
  }
};
