import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EditRoute } from "~/components/history/edit-route";
import { PreloadSuccessSound } from "~/components/ui/success-sound";
import { getSession } from "~/lib/session";

export const metadata: Metadata = { title: "Edit · Tejaswi trading company" };

// editing a sale, a purchase or a receipt from History; the admin's only (staff go back to it)
export default async function EditSalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (session!.user.role !== "admin") redirect(`/history/${id}`);
  return (
    <>
      <PreloadSuccessSound />
      <EditRoute id={id} />
    </>
  );
}
