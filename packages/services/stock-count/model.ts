import { z } from "zod";

const idModel = z.string().uuid();

const packSizeCodeModel = z.enum(["KGS", "LTR", "BOX", "PCS"]);

// a day as India counts it, "YYYY-MM-DD"
const dayModel = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// why a count differs: damage, theft and a sale nobody recorded explain a shortage, a purchase nobody recorded an
// excess, Other either
export const DISCREPANCY_REASONS = ["physical_damage", "theft", "sale_not_recorded", "purchase_not_recorded", "other"] as const;
export const SHORTAGE_REASONS = ["physical_damage", "theft", "sale_not_recorded", "other"] as const;
export const EXCESS_REASONS = ["purchase_not_recorded", "other"] as const;

export const discrepancyReasonModel = z.enum(DISCREPANCY_REASONS);

export type DiscrepancyReason = z.infer<typeof discrepancyReasonModel>;

// the calendar's month, "YYYY-MM"
export const countMonthInputModel = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) });

export type CountMonthInputModel = z.infer<typeof countMonthInputModel>;

// one finished count's day on the calendar: matched (no mismatch, or every one resolved) or mismatched (one still
// waiting)
// a finished day: matched or not, and whether only some godowns were counted (closed unfinished the next day)
export const countDayStatusModel = z.object({ date: dayModel, status: z.enum(["matched", "mismatched"]), partial: z.boolean() });

export type CountDayStatusModel = z.infer<typeof countDayStatusModel>;

// today's count: not begun, going on, or done; how many godowns are submitted of how many there are
export const todayCountModel = z.object({
  status: z.enum(["none", "counting", "done"]),
  counted: z.number().int(),
  total: z.number().int(),
});

export type TodayCountModel = z.infer<typeof todayCountModel>;

export const countDayInputModel = z.object({ date: dayModel });

export type CountDayInputModel = z.infer<typeof countDayInputModel>;

// one pack size as a godown's count found it: the app's quantity and the counted one; a mismatch's reason, whether it's
// resolved, or which record it waits for (a sale or purchase not yet recorded)
export const countLineModel = z.object({
  id: idModel,
  productId: idModel,
  // with brand, name and unit: which product card the pack size sits on
  subCategoryId: z.string().nullable(),
  brand: z.string().nullable(),
  name: z.string().nullable(),
  categoryName: z.string().nullable(),
  subCategoryName: z.string().nullable(),
  packSize: z.number().int().nullable(),
  packSizeCode: packSizeCodeModel.nullable(),
  packCount: z.number().int().nullable(),
  imageUrl: z.string().nullable(),
  systemQuantity: z.number().int(),
  countedQuantity: z.number().int(),
  reason: discrepancyReasonModel.nullable(),
  remarks: z.string().nullable(),
  resolved: z.boolean(),
  waitingFor: z.enum(["sale", "purchase"]).nullable(),
  // how much of the difference is still to clear, and how each part was cleared (oldest first): how, how many, the
  // record that did it (its ID as shown, and its type) and the remark
  left: z.number().int(),
  resolutions: z.array(
    z.object({
      how: discrepancyReasonModel,
      quantity: z.number().int(),
      transactionId: idModel,
      assignedId: z.string(),
      type: z.string(),
      remarks: z.string().nullable(),
    }),
  ),
});

export type CountLineModel = z.infer<typeof countLineModel>;

// a finished count's day: each godown it covered, matched or not, with its pack sizes
export const countDayModel = z.object({
  date: dayModel,
  godowns: z.array(
    z.object({
      godownId: idModel.nullable(),
      godownName: z.string(),
      matched: z.boolean(),
      lines: z.array(countLineModel),
    }),
  ),
});

export type CountDayModel = z.infer<typeof countDayModel>;

// the most a count (and so a difference to resolve) can be
export const COUNT_MAX = 1_000_000;

// resolving one mismatch: why it differs, and a remark
export const resolveCountLineInputModel = z.object({
  id: idModel,
  reason: discrepancyReasonModel,
  // damage, theft or other: how many of what's left it explains (a sale or purchase asks its own)
  quantity: z.number().int().min(1).max(COUNT_MAX).nullable().default(null),
  remarks: z.string().trim().max(100).nullable().default(null),
});

