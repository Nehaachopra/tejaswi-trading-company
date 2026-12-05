"use client";

import { ArrowLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { CodeBoxes, ResendLine } from "~/components/auth/code-boxes";
import { CODE_LENGTH, emptyCode, errorKey, type LoginError, useResendTimer } from "~/components/auth/login-provider";
import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { Sheet } from "~/components/ui/sheet";
import { cn } from "~/lib/utils";
import { useCountLoginActions, useCountPeople } from "~/providers/count-login";

// a name's first letters, for the round mark beside it
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

// the stock count login, as a popup: who's counting (everyone who can log in), then the code sent to their phone, as
// the login page's; once right, this device counts as them for an hour after their last count
export function CountLoginSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("stock.count.login");
  const tl = useTranslations("login");
  const tr = useTranslations("shell.roles");
  const { people, loading, loadFailed } = useCountPeople(open);
  const { sendCode, sending, verifyCode, verifying } = useCountLoginActions();
  const [picked, setPicked] = useState<string | null>(null);
  const [step, setStep] = useState<"people" | "code">("people");
  const [code, setCode] = useState<string[]>(emptyCode);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<LoginError | null>(null);
  const [resendIn, setResendIn] = useResendTimer();
  const person = people.find((p) => p.id === picked) ?? null;

  // afresh for next time
  const reset = () => {
    setPicked(null);
    setStep("people");
    setCode(emptyCode());
    setTried(false);
    setError(null);
  };
  // closed without logging in (✕): the page it guards decides where to go
  const close = () => {
    reset();
    onClose();
  };

  // the code to the person picked
  async function send() {
    setTried(true);
    setError(null);
    if (!picked) return;
    try {
      const { resendInSeconds } = await sendCode({ userId: picked });
      setResendIn(resendInSeconds);
      setCode(emptyCode());
      setStep("code");
    } catch (e) {
      setError(errorKey(e, "phone"));
    }
  }

  // false when the code was refused, so the boxes take focus again
  async function verify(digits: string[]) {
    const value = digits.join("");
    if (value.length !== CODE_LENGTH || verifying || !picked) return true;
    setError(null);
    try {
      // logged in: the popup goes by itself (someone is counting now), and the page stays
      await verifyCode({ userId: picked, code: value });
      reset();
      return true;
    } catch (e) {
      setError(errorKey(e, "code"));
      setCode(emptyCode());
      return false;
    }
  }

  return (
    <Sheet popup open={open} title={step === "people" ? t("title") : tl("otpTitle")} closeLabel={t("close")} onClose={close}>
      {step === "people" ? (
        // who's counting: a row each, the one picked filled; Send code under them
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5"
        >
          {people.length === 0 ? (
            <p className="flex justify-center py-6 text-sm text-chestnut/70">
              {loadFailed ? t("loadError") : loading ? <Spinner /> : null}
            </p>
          ) : (
            <ul
              aria-label={t("title")}
              className={cn(
                "overflow-clip rounded-control shadow-[0_0_5px_rgb(92_47_29/0.4)]",
                tried && !picked && "shadow-[0_0_5px_var(--color-danger)]",
              )}
            >
              {people.map((p) => (
                <li key={p.id} className="border-t border-chestnut/15 first:border-t-0">
                  <button
                    type="button"
                    aria-pressed={picked === p.id}
                    onClick={() => {
                      setPicked(p.id);
                      setError(null);
                    }}
                    className={cn(
                      "grid min-h-14 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-2.5 text-left",
                      picked === p.id && "bg-chestnut text-ivory",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-9 items-center justify-center rounded-full text-sm font-semibold",
                        picked === p.id ? "bg-ivory/20" : "bg-chestnut/10",
                      )}
                    >
                      {initials(p.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{p.name}</span>
                      <span className="block text-xs opacity-75">{tr(p.role)}</span>
                    </span>
                    <ChevronRight className="size-5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <SubmitButton busy={sending}>{tl("continue")}</SubmitButton>
          {tried && !picked && <FieldMessage className="mt-0">{t("pick")}</FieldMessage>}
          {error && <FieldMessage className="mt-0">{tl(`errors.${error}`)}</FieldMessage>}
        </form>
      ) : (
        // the code: the login page's boxes, Verify and the resend line; Change person goes back
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void verify(code);
          }}
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5"
        >
          <div>
            <button
              type="button"
              onClick={() => {
                setStep("people");
                setError(null);
              }}
              className="-ml-1 flex min-h-11 items-center gap-1.5 rounded-control px-1 text-sm text-chestnut/80 hover:text-chestnut"
            >
              <ArrowLeft className="size-4" aria-hidden /> {t("change")}
            </button>
            <p className="tabular text-sm text-chestnut/80">
              {t("sentTo", { name: person?.name ?? "", end: person?.phoneEnd ?? "" })}
            </p>
          </div>
          <fieldset>
            <legend className="sr-only">{tl("otpTitle")}</legend>
            <CodeBoxes code={code} setCode={setCode} invalid={!!error} onType={() => setError(null)} onFull={verify} idPrefix="count-code" />
          </fieldset>
          {error && <FieldMessage className="mt-0">{tl(`errors.${error}`)}</FieldMessage>}
          <SubmitButton busy={verifying} disabled={code.some((d) => !d)}>
            {tl("verify")}
          </SubmitButton>
          <ResendLine resendIn={resendIn} sending={sending} onResend={() => void send()} />
        </form>
      )}
    </Sheet>
  );
}
