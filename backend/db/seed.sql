-- Demo data (development only). Wipes everything and reloads the catalog
-- the storefront mock used, so screens look identical against the real API.
TRUNCATE admin_audit, password_tokens, sessions, outbox, order_items, vendor_orders, orders, cart_items, carts, coupons,
         product_variants, product_categories, products, categories, vendors,
         org_memberships, organizations, users RESTART IDENTITY CASCADE;
ALTER SEQUENCE order_number_seq RESTART WITH 84292;

-- Users. Every demo account's password is "tingo-demo-pass" (argon2id below).
-- Demo data only: never load this seed into a real deployment.
INSERT INTO users (email, name, is_super_admin, password_hash) VALUES
    ('admin@tingo.store', 'TINGO Admin', true,  '$argon2id$v=19$m=19456,t=2,p=1$i+5g2FIMJSEUiy0ywuPUgw$YwBgRDRozxfWoilv7S67Cly5g/1DFOozrMSsRBarsaE'),
    ('owner@knitlab.co',  'Kira Lab',    false, '$argon2id$v=19$m=19456,t=2,p=1$i+5g2FIMJSEUiy0ywuPUgw$YwBgRDRozxfWoilv7S67Cly5g/1DFOozrMSsRBarsaE'),
    ('owner@yangla.store', 'Yangla Owner', false, '$argon2id$v=19$m=19456,t=2,p=1$i+5g2FIMJSEUiy0ywuPUgw$YwBgRDRozxfWoilv7S67Cly5g/1DFOozrMSsRBarsaE'),
    ('shopper@tingo.store', 'Sam Shopper', false, '$argon2id$v=19$m=19456,t=2,p=1$i+5g2FIMJSEUiy0ywuPUgw$YwBgRDRozxfWoilv7S67Cly5g/1DFOozrMSsRBarsaE');

-- Organizations: one org manages two vendors, another manages one.
INSERT INTO organizations (name, slug) VALUES
    ('Northwind Collective', 'northwind'),
    ('Base Loom Co.', 'base-loom'),
    ('Yangla', 'yangla');

INSERT INTO org_memberships (org_id, user_id, role)
SELECT o.id, u.id, 'owner' FROM organizations o, users u
WHERE (o.slug, u.email) IN (('northwind', 'owner@knitlab.co'), ('yangla', 'owner@yangla.store'));

-- Base Loom has no notification email on purpose: shows that vendor emails
-- are skipped when not configured.
INSERT INTO vendors (org_id, name, slug, location, notification_email, commission_bps, dispatch_sla)
SELECT o.id, v.name, v.slug, v.location, v.email, v.bps, v.sla
FROM (VALUES
    ('northwind', 'KnitLab Studio',    'knitlab',   'Portland, OR', 'ops@knitlab.co',     1200, '24h'),
    ('northwind', 'Northline Apparel', 'northline', 'Seattle, WA',  'orders@northline.io', 1500, '48h'),
    ('base-loom', 'Base Loom Co.',     'base-loom', 'Austin, TX',   NULL,                  1000, '48h'),
    ('yangla',    'Yangla Clothing',   'yangla-clothing', 'Kathmandu, Nepal', 'orders@yangla.store', 1000, '48h')
) AS v(org, name, slug, location, email, bps, sla)
JOIN organizations o ON o.slug = v.org;

-- Vendor pages. Base Loom has no banner on purpose: shows the fallback.
UPDATE vendors v SET description = d.description, banner_url = d.banner
FROM (VALUES
    ('knitlab',   'Small-batch knitwear and fleece from Portland. Organic cotton, heavyweight fabrics, made to be worn every day.', '/products/crewneck_oat.jpg'),
    ('northline', 'Workwear-inspired shirts and trousers cut from durable twill, designed in Seattle for the rain and everything after.', '/products/overshirt_slate.jpg'),
    ('base-loom', 'Everyday basics from Austin: boxy tees and washed caps in honest cotton.', ''),
    ('yangla-clothing', 'Hoodies and tees from Kathmandu, cut roomy and printed in small runs. Warm fleece for cold mornings, soft cotton for the rest.', '/products/hoodie_cobalt.jpg')
) AS d(slug, description, banner)
WHERE v.slug = d.slug;

