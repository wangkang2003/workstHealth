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
    case 'getMembers':
      return await getGroupMembers(OPENID, event.groupId)
    case 'updateGroup':
      return await updateGroup(OPENID, event.groupId, event.data)
    case 'updateGroupSettings':
      return await updateGroupSettings(OPENID, event.groupId, event.data)
    case 'joinGroup':
      return await joinGroup(OPENID, event.groupId)
    case 'kickMember':
      return await kickMember(OPENID, event.groupId, event.targetOpenid)
    case 'inviteFriends':
      return await inviteFriends(OPENID, event.groupId, event.targetOpenids)
    case 'transferOwner':
      return await transferOwner(OPENID, event.groupId, event.targetOpenid)
    case 'markGroupRead':
      return await markGroupRead(OPENID, event.groupId)
    case 'exitGroup':
      return await exitGroup(OPENID, event.groupId)
    case 'dismissGroup':
      return await dismissGroup(OPENID, event.groupId)
    case 'getMessages':
      return await getMessages(OPENID, event.groupId, event.beforeTime)
    case 'searchMessages':
      return await searchMessages(OPENID, event.groupId, event.keyword)
    case 'sendMessage':
      return await sendMessage(OPENID, event.groupId, event.content, event.type)
    case 'updateReadTime':
      return await updateReadTime(OPENID, event.groupId)
    case 'getMessagesByTime':
      return await getMessagesByTime(OPENID, event.groupId, event.time)
    case 'updateMySetting':
      return await updateMyGroupSetting(OPENID, event.groupId, event.key, event.value)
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
      announcement: '',
      ownerOpenid: openid,
      memberCount: 1,
      weeklyGoal: data.weeklyGoal || 20,
      createdAt: new Date()
    }
  })

  await db.collection('group_members').add({
    data: {
      groupId: groupRes._id,
      openid,
      joinedAt: new Date(),
      lastReadAt: new Date(),
      groupRemark: '',
      groupNickname: '',
      weeklyCompleted: 0,
      currentStreak: 0
    }
  })

  return { success: true, data: { groupId: groupRes._id } }
}

// 批量生成云文件临时链接
async function getTempUrls(fileIDs) {
  const cloudIDs = fileIDs.filter(f => f && f.startsWith('cloud://'))
  if (cloudIDs.length === 0) return {}
  const tempRes = await cloud.getTempFileURL({ fileList: cloudIDs })
  const tempMap = {}
  tempRes.fileList.forEach(f => {
    tempMap[f.fileID] = f.tempFileURL
  })
  return tempMap
}

// 获取我的群组列表（带未读消息数、备注名）
async function getMyGroups(openid) {
  const memberRes = await db.collection('group_members').where({ openid }).get()
  const groups = memberRes.data

  const result = []
  for (const member of groups) {
    const groupRes = await db.collection('groups').doc(member.groupId).get()
    const group = groupRes.data

    // 查群所有成员，计算真实成员数和平均每周完成次数
    const allMembersRes = await db.collection('group_members').where({ groupId: member.groupId }).get()
    const allMembers = allMembersRes.data
    const realMemberCount = allMembers.length
    // 计算所有成员本周完成次数总和
    const totalWeeklyCompleted = allMembers.reduce((sum, m) => sum + (m.weeklyCompleted || 0), 0)
    const avgCount = realMemberCount > 0 ? Math.round(totalWeeklyCompleted / realMemberCount) : 0

    let unreadCount = 0
    if (member.lastReadAt) {
      const msgRes = await db.collection('group_messages').where({
        groupId: member.groupId,
        createdAt: _.gt(member.lastReadAt)
      }).count()
      unreadCount = msgRes.total
    }

    result.push({
      ...group,
      memberCount: realMemberCount,
      avgCount: avgCount,
      displayName: member.groupRemark || group.name,
      unreadCount
    })
  }

  // 批量生成群头像临时链接
  // 权限已改为所有用户可读，直接用云存储fileID显示，无需临时链接
  // 删掉所有临时链接转换逻辑

  return { success: true, data: { groups: result } }
}

