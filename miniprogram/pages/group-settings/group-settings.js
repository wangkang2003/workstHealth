// pages/group-settings/group-settings.js
Page({
  data: {
    groupId: '',
    groupInfo: {},
    myOpenid: '',
    isOwner: false,
    showAllMembers: false,
    memberList: [],
    groupRemark: '',
    myGroupNickname: '',
    mute: false,
    top: false,
    broadcastEnabled: true,
    showFriendPicker: false,
    friendList: [],
    allFriendList: [],
    selectedOpenids: [],
    friendSearchKeyword: '',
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

  async loadGroupInfo() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getDetail', groupId: this.data.groupId }
      })
      if (res.result && res.result.success) {
        const groupInfo = res.result.data
        // 播报开关默认开启，用户手动关了才是false
        const broadcastEnabled = groupInfo.myBroadcastEnabled !== false
        this.setData({
          groupInfo,
          isOwner: groupInfo.ownerOpenid === this.data.myOpenid,
          groupRemark: groupInfo.groupRemark || '',
          myGroupNickname: groupInfo.groupNickname || '',
          broadcastEnabled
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

  toggleShowAllMembers() {
    this.setData({
      showAllMembers: !this.data.showAllMembers
    })
  },

  goUserProfile(e) {
    const openid = e.currentTarget.dataset.openid
    if (!openid) {
      wx.showToast({ title: '无法查看该用户主页', icon: 'none' })
      return
    }
    wx.navigateTo({
      url: `/pages/user-profile/user-profile?openid=${openid}`
    })
  },

  // 邀请人进群
  onNewInvite() {
    wx.showActionSheet({
      itemList: ['微信分享邀请新用户', '从我的好友中选择邀请'],
      success: async (res) => {
        if (res.tapIndex === 0) {
          wx.showShareMenu({ withShareTicket: true })
          wx.showToast({ title: '点击右上角分享群聊即可邀请', icon: 'none' })
        } else if (res.tapIndex === 1) {
          wx.showLoading({ title: '加载好友列表...' })
          const friendRes = await wx.cloud.callFunction({
            name: 'login',
            data: { action: 'getMyFriends' }
          })
          wx.hideLoading()
          if (friendRes.result.success) {
            const friends = friendRes.result.data || []
            if (friends.length === 0) {
              wx.showToast({ title: '你还没有添加任何好友', icon: 'none' })
              return
            }
            // 给每个好友加上isSelected字段
            const friendList = friends.map(f => ({...f, isSelected: false}))
            this.setData({
              showFriendPicker: true,
              allFriendList: friendList,
              friendList: friendList,
              selectedOpenids: [],
              friendSearchKeyword: ''
            })
          }
        }
      }
    })
  },

  // 勾选/取消勾选好友
  toggleSelectFriend(e) {
    const index = e.currentTarget.dataset.index
    let friendList = [...this.data.friendList]
    friendList[index].isSelected = !friendList[index].isSelected
    const selectedOpenids = friendList.filter(f => f.isSelected).map(f => f.openid)
    this.setData({
      friendList: friendList,
      selectedOpenids: selectedOpenids
    })
  },

  // 确认邀请选中的好友
  async confirmInvite() {
    const targetOpenids = this.data.selectedOpenids
    if (targetOpenids.length === 0) {
      wx.showToast({ title: '请先选择要邀请的好友', icon: 'none' })
      return
    }
    this.setData({ showFriendPicker: false })
    wx.showLoading({ title: '邀请中...' })
    await wx.cloud.callFunction({
      name: 'group',
      data: {
        action: 'inviteFriends',
        groupId: this.data.groupId,
        targetOpenids: targetOpenids
      }
    })
    wx.hideLoading()
    wx.showToast({ title: `已邀请${targetOpenids.length}位好友入群`, icon: 'success' })
    this.loadMembers()
  },

  // 搜索好友
  onSearchFriend(e) {
    const keyword = e.detail.value.trim()
    let friendList = [...this.data.allFriendList]
    if (keyword) {
      friendList = friendList.filter(f => (f.nickName || '').includes(keyword))
    }
    this.setData({
      friendSearchKeyword: keyword,
      friendList: friendList
    })
  },

  // 打开转移群主选择弹窗
  openTransferPicker() {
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
          this.loadGroupInfo()
          this.loadMembers()
        }
      }
    })
  },

  // 关闭转移弹窗
  closeTransferPicker() {
    this.setData({ showTransferPicker: false })
  },

  // 关闭好友选择弹窗
  closeFriendPicker() {
    this.setData({ showFriendPicker: false })
  },

  // 查找聊天内容
  onSearchChat() {
    // 用全局标记告诉群详情页面要打开搜索
    getApp().globalData.openGroupSearch = true
    wx.navigateBack()
  },

  // 备注群名
  async onEditGroupRemark() {
    const res = await wx.showModal({
      title: '备注群名',
      editable: true,
      placeholderText: '请输入群备注名',
      content: this.data.groupRemark
    })
    if (res.confirm) {
      wx.showLoading({ title: '保存中...' })
      try {
        await wx.cloud.callFunction({
          name: 'group',
          data: {
            action: 'updateGroupSettings',
            groupId: this.data.groupId,
            data: { groupRemark: res.content }
          }
        })
        wx.hideLoading()
        this.setData({ groupRemark: res.content })
        wx.showToast({ title: '已保存', icon: 'success' })
      } catch (err) {
        wx.hideLoading()
        wx.showToast({ title: '保存失败', icon: 'none' })
      }
    }
  },

  // 我的本群昵称
  async onEditMyNickname() {
    const res = await wx.showModal({
      title: '我的群昵称',
      editable: true,
      placeholderText: '请输入在本群的昵称',
      content: this.data.myGroupNickname
    })
    if (res.confirm) {
      wx.showLoading({ title: '保存中...' })
      try {
        await wx.cloud.callFunction({
          name: 'group',
          data: {
            action: 'updateGroupSettings',
            groupId: this.data.groupId,
            data: { groupNickname: res.content }
          }
        })
        wx.hideLoading()
        this.setData({ myGroupNickname: res.content })
        wx.showToast({ title: '已保存', icon: 'success' })
      } catch (err) {
        wx.hideLoading()
        wx.showToast({ title: '保存失败', icon: 'none' })
      }
    }
  },

  onMuteChange(e) {
    this.setData({ mute: e.detail.value })
    wx.showToast({ title: '设置已保存', icon: 'success' })
  },

  onTopChange(e) {
    this.setData({ top: e.detail.value })
    wx.showToast({ title: '设置已保存', icon: 'success' })
  },

  // 切换自动播报开关
  async onBroadcastChange(e) {
    this.setData({ broadcastEnabled: e.detail.value })
    try {
      // 更新数据库里的设置
      await wx.cloud.callFunction({
        name: 'group',
        data: {
          action: 'updateMySetting',
          groupId: this.data.groupId,
          key: 'broadcastEnabled',
          value: e.detail.value
        }
      })
      wx.showToast({ title: '播报设置已保存', icon: 'success' })
    } catch (err) {
      wx.showToast({ title: '设置保存失败', icon: 'none' })
    }
  },

  goGroupManage() {
    wx.navigateTo({
      url: `/pages/group-manage/group-manage?groupId=${this.data.groupId}`
    })
  },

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
  },

  // 分享给微信好友
  onShareAppMessage() {
    return {
      title: `邀请你加入「${this.data.groupInfo.name}」群聊`,
      path: `/pages/group-detail/group-detail?groupId=${this.data.groupId}`,
      imageUrl: this.data.groupInfo.avatar || ''
    }
  }
})
