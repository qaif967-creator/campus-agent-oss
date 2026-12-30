import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, type CompositeNavigationProp, type RouteProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { askAssistantStream, type ChatHistoryItem } from '../assistant/assistantBrain';
import type { AssistantCard } from '../assistant/localAnswer';
import {
  buildProactiveBriefing,
  loadReadNoticeTitles,
} from '../assistant/proactiveFeed';
import {
  addTodo,
  deleteTodo,
  loadTodos,
  parseTodoIntentFromChat,
  toggleTodo,
  type UserTodoItem,
} from '../assistant/todoStore';
import { KeypadSafeInputBar } from '../components/KeypadSafeInputBar';
import {
  configureSmoothLayout,
  FadeSlideIn,
  RotatingChevron,
  ScalePressable,
  TypingPulse,
} from '../components/Motion';
import { UnifiedTopBar } from '../components/UnifiedTopBar';
import {
  getCampusDataVersion,
  subscribeCampusData,
} from '../data/campusData';
import { getByoApiKey, getByoConfig } from '../net/byoGateway';
import { secureStoreAdapter } from '../net/secureStoreAdapter';
import { SETTINGS_ROUTE_NAME } from '../navigation/navConfig';
import type { MainTabParamList, RootStackParamList } from '../navigation/RootNavigator';
import { useLibrarySection } from '../navigation/swipeSectionContext';
import {
  loadPushPrefs,
  sendImmediateLocalNotice,
  syncScheduledNotifications,
} from '../notifications/dailyNotifier';
import { cleanStudyLine } from '../study/fileParsers';
import { pickAndImportStudyFiles } from '../study/importFileFlow';
import {
  gradeChoiceQuiz,
  tryDecodeOriginalChoice,
  type ChoiceKey,
  type KnowledgeItem,
} from '../study/studyEngine';
import { getStudyStore, todayIsoLocal } from '../study/studyRuntime';
import type { ChoiceQuizCard, GradeResult } from '../study/studyStore';
import { useAppSession } from '../state/AppSessionContext';
import { colors, font, layout, radius, shadows, space } from '../theme/tokens';

type AssistantNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'assistant'>,
  NativeStackNavigationProp<RootStackParamList>
>;

interface StudyDocChatCard {
  type: 'study_doc';
  docId: number;
  title: string;
  pages: number;
  knowledgeCount: number;
}

const serifFontFamily = Platform.select({
  ios: 'Songti SC',
  android: 'serif',
  web: '"Songti SC", "STSong", "SimSun", "Noto Serif SC", Georgia, serif',
  default: 'serif',
});

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  card?: AssistantCard;
  docCard?: StudyDocChatCard;
  pending?: boolean;
  reasoning?: boolean;
  source?: string;
}

interface ImportNoticeState {
  text: string;
  isError?: boolean;
}

function renderNumbers(text: string, isBold: boolean) {
  const parts = text.split(/(\d+(?:\.\d+)?%?)/g);
  return parts.map((p, i) =>
    /^\d/.test(p) ? (
      <Text key={i} style={[styles.redPenNumber, isBold && styles.boldText]}>
        {p}
      </Text>
    ) : (
      <Text key={i} style={isBold ? styles.boldText : undefined}>
        {p}
      </Text>
    ),
  );
}

