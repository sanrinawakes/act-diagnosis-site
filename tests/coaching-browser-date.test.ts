import { describe, expect, it } from 'vitest';
import {
  marksTomorrowAsPreparationDay,
  placesUndatedMeetingTomorrow,
} from '../scripts/lib/coaching-browser-date.mjs';

describe('date of a browser coaching preparation action', () => {
  it.each([
    '明日、上司に伝える予定変更の内容を一文でメモしてください。',
    '明日は予定変更の要点を一文にまとめてください。',
    '変更後の予定を明日の朝に一文で書き出してください。',
    '明日変更後の日時を一文で書いてください。',
    '明日のうちに、会議で伝える進み具合を一文で整理してください。',
    '明日、上司への最初の一言を頭の中で決めてみてください。',
    '明日は、上司に予定の変更を伝える最初の一言を声に出して練習してください。',
  ])('accepts a date attached to preparation: %s', (answer) => {
    expect(marksTomorrowAsPreparationDay(answer)).toBe(true);
  });

  it.each([
    '明日上司へ切り出す時に伝える「予定の変更についてご相談したいのですが、今お時間よろしいでしょうか」という最初の一言を、メモに一文で書き出してみてください。',
    '明日上司に伝える「予定変更の件でご相談です」という一言を、メモに一文だけ書いてみてください。',
    '明日上司と話し合うことのうち、最初に言う項目を一つ選んでください。',
    '明日の会議に向けて、報告する進み具合を、メモに一行で書き出してみてください。',
    '明日までに変更後の予定を一文にまとめてください。',
    '「明日お伝えします」とメモしてください。',
  ])('rejects a date attached elsewhere or a deadline: %s', (answer) => {
    expect(marksTomorrowAsPreparationDay(answer)).toBe(false);
  });

  it.each([
    '明日の会議に向けて、進み具合をメモしてください。',
    '明日開催される会議での説明をまとめてください。',
    '会議は明日なので、説明の要点をメモしてください。',
    '明日会議があるので、進み具合を一文にまとめてください。',
  ])('rejects an invented meeting date: %s', (answer) => {
    expect(placesUndatedMeetingTomorrow(answer)).toBe(true);
  });

  it('distinguishes preparation and a future meeting', () => {
    expect(placesUndatedMeetingTomorrow('明日、会議で説明する進み具合を一文でまとめてください。')).toBe(false);
  });
});
