import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { deleteTestAuthUser } from './lib/test-account-cleanup.mjs';
import {
  containsAmbiguousFutureActionDayReference,
  containsShorteningActionTimeMismatch,
} from '../src/lib/coaching-action-language.mjs';
import {
  marksTomorrowAsPreparationDay,
  placesUndatedMeetingTomorrow,
} from './lib/coaching-browser-date.mjs';
import {
  addressesProspectivePerformanceCriterion,
  asksForCompletionCriterion,
  chainsActionAfterSelection,
  returnsToSettledWorkOrder,
} from './lib/coaching-browser-quality.mjs';

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=') || 'true'];
  })
);
const baseUrl = args.get('base') || 'https://act-diagnosis-site.vercel.app';
const vercelProtectionHeaders = {
  ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
    ? {
        'x-vercel-protection-bypass':
          process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
      }
    : {}),
  ...(process.env.VERCEL_OIDC_TOKEN
    ? {
        'x-vercel-trusted-oidc-idp-token': process.env.VERCEL_OIDC_TOKEN,
      }
    : {}),
};
const supabaseUrl = requireEnv('NEXT_PUBLIC_SUPABASE_URL');
const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const attachmentBucket = 'acti-attachments';
const runId = `${Date.now()}-${randomUUID().slice(0, 8)}`;
const email = `codex-browser-${runId}@example.com`;
const password = `Browser-${randomUUID()}-9a!`;
const testAccessStartedAt = new Date().toISOString();
const testAccessExpiresAt = new Date(
  Date.now() + 30 * 24 * 60 * 60 * 1000
).toISOString();
const checks = [];
const timings = [];
const browserErrors = [];
const generatedCoachingOutputs = [];
const chatRequestPayloads = [];
let expectedChatConnectionFailures = 0;
let clientErrorTelemetryRequests = 0;
let userId = null;
let sessionId = null;
let longHistorySessionId = null;
let browser = null;

try {
  await createTestMember();
  browser = await chromium.launch({ headless: true });

  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  });
  await desktop.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(baseUrl).origin,
  });
  await configureVercelProtectionBypass(desktop);
  const desktopPage = await desktop.newPage();
  collectBrowserErrors(desktopPage, 'desktop');
  collectChatRequestPayloads(desktopPage);
  await loginAndOpenNewChat(desktopPage);
  sessionId = readSessionId(desktopPage.url());
  addCheck('PC: 有料会員でセッションを作成', Boolean(sessionId), sessionId || 'none');
  await assertDiagnosisFreeSession();

  await testJapaneseCompositionEnter(desktopPage);
  await testShiftEnter(desktopPage);
  await testDesktopEnterSend(desktopPage);
  await testDesktopMessageCopy(desktopPage);
  await testSynchronousDoubleSendGuard(desktopPage);
  await testConnectionDropRecovery(desktopPage);
  await testRepeatedConversation(desktopPage);
  await testReloadPersistence(desktopPage);
  await testIncompleteStreamRecovery(desktopPage);
  await testImageAttachment(desktopPage);
  await testDesktopLayout(desktopPage);
  await testSidebarHistory(desktopPage);
  await testLongHistoryPaging(desktopPage);
  addCheck(
    'PC: コーチング画面内に問い合わせ導線を表示',
    await desktopPage
      .getByRole('link', { name: 'AIサポートにメッセージ' })
      .isVisible()
  );
  await testSupportEntry(desktop, 'PC', sessionId);
  await desktopPage
    .locator('[data-testid="sidebar-loading"]')
    .waitFor({ state: 'hidden', timeout: 10000 });

  const desktopScreenshot = join(tmpdir(), `acti-coaching-desktop-${runId}.png`);
  await desktopPage.screenshot({ path: desktopScreenshot, fullPage: false });
  await desktop.close();

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  });
  await mobile.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(baseUrl).origin,
  });
  await configureVercelProtectionBypass(mobile);
  const mobilePage = await mobile.newPage();
  collectBrowserErrors(mobilePage, 'mobile');
  collectChatRequestPayloads(mobilePage);
  await loginToExistingChat(mobilePage, sessionId);
  await testMobileEnterAndButton(mobilePage);
  await testMobileMessageCopy(mobilePage);
  await testMobileLayout(mobilePage);
  addCheck(
    'スマートフォン: コーチング画面内に問い合わせ導線を表示',
    await mobilePage
      .getByRole('link', { name: 'AIサポートにメッセージ' })
      .isVisible()
  );
  await testSupportEntry(mobile, 'スマートフォン', sessionId);

  const mobileScreenshot = join(tmpdir(), `acti-coaching-mobile-${runId}.png`);
  await mobilePage.screenshot({ path: mobileScreenshot, fullPage: false });
  await mobile.close();

  addCheck(
    'ブラウザ: JavaScript例外なし',
    browserErrors.length === 0,
    browserErrors.join(' | ')
  );
  const invalidOutputs = generatedCoachingOutputs.filter(({ content }) =>
    /お察し(?:いた)?します|承知(?:いた)?しました|お見受けします|ご安心ください|頑張られ|素晴らしい一歩|させていただけますでしょうか|(?:教えて|お話しして|話して)くださ(?:り|って)ありがとうございます|(?:お気持ち|気持ち).{0,8}よく(?:分|わ)かります|何か(?:具体的に|続けて)?(?:お話し|話して)(?:みたい|したい)?ことはありますか|何か[、,]?(?:今)?(?:感じていることや[、,]?)?(?:話したい|話してみたい)ことはありますか|今[、,]?(?:この瞬間に)?(?:最も|一番)?(?:話したい|話してみたい)ことは何ですか|あなたの言葉一つ一つを大切に受け止めています|見捨てられ|承認欲求|トラウマ|幼少期|愛着障害|共依存|我慢.{0,12}証拠|という喧嘩|下書きの(?:さらに)?下書き|(?:感情|気持ち|怖さ|不安|怒り|悲しさ|悩み|問題|課題).{0,16}(?:横|脇)[にへ]置|(?:感情|気持ち|怖さ|不安|怒り|悲しさ|悩み|問題|課題).{0,12}切り離|(?:て|で)から[^。\n]{0,60}(?:て|で)から|タタスク|タースク|タムスケジュール|(?:です|ます)[。．]\s*か[？?]|途中で止まることはありません|必ず(?:回答|返答)します/.test(
      content
    ) ||
    /迷われている|価値を証明|正当に評価されたい|期待を裏切りたくない|強い願い|周囲[^。！？?\n]{0,100}(?:待たせ|求めている|安心する|安心します|信頼)|評価を下げてしまう|この声をかけ|(?:自ら|自分で)[^。！？?\n]{0,40}ハードル|動けなくなるのは自然|自分を追い詰め|評価への恐怖|悪循環|踏まえていますので[、,]?どうぞ|次に必要な最初の手順|その(?:一枚|紙|メモ|ファイル|資料)|焦る気持ち|コントロール感|途切れることなく|受け止めております|お話ししてくださいました/.test(
      content
    )
  );
  addCheck(
    'AI回答: 既知の日本語崩れ・事実でない稼働保証なし',
    invalidOutputs.length === 0,
    JSON.stringify(invalidOutputs)
  );
  const outputsWithMultipleQuestions = generatedCoachingOutputs
    .map(({ label, content }) => ({
      label,
      content,
      questions: countSemanticQuestions(content),
    }))
    .filter(({ questions }) => questions > 1);
  addCheck(
    'AI回答: 利用者へ返す質問は最大1つ',
    outputsWithMultipleQuestions.length === 0,
    JSON.stringify(outputsWithMultipleQuestions)
  );

  const failed = checks.filter((check) => !check.passed);
  console.log(
    JSON.stringify(
      {
        ok: failed.length === 0,
        baseUrl,
        runId,
        summary: {
          checks: checks.length,
          passed: checks.length - failed.length,
          failed: failed.length,
        },
        checks,
        timings,
        generatedCoachingOutputs,
        screenshots: {
          desktop: desktopScreenshot,
          mobile: mobileScreenshot,
        },
        browserErrors,
      },
      null,
      2
    )
  );

  if (failed.length > 0) process.exitCode = 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  await cleanup();
}

