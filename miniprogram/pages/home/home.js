// pages/home/home.js
const app = getApp()
const { ARK_API_KEY } = require('../../config/ark')

Page({
  data: {
    userName: '朋友',
    streakDays: 0,
    todayPoints: 0,
    completedCount: 0,
    totalCount: 0,
    breakTip: '',
    taskList: [],
    scheduleList: [],
    editMode: false,
    showTaskModal: false,
    editingTaskId: '',
    newTask: {
      time: '',
      type: 'water',
      title: ''
    },
    taskTypes: [
      { label: '💧 喝水', value: 'water' },
      { label: '👀 远眺', value: 'eye' },
      { label: '🚶 活动', value: 'stretch' },
      { label: '🧘 颈椎', value: 'neck' }
    ]
  },

  onLoad() {
    this.loadUserData()
    this.loadTodayTasks()
    this.loadTodaySchedules()
    // 每分钟检查一次有没有到点的任务
    this.remindTimer = setInterval(() => {
      this.checkDueTasks()
    }, 60 * 1000)
    // 页面显示的时候也立刻检查一次
    this.onShow(() => {
      this.checkDueTasks()
    })
  },
  onUnload() {
    if (this.remindTimer) clearInterval(this.remindTimer)
  },
  // 检查到点的待完成任务
  checkDueTasks() {
    const now = new Date()
    const nowH = now.getHours()
    const nowM = now.getMinutes()
    const nowMins = nowH * 60 + nowM
    const tasks = this.data.taskList || []
    // 找最近5分钟内到点的待完成任务
    const dueTask = tasks.find(t => {
      if (t.status !== 'pending') return false
      const [tH, tM] = t.time.split(':').map(Number)
      const tMins = tH * 60 + tM
      return Math.abs(tMins - nowMins) <= 2
    })
    if (dueTask) {
      // 检查是否在免打扰时间段
      const settings = wx.getStorageSync('remindSettings') || {}
      const dndList = settings.dndList || []
      const inDnd = dndList.filter(d => d.enabled).some(d => {
        const [dSH, dSM] = d.start.split(':').map(Number)
        const [dEH, dEM] = d.end.split(':').map(Number)
        return nowMins >= dSH*60+dSM && nowMins < dEH*60+dEM
      })
      if (inDnd) return
      // 检查对应类型的提醒是否开启
      if (dueTask.type === 'water' && settings.waterRemind === false) return
      if (dueTask.type === 'eye' && settings.eyeRemind === false) return
      if (dueTask.type === 'stretch' && settings.stretchRemind === false) return
      if (dueTask.type === 'neck' && settings.neckRemind === false) return
      // 弹提醒，按任务类型匹配专属文案，不会所有任务都同一句话
      const taskTitle = dueTask.title || '该活动一下啦'
      let defaultDesc = '坐久了，站起来动一动吧'
      if (dueTask.type === 'water') defaultDesc = '补充水分，保持状态'
      if (dueTask.type === 'eye') defaultDesc = '看看窗外远处，放松眼睛'
      if (dueTask.type === 'stretch') defaultDesc = '站起来拉伸肩颈，避免久坐'
      if (dueTask.type === 'neck') defaultDesc = '慢慢转动脖子，放松僵硬的颈椎'
      const taskDesc = dueTask.desc || defaultDesc
      wx.showModal({
        title: '健康提醒',
        content: `${taskTitle}！${taskDesc}`,
        confirmText: '去完成',
        cancelText: '稍后',
        success: (res) => {
          if (res.confirm) {
            // 点去完成，直接跳转到任务确认页
            const taskId = dueTask._id || dueTask.taskId || tasks.findIndex(t => t === dueTask)
            wx.navigateTo({
              url: `/pages/task-confirm/task-confirm?taskId=${taskId}`
            })
          }
        }
      })
    }
  },

  onReady() {
    // canvas绘制标准操场，根据任务进度定位小人
    const query = wx.createSelectorQuery().in(this)
    query.select('#playgroundCanvas').fields({ node: true, size: true }).exec((res) => {
      if (!res[0]) return
      const canvas = res[0].node
      const ctx = canvas.getContext('2d')
      const dpr = wx.getSystemInfoSync().pixelRatio
      canvas.width = res[0].width * dpr
      canvas.height = res[0].height * dpr
      ctx.scale(dpr, dpr)
      // 保存canvas上下文和尺寸，后面加载完任务后可以重绘
      this.playgroundCtx = ctx
      this.playgroundSize = { w: res[0].width, h: res[0].height }
      // 第一次绘制
      this.drawPlayground()
    })
  },

  // 绘制操场和小人，根据当前任务进度定位
  drawPlayground(targetProgress) {
    if (!this.playgroundCtx) return
    const ctx = this.playgroundCtx
    const { w, h } = this.playgroundSize
    const { completedCount, totalCount } = this.data
    // 进度比例：0~1，任务总数为0时进度为0
    const realProgress = totalCount > 0 ? (completedCount / totalCount) : 0
    // 如果传了目标进度，用动画平滑过渡，否则用真实进度
    const progress = targetProgress !== undefined ? targetProgress : realProgress

    // 路径参数
    const x1 = w*0.3, x2 = w*0.7
    const y1 = h*0.25, y2 = h*0.75, cy = h*0.5
    const r = h*0.25
    const straightLen = x2 - x1
    const arcLen = Math.PI * r
    const totalLen = straightLen*2 + arcLen*2
    const runDist = progress * totalLen // 已经跑完的长度

    ctx.clearRect(0,0,w,h)

    // 先画完整的浅灰色跑道（未完成部分）
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y1)
    ctx.arc(x2, cy, r, -Math.PI/2, Math.PI/2)
    ctx.lineTo(x1, y2)
    ctx.arc(x1, cy, r, Math.PI/2, Math.PI*1.5)
    ctx.strokeStyle = '#e0e0e0'
    ctx.lineWidth = 16
    ctx.stroke()

    // 再画已经完成的亮红色跑道（从起点到小人位置）
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    let remaining = runDist
    if (remaining > 0) {
      const seg = Math.min(remaining, straightLen)
      ctx.lineTo(x1 + seg, y1)
      remaining -= seg
    }
    if (remaining > 0) {
      const seg = Math.min(remaining, arcLen)
      ctx.arc(x2, cy, r, -Math.PI/2, -Math.PI/2 + seg/r)
      remaining -= seg
    }
    if (remaining > 0) {
      const seg = Math.min(remaining, straightLen)
      ctx.lineTo(x2 - seg, y2)
      remaining -= seg
    }
    if (remaining > 0) {
      const seg = Math.min(remaining, arcLen)
      ctx.arc(x1, cy, r, Math.PI/2, Math.PI/2 + seg/r)
      remaining -= seg
    }
    ctx.strokeStyle = '#e8a098'
    ctx.lineWidth = 16
    ctx.stroke()

    // 白色分道虚线
    ctx.beginPath()
    ctx.setLineDash([8,8])
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y1)
    ctx.arc(x2, cy, r, -Math.PI/2, Math.PI/2)
    ctx.lineTo(x1, y2)
    ctx.arc(x1, cy, r, Math.PI/2, Math.PI*1.5)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.setLineDash([])

    // 绿色足球场
    ctx.beginPath()
    ctx.rect(x1+2, h*0.3, x2-x1-4, h*0.4)
    ctx.fillStyle = '#a5d6a7'
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo((x1+x2)/2, h*0.3)
    ctx.lineTo((x1+x2)/2, h*0.7)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.beginPath()
    ctx.arc((x1+x2)/2, cy, r*0.28, 0, Math.PI*2)
    ctx.stroke()
    ctx.strokeRect(x1+2, h*0.38, 25, h*0.24)
    ctx.strokeRect(x2-27, h*0.38, 25, h*0.24)

    // 计算小人当前位置
    let x = x1, y = y1
    let rem = runDist
    if (rem > 0) {
      const seg = Math.min(rem, straightLen)
      x = x1 + seg
      y = y1
      rem -= seg
    }
    if (rem > 0) {
      const seg = Math.min(rem, arcLen)
      const a = -Math.PI/2 + seg/r
      x = x2 + r * Math.cos(a)
      y = cy + r * Math.sin(a)
      rem -= seg
    }
    if (rem > 0) {
      const seg = Math.min(rem, straightLen)
      x = x2 - seg
      y = y2
      rem -= seg
    }
    if (rem > 0) {
      const seg = Math.min(rem, arcLen)
      const a = Math.PI/2 + seg/r
      x = x1 + r * Math.cos(a)
      y = cy + r * Math.sin(a)
    }

    ctx.font = '22px sans-serif'
    // 跑步动作帧交替
    if (progress >= 1) {
      // 全部完成：奖杯
      ctx.fillText('🏆', x-11, y+8)
      // 简单撒花：画几个彩色小圆点，不依赖emoji，所有设备兼容
      ctx.beginPath()
      ctx.arc(x+20, y-15, 3, 0, Math.PI*2)
      ctx.fillStyle = '#ff6b6b'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x-25, y-10, 2.5, 0, Math.PI*2)
      ctx.fillStyle = '#ffd93d'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x+10, y-25, 2, 0, Math.PI*2)
      ctx.fillStyle = '#6bcb77'
      ctx.fill()
    } else if (progress === 0) {
      // 起点站着
      ctx.fillText('🏃', x-11, y+8)
    } else {
      // 跑步中，固定用同一个兼容好的跑步emoji，不会乱码
      ctx.fillText('🏃', x-11, y+8)
    }

    // 保存当前的进度
    this.currentProgress = progress
  },

  // 平滑动画过渡小人位置
  animateToProgress(targetProgress) {
    if (!this.currentProgress) this.currentProgress = 0
    const startProgress = this.currentProgress
    const diff = targetProgress - startProgress
    if (Math.abs(diff) < 0.001) return
    let step = 0
    const totalSteps = 20
    const stepSize = diff / totalSteps
    const timer = setInterval(() => {
      step++
      const current = startProgress + stepSize * step
      this.drawPlayground(current)
      if (step >= totalSteps) {
        clearInterval(timer)
        this.currentProgress = targetProgress
      }
    }, 30)
  },

  onShow() {
    // 每次显示页面时刷新数据
    this.loadUserData()
    this.loadTodayTasks()
    this.loadTodaySchedules()
  },

  // 下拉刷新
  async onPullDownRefresh() {
    await Promise.all([
      this.loadUserData(),
      this.loadTodayTasks(),
      this.loadTodaySchedules()
    ])
    wx.stopPullDownRefresh()
  },
  
  // AI生成今日节奏，用微信云开发内置AI能力，网络100%通
  async onNewAIGenerate() {
    try {
      wx.showToast({ title: '开始调用AI...', icon: 'none' })
      // 先获取今天的日程列表、用户身体数据、以及昨天保存的AI建议
      const [scheduleRes, userRes, lastSuggestionRes] = await Promise.all([
        wx.cloud.callFunction({ name: 'schedule', data: { action: 'getToday' } }),
        wx.cloud.callFunction({ name: 'task', data: { action: 'getUserInfo' } }),
        wx.cloud.callFunction({ name: 'task', data: { action: 'getLastSuggestion' } })
      ])
      const rawScheduleList = scheduleRes.result.list || []
      // 过滤日程字段，只把AI需要的信息传过去，不要把数据库里的_openid、创建时间等无关字段发给AI
      const scheduleItems = rawScheduleList.map(item => ({
        name: item.name,
        startTime: item.startTime,
        endTime: item.endTime,
        level: item.level
      }))
      const userInfo = userRes.result.data || {}
      const lastSuggestion = lastSuggestionRes.result.data.suggestion || ''
      //wx.showToast({ title: '拿到用户数据', icon: 'none' })

      // 直接调用火山方舟，加60秒超时，大模型生成长内容足够返回
      const aiRes = await new Promise((resolve, reject) => {
        wx.request({
          method: 'POST',
          url: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
          timeout: 60000,
          header: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + ARK_API_KEY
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
任务标题要求生动具体，根据时间段和动作起名字，比如"晨间补水+远眺放松""午后补水+颈椎放松""下午补水+起身活动"，禁止使用"喝水提醒""活动提醒"这种生硬的模板化标题，不要返回任何其他解释文字。`
            }],
            temperature: 0.7
          },
          success: (res) => resolve(res),
          fail: (err) => reject(err)
        })
      })

      // 解析AI返回的任务
      const aiContent = aiRes.data.choices[0].message.content
      // 提取JSON部分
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

      await this.loadTodayTasks()
      wx.showToast({ title: `AI生成了${aiTasks.length}个任务`, icon: 'success' })
    } catch (err) {
      console.error('AI生成失败', err)
      // AI失败自动回退到本地生成，不会卡死
      await wx.cloud.callFunction({ name: 'task', data: { action: 'generateDefault' } })
      await this.loadTodayTasks()
      wx.showToast({ title: 'AI失败，已用本地方案', icon: 'none' })
    }
  },

  // 分享给微信好友
  onShareAppMessage() {
    return {
      title: '工位健康：和同事一起告别久坐，互相督促吧',
      path: '/pages/home/home',
      imageUrl: ''
    }
  },

  // 根据时间获取问候语
  getGreeting() {
    const hour = new Date().getHours()
    if (hour >= 6 && hour < 12) {
      return { greeting: '🌅 早上好呀', subGreeting: '新的一天，记得多喝水哦' }
    }
    if (hour >= 12 && hour < 14) {
      return { greeting: '☀️ 中午好呀', subGreeting: '吃完饭别马上坐，站一会吧' }
    }
    if (hour >= 14 && hour < 18) {
      return { greeting: '⛅ 下午好呀', subGreeting: '久坐了，记得起来活动一下' }
    }
    if (hour >= 18 && hour < 22) {
      return { greeting: '🌆 晚上好呀', subGreeting: '今天辛苦啦，放松一下吧' }
    }
    return { greeting: '🌙 夜深啦', subGreeting: '别熬夜了，早点休息哦' }
  },

  // 加载用户数据
  async loadUserData() {
    const greetings = this.getGreeting()

    // 先从全局变量读
    const userInfo = app.globalData.userInfo
    if (userInfo) {
      this.setData({
        greeting: greetings.greeting,
        subGreeting: greetings.subGreeting,
        userName: userInfo.nickName || '朋友',
        streakDays: userInfo.streakDays || 0
      })
    }

    // 再从云端拉最新数据，保证积分是最新的
    try {
      const res = await wx.cloud.callFunction({ name: 'login', data: { action: 'getUserInfo' } })
      if (res.result && res.result.success) {
        const info = res.result.userInfo || {}
        app.globalData.userInfo = info
        this.setData({
          greeting: greetings.greeting,
          subGreeting: greetings.subGreeting,
          userName: info.nickName || '朋友',
          streakDays: info.streakDays || 0
        })
      }
    } catch (err) {
      console.error('拉取用户信息失败', err)
    }
  },

  // 加载今日日程列表
  async loadTodaySchedules() {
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

  // 加载今日任务列表
  async loadTodayTasks() {
    try {
      // 先调用生成默认任务，如果今天没有就自动生成
      await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'generateDefault' }
      })
      // 然后加载任务列表
      const res = await wx.cloud.callFunction({
        name: 'task',
        data: { action: 'getTodayTasks' }
      })
      if (res.result && res.result.success) {
        let tasks = res.result.data.tasks || []
        // 前端强制按时间从早到晚排序，不管云端顺序如何
        tasks.sort((a, b) => {
          const [aH, aM] = a.time.split(':').map(Number)
          const [bH, bM] = b.time.split(':').map(Number)
          return (aH * 60 + aM) - (bH * 60 + bM)
        })
        const todayPoints = res.result.data.todayPoints || 0
        // 自动识别任务真实类型，根据标题和描述选图标，不管AI返回的type是不是water
        const tasksWithIcon = tasks.map(t => {
          const content = (t.title + t.desc).toLowerCase()
          let realType = t.type || 'water'
          let icon = '💧'
          if (content.includes('远眺') || content.includes('看窗外') || content.includes('眼睛') || content.includes('eye')) {
            realType = 'eye'
            icon = '👀'
          } else if (content.includes('颈椎') || content.includes('脖子') || content.includes('转头') || content.includes('neck')) {
            realType = 'neck'
            icon = '🧘'
          } else if (content.includes('拉伸') || content.includes('起身') || content.includes('扭腰') || content.includes('扩胸') || content.includes('活动')) {
            realType = 'stretch'
            icon = '🚶'
          }
          return { ...t, icon, realType }
        })
        const completed = tasksWithIcon.filter(t => t.status === 'done').length
        this.setData({
          taskList: tasksWithIcon,
          completedCount: completed,
          totalCount: tasksWithIcon.length,
          todayPoints: todayPoints
        })
        // 任务数据更新后，小人平滑跑到新位置，不闪现
        const targetProgress = tasksWithIcon.length > 0 ? (completed / tasksWithIcon.length) : 0
        this.animateToProgress(targetProgress)
        // 断签温和提示：今天还没完成任何任务，连续天数为0的时候显示
        let breakTip = ''
        if (completed === 0 && this.data.streakDays === 0) {
          breakTip = '休息了几天，今天回来打卡吧 👋'
        }
        this.setData({ breakTip })
      }
    } catch (err) {
      console.error('加载任务失败', err)
    }
  },

  // 点击任务项，跳转到确认页面
  onTaskTap(e) {
    const { task, index } = e.currentTarget.dataset
    if (task.status !== 'pending') return
    // 有id传id，没有就传索引，兼容默认任务
    const taskId = task._id || task.taskId || index
    wx.navigateTo({
      url: `/pages/task-confirm/task-confirm?taskId=${taskId}`
    })
  },

  // 跳转到添加日程
  goAddSchedule() {
    wx.navigateTo({
      url: '/pages/add-schedule/add-schedule'
    })
  },

  // 跳转到每日总结
  goDailySummary() {
    wx.navigateTo({
      url: '/pages/daily-summary/daily-summary'
    })
  },

  // 切换编辑模式
  toggleEditMode() {
    this.setData({ editMode: !this.data.editMode })
  },

  // 删除任务
  async onDeleteTask(e) {
    const task = e.currentTarget.dataset.task
    wx.showModal({
      title: '确认删除',
      content: `确定要删除「${task.title}」这个任务吗？`,
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '删除中...' })
          try {
            await wx.cloud.callFunction({
              name: 'task',
              data: { action: 'deleteTask', taskId: task._id || task.taskId }
            })
            wx.hideLoading()
            wx.showToast({ title: '已删除', icon: 'success' })
            this.loadTodayTasks()
          } catch (err) {
            wx.hideLoading()
            wx.showToast({ title: '删除失败', icon: 'none' })
          }
        }
      }
    })
  },

  // 打开添加任务弹窗
  onAddTask() {
    this.setData({ 
      showTaskModal: true,
      editingTaskId: '',
      newTask: { time: '', type: 'water', title: '' }
    })
  },

  // 打开修改任务弹窗
  onEditTask(e) {
    const task = e.currentTarget.dataset.task
    this.setData({
      showTaskModal: true,
      editingTaskId: task._id || task.taskId,
      newTask: { time: task.time, type: task.type, title: task.title }
    })
  },

  // 关闭弹窗
  onCloseTaskModal() {
    this.setData({ showTaskModal: false })
  },

  // 选择任务时间
  onNewTaskTime(e) {
    this.setData({ 'newTask.time': e.detail.value })
  },

  // 选择任务类型
  onNewTaskType(e) {
    this.setData({ 'newTask.type': e.currentTarget.dataset.type })
  },

  // 输入任务名称
  onNewTaskTitle(e) {
    this.setData({ 'newTask.title': e.detail.value })
  },

  // 保存任务（新增或修改）
  async onSaveTask() {
    const task = this.data.newTask
    if (!task.time || !task.title.trim()) {
      wx.showToast({ title: '请填写完整', icon: 'none' })
      return
    }

    wx.showLoading({ title: '保存中...' })
    try {
      if (this.data.editingTaskId) {
        // 修改已有任务
        await wx.cloud.callFunction({
          name: 'task',
          data: { action: 'updateTask', taskId: this.data.editingTaskId, data: task }
        })
      } else {
        // 新增任务
        await wx.cloud.callFunction({
          name: 'task',
          data: { action: 'addTask', task }
        })
      }
      wx.hideLoading()
      wx.showToast({ title: '保存成功', icon: 'success' })
      this.setData({ showTaskModal: false })
      this.loadTodayTasks()
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '保存失败', icon: 'none' })
    }
  }
})
