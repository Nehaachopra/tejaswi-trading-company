import { money } from "../done/voucher";

// the WhatsApp link that sends a sale's invoice to its customer: their chat (by the phone kept on the sale) with a
// message ready to send, the invoice number, the amount and the link that opens the invoice without a login. Used by
// the invoice page and the sale's success card
export function saleWhatsAppHref(
  d: { transactionId: string; assignedId: string; total: number; company: { name: string }; buyer: { phone: string | null } },
  key: string,
  message: (values: { number: string; amount: string; company: string; url: string }) => string,
) {
  const url = `${window.location.origin}/voucher/sale/${d.transactionId}?k=${encodeURIComponent(key)}`;
  const text = message({ number: d.assignedId, amount: money(d.total), company: d.company.name, url });
  const to = d.buyer.phone ? `91${d.buyer.phone.replace(/\D/g, "").slice(-10)}` : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
