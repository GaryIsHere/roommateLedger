# 后端架构设计文档

> 技术栈：微信云开发（CloudBase）。无独立服务器，所有后端逻辑通过云函数实现，数据存储在云数据库，实时推送使用云开发消息推送能力。

---

## 一、整体架构

```
前端（小程序）
    │
    ├── wx.cloud.callFunction('api', { action, payload })  ← 统一调用单一云函数
    ├── db.collection().watch()   ← 实时监听数据库变化（WebSocket）
    └── wx.requestSubscribeMessage() ← 订阅消息推送（触达离线用户）
    
云开发环境
    ├── 云函数（Cloud Functions）
    │     └── api          单一云函数，内部按 action 路由到各业务 handler
    │
    ├── 云数据库（MongoDB 兼容）
    │     ├── users
    │     ├── families
    │     ├── members
    │     ├── bills
    │     ├── settlements
    │     └── categories
    │
    └── 云存储（头像等静态资源）
```

### 1.1 单云函数架构说明

所有业务逻辑部署为**单一云函数 `api`**，内部按 `action` 字段路由到对应 handler。

**选择此方案的原因**：
- **冷启动**：6 个独立云函数意味着 6 个独立的冷启动实体；合并为 1 个后，启动页 `user.init` 首次调用的冷启动延迟是用户能感知到的唯一一次。
- **共享工具代码**：金额转换、时间戳处理、最少转账算法等可以直接 `require('./utils/...')`，无需云函数层或代码复制。
- **接口结构不变**：前端调用格式 `{ action, payload }` 保持不变，唯一的区别是 `callFunction` 的 `name` 固定为 `'api'`。

**目录结构**：

```
cloudfunctions/
└── api/
    ├── index.js            ← 入口，仅做 action 路由
    ├── config.json         ← 超时设置：{ "timeout": 20 }
    ├── package.json
    ├── handlers/
    │   ├── user.js         ← user.init
    │   ├── family.js       ← family.*
    │   ├── bill.js         ← bill.*
    │   ├── settlement.js   ← settlement.*
    │   ├── category.js     ← category.*
    │   └── ledger.js       ← ledger.summary
    └── utils/
        ├── money.js        ← 金额单位转换（元↔分）
        ├── time.js         ← 时间戳与周期计算
        ├── settle.js       ← 最少转账算法
        └── auth.js         ← 权限校验（成员资格、记录归属）
```

**`index.js` 路由入口**：

```js
const handlers = {
  'user.init':          require('./handlers/user').init,
  'family.create':      require('./handlers/family').create,
  'family.getByFamilyId': require('./handlers/family').getByFamilyId,
  'family.join':        require('./handlers/family').join,
  'family.updateName':  require('./handlers/family').updateName,
  'family.leave':       require('./handlers/family').leave,
  'family.kickMember':  require('./handlers/family').kickMember,
  'family.dissolve':    require('./handlers/family').dissolve,
  'family.getInfo':     require('./handlers/family').getInfo,
  'bill.create':        require('./handlers/bill').create,
  'bill.get':           require('./handlers/bill').get,
  'bill.update':        require('./handlers/bill').update,
  'bill.delete':        require('./handlers/bill').delete,
  'bill.list':          require('./handlers/bill').list,
  'settlement.create':  require('./handlers/settlement').create,
  'settlement.get':     require('./handlers/settlement').get,
  'settlement.update':  require('./handlers/settlement').update,
  'settlement.delete':  require('./handlers/settlement').delete,
  'settlement.list':    require('./handlers/settlement').list,
  'admin.initDB':       require('./handlers/admin').initDB,
  'category.list':      require('./handlers/category').list,
  'category.create':    require('./handlers/category').create,
  'category.reorder':   require('./handlers/category').reorder,
  'category.disable':   require('./handlers/category').disable,
  'category.delete':    require('./handlers/category').delete,
  'ledger.summary':     require('./handlers/ledger').summary,
}

exports.main = async ({ action, payload }, context) => {
  const handler = handlers[action]
  if (!handler) return { code: 4040, message: `未知 action: ${action}` }
  try {
    const data = await handler(payload || {}, context)
    return { code: 0, data }
  } catch (e) {
    return { code: e.code || 5000, message: e.message || '服务端错误' }
  }
}
```

**超时配置**：整个 `api` 云函数统一设置 20 秒超时（`config.json`）。`ledger.summary` 是其中计算量最大的 action，20 秒对包含分页循环数据库查询和聚合计算的场景留有足够余量；其他轻量 action 通常在 1 秒内完成，统一超时不影响它们。

---

## 二、数据库设计

### 2.1 users（用户）

```js
{
  _id: string,           // 云数据库自动生成
  openid: string,        // 微信 openid，唯一索引
  nickName: string,      // 微信昵称
  avatarUrl: string,     // 微信头像 URL
  familyId: string|null, // 当前所属家庭 ID（v1 单家庭）
  createdAt: timestamp
}
```

权限：用户只能读写自己的记录（`doc._openid == auth.openid`）。

---

### 2.2 families（家庭）

```js
{
  _id: string,
  name: string,          // 家庭名称，最长 20 字
  creatorOpenid: string, // 创建者 openid
  createdAt: timestamp,
  updatedAt: timestamp
}
```

权限：家庭成员可读；仅创建者可修改 `name`；`_id` 全局可读（落地页展示需要）。

> **已知隐私边界（v1 接受）**：`getByFamilyId` 无需登录即可返回家庭名称及所有成员的昵称、头像。任何持有邀请链接的人均可查询。邀请链接由创建者主动分享，v1 不做频率限制。

---

### 2.3 members（家庭成员关系）

```js
{
  _id: string,
  familyId: string,      // 索引
  openid: string,        // 索引
  nickName: string,      // 冗余存储，避免跨表查询
  avatarUrl: string,
  joinedAt: timestamp
}
```

权限：同家庭成员可读；本人可删除自己（退出家庭）。

冗余说明：`nickName` / `avatarUrl` 在 `user.init` 时随 `users` 表同步更新。历史账单中的 `participants[].nickName` 冻结在记账时点，不追溯更新。

---

### 2.4 bills（账单）

