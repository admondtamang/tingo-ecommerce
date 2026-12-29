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
INSERT INTO vendors (org_id, name, slug, location, notification_email, commission_bps, dispatch_sla, currency)
SELECT o.id, v.name, v.slug, v.location, v.email, v.bps, v.sla, v.currency
FROM (VALUES
    ('northwind', 'KnitLab Studio',    'knitlab',   'Portland, OR', 'ops@knitlab.co',     1200, '24h', 'USD'),
    ('northwind', 'Northline Apparel', 'northline', 'Seattle, WA',  'orders@northline.io', 1500, '48h', 'USD'),
    ('base-loom', 'Base Loom Co.',     'base-loom', 'Austin, TX',   NULL,                  1000, '48h', 'USD'),
    ('yangla',    'Yangla Clothing',   'yangla-clothing', 'Kathmandu, Nepal', 'orders@yangla.store', 1000, '48h', 'NPR')
) AS v(org, name, slug, location, email, bps, sla, currency)
JOIN organizations o ON o.slug = v.org;

-- Vendor pages. Base Loom has no banner on purpose: shows the fallback.
UPDATE vendors v SET description = d.description, banner_url = d.banner
FROM (VALUES
    ('knitlab',   'Small-batch knitwear and fleece from Portland. Organic cotton, heavyweight fabrics, made to be worn every day.', '/products/crewneck_oat.jpg'),
    ('northline', 'Workwear-inspired shirts and trousers cut from durable twill, designed in Seattle for the rain and everything after.', '/products/overshirt_slate.jpg'),
    ('base-loom', 'Everyday basics from Austin: boxy tees and washed caps in honest cotton.', ''),
    ('yangla-clothing', 'Graphic tees from Kathmandu in thick, cozy cotton, with a print on the front and the full artwork across the back.', '/products/yangla_ophanim_black_tee.jpg')
) AS d(slug, description, banner)
WHERE v.slug = d.slug;

-- Yangla's own site uses the Gallery theme with its own photos (plan N).
UPDATE vendors SET theme = 'gallery', logo_url = '/vendors/yangla/logo.png',
    photos = ARRAY['/vendors/yangla/tee-white-street.jpg', '/vendors/yangla/tee-white-back.jpg', '/vendors/yangla/tee-white-reading.jpg',
                   '/vendors/yangla/hoodie-white-terrace.jpg', '/vendors/yangla/hoodies-team.jpg', '/vendors/yangla/hoodie-navy-back.jpg']
WHERE slug = 'yangla-clothing';

-- Delivery inside and outside Kathmandu Valley (plan P): Rs 100 and Rs 200 are made-up demo fees, not Yangla's real ones.
UPDATE vendors SET cod_fee_cents = 10000, outside_valley_fee_cents = 20000 WHERE slug = 'yangla-clothing';

INSERT INTO categories (name, slug, position) VALUES
    ('Tops', 'tops', 1),
    ('Hoodies', 'hoodies', 2),
    ('Bottoms', 'bottoms', 3),
    ('Accessories', 'accessories', 4);

