"use client";

/**
 * Browser client-only Local OCR Worker & Canvas Preprocessor (Spec §05, T10, T11).
 * - NEVER imported by server routes.
 * - Lazy-loads `tesseract.js` ONLY when Screenshot tab invokes OCR.
 * - Uses 100% local static assets in `/ocr/` (ZERO CDN / external network calls).
 * - Reuses a single Web Worker across queued images and releases memory via `terminateOcrWorker()`.
 */

import type { OcrWordEvidence } from "@/lib/domain/ocr-parser";

export const LOCAL_OCR_WORKER_OPTIONS = {
  workerPath: "/ocr/worker.min.js",
  corePath: "/ocr/core",
  langPath: "/ocr/lang",
  gzip: true,
  workerBlobURL: false,
} as const;

export const LOCAL_OCR_LANGS = "tha+eng" as const;
export const LOCAL_OCR_OEM_LSTM_ONLY = 1 as const;

export const OCR_IMAGE_LIMITS = {
  maxFileBytes: 15 * 1024 * 1024, // 15 MB
  maxPixels: 25_000_000, // 25 MP memory guard
  maxDimensionPx: 8_192,
  targetMaxCanvasDimPx: 2_600,
} as const;

export type SupportedOcrMime = "image/png" | "image/jpeg" | "image/webp";

export interface NormalizedCropRect {
  /** Normalized 0..1 coordinates relative to rotated image dimensions */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrPreprocessOptions {
  rotationDeg?: 0 | 90 | 180 | 270;
  crop?: NormalizedCropRect | null;
  enhance?: boolean;
}

export interface ImageValidationResult {
  ok: boolean;
  detectedMime?: SupportedOcrMime;
  errorTh?: string;
}

export interface OcrProgressEvent {
  status: string;
  progress: number; // 0..1
  labelTh: string;
}

export interface OcrRecognitionOutput {
  text: string;
  confidence: number;
  words: OcrWordEvidence[];
  durationMs: number;
  processedWidth: number;
  processedHeight: number;
}

export class OcrCancelledError extends Error {
  constructor(message = "ยกเลิกการอ่านภาพ OCR แล้ว") {
    super(message);
    this.name = "OcrCancelledError";
  }
}

/**
 * Validates real image file magic bytes (PNG, JPEG, WebP) and byte size limit.
 * Never trusts file extension or browser MIME string alone.
 */
export async function validateOcrImageFile(file: Blob): Promise<ImageValidationResult> {
  if (file.size === 0) {
    return { ok: false, errorTh: "ไฟล์รูปภาพว่างเปล่า" };
  }
  if (file.size > OCR_IMAGE_LIMITS.maxFileBytes) {
    return {
      ok: false,
      errorTh: `ขนาดรูปภาพเกิน ${(OCR_IMAGE_LIMITS.maxFileBytes / (1024 * 1024)).toFixed(0)} MB กรุณาย่อขนาดหรือครอปก่อนนำเข้า`,
    };
  }

  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (head.length < 12) {
    return { ok: false, errorTh: "ไฟล์รูปภาพไม่สมบูรณ์" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a;
  if (isPng) return { ok: true, detectedMime: "image/png" };

  // JPEG: FF D8 FF
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (isJpeg) return { ok: true, detectedMime: "image/jpeg" };

  // WebP: RIFF....WEBP
  const isWebp =
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    head[8] === 0x57 &&
    head[9] === 0x45 &&
    head[10] === 0x42 &&
    head[11] === 0x50;
  if (isWebp) return { ok: true, detectedMime: "image/webp" };

  return {
    ok: false,
    errorTh: "รองรับเฉพาะไฟล์รูปภาพ PNG, JPEG หรือ WebP เท่านั้น (ตรวจสอบจากลายเซ็นไฟล์จริง)",
  };
}

async function decodeImageElement(blob: Blob): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("ไม่สามารถถอดรหัสไฟล์รูปภาพได้"));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Applies grayscale luminance conversion + linear contrast stretch to boost blurry/low-contrast images.
 */
function enhanceCanvasContrast(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // Pass 1: convert to grayscale & find 2nd/98th percentile bounds (robust to outliers)
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    data[i] = lum;
    data[i + 1] = lum;
    data[i + 2] = lum;
    histogram[lum]++;
  }

  const totalPixels = width * height;
  const lowTarget = Math.floor(totalPixels * 0.02);
  const highTarget = Math.floor(totalPixels * 0.98);

  let minLum = 0;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += histogram[v];
    if (acc >= lowTarget) {
      minLum = v;
      break;
    }
  }

