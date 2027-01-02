#!/usr/bin/env node
'use strict';

/* ==========================================================
   逛逛运动 / 逛逛海淘 · 零依赖 Stdio MCP Server (供 HKUDS/nanobot 调用)
   - 协议: Model Context Protocol (JSON-RPC 2.0 over newline-delimited stdio)
   - 后端通信: 通过本机回环 GGTJ_INTERNAL_URL + X-GG-Internal-Mcp-Token
     直接复用运行中的 gg-tj 服务内存与 SQLite，避免重复加载万级推荐缓存
   - 工具清单 (12 个):
     1. ggtj_overview            全站经营与模块概览
     2. raw_datasets_summary     原始数据 6 大分类统计
     3. raw_data_query           原始数据分页检索与指标汇总
     4. raw_profit_analysis      订单利润列表专题分析与异常排查
     5. catalog_search           本地商品库检索
     6. paired_sets_list         已审核/待审核套装搭配列表
     7. outfit_suggest           主商品智能穿搭方案推荐
     8. orders_analytics         前台订单与套装转化漏斗
     9. gght_reco_summary        海淘三档推荐全局 KPI 与 6 项硬性校验
    10. gght_reco_search         海淘三档推荐商品检索与冷启动筛选
    11. gght_reco_product_detail 单品 1/2/3 档完整 16 条推荐明细
    12. gght_reco_operate        执行三档重算 / 同步原始订单 / 按模板导出 Excel
   ========================================================== */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const BASE_URL = String(process.env.GGTJ_INTERNAL_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const INTERNAL_TOKEN = String(process.env.GGTJ_INTERNAL_TOKEN || '').trim();
const WORKSPACE_DIR = String(process.env.NANOBOT_WORKSPACE || '').trim();

const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = {
  name: 'ggtj-mcp-server',
  version: '1.0.0'
};

const TOOLS = [
  {
    name: 'ggtj_overview',
    description: '获取逛逛运动 / 逛逛海淘后台全局概览：商品库统计、搭配套装数量、订单转化摘要、6 类原始数据量及海淘三档推荐 6 项硬性校验状态。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'raw_datasets_summary',
    description: '列出「原始数据」全部 6 个分类（orders 原始订单、products 商品、product_monitor 产品监测、ad_performance 广告成效、cart_adds 购物车加购、order_profit 订单利润列表）的本地样本数、远端总数与最近更新时间。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'raw_data_query',
    description: '检索与筛选任意一个原始数据分类表（支持关键词、筛选条件、排序、分页），同时返回当前筛选范围的汇总 KPI。',
    inputSchema: {
      type: 'object',
      properties: {
        categoryKey: {
          type: 'string',
          enum: ['orders', 'products', 'product_monitor', 'ad_performance', 'cart_adds', 'order_profit'],
          description: '原始数据分类标识'
        },
        kw: { type: 'string', description: '关键词搜索（订单号、商品ID、标题、商城等）' },
        status: { type: 'string', description: '状态筛选（all 或具体状态值）' },
        scope: { type: 'string', description: '站点/商城/范围筛选（all 或具体值）' },
        profitSign: { type: 'string', enum: ['all', 'positive', 'negative', 'zero'], description: '仅 order_profit 生效：盈利/亏损筛选' },
        sort: { type: 'string', description: '排序字段（如 time_desc / amount_desc / profit_desc / profit_asc / roas_desc 等）' },
        page: { type: 'integer', minimum: 1, default: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 15 }
      },
      required: ['categoryKey']
    }
  },
  {
    name: 'raw_profit_analysis',
    description: '对「原始数据 → 订单利润列表」做专题盈利分析：汇总总订单数、总营收、总成本结构（采购/广告/物流/仓储）、总毛利与毛利率、按商城/日期汇总、Top 盈利与亏损异常订单明细。',
    inputSchema: {
      type: 'object',
      properties: {
        kw: { type: 'string', description: '可选关键词过滤（如商城、商品或订单号）' },
        limit: { type: 'integer', minimum: 3, maximum: 30, default: 10, description: '返回 Top 盈利/亏损明细条数' }
      }
    }
  },
  {
    name: 'catalog_search',
    description: '检索逛逛本地商品库（用于套装搭配与商品运营），返回商品 ID、标题、售价、采购价、类目、性别、库存与已有搭配数。',
    inputSchema: {
      type: 'object',
      properties: {
        kw: { type: 'string', description: '关键词或商品 ID' },
        cat1: { type: 'string', description: '一级类目筛选（如 服飾、運動鞋、包袋）' },
        source: { type: 'string', description: '商品来源（all / woniugou / native）' },
        page: { type: 'integer', minimum: 1, default: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 15 }
      }
    }
  },
  {
    name: 'paired_sets_list',
    description: '查询套装搭配列表，可按审核状态（approved 已审核 / pending 待审核 / all）及关键词筛选，返回折后价、折扣率、成本、毛利率与槽位商品。',
    inputSchema: {
      type: 'object',
      properties: {
        auditStatus: { type: 'string', enum: ['all', 'approved', 'pending'], default: 'all' },
        kw: { type: 'string', description: '套装编号、名称或商品 ID 过滤' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 }
      }
    }
  },
  {
    name: 'outfit_suggest',
    description: '针对指定主商品 ID（mainPid）调用后端搭配引擎生成多件装穿搭建议方案（返回各槽位商品、原价、折后价、采购成本与预估毛利率）。',
    inputSchema: {
      type: 'object',
      properties: {
        mainPid: { type: 'integer', description: '主商品数字 ID' },
        style: { type: 'string', enum: ['commute', 'street', 'outdoor', 'margin'], default: 'commute', description: '风格偏好' },
        strategy: { type: 'string', enum: ['balanced', 'threePiece', 'spotOnly', 'clearanceBoost'], default: 'balanced', description: '选品策略' },
        setSize: { type: 'integer', minimum: 2, maximum: 5, default: 3, description: '套装件数（2-5）' }
      },
      required: ['mainPid']
    }
  },
  {
    name: 'orders_analytics',
    description: '获取前台商城订单列表、GMV、套装转化漏斗（曝光→加购→下单）与套装搭售率。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 15, description: '返回最近订单条数' }
      }
    }
  },
  {
    name: 'gght_reco_summary',
    description: '获取「蜗牛pro → 海淘三档推荐」全局摘要：可推荐在售商品数、累计订单与共购对、1/2/3 档满 16 覆盖统计、6 项硬性校验状态（自推/档内重复/3档重叠/下架/跨性别/夏冬冲突）及导入批次列表。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'gght_reco_search',
    description: '检索海淘三档推荐商品库（15,000+ 在售品），支持按人群域、一级分类、季节、共购/冷启动/2档为空筛选与排序。',
    inputSchema: {
      type: 'object',
      properties: {
        kw: { type: 'string', description: '商品 ID、标题或分类关键词' },
        domain: {
          type: 'string',
          description: '人群域（all / women / men / beauty / home / electronics / sports / kids / pet / food）'
        },
        c1: { type: 'string', description: '一级分类名称' },
        season: { type: 'string', description: '季节（all / summer / winter / none）' },
        coFilter: { type: 'string', enum: ['all', 'has_co', 'cold', 't2_empty'], description: '覆盖情况过滤' },
        sort: { type: 'string', enum: ['orders_desc', 'co_desc', 'price_desc', 'price_asc', 't2_asc'], default: 'orders_desc' },
        page: { type: 'integer', minimum: 1, default: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 15 }
      }
    }
  },
  {
    name: 'gght_reco_product_detail',
    description: '查看海淘三档推荐中指定商品 ID 的完整 1档（中段搭配 16 条）、2档（底部相似 16 条）、3档（首页推荐 16 条，第 1 位自身置顶）明细、共购单数及 Excel 导出理由。',
    inputSchema: {
      type: 'object',
      properties: {
        productId: { type: 'string', description: '海淘商品 ID（如 298439 或 363475）' }
      },
      required: ['productId']
    }
  },
  {
    name: 'gght_reco_operate',
    description: '执行海淘三档推荐运营动作：recompute（全量重算并校验 6 项硬规则）、sync_raw_orders（从原始数据·原始订单同步重算）、export_excel（按《后台导出模板.xlsx》生成双工作表 3 档 Excel 并保存至工作区 exports/ 同时返回下载路径）。',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['recompute', 'sync_raw_orders', 'export_excel'],
          description: '执行动作类型'
        },
        mode: {
          type: 'string',
          enum: ['merge', 'replace'],
          default: 'merge',
          description: '仅 sync_raw_orders 生效：merge 追加合并 / replace 全量重建'
        },
        kw: { type: 'string', description: '仅 export_excel 可选：按关键词筛选导出子集' },
        domain: { type: 'string', description: '仅 export_excel 可选：按人群域筛选导出子集' },
        c1: { type: 'string', description: '仅 export_excel 可选：按一级分类筛选导出子集' },
        season: { type: 'string', description: '仅 export_excel 可选：按季节筛选导出子集' },
        coFilter: { type: 'string', description: '仅 export_excel 可选：has_co / cold / t2_empty' }
      },
      required: ['action']
    }
  },
  {
    name: 'ad_automation_overview',
    description: '获取「逛逛运动 · 广告自动化流转」统一 5 态统计（pending_review 待整理微调 / bot_ready 可供 Bot 取用 / draft_created 已建草稿 / running 投放中 / paused_review 已暂停/复盘）、统一币种 (TWD/USD) 花费、加购数/加购率与按产品 ID 汇总的 7 日 ROAS 看板。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'ad_automation_packages',
    description: '按统一 5 态（pending_review 待整理微调 / bot_ready 可供 Bot 取用 / draft_created 已建草稿 / running 投放中 / paused_review 已暂停/复盘）或产品 ID 查询广告流转素材明细（含成图齐套度、Meta 广告编号、最终 UTM/归因落地页、加购与 ROAS 数据）。',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['all', 'pending_review', 'bot_ready', 'draft_created', 'running', 'paused_review'],
          default: 'all'
        },
        productId: { type: 'integer', description: '可选：按唯一产品 ID 精确筛选' }
      }
    }
  }
];

