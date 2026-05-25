const { call } = require('../../utils/cloud');

Page({
  data: {
    categories: [], addVisible: false, newName: '', creating: false,
    dragIndex: -1, originIndex: -1, dragStartY: 0, rowHeight: 0,
    deleteConfirmVisible: false, deleteCatId: '', deleteCatName: ''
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

  onHandleStart(e) {
    const index = e.currentTarget.dataset.index;
    const query = wx.createSelectorQuery();
    query.select('.cat-row').boundingClientRect();
    query.exec(res => {
      if (res[0]) {
        this.setData({
          dragIndex: index,
          originIndex: index,
          dragStartY: e.touches[0].clientY,
          rowHeight: res[0].height
        });
      }
    });
  },

  onHandleMove(e) {
    if (this.data.dragIndex < 0) return;
    const distance = e.touches[0].clientY - this.data.dragStartY;
    const offset = Math.round(distance / this.data.rowHeight);
    const target = Math.max(0, Math.min(this.data.categories.length - 1, this.data.originIndex + offset));
    if (target !== this.data.dragIndex) {
      const cats = [...this.data.categories];
      const [item] = cats.splice(this.data.dragIndex, 1);
      cats.splice(target, 0, item);
      this.setData({ categories: cats, dragIndex: target });
    }
  },

  onHandleEnd() {
    const idx = this.data.dragIndex;
    this.setData({ dragIndex: -1, originIndex: -1 });
    if (idx < 0) return;
    const items = this.data.categories.map((cat, i) => ({ id: cat._id, order: i }));
    call('category.reorder', { items }).catch(() => {});
  },

  confirmDeleteCat(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    this.setData({ deleteConfirmVisible: true, deleteCatId: id, deleteCatName: name });
  },

  hideDeleteConfirm() { this.setData({ deleteConfirmVisible: false }); },

  async deleteCat() {
    const { deleteCatId: id, deleteCatName: name } = this.data;
    this.hideDeleteConfirm();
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
