// 云函数：task
// 健康任务管理：获取今日任务、完成、跳过、每日总结
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()
  const { action } = event

  switch (action) {
    case 'getTodayTasks':
      return await getTodayTasks(OPENID)
    case 'complete':
      return await completeTask(OPENID, event.taskId)
    case 'skip':
      return await skipTask(OPENID, event.taskId, event.reason)
    case 'postpone':
      return await postponeTask(OPENID, event.taskId)
    case 'getDailySummary':
      return await getDailySummary(OPENID)
    case 'generateByAI':
      return await generateByAI(OPENID, event.scheduleItems)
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
    return { success: true, data: { tasks: [] } }
  }

  // 按时间排序
  const tasks = res.data[0].tasks.sort((a, b) => a.time.localeCompare(b.time))
  return { success: true, data: { tasks } }
}

// 完成任务
async function completeTask(openid, taskId) {
  const today = getTodayString()
  const taskDoc = await db.collection('health_tasks').where({ openid, date: today }).get()

  if (taskDoc.data.length === 0) {
    return { success: false, message: '任务不存在' }
  }

  // 更新任务状态
  await db.collection('health_tasks').doc(taskDoc.data[0]._id).update({
    data: {
      'tasks.$[elem].status': 'done',
      'tasks.$[elem].completedAt': new Date()
    }
  }).catch(async () => {
    // 数组更新失败时，整体重写
    const tasks = taskDoc.data[0].tasks.map(t => {
      if (t._id === taskId || t.taskId === taskId) {
        return { ...t, status: 'done', completedAt: new Date() }
      }
      return t
    })
    await db.collection('health_tasks').doc(taskDoc.data[0]._id).update({
      data: { tasks }
    })
  })

  // 更新用户积分和连续天数
  await db.collection('users').where({ openid }).update({
    data: {
      totalPoints: _.inc(10),
      totalCompleted: _.inc(1),
      updatedAt: new Date()
    }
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
  const total = tasks.length
  const done = tasks.filter(t => t.status === 'done').length

  // 按类型统计
  const waterTasks = tasks.filter(t => t.type === 'water')
  const eyeTasks = tasks.filter(t => t.type === 'eye')
  const stretchTasks = tasks.filter(t => t.type === 'stretch' || t.type === 'neck')

  return {
    success: true,
    data: {
      total,
      done,
      progressPercent: Math.round(done / total * 100),
      water: { done: waterTasks.filter(t => t.status === 'done').length, total: waterTasks.length },
      eye: { done: eyeTasks.filter(t => t.status === 'done').length, total: eyeTasks.length },
      stretch: { done: stretchTasks.filter(t => t.status === 'done').length, total: stretchTasks.length }
    }
  }
}

// AI生成健康任务（调用大模型）
async function generateByAI(openid, scheduleItems) {
  // TODO: 调用大模型API，根据日程生成健康任务列表
  // 这里先返回示例数据
  const tasks = [
    { time: '09:30', type: 'water', title: '第一杯水', desc: '站会后接杯水', status: 'pending' },
    { time: '10:45', type: 'eye', title: '远眺2分钟', desc: '看看窗外远处', status: 'pending' },
    { time: '11:30', type: 'stretch', title: '起身接水+拉伸', desc: '活动60秒', status: 'pending' },
    { time: '14:00', type: 'neck', title: '颈椎放松', desc: '评审结束活动一下', status: 'pending' },
    { time: '16:00', type: 'water', title: '第三杯水', desc: '下午补充水分', status: 'pending' },
    { time: '17:30', type: 'eye', title: '眼保健操', desc: '放松一下眼睛', status: 'pending' }
  ]

  const today = getTodayString()
  await db.collection('health_tasks').add({
    data: {
      openid,
      date: today,
      tasks,
      createdAt: new Date()
    }
  })

  return { success: true, data: { tasks } }
}

// 工具函数
function getDateString(offsetDays = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getTodayString() {
  return getDateString(0)
}
