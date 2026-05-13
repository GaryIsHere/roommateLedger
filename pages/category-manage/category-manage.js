const { call } = require('../../utils/cloud');

Page({
  data: {
    categories: [], addVisible: false, newName: '', creating: false
  },

  onShow() { this.loadCategories(); },

  async loadCategories() {
    try {
      const data = await call('category.list', { familyId: getApp().globalData.familyId });
      const cats = data.categories.filter(c => !c.disabled);
      this.setData({ categories: cats });
    } catch (e) { /* ignore */ }
  },

  showAdd() { this.setData({ addVisible: true, newName: '' }); },
  hideAdd() { this.setData({ addVisible: false }); },
  onNameInput(e) { this.setData({ newName: e.detail.value }); },

  async createCategory() {
    const name = this.data.newName.trim();
    if (!name) return;
    this.setData({ creating: true });
    try {
      await call('category.create', { familyId: getApp().globalData.familyId, name });
      this.setData({ addVisible: false });
      this.loadCategories();
    } catch (e) {
      wx.showToast({ title: e.message, icon: 'none' });
    }
    this.setData({ creating: false });
  },

  async deleteCat(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    try {
      await call('category.delete', { categoryId: id });
      wx.showToast({ title: '已删除', icon: 'success' });
      this.loadCategories();
    } catch (e) {
      if (e.code === 4014) {
        await call('category.disable', { categoryId: id });
        wx.showToast({ title: name + ' 有账单引用，已禁用', icon: 'none' });
        this.loadCategories();
      } else {
        wx.showToast({ title: e.message, icon: 'none' });
      }
    }
  }
});
