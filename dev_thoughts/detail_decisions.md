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

### Decision 9: ~~bill-detail 和 settle-detail 的数据传递~~（已废弃）
Context: 最初后端没有单独的 bill.get/settlement.get 接口，详情页只能通过 URL 参数序列化传递数据
Decision: ~~跳转时通过 URL 参数 `?data=encodeURIComponent(JSON.stringify(obj))` 将完整对象序列化传入~~
Update (2026-05-13): 后续添加了 `bill.get` / `settlement.get` 接口（按 ID 查单条记录），详情页改为直接调用 get 接口加载数据，URL 只传 ID。此决策已废弃

### Decision 10: Tab 3 头像昵称使用微信官方组件
Context: dev_qa.md #6 要求用微信支持的组件获取头像昵称
Decision: 使用 button open-type="chooseAvatar" + input type="nickname" 实现。不使用已废弃的 wx.getUserInfo/wx.getUserProfile
Rationale: 符合微信自 2022 年起的新规范

---

## 阶段 5 · Integration Agent · 2026-05-13

### Decision 1: watch 实例生命周期管理
Context: backend_design.md §4.1 说 app.js 中维护 watch 实例，确保 App 级别只有一个活跃 watch
Decision: app.js 维护 `_watcher` 私有属性，`startWatch()` 方法内先调用 `stopWatch()` 关闭旧实例再创建新实例。`handleSelfKicked()` 中关闭 watch
Rationale: 显式的 close-before-create 模式保证不会重复监听；被踢后关闭 watch 避免无意义的错误回调

### Decision 2: 防抖函数的具体实现
Context: backend_design.md §4.1 要求防抖 1500ms
Decision: app.js 中使用 `_debounceTimer` + `setTimeout` 实现简单防抖，watch onChange 触发后 1500ms 内再次触发则重置计时器。只刷新账本页（ledger），不刷新其他页面
Rationale: ledger.summary 是唯一需要实时刷新的聚合计算；1500ms 间隔兼顾实时性和云函数调用频率

### Decision 3: knownMembers 初始化规则实现
Context: backend_design.md §4.2 详细说明了两阶段检测逻辑
Decision: 完全按文档实现。启动时若 `knownMembers` 为空且已有家庭 → 以当前成员列表初始化（不触发 Toast）。若 `knownMembers` 非空 → 对比差异，新增成员逐条 Toast（间隔 1.5s）。db.watch 中 member_joined 事件也触发 Toast
Rationale: 对齐文档设计，区分"首次加载"和"离线积压通知"两种场景

### Decision 4: 网络断开检测方式
Context: backend_design.md 未详细说明具体实现
Decision: 使用 `wx.onNetworkStatusChange` 监听网络变化，断开时弹 Toast 提示
Rationale: 微信原生 API 可靠且轻量，比请求失败计数方案更及时和准确

### Decision 5: kickMember 4015 引导流程的 UI
Context: backend_design.md §3.2 说返回 `pendingCurrencies` 列表，frontend_design.md 未详细说明引导流程的 UI
Decision: 在 family-manage 页中，当 kickMember 返回 4015 时，弹出 bottom-sheet 展示所有 `pendingCurrencies` 及其 `pendingPeriods`。每个 period 附带"去结账 →"链接，跳转至预填对应周期和币种的 settlement-form 页
Rationale: 底部 Sheet 是比跳转独立页面更轻量的引导方式；每条 period 可独立跳转结账

### Decision 6: 被踢成员的客户端清理
Context: backend_design.md §4.1 描述了 member_kicked 事件处理
Decision: 检测到 `payload.targetOpenid === 当前用户 openid` 时：清空 globalData.familyId/familyInfo、关闭 watch、清除 knownMembers 本地存储、Toast 提示、1.2 秒后 reLaunch 到 family-setup
Rationale: reLaunch 确保用户无法通过返回按钮回到已失效的页面；比 redirectTo/navigateBack 更彻底

### Decision 7: admin.initDB 一键初始化数据库
Context: 微信云开发的集合和索引需要预先创建；文档未涉及自动化初始化方案
Decision: 在 api 云函数中新增 `admin.initDB` action，调用 `db.createCollection()` 创建 7 个集合，调用 `db.collection().createIndex()` 建立 5 个复合索引（categories 唯一索引、members 唯一索引、bills 查询索引、settlements 查询索引、events TTL 索引）。已存在的集合跳过（errCode -502005），已存在的索引用 try/catch 包裹
Rationale: 避免开发者手动在控制台逐个创建集合和索引；部署后调用一次即可就绪

