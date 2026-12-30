import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { ScalePressable } from '../components/Motion';
import { NO_KEY, PW_KEY } from '../data/passwordOptin';
import { JWXT_REMEMBER_OPTIN_KEY } from '../jwxt/webLoginScripts';
import {
  clearByoConfig,
  getBundledEnvGateway,
  getByoApiKey,
  getByoConfig,
  saveByoConfig,
  type ByoConfig,
} from '../net/byoGateway';
import { secureStoreAdapter } from '../net/secureStoreAdapter';
import { SETTINGS_TITLE } from '../navigation/navConfig';
import { useHeaderTopPad } from '../navigation/useScreenSafeArea';
import {
  loadPushPrefs,
  savePushPrefs,
  type PushPrefs,
} from '../notifications/dailyNotifier';
import { colors, font, layout, radius, shadows, space } from '../theme/tokens';

function AnimatedSwitch({
  testID,
  label,
  checked,
  onToggle,
}: {
  testID: string;
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const thumbX = useRef(new Animated.Value(checked ? 18 : 0)).current;

  useEffect(() => {
    Animated.spring(thumbX, {
      toValue: checked ? 18 : 0,
      useNativeDriver: true,
      speed: 28,
      bounciness: 6,
    }).start();
  }, [checked, thumbX]);

  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      aria-checked={checked}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      onPress={onToggle}
      style={({ pressed }) => [styles.switchHit, pressed && styles.pressed]}
    >
      <View style={[styles.switchTrack, checked && styles.switchTrackOn]}>
        <Animated.View
          style={[styles.switchThumb, { transform: [{ translateX: thumbX }] }]}
        />
      </View>
    </Pressable>
  );
}

