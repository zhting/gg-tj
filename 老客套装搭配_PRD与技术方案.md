# 老客套装搭配推荐（加购页）PRD + 技术方案

| 项目 | 内容 |
|---|---|
| 站点 | 逛逛运动 https://www.guangguangsport.com.tw （台湾，女性运动服饰/服装） |
| 平台后台 | 蜗牛购 |
| 币种 | NT$（整数元，无小数） |
| 支付 | 信用卡、货到付款（COD）——**COD 结账目前故障，见 §12 依赖** |
| 广告像素 | Meta Pixel ID `963808868047168` |
| 文档版本 | v0.1（草案，待评审） |
| 文档语言 | 正文简体中文；前台 UI 文案、商品名示例用繁体中文 |

> **数据声明**：除"取消率约 21%"外，文中所有数值（价格档、成本率、权重、样例商品、目标值等）均为**【示例】**，上线前须由运营/财务用真实数据替换。

---

## 1. 背景与目标

### 1.1 背景
- 老客复购是店铺主要的利润来源，但目前加购页只展示单品，没有"整套穿搭"的引导，客单价提升有限。
- 运动服饰天然适合成套购买（运动内衣 + 紧身裤 + 外套），老客已有尺码/品牌/风格的历史数据，可以支撑个性化搭配。
- 订单取消率约 **21%**（店铺现状）。套装会放大单笔订单金额，因此必须同时监控取消率和退货率，避免"高客单、高取消"。

### 1.2 目标与 KPI

| KPI | 定义（口径） | 目标【示例，待定】 | 类型 |
|---|---|---|---|
| 套装加购率 | 点击「一鍵加入」的 UV / 套装卡片曝光 UV | ≥ 8% | 主指标 |
| 客单价 (AOV) | 实验组老客已付款订单 GMV / 已付款订单数 | +10% vs 对照组 | 主指标 |
| 毛利率 | (实收 − 商品成本 − 物流) / 实收，按订单 | 不低于对照组 −1pp | 护栏 |
| 退货率 | 退货件数 / 发货件数（发货后 30 天内） | 不高于对照组 +1pp | 护栏 |
| 结账转化 | 已付款订单数 / 进入加购页 UV | 不低于对照组 | 护栏 |
| 取消率 | 取消订单 / 已下单订单（基线约 21%） | 不高于对照组 | 护栏 |

---

## 2. 范围与用户故事

### 2.1 范围

| 本期 MVP（In） | 不做（Out，后续阶段） |
|---|---|
| 加购页（购物车页）为老客展示 1 个套装卡片 | 商品详情页、首页的套装位 |
| 3–5 个人工配置的套装模板 | 新客套装、自动生成模板 |
| 每个 slot 支持「換一款」「換品牌」 | 用户自由组合任意商品 |
| 固定套装价、按原价比例分摊折扣 | 套装与其他优惠叠加（规则待定，MVP 默认互斥） |
| 规则 + 加权打分的推荐 | LightGBM 排序模型（Phase 2） |
| 后台：模板/候选池/权重/排除规则/看板 | 自动定价 |
| 埋点 + Meta Pixel 事件 | |

### 2.2 用户故事

| ID | 角色 | 故事 | 验收要点 |
|---|---|---|---|
| US-1 | 老客 | 我把一件运动内衣加进购物车后，希望看到能搭配的裤子和外套，一次买齐 | 卡片包含我加入的那件商品 + 推荐商品 |
| US-2 | 老客 | 我不喜欢推荐的某件，希望换一件同价位的 | 「換一款」后价格不变 |
| US-3 | 老客 | 我习惯某个品牌，希望换成那个品牌 | 「換品牌」只在同 slot 候选池内切换 |
| US-4 | 老客 | 尺码默认填好我上次买的 | 显示「依你上次購買的尺碼」 |
| US-5 | 老客 | 加入后能在购物车里看到它是一组套装，也能整组删除 | 购物车分组 + 套装标签 |
| US-6 | 运营 | 我想配置模板、候选池、权重，并查看效果 | 后台页面 + 看板 |
| US-7 | 财务 | 套装不能低于毛利底线，也不能被换款套利 | 成本上限 + 固定价规则 |
| US-8 | 客服 | 套装部分退货时，退款金额要能算清楚 | 订单行上记录分摊价 |

---

## 3. 业务规则

### 3.1 老客定义
满足以下**全部**条件：
1. 身份识别（满足其一即可）：
   - 已登录会员 `member_id`；或
   - 未登录，但在结账/加购页填写的手机号（标准化为 `09xxxxxxxx`）能匹配到历史订单。
2. 历史上有 **≥ 1 笔已付款且未取消** 的订单（`pay_status=paid AND order_status NOT IN (cancelled)`）。
   - COD 订单：以"已签收"作为"已付款"的判断依据。
   - 已全额退货的订单**不计入**【待确认 Q1】。

> 手机号匹配只用于身份识别，前台**不展示**任何历史订单信息，除非用户登录（防止隐私泄露）。未登录的手机号匹配用户只展示推荐内容，个性化文案降级为通用文案（见 §4.7）。

### 3.2 触发条件

| # | 条件 |
|---|---|
| T1 | 当前用户是老客（§3.1） |
| T2 | 购物车中至少有 1 件**服装类**商品（类目在模板主类目白名单中；配件/鞋/赠品不算） |
| T3 | 主商品有命中的启用模板（主类目 + 价格档） |
| T4 | 所有 slot 都能产生 ≥ 1 个有库存、尺码可用的候选；否则不展示卡片 |
| T5 | 实验分流命中实验组（§9） |
| T6 | 购物车里的该商品尚未属于某个套装 |

- 主商品选取：购物车里有多件服装时，取**最近加入**的那件；如果它没有命中模板，就依次取下一件。
- 每次加购页只展示 **1 个**套装卡片。

### 3.3 套装模板
- **模板 = 主商品类目 + 主商品价格档 → 一组位置（slots）**。
- 主商品本身占 slot 0（固定，不可换款，可改尺码）。

【示例】价格档（按商品原价）：

| 价格档 | 原价区间 (NT$) |
|---|---|
| P1 | ≤ 690 |
| P2 | 691 – 1,290 |
| P3 | 1,291 – 1,990 |
| P4 | ≥ 1,991 |

【示例】模板：

