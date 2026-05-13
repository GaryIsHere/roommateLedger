const { call } = require('../../utils/cloud');

Page({
  data: {
    showCreate: false,
    name: '',
    creating: false
  },

  showCreateForm() { this.setData({ showCreate: true, name: '' }); },
  cancelCreate() { this.setData({ showCreate: false }); },

  onNameInput(e) { this.setData({ name: e.detail.value }); },

  async create() {
    const name = this.data.name.trim();
    if (!name) { wx.showToast({ title: '请输入家庭名称', icon: 'none' }); return; }

    this.setData({ creating: true });
    try {
      const data = await call('family.create', { name });
      getApp().globalData.familyId = data.familyId;
      wx.showToast({ title: '家安好了！', icon: 'success' });
      setTimeout(() => wx.switchTab({ url: '/pages/record/record' }), 600);
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ creating: false });
  }
});