### Decision 8: bill.get / settlement.get 单条查询接口
Context: 最初设计只有 bill.list（分页）和 settlement.list（全量），缺少按 ID 查单条的接口。详情页面临数据获取问题
Decision: 新增 `bill.get(billId)` 和 `settlement.get(settlementId)`，直接调用 `db.collection.doc(id).get()` 返回单条记录。不做权限校验（详情页只读展示，权限在修改/删除时校验）
Rationale: 比 URL 参数序列化方案更可靠——不受 2KB 限制、不需要 encodeURIComponent 编解码、数据不会被截断、页面刷新后也能正常加载

---

## 阶段 6 · 联调修复 · 2026-05-13

### Decision 1: family.create / family.join 用户缺失时自动创建

Context: `app.js` 的 `initUser()` catch 分支跳转 family-setup 后不会重试 `user.init`。若 `user.init` 在 users 集合创建前执行失败，后续 `family.create` 查不到用户即抛"用户不存在"

Decision: `family.create` 和 `family.join` 中，`users.where({ openid }).get()` 返回空时，自动写入一条 users 记录（nickName/avatarUrl 为空），然后重新查询并继续。不再抛"用户不存在"错误

Rationale: 防御性修复——`user.init` 依赖外部调用时机，而 `family.create`/`family.join` 是用户主动操作，此时补救用户记录比抛错更合理

### Decision 2: 新建分类确认按钮的 disabled 判定从 WXML 移到 JS

Context: record.wxml 中确认按钮 `disabled="{{!newCategoryName.trim()}}"`，模拟器中填写文字后按钮仍灰色不可点击

Decision: 在 `onCatNameInput` 中用 JS 计算 `canCreateCategory = !!val.trim()`，`showAddCategory` 时重置为 `false`，WXML 改为 `disabled="{{!canCreateCategory}}"`

Rationale: 微信小程序 WXML 模板表达式对 String.prototype 方法（如 `.trim()`）的求值兼容性不稳定，JS 端计算更可靠

### Decision 3: bottom-sheet 内 input 高度显式指定

Context: bottom-sheet 中新建分类的 `<input>` 文字被纵向截断，上下各遮住一半

Decision: `.cat-input` 补充 `height: 80rpx; line-height: 40rpx`，配合已有 `padding: 20rpx` 使文本在 40rpx 行高内垂直居中，总输入框高度 80rpx

Rationale: 小程序 `<input>` 在 `scroll-view` 内高度计算行为不一致，显式设 height 避免被 scroll-view 压缩

### Decision 4: 记账后表单分类重置为空

Context: 原设计文档要求"性质回到上次选择"，但实际使用中连续记账时保留上次分类会导致误记
Decision: `resetForm()` 中将 `categoryId` 重置为空字符串，而非保留上次选择
Rationale: 用户反馈——每次记账后分类应重置，避免连续记账时忘记切换分类

### Decision 5: UI 文案 "性质" → "类别"

Context: 用户反馈"性质"不够直观
Decision: record.wxml 和 bill-edit.wxml 中表单标签从"性质"改为"类别"
Rationale: "类别"更贴近日常用语，对用户更友好

### Decision 6: ledger.summary 子周期补 _billCount 字段

Context: 前端 ledger.js 中 `billCount` 从 `subPeriod._billCount` 求和，但后端未返回此字段，导致账本页"明细 0 笔"始终显示 0
Decision: 后端 ledger.summary 中每个 subPeriod 新增 `_billCount: bucket.bills.length + bucket.settlements.length`
Rationale: 前端已有求和逻辑，后端补齐数据即可，最小改动

### Decision 7: selectCategory / toggleMember 未触发 canSubmit 重算

Context: `updateCanSubmit()` 只在 `onKeyboardChange()` 和 `resetForm()` 中被调用，用户选择分类或切换分担人后 `canSubmit` 不更新，按钮始终灰色
Decision: 在 `selectCategory()` 和 `toggleMember()` 末尾追加 `this.updateCanSubmit()` 调用
Rationale: 遗漏——这两个交互都会改变提交前置条件，必须触发重新判定

### Decision 8: family-setup 页面简化

Context: "扫码 / 链接加入"按钮无 bindtap 事件，点击无反应，且设计上加入家庭通过分享卡片被动触发，无需主动操作按钮
Decision: 移除该按钮，仅保留"+ 创建一个家庭"主按钮，下方文案改为"你也可以让室友分享邀请给你，加入ta已经创建好的家庭"
Rationale: 消除无功能按钮的困惑；文案改为自然语言引导，说明加入方式即可

### Decision 9: 页面顶部间距统一为 CSS 变量

Context: family-setup 和 invite 页面的 `.page` 顶部 padding 硬编码为 `80rpx`，在不同机型上适配不佳
Decision: app.wxss 新增 `--page-top: 48rpx` 变量，两页面改用 `var(--page-top)` 替代硬编码值
Rationale: 统一管理页面顶部间距，后续可按需从 JS 动态改写此变量实现更精细的适配