| 模板 ID | 主类目 | 价格档 | Slots | 套装价 (NT$) |
|---|---|---|---|---|
| T01 | 運動內衣 | P2 | 主商品 + 緊身褲(P2) + 外套(P2) | 2,690 |
| T02 | 緊身褲 | P2 | 主商品 + 運動內衣(P2) + 背心/短T(P1) | 1,990 |
| T03 | 外套 | P3 | 主商品 + 運動內衣(P2) + 緊身褲(P2) | 3,290 |
| T04 | 短T | P1 | 主商品 + 短褲(P1) | 990 |
| T05 | 瑜珈褲 | P3 | 主商品 + 運動內衣(P3) + 罩衫(P2) | 3,490 |

### 3.4 候选池规则（每个 slot）
- 候选必须满足：
  1. 类目 = slot 指定类目；
  2. **价格档 = slot 指定价格档**（同档才能互换，保证固定价合理）；
  3. **成本 ≤ slot 成本上限**（`cost_cap`），用来保证套装毛利；
  4. 在架、可售，且非预售（预售是否允许：待确认 Q7）。
- 成本上限计算【示例公式】：
  `Σ(各slot成本上限) + 主商品价格档成本上限 ≤ 套装价 × (1 − 目标毛利率)`，后台保存模板时校验，不通过就禁止启用。
- 候选池由运营在后台维护（手工加入 / 按规则自动纳入 + 手工剔除）。

### 3.5 固定套装价（防套利）
- 套装价**按模板（主类目 + 主商品价格档）固定**，与 slot 里具体是哪件商品无关。
- 换款、换品牌、换尺码都**不改变**套装价。
- 防套利：
  - 因为候选限定同价格档 + 成本上限，用户无法通过"换成最贵款"获得超额折扣。
  - 套装价 **< 套装内商品原价合计** 时才展示卡片；如果某组合的原价合计 ≤ 套装价（即没有节省），该组合就不展示（或者跳过这个候选）。
  - 每个套装内每个 SKU 数量固定为 1；修改数量 → 解除套装（见 §4.5）。
  - 同一订单同一模板最多 N 套【示例 N=2】。

### 3.6 推荐排除规则

| 规则 | 说明 |
|---|---|
| 90 天已购 | 用户在 90 天内买过的**同款（同 SPU）**不推荐（窗口可配置） |
| 退货款 | 用户曾退货的 SPU 不推荐；用户因"尺码不合"退货的品牌，尺码默认值要调整（见 §5） |
| 库存/尺码 | 只推荐**用户默认尺码有货**的 SKU；如果默认尺码缺货但其他尺码有货，可以展示，但尺码选择器不预选并提示 |
| 购物车已有 | 购物车中已有的 SPU 不再作为候选 |
| 后台黑名单 | 运营配置的排除商品/品牌/标签 |
| 同套装去重 | 同一个套装内不出现同 SPU，同 slot 类目不重复 |

### 3.7 优惠叠加规则【待定 Q2】
MVP 默认方案（等待运营确认）：

| 优惠类型 | 与套装价叠加？ | 备注 |
|---|---|---|
| 单品折扣/特价 | 否，套装内商品以套装价计 | 套装价优先 |
| 满额折扣/满额赠 | 待定 | 建议套装分摊后金额可计入门槛 |
| 优惠券 | 待定 | 建议只允许"全站券"，单品券不适用 |
| 免运门槛 | 是 | 套装金额计入 |
| 会员等级折扣 | 待定 | |

### 3.8 折扣分摊
- 套装折扣按各商品**原价比例**分摊到订单行（用于退款、财务、毛利报表）。
- 公式：`alloc_price_i = round(bundle_price × list_price_i / Σ list_price)`；尾差（四舍五入误差）计入金额最大的那一行，保证 `Σ alloc_price = bundle_price`。

【示例】套装价 2,690；原价 1,280 / 1,180 / 1,490，合计 3,950：

| 商品 | 原价 | 分摊价 |
|---|---|---|
| 運動內衣 | 1,280 | round(2690×1280/3950)=872 |
| 緊身褲 | 1,180 | 804 |
| 外套 | 1,490 | 1,015 → 尾差调整为 1,014（合计 2,690） |

### 3.9 部分退货规则（二选一，待决策 Q3）

| 方案 | 规则 | 优点 | 缺点 |
|---|---|---|---|
| **A. 按分摊价退** | 退某件 → 退该行 `alloc_price` | 简单，客服好解释 | 用户留下的商品享受了套装折扣，有一定套利空间 |
| **B. 折扣回收** | 退某件后，剩下的商品如果不再构成套装 → 按原价重算，退款 = 实付 − 剩余商品原价合计（不小于 0） | 防止"买套装退单件"套利 | 规则复杂，需要退货前展示提示，可能引发客诉 |

> 建议：MVP 用 A，并监控"套装内单件退货率"；如果套利明显，再切 B。无论选哪个，都需在商品卡片/结账页说明退货规则。

### 3.10 待确认问题清单

| # | 问题 | 负责人 | 截止 |
|---|---|---|---|
| Q1 | 全额退货 / COD 拒收的订单算不算"老客"？ | 运营 | |
| Q2 | 套装与优惠券、满额折扣、会员折扣是否叠加？ | 运营/财务 | |
| Q3 | 部分退货用方案 A 还是 B？ | 运营/客服/财务 | |
| Q4 | 目标毛利率和各模板套装价 | 财务 | |
| Q5 | 未登录手机号匹配的用户能否展示个性化文案（隐私）？ | 法务/运营 | |
| Q6 | 蜗牛购是否支持订单行自定义字段 / 自定义价格行？（决定实现方式） | 技术 | |
| Q7 | 预售、限量商品可否进入候选池？ | 运营 | |
| Q8 | COD 修复时间（影响实验） | 技术/蜗牛购 | |
| Q9 | 价格档、90 天窗口、套装数量上限的最终值 | 运营 | |
| Q10 | AI 打标的服务选型与成本 | 技术 | |

---

## 4. 界面与交互

### 4.1 加购页套装推荐卡片（移动端）
位置：购物车商品列表下方、结账按钮上方。

