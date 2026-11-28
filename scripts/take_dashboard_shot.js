import { chromium } from 'playwright';

async function capture() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  console.log('Navigating to dashboard demo (admin role - Rory)...');
  await page.goto('http://localhost:3000/dashboard?demo=true&role=admin', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const adminPath = 'C:/Users/roryulloa/.gemini/antigravity/brain/db7078cb-0724-42af-bd61-656266da3167/dashboard_enhance_admin.png';
  await page.screenshot({ path: adminPath, fullPage: false });
  console.log('Saved admin screenshot to:', adminPath);

  console.log('Navigating to dashboard demo (owner role - Horace)...');
  await page.goto('http://localhost:3000/dashboard?demo=true', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const ownerPath = 'C:/Users/roryulloa/.gemini/antigravity/brain/db7078cb-0724-42af-bd61-656266da3167/dashboard_enhance_current.png';
  await page.screenshot({ path: ownerPath, fullPage: false });
  console.log('Saved owner screenshot to:', ownerPath);

  await browser.close();
}

capture().catch(console.error);
