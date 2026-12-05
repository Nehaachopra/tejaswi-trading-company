"use client";

import { trpc } from "~/trpc/client";

// the server's refusal when nobody is counting on this device (the hour ran out): the count login is asked again
export const COUNT_LOGIN_NEEDED = "COUNT_LOGIN_NEEDED";
export const needsCountLogin = (error: unknown) =>
  (error as { message?: string } | null)?.message === COUNT_LOGIN_NEEDED;

// who is counting on this device (nobody: not signed in to the count, or the hour ran out); checked again every minute
export function useCountLogin() {
  const q = trpc.auth.countLogin.useQuery(undefined, { refetchInterval: 60_000 });
  return { counter: q.data?.counter ?? null, loading: q.isPending, loadFailed: q.isError };
}

// everyone who can log in, to pick who is counting (asked only while the popup is open)
export function useCountPeople(enabled: boolean) {
  const q = trpc.auth.countPeople.useQuery(undefined, { enabled });
  return { people: q.data ?? [], loading: q.isPending, loadFailed: q.isError };
}

// the count login's calls: a code to the person picked, then their code checked (signed in to the count for an hour);
// and, after a count refused for want of it, the login read again so its popup shows
export function useCountLoginActions() {
  const utils = trpc.useUtils();
  const request = trpc.auth.requestCountOtp.useMutation();
  const verify = trpc.auth.verifyCountOtp.useMutation({
    onSuccess: (data) => utils.auth.countLogin.setData(undefined, data),
  });
  return {
    sendCode: request.mutateAsync,
    sending: request.isPending,
    verifyCode: verify.mutateAsync,
    verifying: verify.isPending,
    loginLost: () => void utils.auth.countLogin.invalidate(),
  };
}