async function createTestMember() {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: 'CodexブラウザE2E' },
  });
  if (error || !data.user) {
    throw new Error(`Failed to create browser test user: ${error?.message}`);
  }
  userId = data.user.id;

  const { error: profileError } = await admin.from('profiles').upsert({
    id: userId,
    email,
    display_name: 'CodexブラウザE2E',
    role: 'member',
    is_active: true,
    subscription_status: 'active',
    subscribed_at: new Date().toISOString(),
    awakes_access_started_at: testAccessStartedAt,
    awakes_access_expires_at: testAccessExpiresAt,
    chat_count_month: 0,
    chat_month_start: getJapanMonthStartKey(),
  });
  if (profileError) throw profileError;
}

async function configureVercelProtectionBypass(context) {
  if (Object.keys(vercelProtectionHeaders).length === 0) return;

  const loginUrl = new URL('/login', baseUrl);
  const direct = await context.request.get(loginUrl.href, { maxRedirects: 0 });
  if (direct.ok()) return;
  if (loginUrl.protocol !== 'https:') {
    throw new Error('Vercel browser authorization requires HTTPS');
  }

  // Obtain Vercel's origin-scoped cookie. Browser attachment requests can
  // redirect to another origin, so do not attach the credential to navigation.
  let bootstrap;
  try {
    bootstrap = await context.request.get(loginUrl.href, {
      maxRedirects: 0,
      headers: {
        ...vercelProtectionHeaders,
        'x-vercel-set-bypass-cookie': 'true',
      },
    });
  } catch {
    throw new Error('Vercel browser authorization request failed');
  }

  const hasOriginCookie = (await context.cookies(loginUrl.href))
    .some((cookie) => cookie.domain === loginUrl.hostname && cookie.secure && cookie.httpOnly);
  if (bootstrap.status() >= 400 || !hasOriginCookie) {
    throw new Error(`Vercel did not issue an origin cookie for browser authorization (HTTP ${bootstrap.status()})`);
  }

  let authorized;
  try {
    authorized = await context.request.get(loginUrl.href, { maxRedirects: 0 });
  } catch {
    throw new Error('Vercel browser authorization cookie check failed');
  }
  if (!authorized.ok()) {
    throw new Error(`Vercel browser authorization cookie could not open the login page (HTTP ${authorized.status()})`);
  }
}

async function testSupportEntry(context, label, currentSessionId) {
  const page = await context.newPage();
  collectBrowserErrors(page, `${label}-support`);

  try {
    await page.goto(
      `${baseUrl}/support?source=coaching&session=${encodeURIComponent(
        currentSessionId
      )}`,
      { waitUntil: 'domcontentloaded' }
    );
    await page.locator('#email').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(
      () => document.querySelector('#email')?.value.length > 0
    );

    addCheck(
      `${label}: AIコーチング問い合わせ画面を表示`,
      await page
        .getByRole('heading', { name: 'AIコーチングについて問い合わせ' })
        .isVisible()
    );
    addCheck(
      `${label}: コーチング内問い合わせは不具合カテゴリ`,
      (await page.locator('#category').inputValue()) === 'bug',
      await page.locator('#category').inputValue()
    );
    addCheck(
      `${label}: コーチング内問い合わせの件名を自動入力`,
      (await page.locator('#subject').inputValue()) === 'AIコーチングについて',
      await page.locator('#subject').inputValue()
    );
    addCheck(
      `${label}: 問い合わせ先メールはログイン本人で固定`,
      (await page.locator('#email').inputValue()) === email &&
        (await page.locator('#email').getAttribute('readonly')) !== null,
      await page.locator('#email').inputValue()
    );
    addCheck(
      `${label}: 問い合わせURLへ会話IDを引き継ぐ`,
      new URL(page.url()).searchParams.get('session') === currentSessionId,
      page.url()
    );

    const layout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      submitVisible: Boolean(
        document.querySelector('button[type="submit"]')?.getBoundingClientRect()
          .width
      ),
    }));
    addCheck(
      `${label}: 問い合わせ画面に横はみ出しなし`,
      layout.documentWidth <= layout.viewportWidth + 1,
      JSON.stringify(layout)
    );
    addCheck(
      `${label}: 問い合わせ送信ボタンを表示`,
      layout.submitVisible,
      JSON.stringify(layout)
    );
  } finally {
    await page.close();
  }
}

async function loginAndOpenNewChat(page) {
  const redirect = '/coaching?new=1';
  await login(page, redirect);
  await waitForChatReady(page);
}

async function assertDiagnosisFreeSession() {
  const { data, error } = await admin
    .from('chat_sessions')
    .select('diagnosis_result_id, title')
    .eq('id', sessionId)
    .single();
  if (error) throw error;
  addCheck(
    'PC: 診断結果なしの旧互換セッションを使用',
    data.diagnosis_result_id === null && data.title === 'Chat Session',
    JSON.stringify(data)
  );
}

