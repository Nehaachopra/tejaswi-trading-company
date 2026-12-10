import { randomUUID, timingSafeEqual } from "node:crypto";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { TRPCError } from "@trpc/server";
import { type Request, type Response, Router } from "express";

import { logger } from "@repo/logger";
import { authService, serverRouter } from "@repo/trpc/server";

import { env } from "./env";

// the MCP endpoint (POST /mcp): an AI assistant adds, edits and deletes products with the same checks as the website's
// forms, since every tool goes through the same tRPC procedures. It's on only when MCP_TOKEN is set, and each request
// must carry it ("Authorization: Bearer <token>"). Changes are saved under the "Assistant" user, so History tells them
// apart

// the token sent matches MCP_TOKEN (compared in constant time)
function authorised(req: Request) {
  const token = env.MCP_TOKEN;
  const sent = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token || !sent) return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// a tRPC caller signed in as the Assistant (an admin), for one request
async function callerFor(req: Request, res: Response) {
  const user = await authService.assistantUser();
  return serverRouter.createCaller({
    req,
    res,
    session: { sessionId: randomUUID(), user, expiresAt: new Date(Date.now() + 60_000), elevatedUntil: null },
    client: { ipAddress: req.ip, userAgent: "mcp" },
  });
}
type Caller = Awaited<ReturnType<typeof callerFor>>;

// ---- the tools: what each one takes (JSON Schema) and does ----

const id = { type: "string", format: "uuid" } as const;
const openingStock = {
  type: "array",
  description: "Packs in each godown (each godown once, whole packs, 1 to 10,00,000). Godown ids come from list_godowns.",
  items: { type: "object", properties: { godownId: id, quantity: { type: "integer", minimum: 1 } }, required: ["godownId", "quantity"] },
} as const;
const unit = { type: "string", enum: ["KGS", "LTR", "BOX", "PCS"] } as const;

const TOOLS = [
  {
    name: "list_categories",
    description: "Every category with its sub-categories (ids, names, active). Use the ids in add_product / edit_product.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_godowns",
    description: "Every godown and office (id, name, active), for opening stock.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_products",
    description:
      "Products, one row per pack size: its productId (used by edit_product and delete_product), category, sub-category, brand, name, pack size, HSN, GST %, selling price with GST, cost a pack, quantity and whether it's active.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Part of a brand or name" },
        includeInactive: { type: "boolean", default: false },
      },
    },
  },
  {
    name: "add_product",
    description:
      "Add a product with one pack size. Give an existing categoryId or a newCategoryName, and an existing subCategoryId or a newSubCategoryName (a new category needs a new sub-category). New ones are made only if the product saves. priceAfterGst is the selling price of one pack with GST. cost is one pack's purchase cost before GST (optional, the starting average cost); openingStock needs it and is posted to the books as an Others entry (Stock / Capital) dated today. A priceAfterGst below cost (before GST) is refused unless belowCostOk is true, so ask the user first.",
    inputSchema: {
      type: "object",
      properties: {
        categoryId: id,
        newCategoryName: { type: "string", maxLength: 50 },
        subCategoryId: id,
        newSubCategoryName: { type: "string", maxLength: 50 },
        brand: { type: "string", maxLength: 50 },
        name: { type: "string", maxLength: 50, description: "Optional" },
        hsn: { type: "string", pattern: "^(\\d{4}|\\d{8})$", description: "4 or 8 digits, optional" },
        packSizeCode: unit,
        packSize: { type: "integer", minimum: 1, description: "e.g. 25 for a 25 kg bag" },
        packCount: { type: "integer", minimum: 1, default: 1, description: "How many of that size make one pack (1 ltr × 10 → 10)" },
        gstPercent: { type: "number", minimum: 0, maximum: 100 },
        priceAfterGst: { type: "number", minimum: 0 },
        belowCostOk: {
          type: "boolean",
          default: false,
          description: "Save a priceAfterGst whose before-GST part is below the cost a pack. Only after the user has said yes to selling below cost.",
        },
        cost: { type: "number", minimum: 0 },
        openingStock,
        isActive: { type: "boolean", default: true },
      },
      required: ["brand", "packSizeCode", "packSize", "gstPercent", "priceAfterGst"],
    },
  },
  {
    name: "edit_product",
    description:
      "Change one pack size (productId from list_products); give only what changes. Category, sub-category, brand, name and HSN go on every pack size of the product (scope 'all', the default) or move only this pack size to a product of its own (scope 'one'). The pack size changes only while no transaction or order has used it. cost and openingStock change only while no transaction (sale, purchase, return, drawing, stock count) or order has it; openingStock then sets the packs in each godown (godowns left out go to 0) and reposts the opening stock entry. priceAfterGst is a pack's selling price with GST; one below the cost a pack (before GST) is refused unless belowCostOk is true, so ask the user first.",
    inputSchema: {
      type: "object",
      properties: {
        productId: id,
        scope: { type: "string", enum: ["all", "one"], default: "all" },
        categoryId: id,
        newCategoryName: { type: "string", maxLength: 50 },
        subCategoryId: id,
        newSubCategoryName: { type: "string", maxLength: 50 },
        brand: { type: "string", maxLength: 50 },
        name: { type: ["string", "null"], maxLength: 50 },
        hsn: { type: ["string", "null"], pattern: "^(\\d{4}|\\d{8})$" },
        packSize: { type: "integer", minimum: 1 },
        packCount: { type: "integer", minimum: 1 },
        gstPercent: { type: "number", minimum: 0, maximum: 100 },
        priceAfterGst: { type: "number", minimum: 0 },
        belowCostOk: {
          type: "boolean",
          default: false,
          description: "Save a priceAfterGst whose before-GST part is below the cost a pack. Only after the user has said yes to selling below cost.",
        },
        cost: { type: "number", minimum: 0 },
        openingStock,
        isActive: { type: "boolean" },
      },
      required: ["productId"],
    },
  },
  {
    name: "delete_product",
    description:
      "Delete one pack size (productId from list_products). Allowed when no quantity is left and no open order has it, or when no transaction or order has ever had it (its opening stock goes with it and its opening stock entry is cancelled).",
    inputSchema: { type: "object", properties: { productId: id }, required: ["productId"] },
  },
];

