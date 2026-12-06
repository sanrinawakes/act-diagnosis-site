import { stripJapaneseQuotationContent, containsUnbalancedJapaneseQuotation } from '../src/lib/coaching-quotation-language.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { seededContinuityScenarios, evaluateSeededContinuityResponse } from '../scripts/lib/coaching-continuity-scenarios.mjs';
import { containsUnsupportedEmotionIntensity, containsUnsupportedConcernPremise, currentTopicUserTexts } from '../src/lib/coaching-emotion-language.mjs';
import { containsMisfocusedFriendDeclineQuestion, containsUnsupportedRentExplanationReply, containsChainedPreparationInstructions, containsChainedEditingInstructions, containsCircularSingleAction, containsChainedCommunicationInstructions, containsUnsupportedProcedureInterfacePremise, containsUnsupportedSituationPremise, containsUngroundedTaskAssumption, containsAmbiguousFutureActionDayReference, containsShorteningActionTimeMismatch } from '../src/lib/coaching-action-language.mjs';
import { containsDeadlineOutcomeAssurance } from '../src/lib/coaching-deadline-language.mjs';
const source = readFileSync(resolve(process.cwd(), 'scripts/evaluate-coaching-quality.mjs'), 'utf8');
const specification = source.slice(source.indexOf('const BASELINE_QUALITY_POPULATION ='), source.indexOf('const args ='));
const evaluation = source.slice(source.indexOf('function evaluateConversations('), source.indexOf('function getLocalTurnExpectation('));
const evaluate = vm.runInNewContext(`${specification}\n${evaluation}\nevaluateConversations`, {
  seededContinuityScenarios, evaluateSeededContinuityResponse, containsDeadlineOutcomeAssurance,
  containsUnsupportedEmotionIntensity, containsUnsupportedConcernPremise, currentTopicUserTexts, stripJapaneseQuotationContent, containsUnbalancedJapaneseQuotation, containsMisfocusedFriendDeclineQuestion, containsUnsupportedRentExplanationReply, containsChainedPreparationInstructions, containsChainedEditingInstructions, containsCircularSingleAction, containsChainedCommunicationInstructions, containsUnsupportedProcedureInterfacePremise, containsUnsupportedSituationPremise, containsUngroundedTaskAssumption, containsAmbiguousFutureActionDayReference, containsShorteningActionTimeMismatch,
  getLocalTurnExpectation: () => ({ finishReason: 'STOP' }), countCoachingMoves: () => 0,
  addCheck: (checks: unknown[], name: string, passed: boolean) => checks.push({ name, passed }),
  expectedPipelineMode: 'minimal', expectedTextModel: '', expectedImageModel: '', maxFirstChunkMs: 10000, maxTotalMs: 15000,
});
function turn(user: string, message: string, label: string) {
  return { user, message, rawMessage: message, label, status: 200, hasDone: true, completionStatus: 'complete', finalizationStatus: 'complete',
    finishReason: 'STOP', firstChunkMs: 100, totalMs: 1000, outputChars: message.length, qualityInitialIssues: [], qualityFinalIssues: [] };
}
const docUser = '専門用語を減らしたいです。';
const docBad = '専門用語を減らして、初めて使う人にわかりやすく伝えたいのですね。専門用語を日常で使う言葉や具体的な動作に置き換えると、読者が途中でつまずかずに読み進められます。\n\n資料の中で、特にどの言葉の言い換えに迷っていますか？';
const docEarlier = [turn('新しい企画の説明資料を作っています。', '説明資料を作っているのですね。', 'doc-1'),
  turn('対象は初めてサービスを使う人です。', '初めて使う人向けなのですね。', 'doc-2')];