// 获取群详情
async function getGroupDetail(openid, groupId) {
  const groupRes = await db.collection('groups').doc(groupId).get()
  
  const memberRes = await db.collection('group_members').where({
    groupId,
    openid
  }).get()
  const mySettings = memberRes.data[0] || {}

  // 直接用云存储地址显示群头像，无需临时链接
  let groupData = groupRes.data

  return { 
    success: true, 
    data: {
      ...groupData,
      groupRemark: mySettings.groupRemark || '',
      groupNickname: mySettings.groupNickname || '',
      myBroadcastEnabled: mySettings.broadcastEnabled
    }
  }
}

// 更新群信息（仅群主）
async function updateGroup(openid, groupId, data) {
  const groupRes = await db.collection('groups').doc(groupId).get()
  if (groupRes.data.ownerOpenid !== openid) {
    return { success: false, message: '只有群主可以修改' }
  }

  const updateData = {}
  if (data.name !== undefined) updateData.name = data.name
  if (data.avatar !== undefined) updateData.avatar = data.avatar
  if (data.announcement !== undefined) updateData.announcement = data.announcement
  updateData.updatedAt = new Date()

  await db.collection('groups').doc(groupId).update({ data: updateData })
  return { success: true }
}

// 更新个人群设置（备注名、本群昵称）
async function updateGroupSettings(openid, groupId, data) {
  const updateData = {}
  if (data.groupRemark !== undefined) updateData.groupRemark = data.groupRemark
  if (data.groupNickname !== undefined) updateData.groupNickname = data.groupNickname
  
  await db.collection('group_members').where({
    groupId,
    openid
  }).update({ data: updateData })
  
  return { success: true }
}

// 加入群组（分享进来的用户）
async function joinGroup(openid, groupId) {
  const groupRes = await db.collection('groups').doc(groupId).get()
  if (!groupRes.data) {
    return { success: false, message: '该群组不存在或已解散' }
  }

  const existMember = await db.collection('group_members').where({
    groupId,
    openid
  }).get()
  if (existMember.data.length > 0) {
    return { success: false, message: '你已经是该群成员' }
  }

  await db.collection('group_members').add({
    data: {
      groupId,
      openid,
      joinedAt: new Date(),
      lastReadAt: new Date(),
      groupRemark: '',
      groupNickname: '',
      weeklyCompleted: 0,
      currentStreak: 0
    }
  })

  await db.collection('groups').doc(groupId).update({
    data: {
      memberCount: _.inc(1)
    }
  })

  return { success: true, message: '加入群聊成功' }
}

// 踢人出群（仅群主）
async function kickMember(openid, groupId, targetOpenid) {
  const groupRes = await db.collection('groups').doc(groupId).get()
  if (groupRes.data.ownerOpenid !== openid) {
    return { success: false, message: '只有群主可以踢人' }
  }
  if (targetOpenid === openid) {
    return { success: false, message: '不能踢出自己' }
  }

  await db.collection('group_members').where({
    groupId,
    openid: targetOpenid
  }).remove()

  const newCount = (groupRes.data.memberCount || 1) - 1
  await db.collection('groups').doc(groupId).update({
    data: { memberCount: newCount }
  })

  return { success: true }
}

// 批量邀请好友进群
async function inviteFriends(openid, groupId, targetOpenids) {
  const groupRes = await db.collection('groups').doc(groupId).get()
  if (!groupRes.data) {
    return { success: false, message: '群不存在' }
  }
  let addedCount = 0
  for (const targetOpenid of targetOpenids) {
    // 检查是否已经在群里
    const existRes = await db.collection('group_members').where({ groupId, openid: targetOpenid }).get()
    if (existRes.data.length > 0) continue
    // 加入群成员
    await db.collection('group_members').add({
      data: {
        groupId,
        openid: targetOpenid,
        joinTime: new Date(),
        role: 'member'
      }
    })
    addedCount++
  }
  // 更新群人数
  await db.collection('groups').doc(groupId).update({
    data: { memberCount: (groupRes.data.memberCount || 1) + addedCount }
  })
  return { success: true, addedCount }
}

