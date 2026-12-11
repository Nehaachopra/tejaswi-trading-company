ALTER TABLE "sale_order_products" ADD COLUMN "dispatched_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sale_order_products" ADD CONSTRAINT "sale_order_products_dispatched_quantity_non_negative" CHECK ("sale_order_products"."dispatched_quantity" >= 0);--> statement-breakpoint
-- existing orders: each row's dispatched count from its order's sales that still stand (as saleOrderProgress works it
-- out): a named row counts every pack of its product; an open row counts packs of any product of its sub-category and
-- pack size beyond what a named row of that product took
WITH "sold" AS (
  SELECT s."order_id", sp."product_id", sum(sp."quantity")::int AS "quantity",
    p."sub_category_id",
    coalesce(sc."name", dp."sub_category_name") AS "sub_category_name",
    coalesce(p."pack_size", dp."pack_size") AS "pack_size",
    coalesce(p."pack_size_code", dp."pack_size_code") AS "pack_size_code",
    coalesce(p."pack_count", dp."pack_count") AS "pack_count"
  FROM "sale_products" sp
  JOIN "sales" s ON s."id" = sp."sale_id"
  JOIN "transactions" t ON t."id" = s."transaction_id" AND t."status" = 'active'
  LEFT JOIN "products" p ON p."id" = sp."product_id"
  LEFT JOIN "sub_categories" sc ON sc."id" = p."sub_category_id"
  LEFT JOIN "deleted_products" dp ON dp."id" = sp."product_id"
  WHERE s."order_id" IS NOT NULL
  GROUP BY s."order_id", sp."product_id", p."sub_category_id", sc."name", dp."sub_category_name", p."pack_size", dp."pack_size",
    p."pack_size_code", dp."pack_size_code", p."pack_count", dp."pack_count"
),
"spare" AS (
  SELECT so.*, greatest(0, so."quantity" - coalesce((
    SELECT sum(n."quantity_ordered") FROM "sale_order_products" n
    WHERE n."sale_order_id" = so."order_id" AND n."product_id" = so."product_id"), 0))::int AS "left"
  FROM "sold" so
),
"went" AS (
  SELECT l."id", CASE
    WHEN l."product_id" IS NOT NULL THEN coalesce((
      SELECT sum(so."quantity") FROM "sold" so WHERE so."order_id" = l."sale_order_id" AND so."product_id" = l."product_id"), 0)
    ELSE coalesce((
      SELECT sum(sp."left") FROM "spare" sp
      WHERE sp."order_id" = l."sale_order_id" AND sp."pack_size" = l."pack_size" AND sp."pack_size_code" = l."pack_size_code"
        AND sp."pack_count" = l."pack_count"
        AND (CASE WHEN sp."sub_category_id" IS NOT NULL THEN sp."sub_category_id" = l."sub_category_id"
                  ELSE sp."sub_category_name" = l."sub_category_name" END)), 0)
  END::int AS "n"
  FROM "sale_order_products" l
)
UPDATE "sale_order_products" l SET "dispatched_quantity" = w."n" FROM "went" w WHERE w."id" = l."id" AND w."n" > 0;