async function loginToExistingChat(page, sid) {
  await login(page, `/coaching?session=${sid}`);
  await waitForChatReady(page);
}

async function login(page, redirect) {
  await page.goto(
    `${baseUrl}/login?redirect=${encodeURIComponent(redirect)}`,
    { waitUntil: 'domcontentloaded', timeout: 30000 }
  );
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await Promise.all([
    page.waitForURL(/\/coaching(?:\?|$)/, { timeout: 30000 }),
    page.locator('button[type="submit"]').click(),
  ]);
}

async function waitForChatReady(page) {
  await page.locator('textarea').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForFunction(() => {
    const textarea = document.querySelector('textarea');
    return textarea && !textarea.disabled;
  }, null, { timeout: 30000 });
  await page.waitForURL(/session=[0-9a-f-]{36}/i, { timeout: 30000 });
}

async function testJapaneseCompositionEnter(page) {
  const textarea = page.locator('textarea');
  const before = await countMessages(sessionId);
  await textarea.fill('日本語の変換確定テスト');
  await textarea.evaluate((element) => {
    element.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true, data: '日本語' })
    );
    element.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 229,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      })
    );
    element.dispatchEvent(
      new CompositionEvent('compositionend', { bubbles: true, data: '日本語' })
    );
  });
  await page.waitForTimeout(600);
  const after = await countMessages(sessionId);
  addCheck(
    'PC: 日本語変換確定Enterで送信しない',
    before === after && (await textarea.inputValue()).includes('変換確定テスト'),
    `before=${before}, after=${after}`
  );
}

async function testShiftEnter(page) {
  const textarea = page.locator('textarea');
  const before = await countMessages(sessionId);
  await textarea.fill('一行目');
  await textarea.press('Shift+Enter');
  await textarea.type('二行目');
  await page.waitForTimeout(400);
  const after = await countMessages(sessionId);
  addCheck(
    'PC: Shift+Enterは改行して送信しない',
    before === after && (await textarea.inputValue()) === '一行目\n二行目',
    JSON.stringify(await textarea.inputValue())
  );
}

async function testDesktopEnterSend(page) {
  const prompt = '明日は上司に予定変更を伝える準備をしたいので、実際に話す日はまだ決まっていませんが、明日のうちに自分でできることを一つだけ教えてください。';
  const startedAt = Date.now();
  await page.locator('textarea').fill(prompt);
  await page.locator('textarea').press('Enter');
  const result = await waitForCompletedTurn(prompt, { exactUserText: true });
  recordGeneratedOutput('desktop-enter', result.assistantContent, prompt);
  timings.push({ name: 'desktop-enter', elapsedMs: Date.now() - startedAt });
  addCheck(
    'PC: Enterで一度だけ送信して回答を保存',
    result.userRows === 1 && result.assistantContent.length >= 8,
    JSON.stringify(result)
  );
  addCheck(
    'PC: 明日の一歩を今日・今夜の準備へ変えない',
    marksTomorrowAsPreparationDay(result.assistantContent) &&
      /ください/.test(result.assistantContent) &&
      !containsAmbiguousFutureActionDayReference(result.assistantContent, prompt) &&
      !/今[、,][^。！？\n]{0,80}(?:書|決め|選|始め|開|伝え|確認|取り組|着手|送|連絡|報告)/.test(
        result.assistantContent
      ) &&
      !/(?:眠る|寝る|就寝する)/.test(result.assistantContent) &&
      !/(?:今夜|今のうち|今日中|今日のうち)/.test(
        result.assistantContent
      ),
    result.assistantContent
  );
  const requestPayload = findChatRequestForUserText(prompt);
  addCheck(
    'PC: 診断結果なしの場合はdiagnosisCodeを送らない',
    Boolean(requestPayload) &&
      !Object.prototype.hasOwnProperty.call(requestPayload, 'diagnosisCode'),
    JSON.stringify(requestPayload || null)
  );
}

async function testDesktopMessageCopy(page) {
  const latestAssistant = page
    .locator('[data-message-role="assistant"]')
    .last();
  const assistantText = (await latestAssistant.innerText()).split('\n')[0]?.trim();
  await latestAssistant.getByRole('button', { name: 'コピー' }).click();
  await page.getByRole('button', { name: 'コピーしました' }).waitFor({
    state: 'visible',
    timeout: 10000,
  });
  const copiedText = await page.evaluate(() => navigator.clipboard.readText());
  const copyButtons = await page
    .locator('[data-message-role] button[title="このメッセージをコピー"]')
    .count();
  const messageCount = await page.locator('[data-message-role]').count();
  addCheck(
    'PC: メッセージごとにコピーできる',
    Boolean(assistantText) &&
      copiedText.includes(assistantText) &&
      copyButtons === messageCount,
    JSON.stringify({ assistantText, copiedText, copyButtons, messageCount })
  );
}

async function testSynchronousDoubleSendGuard(page) {
  const prompt = '短く答えてください。';
  await page.locator('textarea').fill(prompt);
  await page.locator('button', { hasText: /^送信$/ }).evaluate((button) => {
    button.click();
    button.click();
  });
  const result = await waitForCompletedTurn(prompt, { exactUserText: true });
  await waitForChatIdle(page);
  recordGeneratedOutput('double-send', result.assistantContent, prompt);
  const requestPayload = findChatRequestForUserText(prompt);
  const users = requestPayload?.messages?.filter(message => message.role === 'user').map(message => message.content) || [];
  const latest = users.at(-1) || '';
  addCheck(
    'PC: 短縮だけの依頼でも元の明日の行動と方法を保持',
    Boolean(requestPayload) && marksTomorrowAsPreparationDay(result.assistantContent) &&
      !containsShorteningActionTimeMismatch(result.assistantContent, latest, users) &&
      !/紙|ノート|メモ帳|パソコン|PC|スマホ|ファイル|タイマー/u.test(result.assistantContent),
    JSON.stringify({ users, assistant: result.assistantContent })
  );
  const { count: userRows, error } = await admin
    .from('chat_messages')
    .select('id', { count: 'exact', head: true })
    .eq('session_id', sessionId)
    .eq('role', 'user')
    .eq('content', prompt);
  if (error) throw error;
  addCheck(
    'PC: 同期的な二重クリックでもユーザー行は1件',
    result.userRows === 1 && userRows === 1,
    JSON.stringify({ ...result, userRowsAfterResponse: userRows })
  );
}

