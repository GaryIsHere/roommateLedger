# imnotheonlyone 开发决策记录

> 本文档由 Claude Agent Team 在开发过程中自动生成，记录各阶段在文档未明说处做出的关键实现决策。

---

## 阶段 0+1+2 · Backend Agent · 2026-05-13

### Decision 1: UTC+8 时区偏移的内部实现方式
Context: backend_design.md §6.2 要求前端构造 periodStart 时使用 `new Date('...T00:00:00+08:00').getTime()`，云函数侧文档说"硬编码 +08:00 偏移"
Decision: 云函数 utils/time.js 通过 `const UTC8 = 8 * 60 * 60 * 1000` 常量硬编码，以 UTC 毫秒为基础，通过 `Math.floor((ts + UTC8) / 86400000)` 计算东八区天数，再反推当天 00:00 UTC 毫秒。所有周期边界从 UTC+8 00:00 起算，月/季度末使用 `Date.UTC(year, month, 0, 23-8, 59, 59, 999)` 方式精确到东八区 23:59:59.999
Rationale: 小程序云函数 Node 版本不确定，硬编码常量避免 Intl API 依赖风险；`+08:00` 偏移通过换算为 UTC 毫秒统一处理，避免跨 DST 边界时的不确定性

### Decision 2: cloud.js 不内置 wx.showLoading
Context: backend_design.md §5.1 说"统一处理 loading、错误提示"，但未说明 showLoading 粒度
Decision: utils/cloud.js 的 call() 函数只做错误 Toast 提示，不自动调用 showLoading。各页面自行控制 loading 状态
Rationale: 不同页面 loading 需求不同——有的需要骨架屏、有的需要按钮 loading 态、有的需要下拉刷新——统一 showLoading 会限制灵活性

### Decision 3: 月内子周期「周归属月」的 50/50 边界规则
Context: dev_qa.md #14 说明"一周中各天在哪个月更多，这周就算哪个月"，backend_design.md 未细化恰好各 3.5 天的情况
Decision: 50/50 时取周四所在月份（ISO 8601 周归属规则）。实现方式为取周的中间点（weekStart + 3.5 天），检查该时间点在 UTC+8 下的月份，与该月起始的月份比较——若不匹配则该周不属于该月，跳过
Rationale: ISO 8601 标准以周四确定周归属，已广泛使用；同日历周跨越两个月的情况极少出现 50/50（一个月天数不是 7 的倍数），但需有明确规则避免未定义行为

### Decision 4: `fetchAllBills` 的导出方式
Context: backend_design.md 要求 ledger.summary 使用分页循环加载全量 bills；family.js 的 kickMember 算法同样需要全量加载
Decision: 将 fetchAllBills 实现在 ledger.js 中并导出，family.js 直接 `require('./ledger').fetchAllBills` 复用，同时支持通用集合查询（传入 `{ collection, query }`）和默认 bills 查询
Rationale: 避免在两个 handler 中分别实现相同的分页循环逻辑；支持通用集合查询使 kickMember 中的 settlements 全量加载也能复用同一函数

### Decision 5: family.getByFamilyId 不做频率限制
Context: backend_design.md §3.2 提到"限制同一设备每分钟最多 5 次"，但 dev_qa.md #29 明确"目前版本不考虑这个顾虑"
Decision: v1 不实现频率限制，任何调用均可无限制访问。返回结构包含 `exists: boolean` 字段，家庭不存在时返回 `{ exists: false }` 而非抛错
Rationale: 对齐 dev_qa.md #29 的决策——文档已将此标记为 v1 已知隐私边界并接受

### Decision 6: family.join 幂等性处理
Context: backend_design.md §3.2 说明"members 集合对 (familyId, openid) 建立唯一索引；若写入时触发重复键错误，捕获该错误并返回成功"
Decision: 在实际写入 members 之前先查询是否已是成员（`members.where({ familyId, openid }).get()`），已存在则返回 `{ alreadyMember: true }`，不依赖唯一索引报错捕获
Rationale: 微信云开发的 db.collection.add 不会像传统 MongoDB 那样返回明确的重复键错误码；前置查询更简单可靠，且能区分"已加入"和真正的新增

### Decision 7: 页面和云函数文件命名约定
Context: 文档未明说 page 目录内的文件命名约定
Decision: 每个 page 目录下的 4 个文件与目录同名（如 `pages/record/record.js`），云函数 handler 文件与 handler 名对应（`handlers/user.js` 导出 `init`）
Rationale: 微信小程序原生开发的标准做法，各 page 文件命名与目录一致，方便在开发者工具中快速定位

### Decision 8: app.js 中 cloud.init 失败的 fallback 策略
Context: 文档未明说云开发初始化失败时的处理
Decision: app.js onLaunch 中不做 cloud.init 结果判断，依赖后续 cloud.callFunction 的 catch 进行错误处理。若 user.init 失败，统一跳转 family-setup 页面
Rationale: cloud.init 本身很少失败（配置正确即可），真正的错误场景是网络不通或云函数未部署，应该在具体 API 调用层面处理而非初始化时判断

