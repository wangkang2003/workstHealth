// 云函数：schedule
// 日程管理：增删改查
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()
  const { action } = event

  switch (action) {
    case 'add':
      return await addSchedule(OPENID, event.data)
    case 'getToday':
      return await getTodaySchedule(OPENID)
    case 'update':
      return await updateSchedule(OPENID, event.id, event.data)
    case 'delete':
      return await deleteSchedule(OPENID, event.id)
    case 'copyYesterday':
      return await copyYesterday(OPENID)
    default:
      return { success: false, message: '未知操作' }
  }
}

// 添加单条日程
async function addSchedule(openid, data) {
  const today = getTodayString()
  const res = await db.collection('schedules').add({
    data: {
      openid,
      date: today,
      name: data.name,
      startTime: data.startTime,
      endTime: data.endTime,
      level: data.level || 'light',
      createdAt: new Date()
    }
  })
  return { success: true, id: res._id }
}

// 获取今天的所有日程
async function getTodaySchedule(openid) {
  const today = getTodayString()
  const res = await db.collection('schedules')
    .where({ openid, date: today })
    .orderBy('startTime', 'asc')
    .get()
  return { success: true, list: res.data }
}

// 更新日程
async function updateSchedule(openid, id, data) {
  await db.collection('schedules').doc(id).update({
    data: {
      ...data,
      updatedAt: new Date()
    }
  })
  return { success: true }
}

// 删除日程
async function deleteSchedule(openid, id) {
  await db.collection('schedules').doc(id).remove()
  return { success: true }
}

// 复制昨天的所有日程
async function copyYesterday(openid) {
  const yesterday = getDateString(-1)
  const res = await db.collection('schedules')
    .where({ openid, date: yesterday })
    .get()

  if (res.data.length === 0) {
    return { success: false, message: '昨天没有日程' }
  }

  const today = getTodayString()
  const todayRecords = res.data.map(item => ({
    openid,
    date: today,
    name: item.name,
    startTime: item.startTime,
    endTime: item.endTime,
    level: item.level,
    createdAt: new Date()
  }))

  for (const record of todayRecords) {
    await db.collection('schedules').add({ data: record })
  }

  return { success: true, count: todayRecords.length }
}

// 工具函数：获取日期字符串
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
