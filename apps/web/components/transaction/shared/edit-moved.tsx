"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  type AlertNames,
  AlertPerson,
  AlertProduct,
  type AlertRow,
  AlertRows,
  ChangeAlert,
} from "~/components/ui/change-alert";

// Two people editing one sale or purchase: while this form was open, another edit of it was saved. At Save each field
// is compared: as this form opened it (`was`), as it's saved now (`theirs`) and as it is here (`yours`). Only they
// changed it: asked once, all together (Accept, or Reject: as it is here). Only this form did: nothing said. Both,
// differently: asked one at a time, as an order's
export type MovedField = {
  key: string;
  label: string;
  // an item's price: its product
  item?: { names: AlertNames; image: string | null };
  was: string;
  theirs: string;
  yours: string;
  // a value as it's read
  show: (value: string) => string;
};
export type Side = "theirs" | "yours";

// why a save was refused: someone else changed the bill since it was opened
export const editMovedBy = (err: unknown) =>
  (err as { message?: string }).message === "EDIT_CHANGED";

// who saved that edit; null: something other than an edit changed it (a return made on it)
type LastEdit = { at: Date | string; byName: string } | null;
export const editorOf = (opened: LastEdit, now: LastEdit) =>
  now && new Date(now.at).getTime() !== (opened && new Date(opened.at).getTime())
    ? now.byName
    : null;

// what's asked of those fields: what only they changed, and what both did
export function movedOf(fields: MovedField[]) {
  const theirs = fields.filter((f) => f.theirs !== f.was);
  return {
    changes: theirs.filter((f) => f.yours === f.was),
    clashes: theirs.filter((f) => f.yours !== f.was && f.yours !== f.theirs),
  };
}
type Moved = ReturnType<typeof movedOf>;

// which of the two each field takes, once answered
export const sideOf = (moved: Moved, accept: boolean, answers: Record<string, Side>) => {
  const taken = new Set(accept ? moved.changes.map((f) => f.key) : []);
  return (key: string): Side => (taken.has(key) ? "theirs" : (answers[key] ?? "yours"));
};

type Asking = {
  kind: "sale" | "purchase" | "receipt" | "payment";
  who: string | null;
  moved: Moved;
  accept: boolean;
  answers: Record<string, Side>;
  // the clash being asked; -1: what only they changed
  at: number;
  // which side each field takes, after the last answer
  done: (side: (key: string) => Side) => void;
};

// the alerts, and starting them. Nothing to ask (only a return was made on it, or both changed the same things alike):
// told that it changed, with one answer
export function useEditMoved() {
  const [asking, setAsking] = useState<Asking | null>(null);
  function ask(a: Pick<Asking, "kind" | "who" | "done"> & { fields: MovedField[] }) {
    const moved = movedOf(a.fields);
    const onlyClashes = moved.changes.length === 0 && moved.clashes.length > 0;
    setAsking({
      kind: a.kind,
      who: a.who,
      done: a.done,
      moved,
      accept: true,
      answers: {},
      at: onlyClashes ? 0 : -1,
    });
  }
  function goOn(a: Asking) {
    if (a.at < a.moved.clashes.length) return setAsking(a);
    setAsking(null);
    a.done(sideOf(a.moved, a.accept, a.answers));
  }
  const clash = asking && asking.at >= 0 ? asking.moved.clashes[asking.at] : null;
  const dialog = !asking ? null : clash ? (
    <ClashAsk
      key={clash.key}
      field={clash}
      who={asking.who}
      onAnswer={(side) =>
        goOn({
          ...asking,
          answers: { ...asking.answers, [clash.key]: side },
          at: asking.at + 1,
        })
      }
    />
  ) : (
    <ChangesAsk
      kind={asking.kind}
      who={asking.who}
      changes={asking.moved.changes}
      onAnswer={(accept) => goOn({ ...asking, accept, at: 0 })}
    />
  );
  return { ask, dialog };
}

// some fields as one person has them: each item as its product, the rest as rows
function Fields({ fields, side }: { fields: MovedField[]; side: Side }) {
  const rowOf = (f: MovedField): AlertRow => ({
    label: f.label,
    was: f.show(f.was),
    now: f.show(f[side]),
  });
  const rest = fields.filter((f) => !f.item);
  return (
    <>
      {fields.map(
        (f) =>
          f.item && (
            <AlertProduct
              key={f.key}
              names={f.item.names}
              image={f.item.image}
              rows={[rowOf(f)]}
            />
          ),
      )}
      {rest.length > 0 && (
        <div className="rounded-control border border-chestnut/15 p-3.5">
          <AlertRows rows={rest.map(rowOf)} />
        </div>
      )}
    </>
  );
}

// what only they changed, all together: Accept or Reject; nothing to show: go and check it
function ChangesAsk({
  kind,
  who,
  changes,
  onAnswer,
}: {
  kind: Asking["kind"];
  who: string | null;
  changes: MovedField[];
  onAnswer: (accept: boolean) => void;
}) {
  const t = useTranslations("transactions.editMoved");
  const to = useTranslations("orders.parallel");
  const name = who ?? to("someone");
  if (changes.length === 0)
    return (
      <ChangeAlert
        heading={t(`${kind}Title`)}
        question={t(`${kind}Check`)}
        yes={{ label: to("continue"), onClick: () => onAnswer(true) }}
      />
    );
  return (
    <ChangeAlert
      heading={t(`${kind}Title`)}
      question={to("keepAsk", { name })}
      yes={{ label: to("accept"), onClick: () => onAnswer(true) }}
      no={{ label: to("reject"), onClick: () => onAnswer(false) }}
    >
      <AlertPerson who={name}>
        <Fields fields={changes} side="theirs" />
      </AlertPerson>
    </ChangeAlert>
  );
}

// a field both changed: a checkbox and who for each person, with what they made it. One is ticked, then Continue
function ClashAsk({
  field,
  who,
  onAnswer,
}: {
  field: MovedField;
  who: string | null;
  onAnswer: (side: Side) => void;
}) {
  const to = useTranslations("orders.parallel");
  const [picked, setPicked] = useState<Side | null>(null);
  // Continue tapped with neither ticked
  const [tried, setTried] = useState(false);
  const missing = tried && picked === null;
  return (
    <ChangeAlert
      heading={to("ask")}
      yes={{ label: to("continue"), onClick: () => (picked ? onAnswer(picked) : setTried(true)) }}
      error={missing ? to("pickOne") : null}
    >
      {(["theirs", "yours"] as const).map((side) => (
        <AlertPerson
          key={side}
          who={side === "yours" ? to("you") : (who ?? to("someone"))}
          checked={picked === side}
          onCheck={(on) => setPicked(on ? side : null)}
          invalid={missing}
        >
          <Fields fields={[field]} side={side} />
        </AlertPerson>
      ))}
    </ChangeAlert>
  );
}
