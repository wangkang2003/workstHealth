Page({
  data: {
    currentYear: 0,
    currentMonth: 0,
    calendarDays: [],
    rangeDays: 7,
    trendData: [],
    selectedDate: '',
    totalStats: {
      totalDone: 0,
      totalDays: 0,
      waterTotal: 0
    },
    monthStats: {
      monthDone: 0,
      monthWater: 0,
      avgRate: '0%'
    },
    doneDays: [],
    allDaily: []
  },

  onLoad() {
    const now = new Date()
    this.setData({
      currentYear: now.getFullYear(),
      currentMonth: now.getMonth() + 1
    })
    this.loadAll()
  },

  // 下拉刷新
  async onPullDownRefresh() {
    await this.loadAll()
    wx.stopPullDownRefresh()
  },

  // 分享页面给好友
  onShareAppMessage() {
    return {
      title: '我的工位健康打卡记录',
      path: '/pages/health-history/health-history'
    }
  },
  // 分享到朋友圈
  onShareTimeline() {
    return {
      title: '我的工位健康打卡记录'
    }
  },

  async loadAll() {
    const res = await wx.cloud.callFunction({
      name: 'task',
      data: { action: 'getHistoryData' }
    })
    if (res.result && res.result.success) {
      const data = res.result.data
      this.setData({
        doneDays: data.doneDays,
        totalStats: data.totalStats,
        allDaily: data.allDaily || []
      })
      this.setData({
        allDaily: data.allDaily || []
      })
      this.calcCalendar()
      this.calcMonthStats()
      this.calcTrend(data.allDaily || [])
    }
  },

  // 计算日历
  calcCalendar() {
    const { currentYear, currentMonth, doneDays } = this.data
    const firstDay = new Date(currentYear, currentMonth - 1, 1).getDay()
    const daysInMonth = new Date(currentYear, currentMonth, 0).getDate()
    const now = new Date()
    const today = now.getDate()
    const todayStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(today).padStart(2,'0')}`
    const days = []
    const emptyCount = firstDay === 0 ? 6 : firstDay - 1
    for (let i = 0; i < emptyCount; i++) {
      days.push({ key: `empty_${i}`, day: '', status: 'empty' })
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${currentYear}-${String(currentMonth).padStart(2,'0')}-${String(d).padStart(2,'0')}`
      let status = ''
      if (dateStr > todayStr) {
        status = 'future'
      } else if (dateStr === todayStr) {
        status = 'today'
      } else if (doneDays.includes(dateStr)) {
        status = 'done'
      }
      days.push({ key: dateStr, day: d, status })
    }
    this.setData({ calendarDays: days })
  },

  // 计算当前选中月份的统计数据
  calcMonthStats() {
    const { currentYear, currentMonth, allDaily } = this.data
    let monthDone = 0
    let monthWater = 0
    let monthDays = 0
    allDaily.forEach(d => {
      const dStr = d.date || ''
      if (dStr.startsWith(`${currentYear}-${String(currentMonth).padStart(2,'0')}`)) {
        monthDone += d.doneCount || 0
        monthWater += d.water || 0
        // 有完成记录的就算打卡1天
        if (d.doneCount > 0) {
          monthDays++
        }
      }
    })
    this.setData({
      monthStats: { monthDone, monthWater, monthDays }
    })
  },

  // 上一个月
  prevMonth() {
    let { currentYear, currentMonth } = this.data
    currentMonth--
    if (currentMonth < 1) {
      currentMonth = 12
      currentYear--
    }
    this.setData({ currentYear, currentMonth })
    this.calcCalendar()
    this.calcMonthStats()
  },

  // 下一个月
  nextMonth() {
    let { currentYear, currentMonth } = this.data
    const now = new Date()
    // 不能超过当前月
    if (currentYear === now.getFullYear() && currentMonth === now.getMonth() + 1) return
    currentMonth++
    if (currentMonth > 12) {
      currentMonth = 1
      currentYear++
    }
    this.setData({ currentYear, currentMonth })
    this.calcCalendar()
    this.calcMonthStats()
  },

  // 选中柱子，在顶部显示数值
  selectDay(e) {
    const item = e.currentTarget.dataset.item
    if (this.data.selectedDate === item.date) {
      this.setData({ selectedDate: '' })
    } else {
      this.setData({ selectedDate: item.date })
    }
  },

  // 切换时间范围
  setRange(e) {
    this.setData({ rangeDays: Number(e.currentTarget.dataset.days) })
    // 重新计算趋势
    this.calcTrend(this.data.allDaily)
  },

  // 计算趋势折线
  calcTrend(allDaily) {
    const { rangeDays } = this.data
    // 生成连续的rangeDays天，从今天往前数
    const days = []
    for (let i = rangeDays - 1; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const dateStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
      const label = d.getDate() + '/' + (d.getMonth() + 1)
      const dayRecord = allDaily.find(r => r.date === dateStr)
      days.push({
        date: dateStr,
        label,
        doneCount: dayRecord ? dayRecord.doneCount : 0,
        water: dayRecord ? dayRecord.water : 0
      })
    }
    // 固定纵轴最大值：任务数20个，喝水量3000ml
    const maxTasks = 20
    const maxWater = 3000
    const trendData = days.map((d, i) => {
      const left = rangeDays === 1 ? 50 : (i / (rangeDays - 1)) * 100
      // 柱子高度按固定最大值计算，范围0-100%
      const taskY = Math.min((d.doneCount / maxTasks) * 100, 100)
      const waterY = Math.min((d.water / maxWater) * 100, 100)
      return { left, taskY, waterY, label: d.label, date: d.date, doneCount: d.doneCount, water: d.water }
    })
    // 计算相邻点之间的连线
    const taskLines = []
    const waterLines = []
    for (let i = 0; i < trendData.length - 1; i++) {
      const a = trendData[i]
      const b = trendData[i+1]
      // 计算蓝色任务线的长度和角度
      const dx = b.left - a.left
      const dy = b.taskY - a.taskY
      const len = Math.sqrt(dx*dx + dy*dy)
      const angle = Math.atan2(dy, dx) * 180 / Math.PI
      taskLines.push({
        left: a.left,
        bottom: a.taskY,
        width: len + '%',
        angle: angle + 'deg'
      })
      // 计算绿色喝水线
      const dyW = b.waterY - a.waterY
      const lenW = Math.sqrt(dx*dx + dyW*dyW)
      const angleW = Math.atan2(dyW, dx) * 180 / Math.PI
      waterLines.push({
        left: a.left,
        bottom: a.waterY,
        width: lenW + '%',
        angle: angleW + 'deg'
      })
    }
    this.setData({ trendData, taskLines, waterLines })
  }
})
