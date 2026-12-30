/**
 * 教务内嵌登录 WebView 注入脚本与解析纯函数（T-028 / R-32、AC-32）。
 *
 * 安全边界：
 * - 填充脚本只写入 input 值并派发 input/change 事件，绝不触发登录按钮点击或表单提交。
 * - 凭证捕获脚本只在用户开启「记住密码」后注入登录页，读取账号/密码仅用于写入本机安全区。
 * - 只读抓取脚本只请求课表与考试安排查询接口（POST），不包含任何写操作。
 */
import { NJWXT_HOST } from './bridgeProtocol';

/** 课表只读查询接口（正方教务，gnmkdm=N253508 个人课表查询）。 */
export const READONLY_TIMETABLE_URL = '/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N253508';
/** 考试安排只读查询接口（正方教务，gnmkdm=N253508）。 */
export const READONLY_EXAM_URL = '/jwglxt/ksap/xsksap_cxXsksap.html?gnmkdm=N253508';
/** 个人成绩只读查询接口（正方教务，gnmkdm=N305005）。 */
export const READONLY_GRADES_URL = '/jwglxt/cjcx/cjcx_cxDgXscj.html?doType=query&gnmkdm=N305005';
/** 空教室只读查询接口（正方教务，gnmkdm=N2155）。 */
export const READONLY_EMPTY_ROOMS_INDEX_URL = '/jwglxt/cdjy/cdjy_cxKxcdIndex.html?gnmkdm=N2155';
export const READONLY_EMPTY_ROOMS_URL = '/jwglxt/cdjy/cdjy_cxKxcdlb.html?doType=query&gnmkdm=N2155';
/** 统一身份认证平台（CAS）真实教务 SSO 入口（取自西政教务登录页 #jtLoginUrl，统一使用 HTTPS）。 */
export const CAS_LOGIN_URL = 'https://njwxt.swupl.edu.cn/sso/zllogin';
export const JWXT_REMEMBER_OPTIN_KEY = 'campus_jwxt_remember_optin';
export const JWXT_SNAPSHOT_KEY = 'campus_jwxt_snapshot';
export const JWXT_EXAM_SNAPSHOT_KEY = 'campus_jwxt_exam_snapshot';
export const JWXT_GRADES_SNAPSHOT_KEY = 'campus_jwxt_grades_snapshot';
export const JWXT_EMPTY_ROOMS_SNAPSHOT_KEY = 'campus_jwxt_empty_rooms_snapshot';
export const JWXT_EMPTY_ROOMS_META_KEY = 'campus_jwxt_empty_rooms_meta';
export const JWXT_NOTICES_SNAPSHOT_KEY = 'campus_jwxt_notices_snapshot';
export const JWXT_SYNC_DIFF_KEY = 'campus_jwxt_sync_diff';

