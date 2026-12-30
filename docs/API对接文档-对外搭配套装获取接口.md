# API 对接文档：对外搭配套装获取接口（供蜗牛购调用）

> 适用对象：需要拉取我方搭配管理后台**已审核通过且已启用**的穿搭套装（含单品关联、颜色/SKU 映射、套装折扣、分摊价及摆拍图/模特上身图）的蜗牛购后端服务。
> 涉及接口：
> - `GET /api/external/outfits/ping`（连通性与签名校验探针）
> - `GET /api/external/outfits/list`（分页 / 增量获取已审核搭配套装列表）
> - `GET /api/external/outfits/by-product`（按商品 ID / 颜色实时反查适用搭配套装）
> - `GET /api/external/outfits/detail` 或 `GET /api/external/outfits/{idOrCode}`（查询单个套装详情）

---

## 1. 公共约定

### 1.1 基础信息

| 项目 | 说明 |
|---|---|
| 协议 | HTTP / HTTPS `GET` |
| 编码 | 请求与响应均为 `UTF-8`；响应 `Content-Type: application/json; charset=utf-8` |
| 鉴权方式 | 请求头 **HMAC-SHA256 签名**（与蜗牛购对外商品接口签名协议完全一致，可直接复用签名工具类） |
| 凭据管理 | 在搭配管理后台 **「系统管理 → API 配置 → 对外开放接口（套装）」** 中开启开关、生成/重置 `App Key` 与 `App Secret`，并填写公网访问根地址 `publicBaseUrl` |
| 数据口径 | 默认**仅返回「已审核通过且已启用」**（`auditStatus = approved` 且 `enabled = true`）的搭配套装；所有内部字段（采购价、成本、供应商、AI 内部备注等）均已剥离，绝不对外暴露 |
| 响应包装 | 统一采用 `BaseResponse`：`{ "code": 0, "errCode": 0, "message": "OK", "body": ... }`（异常时 `code = 1`，`body = null`） |

### 1.2 HMAC-SHA256 签名鉴权（全部接口通用）

每次请求携带 4 个请求头（大小写不敏感）：

| 请求头 | 必填 | 格式 / 要求 | 说明 |
|---|---|---|---|
| `X-App-Key` | 是 | 字符串（默认 `woniugou_outfit`，以管理后台配置为准） | 分配给调用方的应用标识 |
| `X-Timestamp` | 是 | **10 位纯数字**（秒级 Unix 时间戳，如 `1767056400`） | 与服务端时钟偏差须在 **±300 秒**内，超出返回 `TIMESTAMP_EXPIRED` |
| `X-Nonce` | 是 | 6~128 字符随机串（建议 UUID v4），每次请求唯一 | 5 分钟窗口内同一 `appKey + nonce` 仅允许使用一次，重复返回 `NONCE_REPLAY` |
| `X-Sign` | 是 | **固定 64 位小写十六进制** | HMAC-SHA256 签名值 |

签名算法（`GET` 无请求体，**URL 查询参数不参与签名**）：

```text
signingText = appKey + timestamp + nonce
sign        = hexLower( HMAC-SHA256( key = appSecret, data = signingText ) )
```

**签名验算示例**（仅供文档验算，非真实密钥）：

```text
appKey      = woniugou_outfit
appSecret   = demo_secret_for_doc_example_only_1234567890abcd
timestamp   = 1767056400
nonce       = 9f4c2e1a-7b3d-4c8e-9a10-2d5f6b8c1e3a
signingText = woniugou_outfit17670564009f4c2e1a-7b3d-4c8e-9a10-2d5f6b8c1e3a
sign        = c92720f4397dc367cabbd7ce525debeee163499cbcda6778c0c00dac67d5c16c
```

### 1.3 错误码对照表

