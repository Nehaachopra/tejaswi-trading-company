"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { packLabel, rupees } from "~/lib/format";
import { RequiredMark } from "~/components/ui/required-mark";
import { cn } from "~/lib/utils";

import { SECTION_TITLE } from "../../account/party/party-fields";
import { type Pack, type ProductGroup, productTitle } from "../../product/products/product-tile";
import { pickRow } from "../shared/form-basics";
import { PlacePicker } from "../shared/place-picker";
import { QuantityBox } from "../shared/pack-parts";
import { BeforeCountAsk } from "../shared/before-count-ask";
import { lockedPart } from "../shared/locked-godowns";
import { ProductDetailsCard as CardFrame, GodownRows } from "../shared/product-details-card";
import {
  emptyLine,
  placedOf,
  type ReturnLine,
  type Settle,
  useReturnEntry,
  type When,
} from "./state";

const round2 = (v: number) => Math.round(v * 100) / 100;


// a return's product details card, on the shared one, in two steps (as a purchase return's). First: Basis | Current |
// New for the price (as sold, not changed) and Quantity (Current: what was sold and can still come back; New: how many
// come back), and Item received in (the main godown filled in, changed only for the odd other one), then Next. Second:
// Replace or Refund; Replace asks when the new packs go (a saved customer's): Now (and the godowns they leave from, as
// many as come back) or Later (nothing more: sent from History). A walk-in's go now. Save. The bin takes it off
export function ProductDetailsCard() {
  const { cardFor, packOf } = useReturnEntry();
  const found = cardFor ? packOf(cardFor) : null;
  if (!found) return null;
  // a fresh draft for each item opened
  return <CardBody key={found.pack.productId} group={found.group} pack={found.pack} />;
}

