// initDB：新环境一次性初始化，建齐 7 个集合
// 执行方式：微信开发者工具 → 云开发控制台 → 云函数 initDB → 云端测试（传空对象 {}）
// 注意：集合索引和安全规则无法通过 SDK 创建，仍需在控制台手动配置一次

const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

// 与代码中实际使用的集合保持一致（数据库设计.md 只写了 7 个，漏了私聊和好友相关的 3 个）
const COLLECTIONS = [
  'users',
  'schedules',
  'health_tasks',
  'task_records',
  'groups',
  'group_members',
  'group_messages',
  'private_messages',
  'friends',
  'friend_requests'
]

exports.main = async () => {
  const results = []

  for (const name of COLLECTIONS) {
    try {
      await db.createCollection(name)
      results.push({ collection: name, status: 'created' })
    } catch (err) {
      // -501001 表示集合已存在，属于正常情况
      const exists = err && (err.errCode === -501001 || /already exist/i.test(err.errMsg || ''))
      results.push({
        collection: name,
        status: exists ? 'exists' : 'failed',
        message: exists ? '' : (err && err.errMsg) || String(err)
      })
    }
  }

  const failed = results.filter(r => r.status === 'failed')
  return {
    success: failed.length === 0,
    summary: `共 ${COLLECTIONS.length} 个集合，新建 ${results.filter(r => r.status === 'created').length} 个，已存在 ${results.filter(r => r.status === 'exists').length} 个，失败 ${failed.length} 个`,
    results
  }
}