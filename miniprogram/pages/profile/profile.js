// pages/profile/profile.js
const app = getApp()

Page({
  data: {
    userInfo: {},
    joinDays: 1,
    totalPoints: 0,
    streakDays: 0,
    totalCompleted: 0,
    subscribeCount: 0
  },

  onLoad() {
    this.loadUserInfo()
  },

  onShow() {
    this.loadUserInfo()
  },

  // 下拉刷新
  async onPullDownRefresh() {
    await this.loadUserInfo()
    wx.stopPullDownRefresh()
  },

  async loadUserInfo() {
    // 先从全局变量读
    const userInfo = app.globalData.userInfo
    if (userInfo) {
      this.setData({
        userInfo: userInfo,
        totalPoints: userInfo.totalPoints || 0,
        streakDays: userInfo.streakDays || 0,
        totalCompleted: userInfo.totalCompleted || 0
      })
    }

    // 再从云端拉最新数据，保证积分是最新的
    try {
      const res = await wx.cloud.callFunction({ name: 'login', data: { action: 'getUserInfo' } })
      if (res.result && res.result.success) {
        const info = res.result.userInfo || {}
        app.globalData.userInfo = info
        // 完整徽章列表（和后端判定规则对齐）
        const allBadges = [
          { name: '初来乍到', icon: '🥉', desc: '完成第一个任务' },
          { name: '坚持不懈', icon: '🔥', desc: '连续打卡7天' },
          { name: '任务新手', icon: '🚶', desc: '累计完成20个任务' },
          { name: '护眼达人', icon: '👀', desc: '累计完成10次远眺' },
          { name: '补水小能手', icon: '💧', desc: '累计喝水10次' },
          { name: '拉伸达人', icon: '🦴', desc: '累计完成10次拉伸' },
          { name: '全勤打卡', icon: '🏆', desc: '当日任务全完成' },
          { name: '一周全勤', icon: '⭐', desc: '连续7天全勤' }
        ]
        const unlockedNames = (info.badges || []).map(b => b.name)
        const lockedBadges = allBadges.filter(b => !unlockedNames.includes(b.name))
        this.setData({
          userInfo: info,
          totalPoints: info.totalPoints || 0,
          streakDays: info.streakDays || 0,
          totalCompleted: info.totalCompleted || 0,
          joinDays: info.joinDays || 1,
          subscribeCount: info.subscribeCount || 0,
          lockedBadges: lockedBadges
        })
      }
    } catch (err) {
      console.error('拉取用户信息失败', err)
    }
  },

  // 选择头像
  async onChooseAvatar(e) {
    const avatarUrl = e.detail.avatarUrl
    wx.showLoading({ title: '上传中...' })
    try {
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath: `avatars/${app.globalData.openid}.png`,
        filePath: avatarUrl
      })
      await this.updateUserInfo({ avatarUrl: uploadRes.fileID })
      wx.hideLoading()
      wx.showToast({ title: '头像已更新', icon: 'success' })
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '头像更新失败', icon: 'none' })
    }
  },

  // 昵称输入完成
  async onNicknameChange(e) {
    const nickName = e.detail.value.trim()
    if (nickName) {
      await this.updateUserInfo({ nickName })
    }
  },

  // 更新用户信息到数据库
  async updateUserInfo(data) {
    try {
      await wx.cloud.callFunction({
        name: 'login',
        data: {
          action: 'updateProfile',
          ...data
        }
      })
      Object.assign(app.globalData.userInfo, data)
      this.setData({
        userInfo: app.globalData.userInfo
      })
    } catch (err) {
      console.error('更新用户信息失败', err)
    }
  },

  // 订阅消息按钮点击，第一时间直接调用
  onSubscribeTap() {
    const tmplId = 'reGWyLC4ret-XCkEXlcr0k0JRYvglJo7AxEstwA1zqI'
    wx.requestSubscribeMessage({
      tmplIds: [tmplId],
      success: async (res) => {
        if (res[tmplId] === 'accept') {
          await wx.cloud.callFunction({
            name: 'login',
            data: { action: 'addSubscribeCount' }
          })
          this.loadUserInfo()
          wx.showToast({ title: '授权成功，已攒1条提醒额度', icon: 'success' })
        } else {
          wx.showToast({ title: '你拒绝了授权，将收不到提醒通知', icon: 'none' })
        }
      },
      fail: (err) => {
        wx.showToast({ title: '授权失败', icon: 'none' })
      }
    })
  },

  // 跳转到我的健康数据
  goHealthHistory() {
    wx.navigateTo({ url: '/pages/health-history/health-history' })
  },

  // 跳转到关于我们
  goAbout() {
    wx.navigateTo({ url: '/pages/about/about' })
  },

  // 跳转到身体数据设置页
  goBodyData() {
    wx.navigateTo({ url: '/pages/body-data/body-data' })
  },

  // 跳转到帮助反馈
  goFeedback() {
    wx.navigateTo({ url: '/pages/feedback/feedback' })
  },

  // 跳转到自己的主页
  async goMyProfile() {
    const res = await wx.cloud.callFunction({
      name: 'login',
      data: { action: 'getOpenid' }
    })
    const myOpenid = res.result.openid
    wx.navigateTo({
      url: `/pages/user-profile/user-profile?openid=${myOpenid}`
    })
  },

  onSettingTap(e) {
    const type = e.currentTarget.dataset.type
    switch (type) {
      case 'remind':
        wx.navigateTo({
          url: '/pages/remind-setting/remind-setting'
        })
        break
      case 'about':
        wx.showModal({
          title: '关于工位健康',
          content: '工位健康 DeskPulse v0.1.0\n帮助上班族改善久坐、喝水不足等健康问题',
          showCancel: false
        })
        break
    }
  }
})
