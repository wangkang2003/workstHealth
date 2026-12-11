// 云函数：task
// 健康任务管理：获取今日任务、完成、跳过、每日总结、手动增删改
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()
  const { action } = event

  // 定时触发器调用的时候event是空的，直接执行发送提醒逻辑
  if (!action) {
    return await sendReminders()
  }

  switch (action) {
    case 'getTodayTasks':
      return await getTodayTasks(OPENID)
    case 'complete':
      return await completeTask(OPENID, event.taskId, event.waterAmount)
    case 'skip':
      return await skipTask(OPENID, event.taskId, event.reason)
    case 'postpone':
      return await postponeTask(OPENID, event.taskId)
    case 'getDailySummary':
      return await getDailySummary(OPENID)
    case 'getHistoryData':
      return await getHistoryData(OPENID)
    case 'generateByAI':
      return await generateByAI(OPENID, event.scheduleItems)
    case 'generateDefault':
      return await generateDefaultTasks(OPENID)
    case 'addTask':
      return await addTask(OPENID, event.task)
    case 'updateTask':
      return await updateTask(OPENID, event.taskId, event.data)
    case 'deleteTask':
      return await deleteTask(OPENID, event.taskId)
    case 'sendReminders':
      return await sendReminders()
    case 'getUserInfo':
      return await getUserInfo(OPENID)
    case 'saveAIResult':
      return await saveAIResult(OPENID, event.tasks)
    case 'getWeeklySummary':
      return await getWeeklySummary(OPENID)
    case 'saveDailySuggestion':
      return await saveDailySuggestion(OPENID, event.suggestion)
    case 'getLastSuggestion':
      return await getLastSuggestion(OPENID)
    case 'pingOpenapi':
      return await pingOpenapi()
    default:
      return { success: false, message: '未知操作' }
  }
}

// 获取今日任务列表
async function getTodayTasks(openid) {
  const today = getTodayString()
  const res = await db.collection('health_tasks')
    .where({ openid, date: today })
    .get()

  if (res.data.length === 0) {
    return { success: true, data: { tasks: [], todayPoints: 0 } }
  }

  // 找到包含tasks数组的记录，兼容之前误加的单条任务脏数据
  let tasks = []
  for (const item of res.data) {
    if (item.tasks && Array.isArray(item.tasks)) {
      tasks = item.tasks
      break
    }
  }
  // 如果没有数组结构，就把单条任务直接作为列表
  if (tasks.length === 0) {
    tasks = res.data.filter(item => item.title).map(item => ({
      taskId: item._id,
      title: item.title,
      time: item.time,
      duration: item.duration,
      type: item.type,
      status: item.completed ? 'done' : 'todo'
    }))
  }
  // 按时间排序
  tasks.sort((a, b) => a.time.localeCompare(b.time))
  // 计算今日积分：完成一个任务10积分
  const doneCount = tasks.filter(t => t.status === 'done').length
  const todayPoints = doneCount * 10

  // ===== 打开页面时兜底检测所有徽章，补上之前漏掉的解锁 =====
  try {
    const userRes = await db.collection('users').where({ openid }).get()
    if (userRes.data.length > 0) {
      const user = userRes.data[0]
      const currentBadges = user.badges || []
      const unlockedNames = currentBadges.map(b => b.name)
      const newBadges = []
      // 1. 初来乍到：总完成>=1
      if ((user.totalCompleted || 0) >= 1 && !unlockedNames.includes('初来乍到')) {
        newBadges.push({ name: '初来乍到', icon: '🥉' })
      }
      // 2. 坚持不懈：连续>=7天
      if ((user.streakDays || 0) >=7 && !unlockedNames.includes('坚持不懈')) {
        newBadges.push({ name: '坚持不懈', icon: '🔥' })
      }
      // 3. 任务新手：总完成>=20
      if ((user.totalCompleted || 0) >=20 && !unlockedNames.includes('任务新手')) {
        newBadges.push({ name: '任务新手', icon: '🚶' })
      }
      // 4. 全勤打卡：今日所有任务全部完成
      const allDone = tasks.length > 0 && tasks.every(t => t.status === 'done')
      if (allDone && !unlockedNames.includes('全勤打卡')) {
        newBadges.push({ name: '全勤打卡', icon: '🏆' })
      }
      // 如果有新解锁的徽章，更新用户数据
      if (newBadges.length > 0) {
        await db.collection('users').doc(user._id).update({
          data: {
            badges: [...currentBadges, ...newBadges]
          }
        })
      }
    }
  } catch(e) {
    console.error('徽章检测失败', e)
  }

  return { success: true, data: { tasks, todayPoints } }
}