| HTTP | `code` | `errCode` | `message` | 触发原因 |
|---|---|---|---|---|
| 403 | 1 | 403 | `OPEN_API_DISABLED` | 后台尚未启用对外开放接口或尚未配置密钥 |
| 401 | 1 | 401 | `SIGN_MISSING` | 4 个签名请求头任一缺失或为空 |
| 401 | 1 | 401 | `APP_KEY_INVALID` | `X-App-Key` 与后台配置不匹配 |
| 401 | 1 | 401 | `TIMESTAMP_INVALID` | `X-Timestamp` 不是合法的 10 位秒级时间戳 |
| 401 | 1 | 401 | `TIMESTAMP_EXPIRED` | 请求时间戳与服务器时间偏差超过 ±300 秒 |
| 401 | 1 | 401 | `NONCE_REPLAY` | 5 分钟内重复使用了相同的 `appKey + nonce` |
| 401 | 1 | 401 | `SIGN_INVALID` | `X-Sign` 签名校验不通过 |
| 400 | 1 | 400 | `INVALID_PARAM: ...` | 查询参数格式不合法（如 `productId`、`pieceCount`、`updatedSince`） |
| 404 | 1 | 404 | `OUTFIT_NOT_FOUND` | 套装不存在，或当前处于待审核 / 已停用状态 |
| 405 | 1 | 405 | `METHOD_NOT_ALLOWED` | 使用了非 `GET` 方法 |
| 500 | 1 | 500 | `QUERY_FAILED` | 服务端内部查询异常 |

---

## 2. 接口详情

### 2.1 接口一：连通性与签名探针

- **路径**：`GET /api/external/outfits/ping`
- **查询参数**：无
- **用途**：联调阶段快速验证 HMAC-SHA256 签名、时钟偏差及当前可导出的已审核套装数量。

**响应示例**：

```json
{
  "code": 0,
  "errCode": 0,
  "message": "OK",
  "body": {
    "ok": true,
    "appKey": "woniugou_outfit",
    "serverTime": "2026-12-30 01:10:00",
    "serverTimestamp": 1767057000,
    "approvedOutfitCount": 18
  }
}
```

---

### 2.2 接口二：分页 / 增量获取搭配套装列表

- **路径**：`GET /api/external/outfits/list`
- **用途**：全量同步或按 `updatedSince` 定时增量拉取所有已审核且已启用的搭配套装。

**查询参数**：

| 参数 | 必填 | 类型 | 默认值 | 说明 |
|---|---|---|---|---|
| `page` | 否 | int | `1` | 页码（从 1 开始） |
| `pageSize` | 否 | int | `20` | 每页条数（范围 `1 ~ 100`） |
| `productId` | 否 | string | — | 蜗牛购商品 ID，支持逗号分隔多个 ID；命中主商品或任意搭配商品即返回 |
| `outerProductId` | 否 | string | — | 蜗牛购 ERP 外部商品 ID，支持逗号分隔；自动反查对应商品所在套装 |
| `code` | 否 | string | — | 套装编号精确筛选（支持逗号分隔，如 `DP-1001,DP-1002`，不区分大小写） |
| `pieceCount` | 否 | int | — | 按套装件数筛选（范围 `2 ~ 10`，例如 `3` 表示三件套） |
| `updatedSince` | 否 | string | — | 增量拉取起始时间（仅返回 `updatedAt >= updatedSince` 的套装）；支持 `YYYY-MM-DD HH:mm:ss`、`ISO8601` 或 10 位秒级时间戳 |
| `onlyWoniugou` | 否 | boolean | 后台配置 | 传 `1` / `true` 时仅返回全部单品均来源于蜗牛购的套装（过滤本地示例商品）；传 `0` / `false` 则包含全部 |
| `isLive` | 否 | boolean | — | 传 `1` / `true` 仅返回当前标记为前台主推生效的套装 |

**响应结构（`body`）**：

| 字段 | 类型 | 说明 |
|---|---|---|
| `page` | int | 当前页码 |
| `pageSize` | int | 每页大小 |
| `total` | int | 符合条件的套装总数 |
| `totalPages` | int | 总页数 |
| `hasMore` | boolean | 是否还有下一页 |
| `serverTime` | string | 服务端当前时间（可记录供下次增量拉取传给 `updatedSince`） |
| `content` | `OutfitDTO[]` | 套装数组，字段见 §3 |