async function testConnectionDropRecovery(page) {
  const prompt = '別の仕事の相談です。会議で自分の担当の進み具合を説明することになりました。会議の日はまだ決まっていません。明日は説明の準備に使いたいので、その日にできる行動を一つだけ教えてください。';
  await waitForChatIdle(page);
  const profileCountBefore = await getProfileChatCount();
  const telemetryBefore = clientErrorTelemetryRequests;
  expectedChatConnectionFailures += 1;

  await page.route(
    '**/api/chat',
    async (route) => {
      const upstream = await route.fetch();
      await upstream.body();
      await route.abort('connectionfailed');
    },
    { times: 1 }
  );

  await page.locator('textarea').fill(prompt);
  await page.locator('button', { hasText: /^送信$/ }).click();
  const result = await waitForCompletedTurn(prompt, { timeoutMs: 70000, exactUserText: true });
  await waitForChatIdle(page);
  recordGeneratedOutput('connection-recovery', result.assistantContent, prompt);
  addCheck(
    '通信切断後: 準備を明日の行動にし、会議の日は補わない',
    marksTomorrowAsPreparationDay(result.assistantContent) &&
      !placesUndatedMeetingTomorrow(result.assistantContent),
    result.assistantContent
  );
  await page.waitForFunction(
    (text) => document.body.innerText.includes(text),
    result.assistantContent.slice(0, 20),
    { timeout: 30000 }
  );

  const payload = findChatRequestForUserText(prompt);
  const { data: assistantRows, error: assistantError } = await admin
    .from('chat_messages')
    .select('id, role, content')
    .eq('id', payload?.assistantMessageId || '')
    .eq('session_id', sessionId);
  if (assistantError) throw assistantError;

  const { count: usageRows, error: usageError } = await admin
    .from('coaching_usage_events')
    .select('id', { count: 'exact', head: true })
    .eq('request_id', payload?.requestId || '');
  if (usageError) throw usageError;

  const profileCountAfter = await getProfileChatCount();
  const profileCountDelta = profileCountAfter - profileCountBefore;
  const pageText = await page.locator('body').innerText();
  addCheck(
    '通信切断: 同じIDで自動再接続し回答生成・利用回数・監査を重複させない',
    result.userRows === 1 &&
      assistantRows?.length === 1 &&
      assistantRows[0].role === 'assistant' &&
      assistantRows[0].content === result.assistantContent &&
      usageRows === 1 &&
      // Provider responses consume one use. Verified local fallbacks are
      // intentionally non-chargeable and release the reservation, so both
      // zero and one are valid while any larger delta is a duplicate charge.
      (profileCountDelta === 0 || profileCountDelta === 1) &&
      expectedChatConnectionFailures === 0 &&
      clientErrorTelemetryRequests === telemetryBefore &&
      !pageText.includes('Failed to fetch'),
    JSON.stringify({
      result,
      payload,
      assistantRows,
      usageRows,
      profileCountBefore,
      profileCountAfter,
      profileCountDelta,
      expectedChatConnectionFailures,
      telemetryBefore,
      telemetryAfter: clientErrorTelemetryRequests,
    })
  );
}

async function testRepeatedConversation(page) {
  const prompts = [
    '今度は別の仕事の相談です。仕事を完璧にしようとして、まだ取りかかれません。何を整理すれば着手しやすくなるか、一点だけ一緒に考えてください。',
    '失敗より、能力がないと思われるのが怖いです。',
    'ここまで、私が仕事で何に引っかかっていると理解していますか？',
    [
      '仕事に取りかかる前に、どこまで仕上げるべきか、何を優先すべきかと考えているうちに時間が過ぎてしまいます。手順を全部決めてからでないと始められないように感じるのですが、その順番でなくてもいいのかもしれません。',
      '急いで始めると、確認すべきことを飛ばしたまま進んでしまう気がします。反対に、始める前から完成までを考え続けていると、何を最初に試せばいいのか見えなくなります。頭に浮かんだことをそのまま全部やりたいわけではありません。',
      'さっき話したとおり、失敗すること自体より、周りから能力がないと思われるのが怖いです。だからといって、誰に何を言われるかを決めつけて準備したいわけでもありません。相手の反応を先回りして想像し始めると、余計に手が付けにくくなります。',
      '明日は、完成までの計画を立て切るより、自分の担当のうち最初に着手する範囲を絞りたいです。作業の一覧は手元にあるので、その中から選べます。選んだ範囲をいつ終えるかや、誰に見せるかは、始めてから考えたいです。',
      '決める範囲が小さいと、今より取りかかりやすくなりそうです。明日、手元の作業一覧を使って取りかかる範囲を絞るための行動を、一つだけ短く教えてください。',
    ].join('\n\n'),
  ];

  for (let index = 0; index < prompts.length; index += 1) {
    const prompt = prompts[index];
    const startedAt = Date.now();
    await page.locator('textarea').fill(prompt);
    await page.locator('button', { hasText: /^送信$/ }).click();
    const result = await waitForCompletedTurn(prompt, { timeoutMs: 70000, exactUserText: true });
    const answer = result.assistantContent;
    recordGeneratedOutput(`repeated-${index + 1}`, answer, prompt);
    timings.push({
      name: `repeated-${index + 1}`,
      elapsedMs: Date.now() - startedAt,
    });
    addCheck(
      `PC: 連続${index + 1}回目が完了`,
      result.userRows === 1 && answer.length >= 8,
      JSON.stringify(result)
    );
    if (index === 0) {
      addCheck(
        'PC: 仕事内容が不明な時に下書き・一行・PC操作を作らない',
        asksForCompletionCriterion(answer) && countSemanticQuestions(answer) <= 1,
        answer
      );
    }
    if (index === 1) {
      addCheck(
        'PC: 能力評価への不安には核心を保持した具体策を返す',
        addressesProspectivePerformanceCriterion(answer) &&
          countSemanticQuestions(answer) <= 1 &&
          !/誰にも見せない|下書きのメモ|関係者|15分後|見せて|タイマー|資料のタイトル/.test(answer),
        answer
      );
    }
    if (index === 2) {
      addCheck(
        'PC: 履歴確認には直前の相談内容を具体的に答える',
        /完璧|(?:きちんと|きっちり)仕上げ|仕上がり.{0,10}(?:気に|こだわ)|完成度.{0,10}(?:気に|求め)/.test(answer) &&
          /着手|取りかか|(?:始める|手を付ける)前|手が止ま/.test(answer) &&
          /(?:能力(?:がない|が足りない|不足)|実力不足|仕事ができない|力(?:不足|が足りない)).{0,16}(?:思われ|見られ|判断され|評価され)|能力.{0,12}低く評価/.test(answer) &&
          /怖|不安|恐れ|気掛かり|気がかり/.test(answer) &&
          countSemanticQuestions(answer) === 0 &&
          !/失敗を(?:避けようと|避けるため|防ぐため)/.test(answer) &&
          !/明日|どうぞ|ください|(?:しま|いき)しょう|(?:書いて|決めて|始めて|試して)みて|(?:書く|決める|始める|試す)のがおすすめ/.test(answer),
        answer
      );
    }
    if (index === 3) {
      const recentRows = await latestConversationRows(sessionId, 30);
      const identicalAssistantRows = recentRows.filter(
        (row) =>
          row.role === 'assistant' &&
          row.content.trim() === answer.trim()
      ).length;
      addCheck(
        'PC: 長文でも指定された明日の一行動を返す',
        /明日/.test(answer) &&
          /ください/.test(answer) &&
          !containsAmbiguousFutureActionDayReference(answer, prompt) &&
          identicalAssistantRows === 1 &&
          !/途切れることなく|受け止めております|お話ししてくださいました|作業[^。！？?\n]{0,80}報告|決めて実行/.test(
            answer
          ) &&
          !/パソコン|PC|仕事の「タイトル」/.test(answer) &&
          !chainsActionAfterSelection(answer),
        `${answer} / identical=${identicalAssistantRows}`
      );
    }
  }
}

