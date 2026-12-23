"use client";

/**
 * Browser client-only local product image resize, crop & upload helper.
 * - ZERO external scraping, ZERO external image fetching, ZERO external hotlinking.
 * - Resizes/crops strictly on local HTML5 Canvas (max 640px, <= 1.5 MB) and uploads
 *   ONLY to the private workspace-scoped endpoint `POST /api/products/images`.
 */

export type ProductImageRightsType = "user_cropped" | "user_owned" | "brand_authorized";

export interface NormalizedImageCrop {
  /** Normalized 0..1 coordinates relative to rotated image dimensions */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LocalImageBlobResult {
  blob: Blob;
  width: number;
  height: number;
  filename: string;
}

export interface UploadProductImageParams {
  blob: Blob;
  filename: string;
  rightsConfirmed: true;
  rightsType?: ProductImageRightsType;
  productPk?: string;
  width?: number;
  height?: number;
  imageRightsNote?: string;
}

export interface UploadProductImageResult {
  imageId: string;
  imageUrl: string;
  sizeBytes?: number;
  mimeType?: string;
  width?: number | null;
  height?: number | null;
  rightsType?: string;
}

const MAX_UPLOAD_BLOB_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MB client cap (server caps at 2 MB)
const MAX_SOURCE_FILE_BYTES = 15 * 1024 * 1024; // 15 MB source guard
const MAX_SOURCE_PIXELS = 25_000_000; // 25 MP memory guard

async function validateImageMagicBytes(blob: Blob): Promise<boolean> {
  if (blob.size < 12 || blob.size > MAX_SOURCE_FILE_BYTES) {
    return false;
  }
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const isPng =
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a;
  if (isPng) return true;

  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (isJpeg) return true;

  const isWebp =
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    head[8] === 0x57 &&
    head[9] === 0x45 &&
    head[10] === 0x42 &&
    head[11] === 0x50;
  return isWebp;
}

function isLocalBrowserImageUrl(imageUrl: string): boolean {
  const trimmed = imageUrl.trim();
  return (
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:image/") ||
    trimmed.startsWith("/api/products/images/")
  );
}

function loadLocalImageElement(url: string): Promise<HTMLImageElement> {
  if (!isLocalBrowserImageUrl(url)) {
    return Promise.reject(
      new Error("อนุญาตให้ครอปเฉพาะภาพจากอุปกรณ์ของคุณเท่านั้น (ไม่อนุญาตลิงก์ภายนอก)")
    );
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("ไม่สามารถอ่านไฟล์รูปภาพในเบราว์เซอร์ได้"));
    img.src = url;
  });
}

async function decodeBlobToImage(blob: Blob): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await loadLocalImageElement(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: "image/jpeg" | "image/webp" | "image/png",
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mimeType, quality);
  });
}

function normalizeBaseFilename(rawName: string | undefined, ext: string): string {
  const fallback = `product-image.${ext}`;
  if (!rawName || !rawName.trim()) return fallback;
  const stem = rawName
    .split(/[\\/]/)
    .pop()!
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9ก-๙_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `${stem || "product-image"}.${ext}`;
}

async function exportCompressedCanvasBlob(
  canvas: HTMLCanvasElement,
  sourceName?: string
): Promise<{ blob: Blob; filename: string }> {
  const qualitySteps = [0.86, 0.74, 0.6, 0.45];

  for (const q of qualitySteps) {
    const jpegBlob = await canvasToBlobAsync(canvas, "image/jpeg", q);
    if (jpegBlob && jpegBlob.size > 0 && jpegBlob.size <= MAX_UPLOAD_BLOB_BYTES) {
      return {
        blob: jpegBlob,
        filename: normalizeBaseFilename(sourceName, "jpg"),
      };
    }
  }

  for (const q of [0.8, 0.6]) {
    const webpBlob = await canvasToBlobAsync(canvas, "image/webp", q);
    if (webpBlob && webpBlob.size > 0 && webpBlob.size <= MAX_UPLOAD_BLOB_BYTES) {
      return {
        blob: webpBlob,
        filename: normalizeBaseFilename(sourceName, "webp"),
      };
    }
  }

  const pngBlob = await canvasToBlobAsync(canvas, "image/png");
  if (pngBlob && pngBlob.size > 0 && pngBlob.size <= MAX_UPLOAD_BLOB_BYTES) {
    return {
      blob: pngBlob,
      filename: normalizeBaseFilename(sourceName, "png"),
    };
  }

  throw new Error("ขนาดรูปภาพหลังบีบอัดยังเกิน 1.5 MB กรุณาเลือกรูปที่เล็กลงหรือครอปเฉพาะสินค้า");
}

