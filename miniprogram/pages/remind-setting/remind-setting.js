// pages/remind-setting/remind-setting.js
Page({
  data: {
    loaded: false,
    settings: {
      allRemind: true,
      waterRemind: true,
      eyeRemind: true,
      stretchRemind: true,
      neckRemind: true,
      workStart: '09:00',
      workEnd: '18:00'
    },
    dndList: [
      { id: 1, name: '午休时间', start: '12:00', end: '14:00', enabled: true },
      { id: 2, name: '下班后', start: '18:00', end: '23:59', enabled: true }
    ],
    levelItems: {
      silent: ['线下会议', '客户拜访', '述职汇报'],
      light: ['线上会议', '写代码', '写文档', '日常办公'],
      active: ['午休', '午饭', '休息']
    }
  },

  onLoad() {
    this.loadSettings()
    this.saveTimer = null
  },

  // 用户点击按钮，弹出订阅授权
  requestSubscribe() {
    wx.requestSubscribeMessage({
      tmplIds: ['reGWyLC4ret-XCkEXlcr0k0JRYvglJo7AxEstwA1zqI'],
      success: (res) => {
        wx.showToast({ title: '推送已开启', icon: 'success' })
      },
      fail: (err) => {
        wx.showToast({ title: '授权失败，无法接收推送', icon: 'none' })
      }
    })
  },

  // 防抖自动保存
  autoSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(async () => {
      try {
        await wx.cloud.callFunction({
          name: 'login',
          data: { 
            action: 'saveRemindSettings',
            settings: {
              ...this.data.settings,
              dndList: this.data.dndList,
              levelItems: this.data.levelItems
            }
          }
        })
      } catch (err) {
        console.error('自动保存失败', err)
      }
    }, 500)
  },

  // 加载设置
  async loadSettings() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'login',
        data: { action: 'getRemindSettings' }
      })
      if (res.result && res.result.success && res.result.settings) {
        this.setData({
          settings: { ...this.data.settings, ...res.result.settings },
          dndList: res.result.settings.dndList || this.data.dndList,
          levelItems: res.result.settings.levelItems || this.data.levelItems
        })
      }
    } catch (err) {
      console.error('加载设置失败', err)
    }
    // 数据加载完再渲染页面，避免卡顿
    this.setData({ loaded: true })
  },

  // 总开关
  onAllRemindChange(e) {
    this.setData({
      'settings.allRemind': e.detail.value
    })
    this.autoSave()
  },

  // 类型开关
  onTypeChange(e) {
    const type = e.currentTarget.dataset.type
    this.setData({
      [`settings.${type}`]: e.detail.value
    })
    this.autoSave()
  },

  // 上班时间修改
  onWorkStartChange(e) {
    this.setData({
      'settings.workStart': e.detail.value
    })
    this.autoSave()
  },

  // 下班时间修改
  onWorkEndChange(e) {
    this.setData({
      'settings.workEnd': e.detail.value
    })
    this.autoSave()
  },

  // 新增免打扰时间段
  onAddDnd() {
    wx.showModal({
      title: '新增免打扰',
      editable: true,
      placeholderText: '给这个时间段起个名字',
      success: (res) => {
        if (res.confirm && res.content) {
          const newItem = {
            id: Date.now(),
            name: res.content,
            start: '09:00',
            end: '10:00',
            enabled: true
          }
          this.setData({
            dndList: [...this.data.dndList, newItem]
          })
          this.autoSave()
        }
      }
    })
  },

  // 删除免打扰时间段
  onDeleteDnd(e) {
    const index = e.currentTarget.dataset.index
    wx.showModal({
      title: '确认删除',
      content: '确定要删除这个免打扰时间段吗？',
      success: (res) => {
        if (res.confirm) {
          const dndList = this.data.dndList
          dndList.splice(index, 1)
          this.setData({ dndList })
          this.autoSave()
        }
      }
    })
  },

  // 修改免打扰时间
  onDndTimeChange(e) {
    const index = e.currentTarget.dataset.index
    const field = e.currentTarget.dataset.field
    const dndList = this.data.dndList
    dndList[index][field] = e.detail.value
    this.setData({ dndList })
    this.autoSave()
  },

  // 免打扰开关
  onDndSwitch(e) {
    const index = e.currentTarget.dataset.index
    const dndList = this.data.dndList
    dndList[index].enabled = e.detail.value
    this.setData({ dndList })
    this.autoSave()
  },

  // 添加等级标签
  onAddLevelItem(e) {
    const level = e.currentTarget.dataset.level
    wx.showModal({
      title: '添加事件类型',
      editable: true,
      placeholderText: '比如：线下会议、写代码',
      success: (res) => {
        if (res.confirm && res.content) {
          const levelItems = this.data.levelItems
          if (!levelItems[level].includes(res.content)) {
            levelItems[level].push(res.content)
            this.setData({ levelItems })
            this.autoSave()
          }
        }
      }
    })
  },

  // 删除等级标签
  onDeleteLevelItem(e) {
    const level = e.currentTarget.dataset.level
    const item = e.currentTarget.dataset.item
    const levelItems = this.data.levelItems
    levelItems[level] = levelItems[level].filter(i => i !== item)
    this.setData({ levelItems })
    this.autoSave()
  }
})