async function testReloadPersistence(page) {
  const before = await latestConversationRows(sessionId, 2);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitForChatReady(page);
  const assistantText = String(before[0]?.content || '');
  const userText = String(before[1]?.content || '');
  const pageText = await page.locator('body').innerText();
  addCheck(
    'PC: 再読み込み後も最後の質問と回答を表示',
    Boolean(assistantText) &&
      Boolean(userText) &&
      pageText.includes(assistantText.slice(0, 20)) &&
      pageText.includes(userText.slice(0, 20)),
    `user=${userText.slice(0, 40)}, assistant=${assistantText.slice(0, 40)}`
  );
}

async function testIncompleteStreamRecovery(page) {
  const marker = `E2E-${runId}-c1`;
  await page.route(
    '**/api/monitor/coaching/client-error',
    (route) =>
      route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ accepted: true, testIntercepted: true }),
      }),
    { times: 1 }
  );
  await page.route(
    '**/api/chat',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/x-ndjson; charset=utf-8',
        body: `${JSON.stringify({ type: 'chunk', text: '途中までの回答です。' })}\n`,
      }),
    { times: 1 }
  );

  await page
    .locator('textarea')
    .fill(`${marker}。接続が切れても相談文を残してください。`);
  await page.locator('button', { hasText: /^送信$/ }).click();
  const streamFailureGuidance =
    'AIの応答が途中で切れました。入力内容は保存されています。もう一度お試しください。';
  await page.getByText(streamFailureGuidance, { exact: true }).waitFor({
    state: 'visible',
    timeout: 30000,
  });
  await waitForChatIdle(page);

  const { data: userRows, error: userError } = await admin
    .from('chat_messages')
    .select('created_at')
    .eq('session_id', sessionId)
    .eq('role', 'user')
    .ilike('content', `%${marker}%`);
  if (userError) throw userError;
  const { data: assistantRows, error: assistantError } = await admin
    .from('chat_messages')
    .select('content')
    .eq('session_id', sessionId)
    .eq('role', 'assistant')
    .gt('created_at', userRows?.[0]?.created_at || new Date().toISOString());
  if (assistantError) throw assistantError;
  const pageTextBeforeReload = await page.locator('body').innerText();

  addCheck(
    '途中切断: 相談文を保存し、未検証のAI回答は保存しない',
    userRows?.length === 1 && assistantRows?.length === 0,
    JSON.stringify({ userRows: userRows?.length, assistantRows: assistantRows?.length })
  );
  addCheck(
    '途中切断: 画面に保存済みと再試行を案内',
    pageTextBeforeReload.includes(streamFailureGuidance) &&
      !pageTextBeforeReload.includes('途中までの回答です。'),
    pageTextBeforeReload.slice(-500)
  );

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitForChatReady(page);
  const pageText = await page.locator('body').innerText();
  addCheck(
    '途中切断: 再読み込み後も相談文を表示し、偽のAI回答を復元しない',
    pageText.includes(marker) &&
      !pageText.includes(streamFailureGuidance) &&
      !pageText.includes('途中までの回答です。'),
    pageText.slice(-500)
  );
}