/**
 * Resizes a local File, Blob, or HTMLCanvasElement on an offscreen Canvas preserving aspect ratio
 * when exceeding `maxDim` (default 640px) and exports a compressed JPEG/WebP/PNG Blob (<= 1.5 MB).
 */
export async function resizeImageToLocalBlob(
  source: File | Blob | HTMLCanvasElement,
  maxDim = 640
): Promise<LocalImageBlobResult> {
  if (typeof document === "undefined") {
    throw new Error("ฟังก์ชันย่อรูปสินค้าใช้ได้เฉพาะในเบราว์เซอร์เท่านั้น");
  }

  const safeMaxDim = Math.max(64, Math.min(2048, Math.round(maxDim)));
  let drawSource: CanvasImageSource;
  let srcW: number;
  let srcH: number;
  let sourceName: string | undefined;

  if (source instanceof Blob) {
    if (source.size === 0) {
      throw new Error("ไฟล์รูปภาพว่างเปล่า กรุณาเลือกไฟล์ใหม่");
    }
    if (source.size > MAX_SOURCE_FILE_BYTES) {
      throw new Error("ไฟล์ต้นฉบับใหญ่เกิน 15 MB กรุณาเลือกไฟล์ขนาดเล็กลง");
    }
    const valid = await validateImageMagicBytes(source);
    if (!valid) {
      throw new Error("รองรับเฉพาะไฟล์รูปภาพ PNG, JPEG หรือ WebP ที่ถูกต้องเท่านั้น");
    }
    const img = await decodeBlobToImage(source);
    srcW = img.naturalWidth || img.width;
    srcH = img.naturalHeight || img.height;
    drawSource = img;
    if (source instanceof File) {
      sourceName = source.name;
    }
  } else {
    srcW = source.width;
    srcH = source.height;
    drawSource = source;
  }

  if (srcW <= 0 || srcH <= 0) {
    throw new Error("ขนาดรูปภาพไม่ถูกต้อง (0×0 พิกเซล)");
  }
  if (srcW * srcH > MAX_SOURCE_PIXELS) {
    throw new Error("ความละเอียดรูปภาพสูงเกินขีดจำกัดหน่วยความจำ กรุณาย่อรูปก่อนอัปโหลด");
  }

  const scale = Math.min(1, safeMaxDim / Math.max(srcW, srcH));
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) {
    throw new Error("เบราว์เซอร์ไม่สามารถสร้าง Canvas 2D context ได้");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(drawSource, 0, 0, srcW, srcH, 0, 0, outW, outH);

  try {
    const { blob, filename } = await exportCompressedCanvasBlob(outCanvas, sourceName);
    return { blob, width: outW, height: outH, filename };
  } finally {
    outCanvas.width = 0;
    outCanvas.height = 0;
  }
}

/**
 * Crops ONLY the selected normalized region (applying optional 0/90/180/270° rotation)
 * from a local browser image URL (`blob:` or `data:image/`) so Screenshot Import NEVER uploads full screenshots.
 */