  let maxLum = 255;
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += histogram[v];
    if (acc >= highTarget) {
      maxLum = v;
      break;
    }
  }

  const span = Math.max(16, maxLum - minLum);
  const contrastFactor = 1.25;
  for (let i = 0; i < data.length; i += 4) {
    let stretched = ((data[i] - minLum) * 255) / span;
    stretched = (stretched - 128) * contrastFactor + 128;
    const clamped = Math.max(0, Math.min(255, Math.round(stretched)));
    data[i] = clamped;
    data[i + 1] = clamped;
    data[i + 2] = clamped;
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Browser HTML5 Canvas preprocessing: validates magic bytes + pixel limits, rotates (0/90/180/270),
 * crops normalized region, and optionally applies grayscale contrast enhancement.
 */
export async function preprocessImageForOcr(
  source: Blob | HTMLCanvasElement,
  options?: OcrPreprocessOptions
): Promise<{ canvas: HTMLCanvasElement; blob: Blob; width: number; height: number }> {
  if (typeof document === "undefined") {
    throw new Error("ฟังก์ชันเตรียมรูปภาพ OCR ใช้ได้เฉพาะในเบราว์เซอร์เท่านั้น");
  }

  let drawSource: CanvasImageSource;
  let srcW: number;
  let srcH: number;

  if (source instanceof Blob) {
    const check = await validateOcrImageFile(source);
    if (!check.ok) {
      throw new Error(check.errorTh ?? "ไฟล์รูปภาพไม่รองรับ");
    }
    const img = await decodeImageElement(source);
    srcW = img.naturalWidth || img.width;
    srcH = img.naturalHeight || img.height;
    drawSource = img;
  } else {
    srcW = source.width;
    srcH = source.height;
    drawSource = source;
  }

  if (srcW <= 0 || srcH <= 0) {
    throw new Error("ขนาดรูปภาพไม่ถูกต้อง (0×0 พิกเซล)");
  }
  if (
    srcW > OCR_IMAGE_LIMITS.maxDimensionPx ||
    srcH > OCR_IMAGE_LIMITS.maxDimensionPx ||
    srcW * srcH > OCR_IMAGE_LIMITS.maxPixels
  ) {
    throw new Error("ความละเอียดรูปภาพสูงเกินขีดจำกัดหน่วยความจำ กรุณาย่อรูปหรือครอปก่อน");
  }

  const rotationDeg = options?.rotationDeg ?? 0;
  const swapAxes = rotationDeg === 90 || rotationDeg === 270;
  const rotW = swapAxes ? srcH : srcW;
  const rotH = swapAxes ? srcW : srcH;

  // Step 1: Rotate onto intermediate canvas
  const rotCanvas = document.createElement("canvas");
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rotCtx = rotCanvas.getContext("2d");
  if (!rotCtx) {
    throw new Error("เบราว์เซอร์ไม่สามารถสร้าง Canvas 2D context ได้");
  }
  rotCtx.fillStyle = "#ffffff";
  rotCtx.fillRect(0, 0, rotW, rotH);
  rotCtx.save();
  rotCtx.translate(rotW / 2, rotH / 2);
  rotCtx.rotate((rotationDeg * Math.PI) / 180);
  rotCtx.drawImage(drawSource, -srcW / 2, -srcH / 2, srcW, srcH);
  rotCtx.restore();

  // Step 2: Apply normalized crop (0..1) if specified
  const crop = options?.crop;
  const cropX = crop ? Math.max(0, Math.min(rotW - 1, Math.round(crop.x * rotW))) : 0;
  const cropY = crop ? Math.max(0, Math.min(rotH - 1, Math.round(crop.y * rotH))) : 0;
  const cropW = crop
    ? Math.max(1, Math.min(rotW - cropX, Math.round(crop.width * rotW)))
    : rotW;
  const cropH = crop
    ? Math.max(1, Math.min(rotH - cropY, Math.round(crop.height * rotH)))
    : rotH;

  // Step 3: Safe downscale if larger than targetMaxCanvasDimPx
  const scale = Math.min(
    1,
    OCR_IMAGE_LIMITS.targetMaxCanvasDimPx / Math.max(cropW, cropH)
  );
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext("2d", { willReadFrequently: Boolean(options?.enhance) });
  if (!outCtx) {
    throw new Error("เบราว์เซอร์ไม่สามารถสร้าง Canvas ปลายทางได้");
  }
  outCtx.fillStyle = "#ffffff";
  outCtx.fillRect(0, 0, outW, outH);
  outCtx.drawImage(rotCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

  // Release intermediate canvas buffer
  rotCanvas.width = 0;
  rotCanvas.height = 0;

  if (options?.enhance) {
    enhanceCanvasContrast(outCtx, outW, outH);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("ไม่สามารถแปลงภาพจาก Canvas สำหรับ OCR ได้"));
    }, "image/png");
  });

  return { canvas: outCanvas, blob, width: outW, height: outH };
}

