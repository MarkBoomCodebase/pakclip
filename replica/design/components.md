# PakClip Component Specifications

1. **AppShell & TopNav** (`60px` desktop, sticky bottom bar `>=44px` mobile):
   - Always displays brand (`ปักคลิป`), PlatformSwitcher (`TikTok Shop` / `Shopee`), AccountSwitcher (current workspace + platform account + mode badge `DEMO` / `MANUAL` / `SANDBOX` / `LIVE`), global nav links, and Light/Dark/System theme toggle.
   - Switching platform cancels in-flight AbortController requests, resets cache keys, and never mixes items across platforms.

2. **SourceBadge & DataScopeBanner**:
   - Variants: `DEMO` (ข้อมูลจำลอง), `MANUAL_IMPORT` (ไฟล์ของฉัน), `SANDBOX` (ทดสอบ Sandbox), `LIVE` (ข้อมูลบัญชีจริง).
   - Never displays Demo or Manual data without an explicit visible label.

3. **FilterPanel (Desktop collapsible 256px / Mobile Bottom Sheet)**:
   - 3-tier category filter, price range (THB), commission % & THB/unit, stock availability, attachable status, free sample, date window (1/7/30d), active filter chips, Clear All, and Saved Filters.

4. **ProductTable & ProductCardList (Virtualized TanStack Table)**:
   - Supports 10,000+ rows via `@tanstack/react-virtual` (renders only visible rows in DOM).
   - Pinned thumbnail + title column, column visibility picker, compact/comfortable density toggle, multi-select for batch save or compare (2–4 items within same platform & scope), single-click "สร้างบรีฟ" action (2-click goal from table to ready brief).
   - Missing data always renders `—` with tooltip/reason, never coerced to `0`.

5. **MoneyRange & CommissionCalculator**:
   - Tabular numerals (`font-variant-numeric: tabular-nums`), explicit `฿` / `บาท`, single-rate formula with coupon base, cap policy (`none` / `capped` / `unknown`), fixed cost, variable cost per order, break-even orders (`Math.ceil`), and explicit non-viable / insufficient-data states.

6. **CapabilityGate**:
   - Enforces granular `platform × market × app × role × account` permissions (`catalog_search`, `showcase_read`, `media_upload`, `product_attach`, `video_publish`, `status_read`, `performance_read`, `ai_assist`, `export_pack`).
   - Renders clear Thai explanation and actionable next button (`เชื่อมบัญชี` / `ขอสิทธิ์เพิ่ม` / `ส่งไปลงเอง`).

7. **EvidenceList & ShotEditor (AI Content Studio)**:
   - Left panel: verified facts with evidence IDs, unverified hypotheses ("ต้องลองถ่ายเอง"), prohibited claims.
   - Center panel: 3 Thai storytelling angles, lockable shots, shot-level rewrite, duration continuity validation, autosave, version history + diff + rollback, teleprompter mode.
   - Right panel: 9:16 mobile safe-zone preview (caption & product anchor overlay), actual video uploader (drag-and-drop, progress, cancel/resume, codec/aspect/duration inspection, cover frame picker, SRT/VTT timing).

8. **PublishReview & DualStatusTracker**:
   - Separate status tracks for Publication (`LOCAL_DRAFT`, `UPLOADING`, `PROCESSING`, `NEEDS_REVIEW`, `READY`, `SUBMITTING`, `UNKNOWN`, `PUBLISHED`, `FAILED`, `MANUAL_HANDOFF`) and Cart Verification (`UNVERIFIED`, `VERIFIED`, `MISMATCH`, `REJECTED`).
   - Re-verifies source price/stock/SKU before confirm; invalidates prior approval if any field changes; idempotent submission with manual handoff package export.
