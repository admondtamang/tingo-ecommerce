-- +goose Up
-- Supports the hourly delete of idle guest carts (cart.RunJanitor).
CREATE INDEX carts_guest_idle_idx ON carts (updated_at) WHERE user_id IS NULL;

-- +goose Down
DROP INDEX carts_guest_idle_idx;