/** 若 URL 为校内 http://*.swupl.edu.cn 链接，自动升级为 https://，避免 Android 拦截明文 HTTP。 */
export function upgradeSwuplHttpsUrl(url: string): string {
  if (!url || !/^http:\/\//i.test(url)) return url;
  return isSwuplHost(url) ? url.replace(/^http:\/\//i, 'https://') : url;
}

/** 判断 URL 是否属于登录页或统一认证跳转页（回到此类页面时必须重置已登录状态）。 */
export function isLoginOrAuthUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();
  if (host === 'dc.swupl.edu.cn') return true;
  if (path.includes('login_slogin')) return true;
  if (path.includes('/sso/zllogin')) return true;
  if (path.includes('/cas/login')) return true;
  return false;
}

/** 同窗导航脚本：重写 window.open、剥离 target="_blank"，并把校内 http:// 链接升级为 https://。 */
export function buildSameWindowNavScript(): string {
  return `(function(){
  if(window.__campusSameWindowInstalled) return;
  window.__campusSameWindowInstalled = true;
  function upgradeSwupl(url){
    if(typeof url !== 'string') return url;
    if(!/^http:\\/\\//i.test(url)) return url;
    try {
      var u = new URL(url);
      var h = (u.hostname || '').toLowerCase();
      if(h === 'swupl.edu.cn' || h.endsWith('.swupl.edu.cn')){
        u.protocol = 'https:';
        return u.toString();
      }
    } catch(e) {}
    return url;
  }
  try {
    var origOpen = window.open;
    window.open = function(url){
      if(typeof url === 'string' && url.length > 0 && url !== 'about:blank'){
        window.location.href = upgradeSwupl(url);
        return window;
      }
      return origOpen ? origOpen.apply(window, arguments) : null;
    };
  } catch(e) {}
  document.addEventListener('click', function(ev){
    var target = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if(!target) return;
    var t = target.getAttribute('target');
    if(t === '_blank' || t === '_new'){
      target.removeAttribute('target');
    }
    var rawHref = target.getAttribute('href') || '';
    if(/^http:\\/\\//i.test(rawHref)){
      var upgraded = upgradeSwupl(rawHref);
      if(upgraded !== rawHref){
        target.setAttribute('href', upgraded);
      }
    }
  }, true);
})();
true;`;
}

/** 把字符串安全嵌入注入脚本（转义引号/换行/反斜杠及 HTML 敏感字符）。 */
export function toScriptStringLiteral(value: string): string {
  return JSON.stringify(String(value))
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function urlHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function isSwuplHost(url: string): boolean {
  const host = urlHostname(url);
  return host === 'swupl.edu.cn' || host.endsWith('.swupl.edu.cn');
}

/**
 * 判断是否已登录成功：必须是 njwxt 教务域，且已进入 /jwglxt 业务页/首页，
 * 仍在 login_slogin.html 或处于 CAS 域（dc.swupl.edu.cn）都不算成功。
 */
export function detectLoginSuccess(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  if (parsed.hostname.toLowerCase() !== NJWXT_HOST) return false;
  const path = parsed.pathname.toLowerCase();
  if (!path.includes('/jwglxt')) return false;
  if (path.includes('login_slogin')) return false;
  return path === '/jwglxt' || path === '/jwglxt/' || path.startsWith('/jwglxt/');
}

/**
 * 生成填充学号/密码的注入脚本：原生 value setter + input/change 事件，
 * 仅填入可见输入框，不触发任何提交或按钮点击动作。
 */
export function buildFillCredentialsScript(studentNo: string, password: string): string {
  const noLiteral = toScriptStringLiteral(studentNo);
  const pwLiteral = toScriptStringLiteral(password);
  return `(function(){
  var studentNo = ${noLiteral};
  var password = ${pwLiteral};
  function isVisible(el){
    if(!el) return false;
    var style = window.getComputedStyle(el);
    if(style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) return false;
    var rect = el.getBoundingClientRect();
    if(rect.width <= 0 || rect.height <= 0) return false;
    if(el.disabled || el.readOnly) return false;
    return true;
  }
  function setNativeValue(el, value){
    var desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if(desc && desc.set){ desc.set.call(el, value); } else { el.value = value; }
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch(e) {}
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch(e) {}
  }
  var passwordEl = null;
  var pwList = document.querySelectorAll('input[type="password"]');
  for(var i = 0; i < pwList.length; i++){
    if(isVisible(pwList[i])){ passwordEl = pwList[i]; break; }
  }
  if(!passwordEl && pwList.length > 0){ passwordEl = pwList[pwList.length - 1]; }
  var accountEl = null;
  var preferred = ['#userName','#username','input[name="username"]','input[name="userName"]','input[name="studentno"]','input[name="studentNo"]','#studentno','#studentNo','input[name="account"]','#account'];
  for(var k = 0; k < preferred.length && !accountEl; k++){
    var candidates = document.querySelectorAll(preferred[k]);
    for(var j = 0; j < candidates.length; j++){
      var c = candidates[j];
      if(c.type !== 'password' && isVisible(c)){ accountEl = c; break; }
    }
  }
  if(!accountEl){
    var texts = document.querySelectorAll('input[type="text"], input[type="tel"], input[type="number"], input:not([type])');
    for(var t = 0; t < texts.length; t++){
      if(isVisible(texts[t]) && texts[t].type !== 'password'){ accountEl = texts[t]; break; }
    }
  }
  if(accountEl && studentNo.length > 0){ setNativeValue(accountEl, studentNo); }
  if(passwordEl && password.length > 0){ setNativeValue(passwordEl, password); }
  window.__campusFillResult = { filledAccount: !!accountEl, filledPassword: !!passwordEl };
  return window.__campusFillResult;
})();
true;`;
}

/**
 * 生成凭证捕获脚本（仅当用户开启「记住密码」时注入登录页）：
 * 监听表单提交与登录按钮点击，在提交动作发生前把账号/密码 postMessage 给 RN 本机保存。
 */
export function buildCredentialCaptureScript(): string {
  return `(function(){
  if(window.__campusCredentialCaptureInstalled) return;
  window.__campusCredentialCaptureInstalled = true;
  var lastSent = '';
  function isVisible(el){
    if(!el) return false;
    var style = window.getComputedStyle(el);
    if(style.display === 'none' || style.visibility === 'hidden') return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function readCredentials(){
    var pwdEl = null;
    var pwList = document.querySelectorAll('input[type="password"]');
    for(var i = 0; i < pwList.length; i++){
      if(isVisible(pwList[i])){ pwdEl = pwList[i]; break; }
    }
    if(!pwdEl && pwList.length > 0){ pwdEl = pwList[pwList.length - 1]; }
    var accEl = null;
    var preferred = ['#userName','#username','input[name="username"]','input[name="userName"]','input[name="studentno"]','input[name="studentNo"]','#studentno','#studentNo','input[name="account"]','#account'];
    for(var k = 0; k < preferred.length && !accEl; k++){
      var list = document.querySelectorAll(preferred[k]);
      for(var j = 0; j < list.length; j++){
        if(list[j].type !== 'password' && isVisible(list[j])){ accEl = list[j]; break; }
      }
    }
    if(!accEl){
      var texts = document.querySelectorAll('input[type="text"], input[type="tel"], input[type="number"], input:not([type])');
      for(var t = 0; t < texts.length; t++){
        if(isVisible(texts[t])){ accEl = texts[t]; break; }
      }
    }
    var studentNo = accEl && typeof accEl.value === 'string' ? accEl.value.trim() : '';
    var password = pwdEl && typeof pwdEl.value === 'string' ? pwdEl.value : '';
    return { studentNo: studentNo, password: password };
  }
  function sendCredentials(){
    try {
      var cred = readCredentials();
      if(!cred.studentNo || !cred.password) return;
      var key = cred.studentNo + '\\n' + cred.password;
      if(key === lastSent) return;
      lastSent = key;
      if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_credentials', studentNo: cred.studentNo, password: cred.password }));
      }
    } catch(e) {}
  }
  function isLoginTrigger(target){
    if(!target || !target.closest) return false;
    var btn = target.closest('button, input[type="submit"], input[type="button"], a, [role="button"], .btn, .btn-login, #dl, #login');
    if(!btn) return false;
    if(btn.id === 'dl' || btn.id === 'login') return true;
    if(btn.tagName === 'BUTTON' || (btn.tagName === 'INPUT' && btn.type === 'submit')) return true;
    var text = (btn.textContent || btn.value || '').trim();
    return /登录|登 录|login/i.test(text);
  }
  document.addEventListener('submit', function(){ sendCredentials(); }, true);
  document.addEventListener('click', function(ev){
    if(isLoginTrigger(ev.target)){ sendCredentials(); }
  }, true);
})();
true;`;
}

export interface JwxtCourse {
  name: string;
  teacher: string;
  room: string;
  weeks: string;
  weekday: string;
  sections: string;
  campus: string;
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

/** 解析正方教务课表接口 JSON（kbList 数组），字段容错，解析失败返回 []。 */
export function parseKbResponse(jsonText: string): JwxtCourse[] {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') return [];
    const list = (parsed as { kbList?: unknown }).kbList;
    if (!Array.isArray(list)) return [];
    const courses: JwxtCourse[] = [];
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const name = asText(item.kcmc);
      if (!name) continue;
      courses.push({
        name,
        teacher: asText(item.xm) || asText(item.xmcdm),
        room: asText(item.cdmc),
        weeks: asText(item.zcd),
        weekday: asText(item.xqjmc) || asText(item.xqj) || asText(item.xq),
        sections: asText(item.jcs) || asText(item.jc),
        campus: asText(item.xqmc),
      });
    }
    return courses;
  } catch {
    return [];
  }
}

export interface JwxtGrade {
  course: string;
  grade: string;
  credit: string;
  gpa: string;
  term: string;
}

/** 解析正方成绩接口 JSON（items 数组），字段容错，解析失败返回 []。 */
function normalizeAcademicYear(raw: string): string {
  const cleaned = raw.trim().replace(/学年$/, '').trim();
  if (!cleaned) return '';
  const rangeMatch = cleaned.match(/^(\d{4})\s*[-–—~/]\s*(\d{4})$/);
  if (rangeMatch) {
    return `${rangeMatch[1]}-${rangeMatch[2]}`;
  }
  const singleMatch = cleaned.match(/^(\d{4})$/);
  if (singleMatch) {
    const startYear = Number(singleMatch[1]);
    return `${startYear}-${startYear + 1}`;
  }
  return '';
}

function normalizeSemesterNumber(raw: string, isZhengfangCode: boolean): string {
  const v = raw.trim();
  if (!v) return '';
  if (isZhengfangCode) {
    if (v === '3') return '1';
    if (v === '12') return '2';
    if (v === '16') return '3';
    return '';
  }
  if (/^(?:0?1|一|第?[1一]学期|秋季?(?:学期)?)$/.test(v)) return '1';
  if (/^(?:0?2|二|第?[2二]学期|春季?(?:学期)?)$/.test(v)) return '2';
  if (/^(?:0?3|三|第?[3三]学期|夏季?(?:学期)?|短学期|小学期)$/.test(v)) return '3';
  return '';
}

function isUsableGradeTerm(term: string | undefined): term is string {
  const trimmed = (term ?? '').trim();
  return trimmed.length > 0 && trimmed !== '未知学期';
}

function resolveGradeTerm(item: Record<string, unknown>): string {
  const directCandidates = [
    asText(item.zxjxjhh),
    asText(item.term),
    asText(item.xnxqh),
    asText(item.xnxq),
    asText(item.xnxqmc),
    asText(item.xnxqdm),
    asText(item.xnq),
  ];
  for (const candidate of directCandidates) {
    if (isUsableGradeTerm(candidate)) return candidate.trim();
  }

  const yearRaw =
    asText(item.xnmmc) ||
    asText(item.xnmc) ||
    asText(item.xn) ||
    asText(item.xnm);
  const year = normalizeAcademicYear(yearRaw);
  if (!year) return '';

  const sem =
    normalizeSemesterNumber(asText(item.xqmmc), false) ||
    normalizeSemesterNumber(asText(item.xqmc), false) ||
    normalizeSemesterNumber(asText(item.xq), false) ||
    normalizeSemesterNumber(asText(item.xqm), true);
  return sem ? `${year}-${sem}` : '';
}

function normalizeCourseKey(course: string): string {
  return course.trim().replace(/\s+/g, ' ').toLowerCase();
}

export interface GradeTermBackfillResult {
  grades: JwxtGrade[];
  preservedCount: number;
  unresolvedCount: number;
}

export function backfillMissingGradeTerms(
  nextGrades: readonly JwxtGrade[],
  prevGrades: ReadonlyArray<{ course: string; grade?: string; term?: string }>,
): GradeTermBackfillResult {
  const byCourseGrade = new Map<string, string>();
  const byCourse = new Map<string, string>();

  for (const prev of prevGrades) {
    const courseKey = normalizeCourseKey(prev.course || '');
    if (!courseKey || !isUsableGradeTerm(prev.term)) continue;
    const term = prev.term.trim();
    if (!byCourse.has(courseKey)) {
      byCourse.set(courseKey, term);
    }
    const gradeKey = (prev.grade ?? '').trim();
    if (gradeKey) {
      const compositeKey = `${courseKey}\u0000${gradeKey}`;
      if (!byCourseGrade.has(compositeKey)) {
        byCourseGrade.set(compositeKey, term);
      }
    }
  }

  let preservedCount = 0;
  let unresolvedCount = 0;

  const grades = nextGrades.map((item) => {
    if (isUsableGradeTerm(item.term)) {
      return { ...item, term: item.term.trim() };
    }
    const courseKey = normalizeCourseKey(item.course || '');
    const gradeKey = (item.grade ?? '').trim();
    const matchedTerm =
      (gradeKey ? byCourseGrade.get(`${courseKey}\u0000${gradeKey}`) : undefined) ??
      byCourse.get(courseKey);
    if (matchedTerm) {
      preservedCount += 1;
      return { ...item, term: matchedTerm };
    }
    unresolvedCount += 1;
    return { ...item, term: '' };
  });

  return { grades, preservedCount, unresolvedCount };
}

export function parseGradesResponse(jsonText: string): JwxtGrade[] {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') return [];
    const list = (parsed as { items?: unknown }).items;
    if (!Array.isArray(list)) return [];
    const grades: JwxtGrade[] = [];
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const course = asText(item.kcmc) || asText(item.courseName);
      if (!course) continue;
      grades.push({
        course,
        grade: asText(item.cj) || asText(item.grade),
        credit: asText(item.xf) || asText(item.credit),
        gpa: asText(item.jd) || asText(item.gpa),
        term: resolveGradeTerm(item),
      });
    }
    return grades;
  } catch {
    return [];
  }
}