// 完成任务
async function completeTask(openid, taskId, waterAmount) {
  const today = getTodayString()
  const taskDoc = await db.collection('health_tasks').where({ openid, date: today }).get()

  if (taskDoc.data.length === 0) {
    return { success: false, message: '任务不存在' }
  }

  // 更新任务状态：整体重写数组，兼容没有id的默认任务
  const tasks = taskDoc.data[0].tasks.map((t, idx) => {
    // 任务id匹配：优先按_id/taskId，不匹配就按索引匹配
    if (t._id === taskId || t.taskId === taskId || String(idx) === String(taskId)) {
      const done = { ...t, status: 'done', completedAt: new Date() }
      // 只有包含喝水动作的任务才记录水量，用户在前端选了多少就存多少
      if (taskActionFlags(t).hasWater) {
        const amount = Number(waterAmount)
        done.waterAmount = amount > 0 ? amount : 200
      }
      return done
    }
    return t
  })
  await db.collection('health_tasks').doc(taskDoc.data[0]._id).update({
    data: { tasks }
  })

  // 更新用户积分和连续天数
  // 先判断是不是今天第一次完成，如果是，再更新连续天数
  const todayDone = await db.collection('task_records').where({ openid, date: today, status: 'done' }).count()
  let updateData = {
    totalPoints: _.inc(10),
    totalCompleted: _.inc(1),
    updatedAt: new Date()
  }
  if (todayDone.total === 0) {
    // 今天第一次完成，判断昨天有没有完成
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    const yStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth()+1).padStart(2,'0')}-${String(yesterday.getDate()).padStart(2,'0')}`
    const yesterdayDone = await db.collection('task_records').where({ openid, date: yStr, status: 'done' }).count()
    if (yesterdayDone.total > 0) {
      // 昨天也完成了，连续天数+1
      updateData.streakDays = _.inc(1)
    } else {
      // 昨天没完成，连续天数重置为1
      updateData.streakDays = 1
    }
  }
  await db.collection('users').where({ openid }).update({
    data: updateData
  })

  // 记录完成历史
  await db.collection('task_records').add({
    data: {
      openid,
      date: today,
      taskId,
      status: 'done',
      completedAt: new Date()
    }
  })

  // 同步更新用户所在所有群的本周完成次数
  await db.collection('group_members').where({
    openid
  }).update({
    data: {
      weeklyCompleted: _.inc(1)
    }
  })

  // ===== 自动播报到用户开启了播报的群 =====
  try {
    const userInfo = await db.collection('users').where({ openid }).get()
    const nickName = userInfo.data[0]?.nickName || '工位小伙伴'
    const taskTitle = taskDoc.data[0].tasks.find(t => t._id === taskId || t.taskId === taskId)?.title || '健康任务'
    // 查用户加入的所有群
    const myGroups = await db.collection('group_members').where({ openid }).get()
    for (const gm of myGroups.data) {
      // 如果用户在这个群里关了播报，就跳过
      if (gm.broadcastEnabled === false) continue
      // 往群消息里加一条系统播报
      await db.collection('group_messages').add({
        data: {
          groupId: gm.groupId,
          type: 'system',
          content: `${nickName} 完成了「${taskTitle}」，+10积分，大家加油💪`,
          createdAt: new Date()
        }
      })
    }
  } catch(e) {
    console.error('群播报失败', e)
  }

  // ===== 实时检测徽章解锁 =====
  const userRes = await db.collection('users').where({ openid }).get()
  if (userRes.data.length > 0) {
    const user = userRes.data[0]
    const currentBadges = user.badges || []
    const unlockedNames = currentBadges.map(b => b.name)
    const newBadges = []
    // 更新后的总完成数（刚完成了1个，所以是user.totalCompleted+1）
    const newTotalCompleted = user.totalCompleted + 1
    const newStreak = updateData.streakDays || user.streakDays
    // 1. 初来乍到：总完成>=1
    if (newTotalCompleted >= 1 && !unlockedNames.includes('初来乍到')) {
      newBadges.push({ name: '初来乍到', icon: '🥉' })
    }
    // 2. 坚持不懈：连续>=7天
    if (newStreak >=7 && !unlockedNames.includes('坚持不懈')) {
      newBadges.push({ name: '坚持不懈', icon: '🔥' })
    }
    // 3. 任务新手：总完成>=20
    if (newTotalCompleted >=20 && !unlockedNames.includes('任务新手')) {
      newBadges.push({ name: '任务新手', icon: '🚶' })
    }
    // 4. 全勤打卡：今日所有任务全部完成，直接在内存里判断
    // 拿到今天的任务列表，把刚完成的这个任务标记为done，判断剩下的是不是都done
    const allTasks = taskDoc.data[0].tasks.map(t => {
      if (t._id === taskId || t.taskId === taskId) {
        return { ...t, status: 'done' }
      }
      return t
    })
    const allDone = allTasks.length > 0 && allTasks.every(t => t.status === 'done')
    if (allDone && !unlockedNames.includes('全勤打卡')) {
      newBadges.push({ name: '全勤打卡', icon: '🏆' })
    }
    // 如果有新解锁的徽章，更新用户数据
    if (newBadges.length > 0) {
      await db.collection('users').doc(user._id).update({
        data: {
          badges: [...currentBadges, ...newBadges]
        }
      })
    }
  }

  return { success: true }
}

// 跳过任务
async function skipTask(openid, taskId, reason) {
  const today = getTodayString()
  const taskDoc = await db.collection('health_tasks').where({ openid, date: today }).get()

  if (taskDoc.data.length === 0) {
    return { success: false, message: '任务不存在' }
  }

  const tasks = taskDoc.data[0].tasks.map(t => {
    if (t._id === taskId || t.taskId === taskId) {
      return { ...t, status: 'skipped', skipReason: reason || '' }
    }
    return t
  })

  await db.collection('health_tasks').doc(taskDoc.data[0]._id).update({
    data: { tasks }
  })

  await db.collection('task_records').add({
    data: {
      openid,
      date: today,
      taskId,
      status: 'skipped',
      skipReason: reason || '',
      completedAt: new Date()
    }
  })

  return { success: true }
}

// 延后任务（5分钟后提醒）
async function postponeTask(openid, taskId) {
  // TODO: 调用微信订阅消息API，5分钟后发送提醒
  return { success: true, message: '已设置延后提醒' }
}

// 获取每日总结
async function getDailySummary(openid) {
  const today = getTodayString()
  const taskDoc = await db.collection('health_tasks').where({ openid, date: today }).get()

  if (taskDoc.data.length === 0) {
    return { success: true, data: { tasks: [] } }
  }

  const tasks = taskDoc.data[0].tasks
  // 总数只统计待完成和已完成的任务，自动跳过的过期任务不算入总数，数字更真实
  const validTasks = tasks.filter(t => t.status === 'pending' || t.status === 'done')
  const total = validTasks.length
  const done = validTasks.filter(t => t.status === 'done').length
  const progressPercent = total > 0 ? Math.round(done / total * 100) : 0

  // 按「任务实际包含哪些动作」统计：喝水+远眺的合并任务会同时计入两个维度
  const waterTasks = validTasks.filter(t => taskActionFlags(t).hasWater)
  const eyeTasks = validTasks.filter(t => taskActionFlags(t).hasEye)
  const stretchTasks = validTasks.filter(t => taskActionFlags(t).hasStretch)

  return {
    success: true,
    data: {
      total,
      done,
      progressPercent,
      water: { done: waterTasks.filter(t => t.status === 'done').length, total: waterTasks.length },
      eye: { done: eyeTasks.filter(t => t.status === 'done').length, total: eyeTasks.length },
      stretch: { done: stretchTasks.filter(t => t.status === 'done').length, total: stretchTasks.length }
    }
  }
}

// AI生成健康任务（调用大模型）
async function generateByAI(openid, scheduleItems, userSettings) {
  const today = getTodayString()

  // 1. 先读取用户的提醒设置
  const userRes = await db.collection('users').where({ openid }).get()
  const user = userRes.data[0] || {}
  const remindSettings = user.remindSettings || {}

  // 2. 构造prompt
  const workStartTime = remindSettings.workStartTime || '09:00'
  const workEndTime = remindSettings.workEndTime || '18:00'
  const disturbLevel = remindSettings.disturbLevel || 'normal'
  const disturbText = disturbLevel === 'low' ? '打扰等级低，任务少一点，不要太频繁' : disturbLevel === 'high' ? '打扰等级高，多安排几个提醒，保证活动量' : '正常打扰频率'

  const scheduleText = scheduleItems && scheduleItems.length > 0
    ? scheduleItems.map(s => `${s.startTime}-${s.endTime} ${s.name}`).join('\n')
    : '今天没有安排固定日程，按正常工作时间安排任务'

  const enabledTypes = []
  if (remindSettings.waterRemind !== false) enabledTypes.push('喝水')
  if (remindSettings.eyeRemind !== false) enabledTypes.push('远眺')
  if (remindSettings.stretchRemind !== false) enabledTypes.push('起身活动')
  if (remindSettings.neckRemind !== false) enabledTypes.push('颈椎放松')

  const dndList = remindSettings.dndList || []
  const dndText = dndList.filter(d => d.enabled).map(d => `${d.start}至${d.end} 不安排任务`).join('\n') || '没有设置免打扰时间段'

  const prompt = `
