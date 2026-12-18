import { readFile } from "node:fs/promises";
import path from "node:path";

import { TRPCError } from "@trpc/server";
import { and, db, eq, isNull, sql } from "@repo/database";
import { categoriesTable, partiesTable, partyAddressesTable, productsTable, subCategoriesTable } from "@repo/database/schema";
import { logger } from "@repo/logger";

import SettingService from "../setting";

import { type BillItemModel, type BillReadModel, readBillInputModel, type ReadBillInputModel } from "./model";

// the file types a bill comes in, by its link's ending
const MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

// Gemini's free tier; the model can be changed without a code change
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const model = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

// the shape Gemini must answer in (its schema format: OpenAPI's, types in capitals). Every key is always there; what
// isn't printed comes as null or ""
const str = { type: "STRING" };
const num = { type: "NUMBER", nullable: true };
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    supplierName: str,
    supplierGstin: str,
    supplierPhone: str,
    supplierAddressLine: str,
    supplierCity: str,
    supplierPostalCode: str,
    billNumber: str,
    billDate: { type: "STRING", nullable: true },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          description: str,
          productId: { type: "STRING", nullable: true },
          subCategoryId: { type: "STRING", nullable: true },
          categoryName: str,
          subCategoryName: str,
          brand: str,
          name: str,
          packSize: num,
          packSizeCode: { type: "STRING", nullable: true, enum: ["KGS", "LTR", "BOX", "PCS"] },
          packCount: num,
          hsn: str,
          gstPercent: num,
          quantity: num,
          rateBeforeGst: num,
        },
        required: ["description", "productId", "subCategoryId", "categoryName", "subCategoryName", "brand", "name", "packSize", "packSizeCode", "packCount", "hsn", "gstPercent", "quantity", "rateBeforeGst"],
      },
    },
    freight: num,
    packing: num,
    loading: num,
    other: num,
    discount: num,
    total: num,
  },
  required: ["supplierName", "supplierGstin", "supplierPhone", "supplierAddressLine", "supplierCity", "supplierPostalCode", "billNumber", "billDate", "items", "freight", "packing", "loading", "other", "discount", "total"],
};

type GeminiBill = {
  supplierName: string;
  supplierGstin: string;
  supplierPhone: string;
  supplierAddressLine: string;
  supplierCity: string;
  supplierPostalCode: string;
  billNumber: string;
  billDate: string | null;
  items: BillItemModel[];
  freight: number | null;
  packing: number | null;
  loading: number | null;
  other: number | null;
  discount: number | null;
  total: number | null;
};

// what Gemini is told: read only what's printed, never work anything out, and pick our product or sub-category from
// the lists by id
// a GST rate that is a real slab; one doubled (CGST and SGST each added as the whole rate, 10 for 5) is halved back
const SLABS = [0, 0.25, 1.5, 3, 5, 12, 18, 28, 40];
const gstOf = (v: number | null) =>
  v === null ? null : SLABS.includes(v) ? v : SLABS.includes(v / 2) ? v / 2 : null;

// letters and digits only, lower case, a trailing company word left off: "Tejaswi Trading Co.," and "TEJASWI TRADING
// COMPANY" read the same
const plainName = (v: string) =>
  v.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\b(company|co|pvt|private|ltd|limited|llp)\b/g, "").replace(/\s+/g, "");

type Us = { name: string; gstin: string; phone: string };

const prompt = (us: Us, products: string, subCategories: string, categories: string) => `You read an Indian GST purchase bill (a supplier's tax invoice to us, a rice and grocery trader).
We are ${us.name || "the buyer"}${us.gstin ? ` (GSTIN ${us.gstin})` : ""}${us.phone ? `, phone ${us.phone}` : ""}. We are never the supplier: if the only seller printed is us, leave every supplier field "".
Fill every field from what is printed on the bill. Copy values; never calculate, total or guess a value that is not printed. A value that is not printed is null (numbers, dates) or "" (text).

Supplier: the seller who issued the bill (not the buyer "Bill to" / "Ship to", which is us). GSTIN is 15 characters. Phone: 10 digits only, no +91 or spaces. Address line: street and area only; city and the 6-digit PIN separately.
billNumber: the invoice number exactly as printed. billDate: as YYYY-MM-DD.

items: one per item row, in order. description: the row's text as printed.
- quantity: how many packs/bags/boxes (not kg), and rateBeforeGst: the price of one pack before GST. If the bill prints quantity in kg or litres with a rate per kg/litre, convert to packs using the pack size in the description (e.g. 250 kg of 25 kg bags = 10 bags; rate per bag = rate per kg x 25).
- gstPercent: the item's GST rate as the bill prints it for that item (a "GST Rate" column of 5 % means 5). Only when the bill prints just CGST and SGST rates (2.5 % and 2.5 %) add the two (5); never add a GST rate to itself. hsn: 4 or 8 digits as printed.
- productId: the id from OUR PRODUCTS below that is the same product and pack size, or null when none is clearly the same. Never pick a different pack size.
- Only when productId is null: subCategoryId from OUR SUB-CATEGORIES that fits (or null), brand (the maker's brand), name (the variant after the brand, may be ""), packSize (a whole number), packSizeCode (KGS, LTR, BOX or PCS) and packCount (how many of that size in one pack, usually 1). When productId is set, leave those as null / "".
- Only when productId and subCategoryId are both null: categoryName, the category it belongs to (one from OUR CATEGORIES, written exactly as listed, when the item belongs to it, e.g. a dal under "pulses"; else a short new name, e.g. "dal"), and subCategoryName, the kind of item (e.g. "toor dal"), in lower case. Otherwise leave both "".

Charges printed separately from the items, as amounts with GST: freight (transport), packing, loading (loading/unloading, hamali) and other (any other charge). discount: a cash/trade discount printed on the whole bill. total: the bill's grand total.

OUR PRODUCTS (id | category / sub-category / brand name / pack):
${products || "(none)"}

OUR SUB-CATEGORIES (id | category / sub-category):
${subCategories || "(none)"}

OUR CATEGORIES:
${categories || "(none)"}`;