// 标记群消息已读：把当前用户的最后阅读时间更新成现在，所有早于这个时间的消息都不算未读
async function markGroupRead(openid, groupId) {
  await db.collection('group_members').where({
    groupId: groupId,
    openid: openid
  }).update({
    data: { lastReadAt: new Date() }
  })
  return { success: true }
}

// 转移群主
async function transferOwner(openid, groupId, targetOpenid) {
  const groupRes = await db.collection('groups').doc(groupId).get()
  if (groupRes.data.ownerOpenid !== openid) {
    return { success: false, message: '只有群主可以转移身份' }
  }
  // 检查目标用户是否在群里
  const targetRes = await db.collection('group_members').where({ groupId, openid: targetOpenid }).get()
  if (targetRes.data.length === 0) {
    return { success: false, message: '该用户不在群里' }
  }
  // 更新群的群主
  await db.collection('groups').doc(groupId).update({
    data: { ownerOpenid: targetOpenid }
  })
  return { success: true }
}

// 退出群聊
async function exitGroup(openid, groupId) {
  const groupRes = await db.collection('groups').doc(groupId).get()

  await db.collection('group_members').where({
    groupId,
    openid
  }).remove()

  const newCount = (groupRes.data.memberCount || 1) - 1
  
  if (newCount <= 0) {
    await db.collection('groups').doc(groupId).remove()
    await db.collection('group_messages').where({ groupId }).remove()
  } else {
    if (groupRes.data.ownerOpenid === openid) {
      const membersRes = await db.collection('group_members').where({ groupId }).limit(1).get()
      if (membersRes.data.length > 0) {
        await db.collection('groups').doc(groupId).update({
          data: { 
            memberCount: newCount,
            ownerOpenid: membersRes.data[0].openid
          }
        })
      }
    } else {
      await db.collection('groups').doc(groupId).update({
        data: { memberCount: newCount }
      })
    }
  }

  return { success: true }
}

// 解散群聊（仅群主）
async function dismissGroup(openid, groupId) {
  const groupRes = await db.collection('groups').doc(groupId).get()
  if (groupRes.data.ownerOpenid !== openid) {
    return { success: false, message: '只有群主可以解散群' }
  }

  await db.collection('groups').doc(groupId).remove()
  await db.collection('group_members').where({ groupId }).remove()
  await db.collection('group_messages').where({ groupId }).remove()

  return { success: true }
}

// 获取群排行榜
async function getGroupRank(openid, groupId) {
  const membersRes = await db.collection('group_members')
    .where({ groupId })
    .orderBy('weeklyCompleted', 'desc')
    .get()

  const openids = membersRes.data.map(m => m.openid)
  let userMap = {}
  if (openids.length > 0) {
    const userRes = await db.collection('users').where({
      openid: _.in(openids)
    }).get()
    // 批量生成头像临时链接
    const avatarFileIDs = userRes.data.filter(u => u.avatarUrl && u.avatarUrl.startsWith('cloud://')).map(u => u.avatarUrl)
    // 直接用云存储地址显示用户头像，无需临时链接
    userRes.data.forEach(u => {
      userMap[u.openid] = u
    })
  }

  const rankList = membersRes.data.map(m => {
    const user = userMap[m.openid] || {}
    return {
      openid: m.openid,
      nickName: m.groupNickname || user.nickName || '群成员',
      avatarUrl: user.avatarUrl || '',
      weeklyCompleted: m.weeklyCompleted || 0,
      currentStreak: m.currentStreak || 0
    }
  })

  return { success: true, data: { rankList } }
}

