import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { strToU8, zipSync } from "fflate";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_DIR = path.resolve(__dirname, "..");
const REPO_DIR = path.resolve(APP_DIR, "..");
const EXAMPLES_DIR = path.join(REPO_DIR, "examples");
const OCR_FIXTURES_DIR = path.join(EXAMPLES_DIR, "ocr-fixtures");

const require = createRequire(path.join(APP_DIR, "package.json"));
const { chromium } = require("@playwright/test");

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colLetter(colIndex) {
  let n = colIndex + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/**
 * Build a standards-compliant OOXML .xlsx file with fflate (zero external runtime cost).
 * Supports shared strings (preserving 19-digit string IDs verbatim), numbers, and percentage cell styles.
 */
function buildMultiSheetXlsxBuffer(sheets) {
  const sharedStrings = [];
  const sharedStringIndex = new Map();

  function internString(str) {
    const key = String(str);
    if (sharedStringIndex.has(key)) return sharedStringIndex.get(key);
    const idx = sharedStrings.length;
    sharedStrings.push(key);
    sharedStringIndex.set(key, idx);
    return idx;
  }

  function renderSheetXml(rows) {
    const rowXml = rows
      .map((cells, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = cells
          .map((cell, cIdx) => {
            const ref = `${colLetter(cIdx)}${rowNum}`;
            if (cell === null || cell === undefined || cell === "") return "";
            if (typeof cell === "object" && cell.type === "percent") {
              // style s="1" => numFmtId="9" ("0%")
              return `<c r="${ref}" s="1"><v>${cell.value}</v></c>`;
            }
            if (typeof cell === "object" && cell.type === "text") {
              const sstIdx = internString(cell.value);
              return `<c r="${ref}" t="s" s="3"><v>${sstIdx}</v></c>`;
            }
            if (typeof cell === "number") {
              return `<c r="${ref}"><v>${cell}</v></c>`;
            }
            const sstIdx = internString(cell);
            return `<c r="${ref}" t="s"><v>${sstIdx}</v></c>`;
          })
          .join("");
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join("");

    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<sheetData>${rowXml}</sheetData>` +
      `</worksheet>`
    );
  }

  const sheetXmlFiles = {};
  const sheetEntries = [];
  const relEntries = [];
  const contentTypeOverrides = [];

  sheets.forEach((sheet, idx) => {
    const sheetNo = idx + 1;
    const rId = `rId${sheetNo}`;
    sheetXmlFiles[`xl/worksheets/sheet${sheetNo}.xml`] = strToU8(renderSheetXml(sheet.rows));
    sheetEntries.push(`<sheet name="${xmlEscape(sheet.name)}" sheetId="${sheetNo}" r:id="${rId}"/>`);
    relEntries.push(
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNo}.xml"/>`
    );
    contentTypeOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${sheetNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
  });

  const stylesRelId = `rId${sheets.length + 1}`;
  const sstRelId = `rId${sheets.length + 2}`;

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` +
    contentTypeOverrides.join("") +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheetEntries.join("")}</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    relEntries.join("") +
    `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `<Relationship Id="${sstRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="1"><font><sz val="11"/><name val="Tahoma"/></font></fonts>` +
    `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="4">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `</cellXfs>` +
    `</styleSheet>`;

  const sharedStringsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">` +
    sharedStrings.map((s) => `<si><t xml:space="preserve">${xmlEscape(s)}</t></si>`).join("") +
    `</sst>`;

  const files = {
    "[Content_Types].xml": strToU8(contentTypesXml),
    "_rels/.rels": strToU8(rootRelsXml),
    "xl/workbook.xml": strToU8(workbookXml),
    "xl/_rels/workbook.xml.rels": strToU8(workbookRelsXml),
    "xl/styles.xml": strToU8(stylesXml),
    "xl/sharedStrings.xml": strToU8(sharedStringsXml),
    ...sheetXmlFiles,
  };

  return Buffer.from(zipSync(files, { level: 6 }));
}

function writeSampleCsvA() {
  const lines = [
    "platform,product_id,shop_id,shop_name,title,sku_id,variant,list_price_thb,eligible_base_thb,commission_pct,cap_policy,stock",
    'shopee,9912345678901234567,777777,ร้านตัวอย่าง,"พัดลม, พกพา",FAN-W,ขาว,399,349,12,none,8',
    'shopee,9912345678901234567,777777,ร้านตัวอย่าง,"พัดลม, พกพา",FAN-B,ดำ,459,400,8,none,0',
  ];
  const csvPath = path.join(EXAMPLES_DIR, "sample-shopee-a.csv");
  // UTF-8 BOM + CRLF
  fs.writeFileSync(csvPath, "\uFEFF" + lines.join("\r\n") + "\r\n", "utf8");
  return csvPath;
}

function writeSampleMultiSheetXlsx() {
  const xlsxPath = path.join(EXAMPLES_DIR, "sample-multi-sheet.xlsx");
  const buf = buildMultiSheetXlsxBuffer([
    {
      name: "ShopeeFeed",
      rows: [
        [
          "แพลตฟอร์ม",
          "รหัสสินค้า",
          "รหัสร้านค้า",
          "ชื่อร้านค้า",
          "ชื่อสินค้า",
          "รหัส SKU",
          "ตัวเลือก",
          "ราคาเต็ม",
          "ฐานคิดคอมมิชชัน",
          "อัตราค่าคอมมิชชัน",
          "เพดาน",
          "สต๊อก",
        ],
        [
          "shopee",
          { type: "text", value: "9912345678901234567" },
          { type: "text", value: "777777" },
          "ร้านตัวอย่าง",
          "พัดลม, พกพา",
          "FAN-W",
          "ขาว",
          399,
          349,
          { type: "percent", value: 0.12 },
          "none",
          8,
        ],
        [
          "shopee",
          { type: "text", value: "9912345678901234567" },
          { type: "text", value: "777777" },
          "ร้านตัวอย่าง",
          "พัดลม, พกพา",
          "FAN-B",
          "ดำ",
          459,
          400,
          { type: "percent", value: 0.08 },
          "none",
          0,
        ],
      ],
    },
    {
      name: "SummaryNotes",
      rows: [
        ["หัวข้อ", "รายละเอียด"],
        ["แหล่งข้อมูล", "ไฟล์ทดสอบสังเคราะห์สำหรับ PakClip T09 (Multi-sheet XLSX)"],
        ["หมายเหตุ", "ชีตนี้ไม่ใช่รายการสินค้า ให้เลือกชีต ShopeeFeed ในหน้านำเข้า"],
      ],
    },
  ]);
  fs.writeFileSync(xlsxPath, buf);
  return xlsxPath;
}

const BASE_STYLES = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: #ffffff;
    color: #000000;
    font-family: Tahoma, "Leelawadee UI", "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }
`;

function sampleBCardHtml() {
  return `
    <div class="card">
      <div class="line title">พัดลมตั้งโต๊ะ รุ่นลมเย็น</div>
      <div class="line row">
        <span>ราคาเดิม ฿599</span>
        <span class="gap">ลด 35%</span>
      </div>
      <div class="line promo">ราคาพิเศษ ฿389.35</div>
      <div class="line row">
        <span>ค่าคอมมิชชัน 12%</span>
        <span class="gap">คะแนน 4.9</span>
        <span class="gap">ขายแล้ว 1.2K</span>
      </div>
    </div>
  `;
}

async function generateOcrPngFixtures() {
  fs.mkdirSync(OCR_FIXTURES_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  const outputs = [];
  try {
    // 1. Crisp Sample B (Spec §10)
    {
      const ctx = await browser.newContext({
        viewport: { width: 920, height: 340 },
        deviceScaleFactor: 2,
      });
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html>
        <html lang="th"><head><meta charset="utf-8" /><style>
          ${BASE_STYLES}
          body { padding: 40px 48px; }
          .card { display: flex; flex-direction: column; gap: 22px; }
          .title { font-size: 36px; font-weight: 700; line-height: 1.5; letter-spacing: 0.3px; }
          .line { font-size: 28px; font-weight: 400; line-height: 1.55; letter-spacing: 0.3px; }
          .promo { font-size: 32px; font-weight: 700; }
          .row { display: flex; flex-wrap: nowrap; align-items: baseline; }
          .gap { margin-left: 52px; }
        </style></head><body>${sampleBCardHtml()}</body></html>`);
      const outFixture = path.join(OCR_FIXTURES_DIR, "sample-ocr-b.png");
      await page.screenshot({ path: outFixture });
      const outRootCopy = path.join(EXAMPLES_DIR, "sample-ocr-b.png");
      fs.copyFileSync(outFixture, outRootCopy);
      outputs.push(outFixture, outRootCopy);
      await ctx.close();
    }

    // 2. Rotated 90 degrees clockwise (T10 rotation test)
    {
      const ctx = await browser.newContext({
        viewport: { width: 340, height: 920 },
        deviceScaleFactor: 2,
      });
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html>
        <html lang="th"><head><meta charset="utf-8" /><style>
          ${BASE_STYLES}
          html, body { width: 340px; height: 920px; overflow: hidden; position: relative; }
          .rotated {
            position: absolute;
            top: 0;
            left: 340px;
            width: 920px;
            height: 340px;
            padding: 40px 48px;
            transform-origin: top left;
            transform: rotate(90deg);
          }
          .card { display: flex; flex-direction: column; gap: 22px; }
          .title { font-size: 36px; font-weight: 700; line-height: 1.5; letter-spacing: 0.3px; }
          .line { font-size: 28px; font-weight: 400; line-height: 1.55; letter-spacing: 0.3px; }
          .promo { font-size: 32px; font-weight: 700; }
          .row { display: flex; flex-wrap: nowrap; align-items: baseline; }
          .gap { margin-left: 52px; }
        </style></head><body><div class="rotated">${sampleBCardHtml()}</div></body></html>`);
      const outRotated = path.join(OCR_FIXTURES_DIR, "sample-ocr-rotated.png");
      await page.screenshot({ path: outRotated });
      outputs.push(outRotated);
      await ctx.close();
    }

    // 3. Blurry / low-contrast version (T10 enhance & error-recovery test)
    {
      const ctx = await browser.newContext({
        viewport: { width: 920, height: 340 },
        deviceScaleFactor: 2,
      });
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html>
        <html lang="th"><head><meta charset="utf-8" /><style>
          ${BASE_STYLES}
          body {
            background: #e2e6ea;
            color: #6b7280;
            padding: 40px 48px;
          }
          .card {
            display: flex;
            flex-direction: column;
            gap: 22px;
            filter: blur(1.3px) contrast(0.72);
          }
          .title { font-size: 36px; font-weight: 700; line-height: 1.5; letter-spacing: 0.3px; }
          .line { font-size: 28px; font-weight: 400; line-height: 1.55; letter-spacing: 0.3px; }
          .promo { font-size: 32px; font-weight: 700; }
          .row { display: flex; flex-wrap: nowrap; align-items: baseline; }
          .gap { margin-left: 52px; }
        </style></head><body>${sampleBCardHtml()}</body></html>`);
      const outBlurry = path.join(OCR_FIXTURES_DIR, "sample-ocr-blurry.png");
      await page.screenshot({ path: outBlurry });
      outputs.push(outBlurry);
      await ctx.close();
    }

    // 4. Multi-product stacked vertically (T10 crop-region test)
    {
      const ctx = await browser.newContext({
        viewport: { width: 920, height: 700 },
        deviceScaleFactor: 2,
      });
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html>
        <html lang="th"><head><meta charset="utf-8" /><style>
          ${BASE_STYLES}
          body { padding: 36px 48px; display: flex; flex-direction: column; gap: 36px; }
          .card { display: flex; flex-direction: column; gap: 20px; padding: 12px 0; }
          .divider { border-top: 2px solid #d1d5db; width: 100%; }
          .title { font-size: 34px; font-weight: 700; line-height: 1.5; letter-spacing: 0.3px; }
          .line { font-size: 26px; font-weight: 400; line-height: 1.55; letter-spacing: 0.3px; }
          .promo { font-size: 30px; font-weight: 700; }
          .row { display: flex; flex-wrap: nowrap; align-items: baseline; }
          .gap { margin-left: 48px; }
        </style></head><body>
          ${sampleBCardHtml()}
          <div class="divider"></div>
          <div class="card">
            <div class="line title">โคมไฟอ่านหนังสือ ถนอมสายตา</div>
            <div class="line row">
              <span>ราคาเดิม ฿790</span>
              <span class="gap">ลด 25%</span>
            </div>
            <div class="line promo">ราคาพิเศษ ฿592.50</div>
            <div class="line row">
              <span>ค่าคอมมิชชัน 15%</span>
              <span class="gap">คะแนน 4.8</span>
              <span class="gap">ขายแล้ว 850</span>
            </div>
          </div>
        </body></html>`);
      const outMulti = path.join(OCR_FIXTURES_DIR, "sample-ocr-multi.png");
      await page.screenshot({ path: outMulti });
      outputs.push(outMulti);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  return outputs;
}

async function main() {
  fs.mkdirSync(EXAMPLES_DIR, { recursive: true });
  const csvPath = writeSampleCsvA();
  const xlsxPath = writeSampleMultiSheetXlsx();
  const pngPaths = await generateOcrPngFixtures();

  const allPaths = [csvPath, xlsxPath, ...pngPaths];
  console.log(`Generated ${allPaths.length} synthetic test fixtures:`);
  for (const p of allPaths) {
    const stat = fs.statSync(p);
    console.log(`  - ${path.relative(REPO_DIR, p).replace(/\\/g, "/")} (${stat.size.toLocaleString("en-US")} bytes)`);
  }
}

main().catch((err) => {
  console.error("[generate-test-fixtures] FAILED:", err);
  process.exit(1);
});
