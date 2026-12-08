// pages/daily-summary/daily-summary.js
const { ARK_API_KEY } = require('../../config/ark')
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
        let waterAmount = 0
        if (tasksRes.result && tasksRes.result.success) {
          doneTasks = tasksRes.result.data.tasks.filter(t => t.status === 'done')
          // 计算总喝水量
          waterAmount = doneTasks
            .filter(t => t.type === 'water')
            .reduce((sum, t) => sum + (t.waterAmount || 200), 0)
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
      // 2. 调用豆包AI生成个性化建议
      const aiRes = await new Promise((resolve, reject) => {
        wx.request({
          url: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
          method: 'POST',
          timeout: 60000,
          header: {
            'Authorization': 'Bearer ' + ARK_API_KEY,
            'Content-Type': 'application/json'
          },
          data: {
            model: 'ep-20261015123723-c68v2',
            thinking: { type: 'disabled' },
            messages: [{
              role: 'user',
              content: `你是工位健康助手，现在要根据用户今天和最近7天的健康任务完成数据，给出明日的个性化调整建议：
【今天的实时数据】
- 今日任务完成率：${this.data.progressPercent}%
- 今日喝水完成：${this.data.waterDone}/${this.data.waterTotal}，实际喝水量：${this.data.waterAmount}ml
- 今日远眺完成：${this.data.eyeDone}/${this.data.eyeTotal}
- 今日拉伸/颈椎完成：${this.data.stretchDone}/${this.data.stretchTotal}
- 今天没完成的任务：${JSON.stringify(this.data.doneTasks.length > 0 ? this.data.doneTasks.map(t => t.title) : [])}

【最近7天的完成趋势】
${JSON.stringify(weeklyData)}

要求：
1.  先写一段自然语言的整体总结，比如"看了你这一周的完成情况，发现你下午的喝水任务总是容易忘"
2.  然后分3点写具体的明日调整动作，要可执行：比如"明天总任务从11个减到9个、把下午3点的喝水提醒提前到2:30、颈椎任务换成抬头看天花板的简单动作"
3.  语气像朋友一样自然，不要空泛的鸡汤，不要说大道理`
            }],
            temperature: 0.7
          },
          success: (res) => resolve(res),
          fail: (err) => reject(err)
        })
      })
      const suggestion = aiRes.data.choices[0].message.content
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
