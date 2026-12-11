// 大模型调用统一下沉到云函数，前端不再持有任何 API Key
//
// 上线/部署前必须做两件事：
// 1. 云开发控制台 -> 云函数 -> ai -> 配置 -> 环境变量，添加 ARK_API_KEY
// 2. 把 ai 云函数的执行超时改成 60 秒（默认 3 秒不够模型返回）
//
// 可选环境变量：ARK_MODEL（模型 ID，如 doubao-seed-2-1-turbo-260628），不配就用下面的默认值

const cloud = require('wx-server-sdk')
const https = require('https')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const ARK_API_KEY = process.env.ARK_API_KEY || ''
const ARK_MODEL = process.env.ARK_MODEL || 'doubao-seed-2-1-turbo-260628'
const ARK_HOST = 'ark.cn-beijing.volces.com'
const ARK_PATH = '/api/v3/chat/completions'

// 前端只认这三类，模型偶尔会返回 neck / 中文类型，这里兜底纠正
const VALID_TASK_TYPES = ['water', 'eye', 'stretch']
function normalizeTaskType(type) {
  const t = String(type || '').toLowerCase()
  if (t === 'neck') return 'stretch'
  return VALID_TASK_TYPES.indexOf(t) > -1 ? t : 'water'
}

// 补齐任务包含的动作标记。模型偶尔漏标单个字段，这里用标题和描述关键词兜底，
// 保证「喝水+远眺」这类合并任务不会因为模型只写了 type 就丢掉另一个维度的统计
function normalizeTaskFlags(type, task) {
  let hasWater = !!task.hasWater
  let hasEye = !!task.hasEye
  let hasStretch = !!task.hasStretch
  const text = `${task.title || ''}${task.desc || ''}`
  if (/喝|补水|接水|杯水|饮水|水分/.test(text)) hasWater = true
  if (/远眺|窗外|眼睛|护眼|看远处/.test(text)) hasEye = true
  if (/拉伸|起身|颈椎|脖子|转颈|扩胸|扭腰|站立|活动/.test(text)) hasStretch = true
  // 三个都为 false 说明模型啥也没标，只能按主类型兜底
  if (!hasWater && !hasEye && !hasStretch) {
    if (type === 'eye') hasEye = true
    else if (type === 'stretch') hasStretch = true
    else hasWater = true
  }
  return { hasWater, hasEye, hasStretch }
}

// 主类型和动作标记必须自洽：type 标 water 但没有任何喝水动作时，说明主类型标错了
function pickPrimaryType(type, flags) {
  if (type === 'water' && flags.hasWater) return 'water'
  if (type === 'eye' && flags.hasEye) return 'eye'
  if (type === 'stretch' && flags.hasStretch) return 'stretch'
  if (flags.hasWater) return 'water'
  return flags.hasEye ? 'eye' : 'stretch'
}