function buildQuery(params) {
  const qs = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') {
      qs.set(k, String(v));
    }
  });
  const s = qs.toString();
  return s ? '?' + s : '';
}

async function callInternalApi(urlPath, opts = {}) {
  const headers = Object.assign({}, opts.headers || {});
  if (INTERNAL_TOKEN) headers['X-GG-Internal-Mcp-Token'] = INTERNAL_TOKEN;
  if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE_URL + urlPath, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined
  });
  if (opts.binary) {
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${txt.slice(0, 300)}`);
    }
    return {
      buffer: Buffer.from(await res.arrayBuffer()),
      contentDisposition: res.headers.get('content-disposition') || ''
    };
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    throw new Error((data && data.error) || `HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return data;
}

async function executeTool(name, args = {}) {
  switch (name) {
    case 'ggtj_overview':
      return await callInternalApi('/api/internal/mcp/overview');

    case 'raw_datasets_summary': {
      const res = await callInternalApi('/api/raw-data/datasets');
      return {
        datasets: (res.datasets || []).map((d) => ({
          categoryKey: d.categoryKey,
          categoryName: d.categoryName,
          sourceType: d.sourceType,
          storedCount: d.storedCount,
          totalElements: d.totalElements,
          description: d.description,
          updatedAt: d.updatedAt
        }))
      };
    }

    case 'raw_data_query': {
      const key = String(args.categoryKey || '').trim();
      const qs = buildQuery({
        kw: args.kw,
        status: args.status,
        scope: args.scope,
        profitSign: args.profitSign,
        sort: args.sort,
        page: args.page || 1,
        pageSize: Math.min(50, Math.max(1, Number(args.pageSize) || 15))
      });
      const res = await callInternalApi(`/api/raw-data/${encodeURIComponent(key)}${qs}`);
      return {
        categoryKey: key,
        dataset: res.dataset ? { name: res.dataset.categoryName, storedCount: res.dataset.storedCount, totalElements: res.dataset.totalElements } : null,
        total: res.total,
        page: res.page,
        pageSize: res.pageSize,
        totalPages: res.totalPages,
        summary: res.summary || null,
        items: (res.items || []).map((it) => it._computed || it)
      };
    }

    case 'raw_profit_analysis': {
      const qs = buildQuery({
        kw: args.kw,
        limit: Math.min(30, Math.max(3, Number(args.limit) || 10))
      });
      return await callInternalApi(`/api/internal/mcp/raw-profit-analysis${qs}`);
    }

    case 'catalog_search': {
      const qs = buildQuery({
        kw: args.kw,
        cat1: args.cat1,
        source: args.source,
        page: args.page || 1,
        pageSize: Math.min(50, Math.max(1, Number(args.pageSize) || 15))
      });
      const res = await callInternalApi(`/api/products${qs}`);
      return {
        total: res.total,
        page: res.page,
        pageSize: res.pageSize,
        items: (res.items || []).map((p) => ({
          id: p.id,
          title: p.title,
          price: p.price,
          cost: p.cost,
          cat1: p.cat1,
          cat2: p.cat2,
          cat3: p.cat3,
          gender: p.gender,
          source: p.source,
          stock: p.stock,
          pairedCount: p.pairedCount || 0
        }))
      };
    }

    case 'paired_sets_list': {
      const res = await callInternalApi('/api/paired-sets');
      const kw = String(args.kw || '').trim().toLowerCase();
      const status = String(args.auditStatus || 'all');
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
      let list = Array.isArray(res.pairedSets) ? res.pairedSets : [];
      if (status !== 'all') list = list.filter((s) => (s.auditStatus || 'approved') === status);
      if (kw) {
        list = list.filter((s) =>
          String(s.code || '').toLowerCase().includes(kw) ||
          String(s.name || '').toLowerCase().includes(kw) ||
          String(s.mainPid || '').includes(kw)
        );
      }
      return {
        totalMatched: list.length,
        items: list.slice(0, limit).map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          mainPid: s.mainPid,
          auditStatus: s.auditStatus || 'approved',
          rate: s.rate,
          bundlePrice: s.bundlePrice,
          listTotal: s.listTotal,
          costTotal: s.costTotal,
          marginPct: s.bundlePrice > 0 && s.costTotal != null ? Number((((s.bundlePrice - s.costTotal) / s.bundlePrice) * 100).toFixed(1)) : null,
          itemPids: Array.isArray(s.items) ? s.items.map((x) => x.pid || x.id) : [],
          updatedAt: s.updatedAt
        }))
      };
    }

    case 'outfit_suggest': {
      const mainPid = Number(args.mainPid);
      if (!mainPid) throw new Error('mainPid 必须是有效的商品数字 ID');
      const res = await callInternalApi('/api/ai/recommend-plans', {
        method: 'POST',
        body: {
          mainPid,
          style: args.style || 'commute',
          strategy: args.strategy || 'balanced',
          setSize: Math.min(5, Math.max(2, Number(args.setSize) || 3)),
          skipSoldOut: true
        }
      });
      return {
        mode: res.mode,
        model: res.model,
        notice: res.notice || '',
        recallStats: res.recallStats || null,
        plans: (res.plans || []).map((pl) => ({
          id: pl.id,
          name: pl.name,
          styleLabel: pl.styleLabel,
          rate: pl.rate,
          listTotal: pl.listTotal,
          bundlePrice: pl.bundlePrice,
          costTotal: pl.costTotal,
          marginPct: pl.marginPct,
          reason: pl.reason,
          items: (pl.items || []).map((it) => ({
            slot: it.slot,
            pid: it.pid || it.id,
            title: it.title,
            price: it.price,
            cost: it.cost
          }))
        }))
      };
    }

    case 'orders_analytics': {
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 15));
      const [ordRes, anaRes] = await Promise.all([
        callInternalApi('/api/orders'),
        callInternalApi('/api/analytics')
      ]);
      const orders = Array.isArray(ordRes.orders) ? ordRes.orders : [];
      return {
        summary: ordRes.summary || null,
        analytics: anaRes || null,
        recentOrders: orders.slice(0, limit).map((o) => ({
          orderNo: o.orderNo,
          status: o.status,
          total: o.total,
          hasBundle: o.hasBundle,
          itemCount: Array.isArray(o.items) ? o.items.length : 0,
          createdAt: o.createdAt
        }))
      };
    }

    case 'gght_reco_summary': {
      const res = await callInternalApi('/api/gght-reco/summary');
      return res.meta || res;
    }

    case 'gght_reco_search': {
      const qs = buildQuery({
        kw: args.kw,
        domain: args.domain,
        c1: args.c1,
        season: args.season,
        coFilter: args.coFilter,
        sort: args.sort || 'orders_desc',
        page: args.page || 1,
        pageSize: Math.min(50, Math.max(1, Number(args.pageSize) || 15))
      });
      const res = await callInternalApi(`/api/gght-reco/products${qs}`);
      return {
        total: res.total,
        page: res.page,
        pageSize: res.pageSize,
        totalPages: res.totalPages,
        items: (res.items || []).map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
          priceSrc: p.priceSrc,
          orders: p.orders,
          domain: p.domainLabel,
          role: p.roleLabel,
          season: p.seasonLabel,
          c1: p.c1,
          c2: p.c2,
          c3: p.c3,
          t1Count: p.t1Count,
          t1Co: p.t1Co,
          t2Count: p.t2Count,
          t3Count: p.t3Count,
          prototypeUrl: `/gght-reco/product.html?id=${encodeURIComponent(p.id)}`
        }))
      };
    }

    case 'gght_reco_product_detail': {
      const pid = String(args.productId || '').trim();
      if (!pid) throw new Error('productId 不能为空');
      const res = await callInternalApi(`/api/gght-reco/products/${encodeURIComponent(pid)}`);
      const slim = (arr) => (arr || []).map((x, idx) => ({
        rank: idx + 1,
        id: x.id,
        name: x.name,
        price: x.price,
        domain: x.domainLabel,
        role: x.roleLabel,
        co: x.co,
        reason: x.excelReason
      }));
      return {
        product: {
          id: res.product.id,
          name: res.product.name,
          price: res.product.price,
          priceSrc: res.product.priceSrc,
          orders: res.product.orders,
          domain: res.product.domainLabel,
          role: res.product.roleLabel,
          season: res.product.seasonLabel,
          category: [res.product.c1, res.product.c2, res.product.c3].filter(Boolean).join(' / '),
          prototypeUrl: `/gght-reco/product.html?id=${encodeURIComponent(res.product.id)}`,
          homePrototypeUrl: `/gght-reco/home.html?from=${encodeURIComponent(res.product.id)}`
        },
        tier1: slim(res.reco && res.reco.tier1),
        tier2: slim(res.reco && res.reco.tier2),
        tier3: slim(res.reco && res.reco.tier3)
      };
    }

    case 'gght_reco_operate': {
      const action = String(args.action || '');
      if (action === 'recompute') {
        const res = await callInternalApi('/api/gght-reco/recompute', { method: 'POST', body: {} });
        const meta = (res.summary && res.summary.meta) || {};
        return {
          ok: true,
          action: 'recompute',
          stats: meta.stats,
          tierStats: meta.tierStats,
          validation: meta.validation,
          recomputedAt: meta.recomputedAt
        };
      }
      if (action === 'sync_raw_orders') {
        const mode = args.mode === 'replace' ? 'replace' : 'merge';
        const res = await callInternalApi('/api/gght-reco/import-from-raw', { method: 'POST', body: { mode } });
        const meta = (res.summary && res.summary.meta) || {};
        return {
          ok: true,
          action: 'sync_raw_orders',
          mode,
          batch: res.batch,
          validation: meta.validation,
          stats: meta.stats
        };
      }
      if (action === 'export_excel') {
        const qs = buildQuery({
          kw: args.kw,
          domain: args.domain,
          c1: args.c1,
          season: args.season,
          coFilter: args.coFilter
        });
        const downloadUrl = `/api/gght-reco/export.xlsx${qs}`;
        const { buffer } = await callInternalApi(downloadUrl, { binary: true });
        let savedPath = '';
        if (WORKSPACE_DIR) {
          const outDir = path.join(WORKSPACE_DIR, 'exports');
          fs.mkdirSync(outDir, { recursive: true });
          const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
          const tag = qs ? 'filtered' : 'full';
          savedPath = path.join(outDir, `海淘三档推荐_${tag}_${stamp}.xlsx`);
          fs.writeFileSync(savedPath, buffer);
        }
        return {
          ok: true,
          action: 'export_excel',
          sizeBytes: buffer.length,
          sizeMB: Number((buffer.length / 1024 / 1024).toFixed(2)),
          downloadUrl,
          savedWorkspacePath: savedPath || null,
          note: 'Excel 严格按《后台导出模板.xlsx》生成（Sheet1 汇总与说明 + Sheet2 20 列商品三档推荐列表）'
        };
      }
      throw new Error('未知操作类型: ' + action);
    }

    case 'ad_automation_overview': {
      const boot = await callInternalApi('/api/ad-automation/bootstrap');
      const s = boot.summary || {};
      return {
        summary: s,
        statusCounts: {
          pending_review: s.pendingPrepCount || 0,
          bot_ready: s.botReadyCount || 0,
          draft_created: s.draftCreatedCount || 0,
          running: s.runningCount || 0,
          paused_review: s.pausedReviewCount || 0
        },
        statusLabels: {
          pending_review: '待整理微调',
          bot_ready: '可供 Bot 取用',
          draft_created: '已建草稿',
          running: '投放中',
          paused_review: '已暂停/复盘'
        },
        productTotals: (boot.productTotals || []).slice(0, 20)
      };
    }

    case 'ad_automation_packages': {
      const boot = await callInternalApi('/api/ad-automation/bootstrap');
      let list = Array.isArray(boot.materials) ? boot.materials : [];
      const legacyStatusMap = {
        ready: 'bot_ready',
        ad_created: 'draft_created',
        delivering: 'running',
        paused_void: 'paused_review'
      };
      if (args.status && args.status !== 'all') {
        const wanted = legacyStatusMap[args.status] || args.status;
        list = list.filter((m) => (m.status || m.prepStatus) === wanted);
      }
      if (args.productId) {
        list = list.filter((m) => Number(m.productId) === Number(args.productId));
      }
      const mapped = list.slice(0, 30).map((m) => ({
        materialId: m.id,
        creativeCode: m.creativeCode,
        productId: m.productId,
        productTitle: m.productTitle,
        channel: m.channelLabel,
        creativeType: m.creativeTypeLabel,
        specTag: m.specTag,
        status: m.status || m.prepStatus,
        statusLabel: m.statusLabel || m.prepStatusLabel,
        readyAssetsComplete: Boolean(m.readyAssetStatus && m.readyAssetStatus.complete),
        readyAssetsSummary: m.readyAssetStatus ? m.readyAssetStatus.statusLabel : '',
        finalLandingPageUrl: m.finalLandingPageUrl || m.landingPageUrl,
        metaCampaignId: m.metaCampaignId || '',
        metaAdsetId: m.metaAdsetId || '',
        metaAdId: m.metaAdId || '',
        dailyBudget: m.preset ? m.preset.dailyBudget : null,
        budgetCurrency: m.preset ? m.preset.budgetCurrency : 'TWD',
        dailyBudgetUsd: m.preset && m.preset.usdEquivalent ? m.preset.usdEquivalent.dailyBudget : null,
        metrics: m.metrics ? {
          spendTwd: m.metrics.spendTwd,
          spendUsd: m.metrics.spendUsd,
          impressions: m.metrics.impressions,
          clicks: m.metrics.clicks,
          addToCartCount: m.metrics.addToCartCount,
          atcRatePct: m.metrics.atcRatePct,
          ordersCount: m.metrics.ordersCount,
          purchaseValueTwd: m.metrics.purchaseValueTwd,
          roas7d: m.metrics.roas7d
        } : null,
        goalEvaluation: m.goalEvaluation || null
      }));
      return {
        total: list.length,
        materials: mapped,
        packages: mapped
      };
    }

    default:
      throw new Error(`未知工具: ${name}`);
  }
}