你是一个专业的工位健康助手，帮用户根据今天的工作日程，自动生成科学合理的健康提醒任务。

【用户今天的日程】
${scheduleText}

【用户的设置要求】
1. 上班时间：${workStartTime} 到 ${workEndTime}，只在这个时间段安排任务
2. ${disturbText}
3. 只需要生成这些类型的任务：${enabledTypes.join('、')}
4. 这些时间段不能安排任何任务：
${dndText}

【生成规则（必须严格遵守）】
1. 一天总任务数量必须在7-9个，不要太少，不要超过10个
2. 任务要均匀分布在9:00-18:00之间，平均每1-1.5小时一个，不要上午只排一个下午只排一个
3. 任务数量配比（如果类型都开启）：
   - 喝水任务（water）：至少4-5个，保证一天喝够1500ml水
   - 远眺任务（eye）：至少3个，每2小时看一次窗外
   - 起身活动（stretch）：至少2个，上午下午各一个，避免久坐
   - 颈椎放松（neck）：至少2个，活动颈椎
4. 勿扰时间（线下会议、重要讨论）：完全不安排任务
5. 轻提醒时间（工位办公、线上会议）：安排喝水、远眺这种坐着就能完成的轻任务
6. 可活动时间（午休、空档、两个会议间隙）：安排起身活动、颈椎拉伸这种需要站起来的任务
7. 任务时间尽量排在两个日程的中间空档，留5-10分钟缓冲，不要刚好卡着日程开始/结束时间
8. 可以把相关任务组合，比如"接水顺便远眺"，但是要保证上面的数量配比达标
9. 18:00之后不安排任何任务，午休免打扰时间段不安排

