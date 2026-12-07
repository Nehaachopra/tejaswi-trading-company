"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useGodown, useGodownActions, usePlaceOfBusiness } from "~/providers/stock";

import { AddressFields, blank, FieldRows, SECTION_TITLE } from "../../account/party/party-fields";
import {
  addressOk,
  draftFrom,
  draftInput,
  emptyDraft,
  type Godown,
  type GodownDraft,
  placeAddress,
  propertyOk,
  PropertyFields,
  StatusFields,
} from "./godown-fields";
import { OpeningStock, quantityOk } from "./opening-stock";

type Step = "property" | "address" | "other";

// the server's reason, as one of the form's messages; no data.code means no answer from the API
type GodownError = "taken" | "counting" | "hasProducts" | "check" | "gone" | "network" | "failed";
function godownError(error: unknown): GodownError {
  const e = error as { data?: { code?: string }; message?: string } | null;
  switch (e?.data?.code) {
    case undefined:
      return "network";
    case "CONFLICT":
      return e.message?.includes("counted") ? "counting" : "taken";
    case "PRECONDITION_FAILED":
      return "hasProducts";
    case "BAD_REQUEST":
      return "check";
    case "NOT_FOUND":
      return "gone";
    default:
      return "failed";
  }
}

// a godown's popup, adding one (no `godownId`) or editing one: Property details, then Address details, then Product
// details with the stock already in it (adding) or Other details with Active and Main (editing). The parts sit side by
// side and slide across as an Others entry's party popup does; Next at the bottom moves on once a part is right, Save
// on the last
export function GodownPopup({ godownId, onClose }: { godownId?: string; onClose: () => void }) {
  const t = useTranslations("stock.form");
  const read = useGodown(godownId ?? null);
  const place = usePlaceOfBusiness(true);
  const title = t(godownId ? "editTitle" : "addTitle");

  // editing: its details first (the popup waits for them)
  if (godownId && !read.godown)
    return (
      <Sheet popup open title={title} closeLabel={t("close")} onClose={onClose}>
        <p className="flex justify-center py-16 text-chestnut/70">
          {read.loadFailed ? t("errors.failed") : <Spinner />}
        </p>
      </Sheet>
    );
  return (
    <GodownPopupBody
      title={title}
      saved={read.godown ?? null}
      place={place.place}
      onClose={onClose}
    />
  );
}