// 获取群成员列表
async function getGroupMembers(openid, groupId) {
  const membersRes = await db.collection('group_members')
    .where({ groupId })
    .get()

  const openids = membersRes.data.map(m => m.openid)
  let userMap = {}
  if (openids.length > 0) {
    const userRes = await db.collection('users').where({
      openid: _.in(openids)
    }).get()
    // 批量生成头像临时链接
    const avatarFileIDs = userRes.data.filter(u => u.avatarUrl && u.avatarUrl.startsWith('cloud://')).map(u => u.avatarUrl)
    // 直接用云存储地址显示用户头像，无需临时链接
    userRes.data.forEach(u => {
      userMap[u.openid] = u
    })
  }

  const members = membersRes.data.map(m => {
    const user = userMap[m.openid] || {}
    return {
      openid: m.openid,
      nickName: m.groupNickname || user.nickName || '群成员',
      avatarUrl: user.avatarUrl || '',
      joinedAt: m.joinedAt
    }
  })

  return { success: true, data: { members } }
}

// 获取群消息
async function getMessages(openid, groupId, beforeTime) {
  let query = db.collection('group_messages').where({ groupId })
  // 如果传了beforeTime，就查这个时间之前的更早的消息
  if (beforeTime) {
    query = query.where({ createdAt: _.lt(new Date(beforeTime)) })
  }
  // 按时间倒序查，一次取100条消息，初始加载和上滑加载都是100条
  const res = await query
    .orderBy('createdAt', 'desc')
    .limit(100)
    .get()
  // 反转成正序，老的在前新的在后
  const messages = res.data.reverse()

  // 补全消息发送者的用户信息
  const openids = messages.map(m => m.openid)
  let userMap = {}
  if (openids.length > 0) {
    const userRes = await db.collection('users').where({ openid: _.in(openids) }).get()
    const avatarFileIDs = userRes.data.filter(u => u.avatarUrl && u.avatarUrl.startsWith('cloud://')).map(u => u.avatarUrl)
    // 直接用云存储地址显示群成员头像
    userRes.data.forEach(u => {
      userMap[u.openid] = {
        nickName: u.nickName || '',
        avatarUrl: u.avatarUrl || ''
      }
    })
  }
  // 所有消息直接返回原始云存储地址，无需临时链接
  const messagesWithUser = messages.map(m => ({
    ...m,
    nickName: userMap[m.openid]?.nickName || '群成员',
    avatarUrl: userMap[m.openid]?.avatarUrl || ''
  }))

  return {
    success: true,
    data: { messages: messagesWithUser }
  }
}

// 原来的getMessages逻辑替换掉
async function oldGetMessages(openid, groupId) {
  const res = await db.collection('group_messages')
    .where({ groupId })
    .orderBy('createdAt', 'desc')
    .limit(20)
    .get()

  const openids = res.data.map(m => m.openid)
  let userMap = {}
  let memberMap = {}
  
  if (openids.length > 0) {
    const userRes = await db.collection('users').where({
      openid: _.in(openids)
    }).get()
    userRes.data.forEach(u => {
      userMap[u.openid] = u
    })
    
    const memberRes = await db.collection('group_members').where({
      groupId,
      openid: _.in(openids)
    }).get()
    memberRes.data.forEach(m => {
      memberMap[m.openid] = m
    })
  }

  const messages = res.data.reverse().map(m => {
    const user = userMap[m.openid] || {}
    const member = memberMap[m.openid] || {}
    return {
      _id: m._id,
      openid: m.openid,
      nickName: member.groupNickname || m.nickName || user.nickName || '群成员',
      avatarUrl: m.avatarUrl || user.avatarUrl || '',
      content: m.content,
      type: m.type,
      createdAt: m.createdAt
    }
  })

  return { success: true, data: { messages } }
}

