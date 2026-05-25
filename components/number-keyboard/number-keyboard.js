Component({
  properties: {
    show: { type: Boolean, value: false },
    value: { type: String, value: '' },
    submitLabel: { type: String, value: '' }
  },

  data: {
    currentValue: ''
  },

  observers: {
    'value'(val) { this.setData({ currentValue: val || '' }); }
  },

  methods: {
    onKey(e) {
      const key = e.currentTarget.dataset.key;
      let val = this.data.currentValue;

      if (key === '.') {
        if (val.includes('.')) return;
        if (val === '') val = '0';
        val += '.';
      } else {
        // 数字键
        const parts = val.split('.');
        if (parts[0].length >= 8) return; // 最多 8 位整数
        if (parts.length === 2 && parts[1].length >= 2) return; // 最多 2 位小数
        if (val === '0' && key !== '.') val = key;
        else val += key;
      }

      this.setData({ currentValue: val });
      this.triggerEvent('change', { value: val });
    },

    onDelete() {
      let val = this.data.currentValue;
      if (val.length === 0) return;
      val = val.slice(0, -1);
      this.setData({ currentValue: val });
      this.triggerEvent('change', { value: val });
    },

    onClose() {
      this.triggerEvent('close');
    },

    onOverlayTap() {
      this.triggerEvent('close');
    },

    onSubmit() {
      if (this.properties.submitLabel) {
        this.triggerEvent('submit');
      } else {
        this.triggerEvent('close');
      }
    },

    preventMove() {},

    reset() {
      this.setData({ currentValue: '' });
    }
  }
});
