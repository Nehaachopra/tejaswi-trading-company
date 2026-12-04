"use client";

// a picked ledger as a payment's Paid to shows a party: its name, bold, with its master in a small outlined chip beside
// (more than one: the entity's own kind, then the Type)
// (`tag`: a chip set apart after the Type, "New" on one just added)
export function NameAndType({ name, type, tag }: { name: string; type: string | string[]; tag?: string }) {
  const chips = (Array.isArray(type) ? type : [type]).filter(Boolean);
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