INSERT INTO categories (name, slug, position) VALUES
    ('Tops', 'tops', 1),
    ('Hoodies', 'hoodies', 2),
    ('Bottoms', 'bottoms', 3),
    ('Accessories', 'accessories', 4);

INSERT INTO products (vendor_id, title, slug, summary, description, color, image_url, status, price_cents, compare_at_cents, created_at)
SELECT v.id, p.title, p.slug, p.summary, p.description, p.color, p.image, 'active', p.price, p.compare_at,
       now() - make_interval(mins => p.ord)
FROM (VALUES
    (6, 'knitlab',   'Everyday Pullover Hoodie', 'everyday-pullover-hoodie', 'Heavyweight fleece, cobalt',
        '420gsm organic cotton fleece with a relaxed shoulder drop, double-lined hood, and clean rib-knit cuffs. Pre-shrunk for everyday wear.',
        'Cobalt', '/products/hoodie_cobalt.jpg', 7400, NULL::bigint),
    (5, 'base-loom', 'Heavyweight Boxy Tee', 'heavyweight-boxy-tee', 'Combed cotton, chalk white',
        '240gsm combed cotton jersey cut boxy through the body with a dropped shoulder and a sturdy ribbed collar that holds its shape.',
        'Chalk White', '/products/tee_chalk.jpg', 3800, NULL),
    (4, 'northline', 'Structured Overshirt', 'structured-overshirt', 'Brushed twill, charcoal slate',
        'Brushed cotton twill overshirt with twin flap chest pockets and a straight hem. Layers over a tee or under a coat.',
        'Charcoal Slate', '/products/overshirt_slate.jpg', 8800, NULL),
    (3, 'northline', 'Relaxed Chino Pant', 'relaxed-chino-pant', 'Cotton twill, deep navy',
        'Mid-rise chino with a relaxed straight leg in durable cotton twill. Washed for a soft hand from day one.',
        'Deep Navy', '/products/chino_navy.jpg', 6800, 8000),
    (2, 'knitlab',   'French Terry Crewneck', 'french-terry-crewneck', 'Loopback cotton, heather oat',
        'Midweight loopback French terry crewneck with a relaxed body and ribbed hem. The everyday sweatshirt.',
        'Heather Oat', '/products/crewneck_oat.jpg', 6400, NULL),
    (1, 'base-loom', 'Washed Twill Cap', 'washed-twill-cap', 'Unstructured 6-panel, stone',
        'Unstructured six-panel cap in garment-washed cotton twill with an adjustable brass-buckle strap.',
        'Stone', '/products/cap_stone.jpg', 2800, NULL),
    (12, 'yangla-clothing', 'Himal Zip Hoodie', 'himal-zip-hoodie', 'Brushed fleece, full zip',
        'Full-zip hoodie in 380gsm brushed-back fleece with a lined hood, metal zip and kangaroo pockets. Warm enough for valley mornings.',
        'Cobalt', '/products/hoodie_cobalt.jpg', 6900, 7900),
    (11, 'yangla-clothing', 'Prayer Flag Pullover Hoodie', 'prayer-flag-pullover-hoodie', 'Heavyweight fleece, chest print',
        'Heavyweight cotton fleece pullover with a small water-based chest print, ribbed cuffs and hem, and a roomy fit.',
        'Heather Oat', '/products/crewneck_oat.jpg', 6200, NULL),
    (10, 'yangla-clothing', 'Basecamp Oversized Hoodie', 'basecamp-oversized-hoodie', 'Dropped shoulder, slate',
        'Oversized hoodie with a dropped shoulder and a deep two-panel hood, cut from soft 400gsm loopback cotton.',
        'Charcoal Slate', '/products/overshirt_slate.jpg', 7200, NULL),
    (9, 'yangla-clothing', 'Yangla Logo Tee', 'yangla-logo-tee', 'Ringspun cotton, chalk white',
        '200gsm ringspun cotton tee with a small Yangla logo on the chest and a taped neck seam. Regular fit.',
        'Chalk White', '/products/tee_chalk.jpg', 2400, NULL),
    (8, 'yangla-clothing', 'Mountain Graphic Tee', 'mountain-graphic-tee', 'Back print, navy',
        'Midweight cotton tee with a large hand-drawn mountain print on the back. Pre-shrunk and garment dyed.',
        'Deep Navy', '/products/chino_navy.jpg', 2900, 3400),
    (7, 'yangla-clothing', 'Everyday Pocket Tee', 'everyday-pocket-tee', 'Slub cotton, stone',
        'Lightweight slub cotton tee with a chest pocket and a relaxed, slightly boxy body. The one to wear every day.',
        'Stone', '/products/cap_stone.jpg', 2200, NULL)
) AS p(ord, vendor, title, slug, summary, description, color, image, price, compare_at)
JOIN vendors v ON v.slug = p.vendor;

