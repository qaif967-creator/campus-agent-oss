import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  createBottomTabNavigator,
  type BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import { useIsFocused, type NavigatorScreenParams } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AssistantScreen } from '../screens/AssistantScreen';
import { CreditDetailScreen } from '../screens/CreditDetailScreen';
import { DocDetailScreen } from '../screens/DocDetailScreen';
import { EmptyRoomsScreen } from '../screens/EmptyRoomsScreen';
import { JwxtLoginScreen } from '../screens/JwxtLoginScreen';
import { LibraryScreen } from '../screens/LibraryScreen';
import { NoticeDetailScreen } from '../screens/NoticeDetailScreen';
import { OfficialLinkScreen } from '../screens/PlaceholderScreens';
import { ScheduleScreen } from '../screens/ScheduleScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { StudyDocDetailScreen } from '../screens/StudyDocDetailScreen';
import { useAppSession } from '../state/AppSessionContext';
import { colors, layout, tabIcons } from '../theme/tokens';
import {
  BACK_BEHAVIOR,
  BOTTOM_TABS,
  INITIAL_ROUTE_NAME,
  UNMOUNT_ON_BLUR,
  type TabRouteName,
} from './navConfig';
import { LibrarySectionProvider } from './swipeSectionContext';
import { useScreenSafeArea } from './useScreenSafeArea';

export type MainTabParamList = {
  assistant: { autoQuizDocId?: number; autoPrompt?: string; nonce?: number } | undefined;
  schedule: undefined;
  library: undefined;
};

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  settings: undefined;
  credit_detail: undefined;
  empty_rooms: undefined;
  jwxt_login: undefined;
  official_link: undefined;
  library_doc: { docId?: string; title?: string; keyword?: string } | undefined;
  notice_detail: { noticeId: string };
  study_doc_detail: { docId: number; title?: string };
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

function AnimatedTabBar({ state, navigation }: BottomTabBarProps) {
  const session = useAppSession();
  const isMainTabsFocused = useIsFocused();
  const { bottomPad } = useScreenSafeArea();
  const [barWidth, setBarWidth] = useState(0);
  const indicatorX = useRef(new Animated.Value(0)).current;
  const indicatorInitializedRef = useRef(false);
  const scales = useRef(BOTTOM_TABS.map(() => new Animated.Value(1))).current;

  const shouldHide = session.state.keyboardVisible || !isMainTabsFocused;
  const tabCount = BOTTOM_TABS.length;
  const tabWidth = barWidth > 0 ? barWidth / tabCount : 0;
  const indicatorWidth = 32;

  useEffect(() => {
    if (tabWidth <= 0) return;
    const targetX = state.index * tabWidth + (tabWidth - indicatorWidth) / 2;
    if (!indicatorInitializedRef.current) {
      indicatorInitializedRef.current = true;
      indicatorX.setValue(targetX);
      return;
    }
    const anim = Animated.spring(indicatorX, {
      toValue: targetX,
      useNativeDriver: true,
      speed: 24,
      bounciness: 6,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [indicatorX, state.index, tabWidth, indicatorWidth]);

  // 隐藏时仅用 display: 'none' 收起，不卸载 TabBar，避免返回时 barWidth 归零引发指示器闪跳

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - barWidth) > 0.5) {
      setBarWidth(w);
    }
  };

  return (
    <View
      pointerEvents={shouldHide ? 'none' : 'auto'}
      accessibilityElementsHidden={shouldHide}
      importantForAccessibility={shouldHide ? 'no-hide-descendants' : 'auto'}
      onLayout={handleLayout}
      style={[
        styles.tabBar,
        {
          height: layout.tabBarHeight + bottomPad + 4,
          paddingBottom: bottomPad,
        },
        shouldHide && styles.tabBarHidden,
      ]}
    >
      {tabWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.tabActiveIndicator,
            {
              width: indicatorWidth,
              transform: [{ translateX: indicatorX }],
            },
          ]}
        />
      ) : null}

      {state.routes.map((route, idx) => {
        const meta = BOTTOM_TABS.find((t) => t.name === route.name) ?? BOTTOM_TABS[idx];
        const iconPair = tabIcons[meta.name];
        const isFocused = state.index === idx;
        const scaleAnim = scales[idx];
        const color = isFocused ? colors.brandInk : colors.tabInactive;

        const onPress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!event.defaultPrevented) {
            navigation.navigate(route.name as TabRouteName);
            session.dispatch({ type: 'SET_ACTIVE_TAB', tab: meta.name });
          }
        };

        const animateScale = (toValue: number) => {
          Animated.spring(scaleAnim, {
            toValue,
            useNativeDriver: true,
            speed: 48,
            bounciness: 6,
          }).start();
        };

        return (
          <Pressable
            key={route.key}
            testID={meta.testID}
            accessibilityRole="tab"
            accessibilityLabel={meta.label}
            accessibilityState={{ selected: isFocused }}
            aria-selected={isFocused}
            hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
            onPress={onPress}
            onPressIn={() => animateScale(0.9)}
            onPressOut={() => animateScale(1)}
            android_ripple={{ color: colors.brandInkSoft, borderless: false }}
            style={({ pressed }) => [
              styles.tabBarButtonBase,
              Platform.OS !== 'android' && pressed && styles.tabBarButtonPressed,
            ]}
          >
            <Animated.View
              style={[styles.tabBarButtonInner, { transform: [{ scale: scaleAnim }] }]}
            >
              <Ionicons
                name={isFocused ? iconPair.active : iconPair.inactive}
                size={22}
                color={color}
              />
              <Text style={[styles.tabBarLabel, { color }]}>{meta.label}</Text>
            </Animated.View>
          </Pressable>
        );
      })}
    </View>
  );
}