```js
{
  _id: string,
  familyId: string,      // 索引
  type: 'expense'|'income',
  amount: number,        // 单位：分（整数存储，避免浮点精度问题）
  currency: string,      // 'CNY'|'USD'|'EUR' 等 ISO 4217
  categoryId: string,    // 关联 categories._id
  categoryName: string,  // 冗余，防止分类被删除后丢失展示信息
  participants: [        // 分担人列表
    { openid: string, nickName: string, avatarUrl: string, share: number } // share 单位：分；nickName/avatarUrl 冗余存储，防止成员退出后丢失展示信息
  ],
  recorderOpenid: string,  // 记账人，同时为垫付人（实际掏钱的人）
  recorderNickName: string,// 记账人昵称（冗余，防止记账人退出家庭后账单详情页无法展示姓名）
  note: string,            // 备注，可为空
  recordedAt: timestamp, // 对外排序和展示用的记账时间。v1 由云函数在写入时取服务端时间（前端不传）；未来版本支持用户自定义时此字段改为用户输入值。前端排序和筛选统一以此字段为准。
  createdAt: timestamp   // 服务端实际写入时间，仅用于审计/调试，不对前端暴露排序逻辑
}
```

索引：`familyId + currency + recordedAt`（三字段复合索引，等值字段在前、范围字段在后，完整覆盖 `ledger.summary` 和 `bill.list` 的所有过滤条件，无需内存二次过滤）。

权限：同家庭成员可读；记账人或创建者可修改 / 删除；任意家庭成员可创建。

尾差处理：由云函数在写入前计算，多出的 1 分加到 `participants[0]` 的 `share`，与记账人是否在分担人中无关，前端不做此计算。

---

### 2.5 settlements（结账记录）

```js
{
  _id: string,
  familyId: string,           // 索引
  currency: string,           // ISO 4217，继承自发起结账时账本筛选的币种，不同币种账目完全隔离
  settlingPeriodType: string,  // 结账周期类型：'day'|'week'|'month'|'quarter'|'year'
  settlingPeriodLevel: number, // 周期层级：0=day, 1=week, 2=month, 3=quarter, 4=year（云函数写入，用于祖先层级比较查询）
  settlingPeriodStart: timestamp, // 结账周期起始（inclusive，精确到天开始 00:00:00，UTC 毫秒整数）
  settlingPeriodEnd: timestamp,   // 结账周期结束（inclusive，精确到天末尾 23:59:59，UTC 毫秒整数）
  transfers: [
    {
      fromOpenid: string,
      fromNickName: string,
      toOpenid: string,
      toNickName: string,
      amount: number      // 单位：分
    }
  ],
  note: string,
  recorderOpenid: string,
  recordedAt: timestamp,  // 实际录入时间，仅用于展示，不用于计算归属
  createdAt: timestamp
}
```

索引：`familyId + currency + settlingPeriodStart + settlingPeriodEnd`（复合，账本周期查询高频）。

**核心约定**：一条结账记录参与计算的范围，由 `settlingPeriodStart/End` 决定，而非 `recordedAt`。当查看周期 Q 满足 `Q.start <= settlingPeriodStart AND Q.end >= settlingPeriodEnd` 时，该结账记录纳入 Q 的净余额计算。展示时，结账记录按 `settlingPeriodEnd` 排序，出现在其所结清周期的末尾。

**settlement 的两种内部查询模式**（均在 `ledger.summary` 云函数内部执行，非前端接口）：

**模式 A：纳入净余额计算**（结账周期完全包含于当前查看周期）

```
familyId == Q.familyId
AND currency == Q.currency
AND settlingPeriodStart >= Q.periodStart   // 闭区间，精确到毫秒
AND settlingPeriodEnd   <= Q.periodEnd     // 闭区间，精确到毫秒
```

用途：找出"属于"当前查看周期的所有结账记录，纳入净余额逐笔计算。

**模式 B：祖先结账检测**（结账周期完全覆盖当前查看周期，且层级严格更高）

```
familyId == Q.familyId
AND currency == Q.currency
AND settlingPeriodStart <= Q.periodStart   // 祖先周期的起点 ≤ 当前周期起点
AND settlingPeriodEnd   >= Q.periodEnd     // 祖先周期的终点 ≥ 当前周期终点
AND settlingPeriodLevel >  Q.periodLevel   // 严格更高层级，排除同层级记录
```

用途：检测是否存在"包住"当前周期的更大粒度结账记录，决定是否禁止在当前周期发起新结账，并生成 `anyAncestorFullySettled` / `anyAncestorPartiallySettled` 标志。

> 两个模式的边界均为**闭区间**（`>=` / `<=`），与 `settlingPeriodStart/End` 字段定义（精确到天的首尾毫秒）保持一致，不使用开区间。实现时直接比较 UTC 毫秒整数即可，不做日期字符串转换。

权限：同 bills。

---

### 2.6 events（实时推送事件）

```js
{
  _id: string,
  familyId: string,      // 索引，前端 watch 过滤条件
  type: string,          // 事件类型：见下方枚举
  senderOpenid: string,  // 触发者 openid
  payload: object,       // 事件附带数据（如 nickName、billId 等）
  createdAt: timestamp,
  expireAt: timestamp    // createdAt + 1小时，到期后由清理逻辑删除
}
```

**事件类型枚举**：

| type | 触发时机 | payload 示例 |
|------|---------|-------------|
| `bill_created` | bill.create 成功 | `{ billId, recorderNickName }` |
| `bill_updated` | bill.update 成功 | `{ billId }` |
| `bill_deleted` | bill.delete 成功 | `{ billId }` |
| `settlement_created` | settlement.create 成功 | `{ settlementId }` |
| `settlement_updated` | settlement.update 成功 | `{ settlementId }` |
| `settlement_deleted` | settlement.delete 成功 | `{ settlementId }` |
| `member_joined` | family.join 成功 | `{ nickName }` |
| `member_kicked` | family.kickMember 成功 | `{ targetOpenid }` |

权限：同家庭成员只读；云函数以管理员权限写入。

**清理逻辑**：每次云函数写入新 event 后，顺手执行一次清理：`events.where({ familyId, expireAt: _.lt(Date.now()) }).remove()`，删除本家庭内已过期的记录。不引入独立定时任务。

---

### 2.7 categories（分类）

```js
{
  _id: string,
  familyId: string,      // 索引，分类全家共用
  name: string,          // 最长 10 字
  order: number,         // 排序权重
  disabled: boolean,     // true = 禁用（有账目引用时不可删除，只禁用）
  createdAt: timestamp
}
```

