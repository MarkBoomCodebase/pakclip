# PAKCLIP (ปักคลิป) — Repository Guide for AI Agents (ChatGPT / Codex / Antigravity)

> **Read First:** For full architecture, feature-to-file lookup, and hard-won bug invariants, read `docs/MODULE-MAP.md`, `docs/USER-GUIDE-FREE-TH.md`, and `pakclip-wiki/index.md`.

## 1. Project Overview
- **App directory:** `app/` (Next.js 16.5.3 App Router, React 19, TypeScript, Tailwind v4, Zod, TanStack Table v8 + Virtual, Vitest, Playwright).
- **Target runtime:** Local Node `>=24` + SQLite (`node:sqlite`, `app/data/pakclip.sqlite`) with dual-driver compatibility for **Cloudflare Workers Free Plan + D1** (`<= 3 MiB` gzipped Worker bundle, zero `node:fs` in runtime routes).
- **LLM Wiki Vault (Obsidian):** `pakclip-wiki/` (`AGENTS.md`, `index.md`, `log.md`, `dashboard.base`, `pakclip-wiki-map.canvas`, `raw/`, `wiki/creator/`, `wiki/engineering/`). Never edit files inside `pakclip-wiki/raw/`.

## 2. Hard Invariants (Do Not Break)
1. **Zero Additional Cost / Offline Free Mode (`APP_CONFIG.freeOfflineMode = true`, `allowLiveExternalPublish = false`)**:
   - Do NOT call Shopee Open API, TikTok Shop API, OpenAI/Gemini API, Cloud OCR, or external scrapers in the Free Mode import/calculate/Studio paths.
   - Keep existing external connector structures/tokens intact in DB (paused in Free Mode).
2. **Local Offline OCR (`tesseract.js@7.0.0`)**:
   - Browser-only (`app/src/lib/browser/ocr-worker.ts`); NEVER import into server routes or Worker bundle.
   - Assets (`app/public/ocr/`) are gitignored and generated via `npm run prepare:ocr`.
   - Tesseract v7 reads `฿` as `B` (`B599`/`B389.35`) — handled in `app/src/lib/domain/ocr-parser.ts`.
3. **Exact Money & SKU Math**:
   - Store currency in integer satang (`fixed_cost_satang`: `0` stays `0`, `500.49` stays `50049`). Never coerce `0` via `|| 500`.
   - Multi-SKU ranges compute each SKU's own `eligible_base * rate` first (`calculateSkuCommissionRange`), never `max(price) * max(rate)`.
   - Variant filters run in ONE same-SKU `EXISTS` subquery (`app/src/server/providers/catalog-query.ts`) using `idx_variants_product (product_pk=?)`.
4. **Database & D1 Compatibility (`0001`–`0004`)**:
   - Use `runInTransaction(db, statements)` (`<= 80` statements/batch on D1, `<= 95` bound params/query, no raw SQL `BEGIN/COMMIT` on D1, no `INSERT OR REPLACE` on `products`/`variants`).
   - Workspace A/B isolation: all private endpoints (`/api/media/[id]`, `/api/products/images/[id]`, `/api/projects/[id]`, `PATCH /api/catalog/products/[id]`) MUST enforce `assertWorkspaceOwnership` (`403` across workspaces).
   - Never commit `app/public/ocr/`, `app/data/`, `*.sqlite*`, `.env.local`, or secrets.

## 3. Essential Commands (from `app/` in Windows PowerShell)
```powershell
cd app
npm ci
npm run prepare:ocr   # Materializes local offline Tesseract worker/WASM/tha+eng into app/public/ocr/
npm run check         # eslint + tsc --noEmit + next build
npm run test:unit     # Vitest unit + backend security integration tests (38/38)
npm run test:e2e      # Playwright E2E T01-T19 incl. offline OCR (15/15)
npm run start         # Local preview on http://127.0.0.1:3000 (SQLite)
```
