import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  RotatingChevron,
  ScalePressable,
  SlidingSegmentControl,
} from '../components/Motion';
import { UnifiedTopBar } from '../components/UnifiedTopBar';
import { getPackTables } from '../data/campusData';
import { SETTINGS_ROUTE_NAME } from '../navigation/navConfig';
import { useLibrarySection } from '../navigation/swipeSectionContext';
import type { MainTabParamList, RootStackParamList } from '../navigation/RootNavigator';
import { cleanStudyLine } from '../study/fileParsers';
import { pickAndImportStudyFiles } from '../study/importFileFlow';
import { groupOfficialDocs, type OfficialCategory } from '../study/officialCategories';
import { tryDecodeOriginalChoice, type KnowledgeItem } from '../study/studyEngine';
import { getStudyStore } from '../study/studyRuntime';
import type { StudyDocSummary } from '../study/studyStore';
import { colors, font, layout, radius, shadows, space } from '../theme/tokens';

type LibraryNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'library'>,
  NativeStackNavigationProp<RootStackParamList>
>;

const SEGMENT_OPTIONS = [
  { value: 'public' as const, label: '制度通知', testID: 'library-section-public' },
  { value: 'study' as const, label: '学习资料', testID: 'library-section-study' },
] as const;

export function LibraryScreen() {
  const navigation = useNavigation<LibraryNavProp>();
  const { section, setSection } = useLibrarySection();

  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [servicesExpanded, setServicesExpanded] = useState(false);

  const [notice, setNotice] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parsingText, setParsingText] = useState('');
  const [studyDocs, setStudyDocs] = useState<StudyDocSummary[]>([]);
  const [expandedDocId, setExpandedDocId] = useState<number | null>(null);
  const [docItems, setDocItems] = useState<Record<number, KnowledgeItem[]>>({});
  const [pagerWidth, setPagerWidth] = useState(0);
  const pagerRef = useRef<ScrollView>(null);
  const userDraggingRef = useRef(false);
  const syncedSectionRef = useRef<string | null>(null);

  useEffect(() => {
    if (pagerWidth <= 0) return;
    if (syncedSectionRef.current === section) return;
    syncedSectionRef.current = section;
    const targetX = section === 'public' ? 0 : pagerWidth;
    pagerRef.current?.scrollTo({ x: targetX, animated: false });
  }, [section, pagerWidth]);

  const handleSegmentChange = (next: 'public' | 'study') => {
    userDraggingRef.current = false;
    syncedSectionRef.current = next;
    setSection(next);
    if (pagerWidth > 0) {
      pagerRef.current?.scrollTo({ x: next === 'public' ? 0 : pagerWidth, animated: true });
    }
  };

  const handlePagerMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!userDraggingRef.current) return;
    userDraggingRef.current = false;
    if (pagerWidth <= 0) return;
    const pageIdx = Math.round(e.nativeEvent.contentOffset.x / pagerWidth);
    const next = pageIdx >= 1 ? 'study' : 'public';
    syncedSectionRef.current = next;
    if (next !== section) setSection(next);
  };

  const official = useMemo(() => getPackTables().official, []);
  const kbDocs = official.documents;
  const kbServices = official.campus_services;
  const docGroups = useMemo(() => groupOfficialDocs(kbDocs), [kbDocs]);

  const refreshStudyDocs = useCallback(() => {
    try {
      setStudyDocs(getStudyStore().listDocs());
    } catch {
      // 忽略
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshStudyDocs();
    }, [refreshStudyDocs]),
  );

  const toggleStudyDoc = (docId: number) => {
    if (expandedDocId === docId) {
      setExpandedDocId(null);
      return;
    }
    setExpandedDocId(docId);
    try {
      const items = getStudyStore().listKnowledgeByDoc(docId);
      setDocItems((prev) => ({ ...prev, [docId]: items }));
    } catch {
      // 忽略
    }
  };

  const handleDeleteStudyDoc = (docId: number) => {
    try {
      getStudyStore().deleteDoc(docId);
      if (expandedDocId === docId) setExpandedDocId(null);
      refreshStudyDocs();
      setNotice('已删除该资料');
    } catch (e) {
      setNotice('删除失败：' + ((e as Error).message || '未知错误'));
    }
  };

  const handleStartQuizForDoc = (docId: number) => {
    navigation.navigate('assistant', { autoQuizDocId: docId, nonce: Date.now() });
  };

  const handleOpenDocDetail = (doc: StudyDocSummary) => {
    navigation.navigate('study_doc_detail', { docId: doc.id, title: doc.title });
  };

  const handleSummarizeDoc = (doc: StudyDocSummary) => {
    let items: KnowledgeItem[] = [];
    try {
      items = getStudyStore().listKnowledgeByDoc(doc.id);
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
      ? `请用简洁纯中文要点总结「${doc.title}」的重点，不要输出井号、星号等 Markdown 符号：\n${snippet}`
      : `请用简洁纯中文要点总结学习资料「${doc.title}」的重点，不要输出井号、星号等 Markdown 符号。`;
    navigation.navigate('assistant', { autoPrompt: prompt, nonce: Date.now() });
  };

  const toggleCategory = (category: OfficialCategory) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  };

  const handleOpenServiceUrl = (rawUrl?: string | null) => {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return;
    void Linking.openURL(rawUrl).catch(() => {
      // 忽略系统无法打开链接的情况
    });
  };

  const handlePickFile = async () => {
    if (parsing) return;
    setNotice('');
    setParsing(true);
    setParsingText('正在选择文件…');
    try {
      const batch = await pickAndImportStudyFiles((idx, total, name) => {
        setParsingText(total > 1 ? `正在解析 (${idx}/${total}) ${name}` : `正在解析 ${name}`);
      });
      if (batch.canceled) return;
      if (batch.succeeded.length > 0) {
        const totalK = batch.succeeded.reduce((acc, s) => acc + s.knowledgeCount, 0);
        const failTip = batch.failed.length > 0 ? `，${batch.failed.length} 份失败` : '';
        setNotice(
          batch.succeeded.length === 1
            ? `已解析「${batch.succeeded[0].fileName}」${batch.succeeded[0].pages} 页 · ${totalK} 条考点${failTip}`
            : `已导入 ${batch.succeeded.length} 份资料 · ${totalK} 条考点${failTip}`,
        );
        refreshStudyDocs();
      } else if (batch.failed.length > 0) {
        setNotice('解析失败：' + (batch.failed[0].error || '未能读取或解析所选文件'));
      }
    } catch (e) {
      setNotice('解析失败：' + ((e as Error).message || '未知错误'));
    } finally {
      setParsing(false);
      setParsingText('');
    }
  };

  return (
    <View testID="screen-library" style={styles.outer}>
      <View style={styles.column}>
        <UnifiedTopBar onPressSettings={() => navigation.navigate(SETTINGS_ROUTE_NAME)} />

        <View style={styles.segmentWrapper}>
          <SlidingSegmentControl
            options={SEGMENT_OPTIONS}
            value={section}
            onChange={(next) => handleSegmentChange(next)}
          />
        </View>

        <View
          style={styles.pagerViewport}
          onLayout={(e: LayoutChangeEvent) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - pagerWidth) > 0.5) setPagerWidth(w);
          }}
        >
          <ScrollView
            ref={pagerRef}
            testID="library-section-pager"
            horizontal
            pagingEnabled
            nestedScrollEnabled
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            onScrollBeginDrag={() => {
              userDraggingRef.current = true;
            }}
            onMomentumScrollEnd={handlePagerMomentumEnd}
            style={styles.scroll}
          >
            <ScrollView
              testID="library-public-scroll"
              style={pagerWidth > 0 ? { width: pagerWidth, flexShrink: 0, flexGrow: 0 } : styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              removeClippedSubviews={false}
              overScrollMode="never"
            >
            <View testID="library-section-services">
              <View style={styles.sectionHeaderRow}>
                <View style={styles.secTitleRow}>
                  <View style={styles.secDot} />
                  <Text style={styles.sectionHeaderText}>校园服务</Text>
                </View>
                <Text style={styles.sectionCount}>{`${kbServices.length} 个入口`}</Text>
              </View>

              <View style={styles.groupCard}>
                <Pressable
                  testID="kb-group-services"
                  accessibilityRole="button"
                  accessibilityLabel={`校园服务 · ${kbServices.length} 个`}
                  accessibilityState={{ expanded: servicesExpanded }}
                  onPress={() => setServicesExpanded((v) => !v)}
                  style={({ pressed }) => [
                    styles.groupHeader,
                    servicesExpanded && styles.rowDivider,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.groupHeaderLeft}>
                    <View style={styles.groupSealDot} />
                    <Text style={styles.groupTitle}>常用办事与官方入口</Text>
                  </View>
                  <View style={styles.groupHeaderRight}>
                    <Text style={styles.groupCount}>{`${kbServices.length} 个`}</Text>
                    <RotatingChevron expanded={servicesExpanded} />
                  </View>
                </Pressable>
                {servicesExpanded ? (
                  <View style={styles.groupBody}>
                    {kbServices.map((svc, idx) => (
                      <Pressable
                        key={String(svc.id)}
                        testID={`kb-service-${idx}`}
                        accessibilityRole={svc.entry_url ? 'link' : 'text'}
                        onPress={() => handleOpenServiceUrl(svc.entry_url)}
                        style={({ pressed }) => [
                          styles.kbRow,
                          idx < kbServices.length - 1 && styles.rowDivider,
                          pressed && svc.entry_url ? styles.pressed : undefined,
                        ]}
                      >
                        <View style={styles.kbRowTop}>
                          <Text style={[styles.kbRowTitle, styles.flex1]}>{svc.name}</Text>
                          {svc.category ? (
                            <Text style={styles.kbServiceCategory}>{svc.category}</Text>
                          ) : null}
                        </View>
                        {svc.description ? (
                          <Text style={styles.kbSnippet}>{svc.description}</Text>
                        ) : null}
                        {svc.entry_url ? (
                          <Text selectable style={styles.kbServiceUrl}>
                            {svc.entry_url}
                          </Text>
                        ) : null}
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            </View>

            <View testID="library-section-categories" style={styles.categoriesBlock}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.secTitleRow}>
                  <View style={styles.secDot} />
                  <Text style={styles.sectionHeaderText}>制度分类</Text>
                </View>
                <Text style={styles.sectionCount}>
                  {`${docGroups.length} 类 · 共 ${kbDocs.length} 篇`}
                </Text>
              </View>

              {docGroups.map((group) => {
                const isExpanded = Boolean(expandedCategories[group.category]);
                return (
                  <View key={group.category} style={styles.groupCard}>
                    <Pressable
                      testID={`kb-group-${group.category}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${group.category} · ${group.docs.length} 篇`}
                      accessibilityState={{ expanded: isExpanded }}
                      onPress={() => toggleCategory(group.category)}
                      style={({ pressed }) => [
                        styles.groupHeader,
                        isExpanded && styles.rowDivider,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View style={styles.groupHeaderLeft}>
                        <View style={styles.groupSealDot} />
                        <Text style={styles.groupTitle}>{group.category}</Text>
                      </View>
                      <View style={styles.groupHeaderRight}>
                        <Text style={styles.groupCount}>{`${group.docs.length} 篇`}</Text>
                        <RotatingChevron expanded={isExpanded} />
                      </View>
                    </Pressable>
                    {isExpanded ? (
                      <View style={styles.groupBody}>
                        {group.docs.map((doc, idx) => {
                          const meta = [doc.issuer, doc.published].filter(Boolean).join(' · ');
                          return (
                            <Pressable
                              key={String(doc.id)}
                              testID={`kb-doc-${doc.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={doc.title}
                              onPress={() =>
                                navigation.navigate('library_doc', {
                                  docId: String(doc.id),
                                  title: doc.title,
                                })
                              }
                              style={({ pressed }) => [
                                styles.kbRow,
                                idx < group.docs.length - 1 && styles.rowDivider,
                                pressed && styles.pressed,
                              ]}
                            >
                              <Text style={styles.kbRowTitle}>{doc.title}</Text>
                              {meta ? <Text style={styles.kbMeta}>{meta}</Text> : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
            </ScrollView>

            <ScrollView
              testID="library-study-scroll"
              style={pagerWidth > 0 ? { width: pagerWidth, flexShrink: 0, flexGrow: 0 } : styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              removeClippedSubviews={false}
              overScrollMode="never"
            >
              <View style={styles.compactCard}>
                <Text style={styles.sectionTitle}>导入学习资料</Text>
                <ScalePressable
                  testID="study-pick-file"
                  accessibilityRole="button"
                  accessibilityLabel="选择 PDF / PPT / Word 文件（支持多选）"
                  disabled={parsing}
                  onPress={() => {
                    void handlePickFile();
                  }}
                  style={[styles.primaryBtn, parsing && styles.disabledBtn]}
                >
                  <Text style={styles.primaryBtnText}>
                    {parsing ? parsingText || '正在解析…' : '选择文件（支持多选）'}
                  </Text>
                </ScalePressable>
              {notice.length > 0 ? (
                <Text
                  testID="study-import-notice"
                  numberOfLines={2}
                  ellipsizeMode="tail"
                  style={styles.notice}
                >
                  {notice}
                </Text>
              ) : null}
            </View>

            {studyDocs.length > 0 ? (
              <View testID="study-doc-list" style={styles.docListBlock}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.secTitleRow}>
                    <View style={styles.secDot} />
                    <Text style={styles.sectionHeaderText}>已导入资料</Text>
                  </View>
                  <Text style={styles.sectionCount}>{`${studyDocs.length} 份`}</Text>
                </View>

                {studyDocs.map((doc) => {
                  const isExpanded = expandedDocId === doc.id;
                  const items = docItems[doc.id] ?? [];
                  return (
                    <View
                      key={doc.id}
                      testID={`study-doc-card-${doc.id}`}
                      style={styles.studyDocCard}
                    >
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => toggleStudyDoc(doc.id)}
                        style={({ pressed }) => [styles.studyDocHeader, pressed && styles.pressed]}
                      >
                        <View style={styles.studyDocTitleWrap}>
                          <Text numberOfLines={1} style={styles.studyDocTitle}>
                            {doc.title}
                          </Text>
                          <Text style={styles.studyDocMeta}>
                            {`${doc.knowledgeCount} 条考点 · ${doc.charCount} 字`}
                          </Text>
                        </View>
                        <Pressable
                          testID={`study-doc-del-${doc.id}`}
                          accessibilityRole="button"
                          accessibilityLabel="删除资料"
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          onPress={() => handleDeleteStudyDoc(doc.id)}
                          style={styles.studyDelBtn}
                        >
                          <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                        </Pressable>
                        <RotatingChevron expanded={isExpanded} size={15} />
                      </Pressable>

                      <View style={styles.studyActionRow}>
                        <ScalePressable
                          testID={`study-doc-read-${doc.id}`}
                          accessibilityRole="button"
                          accessibilityLabel="查看原文"
                          onPress={() => handleOpenDocDetail(doc)}
                          containerStyle={styles.flex1}
                          style={styles.studyReadBtn}
                        >
                          <Text style={styles.studyReadBtnText}>查看原文</Text>
                        </ScalePressable>
                        <ScalePressable
                          testID={`study-doc-quiz-${doc.id}`}
                          accessibilityRole="button"
                          accessibilityLabel="刷选择题"
                          onPress={() => handleStartQuizForDoc(doc.id)}
                          containerStyle={styles.flex1}
                          style={styles.studyQuizBtn}
                        >
                          <Text style={styles.studyQuizBtnText}>刷选择题</Text>
                        </ScalePressable>
                        <ScalePressable
                          testID={`study-doc-sum-${doc.id}`}
                          accessibilityRole="button"
                          accessibilityLabel="AI 总结"
                          onPress={() => handleSummarizeDoc(doc)}
                          containerStyle={styles.flex1}
                          style={styles.studySumBtn}
                        >
                          <Text style={styles.studySumBtnText}>AI 总结</Text>
                        </ScalePressable>
                      </View>

                      {isExpanded && items.length > 0 ? (
                        <View style={styles.studyPreviewList}>
                          {items.slice(0, 6).map((item, idx) => {
                            const orig = tryDecodeOriginalChoice(item.body);
                            const previewTitle = orig
                              ? `${orig.isMulti ? '多选' : '原题'} ${idx + 1} · ${orig.stem}`
                              : cleanStudyLine(item.title) || item.title;
                            const previewBody = orig
                              ? orig.options.map((o) => `${o.key}.${o.text}`).join('  ')
                              : cleanStudyLine(item.body) || item.body;
                            return (
                              <View
                                key={item.id}
                                style={[
                                  styles.studyPreviewItem,
                                  idx > 0 && styles.previewDivider,
                                ]}
                              >
                                <Text numberOfLines={1} style={styles.studyPreviewTitle}>
                                  {previewTitle}
                                </Text>
                                <Text numberOfLines={2} style={styles.studyPreviewBody}>
                                  {previewBody}
                                </Text>
                              </View>
                            );
                          })}
                          {items.length > 6 ? (
                            <Text style={styles.studyMoreHint}>
                              {`还有 ${items.length - 6} 条，点上方「查看原文」或「刷选择题」`}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
            </ScrollView>
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1, backgroundColor: colors.bgSubtle },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    backgroundColor: colors.bgPage,
  },
  segmentWrapper: {
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 10,
  },
  scroll: { flex: 1, backgroundColor: colors.bgPage },
  pagerViewport: { flex: 1, overflow: 'hidden' },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 2,
    paddingBottom: 32,
  },
  categoriesBlock: {
    marginTop: 14,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 10,
  },
  secTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secDot: {
    width: 6,
    height: 6,
    borderRadius: radius.dot,
    backgroundColor: colors.brandSeal,
  },
  sectionHeaderText: {
    ...font.serifSection,
    color: colors.textPrimary,
  },
  sectionCount: {
    ...font.caption,
    color: colors.textSecondary,
  },
  groupCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    overflow: 'hidden',
    marginBottom: 10,
    ...shadows.card,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: space[2],
  },
  groupHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
  },
  groupSealDot: {
    width: 6,
    height: 6,
    borderRadius: radius.dot,
    backgroundColor: colors.brandSeal,
    flexShrink: 0,
  },
  groupTitle: {
    ...font.sectionTitle,
    fontSize: 15,
    color: colors.textPrimary,
    flexShrink: 1,
  },
  groupHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  groupCount: {
    ...font.caption,
    color: colors.textSecondary,
  },
  groupBody: {
    paddingHorizontal: 14,
    backgroundColor: colors.bgSurface,
  },
  compactCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    padding: 16,
    gap: 12,
    marginTop: 6,
    marginBottom: 12,
    ...shadows.card,
  },
  sectionTitle: {
    ...font.serifSection,
    color: colors.textPrimary,
  },
  primaryBtn: {
    backgroundColor: colors.brandInk,
    borderRadius: radius.control,
    minHeight: 46,
    paddingHorizontal: space[4],
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { ...font.button, fontSize: 14, color: colors.textInverse },
  disabledBtn: {
    opacity: 0.55,
  },
  docListBlock: {
    marginTop: 4,
    gap: 10,
  },
  studyDocCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    padding: 14,
    gap: 10,
    ...shadows.card,
  },
  studyDocHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  studyDocTitleWrap: {
    flex: 1,
    gap: 2,
  },
  studyDocTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  studyDocMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  studyDelBtn: {
    width: 30,
    height: 30,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  studyActionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  studyReadBtn: {
    minHeight: 38,
    borderRadius: radius.control,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studyReadBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  studyQuizBtn: {
    minHeight: 38,
    borderRadius: radius.control,
    backgroundColor: colors.brandSeal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  studyQuizBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textInverse,
  },
  studySumBtn: {
    minHeight: 38,
    borderRadius: radius.control,
    backgroundColor: colors.brandInkSoft,
    borderWidth: 1,
    borderColor: colors.brandTintBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  studySumBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.brandSeal,
  },
  studyPreviewList: {
    borderTopWidth: 1,
    borderTopColor: '#E9EBE6',
    paddingTop: 8,
    gap: 8,
  },
  studyPreviewItem: {
    gap: 2,
  },
  previewDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F0F1EE',
    paddingTop: 8,
  },
  studyPreviewTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  studyPreviewBody: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  studyMoreHint: {
    fontSize: 11.5,
    color: colors.textMuted,
    paddingTop: 2,
  },
  pressed: { opacity: 0.72 },
  notice: { ...font.caption, color: colors.brandSeal, lineHeight: 18 },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#ECEEE9',
  },
  flex1: { flex: 1, paddingRight: space[2] },
  kbRow: {
    minHeight: 46,
    justifyContent: 'center',
    paddingVertical: 12,
    gap: 3,
  },
  kbRowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space[2],
  },
  kbRowTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  kbMeta: {
    ...font.caption,
    color: colors.textSecondary,
  },
  kbSnippet: {
    ...font.caption,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  kbServiceCategory: {
    ...font.caption,
    color: colors.brandInk,
    fontWeight: '600',
    flexShrink: 0,
  },
  kbServiceUrl: {
    ...font.caption,
    color: colors.textMuted,
    lineHeight: 18,
  },
});
