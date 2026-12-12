'use client';

import { useEffect, useRef, useState } from 'react';
import type { AwakesCourseRecommendation } from '@/lib/awakes-navigator';

type NavigatorProps = {
  interests: readonly {
    id: string;
    label: string;
    description: string;
    recommendations: readonly AwakesCourseRecommendation[];
  }[];
};

export default function Navigator({ interests }: NavigatorProps) {
  const [interestId, setInterestId] = useState('');
  const [submittedInterest, setSubmittedInterest] = useState('');
  const firstOption = useRef<HTMLInputElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const recommendations = interests.find((interest) => interest.id === submittedInterest)?.recommendations ?? [];
  const hasResults = recommendations.length > 0;

  useEffect(() => {
    if (submittedInterest) resultsHeading.current?.focus();
  }, [submittedInterest]);

  function reset() {
    setInterestId('');
    setSubmittedInterest('');
    firstOption.current?.focus();
  }

  return (
    <div className={`mt-8 grid gap-6 ${hasResults ? 'lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:items-start' : 'max-w-3xl'}`}>
      <form
        className="rounded-2xl border border-[#e7d8c6] bg-white p-5 shadow-sm sm:p-7"
        onSubmit={(event) => {
          event.preventDefault();
          if (submittedInterest === interestId) resultsHeading.current?.focus();
          else setSubmittedInterest(interestId);
        }}
      >
        <fieldset>
          <legend className="mb-4 text-xl font-bold">関心のあるテーマ</legend>
          <div className={`grid gap-3 sm:grid-cols-2 ${hasResults ? 'lg:grid-cols-1' : ''}`}>
            {interests.map((interest, index) => (
              <label
                key={interest.id}
                className="flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border border-[#e7d8c6] p-3.5 text-[#322714] hover:bg-[#fff9f1] has-[:checked]:border-[#a75332] has-[:checked]:bg-[#fff3e7]"
              >
                <input
                  ref={index === 0 ? firstOption : undefined}
                  type="radio"
                  name="awakes-interest"
                  value={interest.id}
                  checked={interestId === interest.id}
                  onChange={() => {
                    setInterestId(interest.id);
                    setSubmittedInterest('');
                  }}
                  className="mt-1 h-4 w-4 shrink-0 accent-[#7b3b22] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7b3b22]"
                  aria-labelledby={`awakes-interest-${interest.id}`}
                  aria-describedby={`awakes-description-${interest.id}`}
                  required
                />
                <span>
                  <span id={`awakes-interest-${interest.id}`} className="block font-semibold">{interest.label}</span>
                  <span id={`awakes-description-${interest.id}`} className="mt-0.5 block text-sm leading-6 text-[#564633]">{interest.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-5 rounded-b-2xl border-t border-[#e7d8c6] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:mb-0 sm:border-0 sm:bg-transparent sm:p-0">
          <button type="submit" disabled={!interestId} className="min-h-12 w-full rounded-lg bg-[#7b3b22] px-5 text-base font-semibold text-white hover:bg-[#66301b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7b3b22] disabled:cursor-not-allowed disabled:bg-[#dccfc1] disabled:text-[#564633] sm:w-auto">
            講座を探す
          </button>
        </div>
      </form>

      {hasResults && (
        <section aria-labelledby="awakes-recommendations" className="rounded-2xl border border-[#e7d8c6] bg-[#f7eadb] p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2 ref={resultsHeading} tabIndex={-1} id="awakes-recommendations" className="rounded text-xl font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7b3b22]">おすすめの講座</h2>
            <button type="button" onClick={reset} className="min-h-11 rounded px-1 text-sm font-semibold text-[#7b3b22] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7b3b22]">
              選び直す
            </button>
          </div>
          <ul className="mt-3 grid gap-3">
            {recommendations.map((course) => (
              <li key={course.id} className="rounded-xl bg-white px-4 py-4 ring-1 ring-[#e7d8c6]">
                <h3 className="text-lg font-semibold">{course.title}</h3>
                <p className="mt-0.5 text-sm font-medium text-[#7b3b22]">{course.format}</p>
                <p className="mt-1 text-sm leading-7 text-[#564633]">{course.reason}</p>
                <a href={course.href} className="mt-1 inline-flex min-h-11 items-center rounded font-semibold text-[#7b3b22] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7b3b22]" aria-label={`${course.title}の講座を見る`}>
                  講座を見る <span aria-hidden="true" className="ml-2">↗</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
