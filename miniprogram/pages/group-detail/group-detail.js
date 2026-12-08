// pages/group-detail/group-detail.js
Page({
  data: {
    groupId: '',
    groupInfo: {},
    myOpenid: '',
    isOwner: false,
    // 默认是成员，等云函数确认不是成员的时候再显示未加入提示，避免刚进页面闪一下未加入的提示
    isMember: true,
    announcementExpanded: false,
    rankExpanded: false,
    rankList: [],
    avgCount: 0,
    memberList: [],
    messageList: [],
    inputValue: '',
    scrollTop: 0,
    scrollIntoView: '',
    showNewMsgBtn: false,
    newMsgCount: 0,
    isAtBottom: true,
    showSearch: false,
    searchKeyword: '',
    searchResults: [],
    hasMore: true,
    loadingMore: false,
    showPlus: false,
    // 第一次定位到底部的时候关掉滚动动画，后续新消息再开动画
    scrollAnimation: false
  },

  // 群头像加载失败，显示默认文字头像
  onGroupAvatarError(e) {
    const idx = e.currentTarget.dataset.index
    this.setData({ [`messageList[${idx}].avatarError`]: true })
  },

  // 切换加号功能面板
  onTogglePlus() {
    this.setData({ showPlus: !this.data.showPlus })
  },

  // 从相册选图片发送到群
  async onSendImage() {
    this.setData({ showPlus: false })
    const chooseRes = await wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album']
    })
    const tempFilePath = chooseRes.tempFiles[0].tempFilePath
    // 先本地显示临时消息
    const tempMsg = {
      _id: 'temp_' + Date.now(),
      openid: this.data.myOpenid,
      nickName: getApp().globalData.userInfo.nickName,
      avatarUrl: getApp().globalData.userInfo.avatarUrl,
      content: tempFilePath,
      type: 'image',
      createdAt: new Date()
    }
    this.setData({ messageList: [...this.data.messageList, tempMsg] })
    this.scrollToBottom()
    // 上传图片到云存储
    wx.showLoading({ title: '发送中...' })
    const uploadRes = await wx.cloud.uploadFile({
      cloudPath: `group_images/${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`,
      filePath: tempFilePath
    })
    // 调用云函数发送图片消息
    const sendRes = await wx.cloud.callFunction({
      name: 'group',
      data: {
        action: 'sendMessage',
        groupId: this.data.groupId,
        content: uploadRes.fileID,
        type: 'image'
      }
    })
    wx.hideLoading()
    // 只把临时消息的id换成真实id，本地图片路径完全不动，图片不重新加载，不闪、不重复
    const realMsgId = sendRes.result.data._id
    const tempIndex = this.data.messageList.findIndex(m => m._id === tempMsg._id)
    if (tempIndex >= 0) {
      this.setData({
        [`messageList[${tempIndex}]._id`]: realMsgId
      })
    }
  },

  onLoad(options) {
    if (options.groupId) {
      this.app = getApp()
      const myOpenid = this.app.globalData.openid || ''
      // 切群的时候立刻清掉上一个群的定时器，避免串群
      if (this.refreshTimer) {
        clearInterval(this.refreshTimer)
        this.refreshTimer = null
      }
      // 把当前群id存在页面实例上，所有后续请求都强制用这个id，绝对不会串
      this.currentGroupId = options.groupId
      // 切群的时候直接清空消息列表，不用全局缓存渲染，避免上一个群的消息残留
      this.setData({
        groupId: options.groupId,
        myOpenid: myOpenid,
        messageList: [],
        hasMore: true,
        // 页面一进来就直接锁在最底部
        scrollTop: 99999999,
        scrollAnimation: false
      })
      // 先判断是不是群成员
      this.checkIsMember()
    }
  },

  // 退出群聊的时候，把群里未读消息标记为已读
  async markGroupAllRead() {
    await wx.cloud.callFunction({
      name: 'group',
      data: { action: 'markGroupRead', groupId: this.data.groupId }
    })
  },

  // 页面显示时自动刷新
  onShow() {
    if (this.data.groupId) {
      if (this.refreshTimer) clearInterval(this.refreshTimer)
      this.loadGroupDetail()
      this.loadMessages()
      this.markGroupAllRead()
      // 2秒轮询只拉消息，不反复标记已读
      this.refreshTimer = setInterval(() => {
        this.loadMessages()
      }, 2000)
      // 检测是不是要打开搜索
      if (getApp().globalData.openGroupSearch) {
        this.setData({
          showSearch: true,
          searchKeyword: '',
          searchResults: []
        })
        getApp().globalData.openGroupSearch = false
      }
    }
  },

  // 页面隐藏时停止轮询
  onHide() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }
    // 退出群聊时把所有消息标记为已读
    this.markGroupAllRead()
  },

  // 页面卸载时停止轮询
  onUnload() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }
    // 退出群聊时标记已读，自动刷新角标
    this.markGroupAllRead()
  },

  // 判断是否是群成员
  async checkIsMember() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getMembers', groupId: this.data.groupId }
      })
      if (res.result && res.result.success) {
        const members = res.result.data.members || []
        const isMember = members.some(m => m.openid === this.data.myOpenid)
        this.setData({ isMember })
        
        // 如果是成员，才加载正常内容
        if (isMember) {
          this.loadGroupDetail()
          this.loadRankList()
          this.loadMembers()
          this.loadMessages()
          this.updateReadTime()
          setTimeout(() => {
            this.setData({ scrollTop: 999999 })
          }, 200)
        } else {
          // 不是成员，只加载群基本信息
          this.loadGroupDetail()
        }
      }
    } catch (err) {
      console.error('判断成员失败', err)
    }
  },

  // 加入群聊
  async handleJoinGroup() {
    wx.showLoading({ title: '加入中...' })
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'joinGroup', groupId: this.data.groupId }
      })
      wx.hideLoading()
      if (res.result.success) {
        wx.showToast({ title: '加入成功', icon: 'success' })
        this.setData({ isMember: true })
        // 加入成功后，加载所有内容
        this.loadGroupDetail()
        this.loadRankList()
        this.loadMembers()
        this.loadMessages()
        this.updateReadTime()
        setTimeout(() => {
          this.setData({ scrollTop: 999999 })
        }, 200)
      } else {
        wx.showToast({ title: res.result.message || '加入失败', icon: 'none' })
      }
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '加入失败', icon: 'none' })
    }
  },

  // 更新最后阅读时间
  async updateReadTime() {
    try {
      await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'updateReadTime', groupId: this.data.groupId }
      })
    } catch (err) {
      console.error('更新阅读时间失败', err)
    }
  },

  async loadGroupDetail() {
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
      console.error('加载群详情失败', err)
    }
  },

  async loadRankList() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getRank', groupId: this.data.groupId }
      })
      if (res.result && res.result.success) {
        const list = res.result.data.rankList || []
        const avg = list.length > 0
          ? Math.round(list.reduce((sum, m) => sum + m.weeklyCompleted, 0) / list.length)
          : 0
        this.setData({
          rankList: list.map(m => ({
            _id: m.openid,
            name: m.nickName || '群成员',
            avatarUrl: m.avatarUrl || '',
            count: m.weeklyCompleted || 0,
            streak: m.currentStreak || 0
          })),
          avgCount: avg
        })
      }
    } catch (err) {
      console.error('加载排行榜失败', err)
    }
  },

  // 上滑加载更多历史消息（微信官方标准写法）
  async loadMoreMessages() {
    if (this.data.loadingMore || !this.data.hasMore) return
    // 第一步：加载前用官方接口拿当前的滚动位置和总高度
    const oldPos = await new Promise(resolve => {
      wx.createSelectorQuery().in(this).select('.chat-scroll').scrollOffset(res => resolve(res)).exec()
    })
    this.setData({ loadingMore: true })
    try {
      const firstMsg = this.data.messageList[0]
      const beforeTime = firstMsg ? firstMsg.createdAt : null
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getMessages', groupId: this.currentGroupId, beforeTime }
      })
      if (res.result && res.result.success) {
        let olderMessages = (res.result.data.messages || []).filter(msg => msg.groupId === this.currentGroupId)
        // 先给每条老消息算好isSelf（左右位置），头像完全不动，直接用消息里自带的
        const myOpenid = this.data.myOpenid
        olderMessages = olderMessages.map(msg => {
          msg.isSelf = msg.openid === myOpenid
          return msg
        })
        if (olderMessages.length < 20) this.setData({ hasMore: false })
        // 第二步：插入更早的消息
        this.setData({
          messageList: [...olderMessages, ...this.data.messageList],
          loadingMore: false
        })
        // 第三步：渲染完拿新的总高度，把滚动距离往上加差值，屏幕完全不动
        if (olderMessages.length > 0) {
          wx.nextTick(() => {
            wx.createSelectorQuery().in(this).select('.chat-scroll').scrollOffset(res => {
              const added = res.scrollHeight - oldPos.scrollHeight
              this.setData({ scrollTop: oldPos.scrollTop + added, scrollAnimation: false })
            }).exec()
          })
        }
      }
    } catch (err) {
      console.error('加载更多消息失败', err)
      this.setData({ loadingMore: false })
    }
  },

  async loadMessages() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getMessages', groupId: this.currentGroupId }
      })
      if (res.result && res.result.success) {
        // 强制过滤：只保留当前群的消息，其他群的直接扔掉
        const newMessages = (res.result.data.messages || []).filter(msg => msg.groupId === this.currentGroupId)
        const myAvatar = getApp().globalData.userInfo?.avatarUrl || ''
        // 固定自己的头像，其他头像和图片直接用云存储fileID，权限已开所有用户可读，直接显示
        newMessages.forEach(msg => {
          if (msg.openid === this.data.myOpenid) {
            msg.avatarUrl = myAvatar
          }
        })
        // 第一次加载全量渲染
        if (this.data.messageList.length === 0) {
          this.setData({ messageList: newMessages })
          this.lastGroupServerLastId = newMessages.length >0 ? newMessages[newMessages.length-1]._id : ''
          return
        }
        // 过滤临时消息，对比最后一条
        const oldServerMsgs = this.data.messageList.filter(m => !m._id.startsWith('temp_'))
        const oldLastId = oldServerMsgs.length >0 ? oldServerMsgs[oldServerMsgs.length-1]._id : ''
        const newLastId = newMessages.length >0 ? newMessages[newMessages.length-1]._id : ''
        // 没有新消息不更新
        if (oldLastId === newLastId) {
          return
        }
        // 只追加/偷偷替换临时消息，旧节点完全不碰
        const updateData = {}
        let baseIndex = oldServerMsgs.length
        let addedMsgs = []
        // 最后一条是自己刚发的临时消息
        if (this.data.messageList[this.data.messageList.length-1]._id.startsWith('temp_')) {
          const tempMsg = this.data.messageList[this.data.messageList.length-1]
          const realMsgIdx = newMessages.findIndex(m => 
            m.openid === this.data.myOpenid && m.type === tempMsg.type
          )
          if (realMsgIdx >=0) {
            // 偷偷只把id换成真实的，其他字段完全不动，屏幕不闪
            updateData[`messageList[${this.data.messageList.length-1}]._id`] = newMessages[realMsgIdx]._id
            addedMsgs = newMessages.slice(realMsgIdx +1)
            baseIndex = this.data.messageList.length
          } else {
            baseIndex = this.data.messageList.length
            const newStartIdx = newMessages.findIndex(m => m._id === oldLastId) +1
            addedMsgs = newMessages.slice(newStartIdx)
          }
        } else {
          const newStartIdx = newMessages.findIndex(m => m._id === oldLastId) +1
          addedMsgs = newMessages.slice(newStartIdx)
        }
        addedMsgs.forEach((msg, idx) => {
          updateData[`messageList[${baseIndex + idx}]`] = msg
        })
        this.setData(updateData)
        this.lastGroupServerLastId = newLastId
        // 存缓存
        const cacheKey = `group_${this.data.groupId}`
        wx.setStorageSync(cacheKey, newMessages)
        // 第一次加载滚到底部
        if (this.data.messageList.length === 0) {
          wx.nextTick(() => {
            this.setData({ scrollTop: '', scrollAnimation: true, scrollIntoView: 'msg-bottom' })
          })
          return
        }
        // 在底部就自动滚，翻历史不打扰
        if (this.isAtBottom !== false) {
          wx.nextTick(() => {
            this.setData({ scrollIntoView: 'msg-bottom' })
          })
        }
      }
    } catch (err) {
      console.error('加载消息失败', err)
    }
  },

  // 监听聊天滚动，实时存用户当前真实的滚动位置
  onChatScroll(e) {
    this.currentRealScrollTop = e.detail.scrollTop
    const isAtBottom = e.detail.scrollHeight - e.detail.scrollTop < 1500
    this.isAtBottom = isAtBottom
  },

  // 滚动到底部
  scrollToBottom() {
    this.setData({
      scrollTop: 999999,
      showNewMsgBtn: false,
      newMsgCount: 0
    })
    // 滚到底之后立刻把scrollTop重置为0，之后更新消息列表不会自动滚到底，避免闪烁
    setTimeout(() => {
      this.setData({ scrollTop: 0 })
    }, 200)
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
            const friends = friendRes.result.data.friends || []
            if (friends.length === 0) {
              wx.showToast({ title: '你还没有添加任何好友', icon: 'none' })
              return
            }
            wx.showModal({
              title: '邀请好友进群',
              content: `你共有${friends.length}位好友，确定邀请全部好友加入本群吗？`,
              success: async (confirmRes) => {
                if (confirmRes.confirm) {
                  wx.showLoading({ title: '邀请中...' })
                  const targetOpenids = friends.map(f => f.friendOpenid)
                  await wx.cloud.callFunction({
                    name: 'group',
                    data: {
                      action: 'inviteFriends',
                      groupId: this.data.groupId,
                      targetOpenids: targetOpenids
                    }
                  })
                  wx.hideLoading()
                  wx.showToast({ title: '邀请成功', icon: 'success' })
                  this.loadMembers()
                }
              }
            })
          }
        }
      }
    })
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
            this.loadGroupDetail()
          } catch (err) {
            wx.hideLoading()
            wx.showToast({ title: '操作失败', icon: 'none' })
          }
        }
      }
    })
  },

  // 点击头像跳转用户主页
  goUserProfile(e) {
    const openid = e.currentTarget.dataset.openid
    const openid = e.currentTarget.dataset.openid
    wx.navigateTo({
      url: `/pages/user-profile/user-profile?openid=${openid}`
    })
  },

  // 切换群公告展开/收起
  toggleAnnouncement() {
    this.setData({
      announcementExpanded: !this.data.announcementExpanded
    })
  },

  // 切换排行榜展开/收起
  toggleRank() {
    this.setData({
      rankExpanded: !this.data.rankExpanded
    })
  },

  // 打开搜索
  openSearch() {
    this.setData({ 
      showSearch: true,
      searchKeyword: '',
      searchResults: []
    })
  },

  // 关闭搜索
  closeSearch() {
    this.setData({ showSearch: false, searchKeyword: '', searchResults: [] })
  },

  // 点击搜索结果
  async onSearchResultClick(e) {
    const message = e.currentTarget.dataset.item
    // 先关闭搜索
    this.setData({ showSearch: false })
    
    wx.showLoading({ title: '定位中...' })
    try {
      // 加载这条消息前后的上下文
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { 
          action: 'getMessagesByTime', 
          groupId: this.data.groupId, 
          time: message.createdAt
        }
      })
      
      if (res.result && res.result.success) {
        // 替换消息列表为上下文
        this.setData({ 
          messageList: res.result.data.messages,
          scrollIntoView: ''
        })
        // 等渲染完再滚动定位
        setTimeout(() => {
          this.setData({ scrollIntoView: 'msg-' + message._id })
          setTimeout(() => {
            this.setData({ scrollIntoView: '' })
            wx.hideLoading()
            wx.showToast({ title: '已定位到该消息', icon: 'none' })
          }, 300)
        }, 300)
      }
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '定位失败', icon: 'none' })
    }
  },

  // 输入搜索关键词（只更新值，不搜索）
  onSearchInput(e) {
    const keyword = e.detail.value || ''
    this.setData({ searchKeyword: keyword })
    // 300ms防抖，输入的时候实时搜索，和私聊体验一致
    if (this.searchTimer) clearTimeout(this.searchTimer)
    if (!keyword.trim()) {
      this.setData({ searchResults: [] })
      return
    }
    this.searchTimer = setTimeout(async () => {
      try {
        const res = await wx.cloud.callFunction({
          name: 'group',
          data: { action: 'searchMessages', groupId: this.data.groupId, keyword }
        })
        if (res.result && res.result.success) {
          this.setData({ searchResults: res.result.data.messages || [] })
        }
      } catch (err) {
        console.error('搜索失败', err)
      }
    }, 300)
  },

  // 保留回车搜索的能力，和实时搜索不冲突
  async doSearch() {
    const keyword = this.data.searchKeyword
    if (!keyword.trim()) {
      this.setData({ searchResults: [] })
      return
    }
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'searchMessages', groupId: this.data.groupId, keyword }
      })
      if (res.result && res.result.success) {
        this.setData({ searchResults: res.result.data.messages || [] })
      }
    } catch (err) {
      wx.hideLoading()
      console.error('搜索失败', err)
    }
  },

  // 跳转群设置
  goGroupSettings() {
    wx.navigateTo({
      url: `/pages/group-settings/group-settings?groupId=${this.data.groupId}`
    })
  },

  // 跳转群管理
  goGroupManage() {
    wx.navigateTo({
      url: `/pages/group-manage/group-manage?groupId=${this.data.groupId}`
    })
  },

  onInput(e) {
    this.setData({ inputValue: e.detail.value })
  },

  async onSend() {
    const content = this.data.inputValue.trim()
    if (!content) return
    // 先立刻把消息加到列表最前面，无延迟显示
    const tempMsg = {
      _id: 'temp_' + Date.now(),
      openid: this.data.myOpenid,
      nickName: getApp().globalData.userInfo?.nickName || '我',
      avatarUrl: getApp().globalData.userInfo?.avatarUrl || '',
      content,
      type: 'text',
      createdAt: new Date()
    }
    this.setData({
      messageList: [...this.data.messageList, tempMsg],
      inputValue: '',
      isAtBottom: true,
      showNewMsgBtn: false
    })
    this.scrollToBottom()
    try {
      const sendRes = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'sendMessage', groupId: this.data.groupId, content }
      })
      // 拿到刚存的真实消息id，直接把临时消息替换掉，不删不加重，完全不跳动
      const realMsgId = sendRes.result.data?._id
      if (realMsgId) {
        const msgIndex = this.data.messageList.findIndex(m => m._id === tempMsg._id)
        if (msgIndex >= 0) {
          this.setData({
            [`messageList[${msgIndex}]._id`]: realMsgId
          })
        }
      }
    } catch (err) {
      wx.showToast({ title: '发送失败', icon: 'none' })
    }
  }
})