索引：`(familyId, name)` 唯一索引，保证同一家庭内分类名不重复（含已禁用分类）。

权限：同家庭成员可读写；禁用 / 排序操作同成员均可操作（v1 不限）。

---

## 三、业务 Handler 设计

所有 handler 函数签名统一为 `async (payload, context) => data`，抛出错误时使用带 `code` 属性的 Error 对象（由 `index.js` 统一捕获并转换为出参格式）：

```js
// 出参（由 index.js 统一包装）
{ code: 0|非0, data: any, message: string }

// 业务错误抛出方式
const err = new Error('该周期尚未结束，不可结账')
err.code = 4010
throw err
```

**错误码规范**：

| 码段 | 含义 |
|------|------|
| `4001` | 权限不足（非成员、非创建者、非记账人） |
| `4004` | 记录不存在 |
| `4010` | 结账周期未结束 |
| `4011` | 祖先周期已有结账记录 |
| `4012` | 用户已属于其他家庭（v1 不支持多家庭） |
| `4013` | 创建者不可退出家庭 |
| `4014` | 分类有账目引用，不可删除（前端切换为 disable） |
| `4015` | 被踢成员有未结清余额，需先完成结账 |
| `4040` | 未知 action |
| `5000` | 服务端内部错误（兜底） |

---

### 3.1 user

| action | 说明 |
|--------|------|
| `init` | 首次登录：获取 openid，写入/更新 users，返回用户信息及 familyId |

**init 流程**：
1. `cloud.getWXContext()` 获取 `openid`。
2. `users.where({ openid }).get()` 查询是否已存在。
3. 存在 → 更新昵称/头像（如有变化），返回现有记录；不存在 → `users.add(...)` 新建。
4. 若用户有 `familyId`，同步更新 `members` 表中 `(familyId, openid)` 匹配记录的 `nickName` / `avatarUrl` 冗余字段。
5. 若 `familyId` 非空，调用 `family.getInfo` 验证家庭是否仍存在：
   - 家庭存在 → 一并返回家庭信息和成员列表（减少启动时的请求次数）。
   - 家庭不存在（已解散或数据异常）→ 清空该用户的 `familyId`（`users.update({ familyId: null })`），按「无家庭」逻辑返回，前端跳转至创建/加入家庭页。

---

### 3.2 family

| action | 说明 |
|--------|------|
| `create` | 创建家庭，写 families + members，更新 users.familyId |
| `getByFamilyId` | 通过 familyId 查询家庭信息（含成员列表），落地页使用，**无需登录态** |
| `join` | 加入家庭，写 members，更新 users.familyId，触发推送 |
| `updateName` | 修改家庭名称（仅创建者） |
| `leave` | 退出家庭（**仅非创建者**），删除 members 记录，清空 users.familyId |
| `kickMember` | 移出成员（**仅创建者**），踢出前强制校验余额归零 |
| `dissolve` | 解散家庭（**仅创建者**），删除家庭所有数据，清空所有成员 users.familyId |
| `getInfo` | 查询家庭信息 + 成员列表 |

**create 流程**：
1. 验证用户无 `familyId`（v1 不允许多家庭）。
2. 若 `users` 中不存在该 openid 的记录（如 `user.init` 未成功执行），自动写入一条 users 记录（nickName/avatarUrl 为空）。
3. 事务写入：`families.add` → `members.add` → `users.update({ familyId })`。

**join 流程**：
1. 验证用户无 `familyId`。
2. 验证家庭存在。
3. 若 `users` 中不存在该 openid 的记录，自动写入一条 users 记录。
4. 幂等处理：先查询是否已是成员（`members.where({ familyId, openid }).get()`），已存在则返回 `{ alreadyMember: true }`，不重复写入。
5. 非幂等场景：`members.add` → `users.update({ familyId })`。
6. 往 `events` 写入 `{ type: 'member_joined', payload: { nickName } }`，并执行过期清理（见 §2.6）。在线成员通过 watch 收到通知；离线成员通过下次启动的本地存储对比补偿（见 §4.2）。

**leave 流程**：
1. 验证调用者**不是** `families.creatorOpenid`（若是则返回错误「创建者不可退出家庭，如需离开请解散家庭」）。
2. 串行执行（无需事务，两步均幂等）：
   - `users.where({ openid: callerOpenid }).update({ familyId: null })`
   - `members.where({ familyId, openid: callerOpenid }).remove()`
   - 先清空 `users.familyId`，确保用户立即处于无家庭状态；即使第二步失败，下次启动时 `user.init` 会重新验证成员关系并补偿清理。

**kickMember 流程**：
1. 校验调用者为 `families.creatorOpenid`。
2. 校验 `targetOpenid ≠ 调用者openid`（不能踢自己）。
3. 校验 `targetOpenid` 是当前家庭成员。
4. **余额归零校验**：
   - 查询家庭内所有出现过的币种（`bills.where({ familyId }).distinct('currency')`）。
   - 对每个币种，全量加载该家庭自成立以来的所有 bills 和 settlements（复用 `fetchAllBills` 分页循环），在内存中完成后续所有计算，不再额外查库。
   - 以家庭成立时间为起点、`Date.now()` 为终点，计算 `targetOpenid` 的累计净余额。若净余额为零，该币种无需结账，跳过。
   - 若净余额非零，对该币种执行**自上而下递归**寻找待结账周期列表（见下文算法）。
   - 若任意币种有待结账周期，返回错误码 `4015`，附带：
     ```js
     {
       pendingCurrencies: [
         {
           currency: string,
           pendingPeriods: [
             { periodType, periodStart, periodEnd }  // 可能有多条
           ]
         }
       ]
     }
     ```
5. 所有币种余额均为零 → 执行踢出：
   - `members.where({ familyId, openid: targetOpenid }).remove()`
   - `users.where({ openid: targetOpenid }).update({ familyId: null })`
   - 往 `events` 写入 `{ type: 'member_kicked', payload: { targetOpenid } }`，并执行过期清理（见 §2.6）。被踢成员在线时通过 watch 收到通知后自动跳转至创建/加入家庭页。

**待结账周期列表的递归算法**：

从最粗粒度（`year`）开始，对每个子周期递归判断，所有计算均在已加载的内存数据上进行：

