import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { deleteTestAuthUser } from './lib/test-account-cleanup.mjs';

const args = new Map(process.argv.slice(2).map((arg) => {
  const match = /^--(base|deployment-id|commit|screenshots)=(.+)$/.exec(arg);
  assert(match, 'Expected --base, --deployment-id, --commit or --screenshots');
  return [match[1], match[2]];
}));
const base = new URL(args.get('base') ?? 'https://act-diagnosis-site.vercel.app');
const deploymentId = args.get('deployment-id');
const commit = args.get('commit');
const site = 'act-diagnosis-site.vercel.app';
const production = base.hostname === site;
const preview = /^act-diagnosis-site-[a-z0-9]+-sanrinawakes-projects\.vercel\.app$/.test(base.hostname);
const navigatorPath = '/awakes-navigator';
const supabaseUrl = requiredEnv('NEXT_PUBLIC_SUPABASE_URL');
const serviceRole = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
const observerToken = requiredEnv('VERCEL_OBSERVER_TOKEN');
const previewAccess = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
assert(base.href === `${base.origin}/` && base.protocol === 'https:' && (production || preview), 'Expected an exact ACTI HTTPS root');
assert(/^dpl_[A-Za-z0-9]+$/.test(deploymentId ?? '') && /^[0-9a-f]{40}$/i.test(commit ?? ''), 'Exact deployment ID and commit are required');
assert(supabaseUrl.replace(/\/$/, '') === 'https://yszqmhgicggyrnmcqlde.supabase.co', 'Unexpected ACTI Supabase project');

const screenshotsDirectory = args.get('screenshots') ? resolve(args.get('screenshots')) : undefined;
if (screenshotsDirectory) {
  const repo = fileURLToPath(new URL('../', import.meta.url));
  const location = relative(repo, screenshotsDirectory);
  assert(location === '..' || location.startsWith(`..${sep}`) || isAbsolute(location), 'Save screenshots outside the repository');
}
const runId = randomUUID();
const report = { deploymentId, commit, base: base.origin, runId, startedAt: new Date().toISOString(), checks: [], officialLinksByInterest: {}, cleanup: [], screenshots: [] };
const fetchWithTimeout = (url, options) => fetch(url, { ...options, signal: options?.signal ?? AbortSignal.timeout(20_000) });
const supabase = createClient(supabaseUrl, serviceRole, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: fetchWithTimeout },
});
const attempts = [];
const pageErrors = [];
const protectedHeading = 'AWAKES会員向けの講座ナビです';
const findButton = '講座を探す';
const choicesName = '関心のあるテーマ';
const resultsName = 'おすすめの講座';
const restrictedCourseMarker = '2AHI63VF';
let browser;