// ---------------------------------------------------------------------------
// Singleton Reusable Offline Tesseract.js v7 Worker
// ---------------------------------------------------------------------------

type TesseractWorkerInstance = Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>;

let cachedWorker: TesseractWorkerInstance | null = null;
let workerInitPromise: Promise<TesseractWorkerInstance> | null = null;
let activeProgressListener: ((ev: OcrProgressEvent) => void) | null = null;
let jobChain: Promise<unknown> = Promise.resolve();

function mapTesseractStatusTh(status: string): string {
  switch (status) {
    case "loading tesseract core":
      return "กำลังโหลดแกนประมวลผล OCR ในเครื่อง...";
    case "initializing tesseract":
      return "กำลังเริ่มต้นเอนจิน OCR...";
    case "loading language traineddata":
      return "กำลังโหลดโมเดลภาษาไทย+อังกฤษจากเครื่อง...";
    case "initializing api":
      return "กำลังเตรียมตัวอ่านข้อความ...";
    case "recognizing text":
      return "กำลังอ่านข้อความจากภาพบนอุปกรณ์...";
    default:
      return "กำลังประมวลผล OCR ในเครื่อง...";
  }
}

async function getOrCreateLocalWorker(): Promise<TesseractWorkerInstance> {
  if (cachedWorker) return cachedWorker;
  if (workerInitPromise) return workerInitPromise;

  workerInitPromise = (async () => {
    // Lazy dynamic import — ONLY loaded in browser when Screenshot tab invokes OCR
    const Tesseract = await import("tesseract.js");
    const worker = await Tesseract.createWorker(
      LOCAL_OCR_LANGS,
      LOCAL_OCR_OEM_LSTM_ONLY,
      {
        ...LOCAL_OCR_WORKER_OPTIONS,
        logger(msg) {
          if (activeProgressListener) {
            activeProgressListener({
              status: msg.status,
              progress: typeof msg.progress === "number" ? msg.progress : 0,
              labelTh: mapTesseractStatusTh(msg.status),
            });
          }
        },
      }
    );
    cachedWorker = worker;
    return worker;
  })();

  try {
    return await workerInitPromise;
  } catch (err) {
    workerInitPromise = null;
    cachedWorker = null;
    throw err;
  }
}

/**
 * Terminates the cached local OCR Web Worker and frees WASM memory.
 */
export async function terminateOcrWorker(): Promise<void> {
  const workerToKill = cachedWorker;
  cachedWorker = null;
  workerInitPromise = null;
  activeProgressListener = null;
  if (workerToKill) {
    try {
      await workerToKill.terminate();
    } catch {
      // Ignore termination errors if worker was already closed
    }
  }
}

