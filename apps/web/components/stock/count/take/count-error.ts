import { needsCountLogin } from "~/providers/count-login";

// the server's refusal, as one of counting's messages; no data.code means no answer from the API
export type CountError = "network" | "changed" | "listed" | "login" | "failed";
export function countError(error: unknown): CountError {
  const code = (error as { data?: { code?: string } } | null)?.data?.code;
  if (code === undefined) return "network";
  // nobody signed in to the count any more (its popup asks again)
  if (needsCountLogin(error)) return "login";
  if (code === "PRECONDITION_FAILED" || code === "NOT_FOUND") return "changed";
  if (code === "CONFLICT") return "listed";
  return "failed";
}
