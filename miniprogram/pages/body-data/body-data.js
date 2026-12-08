Page({
  data: {
    height: '',
    weight: '',
    bmi: '--',
    chest: '',
    waist: '',
    hip: '',
    arm: ''
  },
  async onLoad() {
    // 先读本地缓存
    const localInfo = wx.getStorageSync('userInfo') || {}
    this.setData({
      height: localInfo.height || '',
      weight: localInfo.weight || '',
      chest: localInfo.chest || '',
      waist: localInfo.waist || '',
      hip: localInfo.hip || '',
      arm: localInfo.arm || ''
    })
    this.calcBmi()
    // 再从云端拉取最新的身体数据，覆盖本地缓存
    try {
      const res = await wx.cloud.callFunction({
        name: 'login',
        data: { action: 'getUserInfo' }
      })
      const cloudInfo = res.result.userInfo || {}
      this.setData({
        height: cloudInfo.height || '',
        weight: cloudInfo.weight || '',
        chest: cloudInfo.chest || '',
        waist: cloudInfo.waist || '',
        hip: cloudInfo.hip || '',
        arm: cloudInfo.arm || ''
      })
      this.calcBmi()
      // 同步更新本地缓存
      wx.setStorageSync('userInfo', { ...localInfo, ...cloudInfo })
    } catch (err) {
      console.error('拉取云端身体数据失败', err)
    }
  },
  calcBmi() {
    const height = parseFloat(this.data.height)
    const weight = parseFloat(this.data.weight)
    if (height > 50 && height < 250 && weight > 20 && weight < 300) {
      const m = height / 100
      const bmi = (weight / (m * m)).toFixed(1)
      this.setData({ bmi })
    } else {
      this.setData({ bmi: '--' })
    }
  },
  onHeightInput(e) {
    this.setData({ height: e.detail.value })
    this.calcBmi()
  },
  onWeightInput(e) {
    this.setData({ weight: e.detail.value })
    this.calcBmi()
  },
  onChestInput(e) {
    this.setData({ chest: e.detail.value })
  },
  onWaistInput(e) {
    this.setData({ waist: e.detail.value })
  },
  onHipInput(e) {
    this.setData({ hip: e.detail.value })
  },
  onArmInput(e) {
    this.setData({ arm: e.detail.value })
  },
  async save() {
    const weight = parseFloat(this.data.weight)
    const height = parseFloat(this.data.height)
    if (isNaN(weight) || weight < 30 || weight > 200) {
      wx.showToast({ title: '请输入30-200之间的有效体重', icon: 'none' })
      return
    }
    if (isNaN(height) || height < 130 || height > 220) {
      wx.showToast({ title: '请输入130-220之间的有效身高', icon: 'none' })
      return
    }
    wx.showLoading({ title: '保存中...' })
    await wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'updateUserInfo',
        data: {
          height,
          weight,
          chest: parseFloat(this.data.chest) || null,
          waist: parseFloat(this.data.waist) || null,
          hip: parseFloat(this.data.hip) || null,
          arm: parseFloat(this.data.arm) || null
        }
      }
    })
    // 更新本地缓存
    const userInfo = wx.getStorageSync('userInfo') || {}
    userInfo.height = height
    userInfo.weight = weight
    userInfo.chest = parseFloat(this.data.chest) || null
    userInfo.waist = parseFloat(this.data.waist) || null
    userInfo.hip = parseFloat(this.data.hip) || null
    userInfo.arm = parseFloat(this.data.arm) || null
    wx.setStorageSync('userInfo', userInfo)
    wx.hideLoading()
    wx.showToast({ title: '保存成功', icon: 'success' })
    setTimeout(() => {
      wx.navigateBack()
    }, 1000)
  }
})
