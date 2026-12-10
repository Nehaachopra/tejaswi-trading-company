import { redirect } from "next/navigation";

// /statements has no page of its own: it opens the Trial balance
export default function StatementsPage() {
  redirect("/statements/trial-balance");
}
