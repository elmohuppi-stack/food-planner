ALTER TABLE "food_aliases" DROP CONSTRAINT "food_aliases_food_alias_unique";--> statement-breakpoint
ALTER TABLE "food_aliases" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "food_aliases" ADD CONSTRAINT "food_aliases_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_aliases" ADD CONSTRAINT "food_aliases_food_household_alias_unique" UNIQUE NULLS NOT DISTINCT("food_id","household_id","alias");