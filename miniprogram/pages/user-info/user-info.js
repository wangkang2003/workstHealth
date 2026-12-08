// pages/user-info/user-info.js
const app = getApp()

Page({
  data: {
    userInfo: {},
    joinDays: 1
  },

  onLoad() {
    this.setData({
      userInfo: app.globalData.userInfo || {},
      joinDays: 1 // TODO: 计算实际会员天数
    })
  },

  // 选择头像
  async onChooseAvatar(e) {
    const avatarUrl = e.detail.avatarUrl
    // 先立刻显示用户选的头像
    this.setData({
      'userInfo.avatarUrl': avatarUrl
    })
    wx.showLoading({ title: '上传中...' })
    try {
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath: `avatars/${app.globalData.openid}.png`,
        filePath: avatarUrl
      })
      this.setData({
        'userInfo.avatarUrl': uploadRes.fileID
      })
      wx.hideLoading()
      wx.showToast({ title: '头像已选择', icon: 'success' })
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '头像上传失败', icon: 'none' })
    }
  },

  // 昵称输入
  onNicknameChange(e) {
    this.setData({
      'userInfo.nickName': e.detail.value.trim()
    })
  },

  // 保存
  async onSave() {
    wx.showLoading({ title: '保存中...' })
    try {
      await wx.cloud.callFunction({
        name: 'login',
        data: {
          action: 'updateProfile',
          nickName: this.data.userInfo.nickName,
          avatarUrl: this.data.userInfo.avatarUrl
        }
      })
      // 立刻更新全局，用本地最新的头像和昵称，不等云函数返回
      app.globalData.userInfo = {
        ...app.globalData.userInfo,
        nickName: this.data.userInfo.nickName,
        avatarUrl: this.data.userInfo.avatarUrl
      }
      wx.hideLoading()
      wx.showToast({ title: '保存成功', icon: 'success' })
      // 立刻返回，不用等
      wx.navigateBack()
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '保存失败', icon: 'none' })
    }
  }
})
