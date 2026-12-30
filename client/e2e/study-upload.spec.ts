import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';

const EVIDENCE_DIR = path.resolve(__dirname, '../../docs/tasks/evidence/T-027');

function sel(id: string): string {
  return `[data-testid="${id}"]`;
}

async function clickTestId(page: Page, id: string): Promise<void> {
  const loc = page.locator(sel(id));
  await loc.scrollIntoViewIfNeeded();
  await expect(loc).toBeVisible();
  await loc.click();
}

test('真浏览器：学习资料默认上传卡隐藏粘贴框，可上传本地 PPTX 解析并提炼考点', async ({ page }) => {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

  const pptxPath = path.join(EVIDENCE_DIR, 'sample-lecture.pptx');
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide1.xml',
    '<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>第一章 远期定价与套期保值基础概念</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
  );
  zip.file(
    'ppt/slides/slide2.xml',
    '<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>第二章 无套利定价与复制组合原理</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
  );
  fs.writeFileSync(pptxPath, await zip.generateAsync({ type: 'nodebuffer' }));

  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await clickTestId(page, 'tab-library');
  await clickTestId(page, 'library-section-study');
  await page.waitForTimeout(600);

  await expect(page.locator(sel('study-pick-file'))).toBeVisible();
  await expect(page.locator(sel('study-doc-body'))).toHaveCount(0);
  await expect(page.locator(sel('study-doc-title'))).toHaveCount(0);

  const geom = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="study-pick-file"]') as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height, x: r.x, right: r.right, vw: window.innerWidth };
  });
  expect(geom).not.toBeNull();
  expect(geom!.width).toBeGreaterThanOrEqual(120);
  expect(geom!.height).toBeGreaterThanOrEqual(40);
  expect(geom!.x).toBeGreaterThanOrEqual(0);
  expect(geom!.right).toBeLessThanOrEqual(geom!.vw + 1);

  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'web-study-upload-idle.png') });

  const chooserPromise = page.waitForEvent('filechooser', { timeout: 15000 });
  await clickTestId(page, 'study-pick-file');
  const chooser = await chooserPromise;
  await chooser.setFiles(pptxPath);

  await expect(page.locator(sel('study-import-notice'))).toContainText('已解析', { timeout: 20000 });
  await expect(page.locator(sel('study-import-notice'))).toContainText('条考点');
  await expect(page.locator(sel('study-doc-list'))).toBeVisible();
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'web-study-upload-done.png') });
});
