# imnotheonlyone 开发决策记录

## 2026-06-15：接入微信小程序 AI（SKILL 框架）— 语音/文字记账

- 微信 AI 框架本质是 MCP：小程序向微信内置 AI 暴露原子接口，AI 做 NL 解析，开发者只处理结构化参数
- 新增 `skills/bill-skill/` 分包（需在 `app.json` 里声明 subpackage + lazyCodeLoading）
- 原子接口 `createBill`：接受 amount（元）、type、currency、categoryName、note、recordedAt
- 新增后端 action `bill.createFromAI`：自动从 OPENID 查 familyId 和成员列表，不依赖前端传参（原子接口的 JS 上下文独立，无法访问 globalData）
- 分担人 v1 固定为家庭全体成员均分，不支持指定部分成员
- 分类按名称精确匹配已有分类，匹配不到则归为「未分类」
- bill-card 原子组件通过 `wx.modelContext.getContext()` 读取 structuredContent，点击跳转 bill-detail

## 2026-05-25：账单新增 payerOpenid / payerNickName / payerAvatarUrl 字段

- 原模型隐式假设记账人 = 付款人；新增三个可选字段允许指定实际付款/收款人
- 不传时后端默认 `payerOpenid = recorderOpenid`，向后兼容（旧账单读时用 `|| recorderOpenid` 兜底）
- `ledger.js` 三处余额计算（`calcNetBalance`、`deriveSubPeriodStatus`、`summary` 子周期分桶）统一改为 `b.payerOpenid || b.recorderOpenid`
- 权限校验扩展：`bill.update` / `bill.delete` 增加 `bill.payerOpenid === OPENID` 为合法操作人（旧数据 payerOpenid 为空时不授权，与空字符串 !== OPENID 一致）
- 付款人修改约束与分担人完全相同：有 settlement 覆盖时拒绝，错误码 4016
- 前端：`bill.canEditParticipants` 接口返回值同时控制分担人和付款人是否可编辑，一次查询
- `ledger-detail` 账单卡片新文案：付款人 ≠ 记账人时"由 X 支付，由 Y 记账"；相同时"由 X 支付并记账"

## 2026-05-25：废弃 anyAncestorFullySettled / anyAncestorPartiallySettled，改为 anyAncestorSettled 存在性查询

- `ledger.summary` 祖先结账检测：原实现区分"完全结清"和"部分结清"两个 flag，通过在读路径上对每条祖先 settlement 重算余额来判断。
- 废弃原因：
  1. 重算所用的 `allBills` 仅包含当前子周期账单，不含祖先周期全量数据，余额计算结果天然错误
  2. 按设计，祖先层级只要存在结账记录，当前周期就不允许结账，两 flag 的区分对 `canSettle` 判断无实质影响，是多余的读时计算
- 改为单次 `.limit(1)` 存在性查询，结果为布尔值 `anyAncestorSettled`
- `canSettle` 同步更新为 `periodEnd < now AND hasActivity AND !anyAncestorSettled`
- 前端两处 hint（有子周期分支 + 天视图分支）合并为一条文案

## 2026-05-22：isFullySettled 补加周期已结束前置条件

- `ledger.summary` 后端：`isFullySettled` 原先只判断余额归零，父周期进行中结清子周期也会触发，导致父周期提前显示"本期已结清"并隐藏子周期列表
- 修复：加 `periodEnd < now` 前置条件，进行中的周期永远不显示"本期已结清"
- 子周期列表：已结清（`status === 'settled'`）的子周期不再展示垫钱/欠钱明细，只显示"已结清 ✓"状态标签

## 2026-05-22：修复结账表单三个严重 bug