try {
  const deployment = await readDeployment(deploymentId);
  assert(deployment.id === deploymentId && deployment.readyState === 'READY' && deployment.meta?.githubCommitSha === commit, 'Deployment and commit did not match');
  assert(/^act-diagnosis-site-[a-z0-9]+-sanrinawakes-projects\.vercel\.app$/.test(deployment.url), 'Unexpected Vercel project URL');
  if (production) {
    const alias = await readDeployment(site);
    assert(deployment.target === 'production' && alias.id === deploymentId, 'Production alias points to another deployment');
  } else {
    assert([null, undefined, 'preview'].includes(deployment.target) && deployment.url === base.hostname, 'Preview hostname is not the selected immutable deployment');
  }
  report.checks.push('Deployment identity and ACTI database scope verified');
  browser = await chromium.launch({ headless: true });
  if (screenshotsDirectory) await mkdir(screenshotsDirectory, { recursive: true });

  await withPage('guest', false, async (page) => {
    const response = await page.request.get(new URL(navigatorPath, base).href, { maxRedirects: 0 });
    assert(response.status() >= 300 && response.status() < 400);
    assert(!(await response.text()).includes(restrictedCourseMarker), 'Guest response contained course data');
    await page.goto(new URL(navigatorPath, base).href);
    await page.waitForURL((url) => url.origin === base.origin && url.pathname === '/login' && url.searchParams.get('redirect') === navigatorPath);
    assert.equal(await page.getByRole('group', { name: choicesName }).count(), 0);
    report.checks.push('Guest went to login with a same-origin return path');
  });

  const activeUntil = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
  const expiredAt = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  const member = await fixture('active', { subscription_status: 'active', is_active: true, awakes_access_expires_at: activeUntil });
  const expired = await fixture('expired', { subscription_status: 'active', is_active: true, awakes_access_expires_at: expiredAt });
  const diagnosis = await fixture('diagnosis', { subscription_status: 'none', is_active: false, paid_test_credits: 1 });

  for (const account of [expired, diagnosis]) {
    await withPage(account.label, false, async (page) => {
      await login(page, account);
      const response = await page.request.get(new URL(navigatorPath, base).href);
      assert(response.ok() && !(await response.text()).includes(restrictedCourseMarker), 'Ineligible response contained course data');
      await page.getByRole('heading', { name: protectedHeading }).waitFor();
      assert.equal(await page.getByRole('group', { name: choicesName }).count(), 0);
      assert.equal(await page.getByRole('link', { name: 'AWAKES会員情報を紐付ける' }).getAttribute('href'), '/claim-subscription');
      await page.goto(new URL('/dashboard', base).href);
      await page.getByRole('heading', { name: /^Codex講座ナビE2E/ }).waitFor();
      assert.equal(await page.locator(`a[href="${navigatorPath}"]`).count(), 0);
      report.checks.push(`${account.label}: authenticated account without an active AWAKES entitlement was denied`);
    });
  }

  for (const [label, mobile] of [['PC', false], ['mobile', true]]) {
    await withPage(label, mobile, async (page) => {
      await login(page, member);
      if (!mobile) {
        const response = await page.request.get(new URL(navigatorPath, base).href);
        const cacheControl = response.headers()['cache-control'] ?? '';
        assert(response.ok() && /\bno-store\b/i.test(cacheControl), 'Active member response was cacheable');
        assert((await response.text()).includes(restrictedCourseMarker), 'Member response was missing course data');
        report.checks.push('Eligible course data was in the authenticated response with no-store caching');
      }
      const options = page.getByRole('group', { name: choicesName }).getByRole('radio');
      const find = page.getByRole('button', { name: findButton });
      const results = page.getByRole('region', { name: resultsName });
      await options.first().waitFor();

      if (!mobile) {
        await page.goto(new URL('/dashboard', base).href);
        const entry = page.locator(`a[href="${navigatorPath}"]`);
        await entry.waitFor();
        await Promise.all([
          page.waitForURL((url) => url.origin === base.origin && url.pathname === navigatorPath),
          entry.click(),
        ]);
        await options.first().waitFor();
        report.checks.push('Dashboard link opened the actual navigator for an eligible member');
      }

      assert(await options.count() >= 2 && await find.isVisible());
      assert.equal(await results.count(), 0);
      if (await find.isEnabled()) await find.click();
      assert.equal(await results.count(), 0);
      report.checks.push(`${label}: eligible member starts with an empty selection and no result`);

      const writes = [];
      page.on('request', (request) => {
        if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method())) writes.push(request.method());
      });

      await options.first().check();
      if (mobile) {
        const button = await find.boundingBox();
        const screenHeight = await page.evaluate(() => window.innerHeight);
        assert(button && button.y >= 0 && button.y + button.height <= screenHeight + 1, 'Mobile submit is below the visible area after selecting the first theme');
        report.checks.push('mobile: first selection can be submitted without scrolling to the end of the list');
      }
      await find.click();
      const firstLinks = await checkResults(results);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Page overflowed the viewport');
      if (screenshotsDirectory) {
        const path = join(screenshotsDirectory, `awakes-navigator-${label}-${runId}.png`);
        await page.screenshot({ path, fullPage: true });
        report.screenshots.push(path);
      }
      report.checks.push(`${label}: first choice showed ${firstLinks.length} valid official course link(s) with no horizontal overflow`);

      await options.nth(1).check();
      await results.waitFor({ state: 'hidden' });
      await find.click();
      const secondLinks = await checkResults(results);
      assert.notDeepEqual(secondLinks, firstLinks, 'Changing interests did not change results');
      report.checks.push(`${label}: changing the interest cleared stale results and produced different official links`);

      await page.getByRole('button', { name: '選び直す' }).click();
      await results.waitFor({ state: 'hidden' });
      assert.equal(await page.getByRole('radio', { checked: true }).count(), 0);
      assert(await options.first().evaluate((radio) => document.activeElement === radio), 'Reset did not return focus to the first option');
      report.checks.push(`${label}: reset cleared the result and returned focus to the first option`);

      await options.first().check();
      await find.click();
      assert.deepEqual(await checkResults(results), firstLinks, 'Identical interest selected different courses after reset');
      await page.reload();
      await options.first().waitFor();
      assert.equal(await page.getByRole('radio', { checked: true }).count(), 0);
      assert.equal(await results.count(), 0);
      assert.deepEqual(writes, [], 'Selection, submission, reset or reload triggered a write request');
      report.checks.push(`${label}: repeat gave the same links; reload cleared interests without a write`);

      if (!mobile) {
        for (const option of await options.all()) {
          const value = await option.getAttribute('value');
          assert(value && !Object.hasOwn(report.officialLinksByInterest, value), 'Interest values must be distinct');
          await option.check();
          await find.click();
          report.officialLinksByInterest[value] = await checkResults(results);
        }
        assert.deepEqual(writes, [], 'A recommendation required a write request');
        report.checks.push(`PC: verified grounded link shape for all ${Object.keys(report.officialLinksByInterest).length} interests`);
      }
    });
  }
  assert.deepEqual(pageErrors, []);
  report.checks.push('Browser JavaScript errors: 0');
} catch (error) {
  report.error = safeMessage(error);
  process.exitCode = 1;
} finally {
  try {
    await browser?.close();
  } catch (error) {
    report.browserCleanupError = safeMessage(error);
    process.exitCode = 1;
  }
  for (const account of attempts) {
    try {
      await cleanup(account);
    } catch (error) {
      report.cleanup.push({ label: account.label, id: account.id, error: safeMessage(error) });
      process.exitCode = 1;
    }
  }
  report.finishedAt = new Date().toISOString();
  report.ok = process.exitCode !== 1;
  console.log(JSON.stringify(report, null, 2));
}

