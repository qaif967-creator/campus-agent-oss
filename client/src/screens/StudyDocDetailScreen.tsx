import { useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ScalePressable } from '../components/Motion';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { useHeaderTopPad } from '../navigation/useScreenSafeArea';
import { cleanStudyLine } from '../study/fileParsers';
import { tryDecodeOriginalChoice } from '../study/studyEngine';
import { getStudyStore } from '../study/studyRuntime';
import { colors, font, layout, radius, shadows, space } from '../theme/tokens';

const SERIF_FONT = Platform.select({
  web: '"Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif',
  ios: 'Songti SC',
  android: 'serif',
  default: 'serif',
});

const PAGE_SIZE = 25;

interface RawSection {
  heading?: string;
  body: string;
}

function splitOriginalSections(rawText: string): RawSection[] {
  const cleaned = (rawText || '').replace(/\r\n?/g, '\n').trim();
  if (!cleaned) return [];
  const blocks = cleaned.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const sections: RawSection[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    const headMatch = /^【([^】]+)】$/.exec(lines[0]);
    if (headMatch) {
      const rest = lines.slice(1).map((l) => cleanStudyLine(l) || l).join('\n');
      sections.push({ heading: headMatch[1], body: rest || '' });
    } else {
      sections.push({ body: lines.map((l) => cleanStudyLine(l) || l).join('\n') });
    }
  }
  return sections;
}