### Decision 9: tabBar 图标的占位实现
Context: dev_qa.md #31 说"逻辑先写出来，然后用占位的东西先占一下"
Decision: 使用 .NET System.Drawing 库生成 3 对 81x81 的圆形图标 PNG——未选中态灰色(#8E8E93)、选中态深蓝黑(#1A1A2E)。简单圆形 fillEllipse，无其他装饰
Rationale: tabBar 图标是硬需求（不配图标 tabBar 不渲染），纯色圆形简单且能在各种背景下识别；后续可替换为正式设计

---

## 阶段 3+4 · Frontend Agent · 2026-05-13

### Decision 1: bottom-sheet 组件的 scrollable 属性
Context: frontend_design.md §7.3 要求 Sheet 弹出动画为 250ms ease-out，未说明内部内容滚动策略
Decision: bottom-sheet 组件默认开启 scroll-y，内部使用 scroll-view 包裹 slot 内容。容器 max-height 为 70vh
Rationale: 大部分 Sheet 使用场景内容量可能超过屏幕高度；scroll-view 比 overflow-y 更可靠地在小程序中处理滚动

### Decision 2: 自定义键盘的遮罩 z-index 层级
Context: 文档未说明键盘与 bottom-sheet 同时出现时的层级关系
Decision: number-keyboard 的 z-index 为 1100，bottom-sheet 为 1000。键盘始终在 Sheet 之上
Rationale: 实际使用中两者互斥显示，不需要同时出现。高层级预留避免意外重叠

### Decision 3: Tab 1 金额输入不依赖 focus/blur 策略
Context: dev_qa.md #8 说"监听 focus 后立即 blur，再展示自定义键盘"
Decision: 金额展示区直接绑定 click 事件而非 input 元素，点击后直接 showKeyboard。不使用 focus/blur 切换策略
Rationale: 使用 view+text 展示金额比 input 元素更可控，完全避免系统键盘弹出，用户体验更流畅

### Decision 4: 分类的支出/入账过滤逻辑
Context: frontend_design.md §3.5 说分类"横向滚动"，切换支出/入账时清空已选分类
Decision: 内置分类分为支出类（餐饮、购物、交通、住房、娱乐、医疗、其他）和入账类（工资、奖金、投资、退款、其他）。自定义分类两种类型均显示。切换 type 时前端过滤 categories 列表
Rationale: 支出/入账的分类语义不同，共用数据库集合减少复杂度，过滤逻辑在前端完成

### Decision 5: 账本周期翻页的偏移算法
Context: frontend_design.md §4.3 说左右翻页，不允许未来日期
Decision: ← → 按钮根据周期类型计算偏移量（day ±1天, week ±7天, month/quarter/year 按日历周期），重新调用 buildPeriodBoundary 确定精确边界。canNext 由 isOngoing(periodEnd) 判断
Rationale: 偏移计算使用当前 periodStart 做参考点，buildPeriodBoundary 保证边界在天首尾的精确性

### Decision 6: 明细子页的数据合并与排序
Context: frontend_design.md §4.6 说结账记录按 settlingPeriodEnd、账单按 recordedAt 降序合并
Decision: 前端并行拉取 bill.list（分页20）和 settlement.list（全量），统一格式后按时间戳降序合并。bills 支持分页加载，settlements 一次性全量
Rationale: 周期内 settlements 数量极少（0-3条），全量加载成本低；bills 分页避免首屏加载瓶颈

### Decision 7: 账本中 memberBalances 的昵称/头像补齐
Context: ledger.summary 返回的 memberBalances 只有 openid + balance
Decision: 前端收到后通过 app.globalData.familyInfo.members 做 openid→昵称/头像的映射
Rationale: 后端不返回冗余用户信息减少数据量，成员列表已在 globalData 中缓存

### Decision 8: settle-form 成员选择器共享一个 bottom-sheet
Context: frontend_design.md §4.7 要求底部 Sheet 单选
Decision: 多条 transfer 共享一个 bottom-sheet，通过 pickerField 和 pickerIdx 区分当前编辑的是哪条 transfer 的 from/to 字段
Rationale: 复用一个 Sheet 比每条 transfer 两个独立 Sheet 更简洁

### Decision 9: bill-detail 和 settle-detail 的数据传递
Context: 后端没有单独的 bill.get/settlement.get 接口
Decision: 跳转时通过 URL 参数 `?data=encodeURIComponent(JSON.stringify(obj))` 将完整对象序列化传入；同时支持仅传 id 作为降级
Rationale: 单条账单/结账记录的序列化在 URL 2KB 限制内

### Decision 10: Tab 3 头像昵称使用微信官方组件
Context: dev_qa.md #6 要求用微信支持的组件获取头像昵称
Decision: 使用 button open-type="chooseAvatar" + input type="nickname" 实现。不使用已废弃的 wx.getUserInfo/wx.getUserProfile
Rationale: 符合微信自 2022 年起的新规范
