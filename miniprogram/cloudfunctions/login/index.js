// 云函数：login
// 登录并获取openid，自动创建用户记录
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext()
  const { action } = event

  // 获取当前用户openid
  if (action === 'getOpenid') {
    return { success: true, openid: OPENID }
  }

  // 保存明日建议采纳标记
  if (action === 'saveTomorrowSuggestion') {
    await db.collection('users').where({ openid: OPENID }).update({
      data: { tomorrowSuggestionAccepted: event.accepted }
    })
    return { success: true }
  }

  // 更新用户资料
  if (action === 'updateProfile' || action === 'updateUserInfo') {
    const updateData = {}
    if (event.nickName !== undefined) updateData.nickName = event.nickName
    if (event.avatarUrl !== undefined) updateData.avatarUrl = event.avatarUrl
    if (event.homeBg !== undefined) updateData.homeBg = event.homeBg
    // 支持更新身体数据
    if (event.data?.weight !== undefined) updateData.weight = event.data.weight
    if (event.weight !== undefined) updateData.weight = event.weight
    if (event.data?.height !== undefined) updateData.height = event.data.height
    if (event.data?.chest !== undefined) updateData.chest = event.data.chest
    if (event.data?.waist !== undefined) updateData.waist = event.data.waist
    if (event.data?.hip !== undefined) updateData.hip = event.data.hip
    if (event.data?.arm !== undefined) updateData.arm = event.data.arm
    if (event.bio !== undefined) updateData.bio = event.bio
    if (event.gender !== undefined) updateData.gender = event.gender
    if (event.age !== undefined) updateData.age = event.age
    if (event.job !== undefined) updateData.job = event.job
    if (event.showStreak !== undefined) updateData.showStreak = event.showStreak
    if (event.showWeekTask !== undefined) updateData.showWeekTask = event.showWeekTask
    if (event.showTotalPoints !== undefined) updateData.showTotalPoints = event.showTotalPoints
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

  // 获取总未读消息数（tabBar角标用）
  if (action === 'getTotalUnread') {
    // 统计私聊未读
    const privateRes = await db.collection('private_messages').where({
      toOpenid: OPENID,
      read: false
    }).count()
    // 统计群聊未读
    const groupRes = await db.collection('group_members').where({
      openid: OPENID
    }).get()
    let groupUnread = 0
    for (const member of groupRes.data) {
      const msgRes = await db.collection('group_messages').where({
        groupId: member.groupId,
        createTime: db.command.gt(member.lastReadAt || new Date(0))
      }).count()
      groupUnread += msgRes.total
    }
    return {
      success: true,
      totalUnread: privateRes.total + groupUnread
    }
  }

  // 获取用户信息（首页和我的页面用）
  if (action === 'getUserInfo') {
    const userRes = await db.collection('users').where({ openid: OPENID }).get()
    const user = userRes.data[0] || {}
    // 计算加入天数
    const joinDate = user.createdAt ? new Date(user.createdAt) : new Date()
    const joinDays = Math.floor((new Date() - joinDate) / (1000 * 60 * 60 * 24)) + 1
    return {
      success: true,
      userInfo: {
        nickName: user.nickName || '',
        avatarUrl: user.avatarUrl || '',
        userCode: user.userCode || user.userId || '',
        streakDays: user.streakDays || 0,
        totalPoints: user.totalPoints || 0,
        totalCompleted: user.totalCompleted || 0,
        joinDays: joinDays,
        subscribeCount: user.subscribeCount || 0,
        // 身体数据字段
        height: user.height || '',
        weight: user.weight || '',
        chest: user.chest || '',
        waist: user.waist || '',
        hip: user.hip || '',
        arm: user.arm || '',
        // 直接返回数据库里存的真实徽章列表，不再硬编码临时计算
        badges: user.badges || []
      }
    }
  }

  // 发送好友请求
  if (action === 'sendFriendRequest') {
    const toOpenid = event.toOpenid
    if (!toOpenid || toOpenid === OPENID) {
      return { success: false, message: '参数错误' }
    }
    // 检查是不是已经是好友
    const friendRes = await db.collection('friends').where(_.or([
      { user1: OPENID, user2: toOpenid },
      { user1: toOpenid, user2: OPENID }
    ])).get()
    if (friendRes.data.length > 0) {
      return { success: false, message: '你们已经是好友了' }
    }
    // 检查是不是已经发过请求
    const reqRes = await db.collection('friend_requests').where({
      fromOpenid: OPENID,
      toOpenid: toOpenid,
      status: 'pending'
    }).get()
    if (reqRes.data.length > 0) {
      return { success: false, message: '已经发送过请求了，等待对方同意' }
    }
    await db.collection('friend_requests').add({
      data: {
        fromOpenid: OPENID,
        toOpenid: toOpenid,
        status: 'pending',
        createdAt: new Date()
      }
    })
    return { success: true }
  }

  // 获取我的好友请求（收到的+发出的）
  if (action === 'getFriendRequests') {
    // 收到的
    const receivedRes = await db.collection('friend_requests').where({
      toOpenid: OPENID,
      status: 'pending'
    }).orderBy('createdAt', 'desc').get()
    // 发出的
    const sentRes = await db.collection('friend_requests').where({
      fromOpenid: OPENID,
      status: 'pending'
    }).orderBy('createdAt', 'desc').get()
    // 把请求人的信息补全
    const openids = [...receivedRes.data.map(r => r.fromOpenid), ...sentRes.data.map(r => r.toOpenid)]
    let userMap = {}
    if (openids.length > 0) {
      const userRes = await db.collection('users').where({ openid: _.in(openids) }).get()
      // 直接返回云存储头像地址，无需临时链接
      userRes.data.forEach(u => {
        userMap[u.openid] = {
          nickName: u.nickName || '',
          avatarUrl: u.avatarUrl || '',
          userId: u.userId || ''
        }
      })
    }
    return {
      success: true,
      data: {
        received: receivedRes.data.map(r => ({ ...r, userInfo: userMap[r.fromOpenid] || {} })),
        sent: sentRes.data.map(r => ({ ...r, userInfo: userMap[r.toOpenid] || {} }))
      }
    }
  }

  // 同意/拒绝好友请求
  if (action === 'handleFriendRequest') {
    const requestId = event.requestId
    const agree = event.agree
    const reqRes = await db.collection('friend_requests').doc(requestId).get()
    const req = reqRes.data
    if (!req || req.toOpenid !== OPENID) {
      return { success: false, message: '请求不存在' }
    }
    if (agree) {
      // 同意，加好友关系
      await db.collection('friends').add({
        data: {
          user1: req.fromOpenid,
          user2: req.toOpenid,
          createdAt: new Date()
        }
      })
    }
    // 更新请求状态
    await db.collection('friend_requests').doc(requestId).update({
      data: { status: agree ? 'accepted' : 'rejected' }
    })
    return { success: true }
  }

  // 删除好友
  if (action === 'deleteFriend') {
    const targetOpenid = event.targetOpenid
    // 先查出两个用户之间的好友关系记录
    const friendRes = await db.collection('friends').where(_.or([
      { user1: OPENID, user2: targetOpenid },
      { user1: targetOpenid, user2: OPENID }
    ])).get()
    // 逐条删除命中的好友记录
    for (const friend of friendRes.data) {
      await db.collection('friends').doc(friend._id).remove()
    }
    return { success: true, deletedCount: friendRes.data.length }
  }

  // 获取我的好友列表
  if (action === 'getMyFriends') {
    const friendsRes = await db.collection('friends').where(_.or([
      { user1: OPENID },
      { user2: OPENID }
    ])).get()
    const friendOpenids = friendsRes.data.map(f => f.user1 === OPENID ? f.user2 : f.user1)
    // 拿到我设置的好友备注
    const myUserRes = await db.collection('users').where({ openid: OPENID }).get()
    const myRemarks = myUserRes.data[0]?.friendRemarks || {}
    let friendList = []
    if (friendOpenids.length > 0) {
      // 一次性拉所有发给我的未读消息，分组统计每个好友的未读数
      const allUnreadRes = await db.collection('private_messages').where({
        toOpenid: OPENID,
        read: false
      }).get()
      const unreadMap = {}
      allUnreadRes.data.forEach(msg => {
        unreadMap[msg.fromOpenid] = (unreadMap[msg.fromOpenid] || 0) + 1
      })
      const userRes = await db.collection('users').where({ openid: _.in(friendOpenids) }).get()
      friendList = userRes.data.map(u => {
        return {
          openid: u.openid,
          nickName: myRemarks[u.openid] || u.nickName || '',
          avatarUrl: u.avatarUrl || '',
          userId: u.userId || '',
          originalName: u.nickName || '',
          unreadCount: unreadMap[u.openid] || 0
        }
      })
    }
    return { success: true, data: friendList }
  }

  // 发送私聊消息
  if (action === 'sendPrivateMessage') {
    const toOpenid = event.friendOpenid
    const content = event.content
    const type = event.type || 'text'
    // 先校验两个人是不是好友，不是好友就不能发消息
    const friendCheck = await db.collection('friends').where(_.or([
      { user1: OPENID, user2: toOpenid },
      { user1: toOpenid, user2: OPENID }
    ])).count()
    if (friendCheck.total === 0) {
      return { success: false, message: '对方不是你的好友，不能发送消息' }
    }
    const addRes = await db.collection('private_messages').add({
      data: {
        fromOpenid: OPENID,
        toOpenid: toOpenid,
        content: content,
        type: type,
        read: false,
        createdAt: new Date()
      }
    })
    return { success: true, data: { _id: addRes._id } }
  }

  // 标记和某个好友的消息为已读
  if (action === 'markPrivateRead') {
    const fromOpenid = event.friendOpenid
    await db.collection('private_messages').where({
      fromOpenid: fromOpenid,
      toOpenid: OPENID,
      read: false
    }).update({
      data: { read: true }
    })
    return { success: true }
  }

  // 获取私聊消息，支持分页加载更早的历史消息
  if (action === 'getPrivateMessages') {
    const friendOpenid = event.friendOpenid
    const beforeTime = event.beforeTime
    let query = db.collection('private_messages').where(_.or([
      { fromOpenid: OPENID, toOpenid: friendOpenid },
      { fromOpenid: friendOpenid, toOpenid: OPENID }
    ]))
    // 如果传了beforeTime，就拉这个时间之前的更早消息
    if (beforeTime) {
      query = query.where({ createdAt: _.lt(new Date(beforeTime)) })
    }
    // 倒序取，然后反转成正序，一次加载100条更早的消息
    const res = await query.orderBy('createdAt', 'desc').limit(100).get()
    res.data.reverse()
    // 补全所有发送者的昵称和头像
    const openids = [...new Set(res.data.map(m => m.fromOpenid))]
    let userMap = {}
    if (openids.length > 0) {
      const userRes = await db.collection('users').where({ openid: _.in(openids) }).get()
      const avatarFileIDs = userRes.data.filter(u => u.avatarUrl && u.avatarUrl.startsWith('cloud://')).map(u => u.avatarUrl)
      let avatarTempMap = {}
      if (avatarFileIDs.length > 0) {
        const tempRes = await cloud.getTempFileURL({ fileList: avatarFileIDs })
        tempRes.fileList.forEach(f => {
          avatarTempMap[f.fileID] = f.tempFileURL
        })
      }
      userRes.data.forEach(u => {
        userMap[u.openid] = {
          nickName: u.nickName || '',
          avatarUrl: u.avatarUrl || ''
        }
      })
    }
    // 把图片消息的cloud fileID转成临时链接
    const imageFileIDs = res.data.filter(m => m.type === 'image' && m.content.startsWith('cloud://')).map(m => m.content)
    let imageTempMap = {}
    if (imageFileIDs.length > 0) {
      const tempRes = await cloud.getTempFileURL({ fileList: imageFileIDs })
      tempRes.fileList.forEach(f => {
        imageTempMap[f.fileID] = f.tempFileURL
      })
    }
    const messages = res.data.map(m => ({
      _id: m._id,
      openid: m.fromOpenid,
      nickName: userMap[m.fromOpenid]?.nickName || '',
      avatarUrl: userMap[m.fromOpenid]?.avatarUrl || '',
      content: m.type === 'image' ? (imageTempMap[m.content] || m.content) : m.content,
      type: m.type || 'text',
      createdAt: m.createdAt
    }))
    return { success: true, data: { messages: messages, hasMore: messages.length >= 100 } }
  }

  // 设置好友备注
  if (action === 'setFriendRemark') {
    const friendOpenid = event.friendOpenid
    const remark = event.remark
    // 备注存在我的用户资料里，以friendRemarks为key
    const userRes = await db.collection('users').where({ openid: OPENID }).get()
    const user = userRes.data[0]
    const remarks = user.friendRemarks || {}
    remarks[friendOpenid] = remark
    await db.collection('users').where({ openid: OPENID }).update({
      data: { friendRemarks: remarks }
    })
    return { success: true }
  }

  // 删除好友
  if (action === 'deleteFriend') {
    const friendOpenid = event.friendOpenid
    await db.collection('friends').where(_.or([
      { user1: OPENID, user2: friendOpenid },
      { user1: friendOpenid, user2: OPENID }
    ])).remove()
    return { success: true }
  }

  // 搜索用户
  if (action === 'searchUser') {
    const keyword = event.keyword || ''
    if (!keyword) {
      return { success: true, data: [] }
    }
    // 同时匹配昵称和数字ID
    const res = await db.collection('users').where(_.or([
      {
        nickName: db.RegExp({
          regexp: keyword,
          options: 'i'
        })
      },
      {
        userId: keyword
      }
    ])).limit(20).get()
    // 批量把cloud fileID头像转成临时HTTPS链接
    const avatarFileIDs = res.data.filter(u => u.avatarUrl && u.avatarUrl.startsWith('cloud://')).map(u => u.avatarUrl)
    let avatarTempMap = {}
    if (avatarFileIDs.length > 0) {
      const tempRes = await cloud.getTempFileURL({ fileList: avatarFileIDs })
      tempRes.fileList.forEach(f => {
        avatarTempMap[f.fileID] = f.tempFileURL
      })
    }
    return {
      success: true,
      data: res.data.map(u => ({
        openid: u.openid,
        nickName: u.nickName || '',
        userId: u.userId || '',
        avatarUrl: u.avatarUrl || ''
      }))
    }
  }

  // 获取其他用户的公开主页信息
  if (action === 'getUserPublicInfo') {
    const targetOpenid = event.targetOpenid
    if (!targetOpenid) {
      return { success: false, message: '参数错误' }
    }
    const userRes = await db.collection('users').where({ openid: targetOpenid }).get()
    const targetUser = userRes.data[0] || {}
    // 计算本周完成任务数
    const weekStart = new Date()
    weekStart.setDate(weekStart.getDate() - 7)
    // 从health_tasks里查最近7天的任务记录，统计已完成的数量
    const healthTaskRes = await db.collection('health_tasks').where({
      openid: targetOpenid,
      date: db.command.gte(weekStart.toISOString().slice(0,10))
    }).get()
    let weekDoneCount = 0
    healthTaskRes.data.forEach(dayRecord => {
      const tasks = dayRecord.tasks || []
      tasks.forEach(t => {
        if (t.status === 'done') weekDoneCount++
      })
    })
    const taskRes = { total: weekDoneCount }
    // 生成头像和背景的临时访问链接
    let avatarUrl = targetUser.avatarUrl || ''
    let homeBg = targetUser.homeBg || ''
    const fileIDs = []
    if (avatarUrl.startsWith('cloud://')) fileIDs.push(avatarUrl)
    if (homeBg && homeBg.startsWith('cloud://')) fileIDs.push(homeBg)
    if (fileIDs.length > 0) {
      const tempRes = await cloud.getTempFileURL({ fileList: fileIDs })
      const tempMap = {}
      tempRes.fileList.forEach(f => {
        tempMap[f.fileID] = f.tempFileURL
      })
      avatarUrl = tempMap[avatarUrl] || avatarUrl
      homeBg = tempMap[homeBg] || homeBg
    }

    // 判断当前用户和对方是不是好友
    const friendRes = await db.collection('friends').where(_.or([
      { user1: OPENID, user2: targetOpenid },
      { user1: targetOpenid, user2: OPENID }
    ])).get()
    const isFriend = friendRes.data.length > 0

    return {
      success: true,
      data: {
        isFriend: isFriend,
        userInfo: {
          nickName: targetUser.nickName || '',
          userId: targetUser.userId || '',
          avatarUrl: avatarUrl,
          homeBg: homeBg,
          gender: targetUser.gender || '',
          age: targetUser.age || '',
          job: targetUser.job || '',
          bio: targetUser.bio || '',
          showStreak: targetUser.showStreak !== false,
          showWeekTask: targetUser.showWeekTask !== false,
          showTotalPoints: targetUser.showTotalPoints !== false
        },
        publicData: {
          streakDays: targetUser.streakDays || 0,
          totalPoints: targetUser.totalPoints || 0,
          weekTaskCount: taskRes.total || 0
        }
      }
    }
  }

  // 累计订阅消息授权次数
  if (action === 'addSubscribeCount') {
    await db.collection('users').where({ openid: OPENID }).update({
      data: {
        subscribeCount: _.inc(1)
      }
    })
    return { success: true }
  }

  // 读取提醒设置
  if (action === 'getRemindSettings') {
    const userRes = await db.collection('users').where({ openid: OPENID }).get()
    const user = userRes.data[0] || {}
    return {
      success: true,
      settings: user.remindSettings || null
    }
  }

  // 获取自己的个人资料
  if (action === 'getMyProfile') {
    const userRes = await db.collection('users').where({ openid: OPENID }).get()
    const user = userRes.data[0] || {}
    return {
      success: true,
      data: {
        friendRemarks: user.friendRemarks || {}
      }
    }
  }

  // 搜索私聊聊天记录
  if (action === 'searchPrivateMessages') {
    const friendOpenid = event.friendOpenid
    const keyword = event.keyword
    const res = await db.collection('private_messages').where(_.and([
      _.or([
        { fromOpenid: OPENID, toOpenid: friendOpenid },
        { fromOpenid: friendOpenid, toOpenid: OPENID }
      ]),
      { content: db.RegExp({ regexp: keyword, options: 'i' }) }
    ])).orderBy('createdAt', 'desc').limit(1000).get()
    return { success: true, data: res.data }
  }

  // 保存提醒设置
  if (action === 'saveRemindSettings') {
    await db.collection('users').where({ openid: OPENID }).update({
      data: {
        remindSettings: event.settings,
        updatedAt: new Date()
      }
    })
    return { success: true }
  }

  // 默认：登录
  const userRes = await db.collection('users').where({ openid: OPENID }).get()

  if (userRes.data.length === 0) {
    // 生成6位唯一数字ID
    let userId
    while (true) {
      userId = Math.floor(100000 + Math.random() * 900000).toString()
      const existRes = await db.collection('users').where({ userId }).get()
      if (existRes.data.length === 0) break
    }
    // 新用户，创建记录
    await db.collection('users').add({
      data: {
        openid: OPENID,
        userId: userId,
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

  // 重新查询用户数据
  const userRes2 = await db.collection('users').where({ openid: OPENID }).get()
  const user = userRes2.data[0] || {}

  // 老用户自动补ID
  if (!user.userId) {
    let userId
    while (true) {
      userId = Math.floor(100000 + Math.random() * 900000).toString()
      const existRes = await db.collection('users').where({ userId }).get()
      if (existRes.data.length === 0) break
    }
    await db.collection('users').where({ openid: OPENID }).update({
      data: { userId }
    })
    user.userId = userId
  }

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