export interface JwxtEmptyRoomRaw {
  roomNo: string;
  campus: string;
  building: string;
}

/** 解析正方空教室查询 JSON（items 数组），绝不虚构房号，失败返回 []。 */
export function parseEmptyRoomsResponse(jsonText: string): JwxtEmptyRoomRaw[] {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') return [];
    const list = (parsed as { items?: unknown }).items;
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    const rooms: JwxtEmptyRoomRaw[] = [];
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const roomNo = asText(item.cdmc) || asText(item.cdbh) || asText(item.roomNo);
      if (!roomNo || seen.has(roomNo)) continue;
      seen.add(roomNo);
      rooms.push({
        roomNo,
        campus: asText(item.xqmc) || asText(item.campus),
        building: asText(item.jxlmc) || asText(item.building),
      });
    }
    return rooms;
  } catch {
    return [];
  }
}

/** 生成已登录页面 DOM 真登录探针脚本：存在可见密码框、#dl 提交按钮或登录 URL 时判定为未登录。 */
export function buildLoggedInDomProbeScript(pageKey: string): string {
  const keyLiteral = toScriptStringLiteral(pageKey);
  return `(function(){
  try {
    function isVisible(el){
      if(!el) return false;
      var style = window.getComputedStyle(el);
      if(style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) return false;
      var rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    var href = String(window.location && window.location.href ? window.location.href : '');
    var lower = href.toLowerCase();
    var hasLoginUrl = lower.indexOf('login_slogin') !== -1 || lower.indexOf('/sso/zllogin') !== -1 || lower.indexOf('/cas/login') !== -1 || lower.indexOf('dc.swupl.edu.cn') !== -1;
    var hasPw = false;
    var pwList = document.querySelectorAll('input[type="password"]');
    for(var i = 0; i < pwList.length; i++){
      if(isVisible(pwList[i])){ hasPw = true; break; }
    }
    var dlBtn = document.querySelector('#dl');
    var hasDl = !!(dlBtn && isVisible(dlBtn));
    var isLoggedIn = !hasLoginUrl && !hasPw && !hasDl;
    if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'jwxt_session_verified',
        pageKey: ${keyLiteral},
        isLoggedIn: isLoggedIn,
        url: href
      }));
    }
  } catch(e) {}
})();
true;`;
}

