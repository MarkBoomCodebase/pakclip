"use client";

import React from "react";
import type { PlatformId } from "@/lib/config";
import { AddProductModal, type AddProductCommitSummary, type AddProductTab } from "./import";

export function CsvImportModal({
  platform,
  open,
  onClose,
  onCommitted,
  initialTab = "file",
  accountId,
  accountName,
  onOpenProduct,
}: {
  platform: PlatformId;
  open: boolean;
  onClose: () => void;
  onCommitted: (result?: AddProductCommitSummary) => void;
  initialTab?: AddProductTab;
  accountId?: string;
  accountName?: string;
  onOpenProduct?: (productPk: string, variantId?: string | null) => void;
}) {
  const resolvedAccountId =
    accountId ?? (platform === "tiktok_shop" ? "manual_tt_account" : "manual_sp_account");
  const resolvedAccountName =
    accountName ??
    (platform === "tiktok_shop" ? "บัญชี TikTok Shop ในเครื่อง" : "บัญชี Shopee ในเครื่อง");

  return (
    <AddProductModal
      open={open}
      initialTab={initialTab}
      platform={platform}
      accountId={resolvedAccountId}
      accountName={resolvedAccountName}
      onClose={onClose}
      onCommitted={(result) => onCommitted(result)}
      onOpenProduct={onOpenProduct}
    />
  );
}