// the popup's form, started once from the saved godown (or empty), its address from our place of business
function GodownPopupBody({
  title,
  saved,
  place,
  onClose,
}: {
  title: string;
  saved: Godown | null;
  place: Parameters<typeof emptyDraft>[0];
  onClose: () => void;
}) {
  const t = useTranslations("stock.form");
  const tp = useTranslations("transactions.other.partyForm");
  const tg = useTranslations("stock.godowns");
  const { create, update, refreshGodown, refreshWithProducts } = useGodownActions();

  const [draft, setDraft] = useState<GodownDraft>(() =>
    saved ? draftFrom(saved, place) : emptyDraft(place),
  );
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<GodownDraft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  // our place of business fills an empty address once it's in hand (never over anything typed)
  useEffect(() => {
    if (place) setDraft((d) => (blank(d.address) ? { ...d, address: placeAddress(place) } : d));
  }, [place]);

  // the name the server said another godown has (red while it's still the one typed)
  const [takenName, setTakenName] = useState<string | null>(null);
  const nameTaken = takenName !== null && draft.godownName.trim().toLowerCase() === takenName;

  // a new godown's opening stock, by pack size; the wrong ones, and how many are typed
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const typed = Object.entries(quantities).filter(([, v]) => v.trim() !== "");
  const wrong = new Set(typed.filter(([, v]) => !quantityOk(v)).map(([id]) => id));
  const units = typed.filter(([id]) => !wrong.has(id)).reduce((sum, [, v]) => sum + Number(v), 0);

  // the parts (the third: Product details adding, Other details editing), the one showing, and the parts Next or Save
  // was tapped on
  const steps: Step[] = ["property", "address", "other"];
  const [step, setStep] = useState<Step>("property");
  const [tried, setTried] = useState<Record<Step, boolean>>({
    property: false,
    address: false,
    other: false,
  });
  const at = steps.indexOf(step);
  const last = steps[steps.length - 1]!;
  const right: Record<Step, boolean> = {
    property: propertyOk(draft) && !nameTaken,
    address: addressOk(draft),
    other: wrong.size === 0,
  };

  // the parts: as tall as the one showing, the others kept out of reach
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const shown = paneRefs.current[at];
    if (!shown) return;
    const fit = () => setHeight(shown.offsetHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(shown);
    return () => watch.disconnect();
  }, [at]);
  // on sliding, the cursor goes to the ‹ row of the part shown
  const backRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const slide = (to: Step) => {
    setStep(to);
    setTimeout(
      () =>
        backRefs.current[steps.indexOf(to)]?.focus({
          preventScroll: true,
          focusVisible: false,
        } as FocusOptions),
      320,
    );
  };

  // Next: on to the next part once this one is right; Save on the last (every part right first)
  async function next(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setTried((all) => ({ ...all, [step]: true }));
    if (!right[step]) return;
    if (step !== last) return slide(steps[at + 1]!);
    const wrongPart = steps.find((s) => !right[s]);
    if (wrongPart) {
      setTried((all) => ({ ...all, [wrongPart]: true }));
      return slide(wrongPart);
    }
    try {
      if (saved) {
        const done = await update.mutateAsync({
          id: saved.id,
          details: draftInput(draft),
          ...(draft.makeMain && !saved.isMain ? { makeMain: true as const } : {}),
          ...(draft.isActive !== saved.isActive ? { isActive: draft.isActive } : {}),
        });
        toast.success(tg("toast.saved", { name: done.godownName }));
        refreshGodown();
      } else {
        const done = await create.mutateAsync({
          details: draftInput(draft),
          openingStock: typed.map(([productId, v]) => ({ productId, quantity: Number(v) })),
        });
        toast.success(tg("toast.added", { name: done.godownName }));
        refreshWithProducts();
      }
      onClose();
    } catch (err) {
      const key = godownError(err);
      // a taken name belongs to Property details: back there with the name marked
      if (key === "taken") {
        setTakenName(draft.godownName.trim().toLowerCase());
        return slide("property");
      }
      setError(t(`errors.${key}`));
    }
  }

  // a later part's first row: ‹ and the part before
  const backRow = (i: number) => (
    <button
      ref={(el) => {
        backRefs.current[i] = el;
      }}
      type="button"
      onClick={() => slide(steps[i - 1]!)}
      className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
    >
      <ChevronLeft className="size-5 shrink-0" aria-hidden />
      {partName(steps[i - 1]!)}
    </button>
  );
  const partName = (s: Step) => (s === "property" ? t("property") : tp(s));

  return (
    // after the first part, the name in the title's place
    <Sheet
      popup
      open
      title={
        step === "property" || draft.godownName.trim() === "" ? title : draft.godownName.trim()
      }
      closeLabel={t("close")}
      onClose={onClose}
    >
      <form onSubmit={(e) => void next(e)} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {/* the parts side by side, sliding across */}
          <div
            className="overflow-hidden transition-[height] duration-300 motion-reduce:transition-none"
            style={{ height }}
          >
            <div
              className="flex items-start transition-transform duration-300 ease-out motion-reduce:transition-none"
              style={{
                width: `${steps.length * 100}%`,
                transform: `translateX(-${(at * 100) / steps.length}%)`,
              }}
            >
              {/* Property details */}
              <div
                ref={(el) => {
                  paneRefs.current[0] = el;
                }}
                inert={step !== "property"}
                className="flex min-w-0 flex-1 basis-0 flex-col gap-3 px-5 py-5"
              >
                <h3 className={SECTION_TITLE}>{t("property")}</h3>
                <PropertyFields
                  draft={draft}
                  onChange={set}
                  tried={tried.property}
                  nameTaken={nameTaken}
                />
              </div>

              {/* Address details: the whole address, our place of business to start with */}
              <div
                ref={(el) => {
                  paneRefs.current[1] = el;
                }}
                inert={step !== "address"}
                className="flex min-w-0 flex-1 basis-0 flex-col gap-3 px-5 pb-5"
              >
                {backRow(1)}
                <h3 className={cn(SECTION_TITLE, "pt-2")}>{tp("address")}</h3>
                <FieldRows>
                  <AddressFields
                    single
                    micBeside
                    required
                    address={draft.address}
                    index={0}
                    count={1}
                    tried={tried.address}
                    onChange={(patch) => set({ address: { ...draft.address, ...patch } })}
                    onRestart={() => setTried((all) => ({ ...all, address: false }))}
                    onRemove={() => undefined}
                    onMakeDefault={() => undefined}
                  />
                </FieldRows>
              </div>

              {/* the third part: adding, Product details (the stock already in it); editing, Other details (Active, Main) */}
              <div
                ref={(el) => {
                  paneRefs.current[2] = el;
                }}
                inert={step !== "other"}
                className="flex min-w-0 flex-1 basis-0 flex-col gap-3 px-5 pb-5"
              >
                {backRow(2)}
                <h3 className={cn(SECTION_TITLE, "pt-2")}>
                  {saved ? tp("other") : t("productDetails")}
                </h3>
                {saved ? (
                  <StatusFields draft={draft} onChange={set} saved={saved} />
                ) : (
                  <OpeningStock
                    quantities={quantities}
                    onChange={(productId, v) => {
                      setError(null);
                      setQuantities((q) => ({ ...q, [productId]: v }));
                    }}
                    wrong={tried.other ? wrong : new Set()}
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Next (Save on the last part); on Product details the opening stock typed; the one line saying what's wrong */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          {/* the total so far: pack sizes with a quantity, and their quantities added up (as a godown card counts them) */}
          {step === "other" && !saved && (
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-semibold">{t("total")}</span>
              <span className="flex gap-4">
                <span>
                  <b className="tabular">{(typed.length - wrong.size).toLocaleString("en-IN")}</b>{" "}
                  {tg("items", { count: typed.length - wrong.size })}
                </span>
                <span>
                  <b className="tabular">{units.toLocaleString("en-IN")}</b> {tg("quantity")}
                </span>
              </span>
            </div>
          )}
          <SubmitButton busy={create.isPending || update.isPending}>
            {step === last ? t(saved ? "saveDetails" : "save") : tp("next")}
          </SubmitButton>
          {tried[step] && !right[step] && (
            <FieldMessage className="mt-0">
              {t(step === "other" ? "errors.quantity" : "errors.fill")}
            </FieldMessage>
          )}
          {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
        </footer>
      </form>
    </Sheet>
  );
}
