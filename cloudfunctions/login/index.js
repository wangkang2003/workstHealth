// 云函数：login
// 登录并获取openid，自动创建用户记录
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()
  const { action } = event

  // 更新用户资料
  if (action === 'updateProfile') {
    const updateData = {}
    if (event.nickName !== undefined) updateData.nickName = event.nickName
    if (event.avatarUrl !== undefined) updateData.avatarUrl = event.avatarUrl
    updateData.updatedAt = new Date()

    await db.collection('users').where({ openid: OPENID }).update({
      data: updateData
    })

    // 返回最新的用户数据
    const userRes = await db.collection('users').where({ openid: OPENID }).get()
    const user = userRes.data[0] || {}
    return {
      success: true,
      userInfo: {
        nickName: user.nickName || '',
        avatarUrl: user.avatarUrl || '',
        streakDays: user.streakDays || 0,
        totalPoints: user.totalPoints || 0,
        totalCompleted: user.totalCompleted || 0
      }
    }
  }

  // 默认：登录
  // 查找用户是否已存在
  const userRes = await db.collection('users').where({ openid: OPENID }).get()

  if (userRes.data.length === 0) {
    // 新用户，创建记录
    await db.collection('users').add({
      data: {
        openid: OPENID,
        nickName: '',
        avatarUrl: '',
        streakDays: 0,
        totalPoints: 0,
        totalCompleted: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    })
  }

  // 重新查询用户数据（包含新建的）
  const userRes2 = await db.collection('users').where({ openid: OPENID }).get()
  const user = userRes2.data[0] || {}

  return {
    success: true,
    openid: OPENID,
    userInfo: {
      nickName: user.nickName || '',
      avatarUrl: user.avatarUrl || '',
      streakDays: user.streakDays || 0,
      totalPoints: user.totalPoints || 0,
      totalCompleted: user.totalCompleted || 0
    }
  }
}