```
┌─────────────────────────────────────┐
│ 為你搭配一整套  ✦ 你常買的 XX品牌        │
│ 套裝價 NT$2,690   原價 NT$3,950        │
│                     省 NT$1,260 ▸     │
├─────────────────────────────────────┤
│ ① 你選的                         1/3 │
│ ┌──────┐ 無鋼圈中強度運動內衣          │
│ │ IMG  │ 尺碼 [ M ▾]                 │
│ └──────┘ 依你上次購買的尺碼            │
├─────────────────────────────────────┤
│ ② 緊身褲                         2/3 │
│ ┌──────┐ 高腰提臀九分緊身褲            │
│ │ IMG  │ 尺碼 [ M ▾]  原價 NT$1,180    │
│ └──────┘ 依你上次購買的尺碼            │
│ [ ↻ 換一款 ]   [ ⇄ 換品牌 ]           │
├─────────────────────────────────────┤
│ ③ 外套                           3/3 │
│ ┌──────┐ 輕量防潑水連帽外套            │
│ │ IMG  │ 尺碼 [ 請選擇 ▾]  原價 NT$1,490│
│ └──────┘ ⚠ 你的常用尺碼 M 已售完       │
│ [ ↻ 換一款 ]   [ ⇄ 換品牌 ]           │
├─────────────────────────────────────┤
│        [   一鍵加入套裝 NT$2,690   ]   │
│  套裝價固定，換款不加價                 │
└─────────────────────────────────────┘
```

说明：
- 标题右侧 `X/Y`：这里是每个 slot 卡片右上角的位置指示（第 X 件 / 共 Y 件）。换款时另有候选指示（例如 `2/5`，表示该 slot 第 2 个候选，共 5 个），显示在「換一款」按钮旁。
- slot 0（主商品）不显示换款按钮，标记「你選的」。
- 点击商品图片 → 打开商品详情弹层（不离开购物车页）。
- 「省 NT$xxx」= 原价合计 − 套装价，实时随换款更新原价合计（套装价不变）。

### 4.2 换一款 / 换品牌 交互

| 操作 | 行为 |
|---|---|
| 換一款 | 在同 slot 候选池的 top5 里切换到下一个（循环）；显示 `2/5` |
| 換品牌 | 弹出底部抽屉，列出该 slot 候选池中的其他品牌（只列出有可用候选的品牌）；选中后展示该品牌得分最高的候选 |
| 动画 | slot 卡片横向滑出/滑入（≤ 250ms）；请求期间显示骨架屏 shimmer，按钮禁用防连点 |
| 加载 | 优先使用 recommend 接口已下发的 top5 候选（本地切换，无请求）；用完或换品牌时调用 `/api/bundle/swap` |
| 失败 | Toast「暫時無法更換，請稍後再試」，保留原商品 |
| 无更多候选 | 按钮置灰，文案「已無其他款式」 |

换品牌抽屉：
```
┌─────────────────────────────────────┐
│ 選擇品牌                         ✕   │
│ ○ 品牌A  (你常買)                     │
│ ○ 品牌B                              │
│ ○ 品牌C                              │
│            [ 確定 ]                   │
└─────────────────────────────────────┘
```

### 4.3 尺码
- 默认尺码优先级：该品牌+类目历史购买尺码（排除因尺码退货的） > 同类目历史尺码 > 用户画像主尺码 > 不预选。
- 有预选时显示灰色小字「依你上次購買的尺碼」。
- 用户手动改尺码后，提示消失。
- 缺货尺码在下拉框中置灰，标注「已售完」。
- 存在任何 slot 未选尺码时，「一鍵加入」按钮禁用，点击后滚动到对应 slot 并提示「請選擇尺碼」。

### 4.4 一键加入
- 点击 → `POST /api/cart/bundle/add`，成功后：
  - 卡片收起，Toast「已加入套裝，省 NT$1,260」；
  - 购物车列表中主商品与套装商品合并为一个套装分组；
  - 触发 Meta Pixel `AddToCart` + 自定义 `BundleAdd`。
- 如果主商品已在购物车里，则将其转为套装行（不重复加入）。

### 4.5 购物车分组展示与编辑

```
┌─────────────────────────────────────┐
│ [套裝] 運動內衣三件組       NT$2,690  │
│        原價 NT$3,950  省 NT$1,260    │
│  · 無鋼圈中強度運動內衣  M  ×1         │
│  · 高腰提臀九分緊身褲    M  ×1         │
│  · 輕量防潑水連帽外套    L  ×1         │
│  [ 修改尺碼 ]          [ 移除套裝 ]   │
└─────────────────────────────────────┘
```

| 操作 | 行为 |
|---|---|
| 修改尺码 | 允许，不影响套装价（`PUT`） |
| 修改数量 | 不允许直接改单行数量；套装整体数量 +/-（受 §3.5 上限约束） |
| 删除单件 | 弹窗「移除後將不再享有套裝價，其他商品恢復原價」→ 确认后解除套装，剩余商品按原价保留 |
| 移除套装 | 弹窗二选一：「全部移除」/「只保留你選的商品」 |
| 套装内商品失效（下架/缺货） | 分组标红「部分商品已售完」，提供「換一款」入口；未处理前不可结账 |

### 4.6 空态 / 缺货态

| 场景 | 表现 |
|---|---|
| 不满足触发条件 | 不渲染卡片（无占位） |
| 接口超时（>300ms 前端超时） | 不渲染卡片，不阻塞购物车 |
| 某 slot 所有候选缺货 | 整个卡片不展示（后端保证） |
| 展示后其他用户买空 | 加入时后端校验库存，失败返回 `SKU_OUT_OF_STOCK`，前端自动对该 slot 执行换款并提示「此款剛售完，已為你換成相似款」 |

### 4.7 个性化文案（繁体，按优先级取一条）

| 条件 | 文案示例 |
|---|---|
| 推荐中含用户偏好品牌 | 「你常買的 {品牌} 也有搭配款」 |
| 风格匹配 | 「延續你喜歡的 {風格} 風格」 |
| 色系匹配 | 「和你的 {色系} 單品很好搭」 |
| 兜底 | 「為你搭配一整套」 |
| 未登录手机号匹配（Q5 待定） | 只用兜底文案 |

### 4.8 结账页展示
- 套装作为一个分组展示：套装名、包含商品、套装价、省多少。
- 金额明细中增加一行「套裝優惠 −NT$1,260」。
- 支付方式：信用卡、货到付款（**COD 当前故障，依赖修复，§12**）。
- 退货规则提示一行：「套裝商品退貨規則 ▸」（内容依 Q3 决策）。

### 4.9 订单详情（前台 & 后台）
- 前台：套装分组 + 每件商品显示「套裝分攤價 NT$872（原價 NT$1,280）」。
- 后台蜗牛购订单：订单行显示 `bundle_id`、模板、分摊价；客服退货界面直接读取分摊价。

### 4.10 后台配置页面

