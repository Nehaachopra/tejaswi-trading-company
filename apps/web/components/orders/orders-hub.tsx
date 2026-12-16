"use client";

import { ClipboardCheck, ClipboardList } from "lucide-react";
import Link from "~/components/ui/app-link";
import { TileArrow } from "~/components/ui/tile-arrow";
import { useTranslations } from "next-intl";

import { PAGE } from "~/components/ui/page-styles";
import { usePurchaseOrders, useSaleOrders } from "~/providers/orders";

// /order: a tile each for Sale orders and Purchase orders (the admin's), the same on a phone and a wide screen; each
// shows its icon on top, how many are pending and, like an order card, an arrow at the right end of its bottom row
export function OrdersHub({ isAdmin }: { isAdmin: boolean }) {
  const tl = useTranslations("orders.list");
  const sales = useSaleOrders({ status: "pending" }, true);
  const purchases = usePurchaseOrders({ status: "pending" }, isAdmin);

  const tiles = [
    {
      href: "/order/sale",
      icon: ClipboardList,
      name: tl("saleOrders"),
      pending: sales.orders?.length,
    },
    ...(isAdmin
      ? [
          {
            href: "/order/purchase",
            icon: ClipboardCheck,
            name: tl("purchaseOrders"),
            pending: purchases.orders?.length,
          },
        ]
      : []),
  ];

  return (
    <main className={`${PAGE} pb-16`}>
      <h1 className="sr-only">{tl("title")}</h1>

      {/* the tiles, in History's column: the icon, the name, then Pending with its count and the arrow */}
      <ul className="mx-auto grid w-full max-w-2xl gap-3 sm:grid-cols-2">
        {tiles.map((tile) => (
          <li key={tile.href}>
            <Link
              href={tile.href}
              className="tile-link on-ivory flex flex-col gap-2.5 rounded-control bg-ivory p-3.5 text-chestnut"
            >
              {/* its icon (as on Home's tile), the name under it */}
              <tile.icon className="size-7" aria-hidden />
              <span className="font-heading text-lg font-bold">{tile.name}</span>
              <span className="flex min-h-9 items-center justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
                <span className="flex items-baseline gap-2">
                  <span className="opacity-70">{tl("statuses.pending")}</span>
                  <span className="tabular font-semibold">{tile.pending ?? "–"}</span>
                </span>
                <TileArrow className="opacity-60" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
