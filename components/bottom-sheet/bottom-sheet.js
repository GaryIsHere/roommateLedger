Component({
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    height: { type: String, value: 'auto' },
    scrollable: { type: Boolean, value: true }
  },

  methods: {
    onClose() {
      this.triggerEvent('close');
    },

    preventMove() {
      // 阻止滚动穿透
    }
  }
});
