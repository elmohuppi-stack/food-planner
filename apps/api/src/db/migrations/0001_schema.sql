CREATE TABLE "household_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"name" text NOT NULL,
	"portion_factor" numeric(4, 2) DEFAULT '1.00' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_members_factor_check" CHECK ("household_members"."portion_factor" > 0)
);
--> statement-breakpoint
CREATE TABLE "households" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"default_cost_strategy" text DEFAULT 'last_purchase' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "households_cost_strategy_check" CHECK ("households"."default_cost_strategy" in ('last_purchase', 'cheapest', 'average', 'reference'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" text,
	"role" text DEFAULT 'owner' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_role_check" CHECK ("users"."role" in ('owner', 'member', 'viewer')),
	CONSTRAINT "users_email_lowercase_check" CHECK ("users"."email" = lower("users"."email"))
);
--> statement-breakpoint
CREATE TABLE "food_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"alias" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_aliases_food_alias_unique" UNIQUE("food_id","alias")
);
--> statement-breakpoint
CREATE TABLE "food_alternatives" (
	"food_id" uuid NOT NULL,
	"alternative_food_id" uuid NOT NULL,
	"note" text,
	CONSTRAINT "food_alternatives_food_id_alternative_food_id_pk" PRIMARY KEY("food_id","alternative_food_id"),
	CONSTRAINT "food_alternatives_distinct_check" CHECK ("food_alternatives"."food_id" <> "food_alternatives"."alternative_food_id")
);
--> statement-breakpoint
CREATE TABLE "food_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "food_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "food_unit_conversions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"unit" text NOT NULL,
	"base_amount" numeric(10, 3) NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_unit_conversions_food_unit_unique" UNIQUE("food_id","unit"),
	CONSTRAINT "food_unit_conversions_unit_check" CHECK ("food_unit_conversions"."unit" in ('mg', 'g', 'kg', 'ml', 'cl', 'l', 'tl', 'el', 'tasse', 'prise', 'stueck', 'bund', 'dose', 'packung', 'scheibe', 'zehe', 'becher', 'glas', 'handvoll')),
	CONSTRAINT "food_unit_conversions_amount_check" CHECK ("food_unit_conversions"."base_amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "foods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid,
	"name" text NOT NULL,
	"category_id" uuid,
	"base_unit" text NOT NULL,
	"density_g_per_ml" numeric(6, 3),
	"diet_flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"season_months" integer[],
	"reference_price_cents_per_k" numeric(12, 4),
	"bls_code" text,
	"is_basic" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "foods_bls_code_unique" UNIQUE("bls_code"),
	CONSTRAINT "foods_base_unit_check" CHECK ("foods"."base_unit" in ('g', 'ml')),
	CONSTRAINT "foods_density_check" CHECK ("foods"."density_g_per_ml" is null or "foods"."density_g_per_ml" > 0),
	CONSTRAINT "foods_diet_flags_check" CHECK ("foods"."diet_flags" <@ ARRAY['vegetarian','vegan','gluten_free','lactose_free']::text[]),
	CONSTRAINT "foods_season_months_check" CHECK ("foods"."season_months" is null or "foods"."season_months" <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]),
	CONSTRAINT "foods_reference_price_check" CHECK ("foods"."reference_price_cents_per_k" is null or "foods"."reference_price_cents_per_k" >= 0)
);
--> statement-breakpoint
CREATE TABLE "food_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid,
	"food_id" uuid NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"package_size" numeric(10, 3) NOT NULL,
	"ean" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"retrieved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_products_package_size_check" CHECK ("food_products"."package_size" > 0),
	CONSTRAINT "food_products_source_check" CHECK ("food_products"."source" in ('manual', 'off')),
	CONSTRAINT "food_products_ean_check" CHECK ("food_products"."ean" is null or "food_products"."ean" ~ '^[0-9]{8,14}$')
);
--> statement-breakpoint
CREATE TABLE "product_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"store_id" uuid,
	"price_cents" integer NOT NULL,
	"package_size" numeric(10, 3) NOT NULL,
	"unit_price_cents_per_k" numeric(14, 4) GENERATED ALWAYS AS ((price_cents::numeric * 1000 / nullif(package_size, 0))) STORED,
	"observed_on" date NOT NULL,
	"kind" text NOT NULL,
	"is_offer" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_prices_price_check" CHECK ("product_prices"."price_cents" >= 0),
	CONSTRAINT "product_prices_package_size_check" CHECK ("product_prices"."package_size" > 0),
	CONSTRAINT "product_prices_kind_check" CHECK ("product_prices"."kind" in ('purchase', 'receipt', 'manual', 'open_prices', 'other'))
);
--> statement-breakpoint
CREATE TABLE "stores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"name" text NOT NULL,
	"chain" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "food_nutrients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid,
	"product_id" uuid,
	"nutrient_code" text NOT NULL,
	"per_100" numeric(10, 3) NOT NULL,
	"source_id" uuid NOT NULL,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_nutrients_unique" UNIQUE NULLS NOT DISTINCT("food_id","product_id","nutrient_code","source_id"),
	CONSTRAINT "food_nutrients_target_check" CHECK (num_nonnulls("food_nutrients"."food_id", "food_nutrients"."product_id") = 1),
	CONSTRAINT "food_nutrients_value_check" CHECK ("food_nutrients"."per_100" >= 0)
);
--> statement-breakpoint
CREATE TABLE "nutrient_definitions" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "nutrient_definitions_code_check" CHECK ("nutrient_definitions"."code" in ('energy_kcal', 'protein', 'carbs', 'fat', 'sat_fat', 'fiber', 'sugar', 'salt')),
	CONSTRAINT "nutrient_definitions_unit_check" CHECK ("nutrient_definitions"."unit" in ('kcal', 'g'))
);
--> statement-breakpoint
CREATE TABLE "nutrition_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"license" text,
	"url" text,
	"quality_rank" integer NOT NULL,
	CONSTRAINT "nutrition_sources_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "recipe_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "recipe_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "recipe_category_links" (
	"recipe_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	CONSTRAINT "recipe_category_links_recipe_id_category_id_pk" PRIMARY KEY("recipe_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "recipe_cook_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"cooked_on" date NOT NULL,
	"servings" numeric(5, 2) NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_cook_log_servings_check" CHECK ("recipe_cook_log"."servings" > 0)
);
--> statement-breakpoint
CREATE TABLE "recipe_ingredients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"group_label" text,
	"raw_text" text NOT NULL,
	"food_id" uuid,
	"amount" numeric(10, 3),
	"unit" text,
	"preparation" text,
	"optional" boolean DEFAULT false NOT NULL,
	CONSTRAINT "recipe_ingredients_position_unique" UNIQUE("recipe_id","position"),
	CONSTRAINT "recipe_ingredients_amount_check" CHECK ("recipe_ingredients"."amount" is null or "recipe_ingredients"."amount" >= 0),
	CONSTRAINT "recipe_ingredients_unit_check" CHECK ("recipe_ingredients"."unit" is null or "recipe_ingredients"."unit" in ('mg', 'g', 'kg', 'ml', 'cl', 'l', 'tl', 'el', 'tasse', 'prise', 'stueck', 'bund', 'dose', 'packung', 'scheibe', 'zehe', 'becher', 'glas', 'handvoll'))
);
--> statement-breakpoint
CREATE TABLE "recipe_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"text" text NOT NULL,
	CONSTRAINT "recipe_steps_position_unique" UNIQUE("recipe_id","position")
);
--> statement-breakpoint
CREATE TABLE "recipe_tag_links" (
	"recipe_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "recipe_tag_links_recipe_id_tag_id_pk" PRIMARY KEY("recipe_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"image_path" text,
	"servings" numeric(5, 2) NOT NULL,
	"prep_minutes" integer,
	"total_minutes" integer,
	"difficulty" smallint,
	"rating" smallint,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"notes" text,
	"parent_recipe_id" uuid,
	"variant_label" text,
	"source_url" text,
	"last_cooked_on" date,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipes_servings_check" CHECK ("recipes"."servings" > 0),
	CONSTRAINT "recipes_difficulty_check" CHECK ("recipes"."difficulty" is null or "recipes"."difficulty" between 1 and 3),
	CONSTRAINT "recipes_rating_check" CHECK ("recipes"."rating" is null or "recipes"."rating" between 1 and 5),
	CONSTRAINT "recipes_minutes_check" CHECK (("recipes"."prep_minutes" is null or "recipes"."prep_minutes" >= 0) and ("recipes"."total_minutes" is null or "recipes"."total_minutes" >= 0))
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "tags_household_name_unique" UNIQUE("household_id","name")
);
--> statement-breakpoint
CREATE TABLE "recipe_metrics" (
	"recipe_id" uuid NOT NULL,
	"cost_strategy" text NOT NULL,
	"calc_version" integer NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"as_of" text NOT NULL,
	"inputs_hash" text NOT NULL,
	"servings" numeric(5, 2) NOT NULL,
	"total_cost_cents" numeric(14, 4),
	"cost_per_serving_cents" numeric(14, 4),
	"cost_complete" boolean NOT NULL,
	"kcal_per_serving" numeric(12, 3),
	"protein_per_serving" numeric(12, 3),
	"carbs_per_serving" numeric(12, 3),
	"fat_per_serving" numeric(12, 3),
	"fiber_per_serving" numeric(12, 3),
	"sat_fat_per_serving" numeric(12, 3),
	"sugar_per_serving" numeric(12, 3),
	"salt_per_serving" numeric(12, 3),
	"nutrition_complete" boolean NOT NULL,
	"required_nutrition_complete" boolean NOT NULL,
	"protein_per_euro" numeric(12, 3),
	"cost_per_100g_protein_cents" numeric(14, 4),
	"diet_flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"detail" jsonb NOT NULL,
	CONSTRAINT "recipe_metrics_recipe_id_cost_strategy_pk" PRIMARY KEY("recipe_id","cost_strategy"),
	CONSTRAINT "recipe_metrics_cost_strategy_check" CHECK ("recipe_metrics"."cost_strategy" in ('last_purchase', 'cheapest', 'average', 'reference'))
);
--> statement-breakpoint
ALTER TABLE "household_members" ADD CONSTRAINT "household_members_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_aliases" ADD CONSTRAINT "food_aliases_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_alternatives" ADD CONSTRAINT "food_alternatives_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_alternatives" ADD CONSTRAINT "food_alternatives_alternative_food_id_foods_id_fk" FOREIGN KEY ("alternative_food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_unit_conversions" ADD CONSTRAINT "food_unit_conversions_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_category_id_food_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."food_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_products" ADD CONSTRAINT "food_products_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_products" ADD CONSTRAINT "food_products_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_prices" ADD CONSTRAINT "product_prices_product_id_food_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."food_products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_prices" ADD CONSTRAINT "product_prices_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_nutrients" ADD CONSTRAINT "food_nutrients_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_nutrients" ADD CONSTRAINT "food_nutrients_product_id_food_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."food_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_nutrients" ADD CONSTRAINT "food_nutrients_nutrient_code_nutrient_definitions_code_fk" FOREIGN KEY ("nutrient_code") REFERENCES "public"."nutrient_definitions"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_nutrients" ADD CONSTRAINT "food_nutrients_source_id_nutrition_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."nutrition_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_category_links" ADD CONSTRAINT "recipe_category_links_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_category_links" ADD CONSTRAINT "recipe_category_links_category_id_recipe_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."recipe_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_cook_log" ADD CONSTRAINT "recipe_cook_log_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_steps" ADD CONSTRAINT "recipe_steps_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_tag_links" ADD CONSTRAINT "recipe_tag_links_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_tag_links" ADD CONSTRAINT "recipe_tag_links_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_parent_recipe_id_recipes_id_fk" FOREIGN KEY ("parent_recipe_id") REFERENCES "public"."recipes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_metrics" ADD CONSTRAINT "recipe_metrics_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "household_members_household_idx" ON "household_members" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "users_household_idx" ON "users" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "food_aliases_alias_trgm_idx" ON "food_aliases" USING gin ("alias" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "foods_name_trgm_idx" ON "foods" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "foods_category_idx" ON "foods" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "foods_household_idx" ON "foods" USING btree ("household_id");--> statement-breakpoint
CREATE UNIQUE INDEX "food_products_ean_unique" ON "food_products" USING btree ("ean") WHERE "food_products"."ean" is not null;--> statement-breakpoint
CREATE INDEX "food_products_food_idx" ON "food_products" USING btree ("food_id");--> statement-breakpoint
CREATE INDEX "food_products_name_trgm_idx" ON "food_products" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "product_prices_product_date_idx" ON "product_prices" USING btree ("product_id","observed_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "stores_household_idx" ON "stores" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "food_nutrients_food_idx" ON "food_nutrients" USING btree ("food_id");--> statement-breakpoint
CREATE INDEX "food_nutrients_product_idx" ON "food_nutrients" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "recipe_cook_log_recipe_idx" ON "recipe_cook_log" USING btree ("recipe_id","cooked_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "recipe_ingredients_food_idx" ON "recipe_ingredients" USING btree ("food_id");--> statement-breakpoint
CREATE INDEX "recipes_household_idx" ON "recipes" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "recipes_name_trgm_idx" ON "recipes" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "recipes_parent_idx" ON "recipes" USING btree ("parent_recipe_id");--> statement-breakpoint
CREATE INDEX "recipe_metrics_cost_idx" ON "recipe_metrics" USING btree ("cost_strategy","cost_per_serving_cents");--> statement-breakpoint
CREATE INDEX "recipe_metrics_protein_idx" ON "recipe_metrics" USING btree ("cost_strategy","protein_per_serving");--> statement-breakpoint
CREATE INDEX "recipe_metrics_kcal_idx" ON "recipe_metrics" USING btree ("cost_strategy","kcal_per_serving");