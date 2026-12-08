<p align="center"><img src="logo.svg" width="128" alt="Magpie Plugin Pack logo"/></p>

<h1 align="center">Magpie Plugin Pack · <code>magpie-plugin-pack</code></h1>

<p align="center">Two independent Magpie / OpenCode v1 plugins: <strong>27 web-session &amp; IDE AI channels (<code>magpie-nest</code>)</strong> + <strong>Desktop HUD &amp; 7 MCP tools for local AI coding agents (<code>magpie-hud</code>)</strong></p>

<p align="center">
  <strong><a href=".github/README.md">English</a> · <a href="README.md">简体中文</a></strong> · <strong><a href="https://hongmaple0820.github.io/magpie-plugin-pack/">Live Docs Website</a></strong> · <strong><a href="CONTRIBUTING.md">Contributing</a></strong>
</p>

> \[ **Free for noncommercial use** \] · \[ **Derivative works allowed** \] · \[ **Attribution & upstream link required** \] · \[ **Commercial use: contact the author for a paid license — [2496155694@qq.com](mailto:2496155694@qq.com)** \] · [Full license](LICENSE)

> This root English README mirrors [`.github/README.md`](./.github/README.md), which GitHub displays by default. See [`README.md`](./README.md) for the Simplified Chinese default README.

---

## Included Plugins

- **[`plugins/magpie-nest`](./plugins/magpie-nest)** — Zero-dependency omnibus package exporting 27 web-session & IDE AI channels (`nest-*` isolated namespace) with Coding-Agent Tool Bridge, RiskGuard v2 anti-ban guardrails, and one-click OAuth / browser login.
- **[`plugins/magpie-hud`](./plugins/magpie-hud)** — Desktop HUD (Rust + WebView2 default shell & Go + Win32 GDI fallback), 105+ host-aligned agents, 27 local session scanners, quota ring cards, usage/cost tracking (`unpriced` separated honestly), and 7 MCP tools.

Full channel table, screenshots, installation, and architecture notes are maintained in [`.github/README.md`](./.github/README.md) and on the [Live Docs Website](https://hongmaple0820.github.io/magpie-plugin-pack/).

## Quick Start

```powershell
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack
.\install.ps1                  # Idempotent install on Windows (or ./install.sh on macOS / Linux)
.\install.ps1 -Action status   # Inspect version, registration, HUD & hook health
.\install.ps1 -Action update   # Safe stop HUD, update repo/plugins, sync hooks
.\uninstall.ps1                # Safe uninstall (keeps personal settings unless -PurgeData)
npm test                       # Run cross-platform test suite for both plugins
```

## License, Author & Sponsorship

Licensed under the **[Magpie Plugin Pack Community License v1.0](./LICENSE)** (PolyForm Noncommercial 1.0.0 + mandatory attribution & upstream notice + paid commercial licensing).

### 🪐 Knowledge Planet · 枫琳agent社群 (¥99/year)

- Exclusive skill packs & config templates · Deep real-world case study breakdowns · 1v1 Q&A with community experts · Early access to new features
- Join link: [https://t.zsxq.com/6T5Eq](https://t.zsxq.com/6T5Eq) *(personal/developer learning community — not a commercial license)*

<p align="center">
  <img src="docs/assets/zsxq.jpg" alt="Knowledge Planet — 枫琳agent社群" width="220" />
</p>

- **Author**: 鸿枫 / hongmaple
- **Author Website**: https://scale-os.hongmaple.top/
- **Project Website**: https://hongmaple0820.github.io/magpie-plugin-pack/
- **Email (Commercial License)**: [2496155694@qq.com](mailto:2496155694@qq.com)
- **WeChat**: `mapleCx330`
- **QQ**: `2496155694`
- **QQ Group (Tech Discussion)**: `628043364`
- **Knowledge Planet**: https://t.zsxq.com/6T5Eq
- **X (Twitter)**: https://x.com/hongmaple0820
- **Bilibili**: https://space.bilibili.com/435181713
- **WeChat Official Account**: 鸿枫技术栈
- **GitHub Upstream**: https://github.com/hongmaple0820/magpie-plugin-pack

<p align="center">
  <img src="docs/assets/wechat-mp.png" alt="WeChat Official Account: 鸿枫技术栈" width="200" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/assets/wxPay.jpg" alt="Sponsor via WeChat Pay" width="200" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/assets/zfb.jpg" alt="Sponsor via Alipay" width="200" />
</p>
