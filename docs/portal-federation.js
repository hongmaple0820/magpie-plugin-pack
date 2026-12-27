/* Magpie Plugin Pack — Engineering Manual Native Portal Federation (v2.1 · Pure Data Layer)
 * - Unified Carousel Standard: Left/Right Arrows + <=5 Sliding Window Dots + Centered Copy + Session Temp Dismiss
 * - Consumes ONLY Master SCALE OS pure data (Sponsors, Works Matrix, Friends, 3 Community QRs)
 * - Announcements are 100% Magpie-local non-sticky rotating notices (from MAGPIE_RELEASES)
 */
(function () {
  'use strict'

  const MASTER_ORIGIN = 'https://scale-os.hongmaple.top'
  const NOTICE_INTERVAL_MS = 5500
  const RAIL_INTERVAL_MS = 4500
  const MAX_DOTS = 5
  const RIBBON_STORAGE_KEY = 'magpie_sponsor_ribbon_dismissed_v1'

  function isZh() {
    const l = (document.documentElement.lang || '').toLowerCase()
    return l.indexOf('zh') === 0
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  }

  function computeDots(mdc, active, total) {
    if (mdc && typeof mdc.computePaginationWindow === 'function') {
      return mdc.computePaginationWindow(active, total, MAX_DOTS)
    }
    const count = Math.min(total, MAX_DOTS)
    let start = Math.max(0, active - Math.floor(count / 2))
    if (start + count > total) start = Math.max(0, total - count)
    const indices = []
    for (let i = 0; i < count; i++) indices.push(start + i)
    return { indices, hasPrevWindow: start > 0, hasNextWindow: start + count < total }
  }

  /* 1. Sync pinned #sponsorRibbon with Master /api/sponsors?surface=subsite
        (Slot 0 strictly locked to Master Official Site, sponsored:false, zero affiliate params) */
  function createRibbonController(mdc) {
    const ribbon = document.getElementById('sponsorRibbon')
    if (!ribbon) return null
    const viewport = ribbon.querySelector('.sponsor-ribbon-viewport')
    const tagEl = ribbon.querySelector('.sponsor-ribbon-tag')
    const dotsEl = document.getElementById('sponsorDots')
    const prevBtn = document.getElementById('sponsorPrev')
    const nextBtn = document.getElementById('sponsorNext')
    if (!viewport) return null

    try {
      if (window.sessionStorage && window.sessionStorage.getItem(RIBBON_STORAGE_KEY) === '1') {
        ribbon.hidden = true
        return null
      }
    } catch (_) {}

    const header = document.querySelector('.site-header')
    const syncTop = () => {
      if (header) ribbon.style.top = Math.round(header.getBoundingClientRect().height) + 'px'
    }
    syncTop()
    window.addEventListener('resize', syncTop, { passive: true })

    let slides = []
    let idx = 0
    let timer = 0
    let lastData = null

    const reduced = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    const stop = () => { if (timer) { clearInterval(timer); timer = 0 } }
    const paintDots = () => {
      if (!dotsEl) return
      if (slides.length < 2) { dotsEl.innerHTML = ''; return }
      const win = computeDots(mdc, idx, slides.length)
      dotsEl.innerHTML = win.indices.map((dotIdx, pos) => {
        const isEdge = (pos === 0 && win.hasPrevWindow) || (pos === win.indices.length - 1 && win.hasNextWindow)
        const label = slides[dotIdx]?.querySelector('strong')?.textContent || ('Slide ' + (dotIdx + 1))
        return '<button type="button" class="sponsor-ribbon-dot' + (dotIdx === idx ? ' is-active' : '') + (isEdge ? ' is-edge' : '') +
          '" data-ribbon-dot="' + dotIdx + '" role="tab" aria-selected="' + String(dotIdx === idx) + '" aria-label="' + esc(label) + '"></button>'
      }).join('')
      dotsEl.querySelectorAll('[data-ribbon-dot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = Number(btn.getAttribute('data-ribbon-dot'))
          if (Number.isFinite(next)) { paint(next); start() }
        })
      })
    }

    const paint = (nextIdx) => {
      if (!slides.length) return
      idx = ((nextIdx % slides.length) + slides.length) % slides.length
      slides.forEach((s, i) => {
        const active = i === idx
        s.hidden = !active
        s.classList.toggle('is-active', active)
      })
      if (tagEl && slides[idx]) {
        const badge = slides[idx].getAttribute('data-badge')
        if (badge) tagEl.textContent = badge
        tagEl.classList.toggle('is-author', slides[idx].getAttribute('data-kind') === 'author')
      }
      paintDots()
    }

    const start = () => {
      stop()
      ribbon.classList.toggle('is-instant', reduced())
      if (slides.length < 2 || ribbon.hidden || document.hidden) return
      timer = window.setInterval(() => paint(idx + 1), RAIL_INTERVAL_MS)
    }

    const render = (payload) => {
      if (!payload) return
      lastData = payload
      const lang = isZh() ? 'zh' : 'en'
      const built = mdc.buildSubsiteRailSlides(payload, {
        siteId: 'magpie-plugin-pack',
        siteName: 'Magpie Plugin Pack',
        lang,
        aboutGuide: {
          href: '#community',
          name: 'Magpie Plugin Pack · 社区与关于',
          nameEn: 'Magpie Plugin Pack · Community',
          copy: '加入微信交流群与知识星球，了解 27 家 Web/IDE 通道插件与桌面 HUD',
          copyEn: 'Join WeChat group, Knowledge Planet & explore Magpie plugins',
          cta: '关于与社区',
          ctaEn: 'Community',
        },
        sponsorGuide: {
          href: '#sponsor',
          name: '赞助商与伙伴席位',
          nameEn: 'Sponsor & Partner Slot',
          copy: '查看合作伙伴披露与合作方式 · 付费或分成合作，联系维护者本人',
          copyEn: 'Partner disclosure & paid/revenue-share sponsorship info',
          cta: '前往赞助区',
          ctaEn: 'Sponsors',
        },
      })
      if (!built || !built.length) return

      viewport.innerHTML = built.map((item, i) => {
        const extAttr = item.external
          ? (item.sponsored ? ' target="_blank" rel="sponsored noopener noreferrer"' : ' target="_blank" rel="noopener noreferrer"')
          : ''
        return '<a class="sponsor-slide' + (i === 0 ? ' is-active' : '') + '" href="' + esc(item.href) + '"' + extAttr +
          ' data-sponsor-slide data-kind="' + esc(item.kind) + '" data-badge="' + esc(item.badge || '') + '"' + (i === 0 ? '' : ' hidden') + '>' +
          '<strong>' + esc(item.name) + '</strong>' +
          '<span class="sponsor-slide-text">' + esc(item.copy || '') + '</span>' +
          '<span class="sponsor-slide-cta">' + esc(item.cta || '') + ' →</span>' +
        '</a>'
      }).join('')

      slides = Array.from(viewport.querySelectorAll('[data-sponsor-slide]'))
      paint(0)
      start()
    }

    if (prevBtn) {
      prevBtn.addEventListener('click', (e) => {
        if (!slides.length) return
        e.stopImmediatePropagation()
        paint(idx - 1)
        start()
      }, true)
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', (e) => {
        if (!slides.length) return
        e.stopImmediatePropagation()
        paint(idx + 1)
        start()
      }, true)
    }
    ribbon.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); paint(idx - 1); start() }
      else if (e.key === 'ArrowRight') { e.preventDefault(); paint(idx + 1); start() }
    })
    let touchX = null
    ribbon.addEventListener('touchstart', (e) => { touchX = e.touches && e.touches[0] ? e.touches[0].clientX : null }, { passive: true })
    ribbon.addEventListener('touchend', (e) => {
      if (touchX == null) return
      const dx = (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : touchX) - touchX
      touchX = null
      if (Math.abs(dx) >= 36) { paint(idx + (dx < 0 ? 1 : -1)); start() }
    }, { passive: true })
    ribbon.addEventListener('mouseenter', stop)
    ribbon.addEventListener('mouseleave', start)
    ribbon.addEventListener('focusin', stop)
    ribbon.addEventListener('focusout', start)
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()))

    return { render, rerender: () => { if (lastData) render(lastData) } }
  }

  /* 2. Local Non-Sticky Rotating Notice Bar (Magpie-local only, from MAGPIE_RELEASES) */
  function mountLocalNotice(mdc) {
    const host = document.getElementById('magpieNoticeBar')
    if (!host) return null
    try { if (sessionStorage.getItem('magpie:notice:closed') === '1') { host.hidden = true; return null } } catch (_) {}

    let timer = 0
    let idx = 0
    let items = []
    const stop = () => { if (timer) { clearInterval(timer); timer = 0 } }

    const buildItems = () => {
      const zh = isZh()
      const rel = window.MAGPIE_RELEASES || {}
      const ver = rel.version || '0.5.1'
      const list = []
      const roadmap = Array.isArray(rel.roadmap) ? rel.roadmap : []
      for (let b = 0; b < roadmap.length && list.length < 5; b++) {
        const block = roadmap[b]
        const blockItems = block && Array.isArray(block.items) ? block.items : []
        for (let j = 0; j < blockItems.length && list.length < 5; j++) {
          const text = zh ? blockItems[j].zh : blockItems[j].en
          if (text) {
            list.push({
              tag: list.length === 0 ? ('v' + ver) : (zh ? (block.titleZh || '路线图') : (block.titleEn || 'ROADMAP')),
              text,
              href: list.length === 0 ? '#changelog' : '#roadmap',
            })
          }
        }
      }
      if (!list.length) {
        list.push({
          tag: 'v' + ver,
          text: zh ? ('Magpie Plugin Pack v' + ver + ' 已发布：27 网页通道 + 桌面 HUD 与 10 项 MCP 工具。') : ('Magpie Plugin Pack v' + ver + ' shipped: 27 AI channels + Desktop HUD & 10 MCP tools.'),
          href: '#changelog',
        })
      }
      list.push({
        tag: zh ? '双轨协议' : 'LICENSE',
        text: zh
          ? 'Community License v2.0：全部构建制品免费用于个人与企业商用，源码商用需单独授权。'
          : 'Community License v2.0: artifacts free for any use; commercial source use requires a paid license.',
        href: '#community',
      })
      return list
    }

    const paint = () => {
      if (!items.length || host.hidden) return
      if (idx < 0 || idx >= items.length) idx = 0
      const zh = isZh()
      const win = computeDots(mdc, idx, items.length)
      const dotsHtml = items.length > 1
        ? ('<div class="ln-dots" role="tablist">' +
            win.indices.map((dotIdx, pos) => {
              const isEdge = (pos === 0 && win.hasPrevWindow) || (pos === win.indices.length - 1 && win.hasNextWindow)
              return '<button type="button" class="ln-dot' + (dotIdx === idx ? ' is-active' : '') + (isEdge ? ' is-edge' : '') +
                '" data-ln-dot="' + dotIdx + '" role="tab" aria-selected="' + String(dotIdx === idx) + '" aria-label="' + esc(items[dotIdx].tag) + '"></button>'
            }).join('') +
          '</div>')
        : ''

      host.innerHTML =
        '<div class="container ln-inner">' +
          '<div class="ln-side">' +
            '<span class="ln-pill mono">' + (zh ? '站内公告' : 'NOTICE') + '</span>' +
            (items.length > 1 ? '<button type="button" class="ln-ctrl" data-ln-prev aria-label="' + (zh ? '上一条公告' : 'Previous notice') + '">&#8249;</button>' : '') +
          '</div>' +
          '<div class="ln-viewport" role="status" aria-live="polite">' +
            items.map((it, k) =>
              '<a class="ln-slide' + (k === idx ? ' is-active' : '') + '" aria-hidden="' + String(k !== idx) + '"' + (k === idx ? '' : ' tabindex="-1"') + ' href="' + esc(it.href) + '">' +
                '<span class="ln-tag mono">[' + esc(it.tag) + ']</span>' +
                '<span class="ln-text">' + esc(it.text) + '</span>' +
              '</a>'
            ).join('') +
          '</div>' +
          '<div class="ln-side">' +
            dotsHtml +
            (items.length > 1 ? '<button type="button" class="ln-ctrl" data-ln-next aria-label="' + (zh ? '下一条公告' : 'Next notice') + '">&#8250;</button>' : '') +
            '<button type="button" class="ln-ctrl" data-ln-close aria-label="' + (zh ? '收起公告' : 'Dismiss notice') + '">×</button>' +
          '</div>' +
        '</div>'

      const pBtn = host.querySelector('[data-ln-prev]')
      const nBtn = host.querySelector('[data-ln-next]')
      const cBtn = host.querySelector('[data-ln-close]')
      if (pBtn) pBtn.addEventListener('click', () => step(-1))
      if (nBtn) nBtn.addEventListener('click', () => step(1))
      if (cBtn) cBtn.addEventListener('click', () => {
        stop()
        host.hidden = true
        try { sessionStorage.setItem('magpie:notice:closed', '1') } catch (_) {}
      })
      host.querySelectorAll('[data-ln-dot]').forEach((dot) => {
        dot.addEventListener('click', () => {
          const next = Number(dot.getAttribute('data-ln-dot'))
          if (Number.isFinite(next)) { idx = next; paint(); start() }
        })
      })
    }

    const start = () => {
      stop()
      if (items.length > 1 && !host.hidden && !document.hidden) {
        timer = window.setInterval(() => { idx = (idx + 1) % items.length; paint() }, NOTICE_INTERVAL_MS)
      }
    }
    const step = (d) => {
      if (items.length < 2) return
      idx = (idx + d + items.length) % items.length
      paint()
      start()
    }
    const render = () => {
      stop()
      items = buildItems()
      idx = 0
      paint()
      start()
    }

    host.addEventListener('pointerenter', stop)
    host.addEventListener('pointerleave', start)
    host.addEventListener('focusin', stop)
    host.addEventListener('focusout', start)
    host.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1) }
    })
    let touchX = null
    host.addEventListener('touchstart', (e) => { touchX = e.touches && e.touches[0] ? e.touches[0].clientX : null }, { passive: true })
    host.addEventListener('touchend', (e) => {
      if (touchX == null) return
      const dx = (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : touchX) - touchX
      touchX = null
      if (Math.abs(dx) >= 36) step(dx < 0 ? 1 : -1)
    }, { passive: true })
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()))

    render()
    return { rerender: render }
  }

  /* 3. Sync extra commercial sponsors into #sponsor section */
  function syncSponsorSection(mdc, payload) {
    const extraHost = document.getElementById('magpieExtraSponsors')
    if (!payload) return
    const list = mdc.getCommercialSponsors(payload)
    const primaryOpenDesign = list.find((s) => /opendesign/i.test(String(s.id || s.name || '')))
    if (primaryOpenDesign && primaryOpenDesign.url) {
      const staticLink = document.querySelector('#sponsor .sponsor-card a[rel*="sponsored"]')
      if (staticLink) staticLink.setAttribute('href', primaryOpenDesign.url)
    }
    if (!extraHost) return
    const extras = list.filter((s) => !/opendesign/i.test(String(s.id || s.name || '')))
    if (!extras.length) { extraHost.innerHTML = ''; return }
    const zh = isZh()
    extraHost.innerHTML = extras.map((s) =>
      '<article class="panel sponsor-card" style="margin-top:16px">' +
        '<div class="panel-head">' +
          '<span class="panel-code mono">' + esc(zh ? (s.badge || '赞助商') : (s.badgeEn || 'SPONSOR')) + '</span>' +
          '<h3>' + esc(zh ? s.name : (s.nameEn || s.name)) + '</h3>' +
        '</div>' +
        '<p class="sponsor-product-lead">' + esc(zh ? (s.tagline || s.bannerText || '') : (s.taglineEn || s.bannerTextEn || s.tagline || '')) + '</p>' +
        '<div class="sponsor-card-actions">' +
          '<a class="btn btn-primary" href="' + esc(s.url) + '" target="_blank" rel="sponsored noopener noreferrer">' +
            '<span>' + esc(zh ? (s.ctaLabel || '立即体验') : (s.ctaLabelEn || 'Try Now')) + '</span><span class="btn-arrow" aria-hidden="true">↗</span>' +
          '</a>' +
        '</div>' +
      '</article>'
    ).join('')
  }

  /* 4. Resilient 3 Community QRs (WeChat Group, Knowledge Planet, WeChat Official Account) */
  function renderCommunityQr(mdc, payload) {
    const qr = mdc.resolveCommunityQrUrls(payload, {
      localWechatQr: './assets/wechat-group-qr.webp',
      localZsxqQr: './assets/knowledge-planet-poster.webp',
      localWechatPublicQr: './assets/wechat-public-qr.jpg',
    })
    document.querySelectorAll('img[data-mpk-qr="zsxq"]').forEach((img) => {
      mdc.bindResilientImg(img, qr.zsxq)
      img.addEventListener('load', () => {
        if (img.currentSrc || img.src) img.setAttribute('data-zoom-src', img.currentSrc || img.src)
      })
    })
    document.querySelectorAll('img[src*="wechat-mp.png"]').forEach((img) => {
      mdc.bindResilientImg(img, qr.wechatPublic.concat(['./assets/wechat-mp.png']))
      img.addEventListener('load', () => {
        if (img.currentSrc || img.src) img.setAttribute('data-zoom-src', img.currentSrc || img.src)
      })
    })

    const host = document.getElementById('magpieCommunityQr')
    if (!host) return
    const zh = isZh()
    host.innerHTML =
      '<div class="mp-qr-grid">' +
        '<div class="mp-qr-card">' +
          '<span class="mp-qr-frame"><img id="magpieFedWxQr" alt="' + (zh ? '微信技术交流群二维码' : 'WeChat Tech Group QR') + '" decoding="async" /></span>' +
          '<div><strong>' + (zh ? '微信技术交流群' : 'WeChat Tech Group') + '</strong><small>' + (zh ? '本地 0ms 秒显 + 主站热更新 · 断网自动回退本地备份' : 'Instant local render + live master upgrade') + '</small></div>' +
        '</div>' +
        '<div class="mp-qr-card">' +
          '<span class="mp-qr-frame"><img id="magpieFedZsxqQr" alt="' + (zh ? '知识星球二维码' : 'Knowledge Planet QR') + '" decoding="async" /></span>' +
          '<div><strong>' + (zh ? '知识星球 · 枫琳 Agent 社群' : 'Knowledge Planet · Fenglin') + '</strong><small>' + (zh ? '夏韵鸿峰 · 27 通道插件与桌面 HUD 实战交流' : '27-channel plugin & desktop HUD discussions') + '</small></div>' +
        '</div>' +
        '<div class="mp-qr-card">' +
          '<span class="mp-qr-frame"><img id="magpieFedPubQr" alt="' + (zh ? '微信公众号二维码' : 'WeChat Official Account QR') + '" decoding="async" /></span>' +
          '<div><strong>' + (zh ? '微信公众号 · 鸿枫技术栈' : 'WeChat Official · Hongfeng') + '</strong><small>' + (zh ? '主站统一同步 · 通道协议更新与工程深度文章' : 'Synced live with master · channel updates & articles') + '</small></div>' +
        '</div>' +
      '</div>'
    mdc.bindResilientImg(document.getElementById('magpieFedWxQr'), qr.wechat)
    mdc.bindResilientImg(document.getElementById('magpieFedZsxqQr'), qr.zsxq)
    mdc.bindResilientImg(document.getElementById('magpieFedPubQr'), qr.wechatPublic)
  }

  /* 5. Native Engineering-Manual Works Matrix (Section 15) */
  function createWorksRenderer(mdc) {
    const host = document.getElementById('worksMatrix')
    let group = 'all'
    let items = []
    const paint = () => {
      if (!host || !items.length) return
      const zh = isZh()
      const groups = [
        { id: 'all', label: zh ? '全部作品' : 'All' },
        { id: 'flagship', label: zh ? '旗舰作品' : 'Flagship' },
        { id: 'opensource', label: zh ? '开源生态' : 'Open Source' },
        { id: 'online', label: zh ? '在线应用' : 'Online Apps' },
      ]
      const filtered = group === 'all' ? items : items.filter((w) => w.group === group)
      host.innerHTML =
        '<div class="container">' +
          '<div class="sec-head">' +
            '<div>' +
              '<p class="sec-kicker mono">15 / WORKS MATRIX · SCALE OS SSOT</p>' +
              '<h2 class="sec-title" id="magpieWorksTitle"><span class="hash" aria-hidden="true">§</span> ' + (zh ? '鸿枫作品矩阵' : 'Hongmaple Works Matrix') + '</h2>' +
              '<p class="sec-desc">' + (zh ? '数据源实时同步自主站 SCALE OS · 涵盖工作流、记忆 OS、插件套装与在线 AI 应用。' : 'Synced live from SCALE OS master SSOT — workflows, memory OS, plugin packs & AI apps.') + '</p>' +
            '</div>' +
            '<a class="btn btn-secondary btn-sm" href="' + MASTER_ORIGIN + '/works" target="_blank" rel="noopener noreferrer">' + (zh ? '主站完整矩阵 ↗' : 'Master Works ↗') + '</a>' +
          '</div>' +
          '<div class="mp-fed-tabs">' +
            groups.map((g) => {
              const c = g.id === 'all' ? items.length : items.filter((w) => w.group === g.id).length
              return '<button type="button" class="mp-fed-tab mono' + (g.id === group ? ' is-active' : '') + '" data-mp-group="' + g.id + '">' + esc(g.label) + ' (' + c + ')</button>'
            }).join('') +
          '</div>' +
          '<div class="mp-fed-grid">' +
            filtered.map((w) => {
              const isSelf = mdc.isCurrentWork(w, 'magpie-plugin-pack')
              const shot = w.screenshotUrl || (w.screenshot && w.screenshot.charAt(0) === '/' ? MASTER_ORIGIN + w.screenshot : '')
              return '<article class="panel mp-fed-card' + (isSelf ? ' is-current' : '') + '">' +
                (shot ? '<div class="mp-fed-shot"><img src="' + esc(shot) + '" alt="' + esc(w.screenshotAlt || w.name) + '" loading="lazy" decoding="async" onerror="this.parentElement.style.display=\'none\'"></div>' : '') +
                '<div class="mp-fed-top">' +
                  '<span class="mp-fed-badge mono' + (isSelf ? ' is-accent' : '') + '">' + esc(isSelf ? (zh ? '当前站点' : 'CURRENT SITE') : (w.badge || w.group || '')) + '</span>' +
                  (w.githubUrl ? '<a class="mono mp-fed-host" href="' + esc(w.githubUrl) + '" target="_blank" rel="noopener noreferrer">GitHub ↗</a>' : '') +
                '</div>' +
                '<h3>' + esc(w.name) + '</h3>' +
                '<p>' + esc(w.tagline || w.category || '') + '</p>' +
                '<div class="mp-fed-foot">' +
                  (isSelf
                    ? '<span class="btn btn-secondary btn-sm">' + (zh ? '当前所在站点' : 'Current Site') + '</span>'
                    : '<a class="btn btn-primary btn-sm" href="' + esc(w.siteUrl) + '" target="_blank" rel="noopener noreferrer">' + (zh ? '访问官网 ↗' : 'Visit Site ↗') + '</a>') +
                  (w.githubUrl ? '<a class="btn btn-secondary btn-sm" href="' + esc(w.githubUrl) + '" target="_blank" rel="noopener noreferrer">' + (zh ? '源码' : 'Source') + '</a>' : '') +
                '</div>' +
              '</article>'
            }).join('') +
          '</div>' +
        '</div>'
      host.querySelectorAll('[data-mp-group]').forEach((btn) => {
        btn.addEventListener('click', () => { group = btn.getAttribute('data-mp-group') || 'all'; paint() })
      })
    }
    return {
      update: (payload) => {
        if (payload && Array.isArray(payload.works) && payload.works.length) { items = payload.works; paint() }
      },
      rerender: paint,
    }
  }

  /* 6. Native Engineering-Manual Friend Links (Section 16) */
  function createFriendsRenderer(mdc) {
    const host = document.getElementById('friends')
    let list = []
    const paint = () => {
      if (!host || !list.length) return
      const zh = isZh()
      host.innerHTML =
        '<div class="container">' +
          '<div class="sec-head">' +
            '<div>' +
              '<p class="sec-kicker mono">16 / FRIEND LINKS · SCALE OS SSOT</p>' +
              '<h2 class="sec-title" id="magpieFriendsTitle"><span class="hash" aria-hidden="true">§</span> ' + (zh ? '友情链接' : 'Friend Links') + '</h2>' +
              '<p class="sec-desc">' + (zh ? '数据源实时同步自主站 SCALE OS · 同系作品与开源生态伙伴。' : 'Synced live from SCALE OS — sister projects & open-source ecosystem partners.') + '</p>' +
            '</div>' +
            '<a class="btn btn-secondary btn-sm" href="' + MASTER_ORIGIN + '/friends" target="_blank" rel="noopener noreferrer">' + (zh ? '申请友链 / 主站 ↗' : 'Master Friends ↗') + '</a>' +
          '</div>' +
          '<div class="mp-fed-grid">' +
            list.map((f) =>
              '<article class="panel mp-fed-card">' +
                '<div class="mp-fed-top">' +
                  '<span class="mp-fed-badge mono">' + esc(zh ? (f.badge || '友情链接') : (f.badgeEn || f.badge || 'Friend')) + '</span>' +
                  '<span class="mono mp-fed-host">' + esc(f.displayUrl || '') + '</span>' +
                '</div>' +
                '<h3><a href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer">' + esc(f.name) + ' ↗</a></h3>' +
                '<p>' + esc(zh ? (f.tagline || '') : (f.taglineEn || f.tagline || '')) + '</p>' +
                '<div class="mp-fed-foot">' +
                  '<a class="btn btn-secondary btn-sm" href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer">' + (zh ? '直达站点 ↗' : 'Visit ↗') + '</a>' +
                  (f.pluginUrl ? '<a class="btn btn-secondary btn-sm" href="' + esc(f.pluginUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(f.pluginLabel || (zh ? '配套插件' : 'Plugin')) + ' ↗</a>' : '') +
                '</div>' +
              '</article>'
            ).join('') +
          '</div>' +
        '</div>'
    }
    return {
      update: (payload) => {
        if (!payload) return
        list = mdc.filterFriendsForSubsite(payload, 'magpie-plugin-pack')
        paint()
      },
      rerender: paint,
    }
  }

  function boot() {
    const mdc = window.MapleDataClient
    const noticeApi = mountLocalNotice(mdc)
    if (!mdc) return

    const ribbonApi = createRibbonController(mdc)
    const worksApi = createWorksRenderer(mdc)
    const friendsApi = createFriendsRenderer(mdc)
    let latestSponsors = null

    const applySponsors = (res) => {
      if (!res || !res.data) return
      latestSponsors = res.data
      if (ribbonApi) ribbonApi.render(res.data)
      syncSponsorSection(mdc, res.data)
      renderCommunityQr(mdc, res.data)
    }
    const fbS = mdc.getFallback('sponsors')
    if (fbS) applySponsors({ data: fbS })
    mdc.loadSponsors(applySponsors).then((r) => { if (r && r.source !== 'fallback') applySponsors(r) })

    const fbW = mdc.getFallback('works')
    if (fbW) worksApi.update(fbW)
    mdc.loadWorks((r) => { if (r && r.data) worksApi.update(r.data) })
      .then((r) => { if (r && r.source !== 'fallback' && r.data) worksApi.update(r.data) })

    const fbF = mdc.getFallback('friends')
    if (fbF) friendsApi.update(fbF)
    mdc.loadFriends((r) => { if (r && r.data) friendsApi.update(r.data) })
      .then((r) => { if (r && r.source !== 'fallback' && r.data) friendsApi.update(r.data) })

    const langBtn = document.getElementById('langToggle')
    if (langBtn) {
      langBtn.addEventListener('click', () => {
        setTimeout(() => {
          if (noticeApi) noticeApi.rerender()
          if (ribbonApi) ribbonApi.rerender()
          if (latestSponsors) {
            syncSponsorSection(mdc, latestSponsors)
            renderCommunityQr(mdc, latestSponsors)
          }
          worksApi.rerender()
          friendsApi.rerender()
        }, 0)
      })
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
