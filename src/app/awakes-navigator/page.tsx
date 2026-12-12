import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AWAKES_MEMBER_COURSES_URL, AWAKES_NAVIGATOR_INTERESTS, getAwakesCourseRecommendations } from '@/lib/awakes-navigator';
import { hasActiveAwakesAccess } from '@/lib/coaching-access';
import { createServerClient } from '@/lib/supabase-server';
import Navigator from './Navigator';

export const metadata: Metadata = {
  title: 'AWAKESナビBot | 講座案内',
  description: '関心のあるテーマからAWAKESの講座を探せます。',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function AwakesNavigatorPage() {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) redirect('/login?redirect=%2Fawakes-navigator');

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('subscription_status,is_active,awakes_access_expires_at')
    .eq('id', user.id)
    .maybeSingle();

  return (
    <div className="min-h-screen bg-[#fff9f1] text-[#322714]">
      <header className="border-b border-[#e7d8c6] bg-white/70">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-8">
          <a href={AWAKES_MEMBER_COURSES_URL} aria-label="AWAKESの講座一覧" className="text-base font-bold tracking-widest text-[#7b3b22]">
            AWAKES
          </a>
          <a href={AWAKES_MEMBER_COURSES_URL} className="rounded text-sm font-medium underline decoration-[#b36f50] underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7b3b22]">
            講座一覧を見る
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="mb-3 text-3xl font-bold leading-tight tracking-tight sm:text-5xl">AWAKESナビBot</h1>

        {error ? (
          <section aria-labelledby="awakes-access-error" className="mt-8 max-w-2xl rounded-2xl border border-[#e7d8c6] bg-white px-5 py-7 sm:px-8">
            <h2 id="awakes-access-error" className="text-xl font-bold">会員情報を確認できませんでした</h2>
            <p className="mt-3 text-sm leading-7 text-[#564633]">時間をおいて、もう一度開いてください。</p>
            <a href="/awakes-navigator" className="mt-4 inline-block rounded font-semibold text-[#7b3b22] underline underline-offset-4">もう一度開く</a>
          </section>
        ) : hasActiveAwakesAccess(profile) ? (
          <>
            <p className="max-w-xl text-base leading-7 text-[#564633] sm:text-lg">
              今気になっているテーマから、AWAKESの講座を探せます。
            </p>
            <Navigator interests={AWAKES_NAVIGATOR_INTERESTS.map((interest) => ({
              ...interest,
              recommendations: getAwakesCourseRecommendations(interest.id),
            }))} />
          </>
        ) : (
          <section aria-labelledby="awakes-access-required" className="mt-8 max-w-2xl rounded-2xl border border-[#e7d8c6] bg-white px-5 py-7 sm:px-8">
            <h2 id="awakes-access-required" className="text-xl font-bold">AWAKES会員向けの講座ナビです</h2>
            <p className="mt-3 text-sm leading-7 text-[#564633]">
              AWAKES会員の方は、登録メールアドレスでACTIと会員情報を紐付けてください。
            </p>
            <Link href="/claim-subscription" className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[#7b3b22] px-4 py-2 text-sm font-semibold text-white hover:bg-[#66301b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7b3b22]">
              AWAKES会員情報を紐付ける
            </Link>
            <a href="/support" className="ml-4 inline-flex min-h-11 items-center rounded py-2 text-sm font-semibold text-[#7b3b22] underline underline-offset-4">サポートに問い合わせる</a>
          </section>
        )}
      </main>
    </div>
  );
}
