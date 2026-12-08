// 云函数：group
// 群组管理：创建、列表、详情、排行榜、消息
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()
  const { action } = event

  switch (action) {
    case 'create':
      return await createGroup(OPENID, event.data)
    case 'getMyGroups':
      return await getMyGroups(OPENID)
    case 'getDetail':
      return await getGroupDetail(OPENID, event.groupId)
    case 'getRank':
      return await getGroupRank(OPENID, event.groupId)
    case 'join':
      return await joinGroup(OPENID, event.groupId)
    case 'getMessages':
      return await getMessages(OPENID, event.groupId)
    case 'sendMessage':
      return await sendMessage(OPENID, event.groupId, event.content)
    default:
      return { success: false, message: '未知操作' }
  }
}

// 创建群组
async function createGroup(openid, data) {
  const groupRes = await db.collection('groups').add({
    data: {
      name: data.name,
      avatar: '',
      ownerOpenid: openid,
      memberCount: 1,
      weeklyGoal: data.weeklyGoal || 20,
      createdAt: new Date()
    }
  })

  // 创建者加入群成员
  await db.collection('group_members').add({
    data: {
      groupId: groupRes._id,
      openid,
      joinedAt: new Date(),
      weeklyCompleted: 0,
      currentStreak: 0
    }
  })

  return { success: true, data: { groupId: groupRes._id } }
}

// 获取我的群组列表
async function getMyGroups(openid) {
  const memberRes = await db.collection('group_members').where({ openid }).get()
  const groupIds = memberRes.data.map(m => m.groupId)

  if (groupIds.length === 0) {
    return { success: true, data: { groups: [] } }
  }

  const groupsRes = await db.collection('groups').where({
    _id: _.in(groupIds)
  }).get()

  return { success: true, data: { groups: groupsRes.data } }
}

// 获取群详情
async function getGroupDetail(openid, groupId) {
  const groupRes = await db.collection('groups').doc(groupId).get()
  return { success: true, data: groupRes.data }
}

// 获取群排行榜
async function getGroupRank(openid, groupId) {
  const membersRes = await db.collection('group_members')
    .where({ groupId })
    .orderBy('weeklyCompleted', 'desc')
    .get()

  // 批量查询用户信息
  const openids = membersRes.data.map(m => m.openid)
  const userRes = await db.collection('users').where({
    openid: _.in(openids)
  }).get()
  const userMap = {}
  userRes.data.forEach(u => {
    userMap[u.openid] = u
  })

  // 合并成员和用户信息
  const rankList = membersRes.data.map(m => {
    const user = userMap[m.openid] || {}
    return {
      openid: m.openid,
      nickName: user.nickName || '群成员',
      avatarUrl: user.avatarUrl || '',
      weeklyCompleted: m.weeklyCompleted || 0,
      currentStreak: m.currentStreak || 0
    }
  })

  return { success: true, data: { rankList } }
}

// 加入群组
async function joinGroup(openid, groupId) {
  // 检查是否已加入
  const exist = await db.collection('group_members')
    .where({ groupId, openid })
    .get()

  if (exist.data.length > 0) {
    return { success: false, message: '已加入该群' }
  }

  await db.collection('group_members').add({
    data: {
      groupId,
      openid,
      joinedAt: new Date(),
      weeklyCompleted: 0,
      currentStreak: 0
    }
  })

  // 更新群人数
  await db.collection('groups').doc(groupId).update({
    data: { memberCount: _.inc(1) }
  })

  return { success: true }
}

// 获取群消息
async function getMessages(openid, groupId) {
  const res = await db.collection('group_messages')
    .where({ groupId })
    .orderBy('createdAt', 'desc')
    .limit(20)
    .get()

  // 批量查询用户信息
  const openids = res.data.map(m => m.openid)
  let userMap = {}
  if (openids.length > 0) {
    const userRes = await db.collection('users').where({
      openid: _.in(openids)
    }).get()
    userRes.data.forEach(u => {
      userMap[u.openid] = u
    })
  }

  // 合并消息和用户信息
  const messages = res.data.reverse().map(m => {
    const user = userMap[m.openid] || {}
    return {
      _id: m._id,
      openid: m.openid,
      nickName: m.nickName || user.nickName || '群成员',
      avatarUrl: m.avatarUrl || user.avatarUrl || '',
      content: m.content,
      type: m.type,
      createdAt: m.createdAt
    }
  })

  return { success: true, data: { messages } }
}

// 发送群消息
async function sendMessage(openid, groupId, content) {
  // 先查用户昵称和头像
  const userRes = await db.collection('users').where({ openid }).get()
  const user = userRes.data[0] || {}

  await db.collection('group_messages').add({
    data: {
      groupId,
      openid,
      nickName: user.nickName || '群成员',
      avatarUrl: user.avatarUrl || '',
      content,
      type: 'text',
      createdAt: new Date()
    }
  })

  return { success: true }
}
