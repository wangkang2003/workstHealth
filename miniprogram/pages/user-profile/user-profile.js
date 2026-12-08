// pages/user-profile/user-profile.js
Page({
  data: {
    targetOpenid: '',
    userInfo: {},
    userPublicData: {},
    isFriend: false,
    isSelf: false,
    showEditModal: false,
    editForm: {
      gender: '',
      age: '',
      job: '',
      bio: ''
    },
    showPrivacyModal: false,
    privacyForm: {
      showStreak: true,
      showWeekTask: true,
      showTotalPoints: true
    }
  },

  async onLoad(options) {
    const targetOpenid = options.openid || ''
    this.setData({ targetOpenid })
    // 获取自己的openid，判断是不是在看自己的主页
    const openidRes = await wx.cloud.callFunction({
      name: 'login',
      data: { action: 'getOpenid' }
    })
    if (openidRes.result && openidRes.result.openid === targetOpenid) {
      this.setData({ isSelf: true })
    }
    if (targetOpenid) {
      this.loadUserPublicInfo()
    }
  },

  async loadUserPublicInfo() {
    wx.showLoading({ title: '加载中...' })
    try {
      const res = await wx.cloud.callFunction({
        name: 'login',
        data: {
          action: 'getUserPublicInfo',
          targetOpenid: this.data.targetOpenid
        }
      })
      wx.hideLoading()
      if (res.result && res.result.success) {
        this.setData({
          userInfo: res.result.data.userInfo,
          userPublicData: res.result.data.publicData,
          isFriend: res.result.data.isFriend
        })
      }
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
  },

  // 编辑主页
  onEditProfile() {
    wx.showActionSheet({
      itemList: ['修改个人信息', '更换主页背景', '设置公开信息'],
      success: (res) => {
        if (res.tapIndex === 0) {
          // 弹出编辑表单
          this.setData({
            showEditModal: true,
            editForm: {
              gender: this.data.userInfo.gender || '',
              age: this.data.userInfo.age || '',
              job: this.data.userInfo.job || '',
              bio: this.data.userInfo.bio || ''
            }
          })
        } else if (res.tapIndex === 1) {
          wx.showActionSheet({
            itemList: ['从相册选择', '拍照', '恢复默认背景'],
            success: async (bgRes) => {
              if (bgRes.tapIndex === 2) {
                // 恢复默认
                wx.showLoading({ title: '保存中...' })
                await wx.cloud.callFunction({
                  name: 'login',
                  data: {
                    action: 'updateProfile',
                    homeBg: ''
                  }
                })
                wx.hideLoading()
                wx.showToast({ title: '已恢复默认', icon: 'success' })
                this.loadUserPublicInfo()
                return
              }
              // 选图或拍照
              wx.chooseMedia({
                count: 1,
                mediaType: ['image'],
                sourceType: bgRes.tapIndex === 0 ? ['album'] : ['camera'],
                success: async (chooseRes) => {
                  wx.showLoading({ title: '上传中...' })
                  const uploadRes = await wx.cloud.uploadFile({
                    cloudPath: `homebg/${Date.now()}-${Math.random().toString(36).slice(2)}.png`,
                    filePath: chooseRes.tempFiles[0].tempFilePath
                  })
                  await wx.cloud.callFunction({
                    name: 'login',
                    data: {
                      action: 'updateProfile',
                      homeBg: uploadRes.fileID
                    }
                  })
                  wx.hideLoading()
                  wx.showToast({ title: '背景已更换', icon: 'success' })
                  this.loadUserPublicInfo()
                }
              })
            }
          })
        } else if (res.tapIndex === 2) {
          // 弹出公开信息设置
          this.setData({
            showPrivacyModal: true,
            privacyForm: {
              showStreak: this.data.userInfo.showStreak !== false,
              showWeekTask: this.data.userInfo.showWeekTask !== false,
              showTotalPoints: this.data.userInfo.showTotalPoints !== false
            }
          })
        }
      }
    })
  },

  // 表单输入事件
  onGenderChange(e) {
    this.setData({ 'editForm.gender': e.detail.value })
  },
  onAgeInput(e) {
    this.setData({ 'editForm.age': e.detail.value })
  },
  onJobInput(e) {
    this.setData({ 'editForm.job': e.detail.value })
  },
  onBioInput(e) {
    this.setData({ 'editForm.bio': e.detail.value })
  },

  // 保存编辑的个人信息
  async saveEditForm() {
    wx.showLoading({ title: '保存中...' })
    await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'updateProfile',
        ...this.data.editForm
      }
    })
    wx.hideLoading()
    this.setData({ showEditModal: false })
    wx.showToast({ title: '保存成功', icon: 'success' })
    this.loadUserPublicInfo()
  },

  // 隐私设置开关
  onPrivacyChange(e) {
    const key = e.currentTarget.dataset.key
    this.setData({ [`privacyForm.${key}`]: e.detail.value })
  },

  // 保存公开信息设置
  async savePrivacyForm() {
    wx.showLoading({ title: '保存中...' })
    await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'updateProfile',
        ...this.data.privacyForm
      }
    })
    wx.hideLoading()
    this.setData({ showPrivacyModal: false })
    wx.showToast({ title: '保存成功', icon: 'success' })
    this.loadUserPublicInfo()
  },

  // 加好友
  async onAddFriend() {
    wx.showLoading({ title: '发送中...' })
    try {
      const res = await wx.cloud.callFunction({
        name: 'login',
        data: {
          action: 'sendFriendRequest',
          toOpenid: this.data.targetOpenid
        }
      })
      wx.hideLoading()
      if (res.result.success) {
        wx.showToast({ title: '好友请求已发送', icon: 'success' })
      } else {
        wx.showToast({ title: res.result.message, icon: 'none' })
      }
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '发送失败', icon: 'none' })
    }
  },

  // 跳转到单聊页面
  onSendMessage() {
    wx.navigateTo({
      url: `/pages/chat/chat?friendOpenid=${this.data.targetOpenid}&friendName=${this.data.userInfo.nickName}`
    })
  },

  // 设置好友备注
  async onSetRemark() {
    const res = await wx.showModal({
      title: '设置好友备注',
      editable: true,
      placeholderText: '输入备注名'
    })
    if (!res.confirm || !res.content) return
    wx.showLoading({ title: '保存中...' })
    await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'setFriendRemark',
        friendOpenid: this.data.targetOpenid,
        remark: res.content
      }
    })
    wx.hideLoading()
    wx.showToast({ title: '备注已保存', icon: 'success' })
  },

  // 删除好友
  async onDeleteFriend() {
    const res = await wx.showModal({
      title: '确认删除',
      content: `确定要删除好友 ${this.data.userInfo.nickName} 吗？`
    })
    if (!res.confirm) return
    wx.showLoading({ title: '删除中...' })
    await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'deleteFriend',
        targetOpenid: this.data.targetOpenid
      }
    })
    wx.hideLoading()
    wx.showToast({ title: '已删除好友', icon: 'success' })
    // 删除成功自动返回上一页，好友列表刷新后被删除的好友就消失了
    setTimeout(() => {
      wx.navigateBack()
    }, 1000)
  }
})
