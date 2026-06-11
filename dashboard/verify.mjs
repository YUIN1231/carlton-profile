import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('pageerror', (err) => errors.push(String(err)));

await page.goto('http://localhost:5151/');
await page.waitForSelector('text=Carlton, VIC 3053');
await page.waitForTimeout(2000); // let fetches + map tiles resolve

await page.screenshot({ path: 'screenshot.png', fullPage: true });

const sections = ['map', 'rankings', 'population', 'industries', 'pedestrians', 'places'];
for (const id of sections) {
  const text = await page.locator(`#${id}`).innerText();
  console.log(`--- #${id} (${text.length} chars) ---`);
  console.log(text.slice(0, 300));
}

console.log('--- console errors ---');
console.log(errors.length ? errors.join('\n') : '(none)');

await browser.close();
