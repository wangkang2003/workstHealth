// pages/add-schedule/add-schedule.js
Page({
  data: {
    scheduleList: [],
    showFormFlag: false,
    editingId: '',
    form: {
      name: '',
      startTime: '10:00',
      endTime: '12:00',
      level: 'light'
    },
    levelDesc: '普通办公时段，只安排喝水、远眺等轻提醒'
  },

  levelDescriptions: {
    silent: '重要会议/深度工作，完全不安排提醒',
    light: '普通办公时段，只安排喝水、远眺等轻提醒',
    active: '空闲/午休/通勤，可安排起身活动'
  },

  onLoad() {
    this.loadScheduleList()
  },

  onShow() {
    this.loadScheduleList()
  },

  // 加载今日日程列表
  async loadScheduleList() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'schedule',
        data: { action: 'getToday' }
      })
      if (res.result && res.result.success) {
        this.setData({
          scheduleList: res.result.list || []
        })
      }
    } catch (err) {
      console.error('加载日程失败', err)
    }
  },

  // 显示表单
  showForm() {
    // 获取当前时间
    const now = new Date()
    // 把当前时间取整到半小时，开始时间默认当前时间
    const startH = now.getHours()
    const startM = now.getMinutes() < 30 ? '00' : '30'
    const startTime = `${startH}:${startM}`
    // 结束时间默认开始时间往后1小时
    const endH = Math.min(startH + 1, 23)
    const endTime = `${endH}:${startM}`
    this.setData({
      showFormFlag: true,
      editingId: '',
      form: {
        name: '',
        startTime: startTime,
        endTime: endTime,
        level: 'light'
      },
      levelDesc: this.levelDescriptions.light
    })
  },

  // 隐藏表单
  hideForm() {
    this.setData({ showFormFlag: false })
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({
      [`form.${field}`]: e.detail.value
    })
  },

  onTimeChange(e) {
    const field = e.currentTarget.dataset.field
    const newVal = e.detail.value
    const updateData = { [`form.${field}`]: newVal }
    const { startTime, endTime } = this.data.form
    // 校验结束时间不能早于开始时间
    if (field === 'startTime') {
      // 用户改了开始时间，如果结束时间比新的开始时间早，自动改结束时间为开始时间+1小时
      const [sh, sm] = newVal.split(':').map(Number)
      const [eh, em] = endTime.split(':').map(Number)
      if (eh < sh || (eh === sh && em <= sm)) {
        let newEh = sh + 1
        if (newEh >= 24) newEh = 23
        updateData['form.endTime'] = `${newEh}:${sm.toString().padStart(2,'0')}`
        wx.showToast({ title: '结束时间自动调整为开始后1小时', icon: 'none' })
      }
    }
    if (field === 'endTime') {
      // 用户改了结束时间，如果结束时间比开始时间早，提示并自动改回合法值
      const [sh, sm] = startTime.split(':').map(Number)
      const [eh, em] = newVal.split(':').map(Number)
      if (eh < sh || (eh === sh && em < sm)) {
        wx.showToast({ title: '结束时间不能早于开始时间', icon: 'none' })
        return
      }
    }
    this.setData(updateData)
  },

  selectLevel(e) {
    const level = e.currentTarget.dataset.level
    this.setData({
      'form.level': level,
      levelDesc: this.levelDescriptions[level]
    })
  },

  // 截图识别导入：直接用豆包视觉模型识别图片，跳过微信OCR
  async onOcrImport() {
    try {
      // 1. 选图片
      const chooseRes = await wx.chooseImage({
        count: 1,
        sizeType: ['compressed']
      })
      const tempFilePath = chooseRes.tempFilePaths[0]

      wx.showLoading({ title: 'AI识别截图中...', mask: true })

      // 2. 图片先传到云存储，fileID 交给云函数，云函数自己下载转 base64
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath: `schedules/ocr_${Date.now()}.png`,
        filePath: tempFilePath
      })

      // 拉取用户自己设置的日程等级偏好
      const settingsRes = await wx.cloud.callFunction({
        name: 'login',
        data: { action: 'getRemindSettings' }
      })
      const userLevelItems = settingsRes.result.settings?.levelItems || {
        silent: ['线下会议', '客户拜访', '述职汇报'],
        light: ['线上会议', '写代码', '写文档', '日常办公'],
        active: ['午休', '午饭', '休息']
      }

      // 3. 交给云函数调用视觉模型识别，前端不接触任何 Key
      const aiRes = await wx.cloud.callFunction({
        name: 'ai',
        data: {
          action: 'parseScheduleImage',
          fileID: uploadRes.fileID,
          levelItems: userLevelItems
        }
      })
      if (!aiRes.result.success) throw new Error(aiRes.result.message || '识别失败')
      const parsedSchedules = aiRes.result.data.schedules || []

      if (parsedSchedules.length === 0) {
        wx.hideLoading()
        wx.showToast({ title: '没有识别到有效日程', icon: 'none' })
        return
      }

      // 4. 批量保存解析好的日程到数据库
      for (const s of parsedSchedules) {
        await wx.cloud.callFunction({
          name: 'schedule',
          data: {
            action: 'add',
            data: s
          }
        })
      }

      wx.hideLoading()
      wx.showToast({ title: `成功导入${parsedSchedules.length}条日程`, icon: 'success' })
      this.loadScheduleList()
    } catch (err) {
      console.error('截图导入失败', err)
      wx.hideLoading()
      wx.showToast({ title: '导入失败，请重试', icon: 'none' })
    }
  },

  // 保存日程
  async onSave() {
    const { name, startTime, endTime, level } = this.data.form
    if (!name) {
      wx.showToast({ title: '请填写事项名称', icon: 'none' })
      return
    }

    // 时间校验：结束时间必须晚于开始时间
    if (endTime <= startTime) {
      wx.showToast({ title: '结束时间必须晚于开始时间', icon: 'none' })
      return
    }

    wx.showLoading({ title: '保存中...' })
    try {
      if (this.data.editingId) {
        // 编辑模式，更新
        await wx.cloud.callFunction({
          name: 'schedule',
          data: {
            action: 'update',
            id: this.data.editingId,
            data: { name, startTime, endTime, level }
          }
        })
      } else {
        // 新增模式
        await wx.cloud.callFunction({
          name: 'schedule',
          data: {
            action: 'add',
            data: { name, startTime, endTime, level }
          }
        })
      }
      wx.hideLoading()
      wx.showToast({ title: '保存成功', icon: 'success' })
      this.setData({ showFormFlag: false, editingId: '' })
      this.loadScheduleList()
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '保存失败', icon: 'none' })
    }
  },

  // 编辑日程
  onEdit(e) {
    const item = e.currentTarget.dataset.item
    this.setData({
      editingId: item._id,
      form: {
        name: item.name,
        startTime: item.startTime,
        endTime: item.endTime,
        level: item.level
      },
      levelDesc: this.levelDescriptions[item.level] || this.levelDescriptions.light,
      showFormFlag: true
    })
  },

  // 删除日程
  async onDelete(e) {
    const id = e.currentTarget.dataset.id
    const res = await wx.showModal({
      title: '确认删除',
      content: '确定要删除这条日程吗？'
    })
    if (res.confirm) {
      try {
        await wx.cloud.callFunction({
          name: 'schedule',
          data: { action: 'delete', id }
        })
        wx.showToast({ title: '已删除', icon: 'success' })
        this.loadScheduleList()
      } catch (err) {
        wx.showToast({ title: '删除失败', icon: 'none' })
      }
    }
  },

  // 复制昨天日程
  async onCopyYesterday() {
    wx.showLoading({ title: '复制中...' })
    try {
      const res = await wx.cloud.callFunction({
        name: 'schedule',
        data: { action: 'copyYesterday' }
      })
      wx.hideLoading()
      if (res.result.success) {
        wx.showToast({ title: `已复制${res.result.count}条日程`, icon: 'success' })
        this.loadScheduleList()
      } else {
        wx.showToast({ title: res.result.message || '复制失败', icon: 'none' })
      }
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '复制失败', icon: 'none' })
    }
  },

  // AI生成健康节奏（前端直连火山方舟，和首页逻辑一致）
  async onAIGenerate() {
    wx.showLoading({ title: 'AI生成中...', mask: true })
    try {
      // 从云端拉取最新的用户体重、上下班时间等身体数据，以及昨天保存的AI建议
      const [userRes, lastSuggestionRes] = await Promise.all([
        wx.cloud.callFunction({
          name: 'task',
          data: { action: 'getUserInfo' }
        }),
        wx.cloud.callFunction({
          name: 'task',
          data: { action: 'getLastSuggestion' }
        })
      ])
      const userInfo = userRes.result.data || wx.getStorageSync('userInfo') || {}
      const lastSuggestion = lastSuggestionRes.result.data.suggestion || ''
      // 过滤日程字段，只把AI需要的信息传过去
      const scheduleItems = (this.data.scheduleList || []).map(item => ({
        name: item.name,
        startTime: item.startTime,
        endTime: item.endTime,
        level: item.level
      }))
      // 通过云函数代理调用大模型
      const aiRes = await wx.cloud.callFunction({
        name: 'ai',
        data: { action: 'generateTasks', scheduleItems, userInfo, lastSuggestion }
      })
      if (!aiRes.result.success) throw new Error(aiRes.result.message || 'AI生成失败')
      const aiTasks = aiRes.result.data.tasks || []
      // 把AI生成的任务存到数据库
      if (aiTasks.length > 0) {
        await wx.cloud.callFunction({
          name: 'task',
          data: {
            action: 'saveAIResult',
            tasks: aiTasks.map((t, idx) => ({ ...t, taskId: `ai_${idx}`, status: 'pending' }))
          }
        })
      }
      wx.hideLoading()
      wx.showToast({ title: `AI生成了${aiTasks.length}个任务`, icon: 'success' })
      setTimeout(() => wx.navigateBack(), 1000)
    } catch (err) {
      console.error('AI生成失败', err)
      wx.hideLoading()
      // AI失败自动回退到本地生成
      await wx.cloud.callFunction({ name: 'task', data: { action: 'generateDefault' } })
      wx.showToast({ title: 'AI失败，已用本地方案', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1000)
    }
  }
})
