import { answerLocal, type AssistantCard } from './localAnswer';
import {
  getCreditSummary,
  getGradesSummaryForPrompt,
  getLocalContextDigest,
  searchOfficialDocs,
} from '../data/campusData';
import { streamOpenAIChat, type FetchImpl } from '../net/byoGateway';
import { scrubAny } from '../privacy/piiScrub';
import { getStudyStore } from '../study/studyRuntime';

export interface BrainReply {
  text: string;
  card?: AssistantCard;
  source: 'local' | 'ai' | 'fallback';
  aborted?: boolean;
}

export interface ChatHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface AskAssistantOptions {
  todayIso?: string;
  fetchImpl?: typeof fetch;
  gateway?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    fallbackModel?: string;
  };
  timeoutMs?: number;
}

export interface AskAssistantStreamOptions extends AskAssistantOptions {
  history?: ChatHistoryItem[];
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
  onReasoning?: () => void;
  onCard?: (card: AssistantCard) => void;
}

const DEFAULT_MODEL = 'deepseek-v4.1-flash';
const DEFAULT_TIMEOUT_MS = 12000;
const FALLBACK_TEXT =
  'AI 服务暂时连不上，我先按本机数据能力帮你：可以问「我这周有哪些课」「我还差多少学分毕业」「最近有什么考试」「三教有哪些空教室」「转专业需要什么条件」。';
const NO_GATEWAY_TEXT =
  '当前还没配置自定义 AI 接口。你可以直接问本机数据（如「我这周有哪些课」「我还差多少学分毕业」「最近有什么考试」「转专业条件」），或点右上角「同步 / 设置 → 自定义 API」填入自己的 OpenAI 兼容接口开启流式对话。';

function readEnvGateway(): { baseUrl: string; apiKey: string; model: string; fallbackModel?: string } {
  const fallbackModel = (process.env.EXPO_PUBLIC_GATEWAY_FALLBACK_MODEL ?? '').trim();
  return {
    baseUrl: (process.env.EXPO_PUBLIC_GATEWAY_BASE_URL ?? '').trim(),
    apiKey: (process.env.EXPO_PUBLIC_GATEWAY_API_KEY ?? '').trim(),
    model: (process.env.EXPO_PUBLIC_GATEWAY_MODEL ?? '').trim() || DEFAULT_MODEL,
    fallbackModel: fallbackModel || undefined,
  };
}

function extractSearchKeywords(question: string): string[] {
  const cleaned = question
    .replace(
      /(西南政法大学|西政|我们学校|学校|请问|想问|查询|查一下|告诉我|帮我|一下|有哪些|有什么|是什么|怎么|如何|关于|相关|规定|办法|制度|细则|政策|条件|可以|能不能|吗|呢|的|了|啊|我|你)/g,
      ' ',
    )
    .replace(/[？?。，,！!；;：:（）()\[\]]/g, ' ')
    .trim();
  const tokens = cleaned
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const presets = [
    '转专业', '奖学金', '学籍', '退学', '休学', '复学', '留级', '降级',
    '选课', '退课', '补考', '重修', '缓考', '旷考', '作弊', '违纪',
    '处分', '学位', '毕业论文', '查重', '辅修', '双学位', '学分认定', '请假',
  ];
  for (const p of presets) {
    if (question.includes(p) && !tokens.includes(p)) {
      tokens.unshift(p);
    }
  }
  return Array.from(new Set(tokens)).slice(0, 4);
}

function collectStudyContext(keywords: string[]): string {
  try {
    const store = getStudyStore() as unknown as {
      listKnowledge?: () => Array<{ title?: string; content?: string; keywords?: string[] }>;
    };
    if (typeof store.listKnowledge !== 'function') return '';
    const list = store.listKnowledge();
    if (!Array.isArray(list) || list.length === 0) return '';
    const matched = keywords.length > 0
      ? list.filter((item) => {
          const hay = `${item.title ?? ''} ${item.content ?? ''} ${(item.keywords ?? []).join(' ')}`.toLowerCase();
          return keywords.some((kw) => hay.includes(kw.toLowerCase()));
        })
      : list;
    const picked = (matched.length > 0 ? matched : list).slice(0, 5);
    return picked
      .map((item) => `- ${item.title ?? '考点'}：${String(item.content ?? '').slice(0, 120)}`)
      .join('\n');
  } catch {
    return '';
  }
}

