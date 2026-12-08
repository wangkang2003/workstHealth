// pages/task-confirm/task-confirm.js
Page({
  data: {
    taskId: '',
    taskInfo: {},
    loaded: false,
    showSkipReason: false,
    skipReasons: ['工作太忙', '正在开会', '忘记了', '其他原因'],
    selectedWater: 200,
    waterOptions: [100, 200, 300, 500]
  },

  onLoad(options) {
    if (options.taskId) {
      this.setData({ taskId: options.taskId })
      this.loadTaskInfo(options.taskId)
    }
  },

  // 加载任务详情
  async loadTaskInfo(taskId) {
    try {
      const res = await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'getTodayTasks' }
      })
      if (res.result && res.result.success) {
        const tasks = res.result.data.tasks || []
        // 兼容没有id的默认任务，按索引匹配
        const task = tasks.find(t => (t._id || t.taskId || t.index) === taskId) || tasks[taskId] || tasks[0]
        if (task) {
          // 自动根据任务标题和描述识别真实类型
          const content = (task.title + (task.desc || '')).toLowerCase()
          let realType = 'water'
          let icon = '💧'
          let desc = '补充水分，保持活力'
          if (content.includes('远眺') || content.includes('看窗外') || content.includes('眼睛')) {
            realType = 'eye'
            icon = '👀'
            desc = '喝口水，顺便看看窗外远处，放松眼睛'
          } else if (content.includes('颈椎') || content.includes('脖子') || content.includes('转头')) {
            realType = 'neck'
            icon = '🧘'
            desc = '喝口水，慢慢转动脖子，放松颈椎'
          } else if (content.includes('拉伸') || content.includes('起身') || content.includes('扭腰') || content.includes('扩胸')) {
            realType = 'stretch'
            icon = '🚶'
            desc = '喝口水，站起来拉伸一下身体'
          }
          this.setData({
            taskInfo: { ...task, realType, icon, desc },
            loaded: true
          })
          return
        }
      }
    } catch (err) {
      console.error('加载任务详情失败', err)
    }
    // 找不到任务也直接加载完成，不卡加载
    this.setData({ loaded: true })
  },

  // 选择水量
  onSelectWater(e) {
    this.setData({ selectedWater: e.currentTarget.dataset.amount })
  },

  // 完成任务
  onComplete() {
    // 用户点击完成按钮的瞬间，立刻弹出订阅授权，攒一条发送额度
    const tmplId = 'reGWyLC4ret-XCkEXlcr0k0JRYvglJo7AxEstwA1zqI'
    wx.requestSubscribeMessage({
      tmplIds: [tmplId],
      success: (res) => {
        // 授权成功之后再提交完成任务
        this.doComplete()
      },
      fail: (err) => {
        // 用户拒绝授权也直接完成任务，不阻塞
        this.doComplete()
      }
    })
  },

  // 真正提交完成任务
  async doComplete() {
    wx.showLoading({ title: '提交中...' })
    try {
      // 喝水任务，传水量过去（所有合并的任务都带喝水动作，都传默认200ml水量）
      const extraData = { waterAmount: this.data.selectedWater }
      
      await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'complete', taskId: this.data.taskId, ...extraData }
      })
      wx.hideLoading()
      // 任务完成轻震动反馈
      wx.vibrateShort({ type: 'light' })
      // 完成提示
      wx.showToast({ title: `喝了${this.data.selectedWater}ml，真棒！+10积分`, icon: 'success' })
      
      setTimeout(() => wx.navigateBack(), 1000)
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '操作失败', icon: 'none' })
    }
  },

  // 延后5分钟
  async onPostpone() {
    // 先请求订阅消息
    const tmplId = 'reGWyLC4ret-XCkEXlcr0k0JRYvglJo7AxEstwA1zqI'
    wx.requestSubscribeMessage({
      tmplIds: [tmplId]
    })

    try {
      await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'postpone', taskId: this.data.taskId }
      })
      wx.showToast({ title: '5分钟后再提醒你', icon: 'none' })
      
      setTimeout(() => wx.navigateBack(), 1000)
    } catch (err) {
      wx.showToast({ title: '设置失败', icon: 'none' })
    }
  },

  // 点击跳过，显示原因选择
  onSkipClick() {
    this.setData({ showSkipReason: true })
  },

  // 选择跳过原因
  async onSkipReasonSelect(e) {
    const reason = e.currentTarget.dataset.reason
    
    // 先请求订阅消息
    const tmplId = 'reGWyLC4ret-XCkEXlcr0k0JRYvglJo7AxEstwA1zqI'
    wx.requestSubscribeMessage({
      tmplIds: [tmplId]
    })

    wx.showLoading({ title: '提交中...' })
    try {
      await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'skip', taskId: this.data.taskId, reason }
      })
      wx.hideLoading()
      wx.showToast({ title: '已跳过', icon: 'none' })
      
      setTimeout(() => wx.navigateBack(), 800)
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '操作失败', icon: 'none' })
    }
  }
})