/** 解析轻量 Markdown（清理 ###、- / * 列表符、行内反引号），保留 **加粗** 与数字朱砂红高亮。 */
function RedPenText({ text, baseStyle }: { text: string; baseStyle: object }) {
  const normalized = (text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
      if (heading) return `**${heading[1].trim()}**`;
      const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
      if (bullet) return `• ${bullet[1].trim()}`;
      return line;
    })
    .join('\n')
    .replace(/`([^`]+)`/g, '$1');
  const segments = normalized.split(/(\*\*[^*]+\*\*)/g);
  return (
    <Text style={baseStyle}>
      {segments.map((seg, idx) => {
        if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
          return <Text key={idx}>{renderNumbers(seg.slice(2, -2), true)}</Text>;
        }
        return <Text key={idx}>{renderNumbers(seg.replace(/\*{2,}/g, ''), false)}</Text>;
      })}
    </Text>
  );
}

function AssistantCardView({
  card,
  fallbackText,
}: {
  card: AssistantCard;
  fallbackText: string;
}) {
  switch (card.type) {
    case 'credit': {
      const { summary } = card;
      const ratio =
        summary.required > 0
          ? Math.max(0, Math.min(1, summary.earned / summary.required))
          : 0;
      const widthPercent = `${(ratio * 100).toFixed(2)}%` as `${number}%`;
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>学业进度</Text>
          <Text style={styles.creditHeadline}>
            <Text style={styles.creditBigNumber}>{summary.earned}</Text>
            <Text style={styles.cardMeta}>{` / ${summary.required} 学分`}</Text>
          </Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: widthPercent }]} />
          </View>
          <View style={styles.creditGapRow}>
            <Text style={styles.creditGapSeal}>{`还差 ${summary.gapByModule} 学分`}</Text>
            <Text style={styles.cardMeta}>{`净差额 ${summary.netDiff} 学分`}</Text>
          </View>
          <Text style={styles.cardMeta}>{`官方 GPA ${summary.officialGpa}`}</Text>
        </View>
      );
    }

    case 'timetable': {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{`${card.dayLabel}课表`}</Text>
          {card.items.length === 0 ? (
            <Text style={styles.cardMeta}>没有课</Text>
          ) : (
            <View style={styles.cardRowList}>
              {card.items.map((it, idx) => {
                const roomTeacher = [it.room, it.teacher].filter(Boolean).join(' · ');
                return (
                  <View
                    key={`${it.weekdayText}-${it.periodText}-${it.name}-${idx}`}
                    style={[styles.timetableRow, idx > 0 && styles.rowDivider]}
                  >
                    <Text style={styles.timetableTime}>
                      {`${it.weekdayText} ${it.periodText}`}
                    </Text>
                    <Text style={styles.timetableCourse}>{it.name}</Text>
                    <Text style={styles.timetableRight}>{roomTeacher}</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      );
    }

    case 'exam': {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>近期考试</Text>
          {card.items.length === 0 ? (
            <Text style={styles.cardMeta}>暂未查到考试安排</Text>
          ) : (
            <View style={styles.cardRowList}>
              {card.items.map((item, idx) => (
                <View
                  key={`${item.courseName}-${item.timeText}-${idx}`}
                  style={[styles.examRow, idx > 0 && styles.rowDivider]}
                >
                  <View style={styles.examTopLine}>
                    <Text style={styles.examCourse}>{item.courseName}</Text>
                    <Text style={styles.cardMeta}>{item.timeText}</Text>
                  </View>
                  <View style={styles.examSubLine}>
                    <Text style={styles.cardMeta}>{item.room}</Text>
                    <Text
                      style={[
                        styles.cardMeta,
                        item.daysLeft <= 3 && styles.sealStrongText,
                      ]}
                    >
                      {`${item.daysLeft} 天后`}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      );
    }

    case 'empty_room': {
      return (
        <View testID="empty-room-card" style={styles.card}>
          <Text style={styles.cardTitle}>{`${card.building} · ${card.periodText}`}</Text>
          {card.rooms.length > 0 ? (
            <View style={styles.roomList}>
              {card.rooms.map((room, idx) => (
                <Text key={`${room}-${idx}`} style={styles.roomName}>
                  {room}
                </Text>
              ))}
            </View>
          ) : (
            <Text style={styles.cardMeta}>
              {card.lastImportAt === null
                ? '尚未导入：登录教务并完成同步后才能提供教室名单。'
                : '该时段暂无空教室记录。'}
            </Text>
          )}
          <Text style={styles.cardMeta}>
            {card.lastImportAt ? `数据更新于 ${card.lastImportAt}` : '尚未导入'}
          </Text>
        </View>
      );
    }

    case 'notice': {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>校园通知</Text>
          {card.items.length === 0 ? (
            <Text style={styles.cardMeta}>暂无最新通知</Text>
          ) : (
            <View style={styles.cardRowList}>
              {card.items.map((item, idx) => (
                <View
                  key={`${item.title}-${item.published}-${idx}`}
                  style={[styles.noticeRow, idx > 0 && styles.rowDivider]}
                >
                  <Text style={styles.cardBodyText}>{item.title}</Text>
                  <Text style={styles.cardMeta}>{`${item.source} · ${item.published}`}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      );
    }

    case 'kb': {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>制度条文</Text>
          {card.hits.length === 0 ? (
            <Text style={styles.cardMeta}>未命中相关条文</Text>
          ) : (
            <View style={styles.cardRowList}>
              {card.hits.map((hit, idx) => {
                const snippet =
                  hit.text.length > 120 ? `${hit.text.slice(0, 120)}…` : hit.text;
                return (
                  <View
                    key={`${hit.title}-${hit.articleNo}-${idx}`}
                    style={[styles.kbRow, idx > 0 && styles.rowDivider]}
                  >
                    <View style={styles.kbHeaderLine}>
                      <Text style={styles.kbDocTitle}>{hit.title}</Text>
                      {hit.articleNo ? (
                        <Text style={styles.kbArticleNo}>{hit.articleNo}</Text>
                      ) : null}
                    </View>
                    <Text style={styles.kbSnippet}>{snippet}</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      );
    }

    case 'text': {
      return (
        <View style={styles.card}>
          <Text style={styles.cardBodyText}>{card.content ?? fallbackText}</Text>
        </View>
      );
    }
  }
}

export function AssistantScreen() {
  const navigation = useNavigation<AssistantNavProp>();
  const route = useRoute<RouteProp<MainTabParamList, 'assistant'>>();
  const { setSection: setLibrarySection } = useLibrarySection();
  const { state, dispatch } = useAppSession();
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [quizCard, setQuizCard] = useState<ChoiceQuizCard | null>(null);
  const [quizDocId, setQuizDocId] = useState<number | undefined>(undefined);
  const [selectedChoiceKeys, setSelectedChoiceKeys] = useState<ChoiceKey[]>([]);
  const [quizResult, setQuizResult] = useState<GradeResult | null>(null);
  const [quizStatus, setQuizStatus] = useState<'correct' | 'partial' | 'wrong' | null>(null);
  const [quizFeedback, setQuizFeedback] = useState('');
  const [clozeTip, setClozeTip] = useState('');
  const [importNotice, setImportNotice] = useState<ImportNoticeState | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [sendSeq, setSendSeq] = useState(0);

  const [syncTick, setSyncTick] = useState(() => getCampusDataVersion());
  const [todos, setTodos] = useState<UserTodoItem[]>([]);
  const [readTitles, setReadTitles] = useState<string[]>([]);
  const [briefingExpanded, setBriefingExpanded] = useState(true);
  const briefingAnim = useRef(new Animated.Value(1)).current;
  const [showAddTodo, setShowAddTodo] = useState(false);
  const [newTodoText, setNewTodoText] = useState('');
  const lastHandledNonceRef = useRef<number | null>(null);
  const savedExpandedBeforeKbRef = useRef<boolean>(true);

  const scrollRef = useRef<ScrollView>(null);
  const msgSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const activeMsgIdRef = useRef<string | null>(null);
  const lastScrollAtRef = useRef(0);
  const viewportHRef = useRef(0);
  const contentHRef = useRef(0);
  const messagesCountRef = useRef(0);
  messagesCountRef.current = messages.length;
  const streamQueueRef = useRef('');
  const streamTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopStreamPumper = (flushToMsgId?: string) => {
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    const leftover = streamQueueRef.current;
    streamQueueRef.current = '';
    if (flushToMsgId && leftover) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === flushToMsgId
            ? { ...m, text: (m.pending ? '' : m.text) + leftover, pending: false, reasoning: false }
            : m,
        ),
      );
    }
  };

  const startStreamPumper = (targetId: string) => {
    if (streamTimerRef.current) return;
    streamTimerRef.current = setInterval(() => {
      const q = streamQueueRef.current;
      if (!q) {
        if (streamTimerRef.current) {
          clearInterval(streamTimerRef.current);
          streamTimerRef.current = null;
        }
        return;
      }
      const step = Math.max(2, Math.min(8, Math.ceil(q.length / 8)));
      const slice = q.slice(0, step);
      streamQueueRef.current = q.slice(step);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === targetId
            ? { ...m, text: (m.pending ? '' : m.text) + slice, pending: false, reasoning: false }
            : m,
        ),
      );
      const now = Date.now();
      if (now - lastScrollAtRef.current > 100) {
        lastScrollAtRef.current = now;
        scrollRef.current?.scrollToEnd({ animated: false });
      }
    }, 20);
  };

  useEffect(() => subscribeCampusData(() => setSyncTick(getCampusDataVersion())), []);

  // 键盘弹起时「今日推送」240ms 柔和淡出并平滑收成单行标题条，收起键盘后柔和展开
  const keyboardVisible = state.keyboardVisible;
  const prevKbRef = useRef(false);

  const animateBriefing = (expanded: boolean, duration = 240) => {
    setBriefingExpanded(expanded);
    Animated.timing(briefingAnim, {
      toValue: expanded ? 1 : 0,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  };

  useEffect(() => {
    const wasVisible = prevKbRef.current;
    prevKbRef.current = keyboardVisible;
    if (keyboardVisible && !wasVisible) {
      savedExpandedBeforeKbRef.current = briefingExpanded;
      if (briefingExpanded) {
        animateBriefing(false, 240);
      }
      if (messagesCountRef.current > 0) {
        requestAnimationFrame(() => {
          scrollRef.current?.scrollToEnd({ animated: false });
        });
      }
    } else if (!keyboardVisible && wasVisible) {
      if (messagesCountRef.current === 0 && savedExpandedBeforeKbRef.current) {
        animateBriefing(true, 260);
      }
      if (messagesCountRef.current > 0) {
        requestAnimationFrame(() => {
          scrollRef.current?.scrollToEnd({ animated: false });
        });
      }
    }
  }, [keyboardVisible]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedTodos, loadedReads] = await Promise.all([
        loadTodos(),
        loadReadNoticeTitles(secureStoreAdapter),
      ]);
      if (!active) return;
      setTodos(loadedTodos);
      setReadTitles(loadedReads);
      const prefs = await loadPushPrefs(secureStoreAdapter);
      const initBriefing = buildProactiveBriefing(loadedTodos, loadedReads);
      void syncScheduledNotifications(initBriefing, prefs);
    })();
    return () => {
      active = false;
    };
  }, []);

  const briefing = useMemo(() => {
    void syncTick;
    return buildProactiveBriefing(todos, readTitles);
  }, [todos, readTitles, syncTick]);

  useEffect(() => {
    if (sendSeq === 0) return;
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [sendSeq]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopStreamPumper();
    };
  }, []);

  useEffect(() => {
    if (!importNotice) return;
    const timer = setTimeout(() => setImportNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [importNotice]);

  const draft = state.draftByTab.assistant;

  const resyncPushAfterTodos = async (nextTodos: UserTodoItem[]) => {
    const prefs = await loadPushPrefs(secureStoreAdapter);
    const nextBriefing = buildProactiveBriefing(nextTodos, readTitles);
    await syncScheduledNotifications(nextBriefing, prefs);
  };

  const handleQuickAddTodo = async () => {
    const clean = newTodoText.trim();
    if (!clean) return;
    try {
      const created = await addTodo({ title: clean });
      const nextTodos = [created, ...todos];
      setTodos(nextTodos);
      setNewTodoText('');
      setShowAddTodo(false);
      void resyncPushAfterTodos(nextTodos);
    } catch {
      // 忽略空输入
    }
  };

  const handleToggleTodo = async (id: string) => {
    const nextTodos = await toggleTodo(id);
    setTodos(nextTodos);
    void resyncPushAfterTodos(nextTodos);
  };

  const handleDeleteTodo = async (id: string) => {
    const nextTodos = await deleteTodo(id);
    setTodos(nextTodos);
    void resyncPushAfterTodos(nextTodos);
  };

  const handleMarkNoticesRead = () => {
    // 保留空函数避免未用引用报错
  };
  void handleMarkNoticesRead;

  const handleNextQuiz = (targetDocId?: number) => {
    try {
      const store = getStudyStore();
      const useDocId = typeof targetDocId === 'number' ? targetDocId : quizDocId;
      const card = store.nextChoiceQuiz(useDocId);
      if (!card) {
        setClozeTip('还没有学习资料，先去资料库导入');
        setQuizCard(null);
        return;
      }
      setQuizDocId(useDocId);
      setClozeTip('');
      setQuizCard(card);
      setSelectedChoiceKeys([]);
      setQuizResult(null);
      setQuizStatus(null);
      setQuizFeedback('');
      animateBriefing(false, 200);
    } catch (e) {
      setClozeTip('抽题失败：' + (e as Error).message);
    }
  };

  const handleSelectChoiceOption = (optKey: ChoiceKey, optText: string) => {
    if (!quizCard || quizResult) return;
    if (quizCard.isMulti) {
      setSelectedChoiceKeys((prev) =>
        prev.includes(optKey)
          ? prev.filter((k) => k !== optKey)
          : [...prev, optKey].sort(),
      );
      return;
    }
    setSelectedChoiceKeys([optKey]);
    try {
      const res = getStudyStore().submitAnswer(quizCard.quizId, optText, todayIsoLocal());
      setQuizResult(res);
      setQuizStatus(res.isCorrect ? 'correct' : 'wrong');
      setQuizFeedback(
        res.isCorrect
          ? `答对了 · 掌握度 ${res.newMastery}%`
          : `正确答案：${quizCard.correctKey} · 已入错题本`,
      );
    } catch (e) {
      setClozeTip('判分失败：' + (e as Error).message);
    }
  };

  const handleSubmitMultiChoice = () => {
    if (!quizCard || quizResult || !quizCard.isMulti || selectedChoiceKeys.length === 0) return;
    const outcome = gradeChoiceQuiz(quizCard.correctKeys, selectedChoiceKeys);
    const userKeyStr = [...selectedChoiceKeys].sort().join('');
    try {
      const res = getStudyStore().submitAnswer(quizCard.quizId, userKeyStr, todayIsoLocal());
      setQuizResult(res);
      setQuizStatus(outcome.status);
      if (outcome.status === 'correct') {
        setQuizFeedback(`答对了 · 掌握度 ${res.newMastery}%`);
      } else if (outcome.status === 'partial') {
        setQuizFeedback(
          `漏选 ${outcome.missingKeys.join('、')} · 正确答案：${quizCard.correctKeys.join('')}`,
        );
      } else {
        const parts: string[] = [];
        if (outcome.extraKeys.length > 0) parts.push(`错选 ${outcome.extraKeys.join('、')}`);
        if (outcome.missingKeys.length > 0) parts.push(`漏选 ${outcome.missingKeys.join('、')}`);
        setQuizFeedback(`${parts.join('，')} · 正确答案：${quizCard.correctKeys.join('')}`);
      }
    } catch (e) {
      setClozeTip('判分失败：' + (e as Error).message);
    }
  };

  const handleOpenDocDetailFromChat = (docCard: StudyDocChatCard) => {
    navigation.navigate('study_doc_detail', { docId: docCard.docId, title: docCard.title });
  };

  const handleSummarizeDocCard = (docCard: StudyDocChatCard) => {
    let items: KnowledgeItem[] = [];
    try {
      items = getStudyStore().listKnowledgeByDoc(docCard.docId);
    } catch {
      items = [];
    }
    const snippet = items
      .slice(0, 6)
      .map((k, i) => {
        const orig = tryDecodeOriginalChoice(k.body);
        const body = orig ? orig.stem : k.body.slice(0, 90);
        return `${i + 1}. ${cleanStudyLine(k.title) || k.title}：${cleanStudyLine(body) || body}`;
      })
      .join('\n');
    const prompt = snippet
      ? `请用简洁纯中文要点总结「${docCard.title}」的重点，不要输出井号、星号等 Markdown 符号：\n${snippet}`
      : `请用简洁纯中文要点总结学习资料「${docCard.title}」的重点，不要输出井号、星号等 Markdown 符号。`;
    void handleSendText(prompt);
  };

  const handleOpenStudyLibrary = () => {
    setLibrarySection('study');
    navigation.navigate('library');
  };

  const handleAttachFile = async () => {
    try {
      const batch = await pickAndImportStudyFiles((idx, total, name) => {
        setImportNotice({
          text: total > 1 ? `正在解析 (${idx}/${total}) ${name}` : `正在解析 ${name}`,
          isError: false,
        });
      });
      if (batch.canceled) return;
      if (batch.succeeded.length === 0) {
        setImportNotice({
          text: `资料导入失败：${batch.failed[0]?.error || '未能解析文件'}`,
          isError: true,
        });
        return;
      }
      const totalK = batch.succeeded.reduce((acc, s) => acc + s.knowledgeCount, 0);
      const failTip = batch.failed.length > 0 ? `，${batch.failed.length} 份失败` : '';
      setImportNotice({
        text:
          batch.succeeded.length === 1
            ? `已导入：${batch.succeeded[0].title}（${totalK} 条考点）${failTip}`
            : `已导入 ${batch.succeeded.length} 份资料（${totalK} 条考点）${failTip}`,
        isError: false,
      });
      animateBriefing(false, 200);
      setMessages((prev) => [
        ...prev,
        ...batch.succeeded.map((result) => {
          const seq = (msgSeqRef.current += 1);
          return {
            id: `${Date.now()}-${seq}-doc`,
            role: 'assistant' as const,
            text: '',
            source: 'local',
            docCard: {
              type: 'study_doc' as const,
              docId: result.docId,
              title: result.title,
              pages: result.pages,
              knowledgeCount: result.knowledgeCount,
            },
          };
        }),
      ]);
      setSendSeq((n) => n + 1);
    } catch (e) {
      setImportNotice({ text: `资料导入失败：${(e as Error).message}`, isError: true });
    }
  };

  useEffect(() => {
    const params = route.params;
    if (!params?.nonce || lastHandledNonceRef.current === params.nonce) return;
    lastHandledNonceRef.current = params.nonce;
    if (typeof params.autoQuizDocId === 'number') {
      handleNextQuiz(params.autoQuizDocId);
    } else if (params.autoPrompt) {
      void handleSendText(params.autoPrompt);
    }
  }, [route.params]);

  const handleStopStream = () => {
    stopStreamPumper();
    const controller = abortRef.current;
    if (controller) {
      controller.abort();
      abortRef.current = null;
    }
    const targetId = activeMsgIdRef.current;
    if (targetId) {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== targetId) return m;
          const base = m.pending ? '' : m.text;
          const suffix = base.endsWith('（已停止生成）') ? '' : '（已停止生成）';
          return { ...m, text: `${base}${suffix}`, pending: false, reasoning: false, source: 'ai' };
        }),
      );
      activeMsgIdRef.current = null;
    }
    setIsStreaming(false);
  };

  const handleSendText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) {
      return;
    }

    // 识别「提醒我…」「加个待办…」等轻量待办指令
    const todoIntent = parseTodoIntentFromChat(trimmed);
    if (todoIntent) {
      dispatch({ type: 'CLEAR_DRAFT', tab: 'assistant' });
      const created = await addTodo(todoIntent);
      const nextTodos = [created, ...todos];
      setTodos(nextTodos);
      void resyncPushAfterTodos(nextTodos);
      void sendImmediateLocalNotice(
        '小獬 · 已记下待办',
        created.dueText ? `${created.title}（${created.dueText}）` : created.title,
      );
      const seq = (msgSeqRef.current += 1);
      const baseId = `${Date.now()}-${seq}`;
      const replyText = created.dueText
        ? `好，已帮你记下待办：「${created.title}」（${created.dueText}），到点前会提醒你。`
        : `好，已帮你记下待办：「${created.title}」，已经放到上面的每日推送卡里啦。`;
      setMessages((prev) => [
        ...prev,
        { id: `${baseId}-u`, role: 'user', text: trimmed },
        { id: `${baseId}-a`, role: 'assistant', text: replyText, source: 'local' },
      ]);
      setBriefingExpanded(true);
      setSendSeq((n) => n + 1);
      return;
    }

    if (/挖空|出题|刷题|选择题/.test(trimmed)) {
      dispatch({ type: 'CLEAR_DRAFT', tab: 'assistant' });
      handleNextQuiz();
      return;
    }

    const historySnapshot: ChatHistoryItem[] = messages
      .filter((m) => !m.pending && m.text.trim().length > 0)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.text }));

    const seq = (msgSeqRef.current += 1);
    const baseId = `${Date.now()}-${seq}`;
    const userId = `${baseId}-u`;
    const pendingId = `${baseId}-a`;

    const controller = new AbortController();
    abortRef.current = controller;
    activeMsgIdRef.current = pendingId;
    setIsStreaming(true);

    // 进入对话后自动折叠推送卡，给聊天流腾出空间
    if (messages.length >= 0 && briefingExpanded) {
      configureSmoothLayout();
      setBriefingExpanded(false);
    }

    setMessages((prev) => [
      ...prev,
      { id: userId, role: 'user', text: trimmed },
      { id: pendingId, role: 'assistant', text: '', pending: true, reasoning: false },
    ]);
    setSendSeq((n) => n + 1);
    dispatch({ type: 'CLEAR_DRAFT', tab: 'assistant' });

    const scrollIfDue = () => {
      const now = Date.now();
      if (now - lastScrollAtRef.current > 120) {
        lastScrollAtRef.current = now;
        scrollRef.current?.scrollToEnd({ animated: false });
      }
    };

    try {
      let gateway: { baseUrl: string; apiKey: string; model: string } | undefined;
      try {
        const cfg = await getByoConfig(secureStoreAdapter);
        const key = await getByoApiKey(secureStoreAdapter);
        if (cfg && key) {
          gateway = { baseUrl: cfg.baseUrl, apiKey: key, model: cfg.model };
        }
      } catch {
        gateway = undefined;
      }

      const reply = await askAssistantStream(trimmed, {
        gateway,
        history: historySnapshot,
        signal: controller.signal,
        onReasoning: () => {
          if (controller.signal.aborted) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingId && m.pending && !m.reasoning ? { ...m, reasoning: true } : m,
            ),
          );
        },
        onCard: (card) => {
          if (controller.signal.aborted) return;
          setMessages((prev) =>
            prev.map((m) => (m.id === pendingId ? { ...m, card } : m)),
          );
          scrollIfDue();
        },
        onDelta: (chunk) => {
          if (controller.signal.aborted) return;
          streamQueueRef.current += chunk;
          startStreamPumper(pendingId);
        },
      });

      if (controller.signal.aborted || reply.aborted) {
        stopStreamPumper();
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== pendingId) return m;
            const base = m.pending ? reply.text : m.text;
            const suffix = base.endsWith('（已停止生成）') ? '' : '（已停止生成）';
            return { ...m, text: `${base}${suffix}`, pending: false, reasoning: false, source: 'ai' };
          }),
        );
      } else {
        stopStreamPumper(pendingId);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingId
              ? {
                  ...m,
                  text: reply.text || m.text,
                  card: reply.card ?? m.card,
                  pending: false,
                  reasoning: false,
                  source: reply.source,
                }
              : m,
          ),
        );
      }
      scrollRef.current?.scrollToEnd({ animated: false });
    } catch {
      if (!controller.signal.aborted) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingId
              ? {
                  ...m,
                  text: 'AI 服务暂时连不上，请稍后重试。',
                  pending: false,
                  reasoning: false,
                  source: 'fallback',
                }
              : m,
          ),
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (activeMsgIdRef.current === pendingId) {
        activeMsgIdRef.current = null;
      }
      setIsStreaming(false);
    }
  };

  const pendingTodoCount = briefing.todos.filter((t) => !t.done).length;

  return (
    <View testID="screen-assistant" style={styles.outer}>
      <View style={styles.column}>
        <UnifiedTopBar onPressSettings={() => navigation.navigate(SETTINGS_ROUTE_NAME)} />

        {/* 小獬每日主动推送卡（固定在聊天 ScrollView 上方，仅保留马上要做与今日待办，键盘弹起 240ms 平滑收成单行条） */}
        <View style={styles.briefingStickyWrap}>
          <View testID="proactive-briefing-card" style={styles.briefingCard}>
            <Pressable
              testID="proactive-toggle"
              accessibilityRole="button"
              accessibilityLabel="展开或收起每日推送"
              accessibilityState={{ expanded: briefingExpanded }}
              onPress={() => animateBriefing(!briefingExpanded, 240)}
              style={({ pressed }) => [styles.briefingHeader, pressed && styles.pressed]}
            >
              <View style={styles.briefingHeaderLeft}>
                <View style={styles.briefingDot} />
                <Text style={styles.briefingTitle}>今日推送</Text>
                {!briefingExpanded ? (
                  <Text numberOfLines={1} style={styles.briefingSummaryLine}>
                    {`${briefing.todayClassCount} 节课 · ${pendingTodoCount} 待办`}
                  </Text>
                ) : null}
              </View>
              <RotatingChevron expanded={briefingExpanded} size={15} />
            </Pressable>

            <Animated.View
              pointerEvents={briefingExpanded ? 'auto' : 'none'}
              style={{
                maxHeight: briefingAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 290],
                }),
                opacity: briefingAnim,
                overflow: 'hidden',
              }}
            >
              <ScrollView
                style={styles.briefingScrollLimit}
                contentContainerStyle={styles.briefingBody}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {briefing.upcoming.length > 0 ? (
                  <View style={styles.briefingSection}>
                    <Text style={styles.briefingSecLabel}>马上要做</Text>
                    {briefing.upcoming.map((item) => (
                      <ScalePressable
                        key={item.id}
                        accessibilityRole="button"
                        onPress={() => void handleSendText(item.prompt)}
                        style={styles.briefingRow}
                        contentStyle={styles.briefingRowInner}
                        scaleTo={0.98}
                      >
                        <View style={styles.briefingPill}>
                          <Text style={styles.briefingPillText}>{item.badge}</Text>
                        </View>
                        <View style={styles.briefingRowText}>
                          <Text numberOfLines={1} style={styles.briefingItemTitle}>
                            {item.title}
                          </Text>
                          <Text numberOfLines={1} style={styles.briefingItemMeta}>
                            {item.meta}
                          </Text>
                        </View>
                      </ScalePressable>
                    ))}
                  </View>
                ) : null}

                <View style={styles.briefingSection}>
                  <View style={styles.briefingTodoHeader}>
                    <Text style={styles.briefingSecLabel}>今日待办</Text>
                    <ScalePressable
                      testID="proactive-add-todo-toggle"
                      accessibilityRole="button"
                      accessibilityLabel="记一条待办"
                      hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
                      onPress={() => {
                        configureSmoothLayout();
                        setShowAddTodo((v) => !v);
                      }}
                      style={styles.addTodoBtn}
                    >
                      <Ionicons
                        name={showAddTodo ? 'close' : 'add'}
                        size={14}
                        color={colors.brandInk}
                      />
                      <Text style={styles.addTodoBtnText}>{showAddTodo ? '取消' : '记待办'}</Text>
                    </ScalePressable>
                  </View>

                  {showAddTodo ? (
                    <View style={styles.addTodoRow}>
                      <TextInput
                        testID="proactive-todo-input"
                        accessibilityLabel="输入待办事项"
                        value={newTodoText}
                        onChangeText={setNewTodoText}
                        placeholder="如：今晚8点交作业"
                        placeholderTextColor={colors.textMuted}
                        onSubmitEditing={() => void handleQuickAddTodo()}
                        style={styles.todoInput}
                      />
                      <ScalePressable
                        testID="proactive-todo-save"
                        accessibilityRole="button"
                        accessibilityLabel="保存待办"
                        onPress={() => void handleQuickAddTodo()}
                        style={styles.todoSaveBtn}
                      >
                        <Text style={styles.todoSaveText}>保存</Text>
                      </ScalePressable>
                    </View>
                  ) : null}

                  {briefing.todos.length === 0 ? (
                    <Text style={styles.briefingEmptyText}>暂无待办</Text>
                  ) : (
                    briefing.todos.slice(0, 5).map((todo) => (
                      <View key={todo.id} style={styles.todoItemRow}>
                        <Pressable
                          testID={`todo-toggle-${todo.id}`}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: todo.done }}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          onPress={() => void handleToggleTodo(todo.id)}
                          style={styles.todoCheckHit}
                        >
                          <Ionicons
                            name={todo.done ? 'checkmark-circle' : 'ellipse-outline'}
                            size={19}
                            color={todo.done ? colors.stateOk : colors.brandInk}
                          />
                          <Text
                            numberOfLines={1}
                            style={[styles.todoItemText, todo.done && styles.todoItemDone]}
                          >
                            {todo.dueText ? `${todo.title} · ${todo.dueText}` : todo.title}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="删除待办"
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          onPress={() => void handleDeleteTodo(todo.id)}
                          style={styles.todoDelBtn}
                        >
                          <Ionicons name="close-outline" size={16} color={colors.textMuted} />
                        </Pressable>
                      </View>
                    ))
                  )}
                </View>
              </ScrollView>
            </Animated.View>
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={false}
          overScrollMode="never"
          onLayout={(e) => {
            viewportHRef.current = e.nativeEvent.layout.height;
          }}
          onContentSizeChange={(_w, h) => {
            contentHRef.current = h;
          }}
        >
          {importNotice ? (
            <FadeSlideIn offsetY={-6} duration={180}>
              <Pressable
                testID="assistant-import-notice"
                accessibilityRole="button"
                accessibilityLabel="关闭导入提示"
                onPress={() => setImportNotice(null)}
                style={({ pressed }) => [
                  styles.importNoticeCard,
                  importNotice.isError && styles.importNoticeCardError,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  numberOfLines={2}
                  style={[
                    styles.importNoticeText,
                    importNotice.isError && styles.importNoticeTextError,
                  ]}
                >
                  {importNotice.text}
                </Text>
                <Text style={styles.importNoticeClose}>×</Text>
              </Pressable>
            </FadeSlideIn>
          ) : null}

          {clozeTip.length > 0 ? (
            <Text testID="study-cloze-tip" style={styles.clozeTip}>
              {clozeTip}
            </Text>
          ) : null}

          {quizCard ? (
            <View testID="study-quiz-card" style={styles.quizCard}>
              <View style={styles.quizHeaderRow}>
                <View style={styles.clozeBadge}>
                  <Text style={styles.clozeBadgeText}>
                    {quizCard.isMulti ? '多选题' : quizCard.mode === 'original' ? '原题' : '选择题'}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="关闭题目"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={() => {
                    setQuizCard(null);
                    setQuizResult(null);
                    setQuizStatus(null);
                    setQuizFeedback('');
                    setSelectedChoiceKeys([]);
                  }}
                >
                  <Ionicons name="close-outline" size={20} color={colors.textMuted} />
                </Pressable>
              </View>
              <Text testID="study-quiz-question" style={styles.quizQuestion}>
                {quizCard.stem}
              </Text>
              <View style={styles.choiceList}>
                {quizCard.options.map((opt, idx) => {
                  const isPicked = selectedChoiceKeys.includes(opt.key);
                  const isRight = quizCard.correctKeys.includes(opt.key);
                  const showResult = !!quizResult;
                  const optStyle = [
                    styles.choiceOption,
                    !showResult && isPicked && styles.choiceOptionSelected,
                    showResult && isRight && styles.choiceOptionRight,
                    showResult && isPicked && !isRight && styles.choiceOptionWrong,
                  ];
                  return (
                    <Pressable
                      key={opt.key}
                      testID={`study-quiz-option-${idx}`}
                      accessibilityRole="button"
                      disabled={showResult}
                      onPress={() => handleSelectChoiceOption(opt.key, opt.text)}
                      style={({ pressed }) => [
                        ...optStyle,
                        pressed && !showResult && styles.pressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.choiceKey,
                          !showResult && isPicked && styles.choiceKeySelected,
                          showResult && isRight && styles.choiceKeyRight,
                          showResult && isPicked && !isRight && styles.choiceKeyWrong,
                        ]}
                      >
                        {opt.key}
                      </Text>
                      <Text style={styles.choiceText}>{opt.text}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {quizCard.isMulti && !quizResult ? (
                <ScalePressable
                  testID="study-quiz-submit-multi"
                  accessibilityRole="button"
                  disabled={selectedChoiceKeys.length === 0}
                  onPress={handleSubmitMultiChoice}
                  style={[
                    styles.submitMultiBtn,
                    selectedChoiceKeys.length === 0 && styles.btnDisabled,
                  ]}
                >
                  <Text style={styles.submitMultiBtnText}>
                    {selectedChoiceKeys.length > 0
                      ? `提交答案（已选 ${selectedChoiceKeys.join('')}）`
                      : '请勾选多个选项后提交'}
                  </Text>
                </ScalePressable>
              ) : null}
              {quizResult ? (
                <View style={styles.quizFooter}>
                  <Text
                    testID="study-quiz-result"
                    style={[
                      styles.quizResult,
                      { color: quizStatus === 'correct' ? colors.stateOk : colors.brandSeal },
                    ]}
                  >
                    {quizFeedback}
                  </Text>
                  {quizCard.explanation ? (
                    <Text style={styles.quizExplanation}>{quizCard.explanation}</Text>
                  ) : null}
                  <ScalePressable
                    testID="study-quiz-next"
                    accessibilityRole="button"
                    accessibilityLabel="下一题"
                    onPress={() => handleNextQuiz()}
                    style={styles.secondaryButton}
                  >
                    <Text style={styles.secondaryButtonText}>下一题</Text>
                  </ScalePressable>
                </View>
              ) : null}
            </View>
          ) : null}

          {messages.length > 0 ? (
            <View style={styles.messageList}>
              {messages.map((msg, idx) =>
                msg.role === 'user' ? (
                  <FadeSlideIn key={msg.id} offsetY={6} duration={180}>
                    <View testID={`msg-${idx}`} style={[styles.bubble, styles.userBubble]}>
                      <Text style={styles.userBubbleText}>{msg.text}</Text>
                    </View>
                  </FadeSlideIn>
                ) : (
                  <FadeSlideIn key={msg.id} offsetY={6} duration={200}>
                    <View testID={`msg-${idx}`} style={styles.assistantReply}>
                      {msg.docCard ? (
                        <View testID={`doc-card-${msg.docCard.docId}`} style={styles.docChatCard}>
                          <View style={styles.docChatHeader}>
                            <Ionicons name="document-text-outline" size={20} color={colors.brandSeal} />
                            <View style={styles.docChatMetaWrap}>
                              <Text numberOfLines={1} style={styles.docChatTitle}>
                                {msg.docCard.title}
                              </Text>
                              <Text style={styles.docChatSub}>
                                {`${msg.docCard.pages} 页 · ${msg.docCard.knowledgeCount} 条考点`}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.docChatActions}>
                            <ScalePressable
                              testID="doc-card-read"
                              accessibilityRole="button"
                              onPress={() => handleOpenDocDetailFromChat(msg.docCard!)}
                              containerStyle={styles.docActionFlex}
                              style={styles.docActionBtn}
                            >
                              <Text style={styles.docActionText}>查看原文</Text>
                            </ScalePressable>
                            <ScalePressable
                              testID="doc-card-summarize"
                              accessibilityRole="button"
                              onPress={() => handleSummarizeDocCard(msg.docCard!)}
                              containerStyle={styles.docActionFlex}
                              style={styles.docActionBtn}
                            >
                              <Text style={styles.docActionText}>总结重点</Text>
                            </ScalePressable>
                            <ScalePressable
                              testID="doc-card-quiz"
                              accessibilityRole="button"
                              onPress={() => handleNextQuiz(msg.docCard!.docId)}
                              containerStyle={styles.docActionFlex}
                              style={styles.docActionPrimaryBtn}
                            >
                              <Text style={styles.docActionPrimaryText}>刷选择题</Text>
                            </ScalePressable>
                          </View>
                        </View>
                      ) : null}
                      {msg.card ? (
                        <AssistantCardView card={msg.card} fallbackText={msg.text} />
                      ) : null}
                      {msg.pending ? (
                        <TypingPulse
                          color={colors.brandInk}
                          label={msg.reasoning ? '小獬正在思考…' : undefined}
                        />
                      ) : msg.text ? (
                        !msg.card || msg.source === 'ai' ? (
                          <RedPenText
                            text={msg.text}
                            baseStyle={
                              msg.card ? styles.assistantReplyAfterCard : styles.assistantReplyText
                            }
                          />
                        ) : null
                      ) : null}
                    </View>
                  </FadeSlideIn>
                ),
              )}
            </View>
          ) : null}
        </ScrollView>

        <KeypadSafeInputBar
          value={draft}
          onChangeText={(text) => dispatch({ type: 'SET_DRAFT', tab: 'assistant', text })}
          isStreaming={isStreaming}
          onStop={handleStopStream}
          onSend={() => {
            void handleSendText(draft);
          }}
          onAttach={() => {
            void handleAttachFile();
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    backgroundColor: colors.bgSubtle,
  },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    backgroundColor: colors.bgPage,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 16,
  },
  importNoticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.card,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginBottom: 10,
    ...shadows.card,
  },
  importNoticeCardError: {
    backgroundColor: colors.brandInkSoft,
    borderColor: colors.brandSeal,
  },
  importNoticeText: {
    ...font.caption,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textSecondary,
    flex: 1,
  },
  importNoticeTextError: {
    color: colors.brandInkDeep,
  },
  importNoticeClose: {
    fontSize: 16,
    lineHeight: 18,
    color: colors.textMuted,
    paddingHorizontal: 2,
  },
  briefingCard: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.card,
    paddingHorizontal: 14,
    paddingVertical: 11,
    ...shadows.card,
  },
  briefingOuterAnimating: {
    overflow: 'hidden',
  },
  briefingOuterCollapsed: {
    display: 'none',
    height: 0,
    overflow: 'hidden',
  },
  briefingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 28,
    gap: 8,
  },
  briefingHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  briefingDot: {
    width: 6,
    height: 6,
    borderRadius: radius.dot,
    backgroundColor: colors.brandSeal,
  },
  briefingTitle: {
    fontFamily: serifFontFamily,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  unreadBadge: {
    backgroundColor: colors.brandInkSoft,
    borderRadius: radius.badge,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  unreadBadgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    color: colors.brandInk,
  },
  briefingSummaryLine: {
    fontSize: 12.5,
    color: colors.textMuted,
    marginLeft: 2,
    flexShrink: 1,
  },
  briefingBody: {
    marginTop: 10,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#ECEEE9',
    paddingTop: 10,
  },
  briefingSection: {
    gap: 7,
  },
  briefingSecLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  briefingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 9,
    backgroundColor: colors.bgPage,
    borderRadius: radius.control,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  briefingRowInner: {
    width: '100%',
    minWidth: 0,
    overflow: 'hidden',
    justifyContent: 'flex-start',
    gap: 9,
  },
  briefingPill: {
    backgroundColor: colors.brandInkSoft,
    borderRadius: radius.badge,
    paddingHorizontal: 7,
    paddingVertical: 3,
    flexShrink: 0,
  },
  briefingPillText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    color: colors.brandInk,
  },
  briefingRowText: {
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
    gap: 1,
  },
  briefingItemTitle: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  briefingItemMeta: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.textMuted,
  },
  briefingTodoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  addTodoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.brandInkSoft,
    borderRadius: radius.badge,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minHeight: 28,
  },
  addTodoBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.brandInk,
  },
  addTodoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  todoInput: {
    flex: 1,
    minHeight: 38,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.control,
    paddingHorizontal: 10,
    fontSize: 13.5,
    color: colors.textPrimary,
  },
  todoSaveBtn: {
    backgroundColor: colors.brandInk,
    borderRadius: radius.control,
    paddingHorizontal: 12,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todoSaveText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textInverse,
  },
  briefingEmptyText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textMuted,
  },
  todoItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingVertical: 2,
  },
  todoCheckHit: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 30,
  },
  todoItemText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.textPrimary,
  },
  todoItemDone: {
    textDecorationLine: 'line-through',
    color: colors.textMuted,
  },
  todoDelBtn: {
    padding: 4,
  },
  markReadText: {
    fontSize: 12,
    color: colors.brandInk,
    fontWeight: '600',
  },
  noticeQuickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 8,
    paddingVertical: 4,
  },
  noticeQuickRowInner: {
    width: '100%',
    minWidth: 0,
    overflow: 'hidden',
    justifyContent: 'flex-start',
    gap: 8,
  },
  msgDot: {
    width: 6,
    height: 6,
    borderRadius: radius.dot,
    backgroundColor: colors.brandSeal,
    flexShrink: 0,
  },
  msgDotRead: {
    backgroundColor: colors.borderHairline,
  },
  primaryButton: {
    backgroundColor: colors.brandInk,
    borderRadius: radius.control,
    paddingHorizontal: 14,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    ...font.button,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textInverse,
  },
  secondaryButton: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.brandInk,
    borderRadius: radius.control,
    paddingHorizontal: 14,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    ...font.button,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.brandInk,
  },
  pressed: {
    opacity: 0.82,
  },
  messageList: {
    marginTop: 14,
    gap: 12,
  },
  bubble: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    backgroundColor: colors.brandInk,
    ...radius.bubbleUser,
    ...shadows.card,
  },
  assistantReply: {
    alignSelf: 'stretch',
    paddingVertical: 2,
    gap: 8,
  },
  userBubbleText: {
    ...font.body,
    fontSize: 15,
    lineHeight: 22,
    color: colors.textInverse,
  },
  assistantReplyText: {
    ...font.body,
    fontSize: 15,
    lineHeight: 24,
    color: colors.textPrimary,
  },
  assistantReplyAfterCard: {
    ...font.body,
    fontSize: 14.5,
    lineHeight: 23,
    color: colors.textPrimary,
    marginTop: 2,
  },
  redPenNumber: {
    color: colors.brandSeal,
    fontWeight: '700',
  },
  boldText: {
    fontWeight: '700',
  },
  card: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.card,
    padding: 15,
    marginTop: 4,
    gap: 6,
    ...shadows.card,
  },
  cardTitle: {
    ...font.bodyStrong,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  cardBodyText: {
    ...font.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  cardMeta: {
    ...font.caption,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textMuted,
  },
  cardRowList: {
    gap: 6,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#ECEEE9',
    paddingTop: 6,
  },
  creditHeadline: {
    color: colors.textPrimary,
    paddingTop: 2,
  },
  creditBigNumber: {
    fontFamily: serifFontFamily,
    fontSize: 34,
    lineHeight: 44,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  progressTrack: {
    width: '100%',
    height: 4,
    backgroundColor: colors.bgSubtle,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
    backgroundColor: colors.brandSeal,
    borderRadius: 2,
  },
  creditGapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: 8,
  },
  creditGapSeal: {
    ...font.bodyStrong,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.brandSeal,
  },
  timetableRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  timetableTime: {
    ...font.caption,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.brandInk,
    minWidth: 74,
  },
  timetableCourse: {
    ...font.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textPrimary,
    flex: 1,
  },
  timetableRight: {
    ...font.caption,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textMuted,
    textAlign: 'right',
    maxWidth: '34%',
  },
  examRow: {
    gap: 2,
  },
  examTopLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  examCourse: {
    ...font.bodyStrong,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
    flex: 1,
  },
  examSubLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sealStrongText: {
    color: colors.brandSeal,
    fontWeight: '600',
  },
  roomList: {
    gap: 4,
  },
  roomName: {
    ...font.bodyStrong,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  noticeRow: {
    gap: 2,
  },
  kbRow: {
    gap: 4,
  },
  kbHeaderLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: 6,
  },
  kbDocTitle: {
    ...font.bodyStrong,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  kbArticleNo: {
    ...font.caption,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.brandSeal,
  },
  kbSnippet: {
    ...font.cite,
    fontSize: 13.5,
    lineHeight: 23,
    color: colors.textSecondary,
  },
  clozeTip: {
    ...font.caption,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textMuted,
    marginTop: space[2],
  },
  quizCard: {
    marginTop: space[3],
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.card,
    padding: 15,
    gap: space[3],
    ...shadows.card,
  },
  clozeBadge: {
    alignSelf: 'flex-start',
    borderWidth: 1.5,
    borderColor: colors.brandSeal,
    borderRadius: radius.badge,
    paddingHorizontal: space[2],
    paddingVertical: 2,
  },
  clozeBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.brandSeal,
  },
  quizQuestion: {
    ...font.body,
    fontSize: 16,
    lineHeight: 25,
    color: colors.textPrimary,
  },
  quizInput: {
    minHeight: 44,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.control,
    paddingHorizontal: space[3],
    fontSize: 15,
    color: colors.textPrimary,
  },
  quizBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[3],
  },
  quizResult: {
    ...font.bodyStrong,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
  },
  btnDisabled: {
    opacity: 0.55,
  },
  briefingStickyWrap: {
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 2,
    backgroundColor: colors.bgPage,
  },
  briefingScrollLimit: {
    maxHeight: 280,
  },
  noticeItemWrap: {
    gap: 6,
  },
  noticeDetailBox: {
    marginLeft: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.control,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    gap: 8,
  },
  noticeDetailSummary: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  noticeAskBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.control,
    backgroundColor: colors.brandInkSoft,
    borderWidth: 1,
    borderColor: colors.brandTintBorder,
  },
  noticeAskBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.brandSeal,
  },
  quizHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  choiceList: {
    gap: 8,
  },
  choiceOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: radius.control,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
  },
  choiceOptionSelected: {
    backgroundColor: colors.brandInkSoft,
    borderColor: colors.brandSeal,
  },
  choiceOptionRight: {
    backgroundColor: '#EDF7F1',
    borderColor: colors.stateOk,
  },
  choiceOptionWrong: {
    backgroundColor: colors.brandInkSoft,
    borderColor: colors.brandSeal,
  },
  choiceKey: {
    width: 22,
    height: 22,
    borderRadius: 11,
    textAlign: 'center',
    lineHeight: 22,
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    backgroundColor: '#E9EBE6',
    overflow: 'hidden',
  },
  choiceKeySelected: {
    color: colors.textInverse,
    backgroundColor: colors.brandSeal,
  },
  submitMultiBtn: {
    minHeight: 40,
    borderRadius: radius.control,
    backgroundColor: colors.brandSeal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitMultiBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textInverse,
  },
  choiceKeyRight: {
    color: colors.textInverse,
    backgroundColor: colors.stateOk,
  },
  choiceKeyWrong: {
    color: colors.textInverse,
    backgroundColor: colors.brandSeal,
  },
  choiceText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  quizFooter: {
    gap: 8,
    paddingTop: 2,
  },
  quizExplanation: {
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  docChatCard: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.card,
    padding: 14,
    gap: 10,
    ...shadows.card,
  },
  docChatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  docChatMetaWrap: {
    flex: 1,
    gap: 2,
  },
  docChatTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  docChatSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  docChatActions: {
    flexDirection: 'row',
    gap: 8,
  },
  docActionFlex: {
    flex: 1,
  },
  docActionBtn: {
    minHeight: 36,
    borderRadius: radius.control,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docActionText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  docActionPrimaryBtn: {
    minHeight: 36,
    borderRadius: radius.control,
    backgroundColor: colors.brandSeal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docActionPrimaryText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textInverse,
  },
});
