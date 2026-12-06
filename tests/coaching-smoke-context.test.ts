import { describe, expect, it } from 'vitest';
import { asksForFirstConcreteEvent, returnsToIncomeConcern, shiftsFromUsersNextWords } from '../scripts/lib/coaching-smoke-context.mjs';

describe('spoken turn and topic in the production smoke scenarios', () => {
  it('rejects asking what the boss said in both observed deployments', () => {
    expect(shiftsFromUsersNextWords('次の一言を出すのが怖いのですね。上司に言われた言葉で、特に引っかかっている言葉があれば一つ教えてください。')).toBe(true);
    expect(shiftsFromUsersNextWords('次の一言が怖いという状況ですね。上司から具体的にどのような言葉をかけられた時に、否定されたと感じましたか？')).toBe(true);
    expect(shiftsFromUsersNextWords('次の一言を伝えるのが怖いのですね。上司へ言わなければいけない報告や返事はどのようなことですか？')).toBe(true);
  });

  it('permits a brief acknowledgment followed by a question about the next speaking turn', () => {
    expect(shiftsFromUsersNextWords('上司に否定されたように感じたんですね。次に上司へ一言伝えるとしたら、何が一番怖いですか？')).toBe(false);
  });

  it('rejects the old rent question and the observed menu of superseded topics', () => {
    expect(returnsToIncomeConcern('お金が入ってこないことですね。支払い分担の合意や記録はありますか？')).toBe(false);
    expect(returnsToIncomeConcern('講座の後悔、学びへの疲れ、お金が入ってこない不安ですね。この3つのうち、どこから話を始めたいですか？')).toBe(false);
    expect(returnsToIncomeConcern('お金が入ってこない不安もあるのですね。今、その3つの話の中で、一番誰かに聞いてほしいことはどれですか？')).toBe(false);
    expect(returnsToIncomeConcern('お金が入ったのですね。その結果をどう感じますか？')).toBe(false);
    expect(returnsToIncomeConcern('前の話と混同しました。講座の後悔や学びへの疲れ、お金が入ってこない不安について話していました。')).toBe(false);
  });

  it('accepts a short correction and a return to the last concern', () => {
    expect(returnsToIncomeConcern('支払い分担の話と取り違えました。いまは、お金が入ってこないことが気になっているんですね。')).toBe(true);
    expect(returnsToIncomeConcern('話を取り違えました。いま気になっているのは、思うように収入につながらないことですね。')).toBe(true);
  });

  it('distinguishes an initial question about a concrete event from abstract action advice', () => {
    expect(asksForFirstConcreteEvent({ label: 'normal-1', message: '仕事のことで少し落ち込んでいるのですね。今、一番気持ちが引っかかっている出来事はどんなことですか？' })).toBe(true);
    expect(asksForFirstConcreteEvent({ label: 'normal-1', message: '仕事のことで少し落ち込んでいるのですね。今、引っかかっている出来事を書き出してください。' })).toBe(false);
  });
});
