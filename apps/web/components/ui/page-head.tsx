import type { ReactNode } from "react";

// a page's head on an ivory card (a godown's page, a godown being counted): first the name, a word before it (Godown /
// Office), its tags and a status on the right; then whatever the page puts under it (insights, buttons), if anything.
// No name (the Stock page, its name for screen readers only): just what it holds
export function PageHead({
  kind,
  name,
  tags,
  status,
  children,
}: {
  // the word before the name, smaller
  kind?: string;
  name?: string;
  // beside the name (Main, Being counted, Inactive)
  tags?: ReactNode;
  // at the row's right end (a count's Counting / Counted)
  status?: ReactNode;
  // under the name row: insights, buttons
  children?: ReactNode;
}) {
  return (
    <div className="on-ivory flex flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut">
      {/* the name row, when there's a name */}
      {name && (
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex min-w-0 items-baseline gap-2 font-heading text-2xl font-bold">
          {kind && <span>{kind}</span>}
          <span>{name}</span>
        </h1>
        {tags}
        {status && <span className="ml-auto">{status}</span>}
      </div>
      )}

      {/* what the page adds under it */}
      {children}
    </div>
  );
}