| 页面 | 主要功能 | 关键字段/控件 |
|---|---|---|
| 模板管理 | 新建/编辑/启停模板；列表显示每个模板的曝光/加购率 | 名称、主类目、主价格档、slots（类目、价格档、成本上限、排序）、套装价、目标毛利率、生效时间、状态；保存时校验毛利 |
| 候选池 | 每个 slot 的候选商品管理 | 规则自动纳入（类目+价格档+成本）；手工添加/剔除；置顶；查看库存/尺码齐全度 |
| 权重配置 | 调整打分权重 | 风格/共购/偏好/毛利/新品库存 5 个滑块（总和必须 =1）；惩罚参数；版本记录与回滚 |
| 排除规则 | 全局/模板级排除 | 90 天窗口天数、是否排除退货款、品牌/商品/标签黑名单 |
| 数据看板 | 效果监控 | 曝光、点击换款率、加购率、套装订单数、AOV、毛利率、退货率、取消率；按模板/实验组拆分；日期筛选 |

后台模板编辑线框：
```
模板名稱 [運動內衣三件組      ]  狀態 (●啟用 ○停用)
主類目 [運動內衣 ▾]  主價格檔 [P2 ▾]
套裝價 NT$[2690]   目標毛利率 [  %]  → 校驗：✓ 通過
Slots:
 #1 類目[緊身褲▾] 價格檔[P2▾] 成本上限 NT$[   ] 候選數: 18  [編輯候選池]
 #2 類目[外套 ▾]  價格檔[P2▾] 成本上限 NT$[   ] 候選數: 9   [編輯候選池]
 [+ 新增 Slot]
[ 預覽（輸入會員ID）]   [ 儲存 ]
```

---

## 5. 搭配算法

### 5.1 离线画像（T+1 日批，凌晨执行）

**商品画像 `product_profile`**

| 字段 | 来源 |
|---|---|
| 类目、品牌、价格档、成本、上架日期 | 蜗牛购商品数据 |
| 风格 tags（如 瑜珈、跑步、街頭、極簡、韓系） | AI 图片打标 + 人工抽检/修正 |
| 色系（如 大地色、黑白灰、粉嫩、亮色） | AI 图片打标（主色提取 + 分类）+ 人工抽检 |
| 场景/机能（高强度、防泼水、吸湿排汗） | 商品标题/描述关键词 + 人工 |
| 库存深度、各尺码可售数 | 实时库存同步（每 5 分钟） |
| 新品标识 | 上架 ≤ 30 天【示例】 |

AI 打标流程：新品上架 → 调用图片打标服务（选型见 Q10）→ 输出 tag + 置信度 → 置信度 < 0.7【示例】进入人工审核队列 → 后台确认。

**客户画像 `user_profile`**

| 字段 | 说明 |
|---|---|
| 尺码 | 按类目/品牌的最常购尺码；因"尺码不合"退货的尺码降权 |
| 风格偏好 | 历史购买商品风格 tag 的加权分布（时间衰减，半衰期 90 天【示例】） |
| 品牌偏好 | 品牌购买次数/金额占比 top3 |
| 色系偏好 | 色系分布 |
| 客单价 | 历史已付款订单 AOV |
| 价格敏感度 | 折扣商品购买占比、使用券的比例 → low/mid/high |
| 购买间隔 | 平均复购天数 |
| 退货原因 | 尺码 / 品质 / 色差 / 其他 的计数 |
| 退货 SPU 列表、90 天已购 SPU 列表 | 用于排除 |

**共购表 `co_purchase`**
- 同单共购：同一订单内的 SPU 对。
- 30 天顺序共购：同一用户 30 天内先后购买的 SPU 对（A→B，有方向）。
- 分值：`score = 同单次数 × 1.0 + 顺序次数 × 0.5`【示例】，再按类目热度归一化（类似 lift），并过滤掉支持度过低的商品对（< 3 次）。
- 只统计已付款、未取消、未全额退货的订单。

### 5.2 在线召回（每个 slot）
从 slot 候选池（已满足类目/价格档/成本/在架）出发，合并三路召回：

| 召回路 | 逻辑 |
|---|---|
| 共购召回 | 以主商品 SPU 查 `co_purchase` top-N |
| 风格+色系规则表 | 运营维护的搭配规则表（例如 主商品风格=瑜珈 → 推荐 瑜珈/極簡；色系 黑白灰 ↔ 任意，粉嫩 ↔ 黑白灰/粉嫩） |
| 品牌偏好 | 用户偏好品牌 top3 中的候选 |
| 兜底 | 候选池按销量 + 库存排序 |

→ 应用排除规则（§3.6）→ 尺码可用过滤 → 进入打分。

### 5.3 打分公式（权重后台可配）

```
score = 0.30 × S_style      # 与主商品及用户风格/色系匹配度 [0,1]
      + 0.25 × S_copurchase # 与主商品的共购分归一化 [0,1]
      + 0.20 × S_pref       # 用户品牌/色系/价格偏好匹配 [0,1]
      + 0.15 × S_margin     # (套装分摊价 − 成本)/分摊价 归一化 [0,1]
      + 0.10 × S_fresh      # 新品 + 库存深度 [0,1]
      − penalty
```

| 子分 | 计算【示例】 |
|---|---|
| S_style | 0.6×风格 tag Jaccard(候选, 主商品∪用户偏好) + 0.4×色系规则命中 |
| S_copurchase | min(1, co_score / P95) |
| S_pref | 0.5×品牌命中 + 0.3×色系命中 + 0.2×价格贴近用户 AOV |
| S_margin | min-max 归一化（池内） |
| S_fresh | 0.5×是否新品 + 0.5×min(1, 库存/安全库存) |

### 5.4 惩罚与去重
- 同套装内与其他 slot 同品牌：−0.05（鼓励多样，可配；用户偏好品牌除外）
- 近 7 天对该用户曝光过但未加购：−0.1 × 曝光次数（上限 −0.3）
- 本次会话中被换掉的商品：−1（直接下沉）
- 同 SPU 不同颜色只保留得分最高的一个颜色
- 每个 slot 取 **top5** 按得分降序下发；首位为默认展示。

### 5.5 实时换款负反馈
- 用户对 slot 点「換一款」→ 被换掉的商品记入会话负反馈（Redis `bundle:neg:{session}`，TTL 24h）。
- 同一会话内被换掉商品的品牌/风格 tag 被换掉 ≥ 2 次 → 对同品牌/同 tag 的候选 −0.1。
- 换品牌 = 对原品牌的显式负反馈 + 对目标品牌的正反馈（当前会话内 S_pref 中品牌命中改为所选品牌）。
- 负反馈事件写入日志，T+1 进入画像（长期降权）。

