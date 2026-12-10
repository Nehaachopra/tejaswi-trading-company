import {
  categoryModel,
  createCategoryInputModel,
  createSubCategoryInputModel,
  deleteCategoryInputModel,
  deleteSubCategoryInputModel,
  listCategoriesInputModel,
  renameInputModel,
  setActiveInputModel,
} from "@repo/services/category/model";
import {
  costHistoryInputModel,
  costHistoryModel,
  createProductInputModel,
  deleteProductsInputModel,
  listProductsInputModel,
  priceHistoryInputModel,
  priceHistoryModel,
  productGroupModel,
  productIdInputModel,
  productOpeningModel,
  setProductsActiveInputModel,
  updateDetailsInputModel,
  updatePriceInputModel,
} from "@repo/services/product/model";
import {
  createGodownInputModel,
  godownIdInputModel,
  godownModel,
  godownSummaryModel,
  listGodownsInputModel,
  setGodownActiveInputModel,
  updateGodownInputModel,
} from "@repo/services/godown/model";
import {
  godownStockModel,
  listMovesInputModel,
  moveMonthModel,
  moveStockInputModel,
  productStockInputModel,
  productStockModel,
  stockMoveModel,
} from "@repo/services/stock/model";

import { z } from "../../schema";
import { adminProcedure, countAdminProcedure, countProcedure, protectedProcedure, router } from "../../trpc";
import {
  countDayInputModel,
  countLineInputModel,
  countLineToSettleModel,
  countDayModel,
  countDayStatusModel,
  countMonthInputModel,
  addCountProductInputModel,
  countGodownInputModel,
  countingGodownModel,
  setCountInputModel,
  removeCountProductInputModel,
  takeCountModel,
  resolveCountLineInputModel,
  resolvedCountLineModel,
  todayCountModel,
} from "@repo/services/stock-count/model";
import { categoryService, godownService, productService, stockCountService, stockService } from "../../services";

const categoryRowModel = z.object({ id: z.string().uuid(), name: z.string(), isActive: z.boolean() });

const subCategoryRowModel = categoryRowModel.extend({ categoryId: z.string().uuid() });

// categories and sub-categories come first: a product is always created under existing ones
const categoryRouter = router({
  // staff read them too, to take sale orders
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/categories", tags: ["inventory"] } })
    .input(listCategoriesInputModel)
    .output(z.array(categoryModel))
    .query(({ input }) => categoryService.list(input)),

  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/categories", tags: ["inventory"] } })
    .input(createCategoryInputModel)
    .output(categoryRowModel)
    .mutation(({ input }) => categoryService.createCategory(input)),

  rename: adminProcedure
    .meta({ openapi: { method: "PATCH", path: "/inventory/categories/{id}", tags: ["inventory"] } })
    .input(renameInputModel)
    .output(categoryRowModel)
    .mutation(({ input }) => categoryService.renameCategory(input)),

  setActive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/categories/{id}/active", tags: ["inventory"] } })
    .input(setActiveInputModel)
    .output(categoryRowModel)
    .mutation(({ input }) => categoryService.setCategoryActive(input)),

  // only an empty category: no sub-categories and no products, active or not
  delete: adminProcedure
    .meta({ openapi: { method: "DELETE", path: "/inventory/categories/{id}", tags: ["inventory"] } })
    .input(deleteCategoryInputModel)
    .output(z.object({ success: z.literal(true) }))
    .mutation(({ input }) => categoryService.deleteCategory(input)),
});

const subCategoryRouter = router({
  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/sub-categories", tags: ["inventory"] } })
    .input(createSubCategoryInputModel)
    .output(subCategoryRowModel)
    .mutation(({ input }) => categoryService.createSubCategory(input)),

  rename: adminProcedure
    .meta({ openapi: { method: "PATCH", path: "/inventory/sub-categories/{id}", tags: ["inventory"] } })
    .input(renameInputModel)
    .output(subCategoryRowModel)
    .mutation(({ input }) => categoryService.renameSubCategory(input)),

  setActive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/sub-categories/{id}/active", tags: ["inventory"] } })
    .input(setActiveInputModel)
    .output(subCategoryRowModel)
    .mutation(({ input }) => categoryService.setSubCategoryActive(input)),


  // only a sub-category without products, active or not
  delete: adminProcedure
    .meta({ openapi: { method: "DELETE", path: "/inventory/sub-categories/{id}", tags: ["inventory"] } })
    .input(deleteSubCategoryInputModel)
    .output(z.object({ success: z.literal(true) }))
    .mutation(({ input }) => categoryService.deleteSubCategory(input)),
});