---

### 2.3 接口三：按商品 ID（及颜色）实时反查搭配套装

- **路径**：`GET /api/external/outfits/by-product`
- **用途**：适合蜗牛购商品详情页、加购弹窗或购物车，根据用户当前浏览/加购的商品 ID（及可选颜色）实时拉取匹配的穿搭套装，并按优先级排序。

**查询参数**：

| 参数 | 必填 | 类型 | 默认值 | 说明 |
|---|---|---|---|---|
| `productId` | 条件必填 | long | — | 蜗牛购商品 ID（与 `outerProductId` 二选一必填） |
| `outerProductId` | 条件必填 | string | — | 蜗牛购 ERP 外部商品 ID（未传 `productId` 时使用） |
| `color` | 否 | string | — | 颜色名称（如 `黑色`）或颜色属性值 ID；传入时按三级优先级排序：<br>`matchTier = 1`：该商品作为主品且同色精确命中<br>`matchTier = 2`：该商品作为搭配品且同色反向命中<br>`matchTier = 3`：同 SPU 跨色兜底命中 |
| `role` | 否 | string | `all` | 角色过滤：`all`（主品或搭配品）、`main`（仅作为主品）、`match`（仅作为搭配品） |
| `limit` | 否 | int | `10` | 最多返回套数（范围 `1 ~ 50`） |
| `onlyWoniugou` | 否 | boolean | 后台配置 | 同 `/list` |

**响应示例**：

```json
{
  "code": 0,
  "errCode": 0,
  "message": "OK",
  "body": {
    "productId": 429662,
    "outerProductId": "691234567890",
    "color": "黑色",
    "total": 2,
    "serverTime": "2026-12-30 01:10:00",
    "content": [
      {
        "id": "ps_429662_xxx",
        "code": "DP-1012",
        "name": "法式通勤针织三件套",
        "templateName": "運動穿搭三件組",
        "pieceCount": 3,
        "discountRate": 0.8,
        "discountLabel": "8折",
        "currency": "TWD",
        "originalTotalPrice": 1850,
        "bundlePrice": 1480,
        "saveAmount": 370,
        "mainProductId": 429662,
        "matchProductIds": [429661, 429650],
        "allProductIds": [429662, 429661, 429650],
        "flatlayImageUrl": "https://your-domain.com/generated/flatlay_xxx.png",
        "modelLookImageUrl": "https://your-domain.com/generated/model_xxx.png",
        "coverImageUrl": "https://your-domain.com/generated/model_xxx.png",
        "styleLabel": "女装搭配 · 3件套 · 按 SKU 颜色搭配",
        "matchedModel": {
          "code": "M-01",
          "name": "林雅婷",
          "region": "台湾",
          "gender": "女",
          "ageGroup": "25-34岁"
        },
        "source": "ai",
        "isLive": true,
        "updatedAt": "2026-12-29 18:20:00",
        "matchTier": 1,
        "matchedRole": "main",
        "items": [
          {
            "role": "main",
            "sortOrder": 0,
            "productId": 429662,
            "outerProductId": "691234567890",
            "productSn": "SN-001",
            "source": "woniugou",
            "title": "韩系修身短款针织开衫女",
            "imageUrl": "https://img.woniugg.com/xxx.jpg",
            "color": {
              "id": 1001,
              "name": "黑色",
              "rawName": "经典黑色",
              "skuId": 980001,
              "imageUrl": "https://img.woniugg.com/xxx.jpg"
            },
            "matchedSkuIds": [980001, 980002, 980003],
            "categoryPath": ["服裝", "女裝", "外套"],
            "categoryIds": [133],
            "originalPrice": 650,
            "allocatedPrice": 520,
            "currency": "TWD"
          }
        ]
      }
    ]
  }
}
```

---

### 2.4 接口四：单个搭配套装详情

