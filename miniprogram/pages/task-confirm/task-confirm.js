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
          // 含喝水动作才让用户选水量；图标和首页保持一致：带了别的动作就显示那个动作
          const hasWater = task.hasWater !== undefined ? !!task.hasWater : task.type === 'water'
          const hasEye = task.hasEye !== undefined ? !!task.hasEye : task.type === 'eye'
          const hasStretch = task.hasStretch !== undefined
            ? !!task.hasStretch
            : (task.type === 'stretch' || task.type === 'neck')
          const iconMap = { water: '💧', eye: '👀', stretch: '🚶', neck: '🧘' }
          let iconType = 'water'
          if (hasEye) iconType = 'eye'
          else if (hasStretch) iconType = task.type === 'neck' ? 'neck' : 'stretch'
          this.setData({
            taskInfo: {
              ...task,
              realType: iconType,
              icon: iconMap[iconType] || '💧',
              hasWater,
              // 优先展示任务自己的描述，不再统一覆盖成模板文案
              desc: task.desc || '补充水分，保持活力'
            },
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
  async onComplete() {
    // 用户点击完成按钮的瞬间，立刻弹出订阅授权，攒一条发送额度
    await this.requestSubscribe()
    // 授权或拒绝都继续提交任务，不阻塞
    this.doComplete()
  },

  // 一次性订阅：授权通过就立刻攒一条额度。
  // 云端 sendReminders 会检查 subscribeCount，额度为 0 直接跳过发送，
  // 所以这里不 +1 的话，用户在确认页授权再多次也收不到提醒。
  requestSubscribe() {
    const tmplId = 'reGWyLC4ret-XCkEXlcr0k0JRYvglJo7AxEstwA1zqI'
    return new Promise((resolve) => {
      wx.requestSubscribeMessage({
        tmplIds: [tmplId],
        success: async (res) => {
          if (res[tmplId] === 'accept') {
            try {
              await wx.cloud.callFunction({
                name: 'login',
                data: { action: 'addSubscribeCount' }
              })
            } catch (err) {
              console.error('攒订阅额度失败', err)
            }
          }
          resolve()
        },
        fail: (err) => {
          console.error('订阅授权失败', err)
          resolve()
        }
      })
    })
  },

  // 真正提交完成任务
  async doComplete() {
    wx.showLoading({ title: '提交中...' })
    try {
      // 只有包含喝水动作的任务才把水量传给云端，纯远眺/纯拉伸的任务不记水量
      const extraData = {}
      if (this.data.taskInfo.hasWater) {
        extraData.waterAmount = this.data.selectedWater
      }
      
      await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'complete', taskId: this.data.taskId, ...extraData }
      })
      wx.hideLoading()
      // 任务完成轻震动反馈
      wx.vibrateShort({ type: 'light' })
      // 完成提示按任务是否含喝水区分，纯远眺的任务不会说"喝了多少水"
      const toastTitle = this.data.taskInfo.hasWater
        ? `喝了${this.data.selectedWater}ml，真棒！+10积分`
        : '完成啦，+10积分'
      wx.showToast({ title: toastTitle, icon: 'success' })
      
      setTimeout(() => wx.navigateBack(), 1000)
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '操作失败', icon: 'none' })
    }
  },

  // 延后5分钟
  async onPostpone() {
    // 延后提醒同样需要一条订阅额度，先攒再提交
    await this.requestSubscribe()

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
    
    // 跳过也先攒一条额度，保证下次提醒还有配额可用
    await this.requestSubscribe()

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
