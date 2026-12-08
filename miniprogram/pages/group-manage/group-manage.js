// pages/group-manage/group-manage.js
Page({
  data: {
    groupId: '',
    groupInfo: {
      name: '',
      avatar: '',
      announcement: '',
      ownerOpenid: ''
    },
    myOpenid: '',
    memberList: [],
    showTransferPicker: false,
    transferTargetOpenid: '',
    transferTargetName: ''
  },

  onLoad(options) {
    this.setData({ groupId: options.groupId })
    const app = getApp()
    this.setData({ myOpenid: app.globalData.openid || '' })
    this.loadGroupInfo()
    this.loadMembers()
  },

  // 加载群信息
  async loadGroupInfo() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getDetail', groupId: this.data.groupId }
      })
      if (res.result && res.result.success) {
        this.setData({
          groupInfo: res.result.data
        })
      }
    } catch (err) {
      console.error('加载群信息失败', err)
    }
  },

  // 加载群成员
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

  // 邀请人进群
  onInvite() {
    wx.showToast({ title: '邀请功能开发中', icon: 'none' })
    // TODO: 生成分享链接/小程序码
  },

  // 踢人出群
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
          } catch (err) {
            wx.hideLoading()
            wx.showToast({ title: '操作失败', icon: 'none' })
          }
        }
      }
    })
  },

  // 选择群头像
  onChooseGroupAvatar() {
    wx.chooseImage({
      count: 1,
      success: async (res) => {
        wx.showLoading({ title: '上传中...' })
        try {
          const uploadRes = await wx.cloud.uploadFile({
            cloudPath: `group-avatars/${this.data.groupId}.png`,
            filePath: res.tempFilePaths[0]
          })
          // 上传完直接自动保存
          await wx.cloud.callFunction({
            name: 'group',
            data: {
              action: 'updateGroup',
              groupId: this.data.groupId,
              data: { avatar: uploadRes.fileID }
            }
          })
          this.setData({
            'groupInfo.avatar': uploadRes.fileID
          })
          wx.hideLoading()
          wx.showToast({ title: '头像已更新', icon: 'success' })
        } catch (err) {
          wx.hideLoading()
          wx.showToast({ title: '上传失败', icon: 'none' })
        }
      }
    })
  },

  onNameInput(e) {
    this.setData({
      'groupInfo.name': e.detail.value
    })
  },

  onAnnouncementInput(e) {
    this.setData({
      'groupInfo.announcement': e.detail.value
    })
  },

  // 群名称失焦，弹确认框
  async saveGroupName() {
    if (!this.data.groupInfo.name) {
      wx.showToast({ title: '群名称不能为空', icon: 'none' })
      // 回退到原来的名称
      this.loadGroupInfo()
      return
    }
    // 先判断有没有修改
    const res = await wx.showModal({
      title: '保存群名称',
      content: `是否保存修改后的群名称为"${this.data.groupInfo.name}"？`
    })
    if (res.confirm) {
      try {
        await wx.cloud.callFunction({
          name: 'group',
          data: {
            action: 'updateGroup',
            groupId: this.data.groupId,
            data: { name: this.data.groupInfo.name }
          }
        })
        wx.showToast({ title: '群名称已保存', icon: 'success' })
      } catch (err) {
        wx.showToast({ title: '保存失败', icon: 'none' })
      }
    } else {
      // 取消就回退
      this.loadGroupInfo()
    }
  },

  // 群公告失焦，弹确认框
  async saveGroupAnnouncement() {
    const res = await wx.showModal({
      title: '保存群公告',
      content: '是否保存修改后的群公告？保存后将自动在群内通知所有成员'
    })
    if (res.confirm) {
      try {
        await wx.cloud.callFunction({
          name: 'group',
          data: {
            action: 'updateGroup',
            groupId: this.data.groupId,
            data: { announcement: this.data.groupInfo.announcement }
          }
        })
        // 自动发一条系统消息
        await wx.cloud.callFunction({
          name: 'group',
          data: {
            action: 'sendMessage',
            groupId: this.data.groupId,
            content: `📢 群公告已更新：${this.data.groupInfo.announcement}`,
            type: 'system'
          }
        })
        wx.showToast({ title: '公告已保存', icon: 'success' })
      } catch (err) {
        wx.showToast({ title: '保存失败', icon: 'none' })
      }
    } else {
      // 取消就回退到原来的公告
      this.loadGroupInfo()
    }
  },

  // 转移群主
  // 打开转移群主选择弹窗
  onTransferOwner() {
    this.setData({
      showTransferPicker: true,
      transferTargetOpenid: '',
      transferTargetName: ''
    })
  },

  // 选择要转移的成员
  onSelectTransferTarget(e) {
    const member = e.currentTarget.dataset.member
    this.setData({
      transferTargetOpenid: member.openid,
      transferTargetName: member.nickName || '群成员'
    })
  },

  // 确认转移群主
  async confirmTransferOwner() {
    if (!this.data.transferTargetOpenid) {
      wx.showToast({ title: '请先选择要转移的成员', icon: 'none' })
      return
    }
    this.setData({ showTransferPicker: false })
    wx.showModal({
      title: '确认转移群主',
      content: `确定要将群主身份转移给 ${this.data.transferTargetName} 吗？转移后你将变成普通群成员。`,
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '转移中...' })
          await wx.cloud.callFunction({
            name: 'group',
            data: {
              action: 'transferOwner',
              groupId: this.data.groupId,
              targetOpenid: this.data.transferTargetOpenid
            }
          })
          wx.hideLoading()
          wx.showToast({ title: '转移成功', icon: 'success' })
          wx.navigateBack()
        }
      }
    })
  },

  // 关闭转移弹窗
  closeTransferPicker() {
    this.setData({ showTransferPicker: false })
  },

  // 解散群聊
  onDismissGroup() {
    wx.showModal({
      title: '确认解散',
      content: '解散后群聊不可恢复，确定要解散吗？',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '解散中...' })
          try {
            await wx.cloud.callFunction({
              name: 'group',
              data: { action: 'dismissGroup', groupId: this.data.groupId }
            })
            wx.hideLoading()
            wx.showToast({ title: '已解散', icon: 'success' })
            setTimeout(() => wx.navigateBack(), 1500)
          } catch (err) {
            wx.hideLoading()
            wx.showToast({ title: '操作失败', icon: 'none' })
          }
        }
      }
    })
  }
})