/**
 * 生成只读空教室批量同步脚本（v2.2.0 全校区 + 周一至周日）：
 * 1) 先只读拉取索引页 `/jwglxt/cdjy/cdjy_cxKxcdIndex.html?gnmkdm=N2155` 提取真实 xnm/xqm 与全部校区 xqh_id；
 * 2) 按当前周次位掩码 zcd=2^(weekNo-1)、周一至周日（1..7）与 5 个常用大节（1-2/3-4/5-6/7-8/9-10）并发池 5 查询；
 * 3) 统一通过 jwxt_empty_rooms_batch 回传（失败时带 error 中文原因，绝不静默吞错）。
 */
export function buildReadonlyEmptyRoomsFetchScript(_weekday: number, weekNo = 1): string {
  const indexUrlLiteral = toScriptStringLiteral(READONLY_EMPTY_ROOMS_INDEX_URL);
  const queryUrlLiteral = toScriptStringLiteral(READONLY_EMPTY_ROOMS_URL);
  const safeWeek = Math.max(1, Math.min(26, Math.round(weekNo || 1)));
  const zcd = Math.pow(2, safeWeek - 1);
  return `(function(){
  var indexUrl = ${indexUrlLiteral};
  var queryUrl = ${queryUrlLiteral};
  var days = [1, 2, 3, 4, 5, 6, 7];
  var slots = [
    { start: 1, end: 2, mask: 3 },
    { start: 3, end: 4, mask: 12 },
    { start: 5, end: 6, mask: 48 },
    { start: 7, end: 8, mask: 192 },
    { start: 9, end: 10, mask: 768 }
  ];
  function post(payload){
    if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  }
  function extractSelectBody(html, idName){
    var re = new RegExp('<select[^>]*id=["\\']' + idName + '["\\'][^>]*>([\\\\s\\\\S]*?)<\\\\/select>', 'i');
    var m = re.exec(html);
    return m ? m[1] : '';
  }
  function extractSelectVal(html, idName){
    var body = extractSelectBody(html, idName);
    if(!body) return '';
    var sel = /<option[^>]*selected[^>]*value=["']([^"']*)["']/i.exec(body);
    if(sel && sel[1]) return sel[1];
    var sel2 = /<option[^>]*value=["']([^"']+)["'][^>]*selected/i.exec(body);
    if(sel2 && sel2[1]) return sel2[1];
    var first = /<option[^>]*value=["']([^"']+)["']/i.exec(body);
    return first && first[1] ? first[1] : '';
  }
  function extractAllSelectVals(html, idName){
    var body = extractSelectBody(html, idName);
    if(!body) return [];
    var vals = [];
    var seen = {};
    var re = /<option[^>]*value=["']([^"']+)["'][^>]*>/gi;
    var m;
    while((m = re.exec(body)) !== null){
      var v = (m[1] || '').trim();
      if(!v || v === '0' || /^--/.test(v) || seen[v]) continue;
      seen[v] = true;
      vals.push(v);
    }
    return vals;
  }
  function fallbackTerm(){
    var d = new Date();
    var y = d.getFullYear();
    var m = d.getMonth() + 1;
    if(m >= 9) return { xnm: String(y), xqm: '3' };
    if(m === 1) return { xnm: String(y - 1), xqm: '3' };
    return { xnm: String(y - 1), xqm: '12' };
  }
  fetch(indexUrl, { method: 'GET', credentials: 'include' })
    .then(function(r){ return r.ok ? r.text() : ''; })
    .catch(function(){ return ''; })
    .then(function(html){
      var fb = fallbackTerm();
      var xnm = (html && extractSelectVal(html, 'xnm')) || fb.xnm;
      var xqm = (html && extractSelectVal(html, 'xqm')) || fb.xqm;
      var xqhList = html ? extractAllSelectVals(html, 'xqh_id') : [];
      if(xqhList.length === 0){
        var one = html ? extractSelectVal(html, 'xqh_id') : '';
        xqhList = [one || ''];
      }
      var allRooms = [];
      var errors = [];
      var tasks = [];
      for(var ci = 0; ci < xqhList.length; ci++){
        for(var di = 0; di < days.length; di++){
          for(var si = 0; si < slots.length; si++){
            tasks.push({ xqh: xqhList[ci], day: days[di], slot: slots[si] });
          }
        }
      }
      var nextIdx = 0;
      var active = 0;
      var finished = false;
      var concurrency = 5;
      function finish(){
        if(finished) return;
        finished = true;
        post({
          type: 'jwxt_empty_rooms_batch',
          rooms: allRooms,
          campuses: xqhList,
          xnm: xnm,
          xqm: xqm,
          zcd: ${zcd},
          error: allRooms.length === 0 ? (errors[0] || '第 ${safeWeek} 周未返回空教室') : ''
        });
      }
      function runWorker(){
        if(finished) return;
        if(nextIdx >= tasks.length){
          if(active === 0) finish();
          return;
        }
        var t = tasks[nextIdx++];
        active += 1;
        var body = 'fwzt=cx&xqh_id=' + encodeURIComponent(t.xqh)
          + '&xnm=' + encodeURIComponent(xnm)
          + '&xqm=' + encodeURIComponent(xqm)
          + '&cdlb_id=&cdejlb_id=&qszws=&jszws=&cdmc=&lh=&jyfs=0&cdjylx='
          + '&zcd=${zcd}&xqj=' + t.day + '&jcd=' + t.slot.mask
          + '&_search=false&queryModel.showCount=500&queryModel.currentPage=1';
        fetch(queryUrl, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest'
          },
          body: body
        }).then(function(res){
          if(!res.ok){
            errors.push('空教室接口 HTTP ' + res.status);
            return;
          }
          return res.text().then(function(txt){
            try {
              var obj = JSON.parse(txt);
              var items = obj && Array.isArray(obj.items) ? obj.items : [];
              for(var i = 0; i < items.length; i++){
                var it = items[i] || {};
                var roomNo = String(it.cdmc || it.cdbh || it.roomNo || '').trim();
                if(!roomNo) continue;
                allRooms.push({
                  roomNo: roomNo,
                  campus: String(it.xqmc || '').trim(),
                  building: String(it.jxlmc || it.lh || it.building || '').trim(),
                  weekday: t.day,
                  periodStart: t.slot.start,
                  periodEnd: t.slot.end
                });
              }
            } catch(e) {
              errors.push('空教室返回非 JSON（可能需要重新登录）');
            }
          });
        }).catch(function(err){
          errors.push('空教室网络异常：' + String(err && err.message ? err.message : err).slice(0, 40));
        }).then(function(){
          active -= 1;
          runWorker();
        });
      }
      var initial = Math.min(concurrency, tasks.length);
      if(initial === 0){ finish(); return; }
      for(var w = 0; w < initial; w++) runWorker();
    });
})();
true;`;
}

