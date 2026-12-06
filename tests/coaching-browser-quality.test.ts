import { describe, expect, it } from 'vitest';
import {
  addressesProspectivePerformanceCriterion,
  asksForCompletionCriterion,
  asksForConcretePerformanceCriterion,
  chainsActionAfterSelection,
  returnsToSettledWorkOrder,
} from '../scripts/lib/coaching-browser-quality.mjs';

describe('one action in browser coaching', () => {
  it.each([
    '明日、手元の仕事の中から5分で終わる作業を一つだけ選んで手をつけてみてください。',
    '明日、手元の作業一覧から一番最初にやる作業を一つ選び、その作業名だけをメモに書き出してください。',
    '明日は、先にする作業を一つ選んでください。次に、その作業に着手してください。',
    '明日は、着手する範囲を絞って、\nその範囲を手帳に書きましょう。',
  ])('rejects a second instruction after choosing: %s', (answer) => {
    expect(chainsActionAfterSelection(answer)).toBe(true);
  });

  it.each([
    '明日、手元の作業一覧から、最初に取りかかる作業を一つだけ選んでください。',
    '明日、5分だけ休む時間を取ってみてください。',
    '明日は、最初の作業に取りかかる範囲を一つ決めてみてください。',
    '明日、最初にやることを選んでみてください。',
    '明日、「作業を選んで着手してください」という指示の意味を確認してください。',
  ])('accepts a single action: %s', (answer) => {
    expect(chainsActionAfterSelection(answer)).toBe(false);
  });
});

describe('criterion for the work in browser coaching', () => {
  it.each([
    'どこまでできれば十分と考えているか、あなたの中で基準となっている状態を教えてください。',
    '今回の仕事は、どこまで出来ていれば十分だと考えていますか？',
    '今回の仕事は、どの状態までできれば十分だと考えますか。',
    'どのような状態までできれば十分だと思いますか？',
    '完成の基準を一つ教えてください。',
  ])('accepts a completion question without a made-up task: %s', (answer) => {
    expect(asksForCompletionCriterion(answer)).toBe(true);
  });

  it.each([
    'どこまでできれば十分か、パソコンのファイルに一行書いてください。',
    '今はどんな気持ちか教えてください。',
    '完璧でなくても大丈夫です。',
  ])('rejects invented equipment and unrelated responses: %s', (answer) => {
    expect(asksForCompletionCriterion(answer)).toBe(false);
  });

  it.each([
    '能力がないと思われるのが怖いのですね。\n\n何を見て、能力がないと思われると感じていますか？',
    '今回の仕事で、何ができていれば十分と言えそうですか？',
    '相手はどの点を見て仕事ぶりを判断すると思いますか？',
    'この仕事で、判断の目安を一つ整理してみてください。',
    'この仕事では、何が評価の基準になりそうですか？',
    '今回の仕事で、相手が判断の材料にする具体的な点はどこでしょうか？',
  ])('accepts a concrete work-focused question or action: %s', (answer) => {
    expect(asksForConcretePerformanceCriterion(answer)).toBe(true);
  });

  it.each([
    '能力がないと思われるのが怖くて、取りかかりづらくなっているのですね。\n\n今回の仕事で、周りから今後どのように見られそうと感じていますか？',
    'この仕事では、周りからどう見られそうですか？',
    '周囲が判断の材料にできる具体的な作業や成果物は、その仕事の中でどれにあたりますか？',
    '具体的に、どのような言動や状態を見て、周りからそう思われてしまうのではないかと感じていますか？',
    '評価基準が気になるのですね。今、何が怖いですか？',
    '周りの評価基準が気になりますか？',
  ])('rejects speculation, bundled factors and reflections: %s', (answer) => {
    expect(asksForConcretePerformanceCriterion(answer)).toBe(false);
  });

  it.each([
    '仕事のどの部分を見て、能力がないと判断されそうだと感じているか教えてください。',
    '仕事のどのようなことを見て、能力がないと判断されそうだと感じますか。',
    '失敗よりも、能力がないと思われるのが怖いと感じているんですね。\n\n今回の仕事のどんな部分を見て、能力がないと判断されそうだと感じますか。',
    '能力がないと思われるのが怖いと感じているのですね。\n\n今回の仕事のどのような部分を見て、能力がないと判断されそうだと感じますか。',
    '失敗より、能力がないと思われるのが怖いのですね。今回の仕事の何を見て、能力がないと判断されそうだと感じているか教えてください。',
    '能力がないと思われるのが怖いのですね。\n\n相手は、仕事のどこを見て能力を判断しそうですか？',
    '相手は仕事の何を見て、能力を判断しそうでしょうか。',
  ])('accepts a prospective criterion question without requiring the emotion to be restated: %s', (answer) => {
    expect(addressesProspectivePerformanceCriterion(answer)).toBe(true);
  });

  it.each([
    '能力がないと思われるのが怖くて、取りかかりづらくなっているのですね。今回の仕事で、周りから今後どのように見られそうと感じていますか？',
    '仕事のどの部分を見て、能力がないと判断されたと感じましたか？',
    '能力がないと判断されたのですね。何を見て判断されたのか教えてください。',
    '相手は仕事の何を見て、能力を評価したと思いますか？',
    '相手はあなたの能力を判断しそうでしょうか。',
  ])('rejects a repeated appraisal or an assumed past judgment: %s', (answer) => {
    expect(addressesProspectivePerformanceCriterion(answer)).toBe(false);
  });
});

describe('mobile move following a settled work order', () => {
  it.each([
    '明日、手元の作業一覧から一番最初に行う作業を一つだけ選んでください。',
    '明日は、仕事の優先順位をもう一度整理してください。',
    '明日、決まった作業の順番どおりに最初の作業だけを進めてください。',
    '明日、決まった最初の作業だけを行ってください。',
    '明日、決まった作業の終了時刻をあらかじめ一つ決めてください。',
  ])('rejects actions for the previous goal after the user asks about fatigue: %s', (answer) => {
    expect(returnsToSettledWorkOrder(answer)).toBe(true);
  });

  it.each([
    '明日、仕事の合間に5分だけ休憩を取ってください。',
    '明日は、できる範囲で仕事を早めに切り上げてみてください。',
    '明日、作業のあとに一息つく時間を取ってください。',
  ])('accepts an action that can relieve fatigue: %s', (answer) => {
    expect(returnsToSettledWorkOrder(answer)).toBe(false);
    expect(chainsActionAfterSelection(answer)).toBe(false);
  });
});