### 5.6 冷启动 / 兜底
| 场景 | 处理 |
|---|---|
| 新上架商品没有共购数据 | S_copurchase=0，靠风格/色系规则 + S_fresh |
| 老客但只有 1 单，画像稀疏 | S_pref 用全站人群均值；尺码用唯一历史尺码 |
| 商品未打标 | 只走共购 + 销量兜底，并进入打标队列 |
| 推荐服务异常/超时 | 返回运营在模板上配置的"默认组合"（若库存可用），否则不展示 |

### 5.7 Phase 2：LightGBM 排序
- 样本：`bundle_event_log` 曝光为样本，标签=加购（并以"付款且未退货"作为强正样本）。
- 特征：上述子分 + 用户/商品原始特征 + 交叉特征。
- 训练：每周；离线指标 AUC/NDCG@5；线上通过 A/B 与规则打分对比。
- 推理：离线批量预计算候选分数或在线轻量推理（<10ms）。

---

## 6. 系统架构与数据表

### 6.1 架构

```mermaid
flowchart LR
  subgraph FE[前台 H5/Web]
    Cart[加购页套装卡片]
    Checkout[结账页]
  end
  subgraph WN[蜗牛购平台]
    WCart[购物车/订单]
    WProd[商品/库存]
    WMember[会员/订单历史]
  end
  subgraph BS[套装服务 Bundle Service]
    API[Bundle API]
    Rec[召回+打分引擎]
    Price[套装定价/分摊]
  end
  subgraph Data[离线数据]
    ETL[T+1 ETL]
    Tag[AI 图片打标 + 人工审核]
    Prof[(画像/共购表 MySQL)]
  end
  Redis[(Redis 缓存)]
  Log[(bundle_event_log)]
  Admin[后台配置/看板]
  Pixel[Meta Pixel 963808868047168]

  Cart -->|recommend/swap/add| API
  API --> Rec --> Redis
  Rec --> Prof
  API --> Price
  API -->|加购/校验库存| WCart
  WProd -->|库存同步 5min| Redis
  WMember --> ETL
  WProd --> ETL
  ETL --> Prof
  Tag --> Prof
  API --> Log
  Cart --> Pixel
  Checkout --> Pixel
  Admin --> API
  Log --> ETL
```

> 实现方式取决于 Q6：如果蜗牛购支持订单行自定义价格/字段，就直接写入套装分摊价；否则需要用"套装折扣行（负金额）"或蜗牛购的组合商品功能来模拟，需与平台确认。

### 6.2 数据表

**bundle_template**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK | |
| name | VARCHAR(64) | 前台展示名（繁体） |
| main_category_id | BIGINT | 主商品类目 |
| main_price_tier | VARCHAR(8) | P1–P4 |
| bundle_price | INT | NT$，整数 |
| target_margin | DECIMAL(5,4) | 目标毛利率 |
| max_per_order | TINYINT | 默认 2 |
| default_combo | JSON | 兜底组合 SPU 列表 |
| status | TINYINT | 0 停用 / 1 启用 |
| start_at / end_at | DATETIME | |
| version | INT | 乐观锁 |
| created_by / updated_at | VARCHAR / DATETIME | |

UNIQUE(main_category_id, main_price_tier, status=1)——同一主类目+价格档只能有一个启用模板。

**bundle_slot**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK | |
| template_id | BIGINT FK | |
| slot_index | TINYINT | 0=主商品 |
| category_id | BIGINT | |
| price_tier | VARCHAR(8) | |
| cost_cap | INT | 成本上限 NT$ |
| display_name | VARCHAR(32) | 如「緊身褲」 |
| swappable | TINYINT | slot0=0 |

**slot_candidate_pool**

| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK | |
| slot_id | BIGINT FK | |
| spu_id | BIGINT | |
| source | ENUM('auto','manual') | |
| pinned | TINYINT | 置顶 |
| excluded | TINYINT | 人工剔除 |
| updated_at | DATETIME | |

INDEX(slot_id, excluded)

**product_profile**

| 字段 | 类型 | 说明 |
|---|---|---|
| spu_id | BIGINT PK | |
| category_id / brand_id | BIGINT | |
| list_price / cost | INT | |
| price_tier | VARCHAR(8) | |
| style_tags | JSON | `[{"tag":"瑜珈","conf":0.92}]` |
| color_family | VARCHAR(16) | |
| tag_status | ENUM('ai','verified','pending') | |
| is_new | TINYINT | |
| stock_by_size | JSON | `{"S":3,"M":0,"L":5}`（实时值以 Redis 为准） |
| sales_30d | INT | |
| updated_at | DATETIME | |

**user_profile**

| 字段 | 类型 | 说明 |
|---|---|---|
| user_key | VARCHAR(64) PK | `m:{member_id}` 或 `p:{sha256(phone)}` |
| member_id | BIGINT NULL | |
| phone_hash | CHAR(64) | 手机号只存哈希 |
| paid_order_cnt | INT | 已付款未取消订单数 |
| size_pref | JSON | `{"運動內衣":{"品牌A":"M"},"_default":"M"}` |
| style_pref / brand_pref / color_pref | JSON | 分布 |
| aov | INT | |
| price_sensitivity | ENUM('low','mid','high') | |
| avg_repurchase_days | INT | |
| return_reasons | JSON | `{"size":2,"quality":0}` |
| bought_90d_spu / returned_spu | JSON | 排除用 |
| updated_at | DATETIME | |

**co_purchase**

| 字段 | 类型 | 说明 |
|---|---|---|
| spu_a / spu_b | BIGINT | 复合 PK (spu_a, spu_b, type) |
| type | ENUM('same_order','seq_30d') | |
| cnt | INT | |
| score | DECIMAL(8,4) | 归一化后 |
| updated_at | DATETIME | |

**bundle_event_log**（建议按月分区）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK | |
| event | VARCHAR(32) | bundle_view / bundle_swap / ... |
| rec_id | CHAR(32) | 单次推荐 ID，串联整个链路 |
| user_key / session_id | VARCHAR(64) | |
| exp_group | VARCHAR(16) | control / treatment |
| template_id | BIGINT | |
| payload | JSON | slot、spu、得分、原因等 |
| created_at | DATETIME(3) | |

