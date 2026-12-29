# Sell TINGO's products on your website

**TL;DR** — One HTTP API: products, cart, shipping options, order. You build the pages, TINGO keeps prices, stock and totals right and
hands each order to the vendors. Payment is cash on delivery.

| | |
|---|---|
| Address | `https://tingo.yangla.store/api/v1` |
| Your key | Header `Api-Key: tingo_…` on every request. TINGO gives it to you |
| Format | JSON in and out. Send `Content-Type: application/json` with a body |
| Money | Whole numbers in the smallest unit: `7400` with `"currency": "USD"` is $74.00, `120000` with `"NPR"` is Rs 1,200 |
| Works from | Browsers and servers. No library needed |
| Full example | [examples/shop.html](examples/shop.html): products, cart, delivery, order, order page, in one file |

## 1. Before you start
Send TINGO:
1. The **addresses** your pages run on, like `https://shop.example` (and `http://localhost:3000` to develop). `https://shop.example` and
   `https://www.shop.example` are two addresses. Browsers can call the API only from these. Calling from a server needs none.
2. The address of your **order page**, if you have one, like `https://shop.example/orders/{number}`. The customer's email links to it, see
   [After the order](#9-after-the-order) for what that page can show.
3. Whether TINGO should **email** the customer (the confirmation, and when a package is on its way or cancelled), and the vendors about the new
   order. Both are on by default.

The key is an ID, not a password: it may be in your page's code. It can do only what a shopper can do.

## 2. The three headers
| Header | What it is | Where you get it | Keep it |
|---|---|---|---|
| `Api-Key` | Your website | From TINGO | In your code |
| `Cart-Token` | One shopper's cart | In the **answer's headers** when the first item is added. If an answer carries a new one, use the new one | With the shopper (`localStorage`). Private: whoever has it can read their name and address |
| `Order-Key` | One order | `access_key` in the answer to `POST /checkout` | With the shopper. Private, for the same reason |

Never put `Cart-Token` or `Order-Key` in an address (`?key=…`): addresses end up in logs.

## 3. An order, step by step
```bash
API=https://tingo.yangla.store/api/v1
KEY='Api-Key: tingo_your_key'
JSON='Content-Type: application/json'

# 1. Products, then one product with its sizes (variants)
curl "$API/products?per_page=20" -H "$KEY"
curl "$API/products/everyday-pullover-hoodie" -H "$KEY"

# 2. Add a size to the cart. -i shows the headers: copy Cart-Token
curl -i "$API/cart/items" -H "$KEY" -H "$JSON" -d '{"variant_id": "e3af274f-…", "quantity": 1}'
CART='Cart-Token: lG4alGeooMTn…'

# 3. Who gets it, and where
curl -X PATCH "$API/cart/customer" -H "$KEY" -H "$CART" -H "$JSON" -d '{
  "name": "Ada Lovelace", "email": "ada@example.com", "phone": "+1 503 555 0100",
  "address": {"line1": "12 Analytical St", "city": "Portland", "state": "Oregon", "state_code": "OR", "postal_code": "97201", "country_code": "US"}}'

# 4. The delivery options for this cart and address, then the shopper's choice
curl "$API/cart/shipping" -H "$KEY" -H "$CART"
curl -X PUT "$API/cart/shipping" -H "$KEY" -H "$CART" -H "$JSON" -d '{"method": "cod"}'

# 5. Order. Send the total the shopper saw (totals.total of the last cart)
curl "$API/checkout" -H "$KEY" -H "$CART" -H "$JSON" -d '{"expected_total": 7400, "expected_currency": "USD"}'

# 6. Later: the order, with each package's status
curl "$API/orders/TG-84292" -H "$KEY" -H "Order-Key: p7oA77RK6n8p…"
```

The same in JavaScript, with a small helper:
```js
const API = "https://tingo.yangla.store/api/v1";

async function tingo(method, path, body, headers = {}) {
  const token = localStorage.getItem("cart-token");
  let res, data;
  try {
    res = await fetch(API + path, {
      method,
      headers: {
        "Api-Key": "tingo_your_key",
        ...(token && { "Cart-Token": token }),
        ...(body && { "Content-Type": "application/json" }),
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
    data = await res.json();
  } catch {
    // No connection, or not an answer of the API. The request may have arrived all the same.
    throw Object.assign(new Error("No answer. Please try again."), { code: "no_answer" });
  }
  const fresh = res.headers.get("Cart-Token");
  if (fresh) localStorage.setItem("cart-token", fresh);
  if (!res.ok) throw Object.assign(new Error(data.message), data); // .code, .message, .fields, .cart
  return data;
}

const { items } = await tingo("GET", "/products?per_page=20");
const product = await tingo("GET", `/products/${items[0].slug}`);
let cart = await tingo("POST", "/cart/items", { variant_id: product.variants.find((v) => v.in_stock).id, quantity: 1 });
cart = await tingo("PATCH", "/cart/customer", {
  name: "Ada Lovelace", email: "ada@example.com", phone: "+1 503 555 0100",
  address: { line1: "12 Analytical St", city: "Portland", state: "Oregon", state_code: "OR", postal_code: "97201", country_code: "US" },
});
const { options } = await tingo("GET", "/cart/shipping");
const choice = options.find((o) => o.available);
cart = await tingo("PUT", "/cart/shipping", { method: choice.method, area: choice.area });

const order = await tingo("POST", "/checkout", { expected_total: cart.totals.total, expected_currency: cart.totals.currency });
localStorage.removeItem("cart-token");
localStorage.setItem(`order-key-${order.number}`, order.access_key);

await tingo("GET", `/orders/${order.number}`, null, { "Order-Key": order.access_key });
```

### If the answer to the checkout is lost
The order may exist although the shopper saw an error. One cart becomes one order, so **sending `POST /checkout` again with the same
`Cart-Token` is always safe**: you get the same order again, with its `access_key`, never a second one. The total you send is not compared
any more then. To get this right after a reload too:

1. Save the body of the checkout (`localStorage`) **before** you send it.
2. If your page starts and finds a saved body, get the cart before anything else. **Empty:** send the checkout again. It answers the
   order, or `cart_empty` if there was none. **Not empty:** nothing was ordered, the shopper can press the button again.
3. Remove the saved body and the token once you have the order. After a clear refusal (any code but `internal`, `rate_limited`, `order_limit`)
   remove only the saved body.

Don't change the cart in between. Once it is ordered, `GET /cart` answers an empty cart, changes answer `cart_not_found`, and adding an
item starts a new cart **with a new token**, which would overwrite the one you need. The [example](examples/shop.html) does all this in
`checkout` and `finishLostCheckout`.

## 4. Requests
| Request | Body | Answer |
|---|---|---|
| `GET /products` | Query: `page`, `per_page` (50, at most 100), `sort`, `vendor`, `category` (slugs; a category includes its subcategories). `sort` is `created_at` (oldest first, if you send none), `-created_at` (newest first), `price` or `-price` (highest first). Both price sorts list USD products before NPR ones | `{items, total, page, per_page, sort}` |
| `GET /products/:slug` | | Product with `description`, `variants`, `images`, `categories` |
| `GET /vendors` | | List: `id`, `name`, `slug`, `location`, `description`, `logo_url` (`""` = none), `product_count` |
| `GET /categories` | Query: `vendor` (slug), for only the categories that vendor sells in | List: `id`, `name`, `slug`, `parent_slug` |
| `GET /cart` | | Cart; an empty one without a token |
| `POST /cart/items` | `variant_id`, `quantity`, optional `replace_cart` | Cart. Adding the same size again adds to its quantity, at most 99 |
| `PATCH /cart/items/:id` | `quantity`, 1 to 99 | Cart. `:id` is the item's `id`, not the variant's |
| `DELETE /cart/items/:id` | | Cart |
| `POST /cart/coupon` · `DELETE /cart/coupon` | `code` | Cart |
| `PATCH /cart/customer` | Any of `name`, `email`, `phone`, `address`, `billing`, `note` | Cart. A field you leave out stays. `address` and `billing` are replaced as a whole: send every part |
| `GET /cart/shipping` | | `{currency, method, area, options}` |
| `PUT /cart/shipping` | `method`, `area` when the option has one | Cart |
| `POST /checkout` | `expected_total`, optional `expected_currency` | 201 and the order, with `access_key` |
| `GET /orders/:number` | Header `Order-Key` | The order |

New fields can appear in answers at any time, so ignore those you don't know. Nothing in `/v1` is renamed or removed.

### Product
```json
{
  "id": "9ce4c839-…", "slug": "everyday-pullover-hoodie", "title": "Everyday Pullover Hoodie", "summary": "Heavyweight fleece, cobalt", "color": "Cobalt",
  "price": 7400, "compare_at_price": null, "currency": "USD", "image_url": "https://tingo.yangla.store/products/hoodie_cobalt.jpg",
  "vendor": {"id": "68345c55-…", "name": "KnitLab Studio", "slug": "knitlab"}, "category_slugs": ["hoodies"],
  "description": "420gsm organic cotton fleece…", "images": [{"id": "bd8667c9-…", "url": "https://…"}],
  "variants": [{"id": "e3af274f-…", "size": "M", "sku": "TG-HD-420-CBL-M", "in_stock": true, "stock": 12, "image_url": null}],
  "categories": [{"name": "Hoodies", "slug": "hoodies"}], "cod_eligible": true
}
```
`description` and what follows it come only with `GET /products/:slug`. `compare_at_price` is the old price of a product on sale. Image addresses are
full addresses: use them as they are.

### Cart
```json
{
  "items": [{"id": "10f7302b-…", "variant_id": "e3af274f-…", "slug": "everyday-pullover-hoodie", "title": "Everyday Pullover Hoodie",
             "size": "M", "color": "Cobalt", "image_url": "https://…", "vendor": {"id": "68345c55-…", "name": "KnitLab Studio"},
             "unit_price": 7400, "quantity": 1, "line_total": 7400, "max_quantity": 12, "currency": "USD"}],
  "item_count": 1,
  "coupon": null,
  "totals": {"subtotal": 7400, "discount": 0, "shipping": 0, "total": 7400, "currency": "USD"},
  "customer": {"name": "Ada Lovelace", "email": "ada@example.com"},
  "shipping": {"method": "cod", "area": null, "options": [{"method": "cod", "available": true, "total": 0, "vendors": [{"vendor_id": "68345c55-…", "cents": 0}]}]},
  "vendors": [{"vendor": {"id": "68345c55-…", "name": "KnitLab Studio"}, "subtotal": 7400, "item_count": 1, "shipping": 0}],
  "errors": []
}
```
- **Every change answers the whole cart.** Show that answer; never add up prices yourself.
- `errors` lists what the shopper should know now, each with `code`, `message` and maybe `item_id`: an item that sold out, a coupon that
  no longer applies, a delivery option that was replaced. Show the messages. An item that can't be bought stays in the cart until the
  shopper removes it or lowers its quantity (`max_quantity` is what is left), and blocks the order until then.
- A cart is deleted 30 days after its last change.

### Customer
| Field | Rule at checkout |
|---|---|
| `name` | Needed |
| `email`, `phone` | At least one of them |
| `address` | `line1`, `city` and `country_code` (ISO 3166, two letters: `US`, `NP`). `postal_code` for US, CA, GB, AU, IN, DE, FR; `state` for US, CA, AU. Optional: `line2`, `dependent_locality` (ward, tole), `state_code` (found from `state` for US and CA) |
| `billing` | Optional: `{name, …address}` when it differs from the delivery address; `null` = the same |
| `note` | Optional, at most 500 characters, for the vendors |

You can save this step by step while the shopper types: `PATCH` refuses only what is wrong (an email that is none, an unknown country, a text that
is too long), and then saves nothing of that request. What is **missing** is checked at the checkout, and so is the phone number. Send the
address with all its fields, empty ones as `""`, to get every missing field in one answer.

## 5. Shipping
`GET /cart/shipping` lists what this cart can use, each option with its price for the whole order and every vendor's share of it:
```json
{
  "currency": "NPR", "method": "cod", "area": null,
  "options": [
    {"method": "cod", "area": "inside_valley",  "available": true, "total": 10000, "vendors": [{"vendor_id": "4a6477b2-…", "cents": 10000}]},
    {"method": "cod", "area": "outside_valley", "available": true, "total": 20000, "vendors": [{"vendor_id": "4a6477b2-…", "cents": 20000}]}
  ]
}
```
| Method | What it is |
|---|---|
| `cod` | The vendor's own delivery. Some vendors in Nepal have two prices, inside and outside Kathmandu Valley: then each is an option with an `area`, and the shopper must choose one |
| `ups` | UPS with a live price, listed when TINGO offers it. The cart needs the address first |

- The same block is in every cart answer (`shipping`), so you need this request only to refresh the prices.
- An option has an `area` only when its price depends on it. Then nothing is chosen for the shopper: until they pick one, `area` is `null`,
  `totals` are **without delivery**, and the checkout answers `validation_failed` on `delivery_area`.
- Each vendor sends its own package.
- Read `shipping.method` in the answer. If your choice isn't possible, another option is used and `errors` has `shipping_method_changed` until the
  shopper chooses again.

An option with `"available": false` can't be chosen; ignore its `total`. Its `reason`:

| Reason | Meaning |
|---|---|
| `address_needed` | The price depends on the address, and it isn't complete yet |
| `ups_error` | UPS gave no price right now. Try again, or use another option |
| `cod_unavailable` | A product or vendor in the cart doesn't take cash on delivery |
| `vendor_cod_only` | A vendor in the cart delivers only by itself |
| `no_ship_from` | A vendor in the cart isn't set up for UPS yet |

## 6. Currencies
A product has one currency, USD or NPR, and so does a cart. There is no conversion. Adding a product in the other currency answers
`currency_mismatch`: ask the shopper, then send the same request with `"replace_cart": true` to empty the cart and start over. Token and
customer stay.

## 7. Errors
Every error has this shape. `message` is English and made for shoppers, `code` is for your program:
```json
{"code": "insufficient_stock", "message": "Only 2 left of White Tee (M).", "cart": {}}
```
`cart` (the cart as it is now) comes with most 409 answers, `fields` (a message per field, like `address.city`) with `validation_failed`.

| Status | Code | What to do |
|---|---|---|
| 400 | `bad_request` | The body is not valid JSON, or an id is not an id |
| 401 | `invalid_api_key` | Send your key in `Api-Key`, exactly as you got it |
| 403 | `origin_not_allowed` | Ask TINGO to add the address your page runs on |
| 403 | `api_key_off` | TINGO turned your website off. Contact them |
| 404 | `not_found` | No such product or order, or the wrong `Order-Key` |
| 404 | `cart_not_found` | The cart was ordered, or is too old. First check [for a lost answer](#if-the-answer-to-the-checkout-is-lost), then forget the token and start a new cart |
| 409 | `insufficient_stock` | Show the message and the cart |
| 409 | `unavailable` | The product or size is not for sale any more. Same |
| 409 | `currency_mismatch` | See [Currencies](#6-currencies) |
| 409 | `shipping_unavailable` | Get the options again and let the shopper choose |
| 409 | `cart_empty` | Nothing to order |
| 409 | `cart_invalid` | An item in the cart can't be bought. `cart.errors` says which; the shopper has to remove it or lower its quantity |
| 409 | `total_changed` | A price moved since the shopper looked. Show `cart`, let them confirm, order again with the new total |
| 409, 422 | `coupon_invalid`, `coupon_expired`, `coupon_min_subtotal`, `coupon_exhausted` | Show the message. At checkout also show the cart: it no longer has the discount |
| 422 | `validation_failed` | Show each message in `fields` at its field. (see below) |
| 429 | `rate_limited` | Wait a second and try again |
| 429 | `order_limit` | Wait a minute. The cart is kept |
| 500 | `internal` | Try again. A checkout is safe to repeat |

The names in `fields`:

| From | Names |
|---|---|
| Customer | `name`, `email`, `phone`, `note`, `address.line1`, `address.city`, `address.state`, `address.postal_code`, `address.country_code`, `billing.name`, `billing.line1` and so on |
| Customer, without an input of that name | `contact` (neither email nor phone), `delivery_area` (an `area` still has to be chosen) |
| Other requests | The name you sent: `quantity`, `variant_id`, `method`, `area`, `expected_total`, `page`, `per_page`, `sort`. Also when a value has the wrong type, like `"1"` for `1` |

## 8. Limits
| What | Limit |
|---|---|
| Requests of one visitor (IP address) | 10 a second, short bursts of 50 |
| Orders of one visitor | 10 a minute. Tries that fail and repeated requests don't count |
| Changes of the address or delivery option | 1 a second for one cart, short bursts of 30 |
| Orders of your whole website | About 60 a minute |

A refused request can be sent again after a second (`rate_limited`) or a minute (`order_limit`).

**If your server calls the API, it is one visitor.** Keep the product list for a few minutes instead of asking on every page, and tell TINGO
if you need more.

## 9. After the order
The answer to the checkout and to `GET /orders/:number` (without `access_key`):
```json
{
  "number": "TG-84292", "created_at": "2026-12-29T10:55:54Z", "access_key": "p7oA77RK6n8p…",
  "customer_name": "Ada Lovelace", "email": "ada@example.com", "phone": "+1 503 555 0100", "note": "",
  "shipping_address": {"line1": "12 Analytical St", "city": "Portland", "formatted": "12 Analytical St, Portland, OR 97201, US"},
  "billing_address": {"name": "Ada Lovelace", "line1": "12 Analytical St"},
  "shipping_method": "cod", "delivery_area": null, "payment_method": "cod", "payment_status": "pending_collection", "coupon_code": null,
  "totals": {"subtotal": 7400, "discount": 0, "shipping": 0, "total": 7400, "currency": "USD"},
  "items": [{"title": "Everyday Pullover Hoodie", "size": "M", "color": "Cobalt", "sku": "TG-HD-420-CBL-M", "image_url": "https://…",
             "quantity": 1, "unit_price": 7400, "line_total": 7400, "vendor": {"id": "68345c55-…", "name": "KnitLab Studio"}}],
  "vendor_orders": [{"vendor": {"id": "68345c55-…", "name": "KnitLab Studio"}, "status": "out_for_delivery", "shipping": 0, "total": 7400,
                     "tracking": {"carrier": "ups", "number": "1Z…", "url": "https://…"}}]
}
```
`vendor_orders` has one entry for each package; its items are those with the same `vendor.id`.

`status` is `pending`, `out_for_delivery`, `collected` (delivered and paid) or `cancelled`. `payment_status` becomes `collected` when all
packages are. `tracking` is `null` until the vendor adds a number. TINGO doesn't call your website when something changes: ask when the customer opens the order page.

**Your order page, opened from the email.** The link has only the order's number, not its key. So the page can show the order in the browser it was
ordered with, where you saved the `access_key`. In another browser, say so. If your customers have accounts on your website, save number
and `access_key` on your server too and show the order when they are signed in. Never show an order to someone who knows only its number.

## 10. Before you go live
- [ ] Your live address is on the list, not only `localhost`
- [ ] The checkout shows the total from the last cart and handles `total_changed`
- [ ] The order's `access_key` is saved before the cart token is removed, and a lost answer is handled, also after a reload
- [ ] The messages in `errors` and `fields` are shown to the shopper
- [ ] Your order page opens from the link in the email, and says something helpful in another browser

Not possible yet: paying online, cancelling or changing an order, customer accounts, a list of your orders. Ask TINGO for those.

Verified against: branch `s-shop-api`, 2026-12-29 (plan S); price sorts and the categories filter: plan V, same day