- **一键结清不带结清建议**：`ledger.js` `goSettle()` 补传 `suggestions` URL 参数（JSON 序列化 + encodeURIComponent），`settlement-form.js` 已有解析逻辑，之前从未被触发
- **settlement-form 增加编辑模式**：URL 携带 `settlementId` 时走编辑路径，调用 `settlement.get` 加载已有数据回填表单；`submit()` 根据 `isEditMode` 分别调 `settlement.update` / `settlement.create`；编辑模式下周期和币种只读（与后端 `settlement.update` 仅接受 `transfers`/`note` 的约束对齐）
- **settlement-detail 编辑按钮无反应**：补上缺失的 `editSettle()` 方法，导航到 `settlement-form?settlementId=xxx`
- ledger-detail 三点菜单编辑结账已传 `settlementId`，无需改动，随编辑模式联通

## 2026-05-22：键盘"收起"改为"提交记账" — record 页一键提交

- `number-keyboard` 组件新增 `submitLabel` 属性（String，默认 `''`）：有值时按钮文字替换、点击 emit `submit` 而非 `close`
- `record.wxml` 传入 `submit-label="提交记账"` + `bind:submit="onKeyboardSubmit"`
- `record.js` 新增 `onKeyboardSubmit()` → 直接调用 `submit()`
- `bill-edit` 不传此属性，保持原有"收起"行为

## 2026-05-22：分类改为不必填 + 点击取消选中 + 修复禁用分类残留

- 账单分类改为不必填：`record.js` 的 `updateCanSubmit` 移除 `hasCategory` 条件
- 未选分类时后端默认 `categoryName = '未分类'`：`bill.create` 跳过分类校验，`bill.update` 允许清空分类，统一兜底
- 选中分类后再次点击取消选中：`record.js` 和 `bill-edit.js` 的 `selectCategory` 改为 toggle（`id === categoryId ? '' : id`）
- 修复：`record.js` 页面级 `categories` 未过滤 `disabled`，导致被禁用的分类仍出现在记一笔页。加 `.filter(c => !c.disabled)` 与 `globalData.categories` 和其他页面保持一致

## 2026-05-22：室友记账实时 toast 通知

- `bill.create` 的 events payload 扩展：从 `{ billId, recorderNickName }` 扩展为加上 `amount`、`currency`、`categoryName`、`type`
- `app.js` 新增 `CURRENCY_SYMBOLS` 映射和 `showBillCreatedToast()` 方法
- `bill_created` 事件从静默刷新改为弹 toast（自己记的不弹），内容格式：`{昵称}记了一笔账：{支出/收入}{符号}{金额}，{分类}`
- `bill_updated`/`bill_deleted`/`settlement_*` 保持静默刷新不变

## 2026-05-21：修复邀请链路 — 分享卡片缺失 + 启动竞态

- 两个问题：
  1. `family-manage.js` 没有 `onShareAppMessage`，分享卡片路径不带 familyId
  2. `app.onLaunch` 和 `launch.onShow` 各自独立调 `user.init` 并做路由跳转，并行时互相覆盖
- 修复方案：
  - `app.js`：`initUser()` 只做数据初始化，不跳转。新增 `waitForReady()` 供页面等待初始化完成
  - `pages/launch/launch.js`：删除重复的 `user.init`，`await app.waitForReady()` 后再做路由决策。`this.options` 用后清空防重入
  - `pages/family-manage/family-manage.js`：新增 `onShareAppMessage`，分享路径 `/pages/launch/launch?familyId=xxx`
- 路由职责收归到 launch 页：app 负责数据，launch 负责路由

## 2026-05-15：时间模型重构 — 所有周期基于完整周逐级嵌套

- 废弃自然日历月/季度/年边界。新模型：日→周→月→季度→年，逐级用中点（周四正午 UTC+8）归属，所有边界对齐周一 00:00
- 涉及文件：
  - `cloudfunctions/api/utils/time.js`：重写 `getPeriodBoundary`（月/季度/年分支）和 `getSubPeriods`（年→季度、季度→月、月→周）
  - `utils/time.js`：镜像重写 `buildPeriodBoundary`，`formatPeriodLabel` 新增 `end` 参数用中点修正季度标签，新增 `formatPeriodRange`
  - `pages/ledger/ledger.js`：导航改为通用算法（`periodStart-1天→buildPeriodBoundary`，所有层级一致），`loadData` 不再重建周期边界，新增 `resetToCurrentPeriod`
  - `pages/ledger/ledger.wxml`：周期标题下新增日期范围小字，去硬编码「本月」
  - `pages/ledger-detail/`、`pages/settlement-detail/`：`formatPeriodLabel` 调用适配