export function StudyDocDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'study_doc_detail'>>();
  const { docId, title: paramTitle } = route.params ?? { docId: 0 };
  const headerTopPad = useHeaderTopPad(12);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const detail = useMemo(() => {
    try {
      return getStudyStore().getDocDetail(docId);
    } catch {
      return null;
    }
  }, [docId]);

  const sections = useMemo(() => {
    if (!detail) return [];
    return splitOriginalSections(detail.rawText);
  }, [detail]);

  const visibleSections = sections.slice(0, visibleCount);
  const hasMore = sections.length > visibleCount;

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('MainTabs', { screen: 'library' });
    }
  };

  const handleStartQuiz = () => {
    if (!detail) return;
    navigation.navigate('MainTabs', {
      screen: 'assistant',
      params: { autoQuizDocId: detail.id, nonce: Date.now() },
    });
  };

  const handleSummarize = () => {
    if (!detail) return;
    let snippet = '';
    try {
      const items = getStudyStore().listKnowledgeByDoc(detail.id);
      snippet = items
        .slice(0, 8)
        .map((k, i) => {
          const orig = tryDecodeOriginalChoice(k.body);
          const body = orig ? orig.stem : k.body.slice(0, 90);
          return `${i + 1}. ${cleanStudyLine(k.title) || k.title}：${cleanStudyLine(body) || body}`;
        })
        .join('\n');
    } catch {
      snippet = detail.rawText.slice(0, 600);
    }
    const prompt = `请用简洁纯中文要点总结「${detail.title}」的核心内容，不要输出井号、星号等 Markdown 符号：\n${snippet}`;
    navigation.navigate('MainTabs', {
      screen: 'assistant',
      params: { autoPrompt: prompt, nonce: Date.now() },
    });
  };

  const displayTitle = detail?.title ?? paramTitle ?? '资料原文';
  const kindLabel = detail?.sourceType ? detail.sourceType.toUpperCase() : '';

  return (
    <View testID="screen-study-doc-detail" style={styles.outer}>
      <View style={styles.column}>
        <View style={[styles.header, { paddingTop: headerTopPad }]}>
          <ScalePressable
            testID="study-doc-detail-back"
            accessibilityRole="button"
            accessibilityLabel="返回"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={handleBack}
            style={styles.backBtn}
            pressedStyle={styles.pressed}
          >
            <Ionicons name="chevron-back" size={20} color={colors.brandInk} />
            <Text style={styles.backText}>返回</Text>
          </ScalePressable>
          <Text style={styles.headerTitle}>资料原文</Text>
          <View style={styles.headerRightSpacer} />
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <Text selectable style={styles.docTitle}>
              {displayTitle}
            </Text>
            {detail ? (
              <View style={styles.metaRow}>
                {kindLabel ? (
                  <View style={styles.kindBadge}>
                    <Text style={styles.kindBadgeText}>{kindLabel}</Text>
                  </View>
                ) : null}
                <Text style={styles.docMeta}>
                  {`${detail.knowledgeCount} 条考点 · ${detail.charCount} 字`}
                </Text>
              </View>
            ) : null}
            {detail ? (
              <View style={styles.actionRow}>
                <ScalePressable
                  testID="study-detail-quiz-btn"
                  accessibilityRole="button"
                  onPress={handleStartQuiz}
                  containerStyle={styles.flex1}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>刷选择题</Text>
                </ScalePressable>
                <ScalePressable
                  testID="study-detail-sum-btn"
                  accessibilityRole="button"
                  onPress={handleSummarize}
                  containerStyle={styles.flex1}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>AI 总结</Text>
                </ScalePressable>
              </View>
            ) : null}
          </View>

          <View style={styles.bodyCard}>
            {!detail || visibleSections.length === 0 ? (
              <Text style={styles.emptyText}>未找到该资料原文</Text>
            ) : (
              visibleSections.map((sec, idx) => (
                <View
                  key={idx}
                  style={[styles.sectionBlock, idx > 0 && styles.sectionDivider]}
                >
                  {sec.heading ? (
                    <Text style={styles.sectionHeading}>{sec.heading}</Text>
                  ) : null}
                  {sec.body ? (
                    <Text selectable style={styles.sectionBody}>
                      {sec.body}
                    </Text>
                  ) : null}
                </View>
              ))
            )}

            {hasMore ? (
              <ScalePressable
                testID="study-detail-load-more"
                accessibilityRole="button"
                onPress={() => setVisibleCount((c) => c + PAGE_SIZE)}
                style={styles.loadMoreBtn}
              >
                <Text style={styles.loadMoreText}>
                  {`加载更多原文（剩余 ${sections.length - visibleCount} 段）`}
                </Text>
              </ScalePressable>
            ) : null}
          </View>
        </ScrollView>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[3],
    paddingTop: 12,
    paddingBottom: space[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.borderHairline,
    backgroundColor: colors.bgSurface,
  },
  backBtn: {
    minWidth: 64,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: space[1],
  },
  backText: {
    ...font.button,
    color: colors.brandInk,
  },
  headerTitle: {
    ...font.sectionTitle,
    fontFamily: SERIF_FONT,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  headerRightSpacer: {
    minWidth: 64,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: space[4],
    paddingTop: space[3],
    paddingBottom: space[6],
    gap: space[3],
  },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    padding: space[4],
    gap: 10,
    ...shadows.card,
  },
  docTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 17,
    lineHeight: 25,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  kindBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.brandInkSoft,
  },
  kindBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.brandSeal,
  },
  docMeta: {
    fontSize: 12.5,
    color: colors.textMuted,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  flex1: {
    flex: 1,
  },
  primaryBtn: {
    minHeight: 38,
    borderRadius: radius.control,
    backgroundColor: colors.brandSeal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textInverse,
  },
  secondaryBtn: {
    minHeight: 38,
    borderRadius: radius.control,
    backgroundColor: colors.brandInkSoft,
    borderWidth: 1,
    borderColor: colors.brandTintBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.brandSeal,
  },
  bodyCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    padding: space[4],
    ...shadows.card,
  },
  sectionBlock: {
    paddingVertical: 10,
    gap: 6,
  },
  sectionDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderHairline,
  },
  sectionHeading: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.brandSeal,
  },
  sectionBody: {
    fontSize: 14.5,
    lineHeight: 23,
    color: colors.textPrimary,
  },
  emptyText: {
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: 16,
  },
  loadMoreBtn: {
    marginTop: 12,
    minHeight: 40,
    borderRadius: radius.control,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.brandInk,
  },
  pressed: {
    opacity: 0.72,
  },
});