/** 只读探测教务站内通知公告（静默尽力而为，非 JSON 或无数据时不上报错误）。 */
export function buildReadonlyNoticesFetchScript(): string {
  return `(function(){
  try {
    fetch('/jwglxt/xtgl/index_cxYhxxIndex.html?doType=query&queryModel.showCount=10&queryModel.currentPage=1', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: 'queryModel.showCount=10&queryModel.currentPage=1'
    }).then(function(r){ return r.ok ? r.text() : ''; })
      .then(function(txt){
        if(!txt || txt[0] !== '{') return;
        try {
          var obj = JSON.parse(txt);
          var list = Array.isArray(obj.items) ? obj.items : (Array.isArray(obj.rows) ? obj.rows : []);
          if(list.length > 0 && window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_notices_raw', text: txt }));
          }
        } catch(e) {}
      }).catch(function(){});
  } catch(e) {}
})();
true;`;
}

/**
 * 解析正方教务考试安排接口 JSON，兼容常见字段 kcmc/kcname、kssj/ksrq/ksTime、cdmc/ksdd。
 * 解析失败返回 []，绝不虚构内容。
 */
export function parseExamResponse(
  jsonText: string
): Array<{ courseName: string; timeText: string; room: string }> {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    let list: unknown = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.items)) list = obj.items;
      else if (Array.isArray(obj.ksapList)) list = obj.ksapList;
      else if (Array.isArray(obj.examList)) list = obj.examList;
      else if (Array.isArray(obj.rows)) list = obj.rows;
      else if (Array.isArray(obj.data)) list = obj.data;
    }
    if (!Array.isArray(list)) return [];
    const hasDate = (s: string) =>
      /^\d{4}-\d{1,2}-\d{1,2}/.test(s) || /^\d{1,2}月\d{1,2}日/.test(s);
    const exams: Array<{ courseName: string; timeText: string; room: string }> = [];
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const courseName = asText(item.kcmc) || asText(item.kcname);
      if (!courseName) continue;
      const kssj = asText(item.kssj);
      const ksrq = asText(item.ksrq);
      const ksTime = asText(item.ksTime);
      let timeText = '';
      if (kssj && ksrq && !kssj.includes(ksrq) && hasDate(ksrq) && !hasDate(kssj)) {
        timeText = `${ksrq} ${kssj}`;
      } else {
        timeText = kssj || ksrq || ksTime;
      }
      const room = asText(item.cdmc) || asText(item.ksdd);
      exams.push({ courseName, timeText, room });
    }
    return exams;
  } catch {
    return [];
  }
}

