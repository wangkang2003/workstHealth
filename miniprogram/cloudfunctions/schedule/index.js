// 云函数：schedule
// 日程管理：增删改查
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()
  const { action } = event

  // 添加单条日程
  if (action === 'add') {
    const today = getTodayString()
    await db.collection('schedules').add({
      data: {
        openid: OPENID,
        date: today,
        name: event.data.name,
        startTime: event.data.startTime,
        endTime: event.data.endTime,
        level: event.data.level || 'light',
        createdAt: new Date()
      }
    })
    return { success: true }
  }

  // 获取今天的所有日程
  if (action === 'getToday') {
    const today = getTodayString()
    const res = await db.collection('schedules')
      .where({ openid: OPENID, date: today })
      .orderBy('startTime', 'asc')
      .get()
    return { success: true, list: res.data }
  }

  // 更新日程
  if (action === 'update') {
    await db.collection('schedules').doc(event.id).update({
      data: event.data
    })
    return { success: true }
  }

  // 删除日程
  if (action === 'delete') {
    await db.collection('schedules').doc(event.id).remove()
    return { success: true }
  }

  // 复制昨天的所有日程
  if (action === 'copyYesterday') {
    const yesterday = getDateString(-1)
    const res = await db.collection('schedules')
      .where({ openid: OPENID, date: yesterday })
      .get()

    if (res.data.length === 0) {
      return { success: false, message: '昨天没有日程' }
    }

    const today = getTodayString()
    let count = 0
    for (const item of res.data) {
      await db.collection('schedules').add({
        data: {
          openid: OPENID,
          date: today,
          name: item.name,
          startTime: item.startTime,
          endTime: item.endTime,
          level: item.level,
          createdAt: new Date()
        }
      })
      count++
    }
    return { success: true, count }
  }

  // OCR截图识别导入，只返回识别到的原始文字，解析交给前端AI处理
  if (action === 'ocrImport') {
    try {
      // 先把云存储的fileID换成临时可访问URL，微信OCR接口不能直接传fileID
      const tempUrlRes = await cloud.getTempFileURL({
        fileList: [event.fileID]
      })
      const tempImageUrl = tempUrlRes.fileList[0].tempFileURL

      // 调用微信OCR识别图片文字，传临时URL
      const ocrRes = await cloud.openapi.ocr.printedText({
        type: 'photo',
        imgUrl: tempImageUrl
      })
      const text = ocrRes.items.map(item => item.text).join('\n')

      if (!text) {
        return { success: false, message: '图片里没有识别到文字' }
      }

      // 直接把识别到的完整文字返回给前端，前端调用AI解析成结构化日程
      return { success: true, ocrText: text }
    } catch (err) {
      console.error('OCR识别失败', err)
      return { success: false, message: `识别失败：${err.errMsg || err.message || JSON.stringify(err)}` }
    }
  }

  return { success: false, message: '未知操作' }
}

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
