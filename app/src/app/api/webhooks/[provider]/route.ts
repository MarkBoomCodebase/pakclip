import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, nowIso, recordUsage } from "@/server/db/client";
import { randomToken, redactForLog, verifyWebhookSignature } from "@/server/crypto";
import {
  evaluateCartVerification,
  resolveMonotonicPublicationStatus,
  type PublicationStatus,
} from "@/lib/domain/publish-engine";

const webhookPayloadSchema = z.object({
  eventId: z.string().min(1),
  eventType: z.string().min(1),
  eventSeq: z.number().int().nonnegative().default(0),
  publicationJobId: z.string().optional(),
  externalTaskId: z.string().optional(),
  publicationStatus: z
    .enum([
      "LOCAL_DRAFT",
      "UPLOADING",
      "PROCESSING",
      "NEEDS_REVIEW",
      "READY",
      "SUBMITTING",
      "UNKNOWN",
      "PUBLISHED",
      "FAILED",
      "MANUAL_HANDOFF",
    ])
    .optional(),
  externalPostId: z.string().nullable().optional(),
  externalPostUrl: z.string().nullable().optional(),
  verifiedProductIds: z.array(z.string()).nullable().optional(),
  cartRejected: z.boolean().optional(),
});

/**
 * Raw-body HMAC-SHA256 verified, deduplicated, monotonic webhook receiver (Test Case #14).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider } = await context.params;
  const rawBody = await request.text();
  const signature = request.headers.get("x-pakclip-signature") || request.headers.get("x-signature");

  const secret =
    provider === "tiktok_shop" || provider === "tiktok_shop_creator"
      ? process.env.TIKTOK_SHOP_WEBHOOK_SECRET || "pakclip-local-sandbox-webhook-secret"
      : process.env.SHOPEE_VIDEO_WEBHOOK_SECRET || "pakclip-local-sandbox-webhook-secret";

  if (!verifyWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { error: "INVALID_SIGNATURE", messageTh: "ลายเซ็น Webhook ไม่ถูกต้อง" },
      { status: 401 }
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const parsed = webhookPayloadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  const d = parsed.data;
  const db = await getDb();

  // Dedup check on (provider_key, external_event_id)
  const already = await db.get<{ id: string }>(
    `SELECT id FROM publication_events WHERE provider_key = ? AND external_event_id = ?`,
    provider,
    d.eventId
  );
  if (already) {
    return NextResponse.json({ ok: true, deduplicated: true, messageTh: "เหตุการณ์ซ้ำ ถูกละเว้นอย่างปลอดภัย" });
  }

  const job = d.publicationJobId
    ? await db.get<Record<string, unknown>>(
        `SELECT * FROM publication_jobs WHERE id = ?`,
        d.publicationJobId
      )
    : d.externalTaskId
      ? await db.get<Record<string, unknown>>(
          `SELECT * FROM publication_jobs WHERE external_task_id = ?`,
          d.externalTaskId
        )
      : undefined;

  if (!job) {
    return NextResponse.json({ error: "JOB_NOT_FOUND" }, { status: 404 });
  }

  const jobId = String(job.id);
  const workspaceId = String(job.workspace_id);
  const currentStatus = String(job.publication_status) as PublicationStatus;
  const transition = d.publicationStatus
    ? resolveMonotonicPublicationStatus(currentStatus, d.publicationStatus)
    : { next: currentStatus, ignored: false, reason: "ไม่มีการเปลี่ยนสถานะหลัก" };

  const resolvedPostId =
    d.externalPostId !== undefined ? d.externalPostId : (job.external_post_id ? String(job.external_post_id) : null);

  const existingVerified: string[] = JSON.parse(String(job.verified_product_ids_json || "[]"));
  const incomingVerified =
    d.verifiedProductIds !== undefined ? d.verifiedProductIds : existingVerified.length > 0 ? existingVerified : null;

  const cartEval = evaluateCartVerification({
    externalPostId: resolvedPostId,
    expectedProductId: String(job.external_product_id),
    verifiedProductIds: incomingVerified,
    cartRejectedByPlatform: d.cartRejected,
  });

  const ts = nowIso();
  await db.batch([
    {
      sql: `INSERT INTO publication_events (
              id, workspace_id, publication_job_id, provider_key, external_event_id,
              event_type, event_seq, payload_redacted_json, received_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        `pe_${randomToken(6)}`,
        workspaceId,
        jobId,
        provider,
        d.eventId,
        d.eventType,
        d.eventSeq,
        JSON.stringify(redactForLog(d)),
        ts,
      ],
    },
    {
      sql: `UPDATE publication_jobs SET
              publication_status = ?,
              cart_status = ?,
              external_post_id = COALESCE(?, external_post_id),
              external_post_url = COALESCE(?, external_post_url),
              verified_product_ids_json = ?,
              updated_at = ?
            WHERE id = ?`,
      params: [
        transition.next,
        cartEval.cartStatus,
        resolvedPostId ?? null,
        d.externalPostUrl ?? null,
        JSON.stringify(incomingVerified ?? []),
        ts,
        jobId,
      ],
    },
  ]);

  await recordUsage(workspaceId, { rowsWritten: 2 });
  return NextResponse.json({
    ok: true,
    deduplicated: false,
    ignoredOutOfOrder: transition.ignored,
    publicationStatus: transition.next,
    cartStatus: cartEval.cartStatus,
    reasonTh: transition.ignored ? transition.reason : cartEval.reasonTh,
  });
}
