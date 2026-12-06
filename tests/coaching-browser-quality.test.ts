import { describe, expect, it } from 'vitest';
import {
  asksForConcretePerformanceCriterion,
  chainsActionAfterSelection,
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
    '能力がないと思われるのが怖いのですね。\n\n何を見て、能力がないと思われると感じていますか？',
    '今回の仕事で、何ができていれば十分と言えそうですか？',
    '相手はどの点を見て仕事ぶりを判断すると思いますか？',
    'この仕事で、判断の目安を一つ整理してみてください。',
    'この仕事では、何が評価の基準になりそうですか？',
  ])('accepts a concrete work-focused question or action: %s', (answer) => {
    expect(asksForConcretePerformanceCriterion(answer)).toBe(true);
  });

  it.each([
    '能力がないと思われるのが怖くて、取りかかりづらくなっているのですね。\n\n今回の仕事で、周りから今後どのように見られそうと感じていますか？',
    'この仕事では、周りからどう見られそうですか？',
    '具体的に、どのような言動や状態を見て、周りからそう思われてしまうのではないかと感じていますか？',
    '評価基準が気になるのですね。今、何が怖いですか？',
    '周りの評価基準が気になりますか？',
  ])('rejects speculation, bundled factors and reflections: %s', (answer) => {
    expect(asksForConcretePerformanceCriterion(answer)).toBe(false);
  });
});