function sendJson(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

async function handleRequest(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;

  try {
    if (method === 'initialize') {
      const clientVer = (params && params.protocolVersion) || PROTOCOL_VERSION;
      sendJson({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: clientVer,
          capabilities: {
            tools: { listChanged: false }
          },
          serverInfo: SERVER_INFO
        }
      });
      return;
    }

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return;
    }

    if (method === 'ping') {
      if (!isNotification) sendJson({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      sendJson({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'resources/list') {
      sendJson({ jsonrpc: '2.0', id, result: { resources: [] } });
      return;
    }

    if (method === 'prompts/list') {
      sendJson({ jsonrpc: '2.0', id, result: { prompts: [] } });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params && params.name;
      const toolArgs = (params && params.arguments) || {};
      try {
        const resultData = await executeTool(toolName, toolArgs);
        sendJson({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(resultData, null, 2)
              }
            ],
            isError: false
          }
        });
      } catch (toolErr) {
        sendJson({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ ok: false, error: toolErr && toolErr.message ? toolErr.message : String(toolErr) })
              }
            ],
            isError: true
          }
        });
      }
      return;
    }

    if (!isNotification) {
      sendJson({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` }
      });
    }
  } catch (err) {
    if (!isNotification) {
      sendJson({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err && err.message ? err.message : String(err) }
      });
    }
  }
}

function main() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = String(line || '').trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      process.stderr.write(`[ggtj-mcp] invalid JSON line: ${err.message}\n`);
      return;
    }
    handleRequest(parsed).catch((err) => {
      process.stderr.write(`[ggtj-mcp] unhandled error: ${err.stack || err.message}\n`);
    });
  });
  rl.on('close', () => {
    process.exit(0);
  });
}

if (require.main === module) {
  main();
}

module.exports = { TOOLS };
