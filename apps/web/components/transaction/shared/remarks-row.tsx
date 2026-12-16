"use client";

import { useTranslations } from "next-intl";

import { MicField } from "~/components/ui/mic-button";
import { cn } from "~/lib/utils";

import { fieldRow, input, REMARKS_MAX } from "./form-basics";

// every transaction's Remarks, one row: the label on the left, the box on the right, its mic just outside it (a
// spoken remark adds to what's typed), never past REMARKS_MAX
export function RemarksRow({
  value,
  onChange,
}: {
  value: string;
  onChange: (set: (was: string) => string) => void;
}) {
  const tc = useTranslations("transactions.chat");
  return (
    <label className={fieldRow}>
      <span>{tc("q.remarks")}</span>
      <MicField
        beside
        onText={(said) =>
          onChange((v) => (v.trim() ? `${v.trim()} ${said}` : said).slice(0, REMARKS_MAX))
        }
      >
        <input
          value={value}
          maxLength={REMARKS_MAX}
          placeholder={tc("hints.remarks")}
          onChange={(e) => onChange(() => e.target.value)}
          className={cn(input(false), "pr-11")}
        />
      </MicField>
    </label>
  );
}