const TAB_SCREEN_COMPONENTS: Record<TabRouteName, () => JSX.Element> = {
  assistant: AssistantScreen,
  schedule: ScheduleScreen,
  library: LibraryScreen,
};

function MainTabNavigator() {
  return (
    <LibrarySectionProvider>
      <Tab.Navigator
        id={undefined}
        initialRouteName={INITIAL_ROUTE_NAME}
        backBehavior={BACK_BEHAVIOR}
        detachInactiveScreens={false}
        tabBar={(props) => <AnimatedTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          popToTopOnBlur: UNMOUNT_ON_BLUR,
          freezeOnBlur: false,
          animation: 'none',
        }}
      >
        {BOTTOM_TABS.map((tab) => (
          <Tab.Screen
            key={tab.name}
            name={tab.name}
            component={TAB_SCREEN_COMPONENTS[tab.name]}
            options={{
              title: tab.title,
              tabBarLabel: tab.label,
            }}
          />
        ))}
      </Tab.Navigator>
    </LibrarySectionProvider>
  );
}

export function RootNavigator() {
  const { dispatch } = useAppSession();

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      dispatch({ type: 'SET_KEYBOARD_VISIBLE', visible: true });
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      dispatch({ type: 'SET_KEYBOARD_VISIBLE', visible: false });
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [dispatch]);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }

    const win = globalThis as unknown as {
      visualViewport?: {
        height: number;
        addEventListener: (type: string, listener: () => void) => void;
        removeEventListener: (type: string, listener: () => void) => void;
      };
    };

    const vv = win.visualViewport;
    if (!vv) {
      return;
    }

    const initialHeight = vv.height;
    const onResize = () => {
      const shrink = initialHeight - vv.height;
      dispatch({ type: 'SET_KEYBOARD_VISIBLE', visible: shrink > 150 });
    };

    vv.addEventListener('resize', onResize);
    return () => {
      vv.removeEventListener('resize', onResize);
    };
  }, [dispatch]);

  return (
    <Stack.Navigator
      id={undefined}
      initialRouteName="MainTabs"
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        freezeOnBlur: false,
      }}
    >
      <Stack.Screen name="MainTabs" component={MainTabNavigator} />
      <Stack.Screen name="settings" component={SettingsScreen} />
      <Stack.Screen name="credit_detail" component={CreditDetailScreen} />
      <Stack.Screen name="empty_rooms" component={EmptyRoomsScreen} />
      <Stack.Screen name="jwxt_login" component={JwxtLoginScreen} />
      <Stack.Screen name="official_link" component={OfficialLinkScreen} />
      <Stack.Screen name="library_doc" component={DocDetailScreen} />
      <Stack.Screen name="notice_detail" component={NoticeDetailScreen} />
      <Stack.Screen name="study_doc_detail" component={StudyDocDetailScreen} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    position: 'relative',
    flexDirection: 'row',
    backgroundColor: colors.bgSurface,
    borderTopColor: '#E5E7E1',
    borderTopWidth: 1,
    paddingTop: 4,
  },
  tabBarButtonBase: {
    flex: 1,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  tabBarButtonInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tabBarLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
  },
  tabActiveIndicator: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.brandInk,
  },
  tabBarButtonPressed: {
    backgroundColor: colors.brandInkSoft,
  },
  tabBarHidden: {
    display: 'none',
    height: 0,
    overflow: 'hidden',
    elevation: 0,
    shadowOpacity: 0,
  },
});
