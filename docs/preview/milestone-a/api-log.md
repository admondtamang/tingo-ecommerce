# Milestone A — API log

Every browser → API call made during the preview run (responses truncated).

### desktop · `GET /api/store/cart` → 200

```json
{"version":0,"items":[],"item_count":0,"coupon":null,"totals":{"subtotal":0,"discount":0,"shipping":0,"total":0,"currency":"USD"},"customer":{},"vendors":[],"errors":[]}

```

### desktop · `GET /api/store/cart` → 200

```json
{"version":0,"items":[],"item_count":0,"coupon":null,"totals":{"subtotal":0,"discount":0,"shipping":0,"total":0,"currency":"USD"},"customer":{},"vendors":[],"errors":[]}

```

### desktop · `POST /api/store/cart/items` → 200 · Cart-Token issued

```json
{"variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","quantity":1}
```

```json
{"version":1,"items":[{"id":"72b0fefd-9ec3-4279-b124-24d7e8d15648","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":12}],"item_count":1,"coupon":null,"totals":{"subtotal":7400,"discount":0,"shipping":0,"total":7400,"currency":"USD"},"custo …
```

### desktop · `GET /api/store/cart` → 200 · Cart-Token issued

```json
{"version":1,"items":[{"id":"72b0fefd-9ec3-4279-b124-24d7e8d15648","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":12}],"item_count":1,"coupon":null,"totals":{"subtotal":7400,"discount":0,"shipping":0,"total":7400,"currency":"USD"},"custo …
```

### desktop · `POST /api/store/cart/items` → 200 · Cart-Token issued

```json
{"variant_id":"5cbd47d7-30ac-4614-892e-515c999792c2","quantity":1}
```

```json
{"version":2,"items":[{"id":"72b0fefd-9ec3-4279-b124-24d7e8d15648","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":12},{"id":"3f6c147c-abb0-4d30-b13c-bb864638df1a","variant_id":"5cbd47d7-30ac-4614-892e-515c999792c2","product_id":"bd35978d …
```

### desktop · `POST /api/store/cart/coupon` → 422

```json
{"code":"FALL15"}
```

```json
{"code":"coupon_expired","message":"Coupon FALL15 has expired.","cart":{"version":2,"items":[{"id":"72b0fefd-9ec3-4279-b124-24d7e8d15648","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":12},{"id":"3f6c147c-abb0-4d30-b13c-bb864638df1a","va …
```

### desktop · `POST /api/store/cart/coupon` → 200 · Cart-Token issued

```json
{"code":"WELCOME10"}
```

```json
{"version":3,"items":[{"id":"72b0fefd-9ec3-4279-b124-24d7e8d15648","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":12},{"id":"3f6c147c-abb0-4d30-b13c-bb864638df1a","variant_id":"5cbd47d7-30ac-4614-892e-515c999792c2","product_id":"bd35978d …
```

### desktop · `POST /api/store/checkout` → 201

```json
{"email":"alex@example.com","name":"Alex Rivera","address":{"line1":"742 Evergreen Terrace, Apt 4B","city":"Portland","postal_code":"97205"},"payment_method":"cod"}
```

```json
{"number":"TG-84292","email":"alex@example.com","phone":null,"customer_name":"Alex Rivera","shipping_address":{"line1":"742 Evergreen Terrace, Apt 4B","city":"Portland","postal_code":"97205"},"note":"","payment_method":"cod","payment_status":"pending_collection","coupon_code":"WELCOME10","totals":{"subtotal":11200,"discount":1120,"shipping":0,"total":10080,"currency":"USD"},"items":[{"title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","quantity":1,"unit_price":7400,"line_total":7400,"vendor":{"id":"89b46d67-e1e9-4699- …
```

### desktop · `GET /api/store/cart` → 200

```json
{"version":0,"items":[],"item_count":0,"coupon":null,"totals":{"subtotal":0,"discount":0,"shipping":0,"total":0,"currency":"USD"},"customer":{},"vendors":[],"errors":[]}

```

### desktop · `GET /api/store/orders/TG-84292?key=cAwMaMbHTDHMm13J0qY7_MUaF9jjaX5bNzJoExVqEWg` → 200

```json
{"number":"TG-84292","email":"alex@example.com","phone":null,"customer_name":"Alex Rivera","shipping_address":{"line1":"742 Evergreen Terrace, Apt 4B","city":"Portland","postal_code":"97205"},"note":"","payment_method":"cod","payment_status":"pending_collection","coupon_code":"WELCOME10","totals":{"subtotal":11200,"discount":1120,"shipping":0,"total":10080,"currency":"USD"},"items":[{"title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","quantity":1,"unit_price":7400,"line_total":7400,"vendor":{"id":"89b46d67-e1e9-4699- …
```

### mobile · `GET /api/store/cart` → 200

```json
{"version":0,"items":[],"item_count":0,"coupon":null,"totals":{"subtotal":0,"discount":0,"shipping":0,"total":0,"currency":"USD"},"customer":{},"vendors":[],"errors":[]}

```

