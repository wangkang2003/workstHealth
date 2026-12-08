const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()
  const now = new Date()
  const day = new Date(now.getTime() + 8*3600*1000).toISOString().slice(0, 10)

  // 生成明日建议
  if (event.action === 'generateTomorrowTasks') {
    const progress = event.todayProgress || 0
    const waterAmount = event.waterAmount || 0
    let suggestion = ''
    if (progress >= 80) {
      suggestion = '你今天的完成率非常高，明天我会保持任务数量不变，继续维持你的健康节奏'
    } else if (progress >= 50) {
      suggestion = '你今天完成了一半的任务，明天我会适当减少1-2个任务，降低难度，更容易坚持'
    } else {
      suggestion = '你今天完成率偏低，明天我会把任务安排得更宽松，减少任务数量，优先保证你能完成基础的喝水和拉伸'
    }
    if (waterAmount < 1000) {
      suggestion += '，同时会额外多安排一次下午的喝水提醒，帮你达到每日推荐饮水量'
    }
    return {
      success: true,
      data: { suggestion }
    }
  }

  // 拉取用户当天所有日程
  const scheduleRes = await db.collection('schedules').where({
    openid: OPENID,
    date: day
  }).orderBy('startTime', 'asc').get()
  const schedules = scheduleRes.data

  // 读取用户的提醒设置
  const userRes = await db.collection('users').where({ openid: OPENID }).get()
  const userInfo = userRes.data[0] || {}
  const acceptedSuggestion = userInfo.tomorrowSuggestionAccepted || false
  const userSettings = userInfo.remindSettings || {}
  const allRemind = userSettings.allRemind !== false // 总开关，默认开
  // 根据上班下班时间调整生成范围
  const workStart = userSettings.workStart || '09:00'
  const workEnd = userSettings.workEnd || '18:00'
  // 免打扰时间段
  const dndList = userSettings.dndList || []

  // 所有任务都正常生成，不管提醒开关状态，开关只用来控制后续是否弹通知
  let newTasks = []

  // 本地智能生成任务
  const [startHour] = workStart.split(':').map(Number)
  const [endHour] = workEnd.split(':').map(Number)
  // 喝水任务数按体重算：30ml/kg，每次200ml；没设置体重就默认1500ml总水量
  const userWeight = userInfo.weight
  let totalWaterMl
  if (userWeight) {
    totalWaterMl = 30 * userWeight
  } else {
    totalWaterMl = 1500
  }
  const waterTaskCount = Math.round(totalWaterMl / 200)
  const totalWorkMins = (endHour - startHour) * 60
  // 第一步：先把喝水任务均匀铺在全天时间轴上
  const waterTimes = []
  for (let i = 0; i < waterTaskCount; i++) {
    const offsetMins = Math.round(totalWorkMins * (i + 0.5) / waterTaskCount)
    waterTimes.push(startHour * 60 + offsetMins)
  }
  // 第二步：把所有非喝水任务（3远眺+4起身+2颈椎=9个）均匀插在喝水任务的空隙里
  const otherTasks = [
    { type: 'eye', title: '远眺2分钟', desc: '看看窗外放松眼睛', duration: 2 },
    { type: 'stretch', title: '起身活动一下', desc: '站起来拉伸，避免久坐', duration: 3 },
    { type: 'eye', title: '远眺2分钟', desc: '看看窗外放松眼睛', duration: 2 },
    { type: 'neck', title: '颈椎放松', desc: '慢慢转转头，活动僵硬的脖子', duration: 3 },
    { type: 'stretch', title: '起身活动一下', desc: '站起来拉伸，避免久坐', duration: 3 },
    { type: 'eye', title: '远眺2分钟', desc: '看看窗外放松眼睛', duration: 2 },
    { type: 'stretch', title: '起身活动一下', desc: '站起来拉伸，避免久坐', duration: 3 },
    { type: 'neck', title: '颈椎放松', desc: '慢慢转转头，活动僵硬的脖子', duration: 3 },
    { type: 'stretch', title: '起身活动一下', desc: '站起来拉伸，避免久坐', duration: 3 }
  ]
  const otherTimes = []
  for (let i = 0; i < otherTasks.length; i++) {
    const offsetMins = Math.round(totalWorkMins * (i + 1) / (otherTasks.length + 1))
    otherTimes.push(startHour * 60 + offsetMins)
  }
  // 合并所有时间和任务
  const taskTemplate = []
  waterTimes.forEach((mins, i) => {
    const hour = Math.floor(mins / 60)
    const minute = mins % 60
    taskTemplate.push({
      time: `${hour}:${minute.toString().padStart(2,'0')}`,
      type: 'water',
      title: '喝一杯水',
      desc: '喝200ml水，补充身体水分',
      duration: 3
    })
  })
  otherTimes.forEach((mins, i) => {
    const hour = Math.floor(mins / 60)
    const minute = mins % 60
    taskTemplate.push({
      time: `${hour}:${minute.toString().padStart(2,'0')}`,
      ...otherTasks[i]
    })
  })
  // 强制按时间从早到晚排序
  taskTemplate.sort((a, b) => {
    const [aH, aM] = a.time.split(':').map(Number)
    const [bH, bM] = b.time.split(':').map(Number)
    return (aH*60 + aM) - (bH*60 + bM)
  })
  newTasks = taskTemplate
    .filter(t => {
      // 只避开会议时间，不避开免打扰，不过滤关闭的提醒类型
      const [tH, tM] = t.time.split(':').map(Number)
      const tMins = tH*60 + tM
      const inMeeting = schedules.some(s => {
        const [sH, sM] = s.startTime.split(':').map(Number)
        const [eH, eM] = s.endTime.split(':').map(Number)
        return tMins >= sH*60+sM && tMins < eH*60+eM
      })
      return !inMeeting
    })
    // 过滤完之后再按时间强制排序，确保从早到晚
    .sort((a, b) => {
      const [aH, aM] = a.time.split(':').map(Number)
      const [bH, bM] = b.time.split(':').map(Number)
      return (aH * 60 + aM) - (bH * 60 + bM)
    })
    .map((t, idx) => ({ taskId: `auto_${idx}`, ...t, status: 'pending' }))

  // 找到当天的任务记录，把tasks数组替换成新生成的
  const res = await db.collection('health_tasks').where({ openid: OPENID, date: day }).get()
  if (res.data.length > 0) {
    await db.collection('health_tasks').doc(res.data[0]._id).update({
      data: { tasks: newTasks }
    })
  } else {
    await db.collection('health_tasks').add({
      data: { openid: OPENID, date: day, tasks: newTasks }
    })
  }

  // 生成完任务之后，清掉用户的采纳标记
  await db.collection('users').where({ openid: OPENID }).update({
    data: { tomorrowSuggestionAccepted: false }
  })

  return { success: true, tasks: newTasks }
}