type Args = Record<string, unknown>;

// a price below the cost a pack (its before-GST part against the cost), as the website asks before saving one:
// refused unless the user said yes (belowCostOk)
function belowCost(price: number | undefined, gstPercent: number, cost: number | null | undefined, ok: unknown) {
  if (price === undefined || cost == null || ok === true) return;
  if (Math.round((price / (1 + gstPercent / 100)) * 100) / 100 < cost)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `₹${price} is below what a pack costs (₹${cost}). Ask the user whether to sell below cost; if yes, call again with belowCostOk: true.`,
    });
}
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

// the pack size and the product it belongs to (inactive ones too)
async function findPack(caller: Caller, productId: string) {
  const groups = await caller.inventory.product.list({ includeInactive: true });
  for (const group of groups) {
    const pack = group.packs.find((p) => p.productId === productId);
    if (pack) return { group, pack };
  }
  throw new TRPCError({ code: "NOT_FOUND", message: "No pack size with that productId." });
}

const run: Record<string, (caller: Caller, a: Args) => Promise<unknown>> = {
  list_categories: (caller) => caller.inventory.category.list({ includeInactive: true }),

  list_godowns: async (caller) =>
    (await caller.inventory.godown.list({ includeInactive: true })).map((g) => ({ id: g.id, name: g.godownName, type: g.type, isActive: g.isActive })),

  list_products: async (caller, a) => {
    const groups = await caller.inventory.product.list({ search: str(a.search), includeInactive: a.includeInactive === true });
    return groups.flatMap((g) =>
      g.packs.map((p) => ({
        productId: p.productId,
        category: g.categoryName,
        subCategory: g.subCategoryName,
        brand: g.brand,
        name: g.name,
        packSizeCode: p.packSizeCode,
        packSize: p.packSize,
        packCount: p.packCount,
        hsn: p.hsn8Digit ?? g.hsn4Digit,
        gstPercent: p.gstPercent,
        priceAfterGst: p.priceAfterGst,
        cost: p.weightedAverageCost,
        quantity: p.quantity,
        reservedQuantity: p.reservedQuantity,
        isActive: p.isActive,
      })),
    );
  },

  add_product: async (caller, a) => {
    belowCost(num(a.priceAfterGst), num(a.gstPercent) ?? 0, num(a.cost), a.belowCostOk);
    const hsn = str(a.hsn);
    const created = await caller.inventory.product.create({
      categoryId: str(a.categoryId),
      newCategoryName: str(a.newCategoryName),
      subCategoryId: str(a.subCategoryId),
      newSubCategoryName: str(a.newSubCategoryName),
      brand: str(a.brand) ?? "",
      name: str(a.name),
      hsn4Digit: hsn?.slice(0, 4),
      hsn8Digit: hsn?.length === 8 ? hsn : undefined,
      packs: [
        {
          packSizeCode: a.packSizeCode as "KGS",
          packSize: num(a.packSize) ?? 0,
          packCount: num(a.packCount) ?? 1,
          gstPercent: num(a.gstPercent) ?? -1,
          priceAfterGst: num(a.priceAfterGst),
          cost: num(a.cost),
          openingStock: (a.openingStock as { godownId: string; quantity: number }[] | undefined) ?? [],
          isActive: a.isActive !== false,
        },
      ],
    });
    return created;
  },

  edit_product: async (caller, a) => {
    const productId = str(a.productId) ?? "";
    const { group, pack } = await findPack(caller, productId);
    const price = num(a.priceAfterGst);
    const gstPercent = num(a.gstPercent) ?? pack.gstPercent;
    if (gstPercent == null) throw new TRPCError({ code: "BAD_REQUEST", message: "Please give gstPercent." });
    belowCost(price, gstPercent, num(a.cost) ?? pack.weightedAverageCost, a.belowCostOk);
    // a pack size with no selling price yet needs one before its details can be saved
    if (pack.priceAfterGst == null) {
      if (price === undefined) throw new TRPCError({ code: "BAD_REQUEST", message: "Please give priceAfterGst: this pack size has no selling price yet." });
      await caller.inventory.product.updatePrice({ productId, priceAfterGst: price, gstPercent });
    }
    // cost and opening stock: what's given, the rest as saved
    const changesOpening = a.cost !== undefined || a.openingStock !== undefined;
    const saved = changesOpening ? await caller.inventory.product.opening({ productId }) : null;
    await caller.inventory.product.updateDetails({
      productIds: a.scope === "one" ? [productId] : group.packs.map((p) => p.productId),
      ...(a.newCategoryName !== undefined ? { newCategoryName: str(a.newCategoryName) } : { categoryId: str(a.categoryId) ?? group.categoryId }),
      ...(a.newSubCategoryName !== undefined
        ? { newSubCategoryName: str(a.newSubCategoryName) }
        : { subCategoryId: str(a.subCategoryId) ?? (a.newCategoryName !== undefined ? undefined : group.subCategoryId) }),
      brand: str(a.brand) ?? group.brand,
      name: a.name === undefined ? group.name : (str(a.name) ?? null),
      hsn: a.hsn === undefined ? (pack.hsn8Digit ?? group.hsn4Digit) : (str(a.hsn) ?? null),
      pack: {
        productId,
        packSizeCode: pack.packSizeCode,
        packSize: num(a.packSize) ?? pack.packSize,
        packCount: num(a.packCount) ?? pack.packCount,
        gstPercent,
        isActive: typeof a.isActive === "boolean" ? a.isActive : pack.isActive,
      },
      opening:
        saved === null
          ? undefined
          : {
              cost: a.cost !== undefined ? num(a.cost) : (saved.cost ?? undefined),
              openingStock: (a.openingStock as { godownId: string; quantity: number }[] | undefined) ?? saved.rows,
            },
    });
    // a new selling price (a pack size that already had one)
    if (pack.priceAfterGst != null && price !== undefined && price !== pack.priceAfterGst)
      await caller.inventory.product.updatePrice({ productId, priceAfterGst: price, gstPercent });
    return (await findPack(caller, productId)).pack;
  },

  delete_product: async (caller, a) => {
    await caller.inventory.product.delete({ productIds: [str(a.productId) ?? ""] });
    return { deleted: true };
  },
};

// one MCP server per request (stateless): the tool list, and each call run as the Assistant
function mcpServer(req: Request, res: Response) {
  const server = new Server({ name: "ttc-products", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = run[request.params.name];
    if (!tool) return { isError: true, content: [{ type: "text", text: `No tool named ${request.params.name}.` }] };
    try {
      const result = await tool(await callerFor(req, res), request.params.arguments ?? {});
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    } catch (error) {
      // the website's own refusal, worded as it is to people; anything else logged
      if (error instanceof TRPCError && error.code !== "INTERNAL_SERVER_ERROR") return { isError: true, content: [{ type: "text", text: error.message }] };
      logger.error(`MCP tool ${request.params.name} failed`, { error });
      return { isError: true, content: [{ type: "text", text: "Something went wrong. Please try again." }] };
    }
  });
  return server;
}

export const mcpRouter = Router();

mcpRouter.post("/", async (req, res) => {
  if (!authorised(req)) return void res.status(401).json({ error: "A valid MCP token is needed." });
  const server = mcpServer(req, res);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

// (stateless: no server-sent stream or session to end)
mcpRouter.all("/", (_req, res) => void res.status(405).json({ error: "Use POST." }));
