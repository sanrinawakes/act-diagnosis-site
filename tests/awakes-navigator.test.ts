import { describe, expect, it } from 'vitest';
import { AWAKES_MEMBER_COURSES_URL, AWAKES_NAVIGATOR_INTERESTS, getAwakesCourseRecommendations } from '@/lib/awakes-navigator';

describe('AWAKES navigator', () => {
  it('recommends specific courses in a consistent order for a given interest', () => {
    expect(getAwakesCourseRecommendations('relationships').map(course => course.title)).toEqual([
      'アドラー心理学',
      '個性學',
    ]);
    expect(getAwakesCourseRecommendations('money')).toEqual([
      expect.objectContaining({
        title: 'お金・資産形成',
        href: 'https://awakes1.tokyo/sp/EPF3130F/ZegCYNDX/member/page.html?id=e46ABc5D',
      }),
    ]);
  });

  it('recommends newly added courses from the current member site', () => {
    expect(getAwakesCourseRecommendations('health')[0]).toMatchObject({
      title: 'AWAKESヨガ by ONENESS YOGA',
      format: 'リアルタイム',
    });
    expect(getAwakesCourseRecommendations('calendar-learning')).toEqual([
      expect.objectContaining({ title: 'いちばんたのしい九星気学', format: 'リアルタイム' }),
      expect.objectContaining({ title: '金運覚醒マヤ暦', format: 'リアルタイム' }),
    ]);
    expect(getAwakesCourseRecommendations('money')[0]?.format).toBe('アーカイブ受講');
  });

  it('has a bounded set of distinct links on the current AWAKES member site', () => {
    const courseIndex = new URL(AWAKES_MEMBER_COURSES_URL);
    for (const { id } of AWAKES_NAVIGATOR_INTERESTS) {
      const suggestions = getAwakesCourseRecommendations(id);
      expect(suggestions.length).toBeGreaterThanOrEqual(1);
      expect(suggestions.length).toBeLessThanOrEqual(3);
      expect(new Set(suggestions.map(course => course.href)).size).toBe(suggestions.length);
      for (const { href, title, reason } of suggestions) {
        const url = new URL(href);
        expect(url.origin).toBe(courseIndex.origin);
        expect(url.pathname).toBe(courseIndex.pathname);
        expect(url.search).toMatch(/^\?id=[A-Za-z0-9]{8}$/u);
        expect(title).not.toBe('');
        expect(reason).not.toBe('');
      }
    }
  });

  it.each(['', 'relationships,health', '__proto__', 'unknown'])('returns no matches for unrecognized interest %j', (interest) => {
    expect(getAwakesCourseRecommendations(interest)).toEqual([]);
  });
});