export function SettingsScreen() {
  const navigation = useNavigation();
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [status, setStatus] = useState('');
  const [statusOk, setStatusOk] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  const [rememberOptin, setRememberOptin] = useState(true);
  const [hasSavedCreds, setHasSavedCreds] = useState(false);
  const [jwxtStatusText, setJwxtStatusText] = useState('教务状态：自动保存已开启（登录后记住本机密码）');
  const [jwxtBusy, setJwxtBusy] = useState(false);

  const [pushPrefs, setPushPrefs] = useState<PushPrefs>({
    enabled: true,
    morningHour: 8,
    morningMinute: 0,
    preClassEnabled: true,
    preClassMinutes: 15,
  });
  const headerTopPad = useHeaderTopPad(14);

  const refreshJwxtState = useCallback(async () => {
    const rawOptin = await secureStoreAdapter.getItemAsync(JWXT_REMEMBER_OPTIN_KEY);
    // v1.8.0 默认开启本机安全保存；仅明确置 '0' 时关闭
    const optin = rawOptin !== '0';
    const pw = await secureStoreAdapter.getItemAsync(PW_KEY);
    const no = await secureStoreAdapter.getItemAsync(NO_KEY);
    if (!optin && (pw !== null || no !== null)) {
      await secureStoreAdapter.deleteItemAsync(PW_KEY);
      await secureStoreAdapter.deleteItemAsync(NO_KEY);
    }
    setRememberOptin(optin);
    const saved = Boolean(optin && pw);
    setHasSavedCreds(saved);
    if (saved) {
      setJwxtStatusText('教务状态：已安全保存本机账密（掉线后自动无感重登）');
    } else if (optin) {
      setJwxtStatusText('教务状态：自动保存已开启（登录后记住本机密码）');
    } else {
      setJwxtStatusText('教务状态：已关闭自动保存（本机未留存密码）');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshJwxtState();
    }, [refreshJwxtState]),
  );

  const handleToggleRemember = async () => {
    if (jwxtBusy) return;
    setJwxtBusy(true);
    try {
      if (rememberOptin) {
        await secureStoreAdapter.deleteItemAsync(PW_KEY);
        await secureStoreAdapter.deleteItemAsync(NO_KEY);
        await secureStoreAdapter.setItemAsync(JWXT_REMEMBER_OPTIN_KEY, '0');
        setRememberOptin(false);
        setHasSavedCreds(false);
        setJwxtStatusText('教务状态：已关闭自动保存（本机未留存密码）');
      } else {
        await secureStoreAdapter.setItemAsync(JWXT_REMEMBER_OPTIN_KEY, '1');
        setRememberOptin(true);
        const pw = await secureStoreAdapter.getItemAsync(PW_KEY);
        setHasSavedCreds(Boolean(pw));
        setJwxtStatusText(
          pw
            ? '教务状态：已安全保存本机账密（掉线后自动无感重登）'
            : '教务状态：自动保存已开启（登录后记住本机密码）',
        );
      }
    } catch {
      setJwxtStatusText('教务状态：设置保存失败，请重试');
    } finally {
      setJwxtBusy(false);
    }
  };

  const handleClearJwxtCreds = async () => {
    await secureStoreAdapter.deleteItemAsync(PW_KEY);
    await secureStoreAdapter.deleteItemAsync(NO_KEY);
    setHasSavedCreds(false);
    setJwxtStatusText(
      rememberOptin
        ? '已清除已存教务凭证（下次登录后将重新保存）'
        : '已清除已存教务凭证',
    );
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const [cfg, key, prefs] = await Promise.all([
        getByoConfig(secureStoreAdapter),
        getByoApiKey(secureStoreAdapter),
        loadPushPrefs(secureStoreAdapter),
      ]);
      if (!active) return;
      setPushPrefs(prefs);
      if (cfg) {
        setBaseUrl(cfg.baseUrl);
        setModel(cfg.model);
        if (key) setApiKey(key);
        setStatus(`当前使用：自定义 API（${cfg.model}）`);
        setStatusOk(true);
      } else {
        const bundled = getBundledEnvGateway();
        if (bundled) {
          setBaseUrl(bundled.baseUrl);
          setApiKey(bundled.apiKey);
          setModel(bundled.model);
        }
        // v1.9.0：静默预填，不展示默认绿色「内置个人网关」说明文案
        setStatus('');
        setStatusOk(null);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleTogglePush = async () => {
    const next: PushPrefs = { ...pushPrefs, enabled: !pushPrefs.enabled };
    setPushPrefs(next);
    await savePushPrefs(secureStoreAdapter, next);
  };

  const handleTogglePreClass = async () => {
    const next: PushPrefs = { ...pushPrefs, preClassEnabled: !pushPrefs.preClassEnabled };
    setPushPrefs(next);
    await savePushPrefs(secureStoreAdapter, next);
  };

  const handleSave = async () => {
    const cleanBase = baseUrl.trim().replace(/\/+$/, '');
    const cleanKey = apiKey.trim();
    const cleanModel = model.trim();
    if (!/^https?:\/\//i.test(cleanBase)) {
      setStatusOk(false);
      setStatus('请填写以 http:// 或 https:// 开头的 API 地址');
      return;
    }
    if (!cleanKey) {
      setStatusOk(false);
      setStatus('请填写 API Key');
      return;
    }
    if (!cleanModel) {
      setStatusOk(false);
      setStatus('请填写模型名称');
      return;
    }
    setSaving(true);
    try {
      const cfg: ByoConfig = { baseUrl: cleanBase, model: cleanModel };
      const res = await saveByoConfig(secureStoreAdapter, cfg, cleanKey, fetch);
      if (res.ok) {
        setBaseUrl(cleanBase);
        setModel(cleanModel);
        const msText = res.latencyMs !== undefined ? ` · ${res.latencyMs}ms` : '';
        setStatus(`已保存并通过连接测试${msText}，当前使用：自定义 API（${cleanModel}）`);
        setStatusOk(true);
      } else {
        setStatus(
          res.errorMessage
            ? `连接测试失败（${res.errorMessage}），已保留原配置`
            : '连接测试失败，已保留原配置',
        );
        setStatusOk(false);
      }
    } catch (e) {
      setStatus('保存失败：' + (e as Error).message);
      setStatusOk(false);
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    try {
      await clearByoConfig(secureStoreAdapter);
      const bundled = getBundledEnvGateway();
      if (bundled) {
        setBaseUrl(bundled.baseUrl);
        setApiKey(bundled.apiKey);
        setModel(bundled.model);
      } else {
        setBaseUrl('');
        setApiKey('');
        setModel('');
      }
      setStatus('已清除自定义配置');
      setStatusOk(null);
    } catch (e) {
      setStatus('清除失败：' + (e as Error).message);
      setStatusOk(false);
    }
  };

  return (
    <View testID="screen-settings" style={styles.outer}>
      <View style={styles.column}>
        <View style={[styles.header, { paddingTop: headerTopPad }]}>
          <ScalePressable
            testID="settings-back"
            accessibilityRole="button"
            accessibilityLabel="返回"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={() => navigation.goBack()}
            style={styles.backButton}
            pressedStyle={styles.backPressed}
          >
            <Ionicons name="chevron-back" size={24} color={colors.brandInk} />
          </ScalePressable>
          <Text style={styles.pageTitle}>{SETTINGS_TITLE}</Text>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>教务登录与同步</Text>
            <Text style={styles.hintText}>
              登录后只读同步课表、考试与成绩；掉线时无验证码将自动无感重登，遇验证码立即交给你手动完成。数据只存本机。
            </Text>
            <Text testID="settings-jwxt-status" style={styles.jwxtStatusText}>
              {jwxtStatusText}
            </Text>
            <View style={styles.btnRow}>
              <ScalePressable
                testID="settings-jwxt-login-btn"
                accessibilityRole="button"
                accessibilityLabel="登录教务同步数据"
                onPress={() => navigation.navigate('jwxt_login' as never)}
                containerStyle={styles.btnFlex}
                style={styles.loginButton}
              >
                <Text numberOfLines={1} style={styles.loginButtonText}>
                  登录教务同步数据
                </Text>
              </ScalePressable>
              {hasSavedCreds ? (
                <ScalePressable
                  testID="settings-jwxt-clear-creds"
                  accessibilityRole="button"
                  accessibilityLabel="清除已存密码"
                  onPress={() => void handleClearJwxtCreds()}
                  containerStyle={styles.btnFlex}
                  style={styles.secondaryButton}
                >
                  <Text numberOfLines={1} style={styles.secondaryButtonText}>
                    清除凭证
                  </Text>
                </ScalePressable>
              ) : null}
            </View>
            <View style={styles.rememberRow}>
              <View style={styles.rememberTextWrap}>
                <Text style={styles.rememberLabel}>自动保存账号密码（无感登录）</Text>
                <Text style={styles.rememberHint}>
                  {rememberOptin
                    ? '已开启：仅加密保存于本机安全区，绝不上云；关闭将立即清空已存密码。'
                    : '已关闭：每次需手动输入学号密码，本机不保存凭证。'}
                </Text>
              </View>
              <AnimatedSwitch
                testID="settings-remember-password-switch"
                label="记住密码"
                checked={rememberOptin}
                onToggle={() => void handleToggleRemember()}
              />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>每日自动推送</Text>
            <View style={styles.rememberRowNoTop}>
              <View style={styles.rememberTextWrap}>
                <Text style={styles.rememberLabel}>早间简报与待办提醒</Text>
                <Text style={styles.rememberHint}>
                  {`每天 ${String(pushPrefs.morningHour).padStart(2, '0')}:${String(pushPrefs.morningMinute).padStart(2, '0')} 汇总今日课程、待办与新通知；对话说「提醒我…」也会到期通知。`}
                </Text>
              </View>
              <AnimatedSwitch
                testID="settings-push-switch"
                label="每日自动推送"
                checked={pushPrefs.enabled}
                onToggle={() => void handleTogglePush()}
              />
            </View>
            <View style={styles.rememberRow}>
              <View style={styles.rememberTextWrap}>
                <Text style={styles.rememberLabel}>课前 15 分钟提醒</Text>
                <Text style={styles.rememberHint}>
                  {pushPrefs.preClassEnabled
                    ? `已开启：按标准节次在每节课前 ${pushPrefs.preClassMinutes} 分钟本地提醒教室与课程。`
                    : '已关闭：不发送课前倒计时通知。'}
                </Text>
              </View>
              <AnimatedSwitch
                testID="settings-preclass-switch"
                label="课前15分钟提醒"
                checked={pushPrefs.preClassEnabled}
                onToggle={() => void handleTogglePreClass()}
              />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>自定义 API</Text>
            <Text style={styles.hintText}>
              填入 OpenAI 兼容接口，保存前自动测试连接；Key 只保存在本机安全区，不上传云端。
            </Text>
            <TextInput
              testID="settings-byo-base-url"
              accessibilityLabel="API 地址"
              value={baseUrl}
              onChangeText={setBaseUrl}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="API 地址，如 https://api.openai.com/v1"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
            />
            <TextInput
              testID="settings-byo-api-key"
              accessibilityLabel="API Key"
              value={apiKey}
              onChangeText={setApiKey}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder="API Key"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
            />
            <TextInput
              testID="settings-byo-model"
              accessibilityLabel="模型名称"
              value={model}
              onChangeText={setModel}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="模型名称，如 deepseek-v4.1-flash"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
            />
            <View style={styles.btnRow}>
              <ScalePressable
                testID="settings-byo-save"
                accessibilityRole="button"
                accessibilityLabel="保存并测试连接"
                disabled={saving}
                onPress={() => void handleSave()}
                containerStyle={styles.btnFlex}
                style={[styles.loginButton, saving && styles.pressed]}
              >
                <Text numberOfLines={1} style={styles.loginButtonText}>
                  {saving ? '正在测试连接…' : '保存并测试连接'}
                </Text>
              </ScalePressable>
              <ScalePressable
                testID="settings-byo-clear"
                accessibilityRole="button"
                accessibilityLabel="清除自定义 API"
                onPress={() => void handleClear()}
                containerStyle={styles.btnFlex}
                style={styles.secondaryButton}
              >
                <Text numberOfLines={1} style={styles.secondaryButtonText}>
                  清除
                </Text>
              </ScalePressable>
            </View>
            {status.length > 0 ? (
              <Text
                testID="settings-byo-status"
                style={[
                  styles.statusText,
                  statusOk === true ? styles.statusOk : statusOk === false ? styles.statusErr : null,
                ]}
              >
                {status}
              </Text>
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
    gap: space[2],
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7E1',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backPressed: {
    opacity: 0.6,
  },
  pageTitle: {
    fontFamily: font.pageTitle.fontFamily,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 40,
    gap: 18,
  },
  section: {
    gap: 10,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.card,
    padding: 16,
    ...shadows.card,
  },
  sectionTitle: {
    fontFamily: font.serifSection.fontFamily,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: 0.32,
    color: colors.textPrimary,
  },
  hintText: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.textMuted,
  },
  input: {
    minHeight: 44,
    backgroundColor: colors.bgPage,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.control,
    paddingHorizontal: 12,
    fontSize: 14,
    color: colors.textPrimary,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  btnFlex: {
    flex: 1,
  },
  loginButton: {
    backgroundColor: colors.brandInk,
    borderRadius: radius.control,
    paddingHorizontal: 14,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginButtonText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textInverse,
  },
  secondaryButton: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: '#E5E7E1',
    borderRadius: radius.control,
    paddingHorizontal: 14,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.brandInk,
  },
  statusText: {
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.textMuted,
  },
  statusOkText: {
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.stateOk,
  },
  jwxtStatusText: {
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.brandInk,
    fontWeight: '600',
  },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 10,
    marginTop: 2,
    borderTopWidth: 1,
    borderTopColor: '#ECEEE9',
  },
  rememberRowNoTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rememberTextWrap: {
    flex: 1,
    gap: 2,
  },
  rememberLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  rememberHint: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textMuted,
  },
  switchHit: {
    width: 52,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchTrack: {
    width: 44,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: '#DCDFD9',
    paddingHorizontal: 2,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: colors.brandInk,
    borderColor: colors.brandInk,
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.bgSurface,
    ...shadows.card,
  },
  statusOk: {
    color: colors.stateOk,
  },
  statusErr: {
    color: colors.brandSeal,
  },
  pressed: {
    opacity: 0.85,
  },
});
