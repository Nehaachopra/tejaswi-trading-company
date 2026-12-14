"use client";

import { useTranslations } from "next-intl";
import { createPortal } from "react-dom";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";

// a product being added is there already, but inactive: make it active and use it? Drawn last in the page's body, so it
// shows over the popup it's asked from
export function MakeActiveAsk({ open, onYes, onNo }: { open: boolean; onYes: () => void; onNo: () => void }) {
  const t = useTranslations("orders.orderBrand");
  if (!open) return null;
  return createPortal(
    <ConfirmDialog
      open
      tone="plain"
      sideBySide
      title={t("inactiveTitle")}
      body={t("inactive")}
      confirmLabel={t("makeActive")}
      cancelLabel={t("no")}
      busy={false}
      onConfirm={onYes}
      onCancel={onNo}
    />,
    document.body,
  );
}