```
function findPendingPeriods(bills, settlements, targetOpenid, currency, now, periodType, periodStart, periodEnd):

  // 1. 周期尚未结束（含今天）→ 不可在此粒度结账，递归进入子周期
  if periodEnd >= now:
    subPeriods = getSubPeriods(periodType, periodStart, periodEnd)
    if subPeriods 为空（已到 day 粒度且今天未结束）:
      return []   // 今天还没过完，无法结账，跳过
    results = []
    for each sub in subPeriods:
      results += findPendingPeriods(bills, settlements, targetOpenid, currency, now, sub.type, sub.start, sub.end)
    return results

  // 2. 周期已结束 → 计算 targetOpenid 在此周期内的净余额
  balance = calcBalance(bills, settlements, targetOpenid, currency, periodStart, periodEnd)

  // 3. 净余额为零（自然平衡或已结清）→ 无需结账，不向下递归
  if balance == 0:
    return []

  // 4. 净余额非零，但已被更大粒度结账记录覆盖 → 跳过（该周期已在祖先层面处理）
  if settlements 中存在 s 满足:
       s.settlingPeriodStart <= periodStart
    && s.settlingPeriodEnd   >= periodEnd
    && s.settlingPeriodLevel >  当前 periodLevel:
    return []

  // 5. 净余额非零、周期已结束、无祖先覆盖 → 此粒度即为可结账周期，加入列表，不再向下递归
  return [{ periodType, periodStart, periodEnd }]
```

**调用起点**：以家庭成立所在年份为第一个 `year` 周期开始递归，逐年枚举直到包含 `Date.now()` 的当前年。

**示例**（家庭成立两年零五个月，今天是第三年 5 月最后一周中某天）：
- 第一年 → 净余额为零 → 跳过（不递归）
- 第二年 → 已结束且净余额非零 → 加入列表：`{ year, 第二年start, 第二年end }`
- 第三年 → 未结束 → 递归进入季度
  - Q1 → 已结束且净余额为零 → 跳过
  - Q2 → 未结束 → 递归进入月
    - 4月 → 已结束且净余额为零 → 跳过
    - 5月 → 未结束 → 递归进入周
      - 第1周 → 已结束且净余额非零 → 加入列表
      - 第2周 → 已结束且净余额非零 → 加入列表
      - 第3周 → 已结束且净余额非零 → 加入列表
      - 第4周（本周）→ 未结束 → 递归进入天
        - 前几天 → 已结束且净余额非零 → 逐天加入列表
        - 今天 → 未结束且已到 day 粒度 → 跳过

最终 `pendingPeriods` = [第二年, 5月第1周, 5月第2周, 5月第3周, 周内各天...]，前端逐条引导用户结清后方可踢人。

---

**dissolve 流程**：

解散分两个阶段，关注点不同：

**阶段一：让所有成员立即失去家庭（用户可感知，需尽快完成）**
1. 验证调用者为 `families.creatorOpenid`。
2. 查出所有成员 openid：`members.where({ familyId }).get()`。
3. 原子写入 `families.doc(familyId).update({ status: 'dissolved' })`——单文档操作，写入后家庭立即在业务层失效；所有后续读写请求应在云函数入口检查此字段并拒绝。
4. 并行清空（大概是`Promise.all`）所有成员的 `users.familyId`（逐条 `users.where({ openid }).update({ familyId: null })`）。若中途超时，未清空的成员下次启动时 `user.init` 检测到家庭 `status: 'dissolved'` 会自动补偿清空（见 §3.1）。

**阶段二：清理家庭历史数据（后台清理，用户无感知）**

成员已无法访问家庭数据，删除无需与阶段一绑定，串行批量删除即可：
- `bills.where({ familyId }).remove()`
- `settlements.where({ familyId }).remove()`
- `categories.where({ familyId }).remove()`
- `members.where({ familyId }).remove()`
- `families.doc(familyId).remove()`

若云函数超时导致清理中断，可在下次请求时识别 `status: 'dissolved'` 的孤立家庭并继续清理（幂等）。

---

### 3.3 bill

| action | 说明 |
|--------|------|
| `create` | 新建账单，校验参数，计算尾差，写 bills |
| `get` | 按 ID 查询单条账单（只读，不做权限校验） |
| `update` | 更新账单（记账人或家庭创建者）；若 `amount` 或 `participants` 有变化，云函数必须重新计算各参与人 `share` 及尾差，逻辑与 `create` 相同 |
| `delete` | 删除账单（记账人或家庭创建者） |
| `list` | 拉取指定时间范围 + 币种的账单列表（分页，pageSize=20） |

**所有写操作完成后写 event**：`bill.create / update / delete` 每次成功后，云函数额外往 `events` 集合插入对应类型的记录，同时执行本家庭内已过期 event 的清理（见 §2.6）。

**create 参数校验**：
- `amount` 必须 > 0，且 ≤ 99999999（8 位整数 + 2 位小数 = 10^8 分）。
- `participants` 至少 1 人。
- 记账人（`recorderOpenid`）允许不在 `participants` 列表中（对应前端分担人区域取消勾选自己的场景）。
- `categoryId` 必须属于本家庭且未被禁用。
- 尾差计算：`remainder = amount % participants.length`，加到 `participants[0]` 的 share（与记账人是否参与分摊无关）。

---

### 3.4 settlement

| action | 说明 |
|--------|------|
| `create` | 新建结账记录，校验参数和周期约束 |
| `get` | 按 ID 查询单条结账记录（只读，不做权限校验） |
| `update` | 更新结账记录 |
| `delete` | 删除结账记录 |
| `list` | 拉取指定结账周期范围内指定币种的全量结账列表（不分页，按 settlingPeriodEnd 排序） |

**所有写操作完成后写 event**：`settlement.create / update / delete` 每次成功后，同样写 event 并执行过期清理（见 §2.6）。

**create 参数校验**：
- `settlingPeriodType`、`settlingPeriodStart`、`settlingPeriodEnd`、`currency` 必填。
- `settlingPeriodEnd` < 当前服务端时间（结账周期必须已结束）。
- 校验**祖先周期冲突**：查询是否存在满足 `settlingPeriodStart <= 本次Start AND settlingPeriodEnd >= 本次End AND settlingPeriodLevel > 本次Level` 的已有结账记录（时间范围包含本次、且层级严格更高）。若存在则拒绝并返回错误「该周期已在更大周期层面有结账记录」。同层级结账记录可并存（支持对同一周期分批结账）。
- 每条 transfer：`fromOpenid ≠ toOpenid`，`amount > 0`，付款人和收款人均为本家庭成员。
- `transfers` 至少 1 条。