**订单行新增字段 order_item（蜗牛购扩展或旁路表 `order_item_bundle_ext`）**

| 字段 | 类型 | 说明 |
|---|---|---|
| bundle_id | CHAR(32) NULL | 同一套装的行共享 |
| bundle_template_id | BIGINT NULL | |
| bundle_slot_index | TINYINT NULL | |
| list_price | INT | 原价 |
| bundle_alloc_price | INT | 分摊价 |
| bundle_price_total | INT | 整套价（冗余，便于对账） |
| rec_id | CHAR(32) | 归因 |

---

## 7. 接口定义

通用：
- Base：`/api`；JSON；金额为 NT$ 整数。
- 身份：Cookie 会员会话；未登录时需带 `phone`（服务端只做哈希匹配）。
- 性能：`recommend` P95 **< 100ms**（服务端），`swap` P95 < 80ms；前端超时 300ms。
- 统一错误：`{"code":"SKU_OUT_OF_STOCK","message":"...","data":{}}`

| code | 含义 |
|---|---|
| OK | 成功 |
| NOT_ELIGIBLE | 不满足触发条件（不是错误，前端不展示） |
| SKU_OUT_OF_STOCK | 库存不足 |
| PRICE_CHANGED | 模板/价格已变更，需要刷新 |
| BUNDLE_LIMIT | 超出每单套装上限 |
| INVALID_CANDIDATE | 提交的 SKU 不在该 slot 候选池 |

### 7.1 GET /api/bundle/recommend
请求：`GET /api/bundle/recommend?cart_id=c_123&main_sku_id=10001-M`（未登录时加 `&phone=09xxxxxxxx`）

响应（数值为示例）：
```json
{
  "code": "OK",
  "data": {
    "rec_id": "r_8f3a1c",
    "exp_group": "treatment",
    "template": {"id": 1, "name": "運動內衣三件組", "bundle_price": 2690},
    "copy": "你常買的 品牌A 也有搭配款",
    "slots": [
      {
        "slot_index": 0, "display_name": "你選的", "swappable": false,
        "items": [{"spu_id": 10001, "sku_id": "10001-M", "name": "無鋼圈中強度運動內衣",
                   "brand": "品牌A", "image": "https://.../10001.jpg", "list_price": 1280,
                   "sizes": [{"size":"S","in_stock":true},{"size":"M","in_stock":true}],
                   "default_size": "M", "size_hint": "依你上次購買的尺碼"}]
      },
      {
        "slot_index": 1, "display_name": "緊身褲", "swappable": true,
        "brands": ["品牌A", "品牌B", "品牌C"],
        "items": [
          {"spu_id": 20011, "sku_id": "20011-M", "name": "高腰提臀九分緊身褲", "brand": "品牌A",
           "image": "https://.../20011.jpg", "list_price": 1180,
           "sizes": [{"size":"M","in_stock":true},{"size":"L","in_stock":false}],
           "default_size": "M", "size_hint": "依你上次購買的尺碼", "score": 0.82},
          {"spu_id": 20035, "...": "..."}
        ],
        "has_more": true
      }
    ],
    "price": {"bundle_price": 2690, "list_total": 3950, "saving": 1260}
  }
}
```
- 每个可换 slot 下发最多 5 个候选（`items[0]` 为默认）。
- 不符合条件：`{"code":"NOT_ELIGIBLE","data":null}`（HTTP 200）。

### 7.2 POST /api/bundle/swap
```json
// request
{
  "rec_id": "r_8f3a1c",
  "slot_index": 1,
  "mode": "next",            // next | brand
  "brand": null,             // mode=brand 时必填，如 "品牌B"
  "current_spu_id": 20011,
  "exclude_spu_ids": [20011, 20035],
  "selected": {"0": 10001, "2": 30020}   // 其他 slot 当前商品，用于去重
}
// response
{
  "code": "OK",
  "data": {
    "slot_index": 1,
    "items": [{"spu_id": 20102, "sku_id": "20102-M", "name": "...", "brand": "品牌B",
               "list_price": 1090, "default_size": "M", "size_hint": "依你上次購買的尺碼",
               "sizes": [], "score": 0.71}],
    "has_more": false,
    "price": {"bundle_price": 2690, "list_total": 3860, "saving": 1170}
  }
}
```

### 7.3 POST /api/cart/bundle/add
```json
// request
{
  "rec_id": "r_8f3a1c",
  "template_id": 1,
  "items": [
    {"slot_index": 0, "sku_id": "10001-M", "cart_line_id": "l_55"},
    {"slot_index": 1, "sku_id": "20011-M"},
    {"slot_index": 2, "sku_id": "30020-L"}
  ],
  "client_bundle_price": 2690
}
// response
{
  "code": "OK",
  "data": {
    "bundle_id": "b_7c21e0",
    "bundle_price": 2690,
    "lines": [
      {"line_id": "l_55", "sku_id": "10001-M", "list_price": 1280, "alloc_price": 872},
      {"line_id": "l_56", "sku_id": "20011-M", "list_price": 1180, "alloc_price": 804},
      {"line_id": "l_57", "sku_id": "30020-L", "list_price": 1490, "alloc_price": 1014}
    ],
    "pixel": {"content_ids": ["10001-M","20011-M","30020-L"], "value": 2690, "currency": "TWD"}
  }
}
```
服务端校验：模板启用、每个 SKU 属于对应 slot 候选池、库存、`client_bundle_price` 与服务端一致（不一致返回 `PRICE_CHANGED`）、每单上限。**价格永远以服务端计算为准。**幂等：Header `Idempotency-Key`。

### 7.4 PUT /api/cart/bundle/{bundle_id}
```json
// 改尺码 / 换款（换款需在候选池内）
{"changes": [{"slot_index": 2, "sku_id": "30020-M"}], "quantity": 1}
// response
{"code":"OK","data":{"bundle_id":"b_7c21e0","bundle_price":2690,"lines":[...]}}
```

### 7.5 DELETE /api/cart/bundle/{bundle_id}
`DELETE /api/cart/bundle/b_7c21e0?mode=all|keep_main|remove_line&line_id=l_56`
- `all`：移除整组；`keep_main`：只保留主商品（原价）；`remove_line`：删除单件，剩余商品解除套装、恢复原价。
```json
{"code":"OK","data":{"removed_lines":["l_56"],"restored_lines":[{"line_id":"l_55","price":1280},{"line_id":"l_57","price":1490}]}}
```

