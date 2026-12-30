import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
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
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ScalePressable } from '../components/Motion';
import {
  getCampusDataVersion,
  getCreditSummary,
  getGradesList,
  getLatestSyncDiff,
  getStudentProfile,
  subscribeCampusData,
} from '../data/campusData';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { useHeaderTopPad } from '../navigation/useScreenSafeArea';
import { colors, fontFamilies, radius, space } from '../theme/tokens';

function SecTitle({ title, meta }: { title: string; meta?: string }) {
  return (
    <View style={styles.secHeader}>
      <View style={styles.secTitleLeft}>
        <View style={styles.secSquare} />
        <Text style={styles.secTitle}>{title}</Text>
      </View>
      {meta ? <Text style={styles.secMeta}>{meta}</Text> : null}
    </View>
  );
}

export function CreditDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [, setSyncTick] = useState(() => getCampusDataVersion());
  useEffect(() => subscribeCampusData(() => setSyncTick(getCampusDataVersion())), []);

  const credit = getCreditSummary();
  const profile = getStudentProfile();
  const allGrades = getGradesList();
  const latestDiff = getLatestSyncDiff();
  const headerTopPad = useHeaderTopPad(12);

  const terms = useMemo(() => {
    const unique = Array.from(new Set(allGrades.map((g) => g.term).filter(Boolean)));
    return unique.sort((a, b) => b.localeCompare(a));
  }, [allGrades]);

  const [selectedTerm, setSelectedTerm] = useState<string>(() => terms[0] ?? '');
  const [activeTab, setActiveTab] = useState<'overview' | 'grades'>('overview');
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const [paneWidth, setPaneWidth] = useState(0);
  const tabAnim = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<ScrollView>(null);
  const termChipsScrollRef = useRef<ScrollView>(null);
  const termPagerRef = useRef<ScrollView>(null);
  const termDraggingRef = useRef(false);
  const termChipXRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (terms.length > 0 && (!selectedTerm || !terms.includes(selectedTerm))) {
      setSelectedTerm(terms[0]);
    }
  }, [terms, selectedTerm]);

  const handleTabChange = (nextTab: 'overview' | 'grades') => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    Animated.timing(tabAnim, {
      toValue: nextTab === 'overview' ? 0 : 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  const scrollChipIntoView = (term: string) => {
    const chipX = termChipXRef.current[term];
    if (typeof chipX === 'number') {
      termChipsScrollRef.current?.scrollTo({ x: Math.max(0, chipX - 60), animated: true });
    }
  };

  const selectTerm = (nextTerm: string, scrollPager = true) => {
    if (!nextTerm) return;
    termDraggingRef.current = false;
    setSelectedTerm(nextTerm);
    scrollChipIntoView(nextTerm);
    if (scrollPager && paneWidth > 0) {
      const idx = terms.indexOf(nextTerm);
      if (idx >= 0) {
        termPagerRef.current?.scrollTo({ x: idx * paneWidth, animated: true });
      }
    }
  };

  const handleTermPagerEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!termDraggingRef.current) return;
    termDraggingRef.current = false;
    if (paneWidth <= 0 || terms.length === 0) return;
    const rawIdx = Math.round(e.nativeEvent.contentOffset.x / paneWidth);
    const clamped = Math.max(0, Math.min(terms.length - 1, rawIdx));
    const nextTerm = terms[clamped];
    if (nextTerm && nextTerm !== selectedTerm) {
      setSelectedTerm(nextTerm);
      scrollChipIntoView(nextTerm);
    }
  };

  const gradesByTerm = useMemo(() => {
    const map = new Map<string, typeof allGrades>();
    for (const t of terms) map.set(t, []);
    for (const g of allGrades) {
      const list = map.get(g.term);
      if (list) list.push(g);
    }
    return map;
  }, [allGrades, terms]);

  const visibleGrades = useMemo(
    () => (selectedTerm ? gradesByTerm.get(selectedTerm) ?? [] : allGrades),
    [allGrades, gradesByTerm, selectedTerm],
  );

  const indicatorTranslateX = tabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, tabBarWidth > 0 ? tabBarWidth / 2 : 0],
  });

  const contentTranslateX = tabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, paneWidth > 0 ? -paneWidth : 0],
  });

  const progressPct =
    credit.required > 0
      ? Math.min(100, Math.max(0, Math.round((credit.earned / credit.required) * 10000) / 100))
      : 0;

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('MainTabs', { screen: 'schedule' });
    }
  };

  return (
    <View testID="screen-credit-detail" style={styles.outer}>
      <View style={styles.column}>
        <View style={[styles.header, { paddingTop: headerTopPad }]}>
          <Pressable
            testID="credit-detail-back"
            accessibilityRole="button"
            accessibilityLabel="返回"
            onPress={handleBack}
            style={({ pressed }) => [styles.backBtn, pressed && styles.backBtnPressed]}
          >
            <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>成绩与学分</Text>
          <ScalePressable
            testID="credit-go-sync"
            accessibilityRole="button"
            accessibilityLabel="去同步教务"
            onPress={() => navigation.navigate('jwxt_login')}
            style={styles.syncLinkBtn}
          >
            <Text style={styles.syncLinkText}>去同步</Text>
          </ScalePressable>
        </View>

        <View
          style={styles.tabBar}
          accessibilityRole="tablist"
          onLayout={(e: LayoutChangeEvent) => setTabBarWidth(e.nativeEvent.layout.width)}
        >
          <Pressable
            testID="credit-tab-overview"
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'overview' }}
            onPress={() => handleTabChange('overview')}
            style={({ pressed }) => [styles.tabItem, pressed && styles.tabPressed]}
          >
            <Text style={[styles.tabText, activeTab === 'overview' && styles.tabTextActive]}>
              学分总览
            </Text>
          </Pressable>
          <Pressable
            testID="credit-tab-grades"
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'grades' }}
            onPress={() => handleTabChange('grades')}
            style={({ pressed }) => [styles.tabItem, pressed && styles.tabPressed]}
          >
            <Text style={[styles.tabText, activeTab === 'grades' && styles.tabTextActive]}>
              成绩明细
            </Text>
          </Pressable>
          {tabBarWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.tabSliderIndicator,
                {
                  width: tabBarWidth / 2,
                  transform: [{ translateX: indicatorTranslateX }],
                },
              ]}
            />
          ) : null}
        </View>

        <View
          style={styles.pagerViewport}
          onLayout={(e: LayoutChangeEvent) => setPaneWidth(e.nativeEvent.layout.width)}
        >
          <Animated.View
            style={[
              styles.pagerTrack,
              paneWidth > 0
                ? {
                    width: paneWidth * 2,
                    transform: [{ translateX: contentTranslateX }],
                  }
                : { width: '100%' },
            ]}
          >
            <ScrollView
              ref={scrollRef}
              style={paneWidth > 0 ? { width: paneWidth, flexShrink: 0, flexGrow: 0 } : styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {latestDiff?.gradeSummary ? (
                <View testID="credit-diff-banner" style={styles.diffBanner}>
                  <Ionicons name="notifications-outline" size={16} color={colors.brandSeal} />
                  <Text style={styles.diffBannerText}>{latestDiff.gradeSummary}</Text>
                </View>
              ) : null}

              <View style={styles.card}>
                <Text style={styles.profileText}>{profile.collegeMajorGradeText}</Text>
                <Text style={styles.creditValue}>
                  {credit.earned} / {credit.required} 学分
                </Text>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
                </View>
                <Text
                  style={[
                    styles.gapSummary,
                    credit.gapByModule === 0 && styles.gapSummaryDone,
                  ]}
                >
                  还差 {credit.gapByModule} 学分（按模块逐项缺口合计）
                </Text>
                <Text style={styles.netDiffNote}>
                  净差额 {credit.netDiff} 学分：总要求 {credit.required} − 已获得 {credit.earned}
                  ；超修模块多出的学分不能抵扣必修或其它模块缺口
                </Text>
                <Text style={styles.statMeta}>
                  官方 GPA {credit.officialGpa || '--'}
                </Text>
              </View>

              <View style={styles.section}>
                <SecTitle title="各模块学分明细" meta={`${credit.modules.length} 个模块`} />
                <View style={styles.moduleCard}>
                  {credit.modules.length === 0 ? (
                    <Text style={styles.emptyText}>暂无培养方案模块数据</Text>
                  ) : (
                    credit.modules.map((m, idx) => {
                      const hasGap = m.gap > 0;
                      const pct =
                        m.required > 0
                          ? Math.min(100, Math.max(0, Math.round((m.earned / m.required) * 100)))
                          : 100;
                      return (
                        <View
                          key={`${m.module}-${idx}`}
                          style={[
                            styles.moduleRowWrap,
                            idx < credit.modules.length - 1 && styles.rowDivider,
                          ]}
                        >
                          <View style={styles.moduleRowTop}>
                            <Text style={styles.moduleName}>{m.module}</Text>
                            <View style={styles.moduleRight}>
                              <Text style={styles.moduleProgress}>
                                已获得 {m.earned} / 要求 {m.required}
                              </Text>
                              <Text style={hasGap ? styles.moduleGap : styles.moduleDone}>
                                {hasGap ? `还差 ${m.gap} 学分` : '已达标'}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.moduleBarTrack}>
                            <View
                              style={[
                                styles.moduleBarFill,
                                hasGap ? styles.moduleBarFillGap : styles.moduleBarFillOk,
                                { width: `${pct}%` },
                              ]}
                            />
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>
              </View>
            </ScrollView>

            <View
              testID="credit-grades-section"
              style={
                paneWidth > 0
                  ? { width: paneWidth, flexShrink: 0, flexGrow: 0, height: '100%' }
                  : styles.scroll
              }
            >
              <View style={styles.gradesHeaderBlock}>
                <SecTitle
                  title="成绩明细"
                  meta={`${visibleGrades.length} 门${terms.length > 1 ? ' · 左右滑切学期' : ''}`}
                />
                {terms.length > 0 ? (
                  <ScrollView
                    ref={termChipsScrollRef}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.termChipsRow}
                  >
                    {terms.map((t) => {
                      const active = selectedTerm === t;
                      return (
                        <View
                          key={t}
                          onLayout={(e) => {
                            termChipXRef.current[t] = e.nativeEvent.layout.x;
                          }}
                        >
                          <ScalePressable
                            testID={`grades-term-${t}`}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => selectTerm(t, true)}
                            style={[styles.termChip, active && styles.termChipActive]}
                          >
                            <Text style={[styles.termChipText, active && styles.termChipTextActive]}>
                              {t}
                            </Text>
                          </ScalePressable>
                        </View>
                      );
                    })}
                  </ScrollView>
                ) : null}
              </View>

              {terms.length === 0 ? (
                <View style={styles.scrollContent}>
                  <View style={styles.moduleCard}>
                    <Text style={styles.emptyText}>暂无成绩记录</Text>
                  </View>
                </View>
              ) : (
                <ScrollView
                  ref={termPagerRef}
                  testID="grades-term-pager"
                  horizontal
                  pagingEnabled
                  nestedScrollEnabled
                  decelerationRate="fast"
                  showsHorizontalScrollIndicator={false}
                  onScrollBeginDrag={() => {
                    termDraggingRef.current = true;
                  }}
                  onMomentumScrollEnd={handleTermPagerEnd}
                  style={styles.scroll}
                >
                  {terms.map((termKey) => {
                    const list = gradesByTerm.get(termKey) ?? [];
                    return (
                      <ScrollView
                        key={termKey}
                        style={
                          paneWidth > 0
                            ? { width: paneWidth, flexShrink: 0, flexGrow: 0 }
                            : styles.scroll
                        }
                        contentContainerStyle={styles.termPageContent}
                        nestedScrollEnabled
                        keyboardShouldPersistTaps="handled"
                      >
                        <View style={styles.moduleCard}>
                          {list.length === 0 ? (
                            <Text style={styles.emptyText}>当前学期暂无成绩记录</Text>
                          ) : (
                            list.map((g, idx) => {
                              const numeric = Number(g.scoreText);
                              const isHigh = Number.isFinite(numeric) && numeric >= 90;
                              return (
                                <View
                                  key={g.id}
                                  style={[
                                    styles.gradeRow,
                                    idx < list.length - 1 && styles.rowDivider,
                                  ]}
                                >
                                  <View style={styles.gradeLeft}>
                                    <Text style={styles.gradeCourse}>{g.course}</Text>
                                    <Text style={styles.gradeMeta}>
                                      {[g.term, `${g.credits} 学分`, g.gpa ? `绩点 ${g.gpa}` : '']
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </Text>
                                  </View>
                                  <Text
                                    style={[
                                      styles.gradeScore,
                                      isHigh && styles.gradeScoreHigh,
                                      !g.passed && styles.gradeScoreFail,
                                    ]}
                                  >
                                    {g.scoreText}
                                  </Text>
                                </View>
                              );
                            })
                          )}
                        </View>
                      </ScrollView>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          </Animated.View>
        </View>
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
    maxWidth: 680,
    alignSelf: 'center',
    backgroundColor: colors.bgPage,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[3],
    paddingTop: 12,
    paddingBottom: space[3],
    backgroundColor: colors.bgSurface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderHairline,
    gap: space[2],
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnPressed: {
    backgroundColor: colors.bgSubtle,
  },
  headerTitle: {
    fontFamily: fontFamilies.serif,
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  scroll: {
    flex: 1,
  },
  pagerViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  pagerTrack: {
    flex: 1,
    flexDirection: 'row',
  },
  tabSliderIndicator: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    height: 2,
    backgroundColor: colors.brandSeal,
  },
  scrollContent: {
    paddingHorizontal: space[4],
    paddingTop: space[4],
    paddingBottom: 40,
  },
  gradesHeaderBlock: {
    paddingHorizontal: space[4],
    paddingTop: space[4],
    paddingBottom: space[2],
  },
  termPageContent: {
    paddingHorizontal: space[4],
    paddingTop: 2,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderHairline,
    borderRadius: radius.card,
    padding: space[4],
    marginBottom: space[4],
  },
  profileText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: space[1],
  },
  creditValue: {
    fontFamily: fontFamilies.serif,
    fontSize: 28,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: space[3],
  },
  progressTrack: {
    height: 2,
    width: '100%',
    backgroundColor: '#E9EBE6',
    marginBottom: space[3],
  },
  progressFill: {
    height: 2,
    backgroundColor: colors.brandSeal,
  },
  gapSummary: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.brandSeal,
    marginBottom: space[2],
  },
  gapSummaryDone: {
    color: colors.stateOk,
  },
  netDiffNote: {
    fontSize: 12,
    lineHeight: 19,
    color: colors.textSecondary,
    marginBottom: space[2],
  },
  statMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  section: {
    marginBottom: space[3],
  },
  secHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space[2],
  },
  secTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secSquare: {
    width: 6,
    height: 6,
    backgroundColor: colors.brandSeal,
  },
  secTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  secMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  moduleCard: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderHairline,
    borderRadius: radius.card,
    paddingHorizontal: space[4],
  },
  emptyText: {
    fontSize: 13,
    color: colors.textMuted,
    paddingVertical: space[4],
  },
  moduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space[3],
    gap: space[3],
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderHairline,
  },
  moduleName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    lineHeight: 20,
  },
  moduleRight: {
    alignItems: 'flex-end',
    flexShrink: 0,
    gap: 3,
  },
  moduleProgress: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  moduleGap: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.brandSeal,
  },
  moduleDone: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.stateOk,
  },
  footerHint: {
    fontSize: 12,
    lineHeight: 19,
    color: colors.textMuted,
    paddingHorizontal: space[1],
  },
  syncLinkBtn: {
    marginLeft: 'auto',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.control,
    backgroundColor: colors.brandInkSoft,
  },
  syncLinkText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.brandSeal,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.bgSurface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderHairline,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    marginBottom: -1,
  },
  tabItemActive: {
    borderBottomColor: colors.brandSeal,
  },
  tabPressed: {
    opacity: 0.7,
  },
  tabText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  tabTextActive: {
    fontWeight: '700',
    color: colors.brandSeal,
  },
  diffBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.brandInkSoft,
    borderWidth: 1,
    borderColor: colors.brandTintBorder,
    borderRadius: radius.card,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: space[3],
  },
  diffBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.brandSeal,
  },
  moduleRowWrap: {
    paddingVertical: space[3],
    gap: 8,
  },
  moduleRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  moduleBarTrack: {
    height: 4,
    width: '100%',
    backgroundColor: '#E9EBE6',
    borderRadius: 2,
    overflow: 'hidden',
  },
  moduleBarFill: {
    height: 4,
    borderRadius: 2,
  },
  moduleBarFillGap: {
    backgroundColor: colors.brandSeal,
  },
  moduleBarFillOk: {
    backgroundColor: colors.stateOk,
  },
  termChipsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: space[2],
    paddingVertical: 2,
  },
  termChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
  },
  termChipActive: {
    backgroundColor: colors.brandSeal,
    borderColor: colors.brandSeal,
  },
  termChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  termChipTextActive: {
    color: colors.textInverse,
  },
  gradeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space[3],
    gap: space[3],
  },
  gradeLeft: {
    flex: 1,
    gap: 3,
  },
  gradeCourse: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  gradeMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  gradeScore: {
    fontFamily: fontFamilies.serif,
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    flexShrink: 0,
  },
  gradeScoreHigh: {
    color: colors.brandSeal,
  },
  gradeScoreFail: {
    color: '#B42318',
  },
});