**list 参数**：传入 `settlingPeriodStart`、`settlingPeriodEnd`、`currency` 作为筛选条件（查找 settlingPeriod 完全落在该范围内且币种匹配的记录），全量返回，不分页。用于账本明细子页按周期展示。

---

### 3.5 category

| action | 说明 |
|--------|------|
| `list` | 获取家庭所有分类（含禁用，前端自行过滤） |
| `create` | 新建分类，order 默认最大值+1；写入前先查同家庭内是否存在同名已禁用分类，若存在则执行启用逻辑（`disabled = false`，`order` 置为当前最大值+1），不新建记录 |
| `reorder` | 批量更新 order（拖拽排序后提交） |
| `disable` | 禁用分类（有账目引用时自动选择禁用而非删除） |
| `delete` | 删除分类（服务端校验无账目引用，否则返回错误，前端切换为 disable） |

---

### 3.7 admin（数据库初始化）

| action | 说明 |
|--------|------|
| `initDB` | 一键初始化云数据库集合和索引 |

**initDB 流程**：
1. 调用 `db.createCollection()` 创建 7 个集合：`users`、`families`、`members`、`bills`、`settlements`、`categories`、`events`。
2. 已存在的集合跳过（errCode `-502005`）。
3. 调用 `db.collection().createIndex()` 建立 5 个复合索引：
   - `categories`：`(familyId, name)` 唯一索引
   - `members`：`(familyId, openid)` 唯一索引
   - `bills`：`(familyId, currency, recordedAt)` 复合索引
   - `settlements`：`(familyId, currency, settlingPeriodStart, settlingPeriodEnd)` 复合索引
   - `events`：`(expireAt)` TTL 索引
4. 已存在的索引用 try/catch 包裹，创建失败不影响后续。

> 部署云函数后调用一次即可就绪，避免手动在控制台逐个创建集合和索引。

---

### 3.8 ledger（账本聚合）

| action | 说明 |
|--------|------|
| `summary` | 返回指定周期 + 币种的账本汇总：总收支、每人净余额、子周期明细、结清方案 |

**入参**：`{ familyId, currency, periodType, periodStart, periodEnd }`

**settlement 纳入规则**（核心）：
- 查找满足 `settlingPeriodStart >= periodStart AND settlingPeriodEnd <= periodEnd` 的结账记录纳入计算（结账周期完全包含于当前查看周期）。
- `recordedAt` 不再用于计算归属判断。

**净余额逐笔计算规则**：

设某笔 bill：付款人（垫付人）为 P_i，总金额为 `amount`，类型 I = 1（expense 支出）或 -1（income 入账），参与人列表为 `participants`（每人已存储 `share`，含尾差）。

- 对每个参与人 P_km（P_km ≠ P_i）：`net[P_km] += -(P_km.share) × I`  
  （参与人被动承担份额：支出时亏欠，入账时盈余）
- 对付款人 P_i：
  - 若 P_i 在参与人列表中：`net[P_i] += I × (amount - P_i.share)`
  - 若 P_i 不在参与人列表中：`net[P_i] += I × amount`  
  （垫付了全额，支出时净余额上升，入账时持有了属于别人的钱故净余额下降）

设某条结账记录中一笔 transfer，付款人为 P_from，收款人为 P_to，金额为 `t`：
- `net[P_from] += t`（付了钱，亏欠减少，净余额上升）
- `net[P_to]   -= t`（收了钱，盈余减少，净余额下降）

使用 `participants[].share` 存储值，不重新计算分摊份额。遍历完所有 bills 后，再遍历所有纳入当前查看周期的 settlements，对每条 transfer 执行上述调整。

**summary 计算流程**：
1. 并发拉取（全量，需分页循环）：
   - `bills`：云函数端单次查询上限 1000 条，必须用分页循环直到返回数量 < pageSize 为止，不能依赖单次 `.get()`。settlements 数量极少，单次查询加显式 `.limit(1000)` 即可。
   ```js
   async function fetchAllBills(db, query) {
     const pageSize = 1000
     let skip = 0, results = []
     while (true) {
       const { data } = await db.collection('bills')
         .where(query).orderBy('recordedAt', 'asc').limit(pageSize).skip(skip).get()
       results = results.concat(data)
       if (data.length < pageSize) break
       skip += pageSize
     }
     return results
   }
   ```
   - `settlements`（纳入计算）：`settlingPeriodStart >= periodStart AND settlingPeriodEnd <= periodEnd`，`.limit(1000)`
   - `settlements`（祖先结账检测）：`settlingPeriodStart <= periodStart AND settlingPeriodEnd >= periodEnd AND settlingPeriodLevel > 当前periodLevel`，`.limit(1000)`
2. 遍历 bills，累计总收入 / 总支出，按**净余额逐笔计算规则**计算每人净余额，**同时按子周期分桶**（见下文子周期明细计算）。
3. 遍历纳入的 settlements，按 transfer 调整每人净余额，同时将 settlement 分配到对应子周期桶。
4. 对净余额列表运行**最少转账算法**，生成 `settlementSuggestions`。
5. 从已分桶数据直接组装子周期明细（`subPeriods`，见下文）。
6. 判断祖先结账状态（`anyAncestorFullySettled` / `anyAncestorPartiallySettled`），见下文。
7. 返回汇总数据。

**子周期明细计算（subPeriods）**：

| 当前 periodType | 子周期 |
|----------------|-------|
| year | quarter × 4 |
| quarter | month × 3 |
| month | 当月实际跨越的日历周 |
| week | day × 7 |
| day | 无子周期，subPeriods 为空数组 |

**「月」视图下跨月周的归属规则**：当 week 子周期跨越月份边界时（如 4月28日周一 ~ 5月4日周日），按该周的中间点（`weekStart + 3.5天`）落在哪个月份来归属——等同于 ISO 8601 的周四归属规则（一周中大多数天在哪个月，该周就属于哪个月）。计算时使用 UTC+8 时区。实现位于 `getSubPeriods` 函数的 `case 'month'` 分支。

> **已知 bug**：守卫条件 `effectiveEnd > parentEnd` 使用了严格大于，但 `effectiveEnd` 已被 `Math.min(weekEnd, parentEnd)` 裁剪为 `parentEnd`，两者相等时条件为 `false`，导致跨月周的中点判断从未实际触发。应改为在裁剪前检查 `weekEnd > parentEnd`。