function CardBody({ group, pack }: { group: ProductGroup; pack: Pack }) {
  const {
    t,
    lines,
    lineOf,
    putLine,
    setCardFor,
    saleLine,
    godownsOf,
    outOf,
    mainId,
    walkIn,
    isEarly,
    markEarly,
    askFor,
    setAskFor,
  } = useReturnEntry();
  const ts = useTranslations("transactions.sale");
  const line = saleLine(pack.productId);
  const [draft, setDraft] = useState<ReturnLine>(() => lineOf(pack.productId));
  const [step, setStep] = useState<"first" | "second">("first");
  const close = () => setCardFor(null);
  const price = round2(line.rate * (1 + line.gstRate / 100));
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;

  // the figures: how many come back, placed in godowns, going out again (replaced), and what they come to with GST, in
  // paise (replaced or refunded alike)
  const quantity = Number(draft.quantity) || 0;
  const placed = placedOf(draft);
  const out = Object.values(draft.out).reduce((a, v) => a + (Number(v) || 0), 0);
  const value = Math.round(line.rate * 100) * quantity;
  const total = value + Math.round((value * line.gstRate) / 100);
  // undo: one already on the return with its quantity cleared (or 0) shows Save, which takes it off the return
  const undo = !!lines[pack.productId] && quantity < 1;
  // Next or Save tapped with something missing: marked red, said under the button
  const [tried, setTried] = useState(false);
  const bad = {
    quantity: quantity < 1,
    godowns: quantity >= 1 && placed !== quantity,
    settle: draft.settle === null,
    when: draft.settle === "replace" && draft.when === null,
    out: draft.settle === "replace" && draft.when === "now" && out !== quantity,
  };
  const error = !tried
    ? null
    : step === "first"
      ? bad.quantity
        ? t("missing.quantity")
        : bad.godowns
          ? ts("hintGodowns")
          : null
      : bad.settle
        ? t("missing.settle")
        : bad.when
          ? t("missing.when")
          : bad.out
            ? t("missing.replaceFrom")
            : null;

  // packs placed in a godown being counted now, not yet said to have moved before its count began: the ones coming back
  // (in) and a replacement's leaving (out). Asked over the card on Next or Save (at once when the form's Next or Save
  // opened it for this); No clears that godown's share, saying why under those godowns
  const inSpots = godownsOf(pack.productId);
  const outSpots = outOf(pack.productId);
  const lockedIn = lockedPart(draft.godowns, inSpots, (g) => isEarly(pack.productId, g, "in"));
  const lockedOut =
    draft.settle === "replace" && draft.when === "now"
      ? lockedPart(draft.out, outSpots, (g) => isEarly(pack.productId, g, "out"))
      : null;
  const [asking, setAsking] = useState<"out" | "in" | null>(() =>
    askFor === pack.productId ? (lockedIn ? "in" : lockedOut ? "out" : null) : null,
  );
  useEffect(() => {
    if (askFor === pack.productId) setAskFor(null);
  }, [askFor, pack.productId, setAskFor]);
  const [cleared, setCleared] = useState<{
    way: "out" | "in";
    godownId: string;
    text: string;
  } | null>(null);
  // (each gone once that godown's count ends)
  const noteFor = (way: "out" | "in") =>
    cleared?.way === way &&
    (way === "in" ? inSpots : outSpots).some((g) => g.godownId === cleared.godownId && g.counting)
      ? cleared.text
      : null;
  const asked = asking === "in" ? lockedIn : asking === "out" ? lockedOut : null;

  // Next: on to Replace or Refund once the quantity and its godowns are in
  function next() {
    if (lockedIn) return setAsking("in");
    if (bad.quantity || bad.godowns) return setTried(true);
    setTried(false);
    setStep("second");
  }
  // Save: only the godowns something goes into or leaves from
  function done() {
    if (lockedIn || lockedOut) return setAsking(lockedIn ? "in" : "out");
    if (bad.settle || bad.when || bad.out) return setTried(true);
    const kept = (m: Record<string, string>) =>
      Object.fromEntries(Object.entries(m).filter(([, v]) => (Number(v) || 0) > 0));
    putLine(pack.productId, {
      ...draft,
      godowns: kept(draft.godowns),
      out: draft.settle === "replace" && draft.when === "now" ? kept(draft.out) : {},
    });
    close();
  }
  // Refund: when the new packs go, and their godowns, start empty again; Replace for a walk-in: always now
  const pick = (s: Settle) => {
    setTried(false);
    setDraft((d) =>
      s === "refund"
        ? { ...d, settle: s, when: null, out: {} }
        : { ...d, settle: s, when: walkIn ? "now" : d.when },
    );
  };
  // Later: the godowns are asked when the packs go
  const pickWhen = (w: When) => {
    setTried(false);
    setDraft((d) => ({ ...d, when: w, out: w === "later" ? {} : d.out }));
  };

  return (
    <CardFrame
      group={group}
      pack={pack}
      onClose={close}
      // (once some of it is on the return: the bin takes it off)
      onRemove={
        lines[pack.productId] ? () => (putLine(pack.productId, emptyLine()), close()) : undefined
      }
      removeLabel={t("removeFromReturn")}
      headings={{ basis: ts("basis"), current: ts("current"), new: ts("new") }}
      rows={[
        // the price it sold at, with GST: shown under New only, never changed
        {
          key: "price",
          label: ts("priceGst"),
          current: "",
          input: <span className="tabular text-right font-bold">{rupees(price)}</span>,
        },
        // how many were sold and can still come back, and how many come back
        {
          key: "quantity",
          label: ts("quantity"),
          current: line.canReturn.toLocaleString("en-IN"),
          input: (
            <QuantityBox
              autoFocus
              value={draft.quantity}
              max={line.canReturn}
              // down to 0: one already on the return can be undone
              min={lines[pack.productId] ? 0 : 1}
              label={`${t("returning")}: ${name}`}
              invalid={tried && bad.quantity}
              // a new quantity: all of it into the main godown, and the replacement's godowns picked again
              onChange={(v) =>
                setDraft((d) =>
                  d.quantity === v
                    ? d
                    : {
                        ...d,
                        quantity: v,
                        godowns: mainId && (Number(v) || 0) > 0 ? { [mainId]: v } : {},
                        out: {},
                      },
                )
              }
            />
          ),
        },
      ]}
      // where they come in: the main godown already filled in, so the arrow never pulses
      godowns={{
        door: true,
        spots: inSpots,
        quantity,
        parts: draft.godowns,
        onPart: (godownId, v) => {
          setCleared(null);
          setDraft((d) => ({ ...d, godowns: { ...d.godowns, [godownId]: v } }));
        },
        note: noteFor("in"),
        way: "in",
        invalid: tried && step === "first" && bad.godowns,
        label: t("receivedIn"),
        calm: true,
      }}
      // the second step: Replace or Refund, and a replacement's godowns
      second={{
        open: step === "second",
        backLabel: t("quantityAndGodowns"),
        onBack: () => {
          setTried(false);
          setStep("first");
        },
        body: (
          <>
            {/* Mode (replace or refund), then (a saved customer's Replace) Time (now or later): label left, the two
                choices in an accordion right */}
            <div className={pickRow}>
              <span>
                {t("modeLabel")}
                <RequiredMark />
              </span>
              {/* (the pick filled chestnut) */}
              <PlacePicker
                alignEnd
                label={t("modeLabel")}
                places={(["replace", "refund"] as const).map((s) => ({ id: s, name: t(`settle.${s}`), disabled: false }))}
                value={draft.settle}
                invalid={tried && bad.settle}
                onPick={pick}
              />
            </div>
            {draft.settle === "replace" && !walkIn && (
              <div className={pickRow}>
                <span>
                  {t("timeLabel")}
                  <RequiredMark />
                </span>
                <PlacePicker
                  quiet
                  bare
                  alignEnd
                  label={t("timeLabel")}
                  places={(["now", "later"] as const).map((w) => ({ id: w, name: t(`when.${w}`), disabled: false }))}
                  value={draft.when}
                  invalid={tried && bad.when}
                  onPick={pickWhen}
                />
              </div>
            )}
            {/* Now: the godowns the new packs leave from */}
            {draft.settle === "replace" && draft.when === "now" && (
              <div className={cn("flex flex-col gap-1 rounded-control", tried && bad.out && "ring-2 ring-danger")}>
                {/* its heading, over the bar, as a stage's */}
                <h3 className={cn(SECTION_TITLE, "pt-2")}>{t("dispatchedFrom")}</h3>
                <GodownRows
                  spots={outSpots}
                  quantity={quantity}
                  parts={draft.out}
                  onPart={(godownId, v) => {
                    setCleared(null);
                    setDraft((d) => ({ ...d, out: { ...d.out, [godownId]: v } }));
                  }}
                  way="out"
                  door
                  capAtHeld
                  name={name}
                  note={noteFor("out")}
                />
              </div>
            )}
          </>
        ),
      }}
      total={total}
      error={error}
      actionLabel={step === "first" && !undo ? t("next") : ts("saveLine")}
      onDone={
        step === "first"
          ? undo
            ? () => (putLine(pack.productId, emptyLine()), close())
            : next
          : done
      }
      // (not while the question is open over it: Escape answers that)
      escapeOff={asking !== null}
    >
      {/* packs in a godown being counted now: had they come back into it (or, a replacement, left it) before counting
          began? Yes keeps them (the return, or the replacement's sale, says so); No clears that godown's share */}
      {asked && asking && (
        <BeforeCountAsk
          open
          godown={asked.name}
          office={asked.office}
          group={group}
          pack={pack}
          packs={Number((asking === "in" ? draft.godowns : draft.out)[asked.godownId]) || 0}
          way={asking}
          onYes={() => {
            markEarly(pack.productId, asked.godownId, asking);
            setAsking(null);
          }}
          onNo={() => {
            const key = asking === "in" ? "godowns" : "out";
            setDraft((d) => ({ ...d, [key]: { ...d[key], [asked.godownId]: "" } }));
            setCleared({
              way: asking,
              godownId: asked.godownId,
              text: ts("countingCleared", {
                godown: asked.name,
                kind: asked.office ? "office" : "godown",
              }),
            });
            setAsking(null);
          }}
        />
      )}
    </CardFrame>
  );
}