/**
 * 生成已登录页面的只读课表抓取脚本：
 * 仅 POST 个人课表查询接口，把原始响应文本 postMessage 给 RN 解析，不含任何写操作。
 */
export function buildReadonlyFetchScript(): string {
  const urlLiteral = toScriptStringLiteral(READONLY_TIMETABLE_URL);
  return `(function(){
  try {
    fetch(${urlLiteral}, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: 'xnm=&xqm='
    }).then(function(res){
      return res.text().then(function(text){
        if(!res.ok){
          if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', message: 'HTTP ' + res.status }));
          }
          return;
        }
        if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_timetable_raw', text: text }));
        }
      });
    }).catch(function(err){
      if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', message: String(err && err.message ? err.message : err) }));
      }
    });
  } catch(err) {
    if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', message: String(err && err.message ? err.message : err) }));
    }
  }
})();
true;`;
}

/**
 * 生成无感重登脚本（v1.8.0 用户拍板）：
 * - 先检测页面是否存在可见验证码输入框、验证码图片、滑块容器或短信验证控件；
 * - 若检测到验证码/滑块：只填账密，绝不点击登录按钮，立即上报 jwxt_challenge_detected 交本人手动完成；
 * - 若无验证码/滑块：填入账密后自动触发登录按钮点击，上报 jwxt_auto_login_submitted。
 */
