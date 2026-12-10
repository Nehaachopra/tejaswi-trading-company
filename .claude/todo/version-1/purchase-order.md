# Purchase order

Noted 2026-12-11.

- [ ] GST % compulsory on a new product added via purchase order.
  - The new-product card (`apps/web/components/transaction/shared/new-product-card.tsx`) already asks for it, and the
    server (`createProductInputModel`, `packages/services/product/model.ts`) refuses a pack without it; it's saved in
    `product_prices` even with no selling price (`packages/services/product/index.ts`, fromPurchase insert).
  - Still to check: products added from a purchase order before that may have no GST %. Find them, and make the price
    card ask for a GST % (required before Save) when a pack size has none, instead of taking it as 0.
