"use client";

import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";

import { CodeBoxes, ResendLine } from "./code-boxes";
import { useLogin } from "./login-provider";

const formatPhone = (digits: string) => `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;

// the six boxes, verified as soon as they're full, and the resend line
export function CodeStep() {
  const t = useTranslations("login");
  const {
    phone,
    code,
    setCode,
    error,
    clearError,
    resendIn,
    sending,
    verifying,
    sendCode,
    verify,
    backToPhone,
  } = useLogin();

  return (
    <form
      className="mt-8 flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void verify(code);
      }}
    >
      <div>
        <button
          type="button"
          onClick={backToPhone}
          className="-ml-1 mb-3 flex min-h-11 items-center gap-1.5 rounded-control px-1 text-sm text-chestnut/80 hover:text-chestnut"
        >
          <ArrowLeft className="size-4" aria-hidden /> {t("change")}
        </button>
        <h1 className="font-heading text-3xl font-bold">{t("otpTitle")}</h1>
        <p className="tabular mt-1 text-sm text-chestnut/80">
          {t("otpSubtitle", { phone: formatPhone(phone) })}
        </p>
      </div>

      <fieldset>
        <legend className="sr-only">{t("otpTitle")}</legend>
        <CodeBoxes code={code} setCode={setCode} invalid={!!error} onType={clearError} onFull={verify} idPrefix="login-code" />
      </fieldset>

      {error && <FieldMessage>{t(`errors.${error}`)}</FieldMessage>}

      <SubmitButton busy={verifying} disabled={code.some((d) => !d)}>
        {t("verify")}
      </SubmitButton>

      <ResendLine resendIn={resendIn} sending={sending} onResend={() => void sendCode()} />
    </form>
  );
}
