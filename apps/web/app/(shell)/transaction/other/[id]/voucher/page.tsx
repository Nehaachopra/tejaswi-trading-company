import type { Metadata } from "next";

import { OtherVoucher } from "~/components/history/other-voucher";

export const metadata: Metadata = { title: "Journal voucher · Tejaswi trading company" };

// an Others entry's journal voucher, opened from its success card, to print or save as a PDF; the admin's only
export default async function OtherVoucherPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OtherVoucher id={id} />;
}