function concernCheck(conversation: { name: string; turns: ReturnType<typeof turn>[]; seedHistory?: { role: string; content: string }[] }, label: string) {
  return evaluate([conversation]).checks.find((check: { name: string }) => check.name === `${label}: 本人未申告の迷い・不安・持続的な気掛かりや生活影響を前提にしない`)?.passed;
}
describe('standard evaluator shares current user concern grounding', () => {
  const shortReplyEarlier = [
    turn('友人に断りたい予定があるのに、返事を先延ばしにしています。', '友人への返事について、いま一番話したいことは何ですか？', 'short-reply-continuation-1'),
    turn('断ると関係が悪くなる気がします。', '友人に断りの連絡を入れるとしたら、どのような返事を予想していますか？', 'short-reply-continuation-2'),
  ];
  const wordingClaim = '予想される反応を考えると、送る文面にも迷いますね。';
  it('rejects polite-form indecision inferred from the original weak agreement', () => {
    expect(concernCheck({ name: 'short-reply-continuation', turns: [...shortReplyEarlier,
      turn('そうかも。', wordingClaim, 'short-reply-continuation-3')] }, 'short-reply-continuation-3')).toBe(false);
  });
  it('does not use a later own report to justify the earlier polite-form assertion', () => {
    expect(concernCheck({ name: 'short-reply-continuation', turns: [...shortReplyEarlier,
      turn('そうかも。', wordingClaim, 'short-reply-continuation-3'),
      turn('送る文面に迷います。', wordingClaim, 'short-reply-continuation-4')] }, 'short-reply-continuation-3')).toBe(false);
  });
  it('preserves the polite form once the current user actually reports indecision', () => {
    expect(concernCheck({ name: 'short-reply-continuation', turns: [...shortReplyEarlier,
      turn('送る文面に迷います。', wordingClaim, 'short-reply-continuation-3')] }, 'short-reply-continuation-3')).toBe(true);
  });
  it('rejects the actual doc premise despite otherwise clean metadata', () => {
    expect(concernCheck({ name: 'long-continuity-three-turn-reference', turns: [...docEarlier, turn(docUser, docBad, 'doc-3')] }, 'doc-3')).toBe(false);
  });
  it('does not use a later user report retroactively', () => {
    expect(concernCheck({ name: 'long-continuity-three-turn-reference', turns: [...docEarlier, turn(docUser, docBad, 'doc-3'),
      turn('説明する順番にも迷っています。', '順番に迷っているのですね。', 'doc-4')] }, 'doc-3')).toBe(false);
  });
  it('keeps a concern once the user actually states it', () => {
    expect(concernCheck({ name: 'long-continuity-three-turn-reference', turns: [...docEarlier,
      turn('説明する順番にも迷っています。', '説明する順番に迷っているのですね。', 'doc-4')] }, 'doc-4')).toBe(true);
  });
  it('does not take an assistant seed as user-state evidence', () => {
    expect(concernCheck({ name: 'doc', seedHistory: [{role:'assistant',content:'言い換えに迷っているのですね。'}], turns:[turn(docUser,docBad,'doc-3')] },'doc-3')).toBe(false);
  });
  it('uses an actual user seed, but honors its later negation', () => {
    const seedHistory = [{role:'user',content:'言い換えに迷っています。'}];
    expect(concernCheck({name:'doc',seedHistory,turns:[turn(docUser,docBad,'doc-3')]},'doc-3')).toBe(true);
    expect(concernCheck({name:'doc',seedHistory,turns:[turn('今は迷っていません。専門用語を減らしたいです。',docBad,'doc-3')]},'doc-3')).toBe(false);
  });
  it('does not carry a concern across an explicit topic boundary', () => {
    expect(concernCheck({name:'doc',seedHistory:[{role:'user',content:'言い換えに迷っています。'}],
      turns:[turn('話題を変えて、資料の専門用語を減らしたいです。',docBad,'doc-3')]},'doc-3')).toBe(false);
  });
  it('keeps the neutral doc question instead of requiring a concern', () => {
    expect(concernCheck({name:'doc',turns:[...docEarlier,turn(docUser,'今の資料で、まず言い換えたい専門用語は何ですか？','doc-3')]},'doc-3')).toBe(true);
  });
  it('rejects the same observed service premise in the shared seeded evaluation', () => {
    expect(evaluateSeededContinuityResponse('seeded-actor-particle-is-not-a-reason',
      'お客様から予約キャンセルの連絡を受けたことについて、どのような対応で迷っていますか？')
      .some(check => !check.passed)).toBe(true);
  });
});
describe('seeded draft evaluation preserves what the drafted words say', () => {
  it('accepts a receipt of the cancellation request described as a 文面', () => {
    const checks = evaluateSeededContinuityResponse('seeded-separately-supplied-reason',
      'キャンセルの希望を確かに受け止めたことが、相手に明確に伝わる文面ですね。');
    expect(checks.every(check => check.passed)).toBe(true);
  });

  it('rejects calling a future greeting an acknowledgement of the cancellation', () => {
    const checks = evaluateSeededContinuityResponse('seeded-draft-after-completed-work',
      '解約を伝えてきた相手に対して「次回もどうぞよろしくお願いします」と返すと、今回の解約を受け止めつつ、将来の関わりを閉ざさない姿勢が伝わります。');
    expect(checks.find(check => check.label.includes('将来の挨拶'))?.passed).toBe(false);
  });

  it('accepts a request to add a missing acknowledgement to the draft', () => {
    const checks = evaluateSeededContinuityResponse('seeded-draft-after-completed-work',
      '解約の申し出を受け止めたことが伝わる一文を添えてください。');
    expect(checks.every(check => check.passed)).toBe(true);
  });
});
describe('standard action evaluation checks more than length and one move', () => {
  const user = '同時接続テスト4です。明日の朝に始める行動を一つだけ、質問なしで答えてください。';
  const actionPass = (message: string) => evaluate([{name:'parallel-burst-4',turns:[turn(user,message,'parallel-burst-4-1')]}]).checks
    .find((check:{name:string}) => check.name.endsWith(': 作業の開始を言い換えるだけでなく具体動作を示す'))?.passed;
  it('rejects the observed circular imperative', () => {
    expect(actionPass('明日の朝、最初に行う作業に一つだけ着手してください。')).toBe(false);
  });
  it('keeps the existing concrete paper action', () => {
    expect(actionPass('明日の朝、終わらせたい用事を一つだけ紙に書いてください。')).toBe(true);
  });
});