**单次遍历分桶**（O(n)，避免对每个子周期重复遍历 bills）：

在步骤 2、3 遍历 bills 和 settlements 时，同步将每条记录分配到对应的子周期桶，不在子周期计算阶段重新遍历：

```js
// 初始化子周期桶
const buckets = subPeriods.map(() => ({ bills: [], settlements: [] }))

for (const bill of allBills) {
  applyBillToMainBalance(mainBalance, bill)
  const idx = subPeriods.findIndex(p => bill.recordedAt >= p.start && bill.recordedAt <= p.end)
  if (idx >= 0) buckets[idx].bills.push(bill)
}

for (const s of settlementsInPeriod) {
  applySettlementToMainBalance(mainBalance, s)
  const idx = subPeriods.findIndex(p => s.settlingPeriodStart >= p.start && s.settlingPeriodEnd <= p.end)
  if (idx >= 0) buckets[idx].settlements.push(s)
}

// 组装子周期结果：直接从桶中计算，不再遍历 allBills
for (let i = 0; i < subPeriods.length; i++) {
  const subBalance = {}
  buckets[i].bills.forEach(b => applyBillToBalance(subBalance, b))
  buckets[i].settlements.forEach(s => applySettlementToBalance(subBalance, s))
  subPeriods[i].memberBalances = toMemberBalanceArray(subBalance)
  subPeriods[i].status = deriveStatus(subPeriods[i], buckets[i])
}
```

子周期状态判断规则（`deriveStatus`）：
- `ongoing`：子周期尚未结束（包含今天）
- `no_activity`：无 bills 且无 settlements
- `settled`：有 activity，且净余额全零
- `partial`：有 settlements，但净余额未全零
- `unsettled`：有 bills，无 settlements，净余额非全零

**祖先结账检测**：
- 查询满足 `settlingPeriodStart <= periodStart AND settlingPeriodEnd >= periodEnd AND settlingPeriodLevel > 当前periodLevel` 的结账记录（时间范围覆盖当前周期、且层级严格更高）。
- `anyAncestorFullySettled`：若存在上述记录，且对应祖先周期的净余额全为零（所有 `memberBalances.balance == 0`），则为 `true`。
- `anyAncestorPartiallySettled`：若存在上述记录，但祖先周期未完全结清，则为 `true`。
- 前端优先级：`anyAncestorFullySettled == true` 时，判定为「已在更大周期结清」，忽略 `anyAncestorPartiallySettled`。

**canSettle 字段**：
- `canSettle = (periodEnd < 当前时间) AND (anyAncestorFullySettled == false) AND (anyAncestorPartiallySettled == false)`
- 周期已结束且无任何祖先周期有结账记录，才允许在本周期发起结账。

**isFullySettled 字段**：
- `isFullySettled = hasActivity AND 所有 memberBalances.balance == 0`
- 必须同时满足两个条件：周期内有账单或结账记录（`hasActivity == true`），且所有人净余额为零。
- 无活动的周期（`hasActivity == false`）不视为结清，`isFullySettled` 返回 `false`，前端应展示空状态文案「这段时间还没有账单」，而非「已结清 ✓」。
- `hasActivity` 定义：当前查看周期内存在至少一条 bill（`recordedAt` 在周期内）或至少一条纳入计算的 settlement（`settlingPeriodStart >= periodStart AND settlingPeriodEnd <= periodEnd`）。

**完整返回结构**：

```js
{
  totalIncome: number,
  totalExpense: number,
  totalCount: number,         // 当前周期内账单+结账记录总数，前端直接用于「明细 X 笔」
  memberBalances: [{ openid, nickName, balance }],  // balance 单位：分，正=盈，负=亏
  settlementSuggestions: [{ fromOpenid, toOpenid, amount }],
  canSettle: boolean,
  isFullySettled: boolean,
  anyAncestorFullySettled: boolean,
  anyAncestorPartiallySettled: boolean,
  subPeriods: [
    {
      periodType: string,
      periodStart: timestamp,
      periodEnd: timestamp,
      hasActivity: boolean,
      isOngoing: boolean,
      memberBalances: [{ openid, nickName, balance }],
      status: 'settled'|'partial'|'unsettled'|'no_activity'|'ongoing'
    }
  ]
}
```

**最少转账算法**（伪码，用于 settlementSuggestions）：

```
creditors = [(openid, amount)] // 净余额 > 0
debtors   = [(openid, amount)] // 净余额 < 0，amount 为正值（欠款额）

results = []
while creditors 非空 and debtors 非空:
    c = creditors[0]
    d = debtors[0]
    transfer = min(c.amount, d.amount)
    results.push({ from: d.openid, to: c.openid, amount: transfer })
    c.amount -= transfer
    d.amount -= transfer
    if c.amount == 0: creditors.shift()
    if d.amount == 0: debtors.shift()
```

---

## 四、实时推送

### 4.1 数据库实时监听（在线用户）

前端通过 **单一 `db.watch()`** 监听 `events` 集合，所有实时通知统一从这一个通道进来，前端按 `type` 字段分发处理。

```
监听集合：events
监听条件：familyId == 当前家庭
```

监听时机：用户进入主界面后建立连接，离开小程序时关闭（`onHide` 不主动关闭，依赖小程序生命周期）。

**watch 断线重连**：`onError` 回调触发后自动重连（最多 3 次，间隔 2s）。重连成功后立即执行一次全量数据拉取，补偿断线期间的变更，再重新建立 watch。

```js
const watcher = db.collection('events')
  .where({ familyId: currentFamilyId })
  .watch({
    onChange(snapshot) {
      const newEvents = snapshot.docChanges.filter(c => c.dataType === 'add')
      newEvents.forEach(change => {
        const { type, senderOpenid, payload } = change.doc
        switch (type) {
          case 'bill_created':
          case 'bill_updated':
          case 'bill_deleted':
          case 'settlement_created':
          case 'settlement_updated':
          case 'settlement_deleted':
            // 防抖 1500ms：短时间内多次变更只触发一次 ledger.summary 请求
            debouncedRefreshLedger()
            if (type === 'bill_created') {
              wx.showToast({ title: `${payload.recorderNickName} 记了一笔账`, icon: 'none' })
            }
            break
          case 'member_joined':
            refreshMemberList()
            wx.showToast({ title: `${payload.nickName} 加入了家庭`, icon: 'none' })
            break
          case 'member_kicked':
            if (payload.targetOpenid === app.globalData.userInfo.openid) {
              // 自己被踢：清空状态，跳转至创建/加入家庭页
              handleSelfKicked()
            } else {
              refreshMemberList()
            }
            break
        }
      })
    },
    onError(err) { /* 重连逻辑：重连成功后先全量刷新再重建 watch */ }
  })
```