export async function cropImageElementToBlob(
  imageUrl: string,
  crop: NormalizedImageCrop,
  rotationDeg = 0,
  maxDim = 640
): Promise<LocalImageBlobResult> {
  if (typeof document === "undefined") {
    throw new Error("ฟังก์ชันครอปรูปสินค้าใช้ได้เฉพาะในเบราว์เซอร์เท่านั้น");
  }

  const normX = Math.max(0, Math.min(0.98, crop.x));
  const normY = Math.max(0, Math.min(0.98, crop.y));
  const normW = Math.max(0.02, Math.min(1 - normX, crop.width));
  const normH = Math.max(0.02, Math.min(1 - normY, crop.height));

  // Guard against uploading an uncropped full screenshot frame
  if (normX <= 0.01 && normY <= 0.01 && normW >= 0.98 && normH >= 0.98) {
    throw new Error("กรุณาลากกรอบครอปเฉพาะบริเวณสินค้า (ไม่อนุญาตให้บันทึกภาพแคปทั้งหน้าจอ)");
  }

  const img = await loadLocalImageElement(imageUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (srcW <= 0 || srcH <= 0) {
    throw new Error("ไม่สามารถอ่านขนาดของรูปภาพต้นฉบับได้");
  }
  if (srcW * srcH > MAX_SOURCE_PIXELS) {
    throw new Error("ความละเอียดรูปภาพต้นฉบับสูงเกินขีดจำกัดหน่วยความจำ");
  }

  const normalizedRot = ((Math.round(rotationDeg / 90) * 90) % 360 + 360) % 360;
  const swapAxes = normalizedRot === 90 || normalizedRot === 270;
  const rotW = swapAxes ? srcH : srcW;
  const rotH = swapAxes ? srcW : srcH;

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
  rotCtx.rotate((normalizedRot * Math.PI) / 180);
  rotCtx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  rotCtx.restore();

  const cropX = Math.max(0, Math.min(rotW - 1, Math.round(normX * rotW)));
  const cropY = Math.max(0, Math.min(rotH - 1, Math.round(normY * rotH)));
  const cropW = Math.max(1, Math.min(rotW - cropX, Math.round(normW * rotW)));
  const cropH = Math.max(1, Math.min(rotH - cropY, Math.round(normH * rotH)));

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = cropW;
  cropCanvas.height = cropH;
  const cropCtx = cropCanvas.getContext("2d");
  if (!cropCtx) {
    rotCanvas.width = 0;
    rotCanvas.height = 0;
    throw new Error("เบราว์เซอร์ไม่สามารถสร้าง Canvas สำหรับครอปได้");
  }

  cropCtx.fillStyle = "#ffffff";
  cropCtx.fillRect(0, 0, cropW, cropH);
  cropCtx.drawImage(rotCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  // Free intermediate rotated buffer immediately
  rotCanvas.width = 0;
  rotCanvas.height = 0;

  try {
    const resized = await resizeImageToLocalBlob(cropCanvas, maxDim);
    return {
      ...resized,
      filename: normalizeBaseFilename("cropped-product", resized.filename.split(".").pop() || "jpg"),
    };
  } finally {
    cropCanvas.width = 0;
    cropCanvas.height = 0;
  }
}

/**
 * Uploads a locally resized/cropped image Blob to `POST /api/products/images`
 * with mandatory explicit rights confirmation.
 */
export async function uploadProductImage(
  params: UploadProductImageParams
): Promise<UploadProductImageResult> {
  if (params.rightsConfirmed !== true) {
    throw new Error("กรุณายืนยันสิทธิ์การใช้งานรูปภาพก่อนบันทึก");
  }

  const formData = new FormData();
  formData.append("file", params.blob, params.filename || "product-image.jpg");
  formData.append("rightsConfirmed", "true");
  formData.append("rightsType", params.rightsType ?? "user_cropped");
  if (params.productPk) {
    formData.append("productPk", params.productPk);
  }
  if (typeof params.width === "number" && Number.isFinite(params.width) && params.width > 0) {
    formData.append("width", String(Math.round(params.width)));
  }
  if (typeof params.height === "number" && Number.isFinite(params.height) && params.height > 0) {
    formData.append("height", String(Math.round(params.height)));
  }
  if (params.imageRightsNote && params.imageRightsNote.trim()) {
    formData.append("imageRightsNote", params.imageRightsNote.trim().slice(0, 300));
  }

  const res = await fetch("/api/products/images", {
    method: "POST",
    body: formData,
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    imageId?: string;
    imageUrl?: string;
    sizeBytes?: number;
    mimeType?: string;
    width?: number | null;
    height?: number | null;
    rightsType?: string;
    messageTh?: string;
  };

  if (!res.ok || !data.ok || !data.imageId || !data.imageUrl) {
    throw new Error(data.messageTh || `อัปโหลดรูปสินค้าไม่สำเร็จ (HTTP ${res.status})`);
  }

  return {
    imageId: data.imageId,
    imageUrl: data.imageUrl,
    sizeBytes: data.sizeBytes,
    mimeType: data.mimeType,
    width: data.width,
    height: data.height,
    rightsType: data.rightsType,
  };
}
