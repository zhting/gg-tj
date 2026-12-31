---
name: gght-reco-ops
description: 海淘三档推荐运营：查询 1档搭配/2档相似/3档首页推荐明细、排查冷启动与 2档空值商品、核验 6 项硬性校验、触发全量重算或原始订单同步并导出模板 Excel。
metadata: {"nanobot":{"emoji":"🎯"}}
---

# 海淘三档推荐运营技能

用于管理「蜗牛pro → 海淘三档推荐」15,000+ 在售海淘商品的三档推荐结果（每档上限 16）：

## 可用 MCP 工具（`ggtj`）
1. `gght_reco_summary`：查看可推荐在售商品数、累计订单与共购对、1/2/3 档满 16 覆盖率、6 项硬性校验结果（自推/档内重复/3档重叠/下架/跨性别/夏冬冲突）及导入批次历史。
2. `gght_reco_search`：按关键词 `kw`、人群域 `domain`（`women`/`men`/`beauty`/`home`/`electronics`/`sports`/`kids`/`pet`/`food`）、一级分类 `c1`、季节 `season`、覆盖筛选 `coFilter`（`has_co` 含共购 / `cold` 冷启动全补位 / `t2_empty` 2档为空）与排序 `sort` 检索商品。
3. `gght_reco_product_detail`：查看单个商品 ID 的完整 1档（中段搭配）、2档（底部相似）、3档（首页推荐，第 1 位自身置顶）推荐明细及共购单数、推荐理由。
4. `gght_reco_operate`：执行运营动作：
   - `action="recompute"`：立即全量重算三档推荐并跑完 6 项硬性校验；
   - `action="sync_raw_orders"`：从后台「原始数据 → 原始订单」同步并重算（`mode="merge"` 追加合并优先；`replace` 需先经用户确认）；
   - `action="export_excel"`：按《后台导出模板.xlsx》生成双工作表 3 档 Excel 并保存至工作区 `exports/`，同时返回后台直接下载 URL（支持传筛选参数导出子集）。

## 推荐核查清单
- 每次重算或同步后，务必确认 6 项硬性校验全部为 `0`；
- 排查低覆盖商品时，优先用 `coFilter="t2_empty"` 与 `coFilter="cold"` 结合 `sort="orders_desc"` 找出高订单冷启动爆品。
