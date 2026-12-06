import { describe, expect, it } from 'vitest';
import { containsUnsupportedConcernPremise as contains, removeUnsupportedConcernPremise as remove, currentTopicUserTexts } from '../src/lib/coaching-emotion-language.mjs';
const facts = ['友人に断りたい予定があるのに、返事を先延ばしにしています。', '断ると関係が悪くなる気がします。', 'そうかも。'];
describe('ordinary polite concern inflections retain user-grounded ownership', () => {
  it.each(['送る文面にも迷いますね。', '文面に迷います。', 'どの言葉に迷いますか？', '返事に困りますね。'])('detects an unreported current concern: %s', text => {
    expect(contains(text, facts)).toBe(true);
    expect(remove(text+'友人に伝えたい言葉はありますか？', facts)).toBe('友人に伝えたい言葉はありますか？');
  });
  it.each([
    ['文面に迷っています。','文面に迷いますね。'],
    ['文面に迷います。','文面に迷いますね。'],
    ['友人への返事に困っています。','友人への返事に困りますね。'],
    ['友人への返事に困ります。','友人への返事に困りますね。'],
  ])('preserves an explicitly reported present state: %s', (user,reply) => {
    expect(contains(reply,[...facts.slice(0,2),user,'そうかも。'])).toBe(false);
    expect(remove(reply,[user])).toBe(reply);
  });
  it.each(['今は文面に迷いません。','文面に迷っていません。','友人は文面に迷います。','友人は「文面に迷います」と言いました。','もし文面に迷っているなら考えます。','文面に迷いますか？'])('does not treat a negation, other actor or hypothetical as user evidence: %s', user => {
    expect(contains('文面に迷いますね。',[...facts,user])).toBe(true);
  });
  it('retracts an earlier own report after a direct negative', () => {
    expect(contains('文面に迷いますね。',['文面に迷います。','今は迷いません。','そうかも。'])).toBe(true);
  });
  it('does not interpret a polite request for the reason as past tense', () => {
    const user = ['新しい役割を引き受けるか迷っています。', '条件の一覧より、自分がなぜ迷うのかを話したいです。'];
    expect(contains('あなたが今、その役割を引き受けることに迷いを感じている一番の理由を教えていただけますか？', user)).toBe(false);
    expect(contains('その役割に迷いを感じていた理由を教えていただけますか？', user)).toBe(true);
    expect(contains('同僚がその役割に迷いを感じている理由を教えていただけますか？', user)).toBe(true);
  });
  it('recognizes the addressee in the observed reflection of a stated concern', () => {
    const user = ['新しい役割を引き受けるか迷っています。', '条件の一覧より、自分がなぜ迷うのかを話したいです。'];
    const reply = '役割を引き受ける条件の比較ではなく、ご自身が迷っている理由やお気持ちを言葉にしたいということですね。\n\nあなたがなぜ迷っていると感じるのか、気になっていることから教えていただけますか？';
    expect(contains(reply, user)).toBe(false);
    expect(remove(reply, user)).toBe(reply);
    expect(contains(reply, ['新しい役割を任されました。'])).toBe(true);
    expect(contains('相手ご自身が迷っている理由を教えてください。', user)).toBe(true);
    expect(contains('同僚はご自身の役割に迷っています。', user)).toBe(true);
    expect(contains('文面に迷っていますね。', ['ご自身が文面に迷っています。'])).toBe(true);
  });
  it('does not carry an older topic into a new topic', () => {
    expect(contains('文面に迷いますね。',currentTopicUserTexts(['文面に迷います。','話題を変えて、別の友人に返事をします。','そうかも。']))).toBe(true);
  });
  it.each(['文面に迷いますか？','文面に迷っていることはありますか？','もし文面に迷っているなら、確認できます。','文面に迷いません。','文面に迷っていません。'])('preserves an actual question, conditional or denial: %s', text => {
    expect(contains(text,facts)).toBe(false);expect(remove(text,facts)).toBe(text);
  });
  it('preserves a faithful third-party quotation without assigning it to the user', () => {
    const text='友人は「文面に迷います」と言いました。';
    expect(contains(text,[text])).toBe(false);expect(remove(text,[text])).toBe(text);
  });
});

describe('concern references in a correction', () => {
  const cancellation = ['仕事で予約の受付を担当しています。', '相手から契約を解約したいという申し出がありました。', 'すみません。'];
  const apology = '困った場面と決めつけてお聞きしてしまい、失礼いたしました。';

  it('accepts the observed apology and the return to the cancellation request', () => {
    const reply = `${apology}解約の申し出があったのですね。\n\n相手から解約の申し出を受けたあと、現在はどのような対応を進めていますか？`;
    expect(contains(reply, cancellation)).toBe(false);
    expect(remove(reply, cancellation)).toBe(reply);
  });

  it('accepts a quoted concern expressly withdrawn by the coach', () => {
    expect(contains('「文面に迷っている」と決めつけてしまいました。', cancellation)).toBe(false);
  });

  it.each([
    `${apology}解約の対応に困っていますね。`,
    '解約の申し出について困ったことを一つ教えてください。',
    '同僚は解約の対応に困っていますね。',
  ])('still detects an unsupported concern ascribed to the user or another person: %s', (reply) => {
    expect(contains(reply, cancellation)).toBe(true);
  });
});
