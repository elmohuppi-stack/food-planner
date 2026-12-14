-- Preise werden nur angehängt, nie überschrieben (Historisierung, SDD Kap. 6.3).
-- Korrekturen erfolgen als neue Zeile.
CREATE FUNCTION product_prices_block_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'product_prices ist append-only: Preise nicht ändern, sondern eine neue Zeile anlegen'
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER product_prices_no_update
  BEFORE UPDATE ON product_prices
  FOR EACH ROW EXECUTE FUNCTION product_prices_block_update();
