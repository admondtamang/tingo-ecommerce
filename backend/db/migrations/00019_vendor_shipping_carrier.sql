-- Plan T, release 1: a vendor stores which delivery company it ships with, not a yes/no for UPS.
-- ups_enabled stays until release 2, because the version that is live while this runs still reads and writes it.

-- +goose Up
ALTER TABLE vendors ADD COLUMN shipping_carrier text; -- 'ups', like shipping_carriers.carrier; NULL: delivers itself
UPDATE vendors SET shipping_carrier = 'ups' WHERE ups_enabled;
ALTER TABLE vendors ADD CONSTRAINT vendors_carrier_currency CHECK (shipping_carrier <> 'ups' OR currency = 'USD');

-- Whichever column a version writes, the other one follows.
-- +goose StatementBegin
CREATE FUNCTION vendors_sync_carrier() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.shipping_carrier IS NULL AND NEW.ups_enabled THEN
            NEW.shipping_carrier := 'ups';
        END IF;
    ELSIF NEW.shipping_carrier IS NOT DISTINCT FROM OLD.shipping_carrier AND NEW.ups_enabled <> OLD.ups_enabled THEN
        NEW.shipping_carrier := CASE WHEN NEW.ups_enabled THEN 'ups' END;
    END IF;
    NEW.ups_enabled := NEW.shipping_carrier IS NOT DISTINCT FROM 'ups';
    RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER vendors_sync_carrier BEFORE INSERT OR UPDATE ON vendors
    FOR EACH ROW EXECUTE FUNCTION vendors_sync_carrier();

-- +goose Down
DROP TRIGGER vendors_sync_carrier ON vendors;
DROP FUNCTION vendors_sync_carrier();
ALTER TABLE vendors DROP COLUMN shipping_carrier; -- and its CHECK; ups_enabled is still correct
