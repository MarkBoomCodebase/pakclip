// Barrel re-exporting all studio script-generation domain types and utilities.
// Preserves 100% backward compatibility for all callers and tests importing "@/lib/domain/script-generator".

export type {
  BriefInput,
  BuildBriefTxtParams,
  BuildEvidenceParams,
  ComplianceWarning,
  GeneratedAngleBrief,
  ProductEvidenceItem,
  ScriptDurationSec,
  ScriptTone,
  ShotItem,
  ShotRewriteStyleHint,
  ShotTemplateDraft,
} from "./studio/types";

export {
  buildEvidenceListForProduct,
  checkShotTimingAndWarnings,
  generateThreeAngleBriefs,
  sanitizeProductAnchorTitle,
  validateProductAnchorTitle,
} from "./studio/templates";

export {
  buildShotsFromTemplates,
  buildVoiceoverText,
  getShotTimeWindows,
  rewriteSingleShot,
} from "./studio/storyboard";

export {
  buildBriefTxt,
  buildShotListCsv,
  buildSrtFromShots,
  buildVttFromShots,
  formatHandoffCaption,
} from "./studio/exporters";
