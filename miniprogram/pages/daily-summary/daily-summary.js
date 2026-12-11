// pages/daily-summary/daily-summary.js
Page({
  data: {
    completedCount: 0,
    totalCount: 0,
    progressPercent: 0,
    waterDone: 0,
    waterTotal: 0,
    waterAmount: 0,
    eyeDone: 0,
    eyeTotal: 0,
    stretchDone: 0,
    stretchTotal: 0,
    doneTasks: [],
    uncompletedTasks: [],
    suggestion: '',
    tomorrowSuggestion: '',
    generating: false,
    aiSuggestion: '',
    showActionButtons: false
  },

  async onLoad() {
    this.loadSummary()
    // 从数据库拉取已经保存的AI建议，重新进页面就显示出来
    try {
      const res = await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'getLastSuggestion' }
      })
      if (res.result.data.suggestion) {
        this.setData({ aiSuggestion: res.result.data.suggestion })
      }
    } catch (err) {
      console.error('拉取AI建议失败', err)
    }
  },

  async loadSummary() {
    try {
      const res = await wx.cloud.callFunction({ name: 'task', data: { action: 'getDailySummary' } })
      if (res.result && res.result.success) {
        const data = res.result.data
        // 计算完成的任务列表
        const tasksRes = await wx.cloud.callFunction({ name: 'task', data: { action: 'getTodayTasks' } })
        let doneTasks = []
        let uncompletedTasks = []
        let waterAmount = 0
        if (tasksRes.result && tasksRes.result.success) {
          const allTasks = tasksRes.result.data.tasks || []
          doneTasks = allTasks.filter(t => t.status === 'done')
          // 传给 AI 的应该是没做完的任务，这里之前误传成了已完成的
          uncompletedTasks = allTasks.filter(t => t.status !== 'done').map(t => t.title)
          // 含喝水动作的任务都计入饮水量，合并任务按用户实际选的水量累计
          waterAmount = doneTasks
            .filter(t => (t.hasWater !== undefined ? t.hasWater : t.type === 'water'))
            .reduce((sum, t) => sum + (Number(t.waterAmount) || 200), 0)
        }

        // 生成今日总结
        let suggestion = ''
        if (data.progressPercent === 100) {
          suggestion = '太棒了！今天所有健康任务都完成了，自律的你最帅！'
        } else if (data.progressPercent >= 80) {
          suggestion = '今天表现很不错，只差一点点就全部完成了，明天继续冲！'
        } else if (data.progressPercent >= 50) {
          suggestion = '今天完成了一半多的任务，整体还可以，明天再加把劲！'
        } else {
          suggestion = '今天完成的任务有点少哦，健康是革命的本钱，明天记得多照顾自己～'
        }
        if (waterAmount < 1000) {
          suggestion += ` 今天一共喝了${waterAmount}ml水，还没到1000ml，明天记得多喝几杯哦。`
        } else {
          suggestion += ` 今天喝了${waterAmount}ml水，水分补充很到位！`
        }

        // 生成明日建议
        let tomorrowSuggestion = '明天可以继续保持今天的节奏，把喝水和远眺的时间稍微往前调一点，放在工作间隙，更容易完成。'
        if (data.progressPercent < 50) {
          tomorrowSuggestion = '今天完成率不高，明天我帮你把任务数量减少2个，时间安排得更宽松一点，保证能完成。'
        }
        if (waterAmount < 1000) {
          tomorrowSuggestion += ' 明天我会多安排一次下午喝水提醒，帮你达到每日推荐饮水量。'
        }

        this.setData({
          completedCount: data.done,
          totalCount: data.total,
          progressPercent: data.progressPercent,
          waterDone: data.water.done,
          waterTotal: data.water.total,
          waterAmount,
          eyeDone: data.eye.done,
          eyeTotal: data.eye.total,
          stretchDone: data.stretch.done,
          stretchTotal: data.stretch.total,
          doneTasks,
          uncompletedTasks,
          suggestion,
          tomorrowSuggestion
        })
      }
    } catch (err) {
      console.error('加载总结失败', err)
    }
  },

  // 生成明日个性化建议并采纳
  async onGenerateTomorrowSuggestion() {
    if (this.data.generating) return
    this.setData({ generating: true })
    try {
      wx.showLoading({ title: 'AI分析近7天数据中...', mask: true })
      // 1. 拉取最近7天的完成历史数据
      const weeklyRes = await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'getWeeklySummary' }
      })
      const weeklyData = weeklyRes.result.data || []

      wx.showLoading({ title: 'AI生成建议中...', mask: true })
      // 2. 通过云函数代理调用大模型，Key 不下发到前端
      const aiRes = await wx.cloud.callFunction({
        name: 'ai',
        data: {
          action: 'dailySuggestion',
          todayStats: {
            progressPercent: this.data.progressPercent,
            waterDone: this.data.waterDone,
            waterTotal: this.data.waterTotal,
            waterAmount: this.data.waterAmount,
            eyeDone: this.data.eyeDone,
            eyeTotal: this.data.eyeTotal,
            stretchDone: this.data.stretchDone,
            stretchTotal: this.data.stretchTotal,
            uncompletedTasks: this.data.uncompletedTasks || []
          },
          weeklyData
        }
      })
      if (!aiRes.result.success) throw new Error(aiRes.result.message || '生成建议失败')
      const suggestion = aiRes.result.data.suggestion
      wx.hideLoading()
      // 把AI返回的建议显示在页面模块里，显示操作按钮
      this.setData({ aiSuggestion: suggestion, showActionButtons: true })
    } catch (err) {
      console.error('生成建议失败', err)
      wx.hideLoading()
      wx.showToast({ title: '生成失败，请重试', icon: 'none' })
    }
    this.setData({ generating: false })
  },

  // 用户采纳建议，存到数据库
  async onAcceptSuggestion() {
    wx.showLoading({ title: '保存中...', mask: true })
    await wx.cloud.callFunction({
      name: 'task',
      data: {
        action: 'saveDailySuggestion',
        suggestion: this.data.aiSuggestion
      }
    })
    wx.hideLoading()
    wx.showToast({ title: '已采纳，明日生成任务时自动参考', icon: 'success' })
    // 操作完之后，按钮变回生成按钮，保留建议文字显示
    this.setData({ showActionButtons: false })
  },

  // 用户不采纳，按钮变回生成按钮，保留建议文字显示
  onRejectSuggestion() {
    this.setData({ showActionButtons: false })
  },

  // 跳转到历史数据页
  goHealthHistory() {
    wx.navigateTo({ url: '/pages/health-history/health-history' })
  },

  // 返回首页
  onBackHome() {
    wx.navigateBack()
  }
})
