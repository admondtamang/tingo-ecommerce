const { chromium } = require('playwright');
// Milestone D end-to-end flow (run against a fresh `tingo seed` + `tingo dev` + web on :3000).
// Writes screenshots next to this file in milestone-d/.
const OUT = require('path').join(__dirname, 'milestone-d');
const B = 'http://localhost:3000';
(async () => {
  for (let i=0;i<60;i++){ try{ const r=await fetch(B+'/vendors'); const a=await fetch('http://localhost:8080/store/vendors'); if(r.ok && a.ok) break;}catch{} await new Promise(r=>setTimeout(r,500)); }
  const b = await chromium.launch();
  const results = [];
  const check = async (p, name) => {
    const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    results.push(`${name}: ${over ? 'OVERFLOW' : 'ok'}`);
  };
  for (const [w,h,tag] of [[1280,860,'desktop'],[390,844,'phone']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    // Shopper: directory → vendor page → product → cart → checkout
    await p.goto(B+'/vendors'); await p.waitForSelector('ul li a'); await check(p, tag+' /vendors');
    await p.screenshot({ path: `${OUT}/${tag}-vendors.png` });
    await p.click('text=Northline Apparel'); await p.waitForURL(/vendors\/northline/); await p.waitForSelector('ul.grid li');
    await check(p, tag+' /vendors/northline'); await p.screenshot({ path: `${OUT}/${tag}-vendor-page.png` });
    await p.click('ul.grid li a >> nth=0'); await p.waitForURL(/products\//);
    await p.locator('fieldset button[aria-pressed]:not([disabled]):visible').first().click();
    await p.locator('button:visible', { hasText: 'Add to cart' }).click(); await p.waitForURL(/\/cart/);
    await p.click('a[href="/checkout"]'); await p.waitForURL(/checkout/);
    await p.fill('#contact', 'ada@example.com'); await p.fill('#name', 'Ada Lovelace');
    await p.fill('#line1', '12 Analytical St'); await p.fill('#city', 'Seattle'); await p.fill('#postal_code', '98101');
    await p.click('text=Confirm Cash on Delivery order'); await p.waitForURL(/\/orders\//);
    results.push(`${tag} guest checkout from vendor page: ok`);
    // Owner: switch vendor, move the order
    const a = await ctx.newPage();
    await a.goto(B+'/admin/login'); await a.fill('input[type=email]', 'owner@knitlab.co'); await a.fill('input[type=password]', 'tingo-demo-pass');
    await a.click('button[type=submit]'); await a.waitForURL(/admin\/orders/);
    await a.selectOption('select#vendor', { label: 'Northline Apparel' });
    await a.waitForSelector(tag==='phone' ? 'ul li a[href^="/admin/orders/"]' : 'tbody a[href^="/admin/orders/"]');
    await check(a, tag+' admin orders'); await a.screenshot({ path: `${OUT}/${tag}-switcher.png` });
    await a.locator(tag==='phone' ? 'ul li a[href^="/admin/orders/"]' : 'tbody a[href^="/admin/orders/"]').first().click();
    await a.click('text=Mark out for delivery'); await a.waitForSelector('text=Mark cash collected');
    results.push(`${tag} owner switched vendor and dispatched order: ok`);
    await a.click('text=Sign out').catch(async () => { await a.goto(B+'/admin/login'); });
    await a.close();
    // Super admin: all orders → open as vendor → collect → exit → audit
    const s = await ctx.newPage();
    await s.goto(B+'/admin/login');
    if (!(await s.$('input[type=email]'))) { await s.context().clearCookies(); await s.goto(B+'/admin/login'); }
    await s.fill('input[type=email]', 'admin@tingo.store'); await s.fill('input[type=password]', 'tingo-demo-pass');
    await s.click('button[type=submit]'); await s.waitForURL(/platform\/orders/);
    await s.waitForSelector(tag==='phone' ? 'ul li button' : 'tbody td button');
    await check(s, tag+' all orders'); await s.screenshot({ path: `${OUT}/${tag}-all-orders.png` });
    await s.locator(tag==='phone' ? 'ul li button' : 'tbody td button').first().click();
    await s.waitForSelector('text=Acting as'); await s.waitForSelector('text=Mark cash collected');
    await check(s, tag+' acting'); await s.screenshot({ path: `${OUT}/${tag}-acting.png` });
    await s.click('text=Mark cash collected'); await s.waitForTimeout(800);
    await s.click('text=Exit vendor view'); await s.waitForURL(/platform\/vendors/);
    await s.goto(B+'/admin/platform/audit'); await s.waitForSelector('tbody tr');
    const rows = await s.$$eval('tbody tr', rs => rs.map(r => r.innerText.replace(/\s+/g,' ')));
    results.push(`${tag} audit: ${rows.length} rows, newest: ${rows[0]}`);
    await check(s, tag+' audit'); await s.screenshot({ path: `${OUT}/${tag}-audit.png` });
    results.push(`${tag} page errors: ${errs.length ? errs.join('; ') : 'none'}`);
    await ctx.close();
  }
  console.log(results.join('\n'));
  await b.close();
})();
