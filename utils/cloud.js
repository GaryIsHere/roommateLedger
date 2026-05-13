const app = getApp();

async function call(action, payload = {}) {
  try {
    const res = await wx.cloud.callFunction({
      name: 'api',
      data: { action, payload }
    });
    if (res.result.code !== 0) {
      const err = new Error(res.result.message || '请求失败');
      err.code = res.result.code;
      throw err;
    }
    return res.result.data;
  } catch (e) {
    wx.showToast({ title: e.message || '网络异常', icon: 'none', duration: 2000 });
    throw e;
  }
}

module.exports = { call };