- 此前记录的 `getSubPeriods` 守卫条件 bug 因设计变更而消除（月边界已对齐周一，月→周不再需要裁剪和归属判断）
- 无旧结算数据，无需迁移

## 2026-05-14：废弃 dev_qa.md，决策内容归位到设计文档

- dev_qa.md 已删除。其中与代码匹配的设计层面决策已迁移至 frontend_design.md / backend_design.md
- 迁移要点：跨月周归属规则（backend_design §3.8）、日期翻页限制 + onShow 状态重置（frontend_design §4.3）
- 发现一个 bug：`getSubPeriods` 中跨月周归属的守卫条件 `effectiveEnd > parentEnd` 因裁剪后严格大于永假，归属判断从未触发，记录在 backend_design.md 中

## 2026-05-14：默认币种设置接入

- 之前 `mine.js` 的默认币种仅写入 `wx.setStorageSync('defaultCurrency')`，无任何页面读取，是死设置
- `record.js`（新建账单）的 `loadData()` 新增 `applyDefaultCurrency()`，从 storage 读取，无则兜底 CNY
- `ledger.js`（账本）的 `onShow()` 同样接入 `applyDefaultCurrency()`，每次进入重置为默认币种
  - 页内翻周期（goPrev/goNext/goNext/goPrev）和切币种（selectCurrency）直接调 `loadData()` 不走 `onShow`，不受影响
  - 从结算页、详情页返回时重置，符合「非默认币种是临时浏览」的假设
- `settlement-form.js` 币种由 ledger `goSettle()` 的 URL 参数传入，链路上已有默认币种，无需改动
- `bill-edit.js` 币种来自已存账单的原始数据，不应被覆盖，无需改动

## 2026-05-14：bill-edit 支持新建分类 + 条件编辑分担人

- 新增 `bill.canEditParticipants` 轻量查询接口，返回 `{ canEditParticipants, members }`
  - 检查是否存在同币种、时间覆盖该账单 `recordedAt` 的 settlement（不限层级、不限状态）
  - 有任一 settlement 覆盖 → `canEditParticipants: false`
- `bill.update` 后端同步增加 4016 防御校验：传了 participants 但已有结账覆盖 → reject
- bill-edit 页改为始终通过 `bill.get` 加载账单数据（修复了 ledger-detail 进入时不传 data 导致表单空白的问题）
- 分担人 UI 两态：可编辑时显示勾选成员标签 + 人均金额；不可编辑时显示当前分担人（只读）+ 灰色提示
- 新建分类复用 record 页的 bottom-sheet 交互模式

## 2026-05-14：分类管理拖拽排序 + 新建输入框修复

- 分类管理实现触摸拖拽排序：`touchstart` 记录起始位置 + 行高 → `touchmove` 实时计算偏移量重排列表 → `touchend` 调用 `category.reorder` 持久化
  - handle 触摸区扩大（`font-size: 48rpx`, padding 12rpx），降低安卓误触难度
  - 拖拽中行高亮（`cat-row--dragging`）：背景灰 + scale(1.02) + 阴影
- 新建分类输入框安卓塌缩修复：`bottom-sheet` 的 `scrollable=false` 时改用 `<view>` 替代 `<scroll-view>`，避免 `scroll-view` 嵌套 `<input>` 的安卓渲染 bug；同时 `.cat-input` 设显式 `height: 80rpx` + `line-height: 1.5`
- 新建分类复用 record 页的 bottom-sheet 交互模式