export function buildSeamlessAutoLoginScript(studentNo: string, password: string): string {
  const noLiteral = toScriptStringLiteral(studentNo);
  const pwLiteral = toScriptStringLiteral(password);
  return `(function(){
  var studentNo = ${noLiteral};
  var password = ${pwLiteral};
  function isVisible(el){
    if(!el) return false;
    var style = window.getComputedStyle(el);
    if(style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && !el.disabled && !el.readOnly;
  }
  function setNativeValue(el, value){
    var desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if(desc && desc.set){ desc.set.call(el, value); } else { el.value = value; }
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch(e) {}
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch(e) {}
  }
  function hasChallenge(){
    var selectors = [
      '#yzm', 'input[name*="yzm" i]', 'input[id*="yzm" i]',
      'input[name*="captcha" i]', 'input[id*="captcha" i]',
      'img[id*="yzm" i]', 'img[src*="captcha" i]', 'img[src*="kaptcha" i]',
      '.nc-container', '.geetest_holder', '.geetest_widget',
      '.captcha-box', '#sliderCaptcha', '[class*="slider-verify" i]',
      'input[name*="sms" i]', 'input[placeholder*="验证码"]'
    ];
    for(var i = 0; i < selectors.length; i++){
      var list = document.querySelectorAll(selectors[i]);
      for(var j = 0; j < list.length; j++){
        if(isVisible(list[j])) return true;
      }
    }
    return false;
  }
  var passwordEl = null;
  var pwList = document.querySelectorAll('input[type="password"]');
  for(var i = 0; i < pwList.length; i++){
    if(isVisible(pwList[i])){ passwordEl = pwList[i]; break; }
  }
  if(!passwordEl){ return { status: 'no_password_field' }; }
  var accountEl = null;
  var preferred = ['#userName','#username','input[name="username"]','input[name="userName"]','input[name="studentno"]','input[name="studentNo"]','#studentno','#studentNo','input[name="account"]','#account'];
  for(var k = 0; k < preferred.length && !accountEl; k++){
    var candidates = document.querySelectorAll(preferred[k]);
    for(var j = 0; j < candidates.length; j++){
      if(candidates[j].type !== 'password' && isVisible(candidates[j])){ accountEl = candidates[j]; break; }
    }
  }
  if(!accountEl){
    var texts = document.querySelectorAll('input[type="text"], input[type="tel"], input[type="number"], input:not([type])');
    for(var t = 0; t < texts.length; t++){
      if(isVisible(texts[t]) && texts[t].type !== 'password'){ accountEl = texts[t]; break; }
    }
  }
  if(accountEl && studentNo.length > 0){ setNativeValue(accountEl, studentNo); }
  if(passwordEl && password.length > 0){ setNativeValue(passwordEl, password); }
  if(hasChallenge()){
    if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_challenge_detected' }));
    }
    window.__campusAutoLoginResult = { status: 'challenge_detected', submitted: false };
    return window.__campusAutoLoginResult;
  }
  var btn = document.querySelector('#dl, #login, button[type="submit"], input[type="submit"], .btn-login');
  if(!btn){
    var allBtns = document.querySelectorAll('button, input[type="button"], a[role="button"]');
    for(var b = 0; b < allBtns.length; b++){
      var txt = (allBtns[b].textContent || allBtns[b].value || '').trim();
      if(/登录|登 录|login/i.test(txt) && isVisible(allBtns[b])){ btn = allBtns[b]; break; }
    }
  }
  if(btn && typeof btn.click === 'function'){
    btn.click();
    if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_auto_login_submitted' }));
    }
    window.__campusAutoLoginResult = { status: 'submitted', submitted: true };
    return window.__campusAutoLoginResult;
  }
  window.__campusAutoLoginResult = { status: 'no_button', submitted: false };
  return window.__campusAutoLoginResult;
})();
true;`;
}

