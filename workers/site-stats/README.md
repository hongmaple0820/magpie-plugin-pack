# 官网访问计数端点（Cloudflare Worker + KV）

官网首页静默上报一次访问，端点累加 PV / UV；鹊楼 HUD 的总览「站点数据」卡片读同一个接口。零依赖、无 Cookie、不落原始 IP。

- 线上地址：`https://magpie-stats.hongmaple.top`
- 代码：`workers/site-stats/src/index.mjs`（单文件 Worker）
- 配置：`workers/site-stats/wrangler.toml`

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/hit` | 记一次访问，返回最新聚合值。官网 `site.js` 每次会话只发一次 |
| `GET` | `/` 或 `/api/stats` | 只读聚合值，鹊楼 HUD 用这个 |
| `GET` | `/health` | 存活探针，不计数 |

响应字段（与 `plugins/magpie-hud/lib/site-stats.mjs#normalizeSite` 对齐）：

```json
{ "ok": true, "pv": 1280, "uv": 214, "todayPv": 36, "todayUv": 19, "day": "2026-12-22", "updatedAt": "2026-12-22T08:41:03.512Z" }
```

口径：`pv` 累计访问次数、`uv` 累计独立访客、`todayPv` / `todayUv` 当日（UTC+8）数值。KV 无原子自增且最终一致，并发上报会丢少量计数——这是「有个真实数字可看」的工具，不是计费报表。

## 首次部署

以下命令都是可直接复制的完整绝对路径形式。

**1. 创建 KV 命名空间**

```powershell
cd "E:\project\maple\magpie-plugin-pack"
npx wrangler@4.160.0 kv namespace create SITE_STATS
```

输出里会给出 `id = "xxxxxxxxxxxxxxxx"`，把它填进 `workers/site-stats/wrangler.toml` 的 `SITE_STATS.id`（替换 `REPLACE_WITH_KV_NAMESPACE_ID`）。

> 已有同名命名空间时 `create` 会报错，改用 `npx wrangler@4.160.0 kv namespace list` 找到那个 id 填进去即可，**不要**重复创建。

**2. 设置访客哈希盐（强烈建议）**

```powershell
npx wrangler@4.160.0 secret put UV_SALT --config "E:\project\maple\magpie-plugin-pack\workers\site-stats\wrangler.toml"
```

不设盐时访客哈希的输入只是 IP，IPv4 空间可穷举，理论上能反推回 IP。盐一旦设定就不要再改，改了等于所有访客重新计入 UV。

**3. 部署**

```powershell
npx wrangler@4.160.0 deploy --config "E:\project\maple\magpie-plugin-pack\workers\site-stats\wrangler.toml"
```

首次部署会拿到一个 `magpie-site-stats.<账户子域>.workers.dev` 地址，可先用它验证，再绑自定义域名。

**4. 绑定自定义域名 `magpie-stats.hongmaple.top`**

确认 `hongmaple.top` 这个 zone 在当前 Cloudflare 账号下，然后把 `wrangler.toml` 里 `routes` 那行取消注释重新部署：

```toml
routes = [{ pattern = "magpie-stats.hongmaple.top", custom_domain = true }]
```

`custom_domain = true` 会自动建 DNS 记录与证书，不需要手动加 CNAME。绑完之后核验：

```bash
curl -sS https://magpie-stats.hongmaple.top/health
# {"ok":true,"kv":true,"at":"..."}
```

**5. 端到端核验**

```bash
curl -sS -X POST -H "Origin: https://magpie-plugin-pack.hongmaple.top" https://magpie-stats.hongmaple.top/hit
curl -sS https://magpie-stats.hongmaple.top/
```

第二条的 `pv` 应该比第一次大 1。然后在鹊楼 HUD 打开总览，卡片里「官网 PV / 独立访客 UV」不再显示「—」。

## 额度与口径

Cloudflare KV 免费档：**1000 次写/天、100000 次读/天**。本实现每次上报的写上界：

- 聚合键 `agg` —— 必写 1 次；
- 访客标记 `s:<hash>` —— 仅当该访客当天首次出现时写 1 次（同一天刷新不再写）。

所以老访客刷新只消耗 1 次写，新访客 2 次。折算下来免费档大致支撑 **每天 500~1000 次访问**，对文档站足够。真超了再升 Workers 付费档（$5/月，写不再单独计费）。

访客标记永久保留，一年不来的老访客仍算「已计入 UV」，不会被重复统计。标记本身只是 `16 位十六进制 → 最近访问日期`，无法还原 IP。

## 隐私

- 不发 Cookie、不做指纹、不引入任何第三方统计 SDK；
- 只保存 `SHA-256(盐 + IP)` 的前 8 字节，原始 IP 只在内存里参与哈希，不落盘、不打日志；
- 上报端点只接受白名单来源（`pages.dev` / `hongmaple.top` / `github.io` 三个正式域名 + 本地 `localhost` 调试），其他 Origin 直接 403；
- 官网这一侧用 `sessionStorage` 去重，同一标签页会话只报一次，关闭标签页再开算一次新访问。

## 排错

| 现象 | 原因 | 处理 |
|---|---|---|
| `缺少 KV 绑定 SITE_STATS` | `wrangler.toml` 的 id 还是占位符 | 回到第 1 步填真实 id 后重新部署 |
| HUD 卡片显示「计数端点未部署（HTTP 404）」 | 域名没绑或路由没生效 | 检查 `routes` 是否已取消注释并重新部署 |
| HUD 卡片只有 npm / GitHub 数字 | 端点 500 或 CORS 拦截 | `curl https://magpie-stats.hongmaple.top/health` 看 `kv` 是否为 `true` |
| 数字长时间不动 | 官网 `site.js` 的上报被浏览器拦截 | 打开官网 DevTools Network 看 `/hit` 是否 200；隐私插件屏蔽 `sendBeacon` 时会静默失败，不影响页面 |