### Decision 10: 各表单 input 高度与行高统一

Context: family-setup 家庭名称输入框占位文字偏高、family-manage 底部 Sheet 内编辑名称的输入框拥挤。最初尝试对 family-setup 的无边框下划线输入框用纯 padding 方案（`padding: 28rpx 0`，无 height/line-height），结果更差——输入文字完全不可见、部分机型上 label 覆盖 input 区域
Decision: **所有** WeChat `<input>` 组件都必须显式设置 `height` 和 `line-height`，无论是否有边框。family-setup `.name-input`：`height: 72rpx; line-height: 72rpx; padding: 0`；family-manage `.name-input`：`height: 88rpx; line-height: 40rpx; padding: 24rpx`
Rationale: WeChat `<input>` 是原生组件，不遵循 Web 盒模型。没有显式 height 时，原生渲染区域可能塌缩为零或极小值，导致文本被 clip、元素被相邻元素覆盖。纯 padding 方案在 Web 上可行，在小程序原生组件上不可靠。所有 input 统一走 height+line-height 方案

### Decision 11: 账本明细计数改用 totalCount 直接取值

Context: 阶段 6 Decision 6 在云函数子周期中加了 `_billCount`，前端从子周期求和。但用户反馈仍显示 0 笔
Decision: 云函数 `ledger.summary` 返回顶层新增 `totalCount: allBills.length + settlementsInPeriod.length`，前端直接读取 `summary.totalCount`，不再遍历子周期累加
Rationale: 子周期分桶求和即使逻辑正确也引入了不必要的间接层；顶层直接给出总笔数更简单可靠

### Decision 13: createCategory 未触发 canSubmit 重算

Context: 新家庭无分类，用户需通过 `+` 新建分类。`createCategory()` 中 `setData({ categoryId })` 后未调用 `updateCanSubmit()`，导致 `canSubmit` 保持为 `false`，按钮不可点击。切换收支类型后再从列表选择分类时走 `selectCategory()`（含 `updateCanSubmit()`），按钮才可点

Decision: 在 `createCategory()` 的 `setData({ categoryId })` 之后追加 `this.updateCanSubmit()`

Rationale: 与 Decision 7 同类问题——改变提交前置条件的操作必须触发 `updateCanSubmit()` 重算

### Decision 12: 编辑账单页支持币种切换

Context: bill-edit 页面币种字段显示为静态文本，用户无法修改币种
Decision: bill-edit 页复用 record 页的币种选择模式——币种行可点击弹出 bottom-sheet 选择器，展示 7 种常用币种（CNY/USD/EUR/JPY/GBP/HKD/KRW），选中后更新 amount-display 的货币符号和表单的 currency 值。后端 bill.update 已支持 currency 字段更新
Rationale: 用户可能记错币种需要修改；复用 record 页的 CURRENCIES 常量和交互模式保持一致性

## 阶段 7 · 联调修复补充 · 2026-05-14

### Decision 14: 昵称/头像更新同步到 members 表

Context: 用户空昵称创建家庭后记账，账单详情页分担区域显示 `: 71.80`（昵称为空）。根因是 `mine.js` 设置昵称后只更新了 `app.globalData`，没有回写后端，且 `members` 集合的冗余昵称只在 `family.create`/`family.join` 时写入，永不更新。

Decision: `user.init` 中更新 `users` 表昵称/头像时，同步更新 `members` 表中 `(familyId, openid)` 匹配的记录。`mine.js` 的 `onChooseAvatar` 和 `onNickBlur` 中新增 `call('user.init', ...)` 调用。

Rationale: `members.nickName` 是冗余字段，应跟随权威源 `users` 同步变更。历史账单中的 `participants[].nickName` 不追溯更新（冻结在记账时点，设计如此）。

---

## 阶段 8 · 配色优化 · 2026-05-14

### Decision 1: 主色从 Logo 提取，全面替换深蓝黑

Context: Logo 主色为暖橙 `#FD760D`，但前端设计文档和实际 CSS 变量中 `--color-primary` 为 `#1A1A2E`（深蓝黑），两者毫无关联

Decision: `--color-primary` 改为 `#FD760D`（Logo 橙），新增 `--color-text: #1A1A2E` 用于正文、`--color-primary-light: #FEECD6`（浅橙背景）、`--color-primary-dark: #D45E00`（按下态）。`--color-bg` 从 `#F5F5F7`（冷灰）改为 `#FBF9F6`（暖白），`--color-border` 从 `#E5E7EB` 改为 `#E8E4DF`（暖调灰），新增 `--color-bg-secondary: #F0EDEA` 替代 `#F0F0F5`（冷灰次级背景）

Rationale: 品牌一致性——Logo 主色即 App 主色是设计基本原则。暖色 Logo 需要暖色背景体系支撑，冷灰背景会让橙色显得突兀

