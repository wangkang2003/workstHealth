# 工位健康 DeskPulse - 小程序项目

## 项目结构

```
deskpulse-miniprogram/
├── miniprogram/              # 小程序前端代码
│   ├── app.js               # 全局逻辑
│   ├── app.json             # 全局配置（页面路由、Tab栏）
│   ├── app.wxss             # 全局样式
│   └── pages/
│       ├── home/            # 首页（Tab页）
│       ├── groups/          # 群列表（Tab页）
│       ├── profile/          # 我的（Tab页）
│       ├── add-schedule/    # 添加日程
│       ├── task-confirm/   # 任务确认
│       ├── daily-summary/  # 每日总结
│       └── group-detail/   # 群详情
├── cloudfunctions/          # 云函数
│   ├── login/               # 登录
│   ├── schedule/            # 日程管理
│   ├── task/                # 健康任务
│   └── group/               # 群组管理
├── 数据库设计.md             # 数据库表结构设计
└── README.md                # 本文件
```

## 部署步骤

### 1. 前置准备
- 注册微信小程序账号，拿到 AppID
- 开通微信云开发，创建环境，记录环境ID

### 2. 导入项目
1. 打开微信开发者工具
2. 导入项目，选择 `deskpulse-miniprogram` 目录
3. 填入你的小程序 AppID

### 3. 配置云开发环境
1. 打开 `miniprogram/app.js`
2. 把 `cloudEnv: 'deskpulse-xxxxx'` 替换为你的云开发环境ID

### 4. 创建数据库集合
在云开发控制台 → 数据库中，创建以下集合：

| 集合名 | 权限设置 |
|---|---|
| users | 仅创建者可读写 |
| schedules | 仅创建者可读写 |
| health_tasks | 仅创建者可读写 |
| task_records | 仅创建者可读写 |
| groups | 所有用户可读，仅群主可写 |
| group_members | 所有用户可读，仅自己可写 |
| group_messages | 所有用户可读，仅自己可写 |

### 5. 部署云函数
1. 右键每个云函数目录（login、schedule、task、group）
2. 选择"上传并部署：云端安装依赖"
3. 等待部署完成

### 6. 配置订阅消息（可选）
1. 在微信公众平台 → 订阅消息中，添加模板
2. 把模板ID填入对应的代码中

### 7. 配置 AI 密钥（火山方舟）
仓库中不包含任何真实密钥，克隆后需要自己补两处：

| 位置 | 说明 |
|---|---|
| `miniprogram/config/ark.js` | 把 `YOUR_VOLCENGINE_ARK_API_KEY` 换成你的 Key（小程序端调用用） |
| 云函数 `task` 的环境变量 `ARK_API_KEY` | 云开发控制台 → 云函数 → task → 配置 → 环境变量 中添加 |

## 待完成功能

- [ ] AI大模型对接（日程解析、健康节奏生成、OCR截图识别）
- [ ] 订阅消息推送（定时任务）
- [ ] 用户头像和昵称授权
- [ ] 群聊消息轮询（简化版实时IM）
- [ ] 首页任务完成状态的实时更新

## 技术栈

- 前端：原生微信小程序
- 后端：微信云开发（云函数 + 云数据库）
- AI：豆包/通义千问大模型 API（待接入）
