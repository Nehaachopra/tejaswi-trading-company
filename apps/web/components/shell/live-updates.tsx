"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef } from "react";

import { toast } from "~/components/ui/toast";
import { refreshScope } from "~/lib/refresh-scope";
import { useLiveChanges } from "~/providers/session";

// keeps every signed-in page live: when someone else (or another tab) changes something, the queries for that part of
// the app refetch (this tab's own saves do the same, in providers/global.tsx)
export function LiveUpdates() {
  const queryClient = useQueryClient();
  const started = useRef(false);
  const t = useTranslations("stock.count.take");
  // (read in the handler, which the subscription keeps from its first render)
  const path = useRef("");
  path.current = usePathname();

  useLiveChanges({
    // after a reconnect (sleep, lost network), changes may have been missed: refresh everything once
    onStarted: () => {
      if (started.current) void queryClient.invalidateQueries();
      started.current = true;
    },
    onData: ({ scope, note }) => {
      refreshScope(queryClient, scope);
      // someone else typed a count: said on the stock count's own screens, as a plain note
      if (note && path.current.startsWith("/stock/count")) toast.info(t("updatedBy", note), `count-${note.godownId}-${note.person}-${note.product}`);
    },
  });

  return null;
}
