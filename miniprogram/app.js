// app.js
App({
  globalData: {
    userInfo: null,
    openid: null,
    today: '',
    cloudEnv: 'new-water-d3gtgbm4e31b04bd3',
    // 预加载的缓存数据，用户点进页面直接用，不用等网络请求
    cachedGroupList: null,
    cachedFriendList: null,
    // 聊天消息缓存，从本地Storage读，重新编译也不会丢
    chatCache: wx.getStorageSync('chatCache') || {}
  },

  // 简单事件总线
  eventMap: {},
  on(event, callback) {
    if (!this.eventMap[event]) this.eventMap[event] = []
    this.eventMap[event].push(callback)
  },
  emit(event, data) {
    if (this.eventMap[event]) {
      this.eventMap[event].forEach(cb => cb(data))
    }
  },

  onLaunch() {
    // 初始化云开发
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力')
    } else {
      wx.cloud.init({
        env: this.globalData.cloudEnv,
        traceUser: true
      })
    }

    // 获取今天日期
    const today = this.getTodayString()
    this.globalData.today = today

    // 检查登录状态
    this.checkLogin()
  },

  // 获取今天日期字符串 YYYY-MM-DD
  getTodayString() {
    const d = new Date()
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  },

  // 后台预加载常用数据
  async preloadCommonData() {
    try {
      // 预加载群组列表
      const groupRes = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getMyGroups' }
      })
      if (groupRes.result.success) {
        this.globalData.cachedGroupList = groupRes.result.data.groups || []
      }
      // 预加载好友列表
      const friendRes = await wx.cloud.callFunction({
        name: 'login',
        data: { action: 'getMyFriends' }
      })
      if (friendRes.result.success) {
        this.globalData.cachedFriendList = friendRes.result.data || []
      }
    } catch (err) {
      // 预加载失败不影响页面正常流程，页面会重新拉
    }
  },

  // 立刻刷新一次未读角标，只有未读数真的变化的时候才更新，避免每2秒重绘tabBar导致图标闪
  async refreshUnreadBadge() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'login',
        data: { action: 'getTotalUnread' }
      })
      const totalUnread = res.result.totalUnread || 0
      // 和上次未读数一样，什么都不做，不重绘tabBar，不闪
      if (totalUnread === this.lastUnread) return
      this.lastUnread = totalUnread
      if (totalUnread > 0) {
        wx.setTabBarBadge({
          index: 1,
          text: totalUnread > 99 ? '99+' : String(totalUnread)
        })
      } else {
        wx.removeTabBarBadge({ index: 1 })
      }
    } catch (err) {}
  },

  // 定时轮询未读消息数，更新tabBar角标
  startUnreadPolling() {
    this.lastUnread = -1 // 记录上次的未读数，只在变化时才更新，避免重复调用导致闪烁
    setInterval(() => {
      this.refreshUnreadBadge()
    }, 2000)
  },

  // 检查登录，获取openid和用户信息
  async checkLogin() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'login'
      })
      this.globalData.openid = res.result.openid
      this.globalData.userInfo = res.result.userInfo
      console.log('登录成功，openid:', res.result.openid)
      // 后台悄悄预加载群组和好友列表，用户点进去直接用，没有加载延迟
      this.preloadCommonData()
      // 通知页面登录完成
      if (this.loginReadyCallback) {
        this.loginReadyCallback(res.result)
      }
    } catch (err) {
      console.error('登录失败', err)
    }
  }
})