---

### 4.2 新成员加入通知

**不使用微信订阅消息**（授权机制与本场景不匹配，实现成本高、可靠性低）。

**在线用户**：`members` 集合的 `db.watch()` 回调中检测到新成员，立即弹 Toast「[昵称] 加入了家庭」。

**离线用户（积压通知）**：采用本地存储对比方案，无需后端改动。

流程：
1. 每次成功拉取成员列表后，将成员 openid 列表写入本地存储（`wx.setStorageSync('knownMembers', [...])`）。
2. 下次启动时，`family.getInfo` 返回最新成员列表后，与本地存储对比，找出新增成员。
3. 对每个新成员依次弹 Toast「[昵称] 加入了家庭」，每条间隔 1.5s，避免互相覆盖。
4. 弹完后更新本地存储。

**knownMembers 初始化规则**：

- 启动时，若本地存储中**无 `knownMembers`**，检查 `user.init` 返回的 `familyId`：
  - `familyId` 为空（新用户，尚未加入任何家庭）：不做任何操作，等待用户加入家庭后再初始化。
  - `familyId` 非空（已有家庭，但本地存储丢失，如重装）：直接以当前成员列表初始化 `knownMembers`，**不触发 Toast**。
- Toast 仅在以下两种情况触发：
  1. `db.watch` 的 `onChange` 回调中检测到新成员（在线实时）。
  2. 启动时 `knownMembers` 非空，且与最新成员列表对比发现新增成员（离线积压，每条间隔 1.5s）。

---

## 五、前端接口调用层

### 5.1 封装规范

所有云函数调用统一封装，统一处理错误提示：

```js
// utils/cloud.js
async function call(action, payload = {}) {
  try {
    const res = await wx.cloud.callFunction({
      name: 'api',   // 单云函数，固定名称
      data: { action, payload }
    })
    if (res.result.code !== 0) {
      const err = new Error(res.result.message)
      err.code = res.result.code
      throw err
    }
    return res.result.data
  } catch (e) {
    wx.showToast({ title: e.message || '网络异常', icon: 'none' })
    throw e
  }
}
```

> `call()` 不内置 `wx.showLoading`，各页面根据自身需求自行控制 loading 状态（骨架屏、按钮 loading 态、下拉刷新等）。

---

### 5.2 各页面接口调用清单

#### 启动页（app.js onLaunch）

```
user.init → 获取用户信息 + familyId
  ├─ familyId 存在 → family.getInfo → 跳主界面
  └─ familyId 不存在 → 跳创建/加入家庭页
```

#### 邀请落地页

```
family.getByFamilyId(familyId) → 展示家庭信息和成员
family.join(familyId) → 加入家庭
```

#### 创建家庭

```
family.create(name) → 创建家庭，返回 familyId
```

#### Tab 1 记一笔（启动时）

```
category.list(familyId) → 加载分类列表（本地缓存）
family.getInfo(familyId) → 成员列表（用于分担人选择，本地缓存）
```

#### Tab 1 记一笔（提交）

```
// 支出 / 入账
bill.create({ type, amount, currency, categoryId, participants, note })
```

#### Tab 2 账本

```
ledger.summary({ familyId, currency, periodType, periodStart, periodEnd })
```

#### Tab 2 → 结账表单页

```
// 从一键结清进入时，前端直接使用 ledger.summary 返回的 settlementSuggestions 预填转账记录
// settlingPeriodType / settlingPeriodStart / settlingPeriodEnd / settlingPeriodLevel 由账本当前查看周期直接透传，不由用户在表单内选择
// 用户确认后提交：
settlement.create({ settlingPeriodType, settlingPeriodLevel, settlingPeriodStart, settlingPeriodEnd, currency, transfers, note })
```

#### Tab 2 明细子页

```
bill.list({ familyId, currency, startTime, endTime, page, pageSize })
settlement.list({ familyId, currency, settlingPeriodStart, settlingPeriodEnd })  // 全量返回，不分页
// settlements 进入页面时一次性全量加载；bills 分页加载（pageSize=20）
// 前端将两者按时间降序合并为统一时间流：settlements 按 settlingPeriodEnd，bills 按 recordedAt
```

#### 账单详情 / 编辑 / 删除

```
bill.update(billId, fields)
bill.delete(billId)
settlement.update(settlementId, fields)
settlement.delete(settlementId)
```

#### 我的 → 家庭管理

```
family.getInfo(familyId)
family.updateName(name)                   // 仅创建者
family.leave()                            // 仅非创建者
family.kickMember({ targetOpenid })       // 仅创建者；余额未清零时返回 4015 + pendingCurrencies
family.dissolve()                         // 仅创建者，删除家庭所有数据
```

#### 我的 → 分类管理

```
category.list(familyId)
category.create(name)
category.reorder([ { id, order } ])
category.disable(categoryId)
category.delete(categoryId)
```

---

## 六、前端交互逻辑

### 6.1 全局状态管理

使用 `app.globalData` 存储跨页面共享状态，避免重复请求：

```js
app.globalData = {
  userInfo: null,      // 当前用户信息
  familyId: null,
  familyInfo: null,    // 家庭名称、成员列表
  categories: [],      // 分类列表（本地缓存，操作后即更新）
}
```

不引入 Vuex/MobX 等外部状态库，v1 规模不需要。

---

### 6.2 金额单位与时间戳约定

**金额**：
- **前端显示**：元（`¥88.00`）。
- **前端→云函数传输**：分（整数，`8800`），避免浮点精度丢失。
- **云数据库存储**：分。
- 转换时机：提交前 `Math.round(amount * 100)`；展示时 `(amount / 100).toFixed(2)`。

