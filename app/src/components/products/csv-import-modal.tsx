"use client";

import React, { useState } from "react";
import { Upload, X, AlertTriangle, CheckCircle2, FileSpreadsheet } from "lucide-react";
import { PLATFORM_META, type PlatformId } from "@/lib/config";

interface PreviewResponse {
  headers: string[];
  totalRows: number;
  validRows: Array<{
    lineNumber: number;
    externalProductId: string;
    skuId: string;
    title: string;
    variantName: string;
    listPriceSatang: number | null;
    commissionBps: number | null;
    stock: number | null;
    canAttach: string;
  }>;
  duplicateRows: Array<{
    lineNumber: number;
    externalProductId: string;
    skuId: string;
    reasonTh: string;
  }>;
  issues: Array<{
    lineNumber: number;
    severity: "error" | "warning" | "duplicate";
    field: string;
    messageTh: string;
  }>;
  sourceLabelTh?: string;
}

export function CsvImportModal({
  platform,
  open,
  onClose,
  onCommitted,
}: {
  platform: PlatformId;
  open: boolean;
  onClose: () => void;
  onCommitted: () => void;
}) {
  const [rawCsv, setRawCsv] = useState("");
  const [filename, setFilename] = useState("");
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [rightsAttested, setRightsAttested] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const text = await file.text();
    setRawCsv(text);
    setPreview(null);
    setMessage(null);
  };

  const runPreview = async () => {
    if (!rawCsv.trim()) {
      setMessage({ type: "error", text: "กรุณาเลือกไฟล์ CSV หรือวางเนื้อหา CSV ก่อนตรวจสอบ" });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch("/api/imports/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, rawCsv }),
      });
      const data = (await res.json()) as PreviewResponse & { messageTh?: string };
      if (!res.ok) {
        setMessage({ type: "error", text: data.messageTh || "ไม่สามารถตรวจสอบไฟล์ได้" });
        return;
      }
      setPreview(data);
    } catch {
      setMessage({ type: "error", text: "เกิดข้อผิดพลาดระหว่างตรวจสอบไฟล์ CSV" });
    } finally {
      setLoading(false);
    }
  };

  const runCommit = async () => {
    if (!rightsAttested) {
      setMessage({ type: "error", text: "กรุณาติ๊กยืนยันสิทธิ์การใช้งานไฟล์ข้อมูลนี้ก่อนบันทึก" });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch("/api/imports/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, rawCsv, rightsAttested: true }),
      });
      const data = (await res.json()) as { messageTh?: string };
      if (!res.ok) {
        setMessage({ type: "error", text: data.messageTh || "นำเข้าไม่สำเร็จ" });
        return;
      }
      setMessage({ type: "success", text: data.messageTh || "นำเข้าข้อมูลสำเร็จ" });
      onCommitted();
    } catch {
      setMessage({ type: "error", text: "เกิดข้อผิดพลาดระหว่างบันทึกข้อมูล" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="นำเข้าไฟล์ CSV สินค้า"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-[var(--pk-border)] bg-[var(--pk-surface)] p-5 shadow-lg">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--pk-border)] pb-3">
          <div>
            <h2 className="text-base font-bold text-[var(--pk-text)] flex items-center gap-2">
              <FileSpreadsheet className="size-5 text-[var(--pk-accent)]" />
              นำเข้าสินค้าจาก CSV ({PLATFORM_META[platform].label})
            </h2>
            <p className="mt-0.5 text-xs text-[var(--pk-text-muted)]">
              คงรหัสสินค้า 19 หลักเป็นข้อความเสมอ แยกค่าว่างออกจาก 0 ตรวจซ้ำและตรวจแพลตฟอร์มก่อนบันทึก และติดป้าย &quot;ไฟล์ของฉัน&quot; ตลอด
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างนำเข้า"
            className="rounded-lg p-1.5 text-[var(--pk-text-muted)] hover:bg-[var(--pk-surface-subtle)] cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 rounded-lg border border-dashed border-[var(--pk-border-input)] bg-[var(--pk-surface-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--pk-text)] cursor-pointer hover:border-[var(--pk-accent)]">
              <Upload className="size-4 text-[var(--pk-accent)]" />
              {filename ? `ไฟล์: ${filename}` : "เลือกไฟล์ .csv (UTF-8 / BOM)"}
              <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="sr-only" />
            </label>
            <button
              type="button"
              onClick={runPreview}
              disabled={loading || !rawCsv.trim()}
              className="rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-3.5 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
            >
              {loading ? "กำลังตรวจสอบ..." : "1. ตรวจสอบคอลัมน์และรายการซ้ำ"}
            </button>
          </div>

          <div>
            <label htmlFor="csv-textarea" className="block text-xs font-medium text-[var(--pk-text-secondary)] mb-1">
              หรือวางข้อความ CSV ที่นี่ (ต้องตรงกับแพลตฟอร์ม {platform} เท่านั้น)
            </label>
            <textarea
              id="csv-textarea"
              rows={5}
              value={rawCsv}
              onChange={(e) => {
                setRawCsv(e.target.value);
                setPreview(null);
              }}
              placeholder="source,platform,market,product_id,shop_id,shop_name,title,category,sku_id,variant,currency,list_price_thb,eligible_base_thb,commission_pct,cap_policy,cap_thb,stock,can_attach,demo_shot_idea"
              className="w-full rounded-lg border border-[var(--pk-border-input)] bg-[var(--pk-surface)] p-2.5 font-mono text-xs text-[var(--pk-text)]"
            />
          </div>

          {message && (
            <div
              role="alert"
              className={`rounded-lg px-3 py-2 text-xs font-medium flex items-center gap-2 ${
                message.type === "error"
                  ? "bg-[var(--pk-danger-soft)] text-[var(--pk-danger)]"
                  : "bg-[var(--pk-success-soft)] text-[var(--pk-success)]"
              }`}
            >
              {message.type === "error" ? (
                <AlertTriangle className="size-4 shrink-0" />
              ) : (
                <CheckCircle2 className="size-4 shrink-0" />
              )}
              <span>{message.text}</span>
            </div>
          )}

          {preview && (
            <div className="space-y-3 rounded-lg border border-[var(--pk-border)] bg-[var(--pk-surface-subtle)]/50 p-3.5">
              <div className="flex flex-wrap gap-3 text-xs">
                <span className="font-semibold text-[var(--pk-text)]">ทั้งหมด: {preview.totalRows} แถว</span>
                <span className="font-semibold text-[var(--pk-success)]">พร้อมนำเข้า: {preview.validRows.length} แถว</span>
                <span className="font-semibold text-[var(--pk-warning)]">รายการซ้ำ: {preview.duplicateRows.length} แถว</span>
                <span className="font-semibold text-[var(--pk-danger)]">
                  ข้อผิดพลาด: {preview.issues.filter((i) => i.severity === "error").length} แถว
                </span>
              </div>

              {preview.issues.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)] p-2 text-xs space-y-1">
                  {preview.issues.slice(0, 20).map((iss, idx) => (
                    <div
                      key={idx}
                      className={
                        iss.severity === "error"
                          ? "text-[var(--pk-danger)]"
                          : "text-[var(--pk-warning)]"
                      }
                    >
                      บรรทัด {iss.lineNumber} [{iss.field}]: {iss.messageTh}
                    </div>
                  ))}
                </div>
              )}

              {preview.validRows.length > 0 && (
                <div className="overflow-x-auto rounded-md border border-[var(--pk-border)] bg-[var(--pk-surface)]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[var(--pk-surface-subtle)] text-[var(--pk-text-secondary)]">
                      <tr>
                        <th className="px-2 py-1.5">Product ID (String)</th>
                        <th className="px-2 py-1.5">SKU</th>
                        <th className="px-2 py-1.5">สินค้า</th>
                        <th className="px-2 py-1.5">ราคา</th>
                        <th className="px-2 py-1.5">คอมฯ</th>
                        <th className="px-2 py-1.5">สต๊อก</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.validRows.slice(0, 6).map((r) => (
                        <tr key={`${r.externalProductId}-${r.skuId}`} className="border-t border-[var(--pk-border)]">
                          <td className="px-2 py-1.5 font-mono">{r.externalProductId}</td>
                          <td className="px-2 py-1.5 font-mono">{r.skuId}</td>
                          <td className="px-2 py-1.5">{r.title} ({r.variantName})</td>
                          <td className="px-2 py-1.5 tabular-nums">
                            {r.listPriceSatang !== null ? `฿${(r.listPriceSatang / 100).toFixed(0)}` : "—"}
                          </td>
                          <td className="px-2 py-1.5 tabular-nums">
                            {r.commissionBps !== null ? `${r.commissionBps / 100}%` : "—"}
                          </td>
                          <td className="px-2 py-1.5 tabular-nums">
                            {r.stock !== null ? r.stock : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <label className="flex items-start gap-2 text-xs text-[var(--pk-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={rightsAttested}
                  onChange={(e) => setRightsAttested(e.target.checked)}
                  className="mt-0.5 size-4 accent-[var(--pk-accent)]"
                />
                <span>
                  ยืนยันว่าข้อมูลนี้เป็นฟีดที่มีสิทธิ์ใช้งานหรือไฟล์ที่ฉันจัดทำขึ้นเอง ไม่ใช่ข้อมูลที่ดูดหรือส่งออกจากบริการที่ไม่อนุญาต
                </span>
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--pk-border)] px-3.5 py-2 text-xs font-semibold text-[var(--pk-text-secondary)] cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={runCommit}
                  disabled={loading || preview.validRows.length === 0 || !rightsAttested}
                  className="rounded-lg bg-[var(--pk-accent)] hover:bg-[var(--pk-accent-hover)] px-4 py-2 text-xs font-semibold text-[var(--pk-on-accent)] cursor-pointer disabled:opacity-50"
                >
                  2. ยืนยันนำเข้า {preview.validRows.length} แถว (MANUAL_IMPORT)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
