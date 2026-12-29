-- Other websites that sell through /v1 (plan S).

-- name: GetApiClientByKey :one
SELECT * FROM api_clients WHERE key = $1;

-- name: GetApiClient :one
SELECT * FROM api_clients WHERE id = $1;

-- name: CreateApiClient :one
INSERT INTO api_clients (name, key, origins, order_url, email_customer, email_vendor, active)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: UpdateApiClient :one
UPDATE api_clients SET name = $2, origins = $3, order_url = $4, email_customer = $5, email_vendor = $6, active = $7
WHERE id = $1
RETURNING *;

-- name: ListApiClients :many
SELECT * FROM api_clients
WHERE (sqlc.narg(q)::text IS NULL OR name ILIKE '%' || sqlc.narg(q) || '%' OR array_to_string(origins, ' ') ILIKE '%' || sqlc.narg(q) || '%')
ORDER BY
  CASE WHEN @sort::text = 'name'        THEN lower(name) END ASC,
  CASE WHEN @sort::text = '-name'       THEN lower(name) END DESC,
  CASE WHEN @sort::text = 'created_at'  THEN created_at END ASC,
  CASE WHEN @sort::text = '-created_at' THEN created_at END DESC,
  id
LIMIT @lim OFFSET @off;

-- name: CountApiClients :one
SELECT count(*) FROM api_clients
WHERE (sqlc.narg(q)::text IS NULL OR name ILIKE '%' || sqlc.narg(q) || '%' OR array_to_string(origins, ' ') ILIKE '%' || sqlc.narg(q) || '%');

-- name: CreateApiClientCart :one
INSERT INTO carts (token_hash, api_client_id) VALUES ($1, @api_client_id::uuid) RETURNING *;

-- name: GetOrderByCartToken :one
-- The order a /v1 cart became, for the same checkout sent again.
SELECT * FROM orders WHERE cart_token_hash = $1 AND api_client_id = @api_client_id::uuid;

-- name: CountRecentApiOrders :one
SELECT count(*) FROM orders WHERE api_client_id = @api_client_id::uuid AND created_at > now() - interval '1 minute';