export function buildSystemPrompt(): string {
  return [
    '你是「小獬」学业助手。',
    '只依据下面给出的本机已对账数据回答，数字必须与之一致，不确定就说不知道，不编造。',
    '回答简洁分点方便手机阅读。',
    `本地数据 JSON = ${JSON.stringify(getLocalContextDigest())}`,
    '制度规定问题以官方条文为准，空教室需登录教务定时导入。',
  ].join('\n');
}

/**
 * 构建带动态本地检索的增强 system prompt：
 * 自动检索 29 篇官方制度、培养模块缺口、成绩摘要（去身份）与已导入学习资料。
 */
export function buildRichSystemPrompt(question: string): string {
  const digest = getLocalContextDigest();
  const safeProfile = {
    college: digest.profile.college,
    major: digest.profile.major,
    grade: digest.profile.grade,
    campus: digest.profile.campus,
  };
  const credit = getCreditSummary();
  const modulesText = credit.modules
    .map((m) => `${m.module}: 已获${m.earned}/需${m.required}(差${m.gap})`)
    .join('；');

  const keywords = extractSearchKeywords(question);
  const hits: Array<{ title: string; articleNo: string; text: string }> = [];
  const seen = new Set<string>();
  for (const kw of keywords) {
    for (const h of searchOfficialDocs(kw, 3)) {
      const k = `${h.docId}|${h.articleNo}|${h.text.slice(0, 30)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      hits.push({
        title: h.title,
        articleNo: h.articleNo,
        text: h.text.replace(/\s+/g, ' ').slice(0, 260),
      });
      if (hits.length >= 5) break;
    }
    if (hits.length >= 5) break;
  }

  const sections = [
    '你是西南政法大学的「小獬」学业助手，回答自然、准确、简洁，方便手机阅读。',
    '【硬约束】数字必须严格与本机已对账数据一致；制度类问题必须引用给出的官方条文（注明《文件名》与条号）；若本机数据中没有答案或空教室未导入，如实说明，绝不编造教室号、日期、分数或政策。',
    `【学生背景（已脱敏）】${JSON.stringify(safeProfile)}`,
    `【学分与 GPA】${digest.credit.summaryText}\n各模块：${modulesText}`,
    `【本周课表】${digest.timetable}`,
    `【近期考试】${digest.nextExam ? `${digest.nextExam.courseName} ${digest.nextExam.timeText} ${digest.nextExam.room}（${digest.nextExam.daysLeft}天后）` : '暂无'}`,
    `【最新校园通知】${digest.notices.map((n) => `${n.title}（${n.published}）`).join('；') || '暂无'}`,
  ];

  if (/(成绩|挂科|绩点|gpa|不及格|重修|补考|学分|均分)/i.test(question)) {
    sections.push(`【成绩摘要（已脱敏）】\n${getGradesSummaryForPrompt(25)}`);
  }

  if (hits.length > 0) {
    sections.push(
      `【本机命中的官方制度条文】\n${hits
        .map((h) => `《${h.title}》${h.articleNo ? ` ${h.articleNo}` : ''}：${h.text}`)
        .join('\n')}`,
    );
  }

  const studyCtx = collectStudyContext(keywords);
  if (studyCtx) {
    sections.push(`【已导入学习资料相关考点】\n${studyCtx}`);
  }

  const piiCtx = {
    name: digest.profile.name,
    studentNo: digest.profile.studentNo,
  };
  return String(scrubAny(sections.join('\n\n'), piiCtx));
}

function resolveGateway(opts: AskAssistantOptions): {
  baseUrl: string;
  apiKey: string;
  model: string;
  fallbackModel?: string;
} {
  const envGateway = readEnvGateway();
  const baseUrl = (
    opts.gateway?.baseUrl !== undefined ? opts.gateway.baseUrl : envGateway.baseUrl
  ).trim();
  const apiKey = (
    opts.gateway?.apiKey !== undefined ? opts.gateway.apiKey : envGateway.apiKey
  ).trim();
  const model =
    (opts.gateway?.model !== undefined ? opts.gateway.model : envGateway.model).trim() ||
    DEFAULT_MODEL;
  const fallbackModel =
    opts.gateway?.fallbackModel !== undefined
      ? opts.gateway.fallbackModel.trim() || undefined
      : envGateway.fallbackModel;
  return { baseUrl, apiKey, model, fallbackModel };
}

/**
 * 真流式对话入口：
 * - 已配置自定义 API 或本地 .env.local 个人网关时：动态检索本地制度/个人学业/学习资料 → 直连流式输出（主模型失败可回退备选模型）；
 * - 未配置网关时：优先本地结构化查询，未命中时清晰引导去设置页配置 API。
 */
export async function askAssistantStream(
  question: string,
  opts: AskAssistantStreamOptions,
): Promise<BrainReply> {
  const local = answerLocal(question, opts.todayIso);
  const { baseUrl, apiKey, model, fallbackModel } = resolveGateway(opts);

  if (!baseUrl || !apiKey) {
    if (local.handled) {
      if (local.card) opts.onCard?.(local.card);
      opts.onDelta(local.text);
      return { text: local.text, card: local.card, source: 'local' };
    }
    opts.onDelta(NO_GATEWAY_TEXT);
    return { text: NO_GATEWAY_TEXT, source: 'fallback' };
  }

  // 空教室未导入时直接诚实返回结构化卡片，避免模型幻想教室号
  if (local.handled && local.card?.type === 'empty_room' && local.card.status === 'not_imported') {
    opts.onCard?.(local.card);
    opts.onDelta(local.text);
    return { text: local.text, card: local.card, source: 'local' };
  }

  if (local.card) {
    opts.onCard?.(local.card);
  }

  const digest = getLocalContextDigest();
  const recentHistory = (opts.history ?? []).slice(-6).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 800),
  }));
  const messages = [
    { role: 'system', content: buildRichSystemPrompt(question) },
    ...recentHistory,
    { role: 'user', content: question },
  ];

  const callbacks = {
    onDelta: opts.onDelta,
    onReasoning: opts.onReasoning,
  };
  const streamOpts = {
    fetchImpl: opts.fetchImpl as FetchImpl | undefined,
    signal: opts.signal,
    timeoutMs: opts.timeoutMs ?? 45000,
    piiCtx: { name: digest.profile.name, studentNo: digest.profile.studentNo },
  };

  let streamRes = await streamOpenAIChat(
    { baseUrl, model },
    apiKey,
    messages,
    callbacks,
    streamOpts,
  );

  // 若主模型未吐正文且未主动中止，尝试备选模型回退一次
  if (
    !streamRes.ok &&
    !streamRes.aborted &&
    !streamRes.text &&
    fallbackModel &&
    fallbackModel !== model
  ) {
    streamRes = await streamOpenAIChat(
      { baseUrl, model: fallbackModel },
      apiKey,
      messages,
      callbacks,
      streamOpts,
    );
  }

  if (streamRes.aborted) {
    return {
      text: streamRes.text,
      card: local.card,
      source: 'ai',
      aborted: true,
    };
  }

  if (streamRes.ok) {
    return {
      text: streamRes.text,
      card: local.card,
      source: 'ai',
    };
  }

  // 流式失败：若本地已能回答则平滑回退本地结果，否则返回明确错误原因
  if (local.handled) {
    if (!streamRes.text) {
      opts.onDelta(local.text);
    }
    return {
      text: streamRes.text || local.text,
      card: local.card,
      source: 'local',
    };
  }

  const errMsg = streamRes.errorMessage
    ? `自定义 API 暂时无法回复（${streamRes.errorMessage}）`
    : FALLBACK_TEXT;
  if (!streamRes.text) {
    opts.onDelta(errMsg);
  }
  return {
    text: streamRes.text || errMsg,
    source: 'fallback',
  };
}

/** 保留非流式入口兼容既有调用与单测。 */
export async function askAssistant(
  question: string,
  opts: AskAssistantOptions = {},
): Promise<BrainReply> {
  const local = answerLocal(question, opts.todayIso);
  if (local.handled) {
    return {
      text: local.text,
      card: local.card,
      source: 'local',
    };
  }

  const { baseUrl, apiKey, model } = resolveGateway(opts);
  if (!baseUrl || !apiKey) {
    return {
      text: FALLBACK_TEXT,
      source: 'fallback',
    };
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: false,
        temperature: 0.2,
        messages: [
          { role: 'system', content: buildRichSystemPrompt(question) },
          { role: 'user', content: question },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Gateway HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = json?.choices?.[0]?.message?.content;

    if (typeof content === 'string' && content.trim().length > 0) {
      return {
        text: content.trim(),
        source: 'ai',
      };
    }

    throw new Error('Gateway returned empty content');
  } catch {
    return {
      text: FALLBACK_TEXT,
      source: 'fallback',
    };
  } finally {
    clearTimeout(timer);
  }
}