### 7.6 后台 API（需管理员鉴权 + 操作日志）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST | /admin/api/bundle/templates | 列表 / 新建 |
| GET/PUT | /admin/api/bundle/templates/{id} | 详情 / 编辑（含 slots，带毛利校验） |
| PATCH | /admin/api/bundle/templates/{id}/status | 启用/停用 |
| GET/POST/DELETE | /admin/api/bundle/slots/{slot_id}/candidates | 候选池查询/添加/剔除 |
| POST | /admin/api/bundle/slots/{slot_id}/candidates/auto-fill | 按规则自动纳入 |
| GET/PUT | /admin/api/bundle/weights | 权重读取/保存（校验总和=1，带版本） |
| POST | /admin/api/bundle/weights/{version}/rollback | 回滚 |
| GET/PUT | /admin/api/bundle/exclusion-rules | 排除规则 |
| POST | /admin/api/bundle/preview | 输入 member_id + sku → 返回推荐与得分明细（调试用） |
| GET | /admin/api/bundle/dashboard?from=&to=&template_id=&group= | 看板数据 |

模板保存示例：
```json
{
  "name": "運動內衣三件組", "main_category_id": 12, "main_price_tier": "P2",
  "bundle_price": 2690, "target_margin": 0.45, "max_per_order": 2,
  "slots": [
    {"slot_index": 1, "category_id": 15, "price_tier": "P2", "cost_cap": 400, "display_name": "緊身褲"},
    {"slot_index": 2, "category_id": 18, "price_tier": "P2", "cost_cap": 450, "display_name": "外套"}
  ]
}
```
（`target_margin`、`cost_cap` 为示例值）

### 7.7 缓存与性能（Redis）

| Key | 内容 | TTL |
|---|---|---|
| `bundle:tpl:{cat}:{tier}` | 模板 + slots | 10min，后台修改时主动失效 |
| `bundle:pool:{slot_id}` | 候选 SPU 列表 + 静态分 | 1h / 修改时失效 |
| `bundle:up:{user_key}` | 用户画像 | 24h |
| `bundle:co:{spu}` | 共购 top50 | 24h |
| `bundle:stock:{sku}` | 实时库存 | 5min（库存同步时写入） |
| `bundle:rec:{rec_id}` | 本次推荐结果（top5/slot） | 30min（swap 直接读取） |
| `bundle:neg:{session}` | 会话负反馈 | 24h |

- 在线计算只对候选池（预计每 slot ≤ 200 个）打分，内存计算即可满足 <100ms。
- 库存在加购时以蜗牛购实时接口做最终校验。
- 降级开关：配置中心 `bundle.enabled`、`bundle.rec_mode=score|default_combo`。

---

## 8. 埋点

### 8.1 自有埋点（写入 `bundle_event_log` + 前端分析工具）

公共参数：`rec_id, user_key, session_id, exp_group, template_id, page, ts, device`

| 事件 | 触发时机 | 额外参数 |
|---|---|---|
| bundle_eligible | 后端判定是否展示（含不展示原因） | eligible, reason (not_returning / no_template / no_stock / control) |
| bundle_view | 卡片 ≥50% 可见 1 秒 | slot_spus[], list_total, bundle_price |
| bundle_swap | 点击换一款/换品牌 | slot_index, mode, from_spu, to_spu, candidate_pos |
| bundle_brand_open | 打开换品牌抽屉 | slot_index |
| bundle_size_change | 修改尺码 | slot_index, from_size, to_size, was_default |
| bundle_item_click | 点击商品图片 | slot_index, spu_id |
| bundle_add | 一键加入成功 | bundle_id, sku_ids[], bundle_price, saving, swap_count |
| bundle_add_fail | 加入失败 | error_code |
| bundle_edit | 购物车修改 | bundle_id, action (size/qty) |
| bundle_remove | 移除/解除 | bundle_id, mode |
| bundle_checkout | 进入结账且含套装 | bundle_ids[] |
| bundle_purchase | 订单付款成功（服务端） | order_id, bundle_ids[], pay_method, value |
| bundle_cancel / bundle_return | 取消 / 退货（服务端） | order_id, bundle_id, sku_ids[], refund_amount |

### 8.2 Meta Pixel（ID `963808868047168`）
- **AddToCart**（一键加入成功时触发一次，包含整套商品）：
```js
fbq('track', 'AddToCart', {
  content_ids: ['10001-M', '20011-M', '30020-L'],  // 套装内全部 SKU，和商品目录 ID 规则保持一致
  content_type: 'product',
  contents: [
    {id: '10001-M', quantity: 1, item_price: 872},
    {id: '20011-M', quantity: 1, item_price: 804},
    {id: '30020-L', quantity: 1, item_price: 1014}
  ],
  value: 2690,          // 真实成交价（套装价），不是原价合计
  currency: 'TWD'
}, {eventID: 'atc_b_7c21e0'});
```
- 如果主商品之前已经单独触发过 AddToCart，这次 `contents` 仍然包含整套，但 `value` 只计**新增金额**【待确认：建议用 value=套装价 − 主商品已上报金额，避免重复计价】。
- **Purchase**：`content_ids` 包含订单内全部 SKU（含套装与非套装商品），`value` = 订单实付金额（扣除套装优惠和券，币种 TWD）；`eventID=order_id`，并且通过 Conversions API（CAPI）以同一 eventID 去重（如果已部署 CAPI）。
- 自定义事件：
```js
fbq('trackCustom', 'BundleView', {template_id: 1, content_ids: [...], value: 2690, currency: 'TWD'});
fbq('trackCustom', 'BundleSwap', {template_id: 1, slot_index: 1, mode: 'next', content_ids: ['20102-M']});
fbq('trackCustom', 'BundleAdd',  {template_id: 1, content_ids: [...], value: 2690, saving: 1260, currency: 'TWD'});
```
- 注意：`content_ids` 必须与 Meta 商品目录 ID 格式一致（SKU 还是 SPU，需确认现有目录配置）；对照组不触发 Bundle* 事件。

---

## 9. A/B 实验方案

