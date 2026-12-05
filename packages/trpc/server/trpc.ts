import { initTRPC, TRPCError } from "@trpc/server";
import { OpenApiMeta } from "trpc-to-openapi";

import { createContext } from "./context";
import { type LiveNote, publishChange } from "./live";
import { authService } from "./services";

// tRPC only hides stack traces when NODE_ENV is "production"; this app uses "prod"
export const tRPCContext = initTRPC
  .meta<OpenApiMeta>()
  .context<typeof createContext>()
  .create({
    isDev: process.env.NODE_ENV === "development",
    // live updates: a ping every 15 s keeps the stream open through proxies; the browser reconnects
    // on its own if it drops
    sse: { ping: { enabled: true, intervalMs: 15_000 }, client: { reconnectAfterInactivityMs: 40_000 } },
  });

export const router = tRPCContext.router;

// after a change succeeds, tell every open tab which part of the app changed, so it refreshes what it shows
// (a procedure may leave a note for the other screens in ctx.live.note)
const announceChanges = tRPCContext.middleware(async ({ ctx, type, path, next }) => {
  const live: { note?: LiveNote } = {};
  const result = await next({ ctx: { live } });
  if (type === "mutation" && result.ok) {
    const tab = ctx.req.headers["x-tab-id"];
    publishChange({ scope: path.split(".")[0]!, path, tabId: typeof tab === "string" ? tab.slice(0, 64) : null, note: live.note });
  }
  return result;
});

export const publicProcedure = tRPCContext.procedure.use(announceChanges);

// valid, unrevoked session of an active user
export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.session) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Please log in." });
  }
  return next({ ctx: { session: ctx.session } });
});

// stock count work: the person who verified as counting on this device, within the hour (each call starts it again)
export const countProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const counter = await authService.touchCount(ctx.session.sessionId);
  return next({ ctx: { counter } });
});

// resolving a count's mismatch: the person signed in to the stock count is an admin
export async function countAdmin(sessionId: string) {
  const counter = await authService.touchCount(sessionId);
  if (counter.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an admin resolves a mismatch." });
  return counter;
}

export const countAdminProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const counter = await countAdmin(ctx.session.sessionId);
  return next({ ctx: { counter } });
});

export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.session.user.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Admins only." });
  }
  return next();
});

// /admin/* work: admin who verified a passkey within the elevation window
export const elevatedProcedure = adminProcedure.use(({ ctx, next }) => {
  const until = ctx.session.elevatedUntil;
  if (!until || until.getTime() <= Date.now()) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Verify your passkey to continue." });
  }
  return next();
});
