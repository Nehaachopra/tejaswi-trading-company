"use client";

import { ChevronDown, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { ClearButton } from "~/components/ui/clear-button";
import { Menu, MenuItem } from "~/components/ui/menu";
import { ADD_ON_IVORY, ICON_BUTTON, PICK_NEW } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

// a dropdown on an ivory sheet: the trigger shows the current choice, the panel lists the options. A long list
// (`searchable`) has a search box at the top of the panel that narrows it as you type
export function PickMenu<T extends string | null>({
  label,
  current,
  currentSub,
  currentHint,
  options,
  picked,
  onPick,
  disabled,
  invalid,
  className,
  align = "left",
  matchWidth = false,
  inFlow = false,
  searchable = false,
  searchLabel,
  noMatch,
  onTyped,
  typedLabel,
  openSignal,
  onOpenChange,
  moneyHints = false,
  addLabel,
  onAdd,
  valueEnd = false,
  onSearch,
}: {
  label: string;
  current: string;
  // a second line under the current choice (a bank account's last digits)
  currentSub?: string;
  // beside the current choice, before the arrow
  currentHint?: string;
  // `sub` is a second line under the name, `hint` sits on the right
  // a disabled one shows muted and can't be picked
  // (`onEdit`: a pen on that line, as for one added on a purchase order's row; `onDelete`: a bin beside it, to take
  // that one away)
  options: {
    id: T;
    name: string;
    sub?: string;
    hint?: string;
    disabled?: boolean;
    onEdit?: () => void;
    editLabel?: string;
    onDelete?: () => void;
    deleteLabel?: string;
  }[];
  picked: T;
  onPick: (id: T) => void;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  // which edge of the trigger the panel lines up with
  align?: "left" | "right";
  // the panel exactly as wide as the trigger
  matchWidth?: boolean;
  // the panel pushes what's below it down instead of opening over it
  inFlow?: boolean;
  searchable?: boolean;
  // the search box's placeholder, and what shows when nothing matches
  searchLabel?: string;
  noMatch?: string;
  // a name the list doesn't have: what's typed in the search can be used as it is
  onTyped?: (text: string) => void;
  typedLabel?: (text: string) => string;
  // each new number opens the list (see Menu)
  openSignal?: number;
  // told each time the list opens or closes
  onOpenChange?: (open: boolean) => void;
  // the hints are money (balances): shown large and bold, never muted
  moneyHints?: boolean;
  // something new, the list's last row as a payment's ledger list has it ("+ New ledger"), always in view as it scrolls
  addLabel?: string;
  onAdd?: () => void;
  // the picked value at the right end, beside the ▾ (rows with every value on the right)
  valueEnd?: boolean;
  // told what's typed in the search (a list fetched as it's searched: a bank's branches)
  onSearch?: (text: string) => void;
}) {
  const tc = useTranslations("common");
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();

  // nothing to pick and a + to add one: the + button straight away, in place of the dropdown
  if (options.length === 0 && onAdd && addLabel)
    return (
      <button
        type="button"
        onClick={onAdd}
        aria-invalid={invalid || undefined}
        className={cn(ADD_ON_IVORY, "sm:w-full", invalid && "border-danger text-danger")}
      >
        <Plus className="size-4 shrink-0" aria-hidden /> {addLabel}
      </button>
    );
  const shown =
    needle === ""
      ? options
      : options.filter(
          (o) =>
            o.name.toLowerCase().includes(needle) || (o.hint ?? "").toLowerCase().includes(needle),
        );

  return (
    <Menu
      label={label}
      align={align}
      boxed
      matchWidth={matchWidth}
      // a list with a search box always opens in place, as wide as its box, pushing what's below down (so no edge of a
      // popup or card ever cuts it off)
      inFlow={inFlow || searchable}
      disabled={disabled}
      openSignal={openSignal}
      onOpenChange={onOpenChange}
      triggerClassName={cn(
        "min-h-11 w-full min-w-0 justify-between border-0 px-3 text-sm shadow-[0_0_5px_0] shadow-chestnut/40",
        invalid && "shadow-danger/80",
        className,
      )}
      trigger={
        <>
          <span className={cn("min-w-0 flex-1", valueEnd ? "text-right" : "text-left")}>
            <span className="block truncate">{current}</span>
            {currentSub && (
              <span className="tabular block text-xs font-normal opacity-70">{currentSub}</span>
            )}
          </span>
          {currentHint && <span className="tabular shrink-0 font-semibold">{currentHint}</span>}
          <ChevronDown className="size-4 shrink-0" aria-hidden />
        </>
      }
    >
      {(close) => (
        <>
          {/* the search box stays at the top while the list scrolls under it */}
          {searchable && (
            <label className="sticky -top-1.5 z-10 -mx-1.5 -mt-1.5 mb-1 flex items-center gap-2 border-b border-chestnut/15 bg-ivory px-3 py-2">
              <Search className="size-4 shrink-0" aria-hidden />
              <input
                autoFocus
                type="search"
                value={search}
                maxLength={60}
                onChange={(e) => {
                  setSearch(e.target.value);
                  onSearch?.(e.target.value);
                }}
                onKeyDown={(e) => {
                  // Enter picks the only match
                  if (e.key === "Enter" && shown.length === 1) {
                    e.preventDefault();
                    onPick(shown[0]!.id);
                    setSearch("");
                    close();
                  }
                }}
                placeholder={searchLabel ?? label}
                aria-label={searchLabel ?? label}
                className="min-w-0 flex-1 bg-transparent text-sm text-chestnut outline-none placeholder:text-chestnut/60"
              />
              {search && (
                <ClearButton
                  onClear={() => setSearch("")}
                  label={tc("clearSearch")}
                  surface="ivory"
                />
              )}
            </label>
          )}
          {/* a long list shows its first 100; the search reaches the rest. Each choice is a rounded row with room
              around it and a small gap between */}
          {shown.slice(0, 100).map((option) =>
            option.onEdit ? (
              // one with a pen: the choice, and the pen (and the bin) on its right
              <div
                key={option.id ?? "none"}
                className="flex items-center gap-1 [&+&]:mt-1 [*+&]:mt-1"
              >
                <div className="min-w-0 flex-1">
                  <MenuItem
                    selected={picked === option.id}
                    disabled={option.disabled}
                    className="py-2.5 [&+&]:mt-1"
                    onClick={() => {
                      onPick(option.id);
                      setSearch("");
                      close();
                    }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{option.name}</span>
                      {option.sub && (
                        <span className="tabular block text-xs opacity-70">{option.sub}</span>
                      )}
                    </span>
                    {option.hint && (
                      <span
                        className={cn(
                          "tabular shrink-0",
                          moneyHints ? "font-heading text-lg font-bold" : "text-xs opacity-70",
                        )}
                      >
                        {option.hint}
                      </span>
                    )}
                  </MenuItem>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    close();
                    option.onEdit!();
                  }}
                  aria-label={option.editLabel}
                  title={option.editLabel}
                  className={cn(ICON_BUTTON, "size-10 shrink-0")}
                >
                  <Pencil className="size-4" aria-hidden />
                </button>
                {option.onDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      close();
                      option.onDelete!();
                    }}
                    aria-label={option.deleteLabel}
                    title={option.deleteLabel}
                    className={cn(ICON_BUTTON, "size-10 shrink-0 text-danger")}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                )}
              </div>
            ) : (
              <MenuItem
                key={option.id ?? "none"}
                selected={picked === option.id}
                disabled={option.disabled}
                className="py-2.5 [&+&]:mt-1"
                onClick={() => {
                  onPick(option.id);
                  setSearch("");
                  close();
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{option.name}</span>
                  {option.sub && (
                    <span className="tabular block text-xs opacity-70">{option.sub}</span>
                  )}
                </span>
                {option.hint && (
                  <span
                    className={cn(
                      "tabular shrink-0",
                      moneyHints ? "font-heading text-lg font-bold" : "text-xs opacity-70",
                    )}
                  >
                    {option.hint}
                  </span>
                )}
              </MenuItem>
            ),
          )}
          {shown.length === 0 && !onTyped && <p className="px-3 py-3 text-sm">{noMatch ?? "—"}</p>}
          {onTyped && needle !== "" && !options.some((o) => o.name.toLowerCase() === needle) && (
            <MenuItem
              onClick={() => {
                onTyped(search.trim());
                setSearch("");
                close();
              }}
            >
              <span className="flex-1 truncate font-semibold">
                {typedLabel?.(search.trim()) ?? search.trim()}
              </span>
            </MenuItem>
          )}
          {shown.length > 100 && <p className="px-3 py-2 text-xs">{`+${shown.length - 100}`}</p>}
          {onAdd && addLabel && (
            <div className={cn(PICK_NEW, "pb-1 pt-3")}>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  close();
                  onAdd();
                }}
                className={ADD_ON_IVORY}
              >
                <Plus className="size-4" aria-hidden /> {addLabel}
              </button>
            </div>
          )}
        </>
      )}
    </Menu>
  );
}
