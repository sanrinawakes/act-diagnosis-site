import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { deleteTestAuthUser } from './lib/test-account-cleanup.mjs';

const args = new Map(process.argv.slice(2).map(v => v.replace(/^--/, '').split('=')));
const base = args.get('base') || 'https://act-diagnosis-site.vercel.app';
const baseline = args.get('baseline') === 'true';
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const email = `codex-voice-${randomUUID()}@example.com`, password = `Voice-${randomUUID()}-9!`;
const checks = [], errors = [];
let userId, browser;
const check = (name, passed) => { checks.push({ name, passed: Boolean(passed) }); if (!passed) throw Error(name); };
try {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error || Error('test_user_missing');
  userId = data.user.id;
  const { error: p } = await admin.from('profiles').upsert({ id: userId, email, display_name: '音声入力検証', role: 'member', is_active: true, subscription_status: 'active', subscribed_at: new Date().toISOString(), awakes_access_started_at: new Date().toISOString(), awakes_access_expires_at: new Date(Date.now() + 86400000).toISOString(), chat_count_month: 0 });
  if (p) throw p;
  browser = await chromium.launch({ headless: true });
  for (const mobile of baseline ? [false] : [false, true]) {
    const label = mobile ? 'mobile' : 'desktop';
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, isMobile: mobile, hasTouch: mobile, locale: 'ja-JP' });
    await context.addInitScript(() => {
      window.__voiceCount = 0;
      window.__voiceScenario = 'denied';
      class Recognition {
        start() {
          window.__voiceCount++;
          window.__voiceRecognition = this;
          if (window.__voiceScenario === 'throw') throw Error('start failed');
          queueMicrotask(() => {
            if (window.__voiceScenario === 'denied') this.onerror?.({ error: 'not-allowed' });
            else if (window.__voiceScenario === 'network') this.onerror?.({ error: 'network' });
            else this.onstart?.();
          });
        }
        stop() { this.onend?.(); }
        abort() {}
      }
      window.SpeechRecognition = Recognition;
      window.webkitSpeechRecognition = undefined;
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${base}/login?redirect=${encodeURIComponent('/coaching?new=1')}`, { waitUntil: 'domcontentloaded' });
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await Promise.all([page.waitForURL(/\/coaching/, { timeout: 30000 }), page.locator('button[type="submit"]').click()]);
    const input = page.locator('textarea');
    await input.waitFor({ timeout: 30000 });
    await page.waitForFunction(() => !document.querySelector('textarea')?.disabled, null, { timeout: 30000 });
    await page.waitForURL(/session=[a-f0-9-]{36}/, { timeout: 30000 });
    await input.fill('入力済みの文章');
    await page.getByRole('button', { name: '音声入力', exact: true }).click();
    if (baseline) {
      await page.waitForFunction(() => window.__voiceCount === 1);
      // Original code clears the state without rendering any explanation.
      check('baseline_reproduced_permission_error_has_no_feedback', await page.getByRole('alert').filter({ hasText: 'マイクの使用が許可されていません' }).count() === 0 && await input.inputValue() === '入力済みの文章');
      await context.close();
      continue;
    }
    await page.getByRole('alert').filter({ hasText: 'マイクの使用が許可されていません' }).waitFor({ timeout: 5000 });
    check(`${label}: permission_denied_preserves_typed_input`, await input.inputValue() === '入力済みの文章');
    await page.evaluate(() => { window.__voiceScenario = 'success'; });
    await page.getByRole('button', { name: '音声入力', exact: true }).click();
    await page.getByText('聞き取り中です。', { exact: false }).waitFor();
    await page.evaluate(() => window.__voiceRecognition.onresult({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: '途中の音声' } }] }));
    check(`${label}: interim_is_not_submitted`, await input.inputValue() === '入力済みの文章');
    await page.evaluate(() => window.__voiceRecognition.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: '確定した音声' } }] }));
    await page.waitForFunction(() => document.querySelector('textarea')?.value === '入力済みの文章 確定した音声');
    check(`${label}: final_transcript_appended_once`, await input.inputValue() === '入力済みの文章 確定した音声');
    await page.getByRole('button', { name: '音声入力を停止', exact: true }).click();
    await page.getByRole('button', { name: '音声入力', exact: true }).waitFor();
    for (const [scenario, text] of [['network', '音声認識サービスに接続できませんでした'], ['throw', '音声入力を開始できませんでした']]) {
      await page.evaluate(s => { window.__voiceScenario = s; }, scenario);
      await page.getByRole('button', { name: '音声入力', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: text }).waitFor();
      check(`${label}: ${scenario}_error_visible`, true);
    }
    await page.evaluate(() => { window.SpeechRecognition = undefined; });
    await page.getByRole('button', { name: '音声入力', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: '音声入力を利用できません' }).waitFor();
    check(`${label}: unsupported_has_fallback_instructions`, true);
    check(`${label}: no_horizontal_overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.screenshot({ path: `/private/tmp/acti-microphone-${label}.png`, fullPage: false });
    await context.close();
  }
  check('no_unhandled_browser_errors', errors.length === 0);
} catch (error) {
  errors.push(error.message); process.exitCode = 1;
} finally {
  await browser?.close();
  if (userId) {
    try {
      const { data: sessions, error } = await admin.from('chat_sessions').select('id').eq('user_id', userId);
      if (error) throw error;
      const ids = (sessions || []).map(s => s.id);
      await deleteTestAuthUser({ admin, userId, label: 'Voice input test' });
      for (const [table, column, values] of [['profiles', 'id', [userId]], ['chat_sessions', 'user_id', [userId]], ['chat_messages', 'session_id', ids]]) {
        const r = values.length ? await admin.from(table).select('id', { count: 'exact', head: true }).in(column, values) : { count: 0 };
        check(`cleanup_${table}_zero`, !r.error && r.count === 0);
      }
    } catch (e) { errors.push(e.message); process.exitCode = 1; }
  }
  console.log(JSON.stringify({ base, baseline, summary: { passed: checks.filter(c => c.passed).length, failed: checks.filter(c => !c.passed).length }, checks, errors, physicalMicrophoneVerified: false }, null, 2));
}
