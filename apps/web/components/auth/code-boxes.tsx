"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { fieldClass } from "~/components/ui/card-form";
import { Spinner } from "~/components/ui/icons/spinner";

import { CODE_LENGTH } from "./login-provider";

// six boxes that take typing, paste and SMS autofill, and hand the code over as soon as they're full (the login page's,
// and the stock count login's); a refused code puts the cursor back in the first box
export function CodeBoxes({
  code,
  setCode,
  invalid,
  onType,
  onFull,
  idPrefix,
}: {
  code: string[];
  setCode: (code: string[]) => void;
  invalid: boolean;
  // anything typed (clears the error shown)
  onType: () => void;
  // the six digits in: false when refused
  onFull: (digits: string[]) => Promise<boolean>;
  idPrefix: string;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    boxes.current[0]?.focus();
  }, []);

  async function submit(digits: string[]) {
    if (!(await onFull(digits))) boxes.current[0]?.focus();
  }

  function typeDigits(from: number, raw: string) {
    const digits = raw
      .replace(/\D/g, "")
      .slice(0, CODE_LENGTH - from)
      .split("");
    if (digits.length === 0) return;
    const nextCode = [...code];
    digits.forEach((d, i) => (nextCode[from + i] = d));
    setCode(nextCode);
    boxes.current[Math.min(from + digits.length, CODE_LENGTH - 1)]?.focus();
    if (nextCode.every(Boolean)) void submit(nextCode);
  }

  return (
    <div className="grid grid-cols-6 gap-2">
      {code.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            boxes.current[i] = el;
          }}
          id={`${idPrefix}-${i}`}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={i === 0 ? CODE_LENGTH : 1}
          aria-label={`Digit ${i + 1} of ${CODE_LENGTH}`}
          aria-invalid={invalid ? true : undefined}
          value={digit}
          onChange={(e) => {
            onType();
            if (e.target.value === "") {
              const nextCode = [...code];
              nextCode[i] = "";
              setCode(nextCode);
            } else {
              typeDigits(i, e.target.value);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !code[i] && i > 0) boxes.current[i - 1]?.focus();
          }}
          onPaste={(e) => {
            e.preventDefault();
            typeDigits(i, e.clipboardData.getData("text"));
          }}
          className={`tabular h-14 w-full text-center text-2xl font-semibold ${fieldClass(invalid)}`}
        />
      ))}
    </div>
  );
}

// "Resend code in 24s", then the Resend code link once it may
export function ResendLine({ resendIn, sending, onResend }: { resendIn: number; sending: boolean; onResend: () => void }) {
  const t = useTranslations("login");
  return (
    <p className="text-center text-sm">
      {resendIn > 0 ? (
        <span className="tabular text-chestnut/80">{t("resendIn", { seconds: resendIn })}</span>
      ) : (
        <button
          type="button"
          onClick={onResend}
          disabled={sending}
          aria-busy={sending}
          className="inline-flex min-h-11 items-center gap-2 rounded-control px-3 font-medium underline underline-offset-4 disabled:not-aria-busy:opacity-40 aria-busy:opacity-80"
        >
          {sending && <Spinner />}
          {t("resend")}
        </button>
      )}
    </p>
  );
}