- **路径**：
  - `GET /api/external/outfits/detail?code=DP-1001`（或 `?id=ps_xxx`）
  - 快捷路径：`GET /api/external/outfits/{idOrCode}`（如 `GET /api/external/outfits/DP-1001`）
- **返回**：`body` 直接为单个 `OutfitDTO` 对象；若套装不存在或未审核/已停用，返回 HTTP `404`（`OUTFIT_NOT_FOUND`）。

---

## 3. 核心数据结构 `OutfitDTO`

### 3.1 套装主对象

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 套装全局唯一 ID |
| `code` | string | 套装业务编号（如 `DP-1001`） |
| `name` | string | 套装展示名称 |
| `templateName` | string | 套装模板简称（如 `運動穿搭三件組`） |
| `pieceCount` | int | 套装包含件数（2~5） |
| `discountRate` | number | 套装折扣系数（如 `0.8` 代表 8 折，`0.85` 代表 8.5 折） |
| `discountLabel` | string | 折扣展示文案（如 `8折`） |
| `currency` | string | 币种（固定 `TWD`） |
| `originalTotalPrice` | number | 套装内所有单品原价合计 |
| `bundlePrice` | number | 套装折后实付总价（`round(originalTotalPrice * discountRate)`） |
| `saveAmount` | number | 套装立省金额（`originalTotalPrice - bundlePrice`） |
| `mainProductId` | long | 主商品 ID（与蜗牛购商品 `id` 一致） |
| `matchProductIds` | long[] | 搭配商品 ID 数组 |
| `allProductIds` | long[] | 套装全部商品 ID 数组（主品在前） |
| `flatlayImageUrl` | string | 套装平铺摆拍图完整 URL（无则为空字符串） |
| `modelLookImageUrl` | string | 模特整套上身图完整 URL（无则为空字符串） |
| `coverImageUrl` | string | 推荐封面图完整 URL（优先级：模特图 > 摆拍图 > 主商品图） |
| `styleLabel` | string | 搭配风格说明标签 |
| `matchedModel` | object \| null | 关联模特画像摘要（`code`, `name`, `region`, `gender`, `ageGroup`） |
| `source` | string | 生成来源：`ai`（AI 优选）或 `manual`（人工精调） |
| `isLive` | boolean | 是否为当前前台主推生效方案 |
| `updatedAt` | string | 最近更新时间（`YYYY-MM-DD HH:mm:ss`） |
| `matchTier` | int | 仅 `/by-product` 返回：`1` 主品同色、`2` 搭配品同色、`3` 同 SPU 跨色 |
| `matchedRole` | string | 仅 `/by-product` 返回：`main` 或 `match` |
| `items` | `OutfitItemDTO[]` | 套装内每件商品的明细数组 |

### 3.2 单品明细 `OutfitItemDTO`

| 字段 | 类型 | 说明 |
|---|---|---|
| `role` | string | 角色：`main`（主商品）或 `match`（搭配商品） |
| `sortOrder` | int | 展示顺序（`0` 开始） |
| `productId` | long | 蜗牛购商品 ID |
| `outerProductId` | string | 蜗牛购 ERP 外部商品 ID |
| `productSn` | string | 商品货号 |
| `source` | string | 商品来源：`woniugou` 或 `native` |
| `title` | string | 商品标题 |
| `imageUrl` | string | 匹配颜色对应的商品主图完整 URL |
| `color` | object \| null | 搭配指定的颜色信息：`{ id, name, rawName, skuId, imageUrl }` |
| `matchedSkuIds` | long[] | 该颜色下所有匹配的 SKU ID 列表（方便按颜色锁定尺码选项） |
| `categoryPath` | string[] | 三级品类路径（如 `["服裝", "女裝", "外套"]`） |
| `categoryIds` | long[] | 蜗牛购 ERP 分类 ID 数组 |
| `originalPrice` | number | 单品原零售价（TWD） |
| `allocatedPrice` | number | 套装按原价比例折算后的单品分摊价（保证 `sum(allocatedPrice) === bundlePrice`，可直接用于部分退货退款计算） |
| `currency` | string | 币种（`TWD`） |

