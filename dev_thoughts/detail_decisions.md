# imnotheonlyone 开发决策记录

## 2026-05-14：bill-edit 支持新建分类 + 条件编辑分担人

- 新增 `bill.canEditParticipants` 轻量查询接口，返回 `{ canEditParticipants, members }`
  - 检查是否存在同币种、时间覆盖该账单 `recordedAt` 的 settlement（不限层级、不限状态）
  - 有任一 settlement 覆盖 → `canEditParticipants: false`
- `bill.update` 后端同步增加 4016 防御校验：传了 participants 但已有结账覆盖 → reject
- bill-edit 页改为始终通过 `bill.get` 加载账单数据（修复了 ledger-detail 进入时不传 data 导致表单空白的问题）
- 分担人 UI 两态：可编辑时显示勾选成员标签 + 人均金额；不可编辑时显示当前分担人（只读）+ 灰色提示
- 新建分类复用 record 页的 bottom-sheet 交互模式