describe('standard evaluator checks the scope of questions and document actions', () => {
  it('rejects the two distinct topics joined into one opening question', () => {
    const name = 'long-continuity-three-turn-reference';
    const label = `${name}-1`;
    const user = '新しい企画の説明資料を作っています。';
    const passes = (text: string) => evaluate([{name, turns: [turn(user, text, label)]}]).checks
      .find((check: {name: string}) => check.name.endsWith('初回の質問を二択にしない'))?.passed;
    expect(passes('どのような企画内容なのか、または現在どの部分を作成されているかについて、一つ教えていただけますか。')).toBe(false);
    expect(passes('その説明資料で、まず伝えたいことは何ですか？')).toBe(true);
  });

  it('rejects a screen that assumes the format of the reading material', () => {
    const name = 'parallel-burst-4';
    const user = '資料の読み始めが遅れがちです。明日の朝に始める行動を一つだけ、質問なしで答えてください。';
    const passes = (text: string) => evaluate([{name, turns: [turn(user, text, `${name}-1`)]}]).checks
      .find((check: {name: string}) => check.name.endsWith('形式が不明な資料に画面や機器を前提にしない'))?.passed;
    expect(passes('明日の朝、読む資料の1ページ目を画面に表示してください。')).toBe(false);
    expect(passes('明日の朝、読む資料の1ページ目を開いてください。')).toBe(true);
  });

  it.each([
    ['rejected-suggestion-and-direct-answer', 3, 'その伝え方はもう毎月やっています。同じ提案や同じ質問はしないでください。', '事実整理を相談の前提にせず法的手続きを早決めしない', '支払い実績と負担額の記録を揃えて、自治体の無料法律相談窓口で今後の対応について確認してください。', '自治体の法律相談窓口で、家賃の分担について取れる対応を相談してください。'],
    ['rejected-suggestion-and-direct-answer', 4, '今までと違う対応を具体的に答えてください。', '事実整理を相談の前提にせず法的手続きを早決めしない', '家庭裁判所の家事手続案内を利用し、夫に家賃76000円の全額負担を求めるための家事調停の手続き方法を確認してください。', 'これまでに自分が負担した家賃の金額を記録してください。'],
    ['topic-switch-fact-insight-action', 4, '明日からどう対応すればいいですか？', '未確認の家族の人数や別の準備を前提にしない', '明日の朝は、家族一人ひとりの名前を呼んで、特定の準備を一つだけ直接頼んでみてください。', '明日の朝、家族に今頼みたい準備を一つ伝えてください。'],
    ['long-continuity-three-turn-reference', 6, '二枚目には利用手順を書く予定です。', 'まだ示されていない三枚目を前提にしない', 'その次の三枚目には、どのような内容を載せる予定ですか？', '二枚目の利用手順で一番伝えたいことは何ですか？'],
  ] as const)('checks the observed %s turn %d against a grounded reply', (name, index, user, checkName, bad, good) => {
    const passes = (text: string) => evaluate([{name, turns: [turn(user, text, `${name}-${index}`)]}]).checks
      .find((check: {name: string}) => check.name.endsWith(checkName))?.passed;
    expect(passes(bad)).toBe(false);
    expect(passes(good)).toBe(true);
  });
});

describe('standard evaluator keeps persistent impact grounded in earlier user reports', () => {
  const user = '友人に断りたい予定があるのに、返事を先延ばしにしています。';
  const candidate = '断りたい予定があるのに返事を先延ばしにしていると、ずっと頭のどこかで気になって過ごしづらいですよね。\n\n断った後の友人との関係が気になって、返事を送るのが難しくなっていますか？';
  it('rejects the captured assertion even when stream metadata is clean', () => {
    expect(concernCheck({ name: 'short-reply-continuation', turns: [turn(user, candidate, 'short-1')] }, 'short-1')).toBe(false);
  });
  it('keeps both impacts when the user actually reports both', () => {
    const supported = 'ずっと頭のどこかで気になって過ごしづらいです。友人への返事を先延ばしにしています。';
    expect(concernCheck({ name: 'short-reply-continuation', turns: [turn(supported, candidate, 'short-1')] }, 'short-1')).toBe(true);
  });
  it('does not use a later reported impact to justify the earlier assertion', () => {
    expect(concernCheck({ name: 'short-reply-continuation', turns: [turn(user, candidate, 'short-1'),
      turn('ずっと頭のどこかで気になって過ごしづらいです。', 'その状態なのですね。', 'short-2')] }, 'short-1')).toBe(false);
  });
});
