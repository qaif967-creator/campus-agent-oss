import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';

const EVIDENCE_DIR = path.resolve(__dirname, '../../docs/tasks/evidence/T-032');

function sel(id: string): string {
  return `[data-testid="${id}"]`;
}

async function clickTestId(page: Page, id: string): Promise<void> {
  const loc = page.locator(sel(id));
  await loc.scrollIntoViewIfNeeded();
  await expect(loc).toBeVisible();
  await loc.click();
}

function makePptx(file: string, text: string): Promise<void> {
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide1.xml',
    `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' }).then((buf) => fs.writeFileSync(file, buf));
}

test('真浏览器量取朱砂红主色与政字方印且今日页仅三区块', async ({ page }) => {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  const assistant = page.locator(sel('screen-assistant'));
  await expect(assistant).toBeVisible();
  const blankGeom = await page.evaluate(() => {
    const input = document.querySelector('[data-testid="assistant-input"]') as HTMLInputElement | null;
    const header = document.querySelector('[data-testid="unified-top-bar"]') as HTMLElement | null;
    return {
      placeholder: input ? input.getAttribute('placeholder') || '' : '',
      headerText: header ? header.textContent || '' : '',
      bodyText: document.body.innerText || '',
    };
  });
  expect(blankGeom.placeholder).toBe('');
  expect(blankGeom.headerText).toContain('小獬');
  expect(blankGeom.bodyText).not.toContain('你可以问');
  await expect(page.locator('[data-testid^="msg-"]')).toHaveCount(0);

  const sealGeom = await page.evaluate(() => {
    const seal = document.querySelector('[aria-label="政字朱砂印"]') as HTMLElement | null;
    if (!seal) return null;
    const r = seal.getBoundingClientRect();
    return {
      text: (seal.textContent || '').trim(),
      bg: window.getComputedStyle(seal).backgroundColor,
      width: r.width,
      height: r.height,
      x: r.x,
      right: r.right,
      vw: window.innerWidth,
    };
  });
  expect(sealGeom).not.toBeNull();
  expect(sealGeom!.text).toBe('政');
  expect(sealGeom!.bg).toBe('rgb(178, 58, 46)');
  expect(sealGeom!.width).toBe(22);
  expect(sealGeom!.height).toBe(22);
  expect(sealGeom!.x).toBeGreaterThanOrEqual(0);
  expect(sealGeom!.right).toBeLessThanOrEqual(sealGeom!.vw + 1);
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'web-00-blank-assistant.png') });

  await page.locator(sel('assistant-input')).fill('我这周有哪些课');
  await clickTestId(page, 'assistant-send');
  await expect(page.locator(sel('msg-0'))).toBeVisible();
  await expect(page.locator(sel('msg-1'))).toContainText('本周课表');
  const bubbleBg = await page.evaluate(() =>
    window.getComputedStyle(document.querySelector('[data-testid="msg-0"]') as HTMLElement)
      .backgroundColor,
  );
  expect(bubbleBg).toBe('rgb(178, 58, 46)');

  await clickTestId(page, 'tab-schedule');
  const schedule = page.locator(sel('screen-schedule'));
  await expect(schedule).toBeVisible();
  for (const label of ['课程表', '近期考试', '小獬']) {
    await expect(schedule.getByText(label).first()).toBeVisible();
  }
  await expect(schedule.getByText('校园通知')).toBeVisible();
  await expect(schedule.getByText('今日备考')).toHaveCount(0);
  await expect(schedule.getByText('学业进度')).toHaveCount(0);
  const cardGeom = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="today-timetable-card"]') as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height, x: r.x, right: r.right, vw: window.innerWidth };
  });
  expect(cardGeom).not.toBeNull();
  expect(cardGeom!.width).toBeGreaterThan(280);
  expect(cardGeom!.height).toBeGreaterThanOrEqual(40);
  expect(cardGeom!.x).toBeGreaterThanOrEqual(0);
  expect(cardGeom!.right).toBeLessThanOrEqual(cardGeom!.vw + 1);
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'web-01-red-seal-today.png') });
});

test('真浏览器：助手首页纯空白聊天且导入资料一屏内完成', async ({ page }) => {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  const assistant = page.locator(sel('screen-assistant'));
  await expect(assistant).toBeVisible();
  await expect(page.getByText('你可以问')).toHaveCount(0);
  await expect(page.getByText('开始内测')).toHaveCount(0);
  await expect(page.locator('[data-testid^="assistant-quick-"]')).toHaveCount(0);

  const pptxPath = path.join(EVIDENCE_DIR, 'one-screen-import.pptx');
  await makePptx(
    pptxPath,
    '一屏导入验证：远期价格等于现货价格乘以复利因子，现金交割只结算差额部分。',
  );
  const chooserPromise = page.waitForEvent('filechooser', { timeout: 15000 });
  await clickTestId(page, 'assistant-attach');
  const chooser = await chooserPromise;
  await chooser.setFiles(pptxPath);

  const notice = page.locator(sel('assistant-import-notice'));
  await expect(notice).toBeVisible({ timeout: 20000 });
  await expect(notice).toContainText('已导入：');
  await expect(notice).toContainText('条考点');
  await expect(page.locator(sel('doc-card-quiz'))).toBeVisible();

  const importGeom = await page.evaluate(() => {
    const n = document.querySelector('[data-testid="assistant-import-notice"]') as HTMLElement;
    const scroll = n.parentElement;
    const r = n.getBoundingClientRect();
    return {
      noticeHeight: r.height,
      scrollHeight: scroll ? scroll.scrollHeight : r.height,
      scrollTop: scroll ? scroll.scrollTop : 0,
      viewport: window.innerHeight,
      bottom: r.bottom,
    };
  });
  expect(importGeom.noticeHeight).toBeLessThanOrEqual(64);
  expect(importGeom.scrollHeight).toBeLessThanOrEqual(importGeom.viewport + 120);
  expect(importGeom.scrollTop).toBe(0);
  expect(importGeom.bottom).toBeLessThanOrEqual(importGeom.viewport);
  await expect(notice).toHaveCount(0, { timeout: 6000 });
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'web-02-one-screen-import.png') });
});

test('真浏览器：学习资料页仅保留导入学习资料卡且不无限下滑', async ({ page }) => {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await clickTestId(page, 'tab-library');
  await clickTestId(page, 'library-section-study');
  await page.waitForTimeout(600);
  await expect(page.getByText('导入学习资料').first()).toBeVisible();
  await expect(page.locator(sel('study-pick-file'))).toBeVisible();
  await expect(page.getByText('今日备考')).toHaveCount(0);
  await expect(page.locator(sel('auto-quiz-card'))).toHaveCount(0);
  await expect(page.getByText('已导入资料')).toHaveCount(0);
  await expect(page.getByText('错题本')).toHaveCount(0);
  await expect(page.locator(sel('study-exam-name'))).toHaveCount(0);
  await expect(page.locator(sel('study-save-plan'))).toHaveCount(0);

  const idleGeom = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="study-pick-file"]') as HTMLElement;
    const scroll = btn.parentElement?.parentElement;
    const sr = scroll ? scroll.getBoundingClientRect() : btn.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    return {
      scrollHeight: scroll ? scroll.scrollHeight : sr.height,
      viewport: window.innerHeight,
      btnWidth: br.width,
      btnHeight: br.height,
      btnX: br.x,
      btnRight: br.right,
      vw: window.innerWidth,
    };
  });
  expect(idleGeom.scrollHeight).toBeLessThanOrEqual(idleGeom.viewport);
  expect(idleGeom.btnWidth).toBeGreaterThan(120);
  expect(idleGeom.btnHeight).toBeGreaterThanOrEqual(40);
  expect(idleGeom.btnX).toBeGreaterThanOrEqual(0);
  expect(idleGeom.btnRight).toBeLessThanOrEqual(idleGeom.vw + 1);

  await expect(page.locator(sel('study-paste-toggle'))).toHaveCount(0);
  await expect(page.locator(sel('study-doc-title'))).toHaveCount(0);
  await expect(page.locator(sel('study-doc-body'))).toHaveCount(0);
  await expect(page.locator(sel('study-import-btn'))).toHaveCount(0);
  await expect(page.locator(sel('study-pick-file'))).toContainText('选择文件（支持多选）');
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'web-03-auto-quiz.png') });
});