// 调用火山方舟对话接口，返回纯文本内容
function callArk(messages, temperature) {
  return new Promise((resolve, reject) => {
    if (!ARK_API_KEY) {
      return reject(new Error('云函数未配置 ARK_API_KEY 环境变量'))
    }

    const payload = JSON.stringify({
      model: ARK_MODEL,
      thinking: { type: 'disabled' },
      messages,
      temperature: typeof temperature === 'number' ? temperature : 0.7
    })

    const req = https.request({
      hostname: ARK_HOST,
      path: ARK_PATH,
      method: 'POST',
      timeout: 50000,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        Authorization: `Bearer ${ARK_API_KEY}`
      }
    }, (res) => {
      let raw = ''
      res.on('data', (chunk) => { raw += chunk })
      res.on('end', () => {
        let json
        try {
          json = JSON.parse(raw)
        } catch (e) {
          return reject(new Error(`模型返回不是合法 JSON（HTTP ${res.statusCode}）：${raw.slice(0, 200)}`))
        }
        if (json.error) {
          return reject(new Error(json.error.message || `火山方舟返回错误（HTTP ${res.statusCode}）`))
        }
        const content = json.choices && json.choices[0] && json.choices[0].message
          ? json.choices[0].message.content
          : ''
        if (!content) {
          return reject(new Error('模型没有返回内容'))
        }
        resolve(content)
      })
    })

    req.on('timeout', () => {
      req.destroy(new Error('调用火山方舟超时'))
    })
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

// 从模型输出里抠出 JSON 数组，容忍前后带解释文字或 markdown 代码块
function extractJsonArray(text) {
  const match = String(text).match(/\[[\s\S]*\]/)
  if (!match) return []
  try {
    const parsed = JSON.parse(match[0])
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    return []
  }
}

exports.main = async (event) => {
  const { action } = event || {}

  try {
    switch (action) {
      case 'generateTasks':
        return await generateTasks(event)
      case 'parseScheduleImage':
        return await parseScheduleImage(event)
      case 'dailySuggestion':
        return await dailySuggestion(event)
      default:
        return { success: false, message: '未知操作' }
    }
  } catch (err) {
    console.error('AI 调用失败', action, err)
    return { success: false, message: (err && err.message) || String(err) }
  }
}

// 根据日程 + 身体数据生成今日健康任务
async function generateTasks(event) {
  const scheduleItems = event.scheduleItems || []
  const userInfo = event.userInfo || {}
  const lastSuggestion = event.lastSuggestion || ''

  const prompt = `你是工位健康助手，根据用户情况生成今天的健康提醒任务：
【用户基础信息】
- 体重：${userInfo.weight || 50}kg
- 上班时间：${userInfo.workStart || '09:00'}，下班时间：${userInfo.workEnd || '18:00'}
- 当天日程列表：${JSON.stringify(scheduleItems)}
【日程类型规则】
1.  日程的level值为"silent"的日程时间段：不安排任何健康提醒任务，绝对不要在这个时间段内出现任务
2.  日程的level值为"light"的日程时间段：可以安排喝水任务，但是不要安排起身拉伸、远眺这类需要离开座位的活动类任务
3.  日程的level值为"active"的日程时间段：可以正常安排所有类型的健康任务
【任务生成规则】
1.  要结合日程和上述日程类型规则来给上班的用户生成喝水任务、远眺任务、起身活动任务、颈椎放松任务
2.  喝水任务是主线，均匀分布在全天工作时间里，总次数=全天总水量/200ml，全天总水量=用户体重*30ml
3.  起身活动、远眺、颈椎放松这些任务不要安排在上午和下午的刚上班时间，要安排在上班一段时间真正需要休息时
4.  不需要把每个起身活动、远眺、颈椎放松都拆成单独的任务，直接合并到相邻的喝水任务里，比如"喝一杯水，顺便远眺2分钟"，同一个任务可以同时包含喝水、远眺、拉伸等多个动作，不要单独弹出多个任务打扰用户
5.  全天只需要搭配5-6个合并了其他任务的喝水任务，剩下的就是纯喝水任务，总任务数控制在10个左右，不要太碎
6.  每个任务要同时标出「主类型」和「实际包含的动作」：type 是主类型，只能取 water、eye、stretch 之一；hasWater、hasEye、hasStretch 是三个布尔值，表示这个任务里实际包含哪些动作，可以同时为 true
7.  type 必须和 has 系列保持一致：type 为 water 的任务 hasWater 必须为 true；type 为 eye 的任务 hasEye 必须为 true；type 为 stretch 的任务 hasStretch 必须为 true
8.  只要任务描述里出现了喝水动作，hasWater 就必须为 true，哪怕 type 是 eye 或 stretch
9.  全天任务里 hasEye 为 true 的至少2个、hasStretch 为 true 的至少2个，不能全部只有喝水
10. 参考昨天用户采纳的AI建议："${lastSuggestion}"，生成今天的任务时按照建议调整任务数量、时间安排和动作类型
【输出要求】
只返回标准JSON数组，每个任务字段为：{"time":"HH:MM","type":"water","hasWater":true,"hasEye":true,"hasStretch":false,"title":"任务标题","desc":"合并后的完整任务描述","duration":"总时长分钟"}
字段说明：
- 纯喝水任务：type=water，hasWater=true，hasEye 和 hasStretch 为 false
- 喝水+远眺的合并任务：type=water，hasWater=true，hasEye=true，hasStretch=false
- 喝水+起身活动的合并任务：type=water，hasWater=true，hasEye=false，hasStretch=true
- 只远眺不喝水的任务：type=eye，hasWater=false，hasEye=true
- 只拉伸不喝水的任务：type=stretch，hasWater=false，hasEye=false，hasStretch=true
- 三个 has 字段不能同时为 false
任务标题要求生动具体，根据时间段和动作起名字，比如"晨间补水+远眺放松""午后补水+颈椎放松""下午补水+起身活动"，禁止使用"喝水提醒""活动提醒"这种生硬的模板化标题，不要返回任何其他解释文字。`

  const content = await callArk([{ role: 'user', content: prompt }], 0.7)
  const rawTasks = extractJsonArray(content)
  const tasks = rawTasks.map((t) => {
    if (!t || typeof t !== 'object') return null
    const type = normalizeTaskType(t.type)
    const flags = normalizeTaskFlags(type, t)
    return Object.assign({}, t, flags, { type: pickPrimaryType(type, flags) })
  }).filter(Boolean)

  if (tasks.length === 0) {
    return { success: false, message: '模型没有返回可用的任务列表' }
  }
  return { success: true, data: { tasks } }
}

// 识别日程截图：云函数自己下载云存储图片转 base64，前端不用再生成临时链接
async function parseScheduleImage(event) {
  const fileID = event.fileID
  if (!fileID) {
    return { success: false, message: '缺少图片 fileID' }
  }

  const levelItems = event.levelItems || {
    silent: ['线下会议', '客户拜访', '述职汇报'],
    light: ['线上会议', '写代码', '写文档', '日常办公'],
    active: ['午休', '午饭', '休息']
  }

  const downloadRes = await cloud.downloadFile({ fileID })
  const base64 = downloadRes.fileContent.toString('base64')
  const imageUrl = `data:image/png;base64,${base64}`

  const prompt = `这是用户的工作日程截图，请提取里面所有的今日日程，每个日程要包含：
1.  日程名称
2.  开始时间（格式HH:MM）
3.  结束时间（格式HH:MM）
4.  日程等级，严格按照用户自己设置的偏好来划分：
    - 属于以下关键词的日程设为silent（勿扰）：${JSON.stringify(levelItems.silent)}
    - 属于以下关键词的日程设为light（轻提醒）：${JSON.stringify(levelItems.light)}
    - 属于以下关键词的日程设为active（可活动）：${JSON.stringify(levelItems.active)}
    如果日程名称里包含某个等级的关键词，就归到对应等级，其他不确定的默认归为light

只返回标准JSON数组，不要返回任何其他解释文字，格式为：[{"name":"部门会议","startTime":"09:00","endTime":"10:30","level":"silent"}]`

  const content = await callArk([{
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: imageUrl } },
      { type: 'text', text: prompt }
    ]
  }], 0.3)

  const schedules = extractJsonArray(content)
  return { success: true, data: { schedules } }
}

