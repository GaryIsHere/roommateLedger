const cloudUtils = require('./utils/cloud');

const CURRENCY_SYMBOLS = {
  CNY: '¥', USD: '$', EUR: '€', JPY: '¥', GBP: '£', HKD: 'HK$', KRW: '₩'
};

App({
  globalData: {
    userInfo: null,
    familyId: null,
    familyInfo: null,
    categories: [],
    watchReady: false
  },

  _watcher: null,
  _watchRetryCount: 0,
  _debounceTimer: null,

  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return;
    }
    wx.cloud.init({ env: 'cloud1-d5gb9sg253631fd03', traceUser: true });

    wx.onNetworkStatusChange(res => {
      if (!res.isConnected) {
        wx.showToast({ title: '当前离线，数据将在联网后同步', icon: 'none', duration: 3000 });
      }
    });

    this._readyPromise = new Promise(resolve => { this._readyResolve = resolve; });
    this.initUser();
  },

  waitForReady() {
    return this._readyPromise;
  },

  async initUser() {
    try {
      const data = await cloudUtils.call('user.init');
      this.globalData.userInfo = { openid: data.openid, nickName: data.nickName, avatarUrl: data.avatarUrl };
      this.globalData.familyId = data.familyId;

      if (data.familyId) {
        await this.loadFamilyData();
        this.checkKnownMembers();
        this.startWatch();
      }
    } catch (e) {
      console.error('user.init failed:', e);
    } finally {
      this._readyResolve();
    }
  },

  async loadFamilyData() {
    try {
      const data = await cloudUtils.call('family.getInfo', { familyId: this.globalData.familyId });
      this.globalData.familyInfo = data;
    } catch (e) { /* ignore */ }
  },

  // --- knownMembers 积压通知 ---
  checkKnownMembers() {
    const stored = wx.getStorageSync('knownMembers');
    const current = (this.globalData.familyInfo && this.globalData.familyInfo.members)
      ? this.globalData.familyInfo.members.map(m => m.openid)
      : [];

    if (!stored || stored.length === 0) {
      wx.setStorageSync('knownMembers', current);
      return;
    }

    const newMembers = current.filter(openid => !stored.includes(openid));
    if (newMembers.length > 0) {
      const members = this.globalData.familyInfo.members;
      newMembers.forEach((openid, i) => {
        const m = members.find(m => m.openid === openid);
        const name = m ? m.nickName : '新成员';
        setTimeout(() => {
          wx.showToast({ title: name + ' 加入了家庭', icon: 'none', duration: 1500 });
        }, i * 1500);
      });
    }
    wx.setStorageSync('knownMembers', current);
  },

  updateKnownMembers() {
    const members = this.globalData.familyInfo ? this.globalData.familyInfo.members : [];
    wx.setStorageSync('knownMembers', members.map(m => m.openid));
  },

  // --- db.watch ---
  startWatch() {
    this.stopWatch();
    const db = wx.cloud.database();
    const watcher = db.collection('events')
      .where({ familyId: this.globalData.familyId })
      .watch({
        onChange: snapshot => {
          const newEvents = snapshot.docChanges.filter(c => c.dataType === 'add');
          newEvents.forEach(change => {
            const doc = change.doc;
            this.handleWatchEvent(doc);
          });
        },
        onError: err => {
          console.error('watch error:', err);
          this.retryWatch();
        }
      });
    this._watcher = watcher;
    this._watchRetryCount = 0;
    this.globalData.watchReady = true;
  },

  stopWatch() {
    if (this._watcher) {
      try { this._watcher.close(); } catch (e) { /* ignore */ }
      this._watcher = null;
    }
  },

  retryWatch() {
    if (this._watchRetryCount >= 3) {
      wx.showToast({ title: '实时同步已断开，下拉刷新', icon: 'none', duration: 2000 });
      return;
    }
    this._watchRetryCount++;
    setTimeout(() => { this.startWatch(); }, 2000 * this._watchRetryCount);
  },

  handleWatchEvent(doc) {
    const { type, senderOpenid, payload } = doc;

    switch (type) {
      case 'bill_created':
        if (senderOpenid === this.globalData.userInfo.openid) break;
        this.showBillCreatedToast(doc.payload);
        this.debouncedRefreshLedger();
        break;

      case 'bill_updated':
      case 'bill_deleted':
      case 'settlement_created':
      case 'settlement_updated':
      case 'settlement_deleted':
        this.debouncedRefreshLedger();
        break;

      case 'member_joined':
        this.loadFamilyData().then(() => {
          this.updateKnownMembers();
          wx.showToast({ title: (payload.nickName || '新成员') + ' 加入了家庭', icon: 'none' });
        });
        break;

      case 'member_kicked':
        if (payload.targetOpenid === this.globalData.userInfo.openid) {
          this.handleSelfKicked();
        } else {
          this.loadFamilyData().then(() => this.updateKnownMembers());
        }
        break;
    }
  },

  debouncedRefreshLedger() {
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => {
      const pages = getCurrentPages();
      const ledgerPage = pages.find(p => p.route === 'pages/ledger/ledger');
      if (ledgerPage && ledgerPage.loadData) ledgerPage.loadData();
    }, 1500);
  },

  showBillCreatedToast(payload) {
    const { recorderNickName, amount, currency, categoryName, type } = payload;
    const symbol = CURRENCY_SYMBOLS[currency] || currency || '';
    const yuan = (amount / 100).toFixed(2);
    const typeLabel = type === 'income' ? '收入' : '支出';
    wx.showToast({
      title: `${recorderNickName}记了一笔账：${typeLabel}${symbol}${yuan}，${categoryName}`,
      icon: 'none',
      duration: 2000
    });
  },

  handleSelfKicked() {
    this.globalData.familyId = null;
    this.globalData.familyInfo = null;
    this.globalData.watchReady = false;
    this.stopWatch();
    wx.removeStorageSync('knownMembers');
    wx.showToast({ title: '你已被移出家庭', icon: 'none', duration: 2000 });
    setTimeout(() => {
      wx.reLaunch({ url: '/pages/family-setup/family-setup' });
    }, 1200);
  }
});