-- Gallery: each product's own photo. These are files of the web app (web/public),
-- not uploads, so there is no storage key.
INSERT INTO product_images (product_id, url, s3_key, position)
SELECT id, image_url, '', 0 FROM products WHERE image_url <> '';

INSERT INTO product_categories (product_id, category_id)
SELECT p.id, c.id
FROM (VALUES
    ('everyday-pullover-hoodie', 'hoodies'),
    ('heavyweight-boxy-tee', 'tops'),
    ('structured-overshirt', 'tops'),
    ('relaxed-chino-pant', 'bottoms'),
    ('french-terry-crewneck', 'tops'),
    ('washed-twill-cap', 'accessories'),
    ('himal-zip-hoodie', 'hoodies'),
    ('prayer-flag-pullover-hoodie', 'hoodies'),
    ('basecamp-oversized-hoodie', 'hoodies'),
    ('yangla-logo-tee', 'tops'),
    ('mountain-graphic-tee', 'tops'),
    ('everyday-pocket-tee', 'tops')
) AS pc(product, category)
JOIN products p ON p.slug = pc.product
JOIN categories c ON c.slug = pc.category;

INSERT INTO product_variants (product_id, sku, size, position, stock)
SELECT p.id, v.sku, v.size, v.pos, v.stock
FROM (VALUES
    ('everyday-pullover-hoodie', 'TG-HD-420-CBL-S', 'S', 1, 8),
    ('everyday-pullover-hoodie', 'TG-HD-420-CBL-M', 'M', 2, 12),
    ('everyday-pullover-hoodie', 'TG-HD-420-CBL-L', 'L', 3, 14),
    ('everyday-pullover-hoodie', 'TG-HD-420-CBL-XL', 'XL', 4, 8),
    ('heavyweight-boxy-tee', 'TG-TB-240-CHK-S', 'S', 1, 30),
    ('heavyweight-boxy-tee', 'TG-TB-240-CHK-M', 'M', 2, 34),
    ('heavyweight-boxy-tee', 'TG-TB-240-CHK-L', 'L', 3, 32),
    ('heavyweight-boxy-tee', 'TG-TB-240-CHK-XL', 'XL', 4, 0),
    ('structured-overshirt', 'TG-OS-TWL-SLT-S', 'S', 1, 6),
    ('structured-overshirt', 'TG-OS-TWL-SLT-M', 'M', 2, 9),
    ('structured-overshirt', 'TG-OS-TWL-SLT-L', 'L', 3, 9),
    ('structured-overshirt', 'TG-OS-TWL-SLT-XL', 'XL', 4, 5),
    ('relaxed-chino-pant', 'TG-CH-TWL-NVY-S', 'S', 1, 14),
    ('relaxed-chino-pant', 'TG-CH-TWL-NVY-M', 'M', 2, 18),
    ('relaxed-chino-pant', 'TG-CH-TWL-NVY-L', 'L', 3, 20),
    ('relaxed-chino-pant', 'TG-CH-TWL-NVY-XL', 'XL', 4, 12),
    ('french-terry-crewneck', 'TG-CR-FT-OAT-S', 'S', 1, 2),
    ('french-terry-crewneck', 'TG-CR-FT-OAT-M', 'M', 2, 1),
    ('french-terry-crewneck', 'TG-CR-FT-OAT-L', 'L', 3, 3),
    ('french-terry-crewneck', 'TG-CR-FT-OAT-XL', 'XL', 4, 0),
    ('washed-twill-cap', 'TG-CP-TWL-STN-OS', 'One size', 1, 25),
    ('himal-zip-hoodie', 'YG-HD-ZIP-S', 'S', 1, 6),
    ('himal-zip-hoodie', 'YG-HD-ZIP-M', 'M', 2, 10),
    ('himal-zip-hoodie', 'YG-HD-ZIP-L', 'L', 3, 10),
    ('himal-zip-hoodie', 'YG-HD-ZIP-XL', 'XL', 4, 4),
    ('prayer-flag-pullover-hoodie', 'YG-HD-PFL-S', 'S', 1, 5),
    ('prayer-flag-pullover-hoodie', 'YG-HD-PFL-M', 'M', 2, 8),
    ('prayer-flag-pullover-hoodie', 'YG-HD-PFL-L', 'L', 3, 7),
    ('prayer-flag-pullover-hoodie', 'YG-HD-PFL-XL', 'XL', 4, 3),
    ('basecamp-oversized-hoodie', 'YG-HD-BSC-S', 'S', 1, 4),
    ('basecamp-oversized-hoodie', 'YG-HD-BSC-M', 'M', 2, 9),
    ('basecamp-oversized-hoodie', 'YG-HD-BSC-L', 'L', 3, 9),
    ('basecamp-oversized-hoodie', 'YG-HD-BSC-XL', 'XL', 4, 6),
    ('yangla-logo-tee', 'YG-TE-LGO-S', 'S', 1, 20),
    ('yangla-logo-tee', 'YG-TE-LGO-M', 'M', 2, 25),
    ('yangla-logo-tee', 'YG-TE-LGO-L', 'L', 3, 25),
    ('yangla-logo-tee', 'YG-TE-LGO-XL', 'XL', 4, 12),
    ('mountain-graphic-tee', 'YG-TE-MTN-S', 'S', 1, 15),
    ('mountain-graphic-tee', 'YG-TE-MTN-M', 'M', 2, 18),
    ('mountain-graphic-tee', 'YG-TE-MTN-L', 'L', 3, 16),
    ('mountain-graphic-tee', 'YG-TE-MTN-XL', 'XL', 4, 0),
    ('everyday-pocket-tee', 'YG-TE-PKT-S', 'S', 1, 22),
    ('everyday-pocket-tee', 'YG-TE-PKT-M', 'M', 2, 30),
    ('everyday-pocket-tee', 'YG-TE-PKT-L', 'L', 3, 28),
    ('everyday-pocket-tee', 'YG-TE-PKT-XL', 'XL', 4, 14)
) AS v(product, sku, size, pos, stock)
JOIN products p ON p.slug = v.product;

INSERT INTO coupons (code, kind, value, min_subtotal_cents, max_uses, used_count, expires_at, active) VALUES
    ('WELCOME10', 'percent', 10, 0, 500, 62, now() + interval '60 days', true),
    ('WINTER20', 'fixed', 2000, 10000, 200, 32, now() + interval '30 days', true),
    ('FALL15', 'percent', 15, 0, 150, 150, now() - interval '10 days', true);
