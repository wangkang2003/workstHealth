// pages/add-schedule/add-schedule.js
const { ARK_API_KEY } = require('../../config/ark')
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

      // 2. 上传图片到云存储，生成可访问的临时URL
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath: `schedules/ocr_${Date.now()}.png`,
        filePath: tempFilePath
      })
      // 拿到图片的临时可访问URL
      const tempUrlRes = await wx.cloud.getTempFileURL({
        fileList: [uploadRes.fileID]
      })
      const imageUrl = tempUrlRes.fileList[0].tempFileURL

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

      // 3. 直接把图片传给豆包视觉模型，一步到位识别并解析成结构化日程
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
              content: [
                {
                  type: 'image_url',
                  image_url: { url: imageUrl }
                },
                {
                  type: 'text',
                  text: `这是用户的工作日程截图，请提取里面所有的今日日程，每个日程要包含：
1.  日程名称
2.  开始时间（格式HH:MM）
3.  结束时间（格式HH:MM）
4.  日程等级，严格按照用户自己设置的偏好来划分：
    - 属于以下关键词的日程设为silent（勿扰）：${JSON.stringify(userLevelItems.silent)}
    - 属于以下关键词的日程设为light（轻提醒）：${JSON.stringify(userLevelItems.light)}
    - 属于以下关键词的日程设为active（可活动）：${JSON.stringify(userLevelItems.active)}
    如果日程名称里包含某个等级的关键词，就归到对应等级，其他不确定的默认归为light

只返回标准JSON数组，不要返回任何其他解释文字，格式为：[{"name":"部门会议","startTime":"09:00","endTime":"10:30","level":"silent"}]`
                }
              ]
            }],
            temperature: 0.3
          },
          success: (res) => resolve(res),
          fail: (err) => reject(err)
        })
      })

      const aiContent = aiRes.data.choices[0].message.content
      const jsonMatch = aiContent.match(/\[[\s\S]*\]/)
      let parsedSchedules = []
      if (jsonMatch) {
        parsedSchedules = JSON.parse(jsonMatch[0])
      }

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
      // 直接请求火山方舟API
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
              content: `你是工位健康助手，根据用户情况生成今天的健康提醒任务：
【用户基础信息】
- 体重：${userInfo.weight || 50}kg
- 上班时间：${userInfo.workStart || '09:00'}，下班时间：${userInfo.workEnd || '18:00'}
- 当天日程列表：${JSON.stringify(scheduleItems)}
【日程类型规则】
1.  日程的level值为"silent"的日程时间段：不安排任何健康提醒任务，绝对不要在这个时间段内出现任务
2.  日程的level值为"light"的日程时间段：可以安排喝水任务，但是不要安排起身拉伸、远眺这类需要离开座位的活动类任务
3.  日程的level值为"active"的日程时间段：可以正常安排所有类型的健康任务
【任务生成规则】
1.  要结合日程和上述日程类型规则来给上班的用户生成喝水任务、远眺任务、起身活动任务、颈椎放松任务
2.  喝水任务是主线，均匀分布在全天工作时间里，总次数=全天总水量/200ml，全天总水量=用户体重*30ml
3.  起身活动、远眺、颈椎放松这些任务不要安排在上午和下午的刚上班时间，要安排在上班一段时间真正需要休息时
4.  不需要把每个起身活动、远眺、颈椎放松都拆成单独的任务，直接合并到相邻的喝水任务里，比如"喝一杯水，顺便远眺2分钟"，同一个任务可以同时包含喝水、远眺、拉伸等多个动作，不要单独弹出多个任务打扰用户
5.  全天只需要搭配5-6个合并了其他任务的喝水任务，剩下的就是纯喝水任务，总任务数控制在10个左右，不要太碎
6.  参考昨天用户采纳的AI建议：“${lastSuggestion}”，生成今天的任务时按照建议调整任务数量、时间安排和动作类型
【输出要求】
只返回标准JSON数组，每个任务字段为：{"time":"HH:MM","type":"water","title":"任务标题","desc":"合并后的完整任务描述","duration":"总时长分钟"}
任务标题要求生动具体，根据时间段和动作起名字，比如"晨间补水+远眺放松""午后补水+颈椎放松""下午补水+起身拉伸"，禁止使用"喝水提醒""活动提醒"这种生硬的模板化标题，不要返回任何其他解释文字。`
            }],
            temperature: 0.7
          },
          success: (res) => resolve(res),
          fail: (err) => reject(err)
        })
      })
      const aiContent = aiRes.data.choices[0].message.content
      const jsonMatch = aiContent.match(/\[[\s\S]*\]/)
      let aiTasks = []
      if (jsonMatch) {
        aiTasks = JSON.parse(jsonMatch[0])
      }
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
