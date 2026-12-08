Page({
  data: {
    friendOpenid: '',
    friendName: '',
    friendAvatar: '',
    myOpenid: '',
    messageList: [],
    inputValue: '',
    scrollTop: 0,
    bottomId: 'msg-bottom',
    showSearch: false,
    searchKey: '',
    searchResults: [],
    scrollTargetId: '',
    hasMore: true,
    loadingMore: false,
    showPlus: false,
    // 第一次定位到底部的时候关掉滚动动画，直接瞬间跳，后续新消息再开动画
    scrollAnimation: false
  },

  // 切换加号功能面板
  onTogglePlus() {
    this.setData({ showPlus: !this.data.showPlus })
  },

  // 头像加载失败，显示默认文字头像
  onAvatarLoadError(e) {
    const idx = e.currentTarget.dataset.index
    this.setData({ [`messageList[${idx}].avatarError`]: true })
  },

  // 从相册选图片发送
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
    setTimeout(() => {
      this.setData({ scrollIntoView: 'msg-bottom' })
    }, 100)
    // 上传图片到云存储
    wx.showLoading({ title: '发送中...' })
    const uploadRes = await wx.cloud.uploadFile({
      cloudPath: `private_images/${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`,
      filePath: tempFilePath
    })
    // 调用云函数发送图片消息
    const sendRes = await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'sendPrivateMessage',
        friendOpenid: this.data.friendOpenid,
        content: uploadRes.fileID,
        type: 'image'
      }
    })
    wx.hideLoading()
    // 只把临时消息的id换成真实id，其他字段（本地图片路径）完全不动，图片不重新加载，不闪、不重复
    const realMsgId = sendRes.result.data._id
    const tempIndex = this.data.messageList.findIndex(m => m._id === tempMsg._id)
    if (tempIndex >= 0) {
      this.setData({
        [`messageList[${tempIndex}]._id`]: realMsgId
      })
    }
  },

  // 上滑到顶部，加载更早的历史消息（微信官方标准写法）
  async onScrollToUpper() {
    if (this.data.loadingMore || !this.data.hasMore) return
    // 第一步：加载前用官方接口拿当前的滚动位置和总高度
    const oldPos = await new Promise(resolve => {
      wx.createSelectorQuery().in(this).select('.chat-scroll').scrollOffset(res => resolve(res)).exec()
    })
    this.setData({ loadingMore: true })
    const oldFirstMsg = this.data.messageList[0]
    const res = await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'getPrivateMessages',
        friendOpenid: this.data.friendOpenid,
        beforeTime: oldFirstMsg.createdAt
      }
    })
    if (!res.result.success) {
      this.setData({ loadingMore: false })
      return
    }
    let olderMsgs = res.result.data.messages
    // 先给每条老消息算好isSelf（左右位置），头像不动，直接用消息里自带的
    const myOpenid = getApp().globalData.openid
    olderMsgs = olderMsgs.map(msg => {
      msg.isSelf = msg.openid === myOpenid
      return msg
    })
    // 第二步：插入更早的消息
    this.setData({
      messageList: [...olderMsgs, ...this.data.messageList],
      hasMore: res.result.data.hasMore,
      loadingMore: false
    })
    // 第三步：渲染完拿新的总高度，把滚动距离往上加差值，屏幕完全不动
    if (olderMsgs.length > 0) {
      setTimeout(() => {
        wx.createSelectorQuery().in(this).select('.chat-scroll').scrollOffset(res => {
          const added = res.scrollHeight - oldPos.scrollHeight
          this.setData({ scrollTop: oldPos.scrollTop + added, scrollAnimation: false })
        }).exec()
      }, 50)
    }
  },

  // 打开搜索弹窗
  // 切回前台立刻重启轮询
  onShow() {
    if (!this.data.friendOpenid) return
    if (this.timer) clearInterval(this.timer)
    // 进入聊天页立刻标记一次已读
    wx.cloud.callFunction({
      name: 'login',
      data: { action: 'markPrivateRead', friendOpenid: this.data.friendOpenid }
    })
    this.loadMessages()
    // 轮询只拉消息，不每2秒标记已读，避免后台自动清未读
    this.timer = setInterval(() => {
      this.loadMessages()
    }, 2000)
  },

  onShowSearch() {
    this.setData({ showSearch: true })
  },

  // 关闭搜索弹窗
  onHideSearch() {
    this.setData({ showSearch: false, searchKey: '', searchResults: [] })
  },

  // 输入搜索关键词，加防抖，不打断输入法
  onSearchInput(e) {
    const key = e.detail.value
    this.setData({ searchKey: key })
    if (this.searchTimer) clearTimeout(this.searchTimer)
    if (!key.trim()) {
      this.setData({ searchResults: [] })
      return
    }
    this.searchTimer = setTimeout(async () => {
      const res = await wx.cloud.callFunction({
        name: 'login',
        data: {
          action: 'searchPrivateMessages',
          friendOpenid: this.data.friendOpenid,
          keyword: key.trim()
        }
      })
      if (res.result.success) {
        this.setData({ searchResults: res.result.data })
      }
    }, 300)
  },

  // 点击搜索结果，定位到对应的消息
  onLocateMessage(e) {
    const msgId = e.currentTarget.dataset.id
    this.onHideSearch()
    // 先检查这条消息是不是已经在当前列表里
    const exist = this.data.messageList.find(m => m._id === msgId)
    if (exist) {
      // 已经加载了，直接滚动过去，scrollIntoView是wxml绑定的定位字段
      wx.nextTick(() => {
        this.setData({ scrollIntoView: `msg-${msgId}` })
      })
      return
    }
    // 没加载的话，提示先加载更多
    wx.showToast({ title: '请先上滑加载更多历史消息', icon: 'none' })
  },

  async onLoad(options) {
    const app = getApp()
    // 立刻从全局缓存读自己的openid，不用等云函数，这样渲染缓存消息的时候就知道哪些是自己的，不会左右错位
    const myOpenid = app.globalData.openid || ''
    // 立刻用传过来的好友信息渲染顶部栏，不用等云函数加载
    const initAvatar = options.friendAvatar ? decodeURIComponent(options.friendAvatar) : ''
    // 先读本地缓存的这个好友的聊天记录，立刻渲染，不会空白等待
    const cachedMessages = app.globalData.chatCache[options.friendOpenid] || []
    // 渲染缓存消息的时候，立刻把所有头像替换成最新的有效链接，不用缓存里过期的旧头像url
    // 图片消息的临时链接也会过期，缓存的图片消息先不加载旧链接，等云函数返回最新的有效链接再显示
    const myAvatar = app.globalData.userInfo?.avatarUrl || ''
    const renderMessages = cachedMessages.map(msg => {
      const baseInfo = { ...msg }
      if (msg.openid === myOpenid) {
        baseInfo.avatarUrl = myAvatar
      } else {
        baseInfo.avatarUrl = initAvatar
      }
      // 图片消息先清空旧链接，避免加载过期的临时链接报错
      if (msg.type === 'image') {
        baseInfo.content = ''
      }
      return baseInfo
    })
    // 先读本地缓存的聊天记录，立刻渲染，做到秒开
    const cacheKey = `chat_cache_${options.friendOpenid}`
    const cachedMessages = wx.getStorageSync(cacheKey) || []
    this.setData({
      friendOpenid: options.friendOpenid,
      friendName: options.friendName,
      friendAvatar: initAvatar,
      myOpenid: myOpenid,
      messageList: cachedMessages.length > 0 ? cachedMessages : renderMessages,
      scrollTop: 99999999
    })
    wx.setNavigationBarTitle({ title: options.friendName })
    // 所有请求并行发起，不用一个等一个，大幅缩短加载时间
    const [openidRes, userRes, myRes] = await Promise.all([
      wx.cloud.callFunction({ name: 'login', data: { action: 'getOpenid' } }),
      wx.cloud.callFunction({
        name: 'login',
        data: { action: 'getUserPublicInfo', targetOpenid: options.friendOpenid }
      }),
      wx.cloud.callFunction({ name: 'login', data: { action: 'getMyProfile' } })
    ])
    this.setData({ myOpenid: openidRes.result.openid })
    // 拿到好友信息之后更新昵称，头像只有当顶部的头像加载失败的时候才更新，避免闪
    if (userRes.result.success) {
      const myRemarks = myRes.result.data.friendRemarks || {}
      const displayName = myRemarks[options.friendOpenid] || options.friendName
      const updateData = { friendName: displayName }
      // 只有当前头像为空的时候才用云函数返回的新头像，否则不更新，避免头像闪
      if (!this.data.friendAvatar) {
        updateData.friendAvatar = userRes.result.data.userInfo.avatarUrl
      }
      this.setData(updateData)
      wx.setNavigationBarTitle({ title: displayName })
    }
    // 直接拉聊天消息，不用等其他请求完成
    this.loadMessages()
    // 标记已读的请求发出去就不管了，不阻塞页面
    wx.cloud.callFunction({
      name: 'login',
      data: { action: 'markPrivateRead', friendOpenid: this.data.friendOpenid }
    })
    // 双保险：2秒轮询兜底 + 实时监听加速，消息秒到还不会漏
    this.timer = setInterval(() => {
      this.loadMessages()
      wx.cloud.callFunction({
        name: 'login',
        data: { action: 'markPrivateRead', friendOpenid: this.data.friendOpenid }
      })
    }, 2000)
    // 实时监听：新消息进来立刻刷新，不用等2秒轮询
    const db = wx.cloud.database()
    try {
      this.watcher = db.collection('private_messages')
        .where(db.command.or([
          { fromOpenid: this.data.myOpenid, toOpenid: this.data.friendOpenid },
          { fromOpenid: this.data.friendOpenid, toOpenid: this.data.myOpenid }
        ]))
        .watch({
          onChange: (snapshot) => {
            if (snapshot.docChanges.length > 0) {
              // 实时收到新消息，立刻拉取，延迟50ms等消息落库
              setTimeout(() => {
                this.loadMessages()
                wx.cloud.callFunction({
                  name: 'login',
                  data: { action: 'markPrivateRead', friendOpenid: this.data.friendOpenid }
                })
              }, 50)
            }
          },
          onError: (err) => {
            // 实时连接断了也没关系，2秒轮询兜底正常跑
            console.log('实时连接断开，轮询兜底', err)
          }
        })
    } catch(e) {
      console.log('实时监听启动失败，轮询正常运行')
    }
  },

  // 顶部栏点击，跳转到好友主页
  onGoUserProfile() {
    wx.navigateTo({
      url: `/pages/user-profile/user-profile?openid=${this.data.friendOpenid}`
    })
  },

  // 点击聊天消息里的头像，跳转到对应用户主页
  onClickAvatar(e) {
    const openid = e.currentTarget.dataset.openid
    wx.navigateTo({
      url: `/pages/user-profile/user-profile?openid=${openid}`
    })
  },

  async loadMessages() {
    const res = await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'getPrivateMessages',
        friendOpenid: this.data.friendOpenid
      }
    })
    if (!res.result.success) return
    const app = getApp()
    const newMsgs = res.result.data.messages
    // 强制固定头像，每次更新都用正确的己方/对方头像，不会闪、不会乱
    newMsgs.forEach(msg => {
      if (msg.openid === this.data.myOpenid) {
        msg.avatarUrl = app.globalData.userInfo?.avatarUrl || ''
      } else {
        msg.avatarUrl = this.data.friendAvatar || ''
      }
    })
    // 第一次加载，全量渲染
    if (this.data.messageList.length === 0) {
      this.setData({ messageList: newMsgs })
      this.lastServerLastId = newMsgs.length >0 ? newMsgs[newMsgs.length-1]._id : ''
      return
    }
    // 先过滤掉本地临时消息，拿到已经同步到服务器的旧消息
    const oldServerMsgs = this.data.messageList.filter(m => !m._id.startsWith('temp_'))
    const oldLastId = oldServerMsgs.length >0 ? oldServerMsgs[oldServerMsgs.length-1]._id : ''
    const newLastId = newMsgs.length >0 ? newMsgs[newMsgs.length-1]._id : ''
    // 没有新消息，直接return，不碰页面
    if (oldLastId === newLastId) {
      return
    }
    // 有新消息，只追加/替换，旧节点完全不碰
    const updateData = {}
    let baseIndex = oldServerMsgs.length
    let addedMsgs = []
    // 如果列表最后一条是我们刚发的临时消息
    if (this.data.messageList[this.data.messageList.length-1]._id.startsWith('temp_')) {
      const tempMsg = this.data.messageList[this.data.messageList.length-1]
      // 在服务器新消息里找到我们刚发的这条真实消息（自己发的，同类型）
      const realMsgIdx = newMsgs.findIndex(m => 
        m.openid === this.data.myOpenid && m.type === tempMsg.type
      )
      if (realMsgIdx >= 0) {
        // 偷偷只把临时消息的id换成真实id，其他所有字段完全不动，屏幕上一点变化都没有，不闪
        updateData[`messageList[${this.data.messageList.length-1}]._id`] = newMsgs[realMsgIdx]._id
        // 这条真实消息已经处理了，剩下的新消息（对方发的）再追加
        addedMsgs = newMsgs.slice(realMsgIdx +1)
        baseIndex = this.data.messageList.length
      } else {
        // 临时消息还没同步到服务器，正常处理
        baseIndex = this.data.messageList.length
        const newStartIdx = newMsgs.findIndex(m => m._id === oldLastId) +1
        addedMsgs = newMsgs.slice(newStartIdx)
      }
    } else {
      // 没有临时消息，正常追加对方新消息
      const newStartIdx = newMsgs.findIndex(m => m._id === oldLastId) +1
      addedMsgs = newMsgs.slice(newStartIdx)
    }
    // 把剩下的新消息（对方发的）追加到末尾
    addedMsgs.forEach((msg, idx) => {
      updateData[`messageList[${baseIndex + idx}]`] = msg
    })
    this.setData(updateData)
    this.lastServerLastId = newLastId
    // 存缓存
    const cacheKey = `chat_cache_${this.data.friendOpenid}`
    wx.setStorageSync(cacheKey, newMsgs)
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
  },

  // 监听滚动，只记录当前滚动位置判断是否在底部，不频繁setData
  onScroll(e) {
    // 实时存用户当前真实的滚动位置
    this.currentRealScrollTop = e.detail.scrollTop
    const isAtBottom = e.detail.scrollHeight - e.detail.scrollTop < 1500
    this.isAtBottom = isAtBottom
  },

  onInput(e) {
    this.setData({ inputValue: e.detail.value })
  },

  async sendMsg() {
    const content = this.data.inputValue.trim()
    if (!content) return
    // 立刻显示临时消息，和群聊一模一样的字段
    const tempMsg = {
      _id: 'temp_' + Date.now(),
      openid: this.data.myOpenid,
      nickName: '我',
      avatarUrl: getApp().globalData.userInfo?.avatarUrl || '',
      content,
      type: 'text',
      createdAt: new Date()
    }
    this.setData({
      messageList: [...this.data.messageList, tempMsg],
      inputValue: '',
      scrollTop: 99999999
    })
    // 滚到底之后立刻把scrollTop重置为0，之后更新消息列表不会自动滚到底，避免闪烁
    setTimeout(() => {
      this.setData({ scrollTop: 0 })
    }, 200)
    const sendRes = await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'sendPrivateMessage',
        friendOpenid: this.data.friendOpenid,
        content
      }
    })
    // 发消息失败（不是好友），把临时消息从列表删掉，弹出提示
    if (!sendRes.result.success) {
      const msgIndex = this.data.messageList.findIndex(m => m._id === tempMsg._id)
      if (msgIndex >= 0) {
        const newList = [...this.data.messageList]
        newList.splice(msgIndex, 1)
        this.setData({ messageList: newList })
      }
      wx.showToast({ title: sendRes.result.message || '你们还不是好友，无法发送消息', icon: 'none' })
      return
    }
    // 替换临时消息id
    const realId = sendRes.result.data?._id
    if (realId) {
      const idx = this.data.messageList.findIndex(m => m._id === tempMsg._id)
      if (idx >= 0) {
        this.setData({ [`messageList[${idx}]._id`]: realId })
      }
    }
    // 发完消息立刻把最新列表存到本地缓存，下次进来直接显示新消息，不用等加载
    const app = getApp()
    app.globalData.chatCache[this.data.friendOpenid] = this.data.messageList
    wx.setStorageSync('chatCache', app.globalData.chatCache)
  },

  // 退出聊天页的时候，把所有和这个好友的未读消息都标记为已读
  async markAllRead() {
    await wx.cloud.callFunction({
      name: 'login',
      data: { action: 'markPrivateRead', friendOpenid: this.data.friendOpenid }
    })
  },

  onHide() {
    clearInterval(this.timer)
    this.markAllRead()
  },

  onUnload() {
    clearInterval(this.timer)
    this.markAllRead()
  }
})
