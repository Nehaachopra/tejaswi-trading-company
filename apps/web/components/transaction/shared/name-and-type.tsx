"use client";

// a picked ledger as a payment's Paid to shows a party: its name, bold, with its master in a small outlined chip beside
// (more than one: the entity's own kind, then the Type)
// (`tag`: a chip set apart after the Type, "New" on one just added)
// scrollChips: the chips beside the name scroll sideways when too many (receipt, Others, sale, purchase)
export function NameAndType({
  name,
  type,
  tag,
  scrollChips = false,
}: {
  name: string;
  type: string | string[];
  tag?: string;
  scrollChips?: boolean;
}) {
  const chips = (Array.isArray(type) ? type : [type]).filter(Boolean);
  if (scrollChips)
    return (
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="max-w-[60%] shrink-0 truncate font-heading text-base font-bold">{name}</span>
        {/* (too many to fit: they scroll sideways, as a product card's pack sizes) */}
        <span className="flex min-w-0 touch-pan-x items-center gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex-1">
          {chips.map((c) => (
            <span key={c} className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
              {c}
            </span>
          ))}
          {tag && <span className="ml-2 shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">{tag}</span>}
        </span>
      </span>
    );
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-center gap-2">
        <span className="min-w-0 truncate font-heading text-base font-bold">{name}</span>
        {chips.map((c) => (
          <span key={c} className="shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
            {c}
          </span>
        ))}
        {/* (something just added: "New" after its Type, set apart) */}
        {tag && <span className="ml-2 shrink-0 rounded-control border border-current/40 px-1.5 py-0.5 text-xs">{tag}</span>}
      </span>
    </span>
  );
}