// the product master; /product is admin only
const productRouter = router({
  // staff read it too, to take sale orders, without what each pack cost us
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/products", tags: ["inventory"] } })
    .input(listProductsInputModel)
    .output(z.array(productGroupModel))
    .query(async ({ ctx, input }) => {
      const groups = await productService.list(input);
      return ctx.session.user.role === "admin" ? groups : groups.map((g) => ({ ...g, packs: g.packs.map((p) => ({ ...p, weightedAverageCost: null })) }));
    }),

  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/products", tags: ["inventory"] } })
    .input(createProductInputModel)
    .output(productGroupModel)
    .mutation(({ ctx, input }) => productService.create(input, ctx.session.user)),

  updatePrice: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/products/{productId}/price", tags: ["inventory"] } })
    .input(updatePriceInputModel)
    .output(
      z.object({
        productId: z.string().uuid(),
        priceAfterGst: z.number(),
        priceBeforeGst: z.number(),
        gstPercent: z.number(),
      }),
    )
    .mutation(({ ctx, input }) => productService.updatePrice(input, ctx.session.user)),

  priceHistory: adminProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/products/{productId}/price-history", tags: ["inventory"] } })
    .input(priceHistoryInputModel)
    .output(priceHistoryModel)
    .query(({ input }) => productService.priceHistory(input)),

  // one pack size's last 5 purchase costs, for a purchase order's cost chart
  costHistory: adminProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/products/{productId}/cost-history", tags: ["inventory"] } })
    .input(costHistoryInputModel)
    .output(costHistoryModel)
    .query(({ input }) => productService.costHistory(input)),

  // a pack size's cost and opening stock for Edit product, and whether they (and its size) can still change
  opening: adminProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/products/{productId}/opening", tags: ["inventory"] } })
    .input(productIdInputModel)
    .output(productOpeningModel)
    .query(({ input }) => productService.openingFor(input.productId)),

  // brand, name, category, sub-category and HSN, for all of a product's pack sizes, with one pack size's unit,
  // size, GST % and active switch
  updateDetails: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/products/details", tags: ["inventory"] } })
    .input(updateDetailsInputModel)
    .output(z.object({ success: z.literal(true) }))
    .mutation(({ ctx, input }) => productService.updateDetails(input, ctx.session.user)),

  setActive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/products/active", tags: ["inventory"] } })
    .input(setProductsActiveInputModel)
    .output(z.object({ success: z.literal(true) }))
    .mutation(({ input }) => productService.setActive(input)),

  // only pack sizes with no quantity left (or only opening stock, untouched) and no open order; kept (hidden) when
  // old records name them
  delete: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/products/delete", tags: ["inventory"] } })
    .input(deleteProductsInputModel)
    .output(z.object({ success: z.literal(true) }))
    .mutation(({ ctx, input }) => productService.delete(input, ctx.session.user)),
});

// godowns: everyone sees the list (names and what they hold); only the admin adds, edits or deactivates
const godownRouter = router({
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/godowns", tags: ["inventory"] } })
    .input(listGodownsInputModel)
    .output(z.array(godownSummaryModel))
    .query(({ input }) => godownService.list(input)),

  // with rent and landlord
  get: adminProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/godowns/{id}", tags: ["inventory"] } })
    .input(godownIdInputModel)
    .output(godownModel)
    .query(({ input }) => godownService.get(input)),

  create: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/godowns", tags: ["inventory"] } })
    .input(createGodownInputModel)
    .output(godownModel)
    .mutation(({ input }) => godownService.create(input)),

  update: adminProcedure
    .meta({ openapi: { method: "PATCH", path: "/inventory/godowns/{id}", tags: ["inventory"] } })
    .input(updateGodownInputModel)
    .output(godownModel)
    .mutation(({ input }) => godownService.update(input)),

  // inactive only once it holds no stock and isn't being counted
  setActive: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/godowns/{id}/active", tags: ["inventory"] } })
    .input(setGodownActiveInputModel)
    .output(godownModel)
    .mutation(({ input }) => godownService.setActive(input)),

  // the main godown moves to this one
  makeMain: adminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/godowns/{id}/main", tags: ["inventory"] } })
    .input(godownIdInputModel)
    .output(godownModel)
    .mutation(({ input }) => godownService.makeMain(input)),
});

// stock: /stock (godown cards) and moving stock are for admin and staff; one pack size's split
// across godowns (with reserved and free) belongs to the admin's Products page
const stockRouter = router({
  byGodown: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock", tags: ["inventory"] } })
    .input(z.void())
    .output(z.array(godownStockModel))
    .query(() => stockService.byGodown()),

  product: adminProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock/products/{productId}", tags: ["inventory"] } })
    .input(productStockInputModel)
    .output(productStockModel)
    .query(({ input }) => stockService.product(input)),

  move: protectedProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock/moves", tags: ["inventory"] } })
    .input(moveStockInputModel)
    .output(stockMoveModel)
    .mutation(({ ctx, input }) => stockService.move(input, ctx.session.user)),

  moves: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock/moves", tags: ["inventory"] } })
    .input(listMovesInputModel)
    .output(z.array(stockMoveModel))
    .query(({ input }) => stockService.moves(input)),

  // the months holding a move, newest first: Moves history's Month filter
  moveMonths: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock/move-months", tags: ["inventory"] } })
    .input(z.void())
    .output(z.array(moveMonthModel))
    .query(() => stockService.moveMonths()),
});

