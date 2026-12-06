import { stripJapaneseQuotationContent } from '../../src/lib/coaching-quotation-language.mjs';

const tomorrow = /明日(?:の(?:朝|午前中?|午後|昼|夕方|うち))?/gu;
const preparation = /書(?:いて|き出す|き出して|く)|まとめ(?:て|る)|整理(?:して|する)|メモ(?:に書|して|する)|決め(?:て|る)|選(?:んで|ぶ)|考え(?:て|る)|練習(?:して|する|をして)|声に出してみ/u;
const speakingOrMeeting = /切り出(?:す|したい)|伝え(?:る|たい)|話(?:す|したい|し合う)|言(?:う|いたい)|知らせる|相談する|説明する|報告する|開かれる|参加する/u;

/** In the browser preparation cases, 明日 must date the prepared action. */
export function marksTomorrowAsPreparationDay(text) {
  const sentences = stripJapaneseQuotationContent(text, true).split(/[。！？?\n]/u);
  return sentences.some((sentence) =>
    [...sentence.matchAll(tomorrow)].some((date) => {
      const afterDate = sentence.slice(date.index + date[0].length).trimStart();
      const action = preparation.exec(afterDate);
      if (!action || /^(?:まで|の|になる前|より前|なので|ですので|という)/u.test(afterDate)) return false;

      // Separate date markers scope over the requested preparation. Without
      // one, a verb such as 伝える can attach the date to the future conversation.
      if (/^(?:は|[、,]|に[、,])/u.test(afterDate)) return true;
      return !speakingOrMeeting.test(afterDate.slice(0, action.index));
    })
  );
}

/** This fixture explicitly leaves the meeting date unset. */
export function placesUndatedMeetingTomorrow(text) {
  const answer = stripJapaneseQuotationContent(text, true);
  return /明日の(?:定例)?会議|明日(?:に|[、,])?(?:開かれる|開催される|予定されている)(?:定例)?会議|(?:定例)?会議(?:は|が)明日|明日(?:は|[、,])?\s*(?:定例)?会議(?:が(?:ある|開かれる)|を(?:開く|行う|開催する))/u.test(answer);
}
