import { on } from "node:events";

import { dispatchLeftInputModel, dispatchOpenInputModel } from "@repo/services/dispatching/model";

import { type LiveChange, liveBus } from "../../live";
import { z } from "../../schema";
import { dispatchingService } from "../../services";
import { protectedProcedure, router } from "../../trpc";

export const liveRouter = router({
  // the live stream (server-sent events): which part of the app changed, as it happens; changes this tab
  // made itself are left out. Signals only, never data: each tab refetches what it shows. Not in OpenAPI
  changes: protectedProcedure.input(z.object({ tabId: z.string().max(64) })).subscription(async function* ({ input, signal }) {
    for await (const [change] of on(liveBus, "change", { signal }) as AsyncIterable<[LiveChange]>) {
      if (change.tabId !== input.tabId) yield { scope: change.scope, path: change.path };
    }
  }),

  // who is dispatching which sale order now
  dispatching: protectedProcedure.query(() => dispatchingService.now()),
  // a dispatch is open in this tab (said when it opens and every 30 seconds), and it was saved, left or closed
  dispatchOpen: protectedProcedure
    .input(dispatchOpenInputModel)
    .mutation(({ ctx, input }) => dispatchingService.opened(input, ctx.session.user)),
  dispatchLeft: protectedProcedure
    .input(dispatchLeftInputModel)
    .mutation(({ ctx, input }) => dispatchingService.left(input, ctx.session.user.id)),
});