【输出要求】
直接返回JSON数组，不要任何解释文字，每个任务包含：
- time: 时间，格式"HH:MM"，按时间从早到晚排序
- type: 任务类型，可选值：water（喝水）、eye（远眺）、stretch（起身活动）、neck（颈椎放松）
- title: 任务名称，简短亲切，符合上班族的语气
- desc: 任务描述，一句话说明为什么要做这个，温暖体贴

示例输出（格式参考，数量要比这个多）：
[
  {"time":"09:30","type":"water","title":"上午第一杯水","desc":"刚到工位，先接杯水唤醒状态"},
  {"time":"10:30","type":"eye","title":"远眺2分钟","desc":"看了1小时屏幕，看看窗外远处放松眼睛"},
  {"time":"11:30","type":"stretch","title":"起身接水活动","desc":"坐了一上午了，站起来拉伸一下"},
  {"time":"14:30","type":"water","title":"下午第一杯水","desc":"午休结束，喝杯水提提神"},
  {"time":"15:30","type":"neck","title":"颈椎放松","desc":"转转头，活动一下僵硬的脖子"},
  {"time":"16:30","type":"eye","title":"再远眺一次","desc":"下午眼睛累了，看看远处"},
  {"time":"17:30","type":"water","title":"下班前最后一杯水","desc":"收尾工作，喝杯水准备下班"}
]
`

  // 直接生成默认任务，由前端调用aiGenerate云函数做真正的AI生成
  let tasks = [
    { time: '09:30', type: 'water', hasWater: true, hasEye: false, hasStretch: false, title: '上午第一杯水', desc: '新的一天，先接杯水', status: 'pending' },
    { time: '10:00', type: 'water', hasWater: true, hasEye: false, hasStretch: false, title: '上午第二杯水', desc:'坐了1小时，接杯水活动下', status:'pending'},
    { time: '10:45', type: 'eye', hasWater: false, hasEye: true, hasStretch: false, title: '远眺2分钟', desc: '看了1小时屏幕，看看窗外', status: 'pending' },
    { time: '11:30', type: 'stretch', hasWater: false, hasEye: false, hasStretch: true, title: '起身活动', desc: '站起来拉伸一下', status: 'pending' },
    { time: '14:00', type: 'water', hasWater: true, hasEye: false, hasStretch: false, title: '下午第一杯水', desc: '午休结束，喝杯水', status: 'pending' },
    { time: '15:00', type: 'neck', hasWater: false, hasEye: false, hasStretch: true, title: '颈椎放松', desc: '转转头，活动下脖子', status: 'pending' },
    { time: '16:00', type: 'eye', hasWater: false, hasEye: true, hasStretch: false, title: '再远眺一次', desc: '下午眼睛累了，看看远处', status: 'pending' },
    { time: '16:30', type: 'water', hasWater: true, hasEye: false, hasStretch: false, title: '下午第二杯水', desc: '补充水分，提神', status: 'pending' },
    { time: '17:30', type: 'water', hasWater: true, hasEye: false, hasStretch: false, title: '下班前最后一杯水', desc: '准备下班啦，喝口水', status: 'pending' }
  ]
  const errorMsg = ''

  // 4. 先删除今天原来的旧任务，再保存新生成的
  await db.collection('health_tasks').where({
    openid,
    date: today
  }).remove()

  await db.collection('health_tasks').add({
    data: {
      openid,
      date: today,
      tasks,
      createdAt: new Date()
    }
  })

  return { success: true, data: { tasks, aiError: errorMsg || '' } }
}

// 自动生成默认任务
async function generateDefaultTasks(openid) {
  const today = getTodayString()
  
  // 先查今天有没有任务，有就直接返回
  const existRes = await db.collection('health_tasks').where({ openid, date: today }).get()
  if (existRes.data.length > 0) {
    return { success: true, data: { tasks: existRes.data[0].tasks, isNew: false } }
  }

  // 默认任务列表（本地兜底，任务里同样带上动作标记，保证统计口径和 AI 生成的一致）
  const tasks = [
    { _id: 't1', time: '09:30', type: 'water', hasWater: true, hasEye: false, hasStretch: false, title: '喝水', desc: '上午第一杯水', status: 'pending' },
    { _id: 't2', time: '10:45', type: 'eye', hasWater: false, hasEye: true, hasStretch: false, title: '远眺', desc: '看看窗外远处2分钟', status: 'pending' },
    { _id: 't3', time: '11:30', type: 'stretch', hasWater: true, hasEye: false, hasStretch: true, title: '活动', desc: '站起来接水+拉伸', status: 'pending' },
    { _id: 't4', time: '14:30', type: 'water', hasWater: true, hasEye: false, hasStretch: false, title: '喝水', desc: '下午补充水分', status: 'pending' },
    { _id: 't5', time: '15:30', type: 'neck', hasWater: false, hasEye: false, hasStretch: true, title: '颈椎放松', desc: '活动一下脖子', status: 'pending' },
    { _id: 't6', time: '16:30', type: 'eye', hasWater: false, hasEye: true, hasStretch: false, title: '远眺', desc: '放松眼睛', status: 'pending' }
  ]

  await db.collection('health_tasks').add({
    data: {
      openid,
      date: today,
      tasks,
      createdAt: new Date()
    }
  })

  return { success: true, data: { tasks, isNew: true } }
}

// 添加新任务
async function addTask(openid, task) {
  const today = getTodayString()
  const taskDoc = await db.collection('health_tasks').where({ openid, date: today }).get()
  // 手动添加的任务只有 type，没有动作标记，这里按类型补齐
  const newTask = { ...task, ...taskActionFlags(task), _id: 't' + Date.now(), status: 'pending' }

  if (taskDoc.data.length === 0) {
    await db.collection('health_tasks').add({
      data: {
        openid,
        date: today,
        tasks: [newTask],
        createdAt: new Date()
      }
    })
  } else {
    const tasks = taskDoc.data[0].tasks
    tasks.push(newTask)
    tasks.sort((a, b) => a.time.localeCompare(b.time))
    await db.collection('health_tasks').doc(taskDoc.data[0]._id).update({
      data: { tasks }
    })
  }

  return { success: true }
}

// 修改任务
async function updateTask(openid, taskId, data) {
  const today = getTodayString()
  const taskDoc = await db.collection('health_tasks').where({ openid, date: today }).get()

  if (taskDoc.data.length === 0) {
    return { success: false, message: '任务不存在' }
  }

  const tasks = taskDoc.data[0].tasks.map(t => {
    if (t._id === taskId) {
      const merged = { ...t, ...data }
      // 只有用户真的改了类型才重算动作标记；只改标题/时间时保留原有的合并动作
      const typeChanged = !!data.type && data.type !== t.type
      const flags = typeChanged ? taskActionFlags({ type: data.type }) : taskActionFlags(t)
      return { ...merged, ...flags }
    }
    return t
  })
  tasks.sort((a, b) => a.time.localeCompare(b.time))

  await db.collection('health_tasks').doc(taskDoc.data[0]._id).update({
    data: { tasks }
  })

  return { success: true }
}

// 删除任务
async function deleteTask(openid, taskId) {
  const today = getTodayString()
  const taskDoc = await db.collection('health_tasks').where({ openid, date: today }).get()

  if (taskDoc.data.length === 0) {
    return { success: false, message: '任务不存在' }
  }

  const tasks = taskDoc.data[0].tasks.filter(t => t._id !== taskId)
  await db.collection('health_tasks').doc(taskDoc.data[0]._id).update({
    data: { tasks }
  })

  return { success: true }
}

// 发送定时提醒
async function sendReminders() {
  const today = getTodayString()
  // 按北京时间算当前时间，解决UTC时区差8小时的问题
  const now = new Date(Date.now() + 8 * 3600 * 1000)
  const currentH = now.getUTCHours()
  const currentM = now.getUTCMinutes()
  const currentMins = currentH * 60 + currentM
  const currentTime = `${String(currentH).padStart(2, '0')}:${String(currentM).padStart(2, '0')}`
  console.log('定时提醒执行，当前北京时间', currentTime, '今天日期', today)

  const allTasksRes = await db.collection('health_tasks').where({ date: today }).get()
  console.log('查到今天有任务的用户数', allTasksRes.data.length)

  for (const userDoc of allTasksRes.data) {
    const openid = userDoc.openid
    const tasks = userDoc.tasks || []

    // 找2分钟内到点、待完成、没提醒过的任务
    // 窗口给到2分钟是为了容忍触发器偶发的调度延迟，reminded 标记保证不会重复发
    const needRemind = tasks.find(t => {
      if (t.status !== 'pending' || t.reminded) return false
      const [tH, tM] = t.time.split(':').map(Number)
      const tMins = tH * 60 + tM
      return Math.abs(tMins - currentMins) <= 2
    })
    console.log('检查用户', openid, '是否有到点任务', needRemind ? needRemind.title : '无')

    if (needRemind) {
      // 微信订阅消息是一次性授权，先看用户还剩几次额度
      // 没额度就直接跳过，避免每分钟对同一用户重复发送失败（43101），白白消耗调用次数
      const quotaRes = await db.collection('users')
        .where({ openid })
        .field({ subscribeCount: true })
        .get()
      const quota = (quotaRes.data[0] && quotaRes.data[0].subscribeCount) || 0
      if (quota <= 0) {
        console.log('跳过提醒，用户无订阅额度', openid, needRemind.title)
        continue
      }

      // 自动根据任务标题和描述判断实际类型，生成对应的通知文案
      const content = (needRemind.title + (needRemind.desc || '')).toLowerCase()
      let thingName = '💧 喝水提醒'
      let tip = '坐了好久啦，站起来接杯水活动一下~'
      
      if (content.includes('远眺') || content.includes('看窗外') || content.includes('眼睛')) {
        thingName = '👀 远眺放松'
        tip = '眼睛累了吧？喝口水，顺便看看窗外远处2分钟~'
      } else if (content.includes('颈椎') || content.includes('脖子') || content.includes('抬头')) {
        thingName = '🧘 颈椎放松'
        tip = '脖子僵了吧？喝口水，慢慢转转头放松一下~'
      } else if (content.includes('拉伸') || content.includes('起身') || content.includes('扭腰') || content.includes('活动')) {
        thingName = '🚶 起身活动'
        tip = '久坐伤腰哦，喝口水，站起来拉伸一下~'
      }

      try {
        const sendRes = await cloud.openapi.subscribeMessage.send({
          touser: openid,
          templateId: 'reGWyLC4ret-XCkEXlcr0k0JRYvglJo7AxEstwA1zqI',
          page: 'pages/home/home',
          data: {
            thing1: { value: thingName },
            time8: { value: currentTime },
            thing3: { value: tip },
            thing4: { value: '工位健康DeskPulse' },
            phrase7: { value: '记得活动哦' },
            thing2: { value: '健康提醒' },
            number5: { value: 1 },
            time1: { value: currentTime }
          }
        })
        console.log('订阅消息发送成功', openid, sendRes)

        // 标记当前这个任务已经提醒过，先算出目标索引再整体重写，避免同一分钟重复发送
        const targetIdx = tasks.findIndex(item => {
          if (item.status !== 'pending' || item.reminded) return false
          const [iH, iM] = item.time.split(':').map(Number)
          return Math.abs(iH * 60 + iM - currentMins) <= 2
        })
        if (targetIdx > -1) {
          const updatedTasks = tasks.map((t, idx) => (idx === targetIdx ? { ...t, reminded: true } : t))
          await db.collection('health_tasks').doc(userDoc._id).update({
            data: { tasks: updatedTasks }
          })
        }

        // 发送成功，把用户剩余额度减1
        await db.collection('users').where({ openid }).update({
          data: {
            subscribeCount: _.inc(-1)
          }
        })

        console.log('提醒发送成功', openid, needRemind.title)
      } catch (err) {
        console.error('提醒发送失败', openid, err)
      }
    }
  }

  return { success: true, message: '提醒检查完成' }
}

// 诊断用：给一个不存在的 openid 发订阅消息，只看云调用链路是否通
// 返回 43101（用户拒收/无效 openid）说明 token 正常，问题在模板或用户侧
// 返回 -501001（invalid wx openapi access_token）说明环境的云调用链路没打通
async function pingOpenapi() {
  try {
    await cloud.openapi.subscribeMessage.send({
      touser: 'o0000000000000000000000',
      templateId: 'reGWyLC4ret-XCkEXlcr0k0JRYvglJo7AxEstwA1zqI',
      page: 'pages/home/home',
      data: {
        thing1: { value: '连通性测试' },
        time8: { value: '00:00' },
        thing3: { value: '测试' },
        thing4: { value: 'DeskPulse' },
        phrase7: { value: '测试' },
        thing2: { value: '测试' },
        number5: { value: 1 },
        time1: { value: '00:00' }
      }
    })
    return { success: true, message: '云调用可用' }
  } catch (err) {
    return {
      success: false,
      errCode: err.errCode || err.errcode || '',
      errMsg: err.errMsg || err.message || String(err)
    }
  }
}

// 任务包含哪些动作：hasWater / hasEye / hasStretch
// 老数据没有这三个字段，按 type 推导，保证新旧任务都能正常统计
function taskActionFlags(task) {
  if (!task) return { hasWater: false, hasEye: false, hasStretch: false }
  const hasFlagField = task.hasWater !== undefined || task.hasEye !== undefined || task.hasStretch !== undefined
  if (hasFlagField) {
    return { hasWater: !!task.hasWater, hasEye: !!task.hasEye, hasStretch: !!task.hasStretch }
  }
  const type = String(task.type || 'water')
  if (type === 'eye') return { hasWater: false, hasEye: true, hasStretch: false }
  if (type === 'stretch' || type === 'neck') return { hasWater: false, hasEye: false, hasStretch: true }
  return { hasWater: true, hasEye: false, hasStretch: false }
}

// 工具函数，强制按北京时间算日期，解决云函数UTC时区差8小时的问题
function getDateString(offsetDays = 0) {
  // 东八区时间，比UTC多8小时
  const d = new Date(Date.now() + 8 * 3600 * 1000)
  d.setDate(d.getDate() + offsetDays)
  const year = d.getUTCFullYear()
  const month = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getTodayString() {
  return getDateString(0)
}

// 获取历史打卡数据
async function getHistoryData(openid) {
  // 查询用户所有的健康任务记录
  const res = await db.collection('health_tasks').where({ openid }).get()
  const allRecords = res.data
  const doneDays = []
  let totalDone = 0
  let waterTotal = 0
  const allDaily = []
  // 遍历所有记录，计算每日数据
  for (const record of allRecords) {
    if (!record.tasks) continue
    const dateStr = record.date
    const doneCount = record.tasks.filter(t => t.status === 'done').length
    // 合并任务（喝水+远眺）也算一次完整喝水，按 200ml 全额计入
    const water = record.tasks.filter(t => taskActionFlags(t).hasWater && t.status === 'done')
      .reduce((sum, t) => sum + (Number(t.waterAmount) || 200), 0)
    if (doneCount > 0) {
      doneDays.push(dateStr)
      totalDone += doneCount
      waterTotal += water
    }
    allDaily.push({ date: dateStr, doneCount, water })
  }
  // 按日期排序
  allDaily.sort((a, b) => a.date.localeCompare(b.date))
  return {
    success: true,
    data: {
      doneDays,
      allDaily,
      totalStats: {
        totalDone,
        totalDays: doneDays.length,
        waterTotal
      }
    }
  }
}

// 获取最近7天的完成汇总，给AI生成建议用
async function getWeeklySummary(openid) {
  const weeklyData = []
  // 拉最近7天的记录
  for (let i = 6; i >= 0; i--) {
    const dateStr = getDateString(-i)
    const res = await db.collection('health_tasks').where({ openid, date: dateStr }).get()
    if (res.data.length === 0) {
      weeklyData.push({ date: dateStr, progress: 0, waterAmount: 0, eyeDone: 0, stretchDone: 0, neckDone: 0, uncompletedTasks: [] })
      continue
    }
    const record = res.data.find(item => item.tasks && Array.isArray(item.tasks))
    if (!record) {
      weeklyData.push({ date: dateStr, progress: 0, waterAmount: 0, eyeDone: 0, stretchDone: 0, neckDone: 0, uncompletedTasks: [] })
      continue
    }
    const tasks = record.tasks
    const total = tasks.length
    const done = tasks.filter(t => t.status === 'done').length
    const progress = total > 0 ? Math.round(done / total * 100) : 0
    const waterAmount = tasks.filter(t => taskActionFlags(t).hasWater && t.status === 'done')
      .reduce((sum, t) => sum + (Number(t.waterAmount) || 200), 0)
    const eyeDone = tasks.filter(t => taskActionFlags(t).hasEye && t.status === 'done').length
    const stretchDone = tasks.filter(t => taskActionFlags(t).hasStretch && t.status === 'done').length
    const neckDone = tasks.filter(t => t.type === 'neck' && t.status === 'done').length
    const uncompletedTasks = tasks.filter(t => t.status !== 'done').map(t => t.title)
    weeklyData.push({ date: dateStr, progress, waterAmount, eyeDone, stretchDone, neckDone, uncompletedTasks })
  }
  return { success: true, data: weeklyData }
}

// 保存用户采纳的AI每日建议
async function saveDailySuggestion(openid, suggestion) {
  await db.collection('users').where({ openid }).update({
    data: {
      lastDailySuggestion: suggestion,
      lastSuggestionDate: getTodayString()
    }
  })
  return { success: true }
}

// 获取用户上一次的AI建议，第二天生成任务的时候传给AI
async function getLastSuggestion(openid) {
  const res = await db.collection('users').where({ openid }).get()
  const user = res.data[0] || {}
  // 东八区日期计算，只返回前一天生成的有效建议，更早的旧建议自动忽略
  const now = new Date(Date.now() + 8 * 3600 * 1000)
  const yesterday = new Date(now.getTime() - 24 * 3600 * 1000)
  const yesterdayStr = `${yesterday.getUTCFullYear()}-${String(yesterday.getUTCMonth()+1).padStart(2,'0')}-${String(yesterday.getUTCDate()).padStart(2,'0')}`
  // 只有当存的建议日期是昨天的时候，才返回给AI生成今天的任务
  let validSuggestion = ''
  if (user.lastSuggestionDate === yesterdayStr) {
    validSuggestion = user.lastDailySuggestion || ''
  }
  return {
    success: true,
    data: {
      suggestion: validSuggestion,
      date: user.lastSuggestionDate || ''
    }
  }
}

// 获取用户身体数据和设置
async function getUserInfo(openid) {
  const res = await db.collection('users').where({ openid }).get()
  const userInfo = res.data[0] || {}
  const settings = userInfo.remindSettings || {}
  return {
    success: true,
    data: {
      weight: userInfo.weight,
      workStart: settings.workStart || '09:00',
      workEnd: settings.workEnd || '18:00'
    }
  }
}

// 保存AI生成的任务到数据库
async function saveAIResult(openid, tasks) {
  const today = getTodayString()
  // 落库前统一补齐动作标记：老版本AI返回的任务只有 type，也能被正确统计
  const normalizedTasks = (tasks || []).map(t => ({ ...t, ...taskActionFlags(t) }))
  // 按时间排序
  normalizedTasks.sort((a, b) => {
    const [aH, aM] = a.time.split(':').map(Number)
    const [bH, bM] = b.time.split(':').map(Number)
    return (aH * 60 + aM) - (bH * 60 + bM)
  })
  // 找到当天的任务记录，替换成AI生成的
  const res = await db.collection('health_tasks').where({ openid, date: today }).get()
  if (res.data.length > 0) {
    await db.collection('health_tasks').doc(res.data[0]._id).update({
      data: { tasks: normalizedTasks }
    })
  } else {
    await db.collection('health_tasks').add({
      data: { openid, date: today, tasks: normalizedTasks }
    })
  }
  return { success: true }
}