### mobile · `GET /api/store/cart` → 200

```json
{"version":0,"items":[],"item_count":0,"coupon":null,"totals":{"subtotal":0,"discount":0,"shipping":0,"total":0,"currency":"USD"},"customer":{},"vendors":[],"errors":[]}

```

### mobile · `POST /api/store/cart/items` → 200 · Cart-Token issued

```json
{"variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","quantity":1}
```

```json
{"version":1,"items":[{"id":"310fded5-603f-4b7b-a8d2-4e0b932e164c","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":11}],"item_count":1,"coupon":null,"totals":{"subtotal":7400,"discount":0,"shipping":0,"total":7400,"currency":"USD"},"custo …
```

### mobile · `GET /api/store/cart` → 200 · Cart-Token issued

```json
{"version":1,"items":[{"id":"310fded5-603f-4b7b-a8d2-4e0b932e164c","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":11}],"item_count":1,"coupon":null,"totals":{"subtotal":7400,"discount":0,"shipping":0,"total":7400,"currency":"USD"},"custo …
```

### mobile · `POST /api/store/cart/items` → 200 · Cart-Token issued

```json
{"variant_id":"5cbd47d7-30ac-4614-892e-515c999792c2","quantity":1}
```

```json
{"version":2,"items":[{"id":"310fded5-603f-4b7b-a8d2-4e0b932e164c","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":11},{"id":"a909220f-2935-473c-b48d-53e4f614e344","variant_id":"5cbd47d7-30ac-4614-892e-515c999792c2","product_id":"bd35978d …
```

### mobile · `POST /api/store/cart/coupon` → 422

```json
{"code":"FALL15"}
```

```json
{"code":"coupon_expired","message":"Coupon FALL15 has expired.","cart":{"version":2,"items":[{"id":"310fded5-603f-4b7b-a8d2-4e0b932e164c","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":11},{"id":"a909220f-2935-473c-b48d-53e4f614e344","va …
```

### mobile · `POST /api/store/cart/coupon` → 200 · Cart-Token issued

```json
{"code":"WELCOME10"}
```

```json
{"version":3,"items":[{"id":"310fded5-603f-4b7b-a8d2-4e0b932e164c","variant_id":"5180b8f3-db9a-4b1d-97a9-cc0ecf7e9f2b","product_id":"321da76c-cbdd-4a9e-b9fd-a27a54037418","slug":"everyday-pullover-hoodie","title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","vendor":{"id":"89b46d67-e1e9-4699-b3b2-7f5a33bf6df9","name":"KnitLab Studio"},"unit_price":7400,"quantity":1,"line_total":7400,"max_quantity":11},{"id":"a909220f-2935-473c-b48d-53e4f614e344","variant_id":"5cbd47d7-30ac-4614-892e-515c999792c2","product_id":"bd35978d …
```

### mobile · `POST /api/store/checkout` → 201

```json
{"phone":"+1 555 234 5678","name":"Alex Rivera","address":{"line1":"742 Evergreen Terrace, Apt 4B","city":"Portland","postal_code":"97205"},"payment_method":"cod"}
```

```json
{"number":"TG-84293","email":null,"phone":"+1 555 234 5678","customer_name":"Alex Rivera","shipping_address":{"line1":"742 Evergreen Terrace, Apt 4B","city":"Portland","postal_code":"97205"},"note":"","payment_method":"cod","payment_status":"pending_collection","coupon_code":"WELCOME10","totals":{"subtotal":11200,"discount":1120,"shipping":0,"total":10080,"currency":"USD"},"items":[{"title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","quantity":1,"unit_price":7400,"line_total":7400,"vendor":{"id":"89b46d67-e1e9-4699-b …
```

### mobile · `GET /api/store/cart` → 200

```json
{"version":0,"items":[],"item_count":0,"coupon":null,"totals":{"subtotal":0,"discount":0,"shipping":0,"total":0,"currency":"USD"},"customer":{},"vendors":[],"errors":[]}

```

### mobile · `GET /api/store/orders/TG-84293?key=UmCnRKN_1EtaHtZCidp0Gc9BSViE65vBo720YVajcOg` → 200

```json
{"number":"TG-84293","email":null,"phone":"+1 555 234 5678","customer_name":"Alex Rivera","shipping_address":{"line1":"742 Evergreen Terrace, Apt 4B","city":"Portland","postal_code":"97205"},"note":"","payment_method":"cod","payment_status":"pending_collection","coupon_code":"WELCOME10","totals":{"subtotal":11200,"discount":1120,"shipping":0,"total":10080,"currency":"USD"},"items":[{"title":"Everyday Pullover Hoodie","image_url":"/products/hoodie_cobalt.jpg","color":"Cobalt","size":"M","sku":"TG-HD-420-CBL-M","quantity":1,"unit_price":7400,"line_total":7400,"vendor":{"id":"89b46d67-e1e9-4699-b …
```