function requiredEnv(name) {
  assert(process.env[name], `${name} is required`);
  return process.env[name];
}

async function readDeployment(selector) {
  const url = new URL(`/v13/deployments/${selector}`, 'https://api.vercel.com');
  url.searchParams.set('teamId', 'team_H7RDZStJJtoqfh7pJ0OU4l5G');
  const response = await fetch(url, { headers: { Authorization: `Bearer ${observerToken}` }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  assert(response.ok, `Could not confirm Vercel deploy identity (HTTP ${response.status})`);
  return response.json();
}

async function withPage(label, mobile, run) {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 };
  const context = await browser.newContext({ viewport, screen: viewport, isMobile: mobile, hasTouch: mobile, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  try {
    const loginUrl = new URL('/login', base).href;
    const direct = await context.request.get(loginUrl, { maxRedirects: 0 });
    if (!direct.ok()) {
      assert(!production && previewAccess, 'Expected a live login page or authorized Preview access');
      const bootstrap = await context.request.get(loginUrl, { maxRedirects: 0, headers: {
        'x-vercel-protection-bypass': previewAccess,
        'x-vercel-set-bypass-cookie': 'true',
      } });
      const originCookie = (await context.cookies(loginUrl)).some((cookie) => cookie.domain === base.hostname && cookie.secure && cookie.httpOnly);
      assert(bootstrap.status() < 400 && originCookie, `Preview did not issue an origin cookie (HTTP ${bootstrap.status()})`);
      const ready = await context.request.get(loginUrl, { maxRedirects: 0 });
      assert(ready.ok(), `Preview cookie could not open login (HTTP ${ready.status()})`);
    }
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(`${label}: ${safeMessage(error)}`));
    return await run(page);
  } finally {
    await context.close();
  }
}

async function login(page, account) {
  const url = new URL('/login', base);
  url.searchParams.set('redirect', navigatorPath);
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(account.email);
  await page.locator('#password').fill(account.password);
  await Promise.all([
    page.waitForURL((destination) => destination.origin === base.origin && destination.pathname === navigatorPath),
    page.locator('button[type="submit"]').click(),
  ]);
}

async function checkResults(region) {
  await region.waitFor();
  const courseCount = await region.getByRole('listitem').count();
  const links = await region.getByRole('link').evaluateAll((anchors) => anchors.map((anchor) => anchor.href));
  assert(courseCount >= 1 && courseCount <= 3 && links.length === courseCount && new Set(links).size === courseCount);
  for (const href of links) {
    const url = new URL(href);
    const memberCourse = url.origin === 'https://awakes1.tokyo' &&
      url.pathname === '/sp/EPF3130F/ZegCYNDX/member/page.html' &&
      /^\?id=[A-Za-z0-9]{8}$/.test(url.search);
    assert(memberCourse && !url.username && !url.password && !url.hash, `Unexpected course link: ${href}`);
  }
  return links;
}

async function fixture(label, access) {
  const email = `codex-awakes-navigator-${label}-${runId}@example.com`;
  const password = `AwakesNavigator-${randomUUID()}-9a!`;
  const displayName = 'Codex講座ナビE2E';
  const account = { email, password, label };
  attempts.push(account);
  const created = await supabase.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: displayName, acti_awakes_navigator_fixture: runId } });
  assert(!created.error && created.data.user?.email === email && created.data.user.user_metadata?.acti_awakes_navigator_fixture === runId, `${label} synthetic Auth fixture could not be identified`);
  account.id = created.data.user.id;
  const { error } = await supabase.from('profiles').upsert({ id: account.id, email, display_name: displayName, role: 'member', ...access });
  assert(!error, `${label} synthetic member profile could not be set`);
  return account;
}