function extractWordsFromPage(data: {
  blocks?: Array<{
    paragraphs?: Array<{
      lines?: Array<{
        words?: Array<{
          text: string;
          confidence: number;
          bbox?: { x0: number; y0: number; x1: number; y1: number };
        }>;
      }>;
    }>;
  }> | null;
}): OcrWordEvidence[] {
  const words: OcrWordEvidence[] = [];
  if (!data.blocks) return words;
  for (const block of data.blocks) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        for (const w of line.words ?? []) {
          if (!w.text || !w.text.trim()) continue;
          words.push({
            text: w.text,
            confidence: w.confidence,
            bbox: w.bbox ? { ...w.bbox } : undefined,
          });
        }
      }
    }
  }
  return words;
}

/**
 * Runs 100% local in-browser OCR on an image using the single reused offline Tesseract.js worker.
 * Supports preprocessing (rotate/crop/enhance), progress callbacks, and clean AbortSignal cancellation.
 */
export function recognizeImageLocally(params: {
  source: Blob | HTMLCanvasElement;
  preprocess?: OcrPreprocessOptions;
  onProgress?: (event: OcrProgressEvent) => void;
  signal?: AbortSignal;
}): Promise<OcrRecognitionOutput> {
  const runJob = async (): Promise<OcrRecognitionOutput> => {
    if (params.signal?.aborted) {
      throw new OcrCancelledError();
    }

    const startedAt = performance.now();
    params.onProgress?.({
      status: "preprocessing",
      progress: 0.05,
      labelTh: "กำลังตรวจไฟล์และเตรียมภาพ...",
    });

    const preprocessed = await preprocessImageForOcr(params.source, params.preprocess);
    if (params.signal?.aborted) {
      preprocessed.canvas.width = 0;
      preprocessed.canvas.height = 0;
      throw new OcrCancelledError();
    }

    activeProgressListener = params.onProgress ?? null;
    let onAbort: (() => void) | null = null;

    try {
      const worker = await getOrCreateLocalWorker();
      if (params.signal?.aborted) {
        throw new OcrCancelledError();
      }

      const recognizePromise = worker.recognize(preprocessed.blob, undefined, {
        text: true,
        blocks: true,
      });

      const result = await new Promise<Awaited<typeof recognizePromise>>((resolve, reject) => {
        if (params.signal) {
          onAbort = () => {
            // Terminate mid-flight worker cleanly so queue never hangs on cancellation (T10)
            void terminateOcrWorker();
            reject(new OcrCancelledError());
          };
          if (params.signal.aborted) {
            onAbort();
            return;
          }
          params.signal.addEventListener("abort", onAbort, { once: true });
        }
        recognizePromise.then(resolve, reject);
      });

      const words = extractWordsFromPage(result.data);
      const durationMs = Math.round(performance.now() - startedAt);
      params.onProgress?.({
        status: "done",
        progress: 1,
        labelTh: "อ่านข้อความเสร็จสิ้น",
      });

      return {
        text: result.data.text ?? "",
        confidence: typeof result.data.confidence === "number" ? result.data.confidence : 0,
        words,
        durationMs,
        processedWidth: preprocessed.width,
        processedHeight: preprocessed.height,
      };
    } finally {
      if (params.signal && onAbort) {
        params.signal.removeEventListener("abort", onAbort);
      }
      activeProgressListener = null;
      preprocessed.canvas.width = 0;
      preprocessed.canvas.height = 0;
    }
  };

  // Serialize jobs through the single reused worker
  const next = jobChain.then(runJob, runJob);
  jobChain = next.catch(() => undefined);
  return next;
}

export type OcrQueueItemStatus = "queued" | "running" | "done" | "error" | "cancelled";

export interface OcrQueueItem {
  id: string;
  fileName: string;
  file: Blob;
  preprocess: OcrPreprocessOptions;
  status: OcrQueueItemStatus;
  progress: number;
  statusLabelTh: string;
  result?: OcrRecognitionOutput;
  errorTh?: string;
}

/**
 * Multi-image OCR queue manager supporting add, per-image progress, cancel, remove, retry, and cleanup.
 */