// stock count: the calendar, today's progress and a day's count for admin and staff; resolving a mismatch is the
// admin's
const stockCountRouter = router({
  month: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock-count/month", tags: ["inventory"] } })
    .input(countMonthInputModel)
    .output(z.array(countDayStatusModel))
    .query(({ input }) => stockCountService.month(input)),

  today: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock-count/today", tags: ["inventory"] } })
    .input(z.void())
    .output(todayCountModel)
    .query(() => stockCountService.today()),

  day: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock-count/day", tags: ["inventory"] } })
    .input(countDayInputModel)
    .output(countDayModel)
    .query(({ input }) => stockCountService.day(input)),

  // the count line a sale or purchase from Resolve is about to settle (the admin signed in to the count)
  line: countAdminProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock-count/line", tags: ["inventory"] } })
    .input(countLineInputModel)
    .output(countLineToSettleModel)
    .query(({ input }) => stockCountService.line(input)),

  // (by the admin signed in to the stock count)
  resolve: countAdminProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock-count/resolve", tags: ["inventory"] } })
    .input(resolveCountLineInputModel)
    .output(resolvedCountLineModel)
    .mutation(({ ctx, input }) => stockCountService.resolve(input, ctx.counter)),

  // counting today (any staff): the godowns to count and where each stands
  take: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock-count/take", tags: ["inventory"] } })
    .input(z.void())
    .output(takeCountModel)
    .query(() => stockCountService.take()),

  // a godown being counted: its pack sizes and what's typed so far (never the app's quantity)
  godown: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock-count/godown", tags: ["inventory"] } })
    .input(countGodownInputModel)
    .output(countingGodownModel)
    .query(({ input }) => stockCountService.godown(input)),

  // a godown submitted today: App, Counted and Difference shown at once, mismatches resolvable
  submittedGodown: protectedProcedure
    .meta({ openapi: { method: "GET", path: "/inventory/stock-count/submitted-godown", tags: ["inventory"] } })
    .input(countGodownInputModel)
    .output(countDayModel.shape.godowns.element)
    .query(({ input }) => stockCountService.submittedGodown(input)),

  // counting below is by the person signed in to the stock count on this device

  // one pack size's count, saved as typed; the first one begins the godown
  setCount: countProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock-count/set-count", tags: ["inventory"] } })
    .input(setCountInputModel)
    .output(z.void())
    .mutation(({ ctx, input }) => stockCountService.setCount(input, ctx.counter)),

  // a pack size found that the app doesn't list in the godown
  addProduct: countProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock-count/add-product", tags: ["inventory"] } })
    .input(addCountProductInputModel)
    .output(z.void())
    .mutation(({ ctx, input }) => stockCountService.addProduct(input, ctx.counter)),

  // a pack size added while counting, taken off the list again
  removeProduct: countProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock-count/remove-product", tags: ["inventory"] } })
    .input(removeCountProductInputModel)
    .output(z.void())
    .mutation(({ input }) => stockCountService.removeProduct(input)),

  // submit a counted godown; the day is done once every active godown is
  submitGodown: countProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock-count/submit-godown", tags: ["inventory"] } })
    .input(countGodownInputModel)
    .output(z.object({ done: z.boolean() }))
    .mutation(({ ctx, input }) => stockCountService.submitGodown(input, ctx.counter)),

  // a paused godown's counts kept: it locks again and counting carries on
  resumeGodown: countProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock-count/resume-godown", tags: ["inventory"] } })
    .input(countGodownInputModel)
    .output(z.void())
    .mutation(({ input }) => stockCountService.resumeGodown(input)),

  // stop counting one godown: its counts are wiped and it unlocks
  cancelGodown: countProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock-count/cancel-godown", tags: ["inventory"] } })
    .input(countGodownInputModel)
    .output(z.void())
    .mutation(({ input }) => stockCountService.cancelGodown(input)),

  // cancel today's count (until a godown is submitted): everything counted is wiped
  cancel: countProcedure
    .meta({ openapi: { method: "POST", path: "/inventory/stock-count/cancel", tags: ["inventory"] } })
    // (a POST with nothing to say still arrives as an empty object)
    .input(z.object({}).optional())
    .output(z.void())
    .mutation(() => stockCountService.cancel()),
});

export const inventoryRouter = router({
  category: categoryRouter,
  subCategory: subCategoryRouter,
  product: productRouter,
  godown: godownRouter,
  stock: stockRouter,
  stockCount: stockCountRouter,
});
