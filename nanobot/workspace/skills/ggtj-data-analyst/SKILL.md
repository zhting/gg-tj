---
name: ggtj-data-analyst
description: 对话式查数分析：查询逛逛后台原始数据（原始订单、商品、产品监测、广告成效、购物车加购、订单利润列表）及订单转化指标，自动汇总毛利、ROAS 与异常订单。
metadata: {"nanobot":{"emoji":"📊"}}
---

# 逛逛原始数据与经营分析技能

当用户询问订单、销售额、利润、广告投放效果、加购转化、产品监测或爆品排行时，按以下流程执行：

## 1. 先看全景与口径
- 调用 `ggtj` MCP 的 `raw_datasets_summary` 确认 6 个原始数据表当前本地样本数与远端总数：
  - `orders`（原始订单）
  - `products`（商品）
  - `product_monitor`（产品监测）
  - `ad_performance`（广告成效）
  - `cart_adds`（购物车加购）
  - `order_profit`（订单利润列表）
- 若用户问整体经营/转化漏斗，同时调用 `ggtj_overview` 或 `orders_analytics`。

## 2. 精准查询与利润/异常诊断
- 通用明细查询：调用 `raw_data_query(categoryKey, kw, sort, page, pageSize)`。
- 利润专题分析：优先调用 `raw_profit_analysis(limit, onlyNegative)`，一次性获取总营收、总利润、平均毛利率、Top 盈利品、负利润异常订单列表及按日期汇总。
- 广告投放分析：调用 `raw_data_query(categoryKey="ad_performance", ...)` 结合消费、转化价值、ROAS 与点击率定位高效/低效素材与商品。

## 3. 输出规范
- 先给 2–3 条核心洞察（数字 + 占比），再附 Markdown 明细表；
- 如需导出分析表，可将结果写入工作区 `exports/<主题>_YYYYMMDD.csv` 或 `.md` 并告知用户路径。
