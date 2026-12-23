export { ProductExplorer } from "./product-explorer";
export { ProductDetailView } from "./product-detail-view";
export { CompareModal, CompareDrawer, type CompareModalProps } from "./explorer/compare-drawer";
export { CsvImportModal } from "./csv-import-modal";
export { AddProductModal, type AddProductModalProps, type AddProductTab } from "./import";

export type {
  ActiveFilterChip,
  CatalogSearchResponse,
  ExplorerAccountOption,
  ExplorerActionError,
  ExplorerFilterState,
  ExplorerSortBy,
  ExplorerViewMode,
  SavedSearchItem,
  TableDensity,
  ToggleableColumnId,
  UrlResolveLocalMatch,
  UrlResolveResult,
} from "./explorer/types";

export type {
  CalculatorDraft,
  ChartMetricKey,
  DetailTabKey,
  ProductDetailData,
  ProductDetailRecord,
  ProductEvidenceRow,
  ProductProjectRow,
  ProductSnapshotRow,
  SavedEntryRow,
  VariantRow,
} from "./detail/types";
