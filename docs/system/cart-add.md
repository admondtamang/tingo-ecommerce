# Add to cart

How a product gets into the cart: the request, every answer it can give, and what a client has to do. Totals, delivery
and checkout are in [cart-checkout.md](cart-checkout.md). All examples are real responses from the demo data.

**In short:** `POST /store/cart/items` with a variant and a quantity. The answer is always the **whole cart**, already
recalculated. Show it as it is; never compute totals or merge lines in the client.

```mermaid
sequenceDiagram
    actor S as Shopper
    participant P as product-purchase.tsx
    participant CP as CartProvider.run
    participant A as cartApi.addItem
    participant H as cart handler (addItem)
    participant DB as Postgres
    S->>P: choose size and quantity, Add to cart
    P->>CP: run(() => cartApi.addItem(variant, qty))
    CP->>A: pending = true
    A->>H: POST /api/store/cart/items + Cart-Token (if any)
    H->>H: check variant_id and quantity (1 to 99)
    H->>DB: BEGIN, find and lock the cart, or create one
    H->>DB: read variant, product, vendor, stock
    H->>DB: upsert line (existing + new quantity), version + 1
    H->>DB: reload, Calculate, COMMIT
    H-->>A: 200 Cart (+ Cart-Token for a guest)
    A->>A: keep the token in localStorage
    A-->>CP: Cart
    CP-->>P: cart state replaced, null = no error
    P->>S: go to /cart
```

## Request

`POST /store/cart/items` (in the browser: `/api/store/cart/items`)

| Part | Value |
|---|---|
| `Content-Type` | `application/json` |
| `Cart-Token` | The guest's token. Leave it out on the first call. Not needed when signed in (session cookie) |
| `variant_id` | The **size** to buy: `variants[].id` from `GET /store/products/:slug`, not the product id |
| `quantity` | 1 to 99, how many to **add** |

```bash
curl -i -X POST http://localhost:8080/store/cart/items \
  -H 'Content-Type: application/json' \
  -d '{"variant_id":"ef27ffb0-644d-4587-844f-c434aadf0b7c","quantity":2}'
```

## Answer: 200 with the full cart

Money is integer cents. The type is `Cart` in `web/lib/types.ts`.

```json
{
  "version": 1,
  "items": [{
    "id": "df847a2c-af56-4d08-8679-f2d640fce4cf",
    "variant_id": "ef27ffb0-644d-4587-844f-c434aadf0b7c",
    "product_id": "572e80a6-219c-41af-b824-d133ef6572f4",
    "slug": "himal-zip-hoodie", "title": "Himal Zip Hoodie",
    "image_url": "/products/hoodie_cobalt.jpg", "color": "Cobalt", "size": "L", "sku": "YG-HD-ZIP-L",
    "vendor": { "id": "d27d280a-f4d6-4677-ad6a-cd1961a05d58", "name": "Yangla Clothing" },
    "unit_price": 6900, "quantity": 2, "line_total": 13800, "max_quantity": 10
  }],
  "item_count": 2,
  "coupon": null,
  "totals": { "subtotal": 13800, "discount": 0, "shipping": 250, "total": 14050, "currency": "USD" },
  "customer": { "billing": null, "save_address": false },
  "shipping": {
    "method": "cod",
    "options": [{ "method": "cod", "available": true, "total": 250,
      "vendors": [{ "vendor_id": "d27d280a-f4d6-4677-ad6a-cd1961a05d58", "cents": 250 }] }]
  },
  "vendors": [{ "vendor": { "id": "d27d280a-f4d6-4677-ad6a-cd1961a05d58", "name": "Yangla Clothing" },
    "subtotal": 13800, "item_count": 2, "shipping": 250 }],
  "errors": []
}
```

- `items[].id` is the **line** id. Use it, not `variant_id`, to change or remove the line.
- `max_quantity` is what the quantity stepper may go up to.
- `errors` lists problems in the cart as it stands (e.g. a line that sold out since). A 200 can still carry some.

## Which cart is used

```mermaid
flowchart TD
    R[POST /store/cart/items] --> Q{Signed in?}
    Q -- yes --> U[The account cart, same on every device]
    Q -- no --> T{Cart-Token known?}
    T -- yes --> G[That guest cart]
    T -- "no, or missing" --> N[New guest cart,<br/>its token in the Cart-Token response header]
    G -- "sign-in" --> U
```

- The token is a 43-character random string. Only its SHA-256 is stored, so a lost token cannot be recovered.
- Save the `Cart-Token` **response** header every time it is present. An expired token gets a new cart, not an error.
- At sign-in the guest cart merges into the account cart, and the web drops the token.

## Rules

1. **Adding adds.** The same size twice gives one line with the quantities summed (2, then 1 more → 3). The call is
   therefore not safe to retry blindly: after a network failure, `GET /store/cart` first.
2. **Stock is checked, not reserved.** Existing + new quantity must fit the stock now. Units are only taken at
   checkout, so an item in the cart can still sell out.
3. **All or nothing.** A refused add changes nothing, and does not create a cart for a new guest.
4. **One change at a time.** The cart row is locked, so two tabs adding at once both count. `version` goes up by 1.

## When it is refused

The body is `{code, message, fields?, cart?}`. `message` is ready to show to the shopper.

| Status | `code` | When | What the client does |
|---|---|---|---|
| 400 | `bad_request` | The body is not valid JSON, or `variant_id` is not a UUID | Fix the client |
| 403 | `bad_origin` | A browser call from another site | Call through `/api` on the store's own origin |
| 404 | `not_found` | No such variant | Reload the product |
| 409 | `insufficient_stock` | Not enough left, counting what is already in the cart | Show `message`, replace the cart with `cart` |
| 409 | `unavailable` | Sold out, or the product or vendor is not active | Same |
| 422 | `validation_failed` | No variant, quantity not 1 to 99, or the line would pass 99 | Show `fields.variant_id` / `fields.quantity` |

```json
{
  "code": "insufficient_stock",
  "message": "Only 10 left of Himal Zip Hoodie (L).",
  "cart": { "version": 2, "item_count": 3, "…": "the full current cart" }
}
```

## Using it in the web app

Never call `fetch` from a component. `cartApi` handles the token, and `run` from `useCart()` replaces the cart
everywhere (header count included), also when an error carries a cart:

```tsx
const { run, pending } = useCart();

const error = await run(() => cartApi.addItem(variant.id, qty)); // null = added
if (error) setError(error);
else router.push("/cart");
```

Disable the button while `pending`, so a double click does not add twice.

## Next calls

All answer the full cart too. Without a cart they answer 404 `cart_not_found`.

| Call | Does |
|---|---|
| `GET /store/cart` | Read the cart. No cart yet: an empty one with `version: 0`, never a 404 |
| `PATCH /store/cart/items/:id` `{quantity}` | **Set** the quantity (not add) |
| `DELETE /store/cart/items/:id` | Remove the line |

Code: `backend/internal/cart/handler.go` (`addItem`, `mutate`), `web/components/product-purchase.tsx`,
`web/components/cart-provider.tsx`, `web/lib/api.ts` (`cartApi`).

Verified against: `main` @ ca14b85
