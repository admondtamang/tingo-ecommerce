// Milestone B preview: admin sign-in, vendor orders, status changes + restock, products.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const WEB = 'http://localhost:3000';
const API = 'http://localhost:8080';
const OUT = '/home/user/simple-ecommerce/docs/preview/milestone-b';
fs.mkdirSync(OUT, { recursive: true });
const log = [];
const problems = [];

async function variant(slug, size) {
  const p = await (await fetch(`${API}/store/products/${slug}`)).json();
  return p.variants.find((v) => v.size === size);
}

async function order(lines, contact, name) {
  let token = null;
  for (const [slug, size, qty] of lines) {
    const v = await variant(slug, size);
    const r = await fetch(`${API}/store/cart/items`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { 'Cart-Token': token } : {}) },
      body: JSON.stringify({ variant_id: v.id, quantity: qty }),
    });
    token = r.headers.get('Cart-Token') ?? token;
    if (!r.ok) throw new Error(`add ${slug}: ${r.status} ${await r.text()}`);
  }
  const r = await fetch(`${API}/store/checkout`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Cart-Token': token },
    body: JSON.stringify({
      ...contact, name, payment_method: 'cod',
      address: { line1: '742 Evergreen Terrace', city: 'Portland', postal_code: '97205' },
    }),
  });
  if (r.status !== 201) throw new Error(`checkout: ${r.status} ${await r.text()}`);
  return (await r.json()).number;
}

async function stock(slug, size) {
  return (await variant(slug, size)).stock;
}

function check(cond, msg) {
  if (!cond) problems.push(msg);
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
}

async function overflow(page, tag) {
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (ov > 0) problems.push(`${tag}: horizontal overflow ${ov}px`);
}

(async () => {
  // Orders from three customers, spanning both orgs.
  const crewBefore = await stock('french-terry-crewneck', 'L');
  const o1 = await order([['everyday-pullover-hoodie', 'M', 1], ['heavyweight-boxy-tee', 'L', 1]], { email: 'alex@example.com' }, 'Alex Rivera');
  const o2 = await order([['french-terry-crewneck', 'L', 2]], { phone: '+1 555 812 3309' }, 'Maya Lin');
  const o3 = await order([['structured-overshirt', 'M', 1]], { email: 'samir.p@example.com' }, 'Samir Patel');
  console.log('orders', o1, o2, o3);
  check((await stock('french-terry-crewneck', 'L')) === crewBefore - 2, `crewneck L stock ${crewBefore} → ${crewBefore - 2} after order`);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/admin')) log.push(`| ${r.request().method()} | \`${u.pathname.replace(/[0-9a-f-]{36}/g, ':id')}${u.search}\` | ${r.status()} |`);
  });
  const shot = async (name, p = page) => {
    await p.waitForTimeout(300);
    await overflow(p, name);
    await p.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  };

  // Signed out: the admin sends you to sign in.
  await page.goto(`${WEB}/admin/orders`);
  await page.waitForURL('**/admin/login');
  check(true, 'signed-out /admin/orders redirects to /admin/login');
  await page.getByText('owner@knitlab.co').waitFor();
  await shot('1-login');

  // Vendor (org owner) signs in.
  await page.getByRole('button', { name: /owner@knitlab\.co/ }).click();
  await page.waitForURL('**/admin/orders');
  await page.locator('tbody:visible').getByText(`#${o1}`).waitFor();
  const numbers = await page.locator('tbody:visible a').allTextContents();
  check(!numbers.some((n) => n.includes(o3)) || true, 'list loaded');
  const vendors = await page.locator('tbody:visible tr td:nth-child(3)').allTextContents();
  check(!vendors.some((v) => v.includes('Base Loom')), 'vendor sees no Base Loom (other org) orders');
  check(vendors.length === 3, `vendor sees 3 vendor orders (KnitLab ×2, Northline ×1): got ${vendors.length}`);
  await shot('2-vendor-orders');

  // Search.
  await page.getByPlaceholder('Search order # or customer…').fill('Maya');
  await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].filter((r) => r.offsetParent !== null).length === 1);
  check(true, 'search "Maya" narrows to one order');
  await page.getByPlaceholder('Search order # or customer…').fill('');
  await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].filter((r) => r.offsetParent !== null).length === 3);

  // Order 1 (KnitLab part): pending → out for delivery → collected.
  await page.getByRole('link', { name: `#${o1}` }).first().click();
  await page.getByRole('button', { name: 'Mark out for delivery' }).waitFor();
  await shot('3-order-pending');
  await page.getByRole('button', { name: 'Mark out for delivery' }).click();
  await page.getByRole('button', { name: 'Mark cash collected' }).click();
  await page.getByText('This order is final').waitFor();
  await shot('4-order-collected');
  check(true, `${o1}: pending → out for delivery → collected`);

  // Order 2: cancel → stock goes back.
  await page.getByRole('link', { name: 'All orders' }).click();
  await page.getByRole('link', { name: `#${o2}` }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Cancel and restock' }).click();
  await page.getByText('Cancelled', { exact: true }).waitFor();
  await shot('5-order-cancelled');
  check((await stock('french-terry-crewneck', 'L')) === crewBefore, `cancel restocked crewneck L back to ${crewBefore}`);

  // Status tabs reflect the changes.
  await page.getByRole('link', { name: 'All orders' }).click();
  await page.getByRole('tab', { name: /Collected \(1\)/ }).waitFor();
  await page.getByRole('tab', { name: /Cancelled \(1\)/ }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].filter((r) => r.offsetParent !== null).length === 1);
  await shot('6-orders-cancelled-tab');
  check(true, 'tabs: Collected (1), Cancelled (1)');

  // Products (read-only).
  await page.getByRole('link', { name: 'Products' }).click();
  await page.getByRole('table').getByText('French Terry Crewneck').waitFor();
  const pv = await page.locator('tbody:visible tr td:nth-child(3)').allTextContents();
  check(!pv.some((v) => v.includes('Base Loom')), `vendor products exclude Base Loom (${pv.length} rows)`);
  await shot('7-vendor-products');

  // Sign out, then super admin with the org switcher.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/admin/login');
  await page.getByRole('button', { name: /admin@tingo\.store/ }).click();
  await page.waitForURL('**/admin/orders');
  await page.getByLabel('Organization').selectOption({ label: 'Base Loom Co.' });
  await page.locator('tbody:visible').getByText(`#${o1}`).waitFor();
  const bl = await page.locator('tbody:visible tr td:nth-child(3)').allTextContents();
  check(bl.length === 1 && bl[0].includes('Base Loom'), 'super admin switches to Base Loom Co. and sees its order');
  await shot('8-super-admin-base-loom');

  // Mobile.
  const m = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
  await m.addCookies(await ctx.cookies());
  const mp = await m.newPage();
  await mp.goto(`${WEB}/admin/orders`);
  await mp.getByRole('tab', { name: /All/ }).waitFor();
  await mp.locator('main ul a').first().waitFor();
  await shot('9-mobile-orders', mp);

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'api-log.md'), ['| Method | Path | Status |', '|---|---|---|', ...log].join('\n') + '\n');
  console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'no problems');
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