INSERT INTO products (vendor_id, title, slug, summary, description, color, image_url, status, currency, price_cents, compare_at_cents, created_at)
SELECT v.id, p.title, p.slug, p.summary, p.description, p.color, p.image, 'active', v.currency, p.price, p.compare_at,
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
    -- Yangla's own catalog (yangla.vercel.app): Rs 1,200 each, in paisa.
    (10, 'yangla-clothing', 'White Tee', 'white-tee', 'Thick cotton, back graphic',
        'Thick, cozy tee in 100% cotton with a small Yangla puff print on the front and the full artwork in color across the back.',
        'White', '/products/yangla_white_tee.jpg', 120000, NULL),
    (9, 'yangla-clothing', 'Black Tee', 'black-tee', 'Thick cotton, back graphic',
        'Thick, cozy tee in 100% cotton with a puff print on the front and the full artwork in color across the back.',
        'Black', '/products/yangla_black_tee.jpg', 120000, NULL),
    (8, 'yangla-clothing', 'Ophanim Black Tee', 'ophanim-black-tee', 'Thick cotton, Ophanim back print',
        'Thick, cozy tee in 100% cotton with a puff print on the front. On the back, the Ophanim: an eye inside turning wheels, under BLOOD lettering.',
        'Black', '/products/yangla_ophanim_black_tee.jpg', 120000, NULL),
    (7, 'yangla-clothing', 'Ophanim White Tee', 'ophanim-white-tee', 'Thick cotton, Ophanim back print',
        'Thick, cozy tee in 100% cotton with a puff print on the front. On the back, the Ophanim: an eye inside turning wheels, under BLOOD lettering.',
        'White', '/products/yangla_ophanim_white_tee.jpg', 120000, NULL)
) AS p(ord, vendor, title, slug, summary, description, color, image, price, compare_at)
JOIN vendors v ON v.slug = p.vendor;

-- Gallery: each product's own photo, plus three more of the White Tee. These are
-- files of the web app (web/public), not uploads, so there is no storage key.
INSERT INTO product_images (product_id, url, s3_key, position)
SELECT id, image_url, '', 0 FROM products WHERE image_url <> ''
UNION ALL
SELECT id, '/products/yangla_white_tee_' || n || '.jpg', '', n - 1
FROM products, generate_series(2, 4) AS n WHERE slug = 'white-tee';

INSERT INTO product_categories (product_id, category_id)
SELECT p.id, c.id
FROM (VALUES
    ('everyday-pullover-hoodie', 'hoodies'),
    ('heavyweight-boxy-tee', 'tops'),
    ('structured-overshirt', 'tops'),
    ('relaxed-chino-pant', 'bottoms'),
    ('french-terry-crewneck', 'tops'),
    ('washed-twill-cap', 'accessories'),
    ('white-tee', 'tops'),
    ('black-tee', 'tops'),
    ('ophanim-black-tee', 'tops'),
    ('ophanim-white-tee', 'tops')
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
    ('white-tee', 'YG-TE-WHT-S', 'S', 1, 0),
    ('white-tee', 'YG-TE-WHT-M', 'M', 2, 25),
    ('white-tee', 'YG-TE-WHT-L', 'L', 3, 25),
    ('white-tee', 'YG-TE-WHT-XL', 'XL', 4, 12),
    ('black-tee', 'YG-TE-BLK-S', 'S', 1, 0),
    ('black-tee', 'YG-TE-BLK-M', 'M', 2, 18),
    ('black-tee', 'YG-TE-BLK-L', 'L', 3, 16),
    ('black-tee', 'YG-TE-BLK-XL', 'XL', 4, 9),
    ('ophanim-black-tee', 'YG-TE-OPB-S', 'S', 1, 0),
    ('ophanim-black-tee', 'YG-TE-OPB-M', 'M', 2, 14),
    ('ophanim-black-tee', 'YG-TE-OPB-L', 'L', 3, 15),
    ('ophanim-black-tee', 'YG-TE-OPB-XL', 'XL', 4, 8),
    ('ophanim-white-tee', 'YG-TE-OPW-S', 'S', 1, 0),
    ('ophanim-white-tee', 'YG-TE-OPW-M', 'M', 2, 10),
    ('ophanim-white-tee', 'YG-TE-OPW-L', 'L', 3, 12),
    ('ophanim-white-tee', 'YG-TE-OPW-XL', 'XL', 4, 6)
) AS v(product, sku, size, pos, stock)
JOIN products p ON p.slug = v.product;

INSERT INTO coupons (code, kind, value, min_subtotal_cents, max_uses, used_count, expires_at, active) VALUES
    ('WELCOME10', 'percent', 10, 0, 500, 62, now() + interval '60 days', true),
    ('WINTER20', 'fixed', 2000, 10000, 200, 32, now() + interval '30 days', true),
    ('FALL15', 'percent', 15, 0, 150, 150, now() - interval '10 days', true);
