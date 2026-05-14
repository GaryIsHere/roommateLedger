# 项目说明

微信小程序项目（室友记账），使用微信云开发（CloudBase）。单云函数架构，前端原生 WXML/WXSS/JS。

## 关键文档索引

- 项目的核心设计理念和顶层思考 → `@dev_thoughts/core_idea.md`
- 项目的前端设计文档 → `@dev_thoughts/frontend_design.md`
- 项目的技术架构设计文档 → `@dev_thoughts/backend_design.md`
- 项目实际开发过程中可能存在的细节问题的 Q&A → `@dev_thoughts/dev_qa.md`，注意该文档已停止维护，应以实际代码为准
- 项目实际开发过程中的相关决策 → `@dev_thoughts/detail_decisions.md`

## 目录结构

```
├── app.js / app.json / app.wxss   ← 小程序入口、全局配置、全局样式
├── project.config.json            ← 微信 IDE 项目配置（appid: wxe962dbb59146618f）
├── sitemap.json                   ← 微信站点地图
├── icons/                         ← TabBar 图标（record/ledger/mine 各三态）
│
├── pages/                         ← 所有页面（每页 .js/.json/.wxml/.wxss）
│   ├── launch/                    ← 启动页（授权 + 判断用户状态后跳转）
│   ├── invite/                    ← 邀请落地页（通过分享卡片进入）
│   ├── family-setup/              ← 创建/加入家庭页（新用户首次进入）
│   ├── record/                    ← Tab 1「记一笔」（主操作页）
│   ├── ledger/                    ← Tab 2「账本」（汇总 + 结清方案）
│   ├── ledger-detail/             ← 明细子页（账单+结账卡片混排时间流）
│   ├── mine/                      ← Tab 3「我的」（个人中心 + 入口）
│   ├── family-manage/             ← 家庭管理（成员列表、邀请、踢出、解散）
│   ├── category-manage/           ← 分类管理（新建、排序、禁用）
│   ├── bill-detail/               ← 账单详情页
│   ├── bill-edit/                 ← 账单编辑页（复用 record 表单）
│   ├── settlement-form/           ← 结账表单页（一键结清入口）
│   └── settlement-detail/         ← 结账详情页
│
├── components/                    ← 共享自定义组件
│   ├── bottom-sheet/              ← 通用底部弹出面板
│   └── number-keyboard/           ← 自定义数字键盘（记一笔金额输入用）
│
├── utils/                         ← 前端工具函数
│   ├── cloud.js                   ← 云函数调用封装（call(action, payload)）
│   └── time.js                    ← 时间/日期/周期计算
│
├── cloudfunctions/
│   └── api/                       ← 单一云函数（所有后端逻辑）
│       ├── index.js               ← 入口：action 路由分发
│       ├── config.json            ← 超时 20s
│       ├── handlers/              ← 业务 handler（按 action 路由）
│       │   ├── admin.js           ← admin.initDB（数据库初始化）
│       │   ├── user.js            ← user.init
│       │   ├── family.js          ← family.create/join/leave/kick/dissolve/getInfo/getByFamilyId
│       │   ├── bill.js            ← bill.create/get/update/delete/list
│       │   ├── settlement.js      ← settlement.create/get/update/delete/list
│       │   ├── category.js        ← category.list/create/reorder/disable/delete
│       │   └── ledger.js          ← ledger.summary（账本聚合计算）
│       └── utils/                 ← 后端工具函数
│           ├── auth.js            ← 权限校验
│           ├── money.js           ← 金额单位转换（元↔分）
│           ├── settle.js          ← 最少转账算法
│           └── time.js            ← 时间戳与周期计算
│
└── dev_thoughts/                  ← 设计文档（非代码）
    ├── core_idea.md               ← 核心设计理念
    ├── frontend_design.md         ← 前端设计文档
    ├── backend_design.md          ← 后端架构设计文档
    ├── detail_decisions.md        ← 开发决策记录
    └── dev_qa.md                  ← 开发 Q&A
```

## 页面导航关系

```
启动页(launch) → 有家庭 → Tab页(record/ledger/mine)
               → 无家庭 → family-setup → 创建后 → Tab页
               → 分享卡片 → invite → 加入后 → Tab页

Tab 1 (record)  → bill-edit（编辑账单）
Tab 2 (ledger)  → ledger-detail（明细）→ bill-detail / settlement-detail
                → settlement-form（一键结清）
Tab 3 (mine)    → family-manage → category-manage
```

## 技术要点速查

- **金额单位**：传输和存储用「分」（整数），展示用「元」（toFixed(2)）
- **时间戳**：统一 UTC 毫秒整数；前端构造周期必须带时区偏移（`new Date('2026-04-01T00:00:00+08:00').getTime()`）
- **云函数调用**：统一 `utils/cloud.js` 的 `call(action, payload)`，返回 `{ code: 0, data }`
- **实时推送**：前端 `db.watch()` 监听 `events` 集合，按 `type` 分发处理
- **状态管理**：`app.globalData`（userInfo / familyId / familyInfo / categories）
- **错误码**：4001=权限, 4004=不存在, 4010=周期未结束, 4011=祖先已结账, 4012=已有家庭, 4015=余额未清零

## 注意

所有生产代码层面的变更，都需要简单更新 @dev_thoughts/detail_decisions.md
