import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/session";
import { getDb, nowIso, recordUsage } from "@/server/db/client";
import { stripHtmlAndScripts } from "@/lib/domain/csv-import";
import { randomToken } from "@/server/crypto";
import type { CalculatorScenarioDTO } from "@/server/providers/types";

function parseJsonRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function validateScenarioInputs(inputs: Record<string, unknown>): string[] {
  const errors: string[] = [];

  const nonNegNumericKeys: Array<{ key: string; labelTh: string; max?: number; integerOnly?: boolean; min?: number }> = [
    { key: "fixedCostSatang", labelTh: "ต้นทุนคงที่ (สตางค์)" },
    { key: "fixedCostBaht", labelTh: "ต้นทุนคงที่ (บาท)" },
    { key: "variableCostSatang", labelTh: "ต้นทุนผันแปรต่อออเดอร์ (สตางค์)" },
    { key: "variableCostPerOrderSatang", labelTh: "ต้นทุนผันแปรต่อออเดอร์ (สตางค์)" },
    { key: "variableCostBaht", labelTh: "ต้นทุนผันแปรต่อออเดอร์ (บาท)" },
    { key: "eligibleBaseSatang", labelTh: "ฐานคิดค่าคอมมิชชัน (สตางค์)" },
    { key: "eligibleBaseBaht", labelTh: "ฐานคิดค่าคอมมิชชัน (บาท)" },
    { key: "listPriceSatang", labelTh: "ราคาเต็ม (สตางค์)" },
    { key: "capSatang", labelTh: "เพดานค่าคอมมิชชัน (สตางค์)" },
    { key: "capBaht", labelTh: "เพดานค่าคอมมิชชัน (บาท)" },
    { key: "commissionBps", labelTh: "อัตราค่าคอมมิชชัน (bps)", max: 10_000 },
    { key: "commissionPct", labelTh: "อัตราค่าคอมมิชชัน (%)", max: 100 },
    { key: "targetOrders", labelTh: "จำนวนออเดอร์เป้าหมาย", integerOnly: true },
    { key: "targetProfitSatang", labelTh: "กำไรเป้าหมาย (สตางค์)" },
    { key: "targetProfitBaht", labelTh: "กำไรเป้าหมาย (บาท)" },
    { key: "unitsPerOrder", labelTh: "จำนวนชิ้นต่อออเดอร์", integerOnly: true, min: 1 },
  ];

  for (const rule of nonNegNumericKeys) {
    if (!(rule.key in inputs)) continue;
    const raw = inputs[rule.key];
    if (raw === null || raw === undefined) continue;

    if (typeof raw === "string") {
      if (raw.trim() === "") continue;
      if (/^(?:nan|infinity|\+infinity|-infinity)$/i.test(raw.trim())) {
        errors.push(`${rule.labelTh}ต้องเป็นตัวเลขที่ถูกต้อง (ไม่รองรับ NaN/Infinity)`);
        continue;
      }
    }

    const n = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(n)) {
      errors.push(`${rule.labelTh}ต้องเป็นตัวเลขที่ถูกต้อง (ไม่รองรับ NaN/Infinity)`);
      continue;
    }
    const minVal = rule.min ?? 0;
    if (n < minVal) {
      errors.push(
        minVal === 0 ? `${rule.labelTh}ต้องไม่ติดลบ` : `${rule.labelTh}ต้องมีค่าอย่างน้อย ${minVal}`
      );
      continue;
    }
    if (rule.max !== undefined && n > rule.max) {
      errors.push(`${rule.labelTh}ต้องไม่เกิน ${rule.max}`);
      continue;
    }
    if (rule.integerOnly && !Number.isInteger(n)) {
      errors.push(`${rule.labelTh}ต้องเป็นจำนวนเต็ม`);
    }
  }

  return errors;
}

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const productPk = searchParams.get("productPk")?.trim();
  const variantPk = searchParams.get("variantPk")?.trim();
  const accountId = searchParams.get("accountId")?.trim();

  const where: string[] = ["workspace_id = ?"];
  const args: unknown[] = [auth.session.workspaceId];

  if (productPk) {
    where.push("product_pk = ?");
    args.push(productPk);
  }
  if (variantPk) {
    where.push("(variant_pk = ? OR variant_pk IS NULL)");
    args.push(variantPk);
  }
  if (accountId && accountId !== "all") {
    where.push("account_id = ?");
    args.push(accountId);
  }

  const db = await getDb();
  const rows = await db.all<Record<string, unknown>>(
    `SELECT id, workspace_id, account_id, product_pk, variant_pk, name,
            inputs_json, assumptions_json, version, created_at, updated_at
     FROM calculator_scenarios
     WHERE ${where.join(" AND ")}
     ORDER BY updated_at DESC
     LIMIT 50`,
    ...args
  );

  await recordUsage(auth.session.workspaceId, { rowsRead: Math.max(rows.length, 1) });

  const scenarios: CalculatorScenarioDTO[] = rows.map((r) => ({
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    accountId: String(r.account_id),
    productPk: String(r.product_pk),
    variantPk: r.variant_pk ? String(r.variant_pk) : null,
    name: String(r.name),
    inputs: parseJsonRecord(r.inputs_json),
    assumptions: parseJsonRecord(r.assumptions_json),
    version: Number(r.version ?? 1),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  return NextResponse.json({ ok: true, scenarios });
}

const scenarioSchema = z.object({
  scenarioId: z.string().min(1).max(120).optional(),
  productPk: z.string().min(1).max(200),
  variantPk: z.string().min(1).max(200).nullable().optional(),
  accountId: z.string().min(1).max(120).optional(),
  name: z.string().min(1).max(120),
  inputs: z.record(z.string(), z.unknown()),
  assumptions: z.record(z.string(), z.unknown()).default({}),
});

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "INVALID_JSON", messageTh: "รูปแบบข้อมูลฉากจำลองไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const parsed = scenarioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "VALIDATION_ERROR",
        messageTh: parsed.error.issues[0]?.message || "ข้อมูลฉากจำลองไม่ถูกต้อง",
      },
      { status: 422 }
    );
  }

  const d = parsed.data;
  const inputErrors = validateScenarioInputs(d.inputs);
  if (inputErrors.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "INVALID_SCENARIO_NUMBERS",
        errors: inputErrors,
        messageTh: inputErrors[0],
      },
      { status: 422 }
    );
  }

  const cleanName = stripHtmlAndScripts(d.name).trim();
  if (!cleanName) {
    return NextResponse.json(
      { ok: false, error: "VALIDATION_ERROR", messageTh: "กรุณาตั้งชื่อฉากจำลอง" },
      { status: 422 }
    );
  }

  const db = await getDb();
  const product = await db.get<{ id: string; account_id: string }>(
    `SELECT id, account_id FROM products WHERE id = ? AND workspace_id = ?`,
    d.productPk,
    auth.session.workspaceId
  );
  if (!product) {
    return NextResponse.json(
      { ok: false, error: "PRODUCT_NOT_FOUND", messageTh: "ไม่พบสินค้านี้ใน Workspace ปัจจุบัน" },
      { status: 404 }
    );
  }

  if (d.accountId && d.accountId !== product.account_id) {
    return NextResponse.json(
      {
        ok: false,
        error: "ACCOUNT_MISMATCH",
        messageTh: "บัญชีที่เลือกไม่ตรงกับสินค้าที่บันทึกฉากจำลอง",
      },
      { status: 422 }
    );
  }

  if (d.variantPk) {
    const variant = await db.get<{ id: string }>(
      `SELECT id FROM variants WHERE id = ? AND product_pk = ? AND workspace_id = ?`,
      d.variantPk,
      product.id,
      auth.session.workspaceId
    );
    if (!variant) {
      return NextResponse.json(
        {
          ok: false,
          error: "INVALID_VARIANT",
          messageTh: "รุ่นสินค้า (variantPk) ไม่ตรงกับสินค้าและ Workspace ที่เลือก",
        },
        { status: 422 }
      );
    }
  }

  const ts = nowIso();
  const accountId = product.account_id;

  if (d.scenarioId) {
    const existing = await db.get<{ id: string; version: number; created_at: string }>(
      `SELECT id, version, created_at FROM calculator_scenarios
       WHERE id = ? AND workspace_id = ? AND product_pk = ?`,
      d.scenarioId,
      auth.session.workspaceId,
      product.id
    );
    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบฉากจำลองที่ต้องการอัปเดต" },
        { status: 404 }
      );
    }

    const nextVersion = Number(existing.version ?? 1) + 1;
    await db.run(
      `UPDATE calculator_scenarios
       SET variant_pk = ?, name = ?, inputs_json = ?, assumptions_json = ?,
           version = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`,
      d.variantPk ?? null,
      cleanName,
      JSON.stringify(d.inputs),
      JSON.stringify(d.assumptions),
      nextVersion,
      ts,
      d.scenarioId,
      auth.session.workspaceId
    );
    await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });

    const scenario: CalculatorScenarioDTO = {
      id: d.scenarioId,
      workspaceId: auth.session.workspaceId,
      accountId,
      productPk: product.id,
      variantPk: d.variantPk ?? null,
      name: cleanName,
      inputs: d.inputs,
      assumptions: d.assumptions,
      version: nextVersion,
      createdAt: existing.created_at,
      updatedAt: ts,
    };
    return NextResponse.json({ ok: true, scenario });
  }

  const id = `scen_${randomToken(8)}`;
  await db.run(
    `INSERT INTO calculator_scenarios (
      id, workspace_id, account_id, product_pk, variant_pk, name,
      inputs_json, assumptions_json, version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    id,
    auth.session.workspaceId,
    accountId,
    product.id,
    d.variantPk ?? null,
    cleanName,
    JSON.stringify(d.inputs),
    JSON.stringify(d.assumptions),
    ts,
    ts
  );
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });

  const scenario: CalculatorScenarioDTO = {
    id,
    workspaceId: auth.session.workspaceId,
    accountId,
    productPk: product.id,
    variantPk: d.variantPk ?? null,
    name: cleanName,
    inputs: d.inputs,
    assumptions: d.assumptions,
    version: 1,
    createdAt: ts,
    updatedAt: ts,
  };
  return NextResponse.json({ ok: true, scenario }, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json(
      { ok: false, error: "VALIDATION_ERROR", messageTh: "กรุณาระบุรหัสฉากจำลอง (id)" },
      { status: 400 }
    );
  }

  const db = await getDb();
  const res = await db.run(
    `DELETE FROM calculator_scenarios WHERE id = ? AND workspace_id = ?`,
    id,
    auth.session.workspaceId
  );
  if (res.changes === 0) {
    return NextResponse.json(
      { ok: false, error: "NOT_FOUND", messageTh: "ไม่พบฉากจำลองที่ต้องการลบ" },
      { status: 404 }
    );
  }
  await recordUsage(auth.session.workspaceId, { rowsWritten: 1 });
  return NextResponse.json({ ok: true, deletedId: id });
}
