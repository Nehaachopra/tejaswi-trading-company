import {
  Activity,
  BookOpen,
  ClipboardList,
  HandCoins,
  History,
  House,
  Lightbulb,
  type LucideIcon,
  Package,
  Receipt,
  ScrollText,
  Settings,
  Users,
  Warehouse,
} from "lucide-react";

export type Role = "admin" | "staff";

export type NavItem = {
  href: string;
  // key under shell.nav in the translation files
  label:
    | "home"
    | "history"
    | "orders"
    | "stock"
    | "products"
    | "entities"
    | "accounts"
    | "dues"
    | "statements"
    | "gst"
    | "jobs"
    | "settings"
    | "goodToKnow";
  icon: LucideIcon;
  adminOnly?: boolean;
  // on phones: in the bottom bar, in the More sheet, or not at all (Home: the logo goes there)
  place: "bar" | "more" | "none";
  // pages listed under it (Accounts: the six heads); `also` are paths that belong to one, such as a bank
  // account's pages under Asset
  // `exact`: lit only on its own path, not on the pages under it
  children?: { href: string; label: SubLabel; also?: string[]; exact?: boolean }[];
};

// keys under shell.nav.heads
export type SubLabel =
  | HeadLabel
  | "parties"
  | "landlords"
  | "lenders"
  | "banks"
  | "debtors"
  | "creditors"
  | "borrowers"
  | "trialBalance"
  | "tradingAccount"
  | "profitAndLoss"
  | "balanceSheet";

// the six heads (listed under Debit or Credit)
export type HeadLabel = "asset" | "liability" | "income" | "expense" | "profit" | "loss";

// the six heads sit under Debit or Credit; the other pages under a group don't
const HEADS: readonly string[] = ["asset", "liability", "income", "expense", "profit", "loss"];
export const isHead = (label: SubLabel): label is HeadLabel => HEADS.includes(label);

// the side a head's accounts sit on: Asset, Expense and Loss are debit accounts, the rest credit
export const sideOf = (head: HeadLabel) =>
  head === "asset" || head === "expense" || head === "loss" ? "debit" : "credit";

// a group's pages in sections: the heads under Debit (asset, expense, loss), then under Credit (liability, income,
// profit), then the rest without a heading (Opening balances). A group without heads is one section
type Child = NonNullable<NavItem["children"]>[number];
export function bySide(children: Child[]): { side: "debit" | "credit" | null; items: Child[] }[] {
  const heads = (side: "debit" | "credit") =>
    children.filter((c) => isHead(c.label) && sideOf(c.label) === side);
  return [
    { side: "debit" as const, items: heads("debit") },
    { side: "credit" as const, items: heads("credit") },
    { side: null, items: children.filter((c) => !isHead(c.label)) },
  ].filter((g) => g.items.length > 0);
}

// every page the shell links to, in sidebar order; New transaction (/transaction) has its own button
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "home", icon: House, place: "none" },
  // in More on a phone (Products has its place in the bar)
  { href: "/history", label: "history", icon: History, place: "more" },
  { href: "/stock", label: "stock", icon: Warehouse, place: "bar" },
  { href: "/order", label: "orders", icon: ClipboardList, place: "bar" },
  // products, by category (each category edited from its heading); in the bar on a phone, for the admin
  { href: "/product", label: "products", icon: Package, adminOnly: true, place: "bar" },
  // the people and accounts the business deals with, all on one page, added and edited there (Accounts shows their
  // ledgers)
  {
    href: "/entities",
    label: "entities",
    icon: Users,
    adminOnly: true,
    place: "more",
  },
  {
    href: "/account",
    label: "accounts",
    icon: BookOpen,
    adminOnly: true,
    place: "more",
    children: [
      {
        href: "/account/asset",
        label: "asset",
        also: ["/account/bank", "/account/debtor", "/account/debtor-creditor", "/account/parties"],
      },
      { href: "/account/liability", label: "liability", also: ["/account/creditor"] },
      { href: "/account/income", label: "income" },
      { href: "/account/expense", label: "expense" },
      { href: "/account/profit", label: "profit" },
      { href: "/account/loss", label: "loss" },
    ],
  },
  // what's owed both ways, a page each: debtors, creditors, lenders (loans taken) and borrowers (loans given)
  {
    href: "/dues",
    label: "dues",
    icon: HandCoins,
    adminOnly: true,
    place: "more",
    children: [
      { href: "/dues/debtor", label: "debtors" },
      { href: "/dues/creditor", label: "creditors" },
      { href: "/dues/loanTaken", label: "lenders" },
      { href: "/dues/loanGiven", label: "borrowers" },
    ],
  },
  // the books' statements, a page each
  {
    href: "/statements",
    label: "statements",
    icon: ScrollText,
    adminOnly: true,
    place: "more",
    children: [
      { href: "/statements/trial-balance", label: "trialBalance" },
      { href: "/statements/trading-account", label: "tradingAccount" },
      { href: "/statements/profit-and-loss", label: "profitAndLoss" },
      { href: "/statements/balance-sheet", label: "balanceSheet" },
    ],
  },
  { href: "/gst", label: "gst", icon: Receipt, adminOnly: true, place: "more" },
  { href: "/jobs", label: "jobs", icon: Activity, adminOnly: true, place: "more" },
  { href: "/settings", label: "settings", icon: Settings, adminOnly: true, place: "more" },
  // how things work and the rules behind them, a card each (Stock count first), for everyone
  { href: "/good-to-know", label: "goodToKnow", icon: Lightbulb, place: "more" },
];

export const NEW_TRANSACTION_HREF = "/transaction";

// how wide the app gets on a wide screen: 1440px, centred (the header's contents, the sidebar and the page)
export const SHELL_WIDTH = "mx-auto w-full max-w-[90rem]";

// staff never see admin-only pages
export const navFor = (role: Role) =>
  NAV_ITEMS.filter((item) => !item.adminOnly || role === "admin");

// a page under an item lights up on its own path and on the paths that belong to it
export const isSubCurrent = (child: NonNullable<NavItem["children"]>[number], pathname: string) =>
  child.exact
    ? pathname === child.href
    : [child.href, ...(child.also ?? [])].some(
        (href) => pathname === href || pathname.startsWith(`${href}/`),
      );

// Home lights up only on "/"; every other item also for the pages under it (/stock/moves → Stock)
export const isCurrent = (href: string, pathname: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
