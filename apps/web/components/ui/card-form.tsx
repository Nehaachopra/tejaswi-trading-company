import { Spinner } from "~/components/ui/icons/spinner";
import { cn } from "~/lib/utils";

// fields and the primary button on an ivory card or sheet (chestnut ink): a field has no fill or edge, only a soft shadow all round it,
// so what's typed reads clearly; it turns red while it has an error
export const fieldClass = (invalid: boolean) =>
  cn(
    "rounded-control bg-transparent text-chestnut shadow-[0_0_5px_0] shadow-chestnut/40 outline-none transition-shadow focus:shadow-chestnut/80 focus-within:shadow-chestnut/80",
    invalid && "shadow-danger/80 focus:shadow-danger focus-within:shadow-danger",
  );

export function SubmitButton({
  busy,
  disabled,
  keepFocus = false,
  children,
}: {
  busy: boolean;
  disabled?: boolean;
  // (a popup centred on a phone) the box typed in keeps its focus when it's pressed: otherwise the first tap only
  // closes the keyboard, the popup moves, and the tap misses
  keepFocus?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="submit"
      onPointerDown={keepFocus ? (e) => e.preventDefault() : undefined}
      disabled={busy || disabled}
      aria-busy={busy}
      className="flex min-h-12 items-center justify-center gap-2 rounded-control bg-chestnut font-heading text-lg font-bold text-ivory transition-opacity disabled:not-aria-busy:opacity-40 aria-busy:opacity-80"
    >
      {busy && <Spinner className="size-5" />}
      {children}
    </button>
  );
}
