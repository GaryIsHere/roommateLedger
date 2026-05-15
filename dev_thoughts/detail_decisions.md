# imnotheonlyone 开发决策记录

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

