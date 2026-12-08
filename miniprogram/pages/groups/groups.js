// pages/groups/groups.js
Page({
  data: {
    activeTab: 'groups',
    searchKeyword: '',
    searchResults: [],
    groupList: [],
    receivedRequests: [],
    sentRequests: [],
    friendList: []
  },

  onLoad() {
    // 先直接用启动时预加载的缓存数据渲染，用户点进去立刻看到列表，没有加载等待
    const app = getApp()
    if (app.globalData.cachedGroupList) {
      this.setData({ groupList: app.globalData.cachedGroupList })
    }
    if (app.globalData.cachedFriendList) {
      this.setData({ friendList: app.globalData.cachedFriendList })
    }
    // 后台悄悄拉最新数据更新
    this.loadGroups()
    this.loadFriendData()
  },

  onShow() {
    // 先直接用已经缓存好的列表渲染，头像立刻显示，不重新加载
    const app = getApp()
    if (app.globalData.cachedGroupList) {
      this.setData({ groupList: app.globalData.cachedGroupList })
    }
    if (app.globalData.cachedFriendList) {
      this.setData({ friendList: app.globalData.cachedFriendList })
    }
    // 后台悄悄拉最新数据和未读数更新，不打断当前显示
    this.loadGroups()
    this.loadFriendData()
    // 每3秒刷新一次群列表和好友列表，更新未读消息数
    this.refreshTimer = setInterval(() => {
      this.loadGroups()
      this.loadFriendData()
    }, 3000)
  },

  onHide() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }
  },

  onUnload() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }
  },

  async loadFriendData() {
    // 加载好友请求和好友列表
    const reqRes = await wx.cloud.callFunction({
      name: 'login',
      data: { action: 'getFriendRequests' }
    })
    const friendRes = await wx.cloud.callFunction({
      name: 'login',
      data: { action: 'getMyFriends' }
    })
    const newFriendList = friendRes.result.data || []
    // 同步更新全局好友缓存，下次切回来直接用，头像不重新加载
    getApp().globalData.cachedFriendList = newFriendList
    const updateData = {
      receivedRequests: reqRes.result.data.received || [],
      sentRequests: reqRes.result.data.sent || []
    }
    // 直接全量更新好友列表，确保未读数正确显示
    updateData.friendList = newFriendList
    this.setData(updateData)
  },

  // 处理好友请求
  async handleFriend(e) {
    const requestId = e.currentTarget.dataset.id
    const agree = e.currentTarget.dataset.agree === 'true'
    wx.showLoading({ title: '处理中...' })
    await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'handleFriendRequest',
        requestId,
        agree
      }
    })
    wx.hideLoading()
    wx.showToast({ title: agree ? '已同意好友请求' : '已拒绝', icon: 'success' })
    this.loadFriendData()
  },

  // 群头像加载失败，显示默认色块
  onAvatarError(e) {
    const index = e.currentTarget.dataset.index
    const groupList = this.data.groupList
    groupList[index].avatarError = true
    this.setData({ groupList })
  },

  // 好友头像加载失败，标记为错误，下次刷新自动换最新链接
  onFriendAvatarError(e) {
    const index = e.currentTarget.dataset.index
    const friendList = this.data.friendList
    friendList[index].avatarError = true
    this.setData({ friendList })
  },

  async loadGroups() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'group',
        data: { action: 'getMyGroups' }
      })
      if (res.result && res.result.success) {
        const newGroups = res.result.data.groups || []
        // 同步更新全局缓存，下次切回来直接用，头像不重新加载
        getApp().globalData.cachedGroupList = newGroups
        // 第一次加载，正常渲染整个列表
        if (this.data.groupList.length === 0) {
          this.setData({ groupList: newGroups })
          return
        }
        // 之后刷新：先把已经退掉的群从旧列表里过滤掉，再更新未读数，头像不闪
        const newGroupIds = new Set(newGroups.map(g => g._id))
        let currentGroupList = this.data.groupList.filter(g => newGroupIds.has(g._id))
        const updateData = {}
        newGroups.forEach((newGroup, idx) => {
          const oldIndex = currentGroupList.findIndex(g => g._id === newGroup._id)
          if (oldIndex >= 0) {
            const updateInfo = {}
            // 未读数变了才更新
            if (currentGroupList[oldIndex].unreadCount !== newGroup.unreadCount) {
              updateInfo.unreadCount = newGroup.unreadCount
            }
            // 只有当旧头像加载失败的时候才更新新链接，否则每次链接变了就刷新会导致头像闪
            if (currentGroupList[oldIndex].avatarError && currentGroupList[oldIndex].avatarUrl !== newGroup.avatarUrl) {
              updateInfo.avatarUrl = newGroup.avatarUrl
              updateInfo.avatarError = false
            }
            // 有需要更新的字段就合并
            if (Object.keys(updateInfo).length > 0) {
              currentGroupList[oldIndex] = {
                ...currentGroupList[oldIndex],
                ...updateInfo
              }
            }
          } else {
            // 新加入的群加到列表里
            currentGroupList.push(newGroup)
          }
        })
        updateData.groupList = currentGroupList
        this.setData(updateData)
      }
    } catch (err) {
      console.error('加载群组失败', err)
    }
  },

  goGroupDetail(e) {
    const group = e.currentTarget.dataset.group
    wx.navigateTo({
      url: `/pages/group-detail/group-detail?groupId=${group._id}`
    })
  },

  // 切换Tab
  switchTab(e) {
    this.setData({ activeTab: e.currentTarget.dataset.tab })
    if (e.currentTarget.dataset.tab === 'friends') {
      this.loadFriendData()
    }
  },

  // 搜索框输入，实时搜索带防抖
  onSearchInput(e) {
    const keyword = e.detail.value
    this.setData({ searchKeyword: keyword })
    // 防抖：300ms没有新输入再搜索
    if (this.searchTimer) clearTimeout(this.searchTimer)
    this.searchTimer = setTimeout(() => {
      this.onSearchUser()
    }, 300)
  },

  // 搜索用户
  async onSearchUser() {
    const keyword = this.data.searchKeyword.trim()
    if (!keyword) {
      this.setData({ searchResults: [] })
      return
    }
    wx.showLoading({ title: '搜索中...' })
    try {
      const res = await wx.cloud.callFunction({
        name: 'login',
        data: {
          action: 'searchUser',
          keyword
        }
      })
      wx.hideLoading()
      if (res.result && res.result.success) {
        this.setData({ searchResults: res.result.data || [] })
      }
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '搜索失败', icon: 'none' })
    }
  },

  // 点击好友直接打开聊天页面
  goUserProfile(e) {
    const openid = e.currentTarget.dataset.openid
    const nickName = e.currentTarget.dataset.name
    // 把好友头像也带过去，点进聊天页立刻显示顶部栏，不用等云函数加载
    const friendItem = this.data.friendList.find(f => f.openid === openid)
    const avatarUrl = friendItem ? friendItem.avatarUrl : ''
    wx.navigateTo({
      url: `/pages/chat/chat?friendOpenid=${openid}&friendName=${nickName}&friendAvatar=${encodeURIComponent(avatarUrl)}`
    })
  },

  async onCreateGroup() {
    const res = await wx.showModal({
      title: '创建群组',
      editable: true,
      placeholderText: '请输入群组名称',
      content: ''
    })
    if (res.confirm && res.content.trim()) {
      wx.showLoading({ title: '创建中...' })
      try {
        await wx.cloud.callFunction({
          name: 'group',
          data: {
            action: 'create',
            data: { name: res.content.trim(), weeklyGoal: 20 }
          }
        })
        wx.hideLoading()
        wx.showToast({ title: '创建成功', icon: 'success' })
        this.loadGroups()
      } catch (err) {
        wx.hideLoading()
        wx.showToast({ title: '创建失败', icon: 'none' })
      }
    }
  }
})