/**
 * 生成已登录页面的只读成绩抓取脚本：
 * 仅 POST 个人成绩查询接口，把原始响应文本 postMessage 给 RN 解析，不含任何写操作。
 */
export function buildReadonlyGradesFetchScript(): string {
  const urlLiteral = toScriptStringLiteral(READONLY_GRADES_URL);
  return `(function(){
  try {
    fetch(${urlLiteral}, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: 'xnm=&xqm=&_search=false&queryModel.showCount=100&queryModel.currentPage=1'
    }).then(function(res){
      return res.text().then(function(text){
        if(!res.ok){
          if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', source: 'grades', message: 'HTTP ' + res.status }));
          }
          return;
        }
        if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_grades_raw', text: text }));
        }
      });
    }).catch(function(err){
      if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', source: 'grades', message: String(err && err.message ? err.message : err) }));
      }
    });
  } catch(err) {
    if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', source: 'grades', message: String(err && err.message ? err.message : err) }));
    }
  }
})();
true;`;
}
/**
 * 生成已登录页面的只读考试安排抓取脚本：
 * 仅 POST 考试安排查询接口，把原始响应文本 postMessage 给 RN 解析，不含任何写操作。
 */
export function buildReadonlyExamFetchScript(): string {
  const urlLiteral = toScriptStringLiteral(READONLY_EXAM_URL);
  return `(function(){
  try {
    fetch(${urlLiteral}, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: 'xnm=&xqm='
    }).then(function(res){
      return res.text().then(function(text){
        if(!res.ok){
          if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', source: 'exam', message: 'HTTP ' + res.status }));
          }
          return;
        }
        if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_exam_raw', text: text }));
        }
      });
    }).catch(function(err){
      if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', source: 'exam', message: String(err && err.message ? err.message : err) }));
      }
    });
  } catch(err) {
    if(window.ReactNativeWebView && window.ReactNativeWebView.postMessage){
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'jwxt_fetch_error', source: 'exam', message: String(err && err.message ? err.message : err) }));
    }
  }
})();
true;`;
}
