import { SCHOOL_CONFIG } from '../config/schoolConfig';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ScalePressable } from '../components/Motion';
import {
  getAvailableEmptyRoomBuildings,
  getCampusDataVersion,
  getEmptyRoomImportStatus,
  getEmptyRoomSnapshotCounts,
  getEmptyRooms,
  getJwxtEmptyRoomsSyncError,
  subscribeCampusData,
} from '../data/campusData';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { useHeaderTopPad } from '../navigation/useScreenSafeArea';
import { colors, fontFamilies, radius, shadows, space } from '../theme/tokens';

const WEEKDAYS = [
  { value: 1, label: '周一' },
  { value: 2, label: '周二' },
  { value: 3, label: '周三' },
  { value: 4, label: '周四' },
  { value: 5, label: '周五' },
  { value: 6, label: '周六' },
  { value: 7, label: '周日' },
] as const;

const PERIOD_SLOTS = [
  { id: '1-2', label: '1-2节', start: 1, end: 2 },
  { id: '3-4', label: '3-4节', start: 3, end: 4 },
  { id: '5-6', label: '5-6节', start: 5, end: 6 },
  { id: '7-8', label: '7-8节', start: 7, end: 8 },
  { id: '9-10', label: '9-10节', start: 9, end: 10 },
  { id: 'all', label: '全天', start: 1, end: 12 },
] as const;