// 搜索群消息
async function searchMessages(openid, groupId, keyword) {
  if (!keyword) {
    return { success: true, data: { messages: [] } }
  }
  
  const res = await db.collection('group_messages')
    .where({
      groupId,
      content: db.RegExp({
        regexp: keyword,
        options: 'i'
      })
    })
    .orderBy('createdAt', 'desc')
    .limit(1000)
    .get()

  const openids = res.data.map(m => m.openid)
  let userMap = {}
  let memberMap = {}
  
  if (openids.length > 0) {
    const userRes = await db.collection('users').where({
      openid: _.in(openids)
    }).get()
    userRes.data.forEach(u => {
      userMap[u.openid] = u
    })
    
    const memberRes = await db.collection('group_members').where({
      groupId,
      openid: _.in(openids)
    }).get()
    memberRes.data.forEach(m => {
      memberMap[m.openid] = m
    })
  }

  const messages = res.data.map(m => {
    const user = userMap[m.openid] || {}
    const member = memberMap[m.openid] || {}
    return {
      _id: m._id,
      openid: m.openid,
      nickName: member.groupNickname || m.nickName || user.nickName || '群成员',
      avatarUrl: m.avatarUrl || user.avatarUrl || '',
      content: m.content,
      createdAt: m.createdAt
    }
  })

  return { success: true, data: { messages } }
}

// 发送群消息
async function sendMessage(openid, groupId, content, type = 'text') {
  const userRes = await db.collection('users').where({ openid }).get()
  const user = userRes.data[0] || {}
  
  const memberRes = await db.collection('group_members').where({
    groupId,
    openid
  }).get()
  const member = memberRes.data[0] || {}

  const addRes = await db.collection('group_messages').add({
    data: {
      groupId,
      openid,
      nickName: member.groupNickname || user.nickName || '群成员',
      avatarUrl: user.avatarUrl || '',
      content,
      type,
      createdAt: new Date()
    }
  })

  // 发完消息自动更新发送者的最后阅读时间，自己发的消息不算未读
  await db.collection('group_members').where({
    groupId,
    openid
  }).update({
    data: { lastReadAt: new Date() }
  })

  return { success: true, data: { _id: addRes._id } }
}

// 更新最后阅读时间
async function updateReadTime(openid, groupId) {
  await db.collection('group_members').where({
    groupId,
    openid
  }).update({
    data: {
      lastReadAt: new Date()
    }
  })
  return { success: true }
}

// 按时间点加载消息（用于跳转到上下文）
async function getMessagesByTime(openid, groupId, time) {
  const targetTime = new Date(time)
  
  // 加载目标时间之前的15条更早的消息
  const beforeRes = await db.collection('group_messages')
    .where({ 
      groupId,
      createdAt: _.lt(targetTime)
    })
    .orderBy('createdAt', 'desc')
    .limit(15)
    .get()
  
  // 加载目标时间和之后的15条消息
  const afterRes = await db.collection('group_messages')
    .where({ 
      groupId,
      createdAt: _.gte(targetTime)
    })
    .orderBy('createdAt', 'asc')
    .limit(15)
    .get()

  // 合并消息，转成正序（老的在前，新的在后）
  const contextMessages = [...beforeRes.data.reverse(), ...afterRes.data]

  const openids = contextMessages.map(m => m.openid)
  let userMap = {}
  let memberMap = {}
  
  if (openids.length > 0) {
    const userRes = await db.collection('users').where({
      openid: _.in(openids)
    }).get()
    userRes.data.forEach(u => {
      userMap[u.openid] = u
    })
    
    const memberRes = await db.collection('group_members').where({
      groupId,
      openid: _.in(openids)
    }).get()
    memberRes.data.forEach(m => {
      memberMap[m.openid] = m
    })
  }

  const result = contextMessages.map(m => {
    const user = userMap[m.openid] || {}
    const member = memberMap[m.openid] || {}
    return {
      _id: m._id,
      openid: m.openid,
      nickName: member.groupNickname || m.nickName || user.nickName || '群成员',
      avatarUrl: m.avatarUrl || user.avatarUrl || '',
      content: m.content,
      type: m.type,
      createdAt: m.createdAt
    }
  })

  return { success: true, data: { messages: result } }
}

// 更新用户在某个群的个人设置
async function updateMyGroupSetting(openid, groupId, key, value) {
  // 找到用户在这个群的成员记录
  await db.collection('group_members').where({
    groupId,
    openid
  }).update({
    data: {
      [key]: value
    }
  })
  return { success: true }
}
