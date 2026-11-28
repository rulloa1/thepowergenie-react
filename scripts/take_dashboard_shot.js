import { chromium } from 'playwright';

async function capture() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  console.log('Navigating to dashboard demo...');
  await page.goto('http://localhost:3000/dashboard?demo=true', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const path = 'C:/Users/roryulloa/.gemini/antigravity/brain/db7078cb-0724-42af-bd61-656266da3167/dashboard_enhance_current.png';
  await page.screenshot({ path, fullPage: false });
  console.log('Saved screenshot to:', path);

  await browser.close();
}

capture().catch(console.error);
