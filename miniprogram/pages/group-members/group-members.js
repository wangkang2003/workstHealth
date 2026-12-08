// pages/group-members/group-members.js
Page({
  data: {
    groupId: '',
    groupInfo: {},
    myOpenid: '',
    isOwner: false,
    memberList: []
  },

  onLoad(options) {
    this.setData({ groupId: options.groupId })
    const app = getApp()
    this.setData({ myOpenid: app.globalData.openid || '' })
    this.loadGroupInfo()
    this.loadMembers()
  },

  async loadGroupInfo() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getDetail', groupId: this.data.groupId }
      })
      if (res.result && res.result.success) {
        const groupInfo = res.result.data
        this.setData({
          groupInfo,
          isOwner: groupInfo.ownerOpenid === this.data.myOpenid
        })
      }
    } catch (err) {
      console.error('加载群信息失败', err)
    }
  },

  async loadMembers() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getMembers', groupId: this.data.groupId }
      })
      if (res.result && res.result.success) {
        this.setData({
          memberList: res.result.data.members || []
        })
      }
    } catch (err) {
      console.error('加载成员失败', err)
    }
  },

  onInvite() {
    wx.showToast({ title: '邀请功能开发中', icon: 'none' })
  },

  goUserProfile(e) {
    const openid = e.currentTarget.dataset.openid
    wx.navigateTo({
      url: `/pages/user-profile/user-profile?openid=${openid}`
    })
  },

  onKickMember(e) {
    const openid = e.currentTarget.dataset.openid
    const member = this.data.memberList.find(m => m.openid === openid)
    wx.showModal({
      title: '确认踢出',
      content: `确定要将 ${member.nickName} 踢出群吗？`,
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '操作中...' })
          try {
            await wx.cloud.callFunction({
              name: 'group',
              data: { action: 'kickMember', groupId: this.data.groupId, targetOpenid: openid }
            })
            wx.hideLoading()
            wx.showToast({ title: '已踢出', icon: 'success' })
            this.loadMembers()
            this.loadGroupInfo()
          } catch (err) {
            wx.hideLoading()
            wx.showToast({ title: '操作失败', icon: 'none' })
          }
        }
      }
    })
  },

  // 退出群聊
  onExitGroup() {
    wx.showModal({
      title: '确认退出',
      content: '确定要退出该群聊吗？',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '操作中...' })
          try {
            const result = await wx.cloud.callFunction({
              name: 'group',
              data: { action: 'exitGroup', groupId: this.data.groupId }
            })
            wx.hideLoading()
            if (result.result.success) {
              wx.showToast({ title: '已退出', icon: 'success' })
              // 跳回群组列表页
              setTimeout(() => {
                wx.switchTab({
                  url: '/pages/groups/groups'
                })
              }, 1000)
            } else {
              wx.showToast({ title: result.result.message || '操作失败', icon: 'none' })
            }
          } catch (err) {
            wx.hideLoading()
            wx.showToast({ title: '操作失败', icon: 'none' })
          }
        }
      }
    })
  }
})