export function EmptyRoomsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const headerTopPad = useHeaderTopPad(12);
  const [, setSyncTick] = useState(() => getCampusDataVersion());
  const syncTick = getCampusDataVersion();
  useEffect(() => subscribeCampusData(() => setSyncTick(getCampusDataVersion())), []);

  const buildings = useMemo(() => {
    void syncTick;
    return getAvailableEmptyRoomBuildings();
  }, [syncTick]);
  const counts = useMemo(() => {
    void syncTick;
    return getEmptyRoomSnapshotCounts();
  }, [syncTick]);
  const defaultBuilding =
    buildings.find((b) => b.roomPrefix === '3')?.canonicalName ??
    buildings[0]?.canonicalName ??
    SCHOOL_CONFIG.defaultBuilding;

  const todayWeekday = useMemo(() => {
    const js = new Date().getDay();
    return js === 0 ? 7 : js;
  }, []);

  const [selectedBuilding, setSelectedBuilding] = useState(defaultBuilding);
  const [selectedWeekday, setSelectedWeekday] = useState(todayWeekday);
  const [selectedSlotId, setSelectedSlotId] = useState<(typeof PERIOD_SLOTS)[number]['id']>('1-2');

  useEffect(() => {
    if (
      buildings.length > 0 &&
      !buildings.some((b) => b.canonicalName === selectedBuilding)
    ) {
      setSelectedBuilding(buildings[0].canonicalName);
    }
  }, [buildings, selectedBuilding]);

  const slot = PERIOD_SLOTS.find((s) => s.id === selectedSlotId) ?? PERIOD_SLOTS[0];
  const importStatus = getEmptyRoomImportStatus();
  const syncError = getJwxtEmptyRoomsSyncError();
  const result = getEmptyRooms({
    building: selectedBuilding,
    weekday: selectedWeekday,
    periodStart: slot.start,
    periodEnd: slot.end,
  });

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('MainTabs', { screen: 'schedule' });
    }
  };

  return (
    <View testID="screen-empty-rooms" style={styles.outer}>
      <View style={styles.column}>
        <View style={[styles.header, { paddingTop: headerTopPad }]}>
          <ScalePressable
            testID="empty-rooms-back"
            accessibilityRole="button"
            accessibilityLabel="返回"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={handleBack}
            style={styles.backBtn}
            pressedStyle={styles.backBtnPressed}
          >
            <Ionicons name="chevron-back" size={22} color={colors.brandSeal} />
          </ScalePressable>
          <Text style={styles.headerTitle}>自习空教室</Text>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.filterCard}>
            <Text style={styles.filterLabel}>教学楼</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {buildings.map((b) => {
                const active = selectedBuilding === b.canonicalName;
                return (
                  <ScalePressable
                    key={b.roomPrefix}
                    testID={`empty-room-building-${b.roomPrefix}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSelectedBuilding(b.canonicalName)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {b.displayLabel}
                    </Text>
                  </ScalePressable>
                );
              })}
            </ScrollView>

            <Text style={styles.filterLabel}>星期</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {WEEKDAYS.map((w) => {
                const active = selectedWeekday === w.value;
                return (
                  <ScalePressable
                    key={w.value}
                    testID={`empty-room-day-${w.value}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSelectedWeekday(w.value)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {w.label}
                    </Text>
                  </ScalePressable>
                );
              })}
            </ScrollView>

            <Text style={styles.filterLabel}>节次</Text>
            <View style={styles.slotGrid}>
              {PERIOD_SLOTS.map((s) => {
                const active = selectedSlotId === s.id;
                return (
                  <ScalePressable
                    key={s.id}
                    testID={`empty-room-slot-${s.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSelectedSlotId(s.id)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {s.label}
                    </Text>
                  </ScalePressable>
                );
              })}
            </View>
          </View>

          <View testID="empty-rooms-result" style={styles.resultCard}>
            <View style={styles.resultHeader}>
              <Text style={styles.resultTitle}>
                {`${selectedBuilding} · ${WEEKDAYS[selectedWeekday - 1]?.label ?? ''} · ${slot.label}`}
              </Text>
              {importStatus.lastImportAt ? (
                <Text style={styles.syncStamp}>
                  {`${counts.buildingCount > 0 ? `${counts.buildingCount} 栋楼 · ` : ''}同步于 ${importStatus.lastImportAt.slice(5, 16).replace('T', ' ')}`}
                </Text>
              ) : null}
            </View>

            {result.ok && result.status === 'not_imported' ? (
              <View style={styles.emptyBox}>
                <Ionicons name="business-outline" size={24} color={colors.brandSeal} />
                <Text style={styles.emptyTitle}>暂未同步空教室</Text>
                <Text style={styles.emptySub}>
                  {syncError ? `上次同步：${syncError}` : '登录教务后自动同步今明空教室'}
                </Text>
                <ScalePressable
                  testID="empty-rooms-go-sync"
                  accessibilityRole="button"
                  accessibilityLabel="去登录同步"
                  onPress={() => navigation.navigate('jwxt_login')}
                  style={styles.syncBtn}
                >
                  <Text style={styles.syncBtnText}>去登录同步</Text>
                </ScalePressable>
              </View>
            ) : result.ok && result.rooms.length > 0 ? (
              <View style={styles.roomGrid}>
                {result.rooms.map((room) => (
                  <View key={room} style={styles.roomBadge}>
                    <Text style={styles.roomBadgeText}>{room}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.noneText}>当前筛选时段暂无空教室，可切换其他节次或教学楼看看。</Text>
            )}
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
    maxWidth: 680,
    alignSelf: 'center',
    backgroundColor: colors.bgPage,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[3],
    paddingBottom: space[3],
    backgroundColor: colors.bgSurface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderHairline,
    gap: space[2],
  },
  backBtn: {
    width: 40,
    height: 40,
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
  scrollContent: {
    paddingHorizontal: space[4],
    paddingTop: space[4],
    paddingBottom: 40,
    gap: space[3],
  },
  filterCard: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.card,
    padding: space[4],
    gap: 10,
    ...shadows.card,
  },
  filterLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 2,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  slotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
  },
  chipActive: {
    backgroundColor: colors.brandSeal,
    borderColor: colors.brandSeal,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.textInverse,
  },
  resultCard: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.card,
    padding: space[4],
    gap: 12,
    ...shadows.card,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  resultTitle: {
    flex: 1,
    fontFamily: fontFamilies.serif,
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  syncStamp: {
    fontSize: 11.5,
    color: colors.textMuted,
    flexShrink: 0,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  emptySub: {
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  syncBtn: {
    marginTop: 4,
    backgroundColor: colors.brandSeal,
    borderRadius: radius.control,
    paddingHorizontal: 20,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textInverse,
  },
  roomGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  roomBadge: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.control,
    backgroundColor: colors.brandInkSoft,
    borderWidth: 1,
    borderColor: colors.brandTintBorder,
  },
  roomBadgeText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.brandSeal,
  },
  noneText: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.textMuted,
  },
});
