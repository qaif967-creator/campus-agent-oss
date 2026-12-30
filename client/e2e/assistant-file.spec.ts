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

test('真浏览器：助手页直接发送 PPTX 本地解析并导入资料库', async ({ page }) => {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const pptxPath = path.join(EVIDENCE_DIR, 'assistant-upload.pptx');
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide1.xml',
    '<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>助手直发课件：期货套期保值核心公式与例题推导</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
  );
  fs.writeFileSync(pptxPath, await zip.generateAsync({ type: 'nodebuffer' }));

  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  const assistant = page.locator(sel('screen-assistant'));
  await expect(assistant).toBeVisible();

  const attach = page.locator(sel('assistant-attach'));
  await expect(attach).toBeVisible();
  const geom = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="assistant-attach"]') as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height, x: r.x, right: r.right, vw: window.innerWidth };
  });
  expect(geom).not.toBeNull();
  expect(geom!.width).toBeGreaterThanOrEqual(28);
  expect(geom!.height).toBeGreaterThanOrEqual(32);
  expect(geom!.x).toBeGreaterThanOrEqual(0);
  expect(geom!.right).toBeLessThanOrEqual(geom!.vw + 1);

  const chooserPromise = page.waitForEvent('filechooser', { timeout: 15000 });
  await clickTestId(page, 'assistant-attach');
  const chooser = await chooserPromise;
  await chooser.setFiles(pptxPath);

  await expect(page.locator(sel('assistant-import-notice'))).toContainText('已导入：', { timeout: 20000 });
  await expect(page.locator(sel('assistant-import-notice'))).toContainText('条考点');
  await expect(page.locator(sel('doc-card-summarize'))).toBeVisible();
  await expect(page.locator(sel('doc-card-quiz'))).toBeVisible();
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'web-assistant-file-import.png') });

  await clickTestId(page, 'tab-library');
  await clickTestId(page, 'library-section-study');
  await expect(page.getByText('导入学习资料').first()).toBeVisible();
});
