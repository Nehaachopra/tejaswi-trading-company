import { transactionEditLogsTable } from "@repo/database/schema";

import type { Tx } from "./engine";
import type { ActorModel } from "./model";

// packs said (on the form) to have left a godown, or come into one, before its count began: noted once in the
// transaction's Edits log as it's saved, each as "godown: item × packs" (History doesn't count it as an edit)
export async function noteBeforeCount(
  tx: Tx,
  transactionId: string,
  actor: ActorModel,
  way: "out" | "in",
  parts: { godownName: string; productName: string; quantity: number }[],
) {
  if (parts.length === 0) return;
  await tx.insert(transactionEditLogsTable).values({
    transactionId,
    editedById: actor.id,
    editedByName: actor.name.slice(0, 30),
    changes: [
      {
        field: way === "out" ? "dispatchedBeforeCount" : "receivedBeforeCount",
        old: null,
        new: parts.map((p) => `${p.godownName}: ${p.productName} × ${p.quantity}`),
      },
    ],
  });
}
