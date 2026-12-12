import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  addOrderBrandInputModel,
  createPurchaseOrderInputModel,
  listPurchaseOrdersInputModel,
  purchaseOrderIdInputModel,
  purchaseOrderModel,
  purchaseOrderShareKeyModel,
  purchaseOrderSummaryModel,
  sharedPurchaseOrderInputModel,
  sharedPurchaseOrderModel,
  supplierPhoneInputModel,
  updatePurchaseOrderInputModel,
  waitingItemModel,
} from "@repo/services/purchase-order/model";
import {
  createSaleOrderInputModel,
  customerPhoneInputModel,
  listSaleOrdersInputModel,
  saleOrderIdInputModel,
  saleOrderModel,
  saleOrderSummaryModel,
  sharedSaleOrderInputModel,
  sharedSaleOrderModel,
  updateSaleOrderInputModel,
} from "@repo/services/sale-order/model";
import { opensOrder, opensSaleOrder, orderKey, saleOrderKey } from "@repo/services/transaction/share-link";

import { purchaseOrderService, saleOrderService } from "../../services";
import { limitSaves, onceFor } from "../../guards";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../../trpc";

// Purchase orders: what we've asked a supplier for; the admin's only
const purchaseOrderRouter = router({
  list: adminProcedure
    .meta({ openapi: { method: "GET", path: "/orders/purchase", tags: ["orders"] } })
    .input(listPurchaseOrdersInputModel)
    .output(z.array(purchaseOrderSummaryModel))
    .query(({ input }) => purchaseOrderService.list(input)),

  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/orders/purchase/{id}", tags: ["orders"] } })
    .input(purchaseOrderIdInputModel)
    .output(purchaseOrderModel)
    .query(({ input }) => purchaseOrderService.get(input)),

  // the items pending orders wait for that have no product yet: a new order's dropdowns offer them too
  waiting: adminProcedure
    .meta({ openapi: { method: "GET", path: "/orders/purchase/waiting", tags: ["orders"] } })
    .input(z.void())
    .output(z.array(waitingItemModel))
    .query(() => purchaseOrderService.waiting()),

  // goods arrived for an item with no product: its brand and GST %, from the bill
  addBrand: adminProcedure
    .meta({ openapi: { method: "POST", path: "/orders/purchase/brand", tags: ["orders"] } })
    .input(addOrderBrandInputModel)
    .output(z.object({ productId: z.string().uuid() }))
    .mutation(({ ctx, input }) => purchaseOrderService.addBrand(input, ctx.session.user)),

  // a second save with the same key (a retry, a double tap) gets the first one's result
  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/orders/purchase", tags: ["orders"] } })
    .input(createPurchaseOrderInputModel)
    .output(purchaseOrderModel)
    .mutation(({ ctx, input }) => {
      limitSaves(ctx.session.user.id);
      const save = () => purchaseOrderService.create(input, ctx.session.user);
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // while pending
  update: adminProcedure
    .meta({ openapi: { method: "POST", path: "/orders/purchase/{id}", tags: ["orders"] } })
    .input(updatePurchaseOrderInputModel)
    .output(purchaseOrderModel)
    .mutation(({ ctx, input }) => purchaseOrderService.update(input, ctx.session.user)),

  // the order as a document, headed with our details, with the supplier's address and phone
  document: adminProcedure
    .meta({ openapi: { method: "GET", path: "/orders/purchase/{id}/document", tags: ["orders"] } })
    .input(purchaseOrderIdInputModel)
    .output(sharedPurchaseOrderModel)
    .query(({ input }) => purchaseOrderService.document(input)),

  // the order as first placed (its edits undone), as a document: History's Original beside Ordered
  original: adminProcedure
    .meta({ openapi: { method: "GET", path: "/orders/purchase/{id}/original", tags: ["orders"] } })
    .input(purchaseOrderIdInputModel)
    .output(sharedPurchaseOrderModel)
    .query(({ input }) => purchaseOrderService.original(input)),

  // the supplier's WhatsApp number typed when sharing, kept on the supplier if they have none
  saveSupplierPhone: adminProcedure
    .meta({ openapi: { method: "POST", path: "/orders/purchase/{id}/supplier-phone", tags: ["orders"] } })
    .input(supplierPhoneInputModel)
    .output(z.void())
    .mutation(({ input }) => purchaseOrderService.saveSupplierPhone(input)),

  // the key for its link, to share it with the supplier on WhatsApp
  shareKey: adminProcedure
    .meta({ openapi: { method: "GET", path: "/orders/purchase/{id}/share-key", tags: ["orders"] } })
    .input(purchaseOrderIdInputModel)
    .output(purchaseOrderShareKeyModel)
    .query(({ input }) => ({ key: orderKey(input.id) })),

  // the order from a shared link, for the supplier: no login, only with the key from that link
  shared: publicProcedure
    .meta({ openapi: { method: "GET", path: "/orders/purchase/{id}/shared", tags: ["orders"] } })
    .input(sharedPurchaseOrderInputModel)
    .output(sharedPurchaseOrderModel)
    .query(({ input }) => {
      if (!opensOrder(input.id, input.key)) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
      return purchaseOrderService.document({ id: input.id });
    }),

  // while pending; what already arrived stays bought
  cancel: adminProcedure
    .meta({ openapi: { method: "POST", path: "/orders/purchase/{id}/cancel", tags: ["orders"] } })
    .input(purchaseOrderIdInputModel)
    .output(purchaseOrderModel)
    .mutation(({ ctx, input }) => purchaseOrderService.cancel(input, ctx.session.user)),
});

// Sale orders: what a customer has asked us for, its quantities held back from stock; admin and staff take them, the
// admin cancels
const saleOrderRouter = router({
  // a second save with the same key (a retry, a double tap) gets the first one's result
  create: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/orders/sale", tags: ["orders"] } })
    .input(createSaleOrderInputModel)
    .output(saleOrderModel)
    .mutation(({ ctx, input }) => {
      limitSaves(ctx.session.user.id);
      const save = () => saleOrderService.create(input, ctx.session.user);
      return input.saveKey ? onceFor(ctx.session.user.id, input.saveKey, save) : save();
    }),

  // newest first, by status, customer and days ordered
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/orders/sale", tags: ["orders"] } })
    .input(listSaleOrdersInputModel)
    .output(z.array(saleOrderSummaryModel))
    .query(({ input }) => saleOrderService.list(input)),

  get: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/orders/sale/{id}", tags: ["orders"] } })
    .input(saleOrderIdInputModel)
    .output(saleOrderModel)
    .query(({ input }) => saleOrderService.get(input)),

  // the order as a document, headed with our details, with the customer's address
  document: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/orders/sale/{id}/document", tags: ["orders"] } })
    .input(saleOrderIdInputModel)
    .output(sharedSaleOrderModel)
    .query(({ input }) => saleOrderService.document(input)),

  // the order as first placed (its edits undone), as a document: History's Download on Ordered
  original: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/orders/sale/{id}/original", tags: ["orders"] } })
    .input(saleOrderIdInputModel)
    .output(sharedSaleOrderModel)
    .query(({ input }) => saleOrderService.original(input)),

  // the customer's WhatsApp number typed when sharing, kept on the customer (or the order) if they have none
  saveCustomerPhone: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/orders/sale/{id}/customer-phone", tags: ["orders"] } })
    .input(customerPhoneInputModel)
    .output(z.void())
    .mutation(({ input }) => saleOrderService.saveCustomerPhone(input)),

  // the key for its link, to share it with the customer on WhatsApp
  shareKey: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/orders/sale/{id}/share-key", tags: ["orders"] } })
    .input(saleOrderIdInputModel)
    .output(purchaseOrderShareKeyModel)
    .query(({ input }) => ({ key: saleOrderKey(input.id) })),

  // the order from a shared link, for the customer: no login, only with the key from that link
  shared: publicProcedure
    .meta({ openapi: { method: "GET", path: "/orders/sale/{id}/shared", tags: ["orders"] } })
    .input(sharedSaleOrderInputModel)
    .output(sharedSaleOrderModel)
    .query(({ input }) => {
      if (!opensSaleOrder(input.id, input.key)) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found." });
      return saleOrderService.document({ id: input.id });
    }),

  // while pending, the admin's: what it held back is held again for the new quantities
  update: adminProcedure
    .meta({ openapi: { method: "POST", path: "/orders/sale/{id}", tags: ["orders"] } })
    .input(updateSaleOrderInputModel)
    .output(saleOrderModel)
    .mutation(({ ctx, input }) => saleOrderService.update(input, ctx.session.user)),

  // while pending; what it held back goes back to stock
  cancel: adminProcedure
    .meta({ openapi: { method: "POST", path: "/orders/sale/{id}/cancel", tags: ["orders"] } })
    .input(saleOrderIdInputModel)
    .output(saleOrderModel)
    .mutation(({ ctx, input }) => saleOrderService.cancel(input, ctx.session.user)),
});

export const ordersRouter = router({
  purchase: purchaseOrderRouter,
  sale: saleOrderRouter,
});
