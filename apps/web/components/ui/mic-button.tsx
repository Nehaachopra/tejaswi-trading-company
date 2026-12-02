"use client";

import { Mic, MicOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { toast } from "~/components/ui/toast";

import { type SpeechOptions, useSpeech } from "~/lib/speech";
import { cn } from "~/lib/utils";

// a mic inside a field: tap and speak, and what was said goes to `onText` (an amount field turns it into a number);
// tap again to stop early. While Chrome gets ready it's amber ("Getting ready…"); once it's really listening it pulses
// red and shows what it's hearing under the field (`above` it, for a box at the foot of the screen); when it can't,
// a toast says why and leaves by itself, like every other message. Hidden where the browser can't listen
export function MicButton({ onText, className, until, throughPauses, above = false }: { onText: (text: string) => void; className?: string; above?: boolean } & SpeechOptions) {
  const t = useTranslations("common.speech");
  const { supported, state, heard, listen, stop } = useSpeech(onText, { until, throughPauses });
  const listening = state === "listening";
  const starting = state === "starting";
  const busy = listening || starting;
  // why it can't listen: a toast, one at a time (another tap replaces it)
  const problem = !busy && state !== "idle";
  useEffect(() => {
    if (problem) toast.passing(t(`problems.${state}`), "mic");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per problem
  }, [problem, state]);
  if (!supported) return null;

  return (
    <>
      <button
        type="button"
        // starts as the finger lands (a moment sooner than on release); a tap while busy stops it
        onPointerDown={(e) => {
          if (busy || e.button !== 0) return;
          e.preventDefault();
          listen();
        }}
        onClick={(e) => {
          // a keyboard press (no pointer) starts it here; a pointer already started it on pointerdown
          if (busy) stop();
          else if (e.detail === 0) listen();
        }}
        aria-label={t(busy ? "stop" : "speak")}
        aria-pressed={busy}
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-control transition-colors",
          listening ? "animate-pulse bg-danger text-ivory" : starting ? "bg-[#d08a2c] text-ivory" : state === "denied" ? "text-chestnut/50" : "text-chestnut hover:bg-chestnut/10",
          className,
        )}
      >
        {state === "denied" ? <MicOff className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
      </button>
      {/* what it's hearing: under the field, or above it (a box at the foot of the screen) */}
      {busy && (
        <span
          role="status"
          className={cn(
            "absolute inset-x-0 z-20 rounded-control bg-chestnut px-3 py-1.5 text-xs text-ivory",
            above ? "bottom-full mb-2" : "top-full mt-1",
          )}
        >
          {starting ? t("starting") : heard || t("listening")}
        </span>
      )}
    </>
  );
}

// a field with a mic at its right edge (give the field room: pr-11); `beside`: the mic just outside the box, on its
// right (the box's pr-11 room is taken back)
export function MicField({ onText, children, until, throughPauses, beside = false }: { onText: (text: string) => void; children: React.ReactNode; beside?: boolean } & SpeechOptions) {
  if (beside)
    return (
      <div className="relative flex items-center gap-2">
        <div className="min-w-0 flex-1 [&>*]:!pr-3">{children}</div>
        <MicButton onText={onText} until={until} throughPauses={throughPauses} />
      </div>
    );
  return (
    <div className="relative">
      {children}
      <MicButton onText={onText} until={until} throughPauses={throughPauses} className="absolute right-1 top-1/2 -translate-y-1/2" />
    </div>
  );
}
