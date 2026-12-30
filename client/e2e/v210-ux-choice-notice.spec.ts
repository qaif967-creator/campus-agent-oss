import { expect, test } from '@playwright/test';

function sel(id: string): string {
  return `[data-testid="${id}"]`;
}

test('v2.1.0：通知正文展开、今日页去重、成绩滑选无全部、学习资料列表与选择题秒判', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.localStorage.clear();
    const seed = {
      nextId: { doc: 2, k: 3, p: 1, q: 1, w: 1 },
      docs: [{ id: 1, title: '金融工程题库', charCount: 160, createdAt: new Date().toISOString() }],
      docKnowledge: { 1: '1,2' },
      knowledge: [
        {
          id: 1,
          docId: 1,
          title: '下列哪项属于货币政策工具？',
          body: '[[ORIG_MCQ]]' + JSON.stringify({
            stem: '下列哪项属于货币政策工具？',
            options: [
              { key: 'A', text: '公开市场业务' },
              { key: 'B', text: '转移支付' },
              { key: 'C', text: '个人所得税' },
              { key: 'D', text: '财政补贴' },
            ],
            answerKey: 'A',
            explanation: '公开市场业务是央行常用货币政策工具。',
          }),
          priority: 3,
          mastery: 0,
        },
        {
          id: 2,
          docId: 1,
          title: '久期定义',
          body: '久期是指衡量债券价格对利率变动敏感性的指标。',
          priority: 2,
          mastery: 0,
        },
      ],
      plan: [],
      quiz: [],
      wrong: [],
      settings: { examName: '', examDate: '', dailyMinutes: 60 },
      todayAdjust: null,
    };
    window.localStorage.setItem('campus_study_web_v1', JSON.stringify(seed));
  });
  await page.reload();
  await expect(page.locator(sel('screen-assistant'))).toBeVisible();

  // 1. 首页「今日推送」已精简去掉「新消息」（v2.2.0 移回今日页底部）
  await expect(page.locator(sel('proactive-briefing-card'))).toBeVisible();
  await expect(page.locator(sel('proactive-briefing-card')).getByText('新消息')).toHaveCount(0);

  // 2. 今日页底部显示校园通知，点击进入独立详情页
  await page.locator(sel('tab-schedule')).click();
  await page.waitForTimeout(250);
  await expect(page.locator(sel('today-notices-section'))).toBeVisible();
  await page.locator(sel('today-notice-0')).click();
  await expect(page.locator(sel('screen-notice-detail'))).toBeVisible();
  await expect(page.locator(sel('screen-notice-detail'))).toContainText('2027 年 1 月 5 日');
  await page.locator(sel('notice-detail-back')).click();

  // 3. 成绩与学分：无「全部」，默认最新学期，量取双页签几何
  await page.locator(sel('today-grades-entry')).click();
  await expect(page.locator(sel('screen-credit-detail'))).toBeVisible();
  await page.locator(sel('credit-tab-grades')).click();
  await page.waitForTimeout(260);
  await expect(page.locator(sel('grades-term-all'))).toHaveCount(0);
  const tabGeom = await page.evaluate(() => {
    const a = document.querySelector('[data-testid="credit-tab-overview"]') as HTMLElement | null;
    const b = document.querySelector('[data-testid="credit-tab-grades"]') as HTMLElement | null;
    if (!a || !b) return null;
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return { wa: ra.width, wb: rb.width, ha: ra.height, hb: rb.height };
  });
  expect(tabGeom).not.toBeNull();
  expect(Math.abs(tabGeom!.wa - tabGeom!.wb)).toBeLessThanOrEqual(2);
  await page.locator(sel('credit-detail-back')).click();

  // 4. 资料库 → 学习资料：展示已导入资料列表与「刷选择题 / AI 总结」
  await page.locator(sel('tab-library')).click();
  await page.locator(sel('library-section-study')).click();
  await expect(page.locator(sel('study-doc-list'))).toBeVisible();
  await expect(page.locator(sel('study-doc-card-1'))).toContainText('金融工程题库');
  await expect(page.locator(sel('study-doc-quiz-1'))).toBeVisible();
  await expect(page.locator(sel('study-doc-sum-1'))).toBeVisible();

  // 5. 点「刷选择题」跳回首页直出原题并点选 A 秒判正确
  await page.locator(sel('study-doc-quiz-1')).click();
  await expect(page.locator(sel('study-quiz-card'))).toBeVisible();
  await expect(page.locator(sel('study-quiz-card'))).toContainText('原题');
  await expect(page.locator(sel('study-quiz-question'))).toContainText('货币政策工具');
  await page.locator(sel('study-quiz-option-0')).click();
  await expect(page.locator(sel('study-quiz-result'))).toContainText('答对了');
  await expect(page.locator(sel('study-quiz-next'))).toBeVisible();
});
