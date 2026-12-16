// the one look every page shares: change it here, never page by page

// a page: the same width and the same left edge everywhere (a form adds more room below with its own pb)
export const PAGE = "mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6";
// a document in History (an invoice, a voucher): as wide as the other pages (Products'), at the bottom room for the bar
export const DOC_PAGE = "mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6";

// the filters' row, staying under the header while the list scrolls
const BAR =
  "z-20 -mx-4 flex flex-wrap items-center gap-2 bg-chestnut px-4 py-2 sm:-mx-6 sm:flex-nowrap sm:px-6";
export const FILTER_BAR = `sticky top-16 ${BAR}`;
// the same row on a page with tabs that stay too: just under them
export const FILTER_BAR_UNDER_TABS = `sticky top-[6.8125rem] ${BAR}`;

// a list page's bar in two rows (the Entities pages): the name and count, then the search and filters on the right;
// + Add under them; a line under it all, before the cards start. It scrolls away with the page (not pinned)
export const FILTER_STACK =
  "-mx-4 flex flex-col gap-2.5 border-b border-ivory/25 px-4 pb-3 pt-2 sm:-mx-6 sm:px-6";
// its search and filters: as tall as + Add, the same soft corner
export const FILTER_CONTROL = "min-h-12 rounded-control";
// one row in it
export const FILTER_ROW = "flex flex-wrap items-center gap-2 sm:flex-nowrap";

// a list's search box on the chestnut page: see-through with a soft ivory edge, brighter while typing; its input
export const SEARCH_BOX =
  "flex min-h-12 w-full min-w-0 items-center gap-2 rounded-control border border-ivory/40 px-3 focus-within:border-ivory";
export const SEARCH_INPUT =
  "min-w-0 flex-1 bg-transparent text-base text-ivory outline-none placeholder:text-ivory/60";

// a dropdown in the filters; the same size as a filter chip
export const FILTER_TRIGGER = "min-h-9 min-w-0 max-w-48 gap-1.5 px-3 text-sm";

// a tile on a hub page (Home, Stock): ivory, its icon above its name, two to a row on a phone and three from sm
export const HUB_TILE =
  "flex min-h-24 flex-col items-center justify-center gap-2 rounded-control bg-ivory p-3 text-center font-heading text-base font-bold text-chestnut";
export const HUB_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3";

// a second button beside + Add on the chestnut page (See moves): see-through with a soft ivory edge; full width on a
// phone
export const QUIET_BUTTON =
  "flex w-full items-center justify-center gap-2 rounded-control border border-ivory/40 px-5 py-3 text-sm font-medium text-ivory transition-colors sm:w-fit";

export const QUIET_ON_IVORY =
  "flex w-full items-center justify-center gap-2 rounded-control border border-chestnut px-5 py-3 text-sm font-medium text-chestnut transition-colors sm:w-fit";

// a list's + Add button on the chestnut page
export const ADD_BUTTON =
  "on-ivory flex w-full items-center justify-center gap-2 rounded-control bg-ivory px-5 py-3 font-heading text-lg font-bold text-chestnut sm:w-fit";

// a + Add button on an ivory card or sheet: ivory too, with a chestnut outline so it reads as a button; full width on
// a phone, like every button
// a page's main action on an ivory card (the Stock page's head): + Add's shape, chestnut
export const MAIN_ON_IVORY =
  "flex w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 py-3 font-heading text-lg font-bold text-ivory sm:w-fit";

export const ADD_ON_IVORY =
  "flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-chestnut bg-ivory px-4 sm:w-auto text-sm font-semibold text-chestnut transition-colors hover:bg-chestnut/[0.06]";

// the small square + beside pack sizes and in a drawer
export const addSquare = (size: "size-8" | "size-11") =>
  `grid ${size} shrink-0 place-items-center rounded-control border border-chestnut bg-ivory text-chestnut transition-colors hover:bg-chestnut/[0.06] aria-busy:opacity-80`;

// picking from a search on an ivory card (a ledger, a party, a landlord, a loan): the search box, its list of matches
// (two columns on a wide screen), each match, + New as the list's last row, and what's picked with its Change. The
// list scrolls inside itself on every screen (about half a phone's height), so the search stays above it and + New
// stays in view at its foot
export const PICK_SEARCH = "relative flex min-h-12 items-center gap-2 px-3";
export const PICK_LIST =
  "flex max-h-[50dvh] flex-col overflow-x-hidden overflow-y-auto overscroll-contain sm:max-h-80";
export const PICK_TWO_COLUMNS = "sm:grid sm:grid-cols-2 sm:content-start sm:gap-x-6";
export const PICK_ROW =
  "flex min-h-12 w-full shrink-0 items-center gap-2 border-b border-chestnut/20 px-1 py-2.5 text-left transition-colors last:border-b-0 hover:bg-chestnut/[0.05]";
export const PICK_NEW =
  "sticky bottom-0 col-span-full mt-auto flex flex-col gap-2 bg-ivory pt-4 sm:flex-row sm:justify-center";
export const PICKED =
  "flex min-h-12 w-full shrink-0 items-center gap-2 rounded-control border-2 border-chestnut bg-chestnut px-3 py-2 text-left text-ivory";

// every icon-only button (arrows, ✕, bin, pencil, Save/Cancel ticks): no border, a soft fill of its own ink on hover
// (chestnut on ivory, ivory on chestnut, red on a red one), faded while it can't be used; its size (size-8 … size-11)
// and any place it sits in are added where it's used
export const ICON_BUTTON =
  "grid shrink-0 place-items-center rounded-control transition-colors hover:bg-current/[0.08] disabled:not-aria-busy:opacity-30 disabled:hover:bg-transparent aria-busy:opacity-80";
// the same look for an icon inside a larger button: it fills when that button (marked `group`) is hovered
export const ICON_SPOT =
  "grid shrink-0 place-items-center rounded-control transition-colors group-hover:bg-current/[0.08]";

// a tag beside a page head's name (a godown's Main, a party's Debtor)
export const HEAD_TAG =
  "shrink-0 rounded-control border border-current px-2 py-0.5 text-xs font-semibold";