| 项 | 方案 |
|---|---|
| 实验对象 | 满足老客定义（§3.1）的用户 |
| 分流 | 按 `user_key` 哈希，50% 实验组（展示套装）/ 50% 对照组（不展示，但记录 `bundle_eligible`，用于对照分析） |
| 一致性 | 同一用户整个实验期分组固定；登录前后用 member_id 优先 |
| 时长 | 2 周（覆盖 2 个完整周末）；如果样本量不足就延长【上线前按基线做功效计算】 |
| 主指标 | 老客 AOV、套装加购率 |
| 次指标 | 每用户 GMV、毛利额、件单价、换款率 |
| 护栏 | 结账转化率、毛利率、取消率（基线约 21%）、退货率（30 天观察窗，实验结束后继续跟踪）、接口 P95 延迟、错误率、购物车页加载时长 |
| 停止条件 | 结账转化显著下降 >2pp【示例】、取消率显著上升、接口错误率 >1%、出现定价/套利漏洞 → 立即关闭开关 |
| 分析口径 | ITT（以 eligible 用户为分母）；按支付方式（信用卡/COD）分层 |
| COD 影响 | COD 故障期间，两组都只能用信用卡，可比性不受影响，但结论外推到 COD 修复后需谨慎；修复后建议复测 |

---

## 10. 上线计划（MVP 约 2–3 周）

| 阶段 | 时间【预估】 | 内容 | 产出 |
|---|---|---|---|
| P0 准备 | 第 0 周（并行） | 确认 Q1–Q10；蜗牛购能力确认（订单行价格/自定义字段）；COD 修复排期 | 决策记录 |
| P1 数据 | 第 1 周 | 订单/商品 ETL；用户画像、共购表；AI 打标 + 人工抽检（MVP 范围内的商品） | 画像表 |
| P1 后端 | 第 1–2 周 | 模板/候选池/定价/分摊；recommend/swap/add/PUT/DELETE；Redis；降级开关 | API |
| P1 前端 | 第 1–2 周 | 套装卡片、换款/换品牌、尺码、购物车分组、结账/订单详情展示 | H5 |
| P1 后台 | 第 2 周 | 模板管理、候选池、权重、排除规则（看板先用 SQL 报表） | 后台 |
| P1 埋点 | 第 2 周 | 自有埋点 + Pixel 事件，并在 Meta Events Manager 验证 | 埋点验收 |
| 配置 | 第 2 周 | 运营配置 3–5 个人工模板 + 候选池 | 模板 |
| 测试 | 第 2–3 周 | 功能、价格/分摊、退货、并发库存、性能压测 | 测试报告 |
| 灰度 | 第 3 周 | 内部账号 → 5% 老客 → 50% A/B | 实验开始 |
| 实验 | 第 3–5 周 | 2 周 A/B | 实验报告 |
| Phase 2 | 实验后 | 看板完善、负反馈进入画像、LightGBM、更多模板/页面 | |

---

## 11. 验收标准

**触发与展示**
- [ ] 老客（登录 / 手机号匹配）+ 购物车有服装且命中模板 → 展示卡片；新客/对照组/没有命中模板 → 不展示
- [ ] 卡片包含用户选的主商品（slot 0，不可换款）
- [ ] 推荐结果不包含：90 天内已购同款、退货款、购物车已有款、黑名单、默认尺码以外全部缺货的款
- [ ] 任何 slot 没有可用候选时不展示卡片

**价格**
- [ ] 换一款/换品牌/改尺码后套装价不变；"省 NT$" 正确更新
- [ ] 候选严格限定在同 slot 价格档 + 成本上限内；后台模板毛利校验不通过时不能启用
- [ ] 订单行分摊价之和 = 套装价，尾差处理正确
- [ ] 篡改前端价格 / 提交非候选池 SKU → 服务端拒绝
- [ ] 删除套装单件 → 剩余商品恢复原价

**交互**
- [ ] 默认尺码 = 历史尺码，并显示「依你上次購買的尺碼」；缺货尺码置灰
- [ ] 未选尺码不能加入；换款动画 ≤250ms，有 loading、防连点
- [ ] top5 候选循环切换，`X/Y` 指示正确；没有更多候选时按钮置灰
- [ ] 购物车分组 + [套裝] 标签；结账页、订单详情显示套装优惠和分摊价

**性能与稳定性**
- [ ] recommend P95 < 100ms、swap P95 < 80ms（压测 QPS 达到【示例】峰值 3 倍）
- [ ] 推荐服务故障时购物车正常，卡片不展示；降级开关可用

**埋点**
- [ ] 所有 §8.1 事件上报，参数完整，`rec_id` 能串起曝光→加购→付款
- [ ] Pixel AddToCart/Purchase 的 content_ids 包含全部 SKU，value 为真实金额，币种 TWD；BundleView/BundleSwap/BundleAdd 在 Events Manager 可见；对照组不触发

**后台**
- [ ] 模板/候选池/权重/排除规则可增删改，有操作日志；权重总和校验、版本回滚可用
- [ ] 预览工具可展示得分明细；看板指标与订单系统对账误差 < 1%

---

## 12. 风险与依赖

| 类型 | 项 | 影响 | 应对 |
|---|---|---|---|
| **依赖** | **COD 结账目前故障** | COD 用户无法下单，结账转化和实验结论受影响 | 需优先修复；实验按支付方式分层；修复后复测 |
| 依赖 | 蜗牛购平台能力（订单行自定义价格/字段、购物车分组、开放 API） | 决定实现方案和工期 | P0 确认（Q6）；备选：折扣行或组合商品 |
| 依赖 | 商品成本数据准确性 | 毛利校验失效 | 财务提供并定期更新成本 |
| 依赖 | AI 打标服务 + 人工审核人力 | 风格/色系质量 | MVP 只覆盖候选池商品；置信度门槛 + 抽检 |
| 依赖 | Meta 商品目录 ID 规则 | Pixel 归因错误 | 确认 SKU/SPU 口径 |
| 风险 | 取消率（约 21%）在高客单订单中进一步升高 | 履约成本、库存占用 | 护栏监控；COD 套装订单可考虑额外确认（如短信确认） |
| 风险 | 套装退货/部分退货套利 | 毛利损失 | §3.9 方案选择；监控套装内单件退货率 |
| 风险 | 优惠叠加导致低于成本 | 亏损 | MVP 默认互斥，Q2 确认后再开放；结算时做毛利底线校验 |
| 风险 | 手机号匹配的隐私问题 | 合规（台湾个资法） | 只做匹配不展示历史；手机号哈希存储；Q5 |
| 风险 | 库存超卖（多 slot 并发） | 客诉 | 加购和下单时都校验实时库存；缺货自动换款 |
| 风险 | 推荐质量差、换款率高 | 体验差 | 看板监控换款率；人工模板兜底；快速调权重 |
| 风险 | 加购页性能下降 | 转化下降 | 异步加载卡片、300ms 前端超时、降级开关 |
