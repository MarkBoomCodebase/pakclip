import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_DIR = path.resolve(__dirname, "..");
const NODE_MODULES_DIR = path.join(APP_DIR, "node_modules");
const PUBLIC_OCR_DIR = path.join(APP_DIR, "public", "ocr");
const CORE_OUT_DIR = path.join(PUBLIC_OCR_DIR, "core");
const LANG_OUT_DIR = path.join(PUBLIC_OCR_DIR, "lang");

function assertExists(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Missing required OCR asset (${label}): ${filePath}\nRun "npm install" inside app/ first.`
    );
  }
}

function copyChecked(src, dest, label) {
  assertExists(src, label);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  const stat = fs.statSync(dest);
  if (stat.size <= 0) {
    throw new Error(`Copied OCR asset is empty (${label}): ${dest}`);
  }
  return {
    relPath: path.relative(APP_DIR, dest).replace(/\\/g, "/"),
    bytes: stat.size,
  };
}

function main() {
  const copied = [];

  // Clean previous target directory so stale files from older versions never remain
  if (fs.existsSync(PUBLIC_OCR_DIR)) {
    fs.rmSync(PUBLIC_OCR_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(CORE_OUT_DIR, { recursive: true });
  fs.mkdirSync(LANG_OUT_DIR, { recursive: true });

  // 1. Tesseract.js browser worker script
  const workerSrc = path.join(NODE_MODULES_DIR, "tesseract.js", "dist", "worker.min.js");
  copied.push(
    copyChecked(workerSrc, path.join(PUBLIC_OCR_DIR, "worker.min.js"), "tesseract.js worker.min.js")
  );

  // 2. Tesseract.js core WASM + WASM JS loaders (all SIMD/RelaxedSIMD/LSTM/standard variants)
  const coreSrcDir = path.join(NODE_MODULES_DIR, "tesseract.js-core");
  assertExists(coreSrcDir, "tesseract.js-core directory");
  const coreFiles = fs
    .readdirSync(coreSrcDir)
    .filter((name) => /^tesseract-core.*\.(wasm\.js|wasm)$/.test(name))
    .sort();

  if (coreFiles.length === 0) {
    throw new Error(`No tesseract-core*.wasm* files found in ${coreSrcDir}`);
  }

  for (const fileName of coreFiles) {
    copied.push(
      copyChecked(
        path.join(coreSrcDir, fileName),
        path.join(CORE_OUT_DIR, fileName),
        `tesseract.js-core/${fileName}`
      )
    );
  }

  // 3. Official traineddata gzipped models (4.0.0_best_int matches tesseract.js v7 OEM.LSTM_ONLY default)
  const langTargets = [
    {
      lang: "tha",
      src: path.join(
        NODE_MODULES_DIR,
        "@tesseract.js-data",
        "tha",
        "4.0.0_best_int",
        "tha.traineddata.gz"
      ),
      dest: path.join(LANG_OUT_DIR, "tha.traineddata.gz"),
    },
    {
      lang: "eng",
      src: path.join(
        NODE_MODULES_DIR,
        "@tesseract.js-data",
        "eng",
        "4.0.0_best_int",
        "eng.traineddata.gz"
      ),
      dest: path.join(LANG_OUT_DIR, "eng.traineddata.gz"),
    },
  ];

  for (const item of langTargets) {
    copied.push(copyChecked(item.src, item.dest, `@tesseract.js-data/${item.lang} traineddata`));
  }

  const totalBytes = copied.reduce((acc, item) => acc + item.bytes, 0);
  console.log(`Prepared ${copied.length} local OCR assets in app/public/ocr/ (total ${(totalBytes / 1024 / 1024).toFixed(2)} MB):`);
  for (const item of copied) {
    console.log(`  - ${item.relPath} (${item.bytes.toLocaleString("en-US")} bytes)`);
  }
}

try {
  main();
} catch (err) {
  console.error("[prepare-ocr-assets] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
}
