ALTER TABLE "stock_count_products" ADD CONSTRAINT "stock_count_reason_fits" CHECK ("stock_count_products"."discrepancy_reason" IS NULL
        OR "stock_count_products"."discrepancy_reason" = 'other'
        OR ("stock_count_products"."counted_quantity" < "stock_count_products"."system_quantity" AND "stock_count_products"."discrepancy_reason" IN ('physical_damage', 'theft', 'sale_not_recorded'))
        OR ("stock_count_products"."counted_quantity" > "stock_count_products"."system_quantity" AND "stock_count_products"."discrepancy_reason" = 'purchase_not_recorded'));