// how a pack prints: 25 KGS, 1 LTR x 10
const packOf = (size: number, code: string, count: number) => `${size} ${code}${count > 1 ? ` x ${count}` : ""}`;

// only digits
const digits = (v: string) => v.replace(/\D/g, "");

// a whole or decimal number above or at 0, else null (Gemini may send a stray minus or a huge figure)
const amount = (v: number | null) => (v !== null && Number.isFinite(v) && v >= 0 && v < 1e9 ? Math.round(v * 100) / 100 : null);

// Auto fill on a purchase's Bill stage: the uploaded bill sent to Gemini (free tier), its answer checked and cut to
// what our fields take, and the supplier and products matched to ours
export default class BillReaderService {
  async read(rawInput: ReadBillInputModel): Promise<BillReadModel> {
    const input = readBillInputModel.parse(rawInput);
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Auto fill isn't set up yet. Please fill in the bill by hand." });

    // the bill from the uploads folder (the API keeps them there, as /uploads/bills/<file>)
    const file = path.basename(input.url);
    const ext = file.split(".").pop()!;
    let bytes: Buffer;
    try {
      bytes = await readFile(path.join(path.resolve(process.env.UPLOADS_DIR || "uploads"), "bills", file));
    } catch {
      throw new TRPCError({ code: "NOT_FOUND", message: "The bill couldn't be found. Please upload it again." });
    }

    // our products and sub-categories, for Gemini to pick from
    const products = await db
      .select({
        id: productsTable.id,
        category: categoriesTable.name,
        sub: subCategoriesTable.name,
        brand: productsTable.brand,
        name: productsTable.name,
        packSize: productsTable.packSize,
        packSizeCode: productsTable.packSizeCode,
        packCount: productsTable.packCount,
      })
      .from(productsTable)
      .innerJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId))
      .innerJoin(subCategoriesTable, eq(subCategoriesTable.id, productsTable.subCategoryId))
      .where(and(eq(productsTable.isActive, true), isNull(productsTable.deletedAt)));
    const subs = await db
      .select({ id: subCategoriesTable.id, category: categoriesTable.name, sub: subCategoriesTable.name })
      .from(subCategoriesTable)
      .innerJoin(categoriesTable, eq(categoriesTable.id, subCategoriesTable.categoryId));
    const productList = products
      .map((p) => `${p.id} | ${p.category} / ${p.sub} / ${[p.brand, p.name].filter(Boolean).join(" ")} / ${packOf(p.packSize, p.packSizeCode, p.packCount)}`)
      .join("\n");
    // every category, those with no sub-category yet too
    const cats = await db.select({ name: categoriesTable.name }).from(categoriesTable);
    const subList = subs.map((s) => `${s.id} | ${s.category} / ${s.sub}`).join("\n");

    // our own details as Settings has them now (read each time, so a change there is used at once)
    const company = await new SettingService().get("company");
    const us: Us = {
      name: company?.name.trim() ?? "",
      gstin: company?.gstin.toUpperCase().replace(/[^0-9A-Z]/g, "") ?? "",
      phone: digits(company?.phone ?? "").slice(-10),
    };

    const bill = await this.ask(key, bytes, MIME[ext]!, prompt(us, productList, subList, [...new Set(cats.map((c) => c.name))].join("\n")));

    // the seller read off is us (by GSTIN, phone or name): our own bill, or us taken for the supplier. Nothing of it is
    // kept, so the supplier stage is never filled with our own details
    const readGstin = bill.supplierGstin.toUpperCase().replace(/[^0-9A-Z]/g, "");
    const readPhone = digits(bill.supplierPhone).slice(-10);
    const ourName = plainName(us.name);
    const ours =
      (us.gstin.length === 15 && readGstin === us.gstin) ||
      (us.phone.length === 10 && readPhone === us.phone) ||
      (ourName.length >= 4 && plainName(bill.supplierName) === ourName);
    const gstin = ours ? "" : readGstin;
    const phone = ours ? "" : readPhone;
    const name = ours ? "" : bill.supplierName.trim();

    // the supplier matched to a party already added: by GSTIN, then phone, then the same name
    const partyId = ours ? null : await this.partyOf(gstin.length === 15 ? gstin : "", phone.length === 10 ? phone : "", name);

    // each item: a product id only when it's one of ours, a sub-category only when it's ours
    const productIds = new Set(products.map((p) => p.id));
    const subIds = new Set(subs.map((s) => s.id));
    const items = bill.items.map((i): BillItemModel => {
      const productId = i.productId && productIds.has(i.productId) ? i.productId : null;
      const whole = (v: number | null) => (v !== null && Number.isInteger(v) && v > 0 && v < 100_000 ? v : null);
      const hsn = digits(i.hsn);
      const subCategoryId = !productId && i.subCategoryId && subIds.has(i.subCategoryId) ? i.subCategoryId : null;
      return {
        description: i.description.slice(0, 200),
        productId,
        subCategoryId,
        // (no sub-category of ours: the names to add, for Add product's + Category and + Sub-category)
        categoryName: subCategoryId || productId ? "" : (i.categoryName ?? "").trim().toLowerCase().slice(0, 50),
        subCategoryName: subCategoryId || productId ? "" : (i.subCategoryName ?? "").trim().toLowerCase().slice(0, 50),
        brand: productId ? "" : i.brand.slice(0, 50),
        name: productId ? "" : i.name.slice(0, 50),
        packSize: productId ? null : whole(i.packSize),
        packSizeCode: productId ? null : i.packSizeCode,
        packCount: productId ? null : whole(i.packCount),
        hsn: hsn.length === 4 || hsn.length === 8 ? hsn : "",
        gstPercent: gstOf(i.gstPercent),
        quantity: whole(i.quantity),
        rateBeforeGst: amount(i.rateBeforeGst),
      };
    });

    return {
      supplier: {
        name: name.slice(0, 150),
        gstin: gstin.length === 15 ? gstin : "",
        phone: phone.length === 10 ? phone : "",
        addressLine: ours ? "" : bill.supplierAddressLine.trim().slice(0, 200),
        city: ours ? "" : bill.supplierCity.trim().slice(0, 100),
        postalCode: !ours && digits(bill.supplierPostalCode).length === 6 ? digits(bill.supplierPostalCode) : "",
        partyId,
      },
      ours,
      // as GST allows a bill number: capitals, digits, / and -, up to 16
      billNumber: bill.billNumber.toUpperCase().replace(/[^A-Z0-9/-]/g, "").slice(0, 16),
      billDate: bill.billDate && /^\d{4}-\d{2}-\d{2}$/.test(bill.billDate) && !Number.isNaN(Date.parse(bill.billDate)) ? bill.billDate : null,
      items,
      freight: amount(bill.freight),
      packing: amount(bill.packing),
      loading: amount(bill.loading),
      other: amount(bill.other),
      discount: amount(bill.discount),
      total: amount(bill.total),
    };
  }

  // the bill and the instructions to Gemini; its answer as JSON in the schema's shape
  private async ask(key: string, bytes: Buffer, mimeType: string, text: string): Promise<GeminiBill> {
    let res: Response;
    try {
      res = await fetch(`${GEMINI_URL}/${model()}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ inline_data: { mime_type: mimeType, data: bytes.toString("base64") } }, { text }] }],
          generationConfig: { responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA, temperature: 0 },
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (error) {
      logger.error("Couldn't reach Gemini to read a bill", { error });
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Auto fill couldn't read the bill. Please try again." });
    }
    // the free tier's limit for the minute or the day
    if (res.status === 429) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Auto fill has reached its free limit for now. Please try again later or fill it in by hand." });
    if (!res.ok) {
      logger.error("Gemini refused to read a bill", { status: res.status, body: (await res.text()).slice(0, 500) });
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Auto fill couldn't read the bill. Please try again." });
    }
    const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const answer = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    try {
      return JSON.parse(answer) as GeminiBill;
    } catch {
      logger.error("Gemini's answer for a bill wasn't JSON", { answer: answer.slice(0, 500) });
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Auto fill couldn't read the bill. Please try again." });
    }
  }

  // an active party already added with this GSTIN on an address, else this phone, else exactly this name (only when one
  // party has it)
  private async partyOf(gstin: string, phone: string, name: string): Promise<string | null> {
    const active = eq(partiesTable.isActive, true);
    if (gstin) {
      const [row] = await db
        .select({ id: partiesTable.id })
        .from(partyAddressesTable)
        .innerJoin(partiesTable, eq(partiesTable.id, partyAddressesTable.partyId))
        .where(and(active, eq(partyAddressesTable.gstin, gstin)))
        .limit(1);
      if (row) return row.id;
    }
    if (phone) {
      const [row] = await db.select({ id: partiesTable.id }).from(partiesTable).where(and(active, eq(partiesTable.phone, phone))).limit(1);
      if (row) return row.id;
    }
    if (name) {
      const rows = await db
        .select({ id: partiesTable.id })
        .from(partiesTable)
        .where(and(active, sql`lower(${partiesTable.name}) = ${name.toLowerCase()}`))
        .limit(2);
      if (rows.length === 1) return rows[0]!.id;
    }
    return null;
  }
}