---

## 4. 调用代码示例

### 4.1 Java（JDK 8+，无第三方依赖）

```java
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.StringJoiner;
import java.util.UUID;

public class OutfitOpenApiClient {
    private static final String BASE = "https://your-outfit-domain.com";
    private static final String APP_KEY = "woniugou_outfit";
    private static final String APP_SECRET = "<在管理后台生成的 48 位密钥>";

    public static String get(String path, Map<String, String> params) throws Exception {
        String url = BASE + path;
        if (params != null && !params.isEmpty()) {
            StringJoiner sj = new StringJoiner("&");
            for (Map.Entry<String, String> e : params.entrySet()) {
                sj.add(URLEncoder.encode(e.getKey(), "UTF-8") + "=" + URLEncoder.encode(e.getValue(), "UTF-8"));
            }
            url += "?" + sj.toString();
        }
        String ts = String.valueOf(System.currentTimeMillis() / 1000L);
        String nonce = UUID.randomUUID().toString();
        String sign = hmacSha256Hex(APP_SECRET, APP_KEY + ts + nonce);

        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(5000);
        conn.setReadTimeout(15000);
        conn.setRequestProperty("X-App-Key", APP_KEY);
        conn.setRequestProperty("X-Timestamp", ts);
        conn.setRequestProperty("X-Nonce", nonce);
        conn.setRequestProperty("X-Sign", sign);

        int code = conn.getResponseCode();
        InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (in != null) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            in.close();
        }
        conn.disconnect();
        return out.toString("UTF-8");
    }

    public static String hmacSha256Hex(String secret, String data) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] bytes = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b & 0xff));
        return sb.toString();
    }
}
```

### 4.2 Python

```python
import time, uuid, hmac, hashlib, urllib.parse, urllib.request

BASE = "https://your-outfit-domain.com"
APP_KEY = "woniugou_outfit"
APP_SECRET = "<在管理后台生成的 48 位密钥>"

def get_outfits(path, params=None):
    url = BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    ts = str(int(time.time()))
    nonce = str(uuid.uuid4())
    sign = hmac.new(
        APP_SECRET.encode("utf-8"),
        (APP_KEY + ts + nonce).encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    req = urllib.request.Request(url, headers={
        "X-App-Key": APP_KEY,
        "X-Timestamp": ts,
        "X-Nonce": nonce,
        "X-Sign": sign,
    })
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.read().decode("utf-8")

# 1) 连通性探测
print(get_outfits("/api/external/outfits/ping"))
# 2) 分页拉取全部蜗牛购商品组成的已审核套装
print(get_outfits("/api/external/outfits/list", {"page": 1, "pageSize": 50, "onlyWoniugou": 1}))
# 3) 按商品 ID 与颜色实时反查适用套装
print(get_outfits("/api/external/outfits/by-product", {"productId": 429662, "color": "黑色"}))
```

---

## 5. 对接建议（最佳实践）

1. **离线同步 + 本地缓存（推荐用于高并发商详/购物车）**：定时（例如每 5~10 分钟）调用 `GET /api/external/outfits/list?onlyWoniugou=1&pageSize=100` 拉取已审核套装写入蜗牛购本地缓存（或通过 `updatedSince` 增量更新），同时结合 `serverTime` 游标；若遇到套装在后台被下架/停用，建议每日做一次全量对齐清理失效套装。
2. **实时查询（适合低延迟反查）**：在商品详情页或购物车直接调用 `GET /api/external/outfits/by-product?productId={id}&color={colorName}`，按 `matchTier`（1 → 2 → 3）展示最精准的同色搭配方案。
3. **分摊价退款一致性**：每个单品已提供 `allocatedPrice`（且严格满足所有单品 `allocatedPrice` 之和等于 `bundlePrice`），蜗牛购若支持套装内单件退货，可直接按该分摊价结算。
