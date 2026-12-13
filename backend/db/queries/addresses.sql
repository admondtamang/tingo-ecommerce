-- name: ListUserAddresses :many
SELECT * FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at, id;

-- name: CountUserAddresses :one
SELECT count(*) FROM addresses WHERE user_id = $1;

-- name: GetUserAddress :one
SELECT * FROM addresses WHERE id = $1 AND user_id = $2;

-- name: InsertAddress :one
INSERT INTO addresses (user_id, vendor_id, label, name, phone, line1, line2, dependent_locality, city, state,
                       state_code, postal_code, country_code, lat, lng, place_id, provider, formatted, is_default)
VALUES (sqlc.narg(user_id), sqlc.narg(vendor_id), @label, @name, @phone, @line1, @line2, @dependent_locality, @city,
        @state, @state_code, @postal_code, @country_code, sqlc.narg(lat), sqlc.narg(lng), @place_id, @provider,
        @formatted, @is_default)
RETURNING *;

-- name: UpdateUserAddress :one
UPDATE addresses
SET label = @label, name = @name, phone = @phone, line1 = @line1, line2 = @line2,
    dependent_locality = @dependent_locality, city = @city, state = @state, state_code = @state_code,
    postal_code = @postal_code, country_code = @country_code, lat = sqlc.narg(lat), lng = sqlc.narg(lng),
    place_id = @place_id, provider = @provider, formatted = @formatted, updated_at = now()
WHERE id = @id AND user_id = @user_id
RETURNING *;

-- name: ClearUserDefaultAddress :exec
UPDATE addresses SET is_default = false WHERE user_id = $1 AND is_default;

-- name: SetUserDefaultAddress :execrows
UPDATE addresses SET is_default = true, updated_at = now() WHERE id = $1 AND user_id = $2;

-- name: DeleteUserAddress :one
DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING is_default;

-- name: PromoteOldestUserAddress :exec
UPDATE addresses SET is_default = true
WHERE id = (SELECT a.id FROM addresses a WHERE a.user_id = $1 ORDER BY a.created_at, a.id LIMIT 1);

-- name: GetAddress :one
SELECT * FROM addresses WHERE id = $1;

-- name: UpdateVendorAddress :one
UPDATE addresses
SET line1 = @line1, line2 = @line2, dependent_locality = @dependent_locality, city = @city, state = @state,
    state_code = @state_code, postal_code = @postal_code, country_code = @country_code, lat = sqlc.narg(lat),
    lng = sqlc.narg(lng), place_id = @place_id, provider = @provider, formatted = @formatted, updated_at = now()
WHERE id = @id AND vendor_id = @vendor_id
RETURNING *;

-- name: ListAddressesByIDs :many
SELECT * FROM addresses WHERE id = ANY(@ids::uuid[]);

-- name: DeleteVendorAddress :exec
DELETE FROM addresses WHERE id = $1 AND vendor_id = $2;
