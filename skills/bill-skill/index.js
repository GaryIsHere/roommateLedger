wx.cloud.init({ env: 'cloud1-d5gb9sg253631fd03' });

const createBill = require('./apis/createBill');

const skill = wx.modelContext.createSkill('skills/bill-skill');
skill.registerAPI('createBill', createBill);
