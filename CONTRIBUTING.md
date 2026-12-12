# Contributing to Magpie Plugin Pack

<p align="center">
  <strong>English</strong> · <a href="./CONTRIBUTING.zh-CN.md">简体中文</a> · <a href="./.github/README.md">README (EN)</a>
</p>

Thank you for your interest in **Magpie Plugin Pack** (`magpie-nest` & `magpie-hud`)! Bug fixes, protocol drift updates, new channel adapters, documentation/translation improvements, and desktop HUD enhancements are all warmly welcome via GitHub Issues and Pull Requests.

---

## 1. Prerequisites & Local Setup

- **Node.js `>= 22`** (uses built-in `node:test`, native `fetch`, and ESM)
- **Git**
- *(Optional, for Windows native HUD shell builds)* Rust toolchain (`cargo`) or Go toolchain (`go`)

```bash
# 1. Fork the repository and clone locally
git clone https://github.com/<your-username>/magpie-plugin-pack.git
cd magpie-plugin-pack

# 2. Install workspace dependencies (fzstd for magpie-hud; magpie-nest is zero-dependency)
npm install

# 3. Run the cross-platform test suite for both plugins
npm test
```

To test your local checkout directly inside `magpie`:

```powershell
# Windows (adds both plugins/magpie-nest and plugins/magpie-hud)
.\install.ps1

# Or add one plugin individually
magpie plugin add "<path-to-repo>/plugins/magpie-nest"
magpie plugin add "<path-to-repo>/plugins/magpie-hud"
```

```bash
# macOS / Linux
./install.sh
```

## 2. Engineering Guidelines

1. **Entry Module Purity**: The host executes every exported function from a plugin entry module (`index.mjs`). Keep helper functions under `lib/`.
   - `plugins/magpie-nest/index.mjs` exports **only** the channel plugin functions (verified by `test/pack-install.test.mjs`).
   - `plugins/magpie-hud/index.mjs` exports **only** `MagpieHudPlugin` (verified by `test/entry.test.mjs`).
2. **Independent Plugins & Minimal Dependencies**: `magpie-nest` and `magpie-hud` must remain independently installable and publishable. Keep `magpie-nest` zero-dependency and avoid unnecessary runtime dependencies in `magpie-hud`.
3. **Zero-Conflict Namespace**: All `magpie-nest` provider IDs use the `nest-*` prefix with isolated credential slots and zero shared state between channels.
4. **Honesty & Safety Invariants**: Follow the honesty checks in `plugins/magpie-hud/tools/check/honesty.mjs` (never fabricate usage/cost numbers; keep unpriced requests explicit as `unpriced`) and preserve `RiskGuard v2` anti-ban guardrails in `magpie-nest`.
5. **Security & Privacy**: Never commit real cookies, session tokens, OAuth secrets, API keys, local user paths, or personal account transcripts.

## 3. Verification Gate

Run all relevant checks before opening a PR:

```bash
# Full workspace test suite (both plugins)
npm test

# Individual plugin tests & packaging checks
npm --workspace=plugins/magpie-nest test
npm --workspace=plugins/magpie-hud test
npm --workspace=plugins/magpie-hud run check

# Offline channel smoke checks
npm run smoke:nest
```

## 4. Commit Convention & Adding a New Channel

- Follow Conventional Commits (`feat(magpie-nest): ...`, `fix(magpie-hud): ...`, `docs(site): ...`, `test(magpie-nest): ...`).
- When adding a new channel under `plugins/magpie-nest/lib/<id>/`:
  1. Keep all channel protocol code and its own `README.md` inside `lib/<id>/`.
  2. Use a `nest-<id>` provider ID and export the plugin function in `plugins/magpie-nest/index.mjs`.
  3. Update `plugins/magpie-nest/test/pack-install.test.mjs` and add unit/smoke tests.
  4. Document the channel in `.github/README.md`, `.github/README.zh-CN.md`, `README.md`, and `docs/site.js`.

## 5. License Agreement

By submitting a Pull Request, you agree that your contributions will be licensed under the **[Magpie Plugin Pack Community License v2.0](./LICENSE)**.