export class OcrQueueController {
  private items: OcrQueueItem[] = [];
  private controllers = new Map<string, AbortController>();
  private listeners = new Set<(items: OcrQueueItem[]) => void>();
  private counter = 0;

  subscribe(listener: (items: OcrQueueItem[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.getItems());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getItems(): OcrQueueItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  private emit(): void {
    const snapshot = this.getItems();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private updateItem(id: string, patch: Partial<OcrQueueItem>): void {
    this.items = this.items.map((it) => (it.id === id ? { ...it, ...patch } : it));
    this.emit();
  }

  enqueue(file: Blob, fileName?: string, preprocess?: OcrPreprocessOptions): string {
    this.counter += 1;
    const id = `ocr_q_${Date.now()}_${this.counter}`;
    const item: OcrQueueItem = {
      id,
      fileName: fileName || (file instanceof File ? file.name : `screenshot-${this.counter}.png`),
      file,
      preprocess: preprocess ?? { rotationDeg: 0, crop: null, enhance: false },
      status: "queued",
      progress: 0,
      statusLabelTh: "รอคิวอ่านภาพ...",
    };
    this.items = [...this.items, item];
    this.emit();
    void this.runItem(id);
    return id;
  }

  rerun(id: string, preprocess: OcrPreprocessOptions): void {
    this.cancelItem(id);
    const existing = this.items.find((it) => it.id === id);
    if (!existing) return;
    this.updateItem(id, {
      preprocess,
      status: "queued",
      progress: 0,
      statusLabelTh: "รออ่านภาพใหม่...",
      errorTh: undefined,
    });
    void this.runItem(id);
  }

  private async runItem(id: string): Promise<void> {
    const item = this.items.find((it) => it.id === id);
    if (!item) return;

    const controller = new AbortController();
    this.controllers.set(id, controller);

    try {
      this.updateItem(id, { status: "running", progress: 0.05, statusLabelTh: "กำลังอ่านข้อความ..." });
      const result = await recognizeImageLocally({
        source: item.file,
        preprocess: item.preprocess,
        signal: controller.signal,
        onProgress: (ev) => {
          this.updateItem(id, {
            status: "running",
            progress: ev.progress,
            statusLabelTh: ev.labelTh,
          });
        },
      });
      this.updateItem(id, {
        status: "done",
        progress: 1,
        statusLabelTh: "อ่านข้อความเสร็จสิ้น",
        result,
        errorTh: undefined,
      });
    } catch (err) {
      if (err instanceof OcrCancelledError || controller.signal.aborted) {
        this.updateItem(id, {
          status: "cancelled",
          statusLabelTh: "ยกเลิกแล้ว",
          errorTh: undefined,
        });
      } else {
        this.updateItem(id, {
          status: "error",
          statusLabelTh: "อ่านภาพไม่สำเร็จ",
          errorTh: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการอ่านภาพ OCR ในเครื่อง",
        });
      }
    } finally {
      this.controllers.delete(id);
    }
  }

  cancelItem(id: string): void {
    const ctrl = this.controllers.get(id);
    if (ctrl) {
      ctrl.abort();
      this.controllers.delete(id);
    }
    const existing = this.items.find((it) => it.id === id);
    if (existing && (existing.status === "queued" || existing.status === "running")) {
      this.updateItem(id, { status: "cancelled", statusLabelTh: "ยกเลิกแล้ว" });
    }
  }

  remove(id: string): void {
    this.cancelItem(id);
    this.items = this.items.filter((it) => it.id !== id);
    this.emit();
  }

  cancelAll(): void {
    for (const [id, ctrl] of this.controllers.entries()) {
      ctrl.abort();
      this.controllers.delete(id);
      this.updateItem(id, { status: "cancelled", statusLabelTh: "ยกเลิกแล้ว" });
    }
    for (const it of this.items) {
      if (it.status === "queued" || it.status === "running") {
        this.updateItem(it.id, { status: "cancelled", statusLabelTh: "ยกเลิกแล้ว" });
      }
    }
  }

  async dispose(): Promise<void> {
    this.cancelAll();
    this.items = [];
    this.listeners.clear();
    await terminateOcrWorker();
  }
}