export type ResolveCountLineInputModel = z.infer<typeof resolveCountLineInputModel>;

// what resolving did: resolved now (the adjustment posted), or the sale or purchase to record next
export const resolvedCountLineModel = z.object({
  resolved: z.boolean(),
  recordNext: z.enum(["sale", "purchase"]).nullable(),
  productId: idModel,
});

export type ResolvedCountLineModel = z.infer<typeof resolvedCountLineModel>;

// a count line a sale or purchase is about to settle: which record, the pack size, the counted godown, and how many
// are still to settle
export const countLineInputModel = z.object({ id: idModel });
export const countLineToSettleModel = z.object({
  id: z.string(),
  kind: z.enum(["sale", "purchase"]),
  // the count's day, "YYYY-MM-DD"
  date: z.string(),
  productId: z.string(),
  godownId: z.string(),
  godownName: z.string(),
  quantity: z.number().int(),
});
export type CountLineToSettleModel = z.infer<typeof countLineToSettleModel>;

// counting today (any staff): the day's count, if begun, and every godown to count with where it stands
export const takeCountModel = z.object({
  status: z.enum(["none", "counting", "done"]),
  godowns: z.array(
    z.object({
      godownId: idModel,
      godownName: z.string(),
      // tags on its card, as on the Stock page
      isMain: z.boolean(),
      type: z.enum(["godown", "office"]),
      // pack sizes to count: listed once begun, else those the app holds there
      items: z.number().int(),
      status: z.enum(["not_started", "counting", "submitted"]),
      // submitted with a mismatch nobody has resolved yet: its Counted shows red
      mismatched: z.boolean(),
    }),
  ),
});

export type TakeCountModel = z.infer<typeof takeCountModel>;

export const countGodownInputModel = z.object({ godownId: idModel });

export type CountGodownInputModel = z.infer<typeof countGodownInputModel>;

// one pack size being counted: never the app's quantity (a blind count), only what's typed so far (empty: not yet)
export const countingLineModel = z.object({
  productId: idModel,
  // with brand, name and unit: which product card the pack size sits on
  subCategoryId: z.string().nullable(),
  brand: z.string().nullable(),
  name: z.string().nullable(),
  categoryName: z.string().nullable(),
  subCategoryName: z.string().nullable(),
  packSize: z.number().int().nullable(),
  packSizeCode: packSizeCodeModel.nullable(),
  packCount: z.number().int().nullable(),
  imageUrl: z.string().nullable(),
  countedQuantity: z.number().int().nullable(),
  // found while counting, where the app expected none: it can be taken off the list again before Submit
  added: z.boolean(),
});

export type CountingLineModel = z.infer<typeof countingLineModel>;

// a godown being counted: its name, whether it's submitted, and its pack sizes
export const countingGodownModel = z.object({
  godownId: idModel,
  godownName: z.string(),
  status: z.enum(["not_started", "counting", "submitted"]),
  lines: z.array(countingLineModel),
});

export type CountingGodownModel = z.infer<typeof countingGodownModel>;

// what was counted of one pack size (empty: cleared again)
export const setCountInputModel = z.object({ godownId: idModel, productId: idModel, quantity: z.number().int().min(0).max(COUNT_MAX).nullable() });

export type SetCountInputModel = z.infer<typeof setCountInputModel>;

// pack sizes found in a godown the app didn't expect there, each with what was counted
export const addCountProductInputModel = z.object({
  godownId: idModel,
  items: z
    .array(z.object({ productId: idModel, quantity: z.number().int().min(1).max(COUNT_MAX) }))
    .min(1)
    .max(500)
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, "A pack size is listed twice."),
});

export type AddCountProductInputModel = z.infer<typeof addCountProductInputModel>;

// a pack size added while counting, taken off the godown's list again
export const removeCountProductInputModel = z.object({ godownId: idModel, productId: idModel });

export type RemoveCountProductInputModel = z.infer<typeof removeCountProductInputModel>;

// a count typed, as other screens hear of it: "{person} updated count of {product} in {godown}"
export const countNoteModel = z.object({
  person: z.string(),
  product: z.string(),
  godown: z.string(),
  godownId: z.string().uuid(),
});

export type CountNote = z.infer<typeof countNoteModel>;