async function count(table, column, value) {
  const { count: matches, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(column, value);
  assert(!error && typeof matches === 'number', `Could not verify ${table} cleanup`);
  return matches;
}

async function cleanup(account) {
  // Recover a known synthetic user even if creation committed but its response was lost.
  if (!account.id) {
    const { data, error } = await supabase.from('profiles').select('id').eq('email', account.email).maybeSingle();
    assert(!error && data?.id, `${account.label} fixture creation could not be reconciled`);
    const { data: auth, error: authError } = await supabase.auth.admin.getUserById(data.id);
    assert(!authError && auth.user?.email === account.email && auth.user.user_metadata?.acti_awakes_navigator_fixture === runId, 'Recovered fixture identity did not match');
    account.id = data.id;
  }
  await deleteTestAuthUser({ admin: supabase, userId: account.id, label: `${account.label} navigator fixture` });
  const [profiles, sessions, diagnoses, attachments] = await Promise.all([
    count('profiles', 'id', account.id), count('chat_sessions', 'user_id', account.id), count('diagnosis_results', 'user_id', account.id),
    supabase.storage.from('acti-attachments').list(`chat/${account.id}`, { limit: 1 }),
  ]);
  assert(!attachments.error && profiles === 0 && sessions === 0 && diagnoses === 0 && attachments.data.length === 0, `${account.label} fixture data remained after cleanup`);
  report.cleanup.push({ label: account.label, id: account.id, auth: 0, profiles, sessions, diagnoses, attachments: attachments.data.length });
}

function safeMessage(error) {
  const sensitive = [observerToken, serviceRole, previewAccess, ...attempts.flatMap((account) => [account.password, account.email])];
  return sensitive.filter(Boolean).reduce((message, value) => message.replaceAll(value, '[redacted]'), String(error?.message ?? error));
}