**时间戳**：
- 所有时间戳统一存储为 **UTC 毫秒整数**。
- 前端构造 `periodStart` / `periodEnd` 时，必须将本地日期转为 UTC 毫秒后传入，需显式带时区偏移，例如：`new Date('2026-04-01T00:00:00+08:00').getTime()`。直接使用 `new Date('2026-04-01').getTime()` 会被解析为 UTC 00:00，在东八区导致周期偏移 8 小时，出现账期错位。
- 云函数写入 `recordedAt` / `createdAt` 使用 `Date.now()`（UTC）。
- **排序字段约定**：账单列表对外排序统一使用 `recordedAt`；`createdAt` 不暴露给前端用于排序。

---

### 6.3 本地缓存策略

| 数据 | 缓存方式 | 失效时机 |
|------|----------|----------|
| 分类列表 | `globalData.categories` | 分类增删改后主动更新 |
| 成员列表 | `globalData.familyInfo.members` | `db.watch` 变更回调后更新 |
| 账本汇总 | 不缓存，每次进入 Tab 2 重新拉取 | — |
| 明细列表（账单） | 不缓存，分页拉取 | — |
| 明细列表（结账） | 不缓存，进入明细子页时全量拉取 | — |

---

### 6.4 关键交互状态机

#### 记一笔表单

```
初始态
  ├─ 输入金额 → 金额非零 → 「记好了」可点击
  └─ 切换支出/入账 → 保留金额+分担人，清空分类

提交中
  ├─ 按钮 loading 态
  └─ 成功：表单重置，Toast「已记录」；失败：Toast 错误信息，表单保留
```

#### 结账表单页

```
初始态（从一键结清进入）
  ├─ 结账周期由账本当前视角透传，展示于页面标题，不可修改
  ├─ 转账记录预填（可增删改）
  └─ 所有条目满足 → 「记好了」可点击

提交校验
  ├─ 结账周期已结束 AND 无任何祖先周期结账记录 → 允许提交
  ├─ 结账周期未结束 → 禁止，Toast 提示
  └─ 祖先周期已有结账记录 → 禁止，Toast 提示

提交中
  └─ 成功：返回账本页，Toast「结账记录已保存」；失败：Toast 错误信息，表单保留
```

#### 账本刷新时机

```
进入 Tab 2 → 拉取 ledger.summary
db.watch 回调（bills/settlements 变化）→ 防抖 1500ms 后重新拉取 ledger.summary（短时间内多次变更合并为一次请求）
筛选栏变化（周期/币种）→ 立即重新拉取 ledger.summary（用户主动操作，无需防抖）
```

---

### 6.5 错误处理边界

| 错误场景 | 处理 |
|----------|------|
| 网络断开 | 顶部横幅「当前离线」；所有写操作 Toast 失败提示，不本地暂存 |
| 云函数超时（>3s） | Toast「请求超时，请重试」，按钮恢复可点击 |
| 并发冲突（同时删除同一账单） | 云函数返回 404，前端 Toast「该记录已不存在」，刷新列表 |
| 分类被并发禁用 | 提交账单时云函数返回错误，前端 Toast 并刷新分类列表 |
| db.watch 断开 | 自动重连（最多 3 次，间隔 2s），失败后 Toast 提示手动刷新 |
| 结账周期尚未结束 | `settlement.create` 返回错误码，前端 Toast「该周期尚未结束，不可结账」 |
| 父周期已有结账记录 | `settlement.create` 返回错误码，前端 Toast「该周期已在 [父维度] 有结账记录」 |
| 创建者调用 `family.leave` | 云函数返回错误「创建者不可退出家庭，如需离开请解散家庭」 |
| 非创建者调用 `family.dissolve` | 云函数返回权限错误 403 |
| `family.kickMember` 余额未清零（4015） | 前端展示引导流程：「移出 [昵称] 前，需先完成以下结账」，列出所有 `pendingCurrencies` 下的 `pendingPeriods`，用户逐条点击跳转至预填了对应周期和币种的结账表单页；全部结清后重新调用 `kickMember` |
| 被踢成员在线（`members` watch 检测到自身记录删除） | 立即弹 Toast「你已被移出家庭」，跳转至创建/加入家庭页，清空 `globalData` 中的家庭相关数据 |

---

## 七、安全规则摘要

### 7.1 云数据库安全规则的能力边界

微信云开发的数据库安全规则是受限的声明式语言，**不支持跨集合查询**。因此，无法在安全规则层面表达"调用者必须是该家庭成员"这类需要关联 `members` 集合的逻辑。

各集合的安全规则只能做到以下程度：

| 集合 | 实际可配置的规则 |
|------|----------------|
| `users` | 仅本人可读写（`doc._openid == auth.openid`） |
| `families` | 全局可读（落地页无登录态查询需要）；写操作不开放 |
| `members` | 全局可读（落地页展示成员需要）；写操作不开放 |
| `bills` | 不开放客户端直接读写 |
| `settlements` | 不开放客户端直接读写 |
| `categories` | 不开放客户端直接读写 |

### 7.2 权限校验的实际实现层

**所有业务逻辑权限校验，统一在云函数层以管理员身份执行**，不依赖客户端安全规则。具体原则：

- **身份确认**：每个云函数调用时通过 `cloud.getWXContext()` 获取 `openid`，以此作为调用者身份，不信任客户端传入的 openid。
- **成员资格校验**：所有需要家庭成员身份的操作，云函数先查 `members.where({ familyId, openid })` 验证成员资格，不存在则返回 403。
- **记录归属校验**：修改/删除 bill 或 settlement 时，云函数校验 `doc.recorderOpenid == 调用者openid || familyCreatorOpenid == 调用者openid`，否则返回 403。
- **创建者权限校验**：`family.updateName`、`family.dissolve` 等仅创建者操作，云函数校验 `families.creatorOpenid == 调用者openid`，否则返回 403。
- **跨用户写操作**：`family.join`（修改 users.familyId）、`family.dissolve`（批量清空成员 familyId）等涉及写他人数据的操作，必须在云函数中以管理员权限（`cloud.init` 无 env 限制模式）执行，客户端安全规则无法覆盖此类场景。

### 7.3 `getByFamilyId` 的已知隐私边界

`family.getByFamilyId` 无需登录态即可返回家庭名称及所有成员的昵称、头像。任何持有邀请链接的人均可查询。v1 接受这个边界，不做频率限制。邀请链接无撤销机制，这是 v1 的已知局限。

---

## 八、版本边界（v1 明确不做）

- 离线写入队列（断网时暂存，联网后同步）
- 账单导出
- 多家庭支持
- 汇率换算
- 定期账单
- 记账时间自定义（v1 固定为提交时服务端时间）
