import {
  authSessionModel,
  countLoginModel,
  countPersonModel,
  requestCountOtpInputModel,
  verifyCountOtpInputModel,
  requestOtpInputModel,
  requestOtpOutputModel,
  verifyOtpInputModel,
} from "@repo/services/auth/model";
import { SESSION_TTL_SECONDS } from "@repo/services/auth";

import { SESSION_COOKIE } from "../../context";
import { z, zodNoInputMutationModel, zodUndefinedModel } from "../../schema";
import { protectedProcedure, publicProcedure, router } from "../../trpc";
import { authService } from "../../services";

// the session token only ever travels in this cookie; scripts on the page can't read it
const cookieOptions = {
  httpOnly: true,
  secure: (process.env.NODE_ENV as string) === "prod",
  sameSite: "lax" as const,
  path: "/",
};

export const authRouter = router({
  requestOtp: publicProcedure
    .meta({ openapi: { method: "POST", path: "/auth/otp", tags: ["auth"] } })
    .input(requestOtpInputModel)
    .output(requestOtpOutputModel)
    .mutation(({ input }) => authService.requestOtp(input)),

  verifyOtp: publicProcedure
    .meta({ openapi: { method: "POST", path: "/auth/otp/verify", tags: ["auth"] } })
    .input(verifyOtpInputModel)
    .output(authSessionModel)
    .mutation(async ({ ctx, input }) => {
      const { token, session } = await authService.verifyOtp(input, ctx.client);
      ctx.res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_TTL_SECONDS * 1000 });
      return session;
    }),

  me: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/auth/me", tags: ["auth"] } })
    .input(zodUndefinedModel)
    .output(authSessionModel)
    .query(({ ctx }) => ctx.session),

  // stock count login: pick who is counting, a code goes to their phone, and this device counts as them for an hour
  countPeople: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/auth/count/people", tags: ["auth"] } })
    .input(zodUndefinedModel)
    .output(z.array(countPersonModel))
    .query(() => authService.countPeople()),

  countLogin: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/auth/count", tags: ["auth"] } })
    .input(zodUndefinedModel)
    .output(countLoginModel)
    .query(({ ctx }) => authService.countLogin(ctx.session.sessionId)),

  requestCountOtp: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/auth/count/otp", tags: ["auth"] } })
    .input(requestCountOtpInputModel)
    .output(requestOtpOutputModel)
    .mutation(({ input }) => authService.requestCountOtp(input.userId)),

  verifyCountOtp: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/auth/count/otp/verify", tags: ["auth"] } })
    .input(verifyCountOtpInputModel)
    .output(countLoginModel)
    .mutation(({ ctx, input }) => authService.verifyCountOtp(input, ctx.session.sessionId)),

  logout: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/auth/logout", tags: ["auth"] } })
    .input(zodNoInputMutationModel)
    .output(z.object({ success: z.literal(true) }))
    .mutation(async ({ ctx }) => {
      await authService.logout(ctx.session.sessionId);
      ctx.res.clearCookie(SESSION_COOKIE, cookieOptions);
      return { success: true as const };
    }),
});