// 根据今日数据 + 近 7 天趋势生成明日建议
async function dailySuggestion(event) {
  const s = event.todayStats || {}
  const weeklyData = event.weeklyData || []
  const uncompleted = (s.uncompletedTasks || []).map(t => (t && t.title) || t)

  const prompt = `你是工位健康助手，现在要根据用户今天和最近7天的健康任务完成数据，给出明日的个性化调整建议：
【今天的实时数据】
- 今日任务完成率：${s.progressPercent || 0}%
- 今日喝水完成：${s.waterDone || 0}/${s.waterTotal || 0}，实际喝水量：${s.waterAmount || 0}ml
- 今日远眺完成：${s.eyeDone || 0}/${s.eyeTotal || 0}
- 今日拉伸/颈椎完成：${s.stretchDone || 0}/${s.stretchTotal || 0}
- 今天没完成的任务：${JSON.stringify(uncompleted)}

【最近7天的完成趋势】
${JSON.stringify(weeklyData)}

要求：
1.  先写一段自然语言的整体总结，比如"看了你这一周的完成情况，发现你下午的喝水任务总是容易忘"
2.  然后分3点写具体的明日调整动作，要可执行：比如"明天总任务从11个减到9个、把下午3点的喝水提醒提前到2:30、颈椎任务换成抬头看天花板的简单动作"
3.  语气像朋友一样自然，不要空泛的鸡汤，不要说大道理`

  const suggestion = await callArk([{ role: 'user', content: prompt }], 0.7)
  return { success: true, data: { suggestion } }
}