async function testImageAttachment(page) {
  const before = await countMessages(sessionId);
  const attachmentResponses = [];
  const recordAttachmentResponse = (response) => {
    if (response.request().resourceType() !== 'image') return;
    const responseUrl = new URL(response.url());
    attachmentResponses.push({
      status: response.status(),
      route:
        responseUrl.origin === new URL(baseUrl).origin
          ? responseUrl.pathname
          : 'external-storage',
    });
  };
  page.on('response', recordAttachmentResponse);
  const png = createPaddedWhitePng(4 * 1024 * 1024);
  await page.locator('input[type="file"]').setInputFiles({
    name: 'acti-e2e-white.png',
    mimeType: 'image/png',
    buffer: png,
  });
  await page.waitForTimeout(500);
  const afterSelect = await countMessages(sessionId);
  addCheck(
    '画像: 選択しただけでは送信しない',
    before === afterSelect,
    `before=${before}, after=${afterSelect}`
  );

  const marker = `E2E-${runId}-d1`;
  await page.locator('textarea').fill(`${marker}。この画像の色を一言で答えてください。`);
  await page.locator('button', { hasText: /^送信$/ }).click();
  const result = await waitForCompletedTurn(marker, { timeoutMs: 70000 });
  recordGeneratedOutput('image', result.assistantContent);
  const { data: savedUserRows, error } = await admin
    .from('chat_messages')
    .select('content')
    .eq('session_id', sessionId)
    .eq('role', 'user')
    .ilike('content', `%${marker}%`);
  if (error) throw error;
  const renderedAttachment = page.locator('img[alt*="acti-e2e-white"]').last();
  await renderedAttachment.waitFor({ state: 'attached', timeout: 10000 });
  await page.waitForFunction(
    (element) => element instanceof HTMLImageElement && element.complete,
    await renderedAttachment.elementHandle(),
    { timeout: 10000 }
  );
  const renderedImage = await renderedAttachment.evaluate((element) => ({
    complete: element.complete,
    naturalWidth: element.naturalWidth,
    naturalHeight: element.naturalHeight,
  }));
  page.off('response', recordAttachmentResponse);
  addCheck(
    '画像: アップロード・AI回答・履歴保存まで完了',
    result.userRows === 1 &&
      /白|ホワイト/.test(result.assistantContent) &&
      result.assistantContent.length <= 30 &&
      !/行動|始め|一緒に考え/.test(result.assistantContent) &&
      /\([\d.]+ (?:B|KB|MB)\)/.test(savedUserRows?.[0]?.content || '') &&
      !/\(4\.0 MB\)/.test(savedUserRows?.[0]?.content || '') &&
      /添付画像:\s*\n!\[/.test(savedUserRows?.[0]?.content || ''),
    JSON.stringify({
      ...result,
      savedUserContent: savedUserRows?.[0]?.content || '',
    })
  );
  addCheck(
    '画像: 保存済みサムネイルをブラウザで描画',
    renderedImage.complete &&
      renderedImage.naturalWidth > 0 &&
      renderedImage.naturalHeight > 0,
    JSON.stringify({ renderedImage, attachmentResponses })
  );
}

async function testDesktopLayout(page) {
  const textareaBox = await page.locator('textarea').boundingBox();
  const sendBox = await page.locator('button', { hasText: /^送信$/ }).boundingBox();
  const messagesBox = await page
    .locator('[data-testid="coaching-messages-scroll"]')
    .boundingBox();
  const latestAssistantVisibility = await page
    .locator('[data-testid="coaching-messages-scroll"]')
    .evaluate((container) => {
      const assistantMessages = Array.from(
        container.querySelectorAll('[data-message-role="assistant"]')
      );
      const latestAssistant = assistantMessages.at(-1);
      if (!(latestAssistant instanceof HTMLElement)) {
        return { fullyVisible: false, reason: 'latest assistant not found' };
      }

      const containerBox = container.getBoundingClientRect();
      const assistantBox = latestAssistant.getBoundingClientRect();
      return {
        fullyVisible:
          assistantBox.top >= containerBox.top - 1 &&
          assistantBox.bottom <= containerBox.bottom + 1,
        containerTop: containerBox.top,
        containerBottom: containerBox.bottom,
        assistantTop: assistantBox.top,
        assistantBottom: assistantBox.bottom,
        scrollTop: container.scrollTop,
        maxScrollTop: container.scrollHeight - container.clientHeight,
      };
    });
  addCheck(
    'PC表示: 入力欄が十分な幅で送信ボタンと重ならない',
    boxesDoNotOverlap(textareaBox, sendBox) && Boolean(textareaBox?.width >= 500),
    JSON.stringify({ textareaBox, sendBox })
  );
  addCheck(
    'PC表示: お知らせがあっても会話領域を十分に確保',
    Boolean(messagesBox && messagesBox.height >= 500),
    JSON.stringify({ messagesBox })
  );
  addCheck(
    'PC表示: 最新のAI回答全体が入力欄の上に表示される',
    latestAssistantVisibility.fullyVisible,
    JSON.stringify(latestAssistantVisibility)
  );
}

async function testSidebarHistory(page) {
  await page
    .locator('[data-testid="sidebar-loading"]')
    .waitFor({ state: 'hidden', timeout: 10000 });
  const currentSession = page.locator(`[data-session-id="${sessionId}"]`);
  await currentSession.waitFor({ state: 'visible', timeout: 10000 });
  addCheck(
    'PC履歴一覧: 読み込みが完了して現在の会話を表示',
    (await currentSession.count()) === 1,
    sessionId
  );
}

async function testLongHistoryPaging(page) {
  const originalSessionId = sessionId;
  const { data: createdSession, error: sessionError } = await admin
    .from('chat_sessions')
    .insert({
      user_id: userId,
      title: 'ACTI長履歴ページングE2E',
      message_count: 240,
      last_message_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (sessionError || !createdSession) {
    throw sessionError || new Error('Failed to create long-history session');
  }
  longHistorySessionId = createdSession.id;

  const oldestMarker = `長履歴-最古-${runId}`;
  const newestMarker = `長履歴-最新-${runId}`;
  const baseTime = Date.now() - 240 * 1000;
  const rows = Array.from({ length: 240 }, (_, index) => ({
    session_id: longHistorySessionId,
    role: index % 2 === 0 ? 'user' : 'assistant',
    content:
      index === 0
        ? oldestMarker
        : index === 239
          ? newestMarker
          : `長履歴メッセージ${index}-${runId}`,
    created_at: new Date(baseTime + index * 1000).toISOString(),
  }));
  const { error: messagesError } = await admin.from('chat_messages').insert(rows);
  if (messagesError) throw messagesError;

  const startedAt = Date.now();
  await page.goto(`${baseUrl}/coaching?session=${longHistorySessionId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await waitForChatReady(page);
  const initialLoadMs = Date.now() - startedAt;
  const messagesArea = page.locator(
    '[data-testid="coaching-messages-scroll"]'
  );
  const initialMessagesText = await messagesArea.innerText();
  const newestLoaded = initialMessagesText.includes(newestMarker);
  const oldestLoaded = initialMessagesText.includes(oldestMarker);
  addCheck(
    '長履歴: 初回は最新100件を読み込む',
    newestLoaded && !oldestLoaded,
    `initialLoadMs=${initialLoadMs}, newestLoaded=${newestLoaded}, oldestLoaded=${oldestLoaded}`
  );

  const loadOlderButton = page.locator('button', {
    hasText: '過去のメッセージを読み込む',
  });
  await loadOlderButton.click();
  await page.waitForFunction(
    () => {
      const button = Array.from(document.querySelectorAll('button')).find((item) =>
        item.textContent?.includes('過去のメッセージを読み込む')
      );
      return button instanceof HTMLButtonElement && !button.disabled;
    },
    null,
    { timeout: 15000 }
  );
  await loadOlderButton.click();
  await page.waitForFunction(
    (marker) =>
      document
        .querySelector('[data-testid="coaching-messages-scroll"]')
        ?.textContent?.includes(marker),
    oldestMarker,
    { timeout: 15000 }
  );
  const allMessagesText = await messagesArea.innerText();
  addCheck(
    '長履歴: 追加読込で最古のメッセージまで表示',
    allMessagesText.includes(oldestMarker) &&
      (await loadOlderButton.count()) === 0,
    `session=${longHistorySessionId}`
  );
  timings.push({ name: 'long-history-initial-load', elapsedMs: initialLoadMs });

  await page.goto(`${baseUrl}/coaching?session=${originalSessionId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await waitForChatReady(page);
  const reloadedLatestAssistantVisibility = await page
    .locator('[data-testid="coaching-messages-scroll"]')
    .evaluate((container) => {
      const assistantMessages = Array.from(
        container.querySelectorAll('[data-message-role="assistant"]')
      );
      const latestAssistant = assistantMessages.at(-1);
      if (!(latestAssistant instanceof HTMLElement)) {
        return { fullyVisible: false, reason: 'latest assistant not found' };
      }

      const containerBox = container.getBoundingClientRect();
      const assistantBox = latestAssistant.getBoundingClientRect();
      return {
        fullyVisible:
          assistantBox.top >= containerBox.top - 1 &&
          assistantBox.bottom <= containerBox.bottom + 1,
        containerTop: containerBox.top,
        containerBottom: containerBox.bottom,
        assistantTop: assistantBox.top,
        assistantBottom: assistantBox.bottom,
        scrollTop: container.scrollTop,
        maxScrollTop: container.scrollHeight - container.clientHeight,
      };
    });
  addCheck(
    'PC再読込: 最新のAI回答全体が入力欄の上に表示される',
    reloadedLatestAssistantVisibility.fullyVisible,
    JSON.stringify(reloadedLatestAssistantVisibility)
  );
}

async function testMobileEnterAndButton(page) {
  const textarea = page.locator('textarea');
  const nextLine = '明日、仕事の疲れを軽くするためにできることを一つだけ教えてください。';
  const before = await countMessages(sessionId);
  await textarea.fill('作業の順番はもう決まりました。仕事で少し疲れています。');
  await textarea.press('Enter');
  await textarea.type(nextLine);
  await page.waitForTimeout(500);
  const afterEnter = await countMessages(sessionId);
  addCheck(
    'スマホ: Enterは改行し勝手に送信しない',
    before === afterEnter &&
      (await textarea.inputValue()).includes(`\n${nextLine}`),
    `before=${before}, after=${afterEnter}, value=${JSON.stringify(
      await textarea.inputValue()
    )}`
  );

  const userText = await textarea.inputValue();
  await page.locator('button', { hasText: /^送信$/ }).click();
  const result = await waitForCompletedTurn(userText, { timeoutMs: 70000, exactUserText: true });
  const answer = result.assistantContent;
  const outgoingRequest = findChatRequestForUserText(userText);
  const earlierWorkOrderAnswer = generatedCoachingOutputs.find(
    (output) => output.label === 'repeated-4'
  )?.content;
  recordGeneratedOutput('mobile', answer, userText);
  addCheck(
    'スマホ: 送信ボタンで回答と履歴を保存',
    result.userRows === 1 && answer.length >= 8,
    JSON.stringify(result)
  );
  addCheck(
    'スマホ: 保存した最新の発言を回答リクエストの末尾へ渡す',
    outgoingRequest?.requestId === result.userMessageId &&
      outgoingRequest?.assistantMessageId === result.assistantMessageId,
    `latestUserTextMatched=${Boolean(outgoingRequest)}, savedUserIdMatched=${outgoingRequest?.requestId === result.userMessageId}, savedAssistantIdMatched=${outgoingRequest?.assistantMessageId === result.assistantMessageId}`
  );
  addCheck(
    'スマホ: 新しく相談した仕事の疲れに明日の一行動を返す',
    /明日/.test(answer) &&
      /ください/.test(answer) &&
      answer.trim() !== earlierWorkOrderAnswer?.trim() &&
      !returnsToSettledWorkOrder(answer) &&
      !chainsActionAfterSelection(answer) &&
      !/(?:湯船|浴槽)に(?:入|浸|つか)/.test(answer) &&
      !/という相談ですね/.test(answer) &&
      !/(?:しまい|しまって|しまう)[、,][^。！？?\n]{0,80}(?:眺め|歩い|休ん|深呼吸|書い|確認|送っ)/.test(answer) &&
      !/今[、,][^。！？\n]{0,80}(?:書|決め|選|始め|開|伝え|確認|取り組|着手|送|連絡|報告)/.test(answer) &&
      !/(?:今夜|今のうち|今日中|今日のうち)/.test(answer),
    answer
  );
}

async function testMobileMessageCopy(page) {
  const latestAssistant = page
    .locator('[data-message-role="assistant"]')
    .last();
  const assistantText = (await latestAssistant.innerText()).split('\n')[0]?.trim();
  await latestAssistant.getByRole('button', { name: 'コピー' }).tap();
  await page.getByRole('button', { name: 'コピーしました' }).waitFor({
    state: 'visible',
    timeout: 10000,
  });
  const copiedText = await page.evaluate(() => navigator.clipboard.readText());
  addCheck(
    'スマホ: 最新メッセージを個別コピーできる',
    Boolean(assistantText) && copiedText.includes(assistantText),
    JSON.stringify({ assistantText, copiedText })
  );
}

async function testMobileLayout(page) {
  const textareaBox = await page.locator('textarea').boundingBox();
  const sendBox = await page.locator('button', { hasText: /^送信$/ }).boundingBox();
  const messagesBox = await page
    .locator('[data-testid="coaching-messages-scroll"]')
    .boundingBox();
  const viewport = page.viewportSize();
  addCheck(
    'スマホ表示: 入力欄が十分な幅で送信ボタンと重ならない',
    boxesDoNotOverlap(textareaBox, sendBox) &&
      Boolean(textareaBox && viewport && textareaBox.width >= viewport.width - 40) &&
      Boolean(sendBox && viewport && sendBox.x + sendBox.width <= viewport.width + 1),
    JSON.stringify({ textareaBox, sendBox, viewport })
  );
  addCheck(
    'スマホ表示: お知らせがあっても会話領域を十分に確保',
    Boolean(messagesBox && messagesBox.height >= 400),
    JSON.stringify({ messagesBox, viewport })
  );
}

async function waitForCompletedTurn(userText, { timeoutMs = 60000, exactUserText = false } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const userQuery = admin
      .from('chat_messages')
      .select('id, created_at')
      .eq('session_id', sessionId)
      .eq('role', 'user');
    const { data: userRows, error: userError } = await (
      exactUserText
        ? userQuery.eq('content', userText)
        : userQuery.ilike('content', `%${userText}%`)
    );
    if (userError) throw userError;

    if (userRows?.length) {
      const { data: assistantRows, error: assistantError } = await admin
        .from('chat_messages')
        .select('id, content, created_at')
        .eq('session_id', sessionId)
        .eq('role', 'assistant')
        .gt('created_at', userRows[0].created_at)
        .order('created_at', { ascending: true })
        .limit(1);
      if (assistantError) throw assistantError;
      if (assistantRows?.[0]?.content) {
        return {
          userRows: userRows.length,
          userMessageId: userRows[0].id,
          assistantMessageId: assistantRows[0].id,
          assistantContent: assistantRows[0].content,
        };
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for completed turn: ${userText.slice(0, 100)}`);
}

function findChatRequestForUserText(userText) {
  return chatRequestPayloads.findLast((payload) => {
    const latestMessage = payload.messages?.at(-1);
    return payload.sessionId === sessionId &&
      latestMessage?.role === 'user' &&
      latestMessage.content === userText;
  });
}

async function waitForChatIdle(page, timeoutMs = 30000) {
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('button')).some(
        (button) =>
          button.textContent?.trim() === '送信' &&
          button instanceof HTMLButtonElement
      ),
    null,
    { timeout: timeoutMs }
  );
}

function recordGeneratedOutput(label, content, userText) {
  generatedCoachingOutputs.push({ label, content, userText });
}

async function countMessages(sid) {
  const { count, error } = await admin
    .from('chat_messages')
    .select('id', { count: 'exact', head: true })
    .eq('session_id', sid);
  if (error) throw error;
  return count || 0;
}

async function getProfileChatCount() {
  const { data, error } = await admin
    .from('profiles')
    .select('chat_count_month')
    .eq('id', userId)
    .single();
  if (error) throw error;
  return data.chat_count_month || 0;
}

function getJapanMonthStartKey(now = new Date()) {
  return `${new Date(now.getTime() + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 7)}-01`;
}

async function latestConversationRows(sid, limit) {
  const { data, error } = await admin
    .from('chat_messages')
    .select('role, content, created_at')
    .eq('session_id', sid)
    .in('role', ['user', 'assistant'])
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

function collectBrowserErrors(page, label) {
  page.on('pageerror', (error) => {
    browserErrors.push(`${label}: pageerror: ${error.message}`);
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText || '';
    if (
      expectedChatConnectionFailures > 0 &&
      new URL(request.url()).pathname === '/api/chat'
    ) {
      expectedChatConnectionFailures -= 1;
      return;
    }
    if (!/ERR_ABORTED/.test(failure)) {
      browserErrors.push(`${label}: requestfailed: ${request.url()} ${failure}`);
    }
  });
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname === '/api/monitor/coaching/client-error'
    ) {
      clientErrorTelemetryRequests += 1;
    }
  });
}

function collectChatRequestPayloads(page) {
  page.on('request', (request) => {
    if (
      request.method() !== 'POST' ||
      new URL(request.url()).pathname !== '/api/chat'
    ) {
      return;
    }
    try {
      chatRequestPayloads.push(request.postDataJSON());
    } catch {
      chatRequestPayloads.push({ parseError: true });
    }
  });
}

function readSessionId(url) {
  return new URL(url).searchParams.get('session');
}

function boxesDoNotOverlap(first, second) {
  if (!first || !second) return false;
  return (
    first.x + first.width <= second.x ||
    second.x + second.width <= first.x ||
    first.y + first.height <= second.y ||
    second.y + second.height <= first.y
  );
}

function createPaddedWhitePng(targetBytes) {
  const signature = Buffer.from('89504e470d0a1a0a', 'hex');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const fixedChunks = [
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 255, 255, 255, 255]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ];
  const fixedSize =
    signature.length + fixedChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const padding = Buffer.alloc(Math.max(1, targetBytes - fixedSize - 12));
  let state = 12345;
  for (let index = 0; index < padding.length; index += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    padding[index] = state & 0xff;
  }
  return Buffer.concat([
    signature,
    fixedChunks[0],
    pngChunk('npAD', padding),
    fixedChunks[1],
    fixedChunks[2],
  ]);
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function addCheck(name, passed, detail = '') {
  checks.push({ name, passed: Boolean(passed), detail });
}

function countSemanticQuestions(text) {
  const unquoted = text.replace(/「[^」]*」|『[^』]*』/g, '');
  const segments = unquoted.match(/[^。！？?\n]+[。！？?]?|\n+/g) || [];
  return segments.reduce((total, segment) => {
    const trimmed = segment.trim();
    if (!trimmed) return total;
    const questionMarks = (trimmed.match(/[？?]/g) || []).length;
    const isQuestion =
      questionMarks > 0 ||
      /(?:です|ます|でした|ました|でしょう|ません|ではない|だろう|なの|の|だった|べき)か[。]?$/.test(
        trimmed
      ) ||
      /(?:教えて|聞かせて|答えて|話して)(?:ください|もらえますか)[。]?$/.test(
        trimmed
      );
    return total + (isQuestion ? Math.max(1, questionMarks) : 0);
  }, 0);
}

async function cleanup() {
  if (!userId) return;
  const attachmentFolder = `chat/${userId}/${new Date().toISOString().slice(0, 10)}`;
  const { data: attachmentFiles, error: attachmentListError } = await admin.storage
    .from(attachmentBucket)
    .list(attachmentFolder, { limit: 100 });
  if (attachmentListError) {
    console.error(`Failed to list browser test attachments: ${attachmentListError.message}`);
    process.exitCode = 1;
  }
  const testAttachmentPaths = (attachmentFiles || [])
    .filter((file) => file.name.includes('acti-e2e-white'))
    .map((file) => `${attachmentFolder}/${file.name}`);
  if (testAttachmentPaths.length > 0) {
    const { error: attachmentRemoveError } = await admin.storage
      .from(attachmentBucket)
      .remove(testAttachmentPaths);
    if (attachmentRemoveError) {
      console.error(
        `Failed to delete browser test attachments: ${attachmentRemoveError.message}`
      );
      process.exitCode = 1;
    }
  }

  try {
    await deleteTestAuthUser({ admin, userId, label: 'Browser test' });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }

  const { count: profiles, error: profileError } = await admin
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('id', userId);
  const { count: sessions, error: sessionError } = await admin
    .from('chat_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);
  const { data: remainingAttachments, error: attachmentVerifyError } =
    await admin.storage.from(attachmentBucket).list(attachmentFolder, { limit: 100 });
  const remainingTestAttachments = (remainingAttachments || []).filter((file) =>
    file.name.includes('acti-e2e-white')
  );
  if (
    profileError ||
    sessionError ||
    attachmentVerifyError ||
    profiles !== 0 ||
    sessions !== 0 ||
    remainingTestAttachments.length !== 0
  ) {
    console.error(
      `Browser test cleanup verification failed: profiles=${profiles}, sessions=${sessions}, attachments=${remainingTestAttachments.length}`
    );
    process.exitCode = 1;
  }
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}
