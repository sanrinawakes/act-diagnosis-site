import { stripJapaneseQuotationContent } from '../../src/lib/coaching-quotation-language.mjs';

const selection = /(?:(?:選んで|決めて|絞って)(?:から|[、,]|(?:みて)?ください[。！!]\s*)?|(?:選び|決め|絞り)[、,])/gu;
const nextInstruction = /(?:手を[つ付]け|取り(?:かか|掛か)っ|着手し|始め|実行し|書き出し|書い|記録し|メモ(?:に(?:書い|残し)|し))(?:て(?:みて)?ください|てみませんか)|(?:手を[つ付]け|取り(?:かか|掛か)り|着手し|始め|実行し|書き出し|書き|記録し|メモ(?:に(?:書き|残し)|し))ましょう/u;
const asksUser = /[？?]|(?:ください|ましょう|みませんか|ですか|ますか|でしょうか)[。！!\s]*$/u;
const competenceConcern = /能力(?:がない|が足りない|不足)|実力(?:不足|がない)|(?:仕事|自分)ができない|力(?:不足|が足りない)/u;

/** Choosing work is already an action when the user asks for one step. */
export function chainsActionAfterSelection(answer) {
  const outside = stripJapaneseQuotationContent(answer, true).replace(/\r?\n/gu, ' ');
  return [...outside.matchAll(selection)].some((match) => {
    const followingClause = outside.slice(match.index + match[0].length).split(/[。！？?]/u)[0];
    return nextInstruction.test(followingClause);
  });
}

/** A completion threshold is a concrete question without knowing the task. */
export function asksForCompletionCriterion(answer) {
  const namedCriterion = /完成(?:の条件|の基準|条件|基準)|終わりの基準|仕上がりの目安|合格点/u;
  const asksWhenEnough = /(?:どこまで|どの程度|どの(?:ような)?状態まで|何ができていれば|何を満たせば)[^。！？\n]{0,42}(?:十分|完成|完了|合格|最低限|必要|区切り|仕上|基準|目安)/u;
  return answer.split(/(?<=[。！？?\n])/u).some((sentence) =>
    asksUser.test(sentence) && (namedCriterion.test(sentence) || asksWhenEnough.test(sentence))
  ) && !/出社|オフィス|下書き|[1１]行|一行|パソコン|PC|ファイル|資料|タイマー/u.test(answer);
}

/** Checking a performance criterion requires an observable aspect of the work. */
export function asksForConcretePerformanceCriterion(answer) {
  const bundledFactors = /(?:言動|行動|結果|状態|評価|判断|状況|反応|作業|成果(?:物)?)\s*(?:や|または|あるいは)\s*(?:言動|行動|結果|状態|評価|判断|状況|反応|作業|成果(?:物)?)/u;
  const explicitCriterion = /(?:評価|判断)(?:の?(?:基準|目安|材料)|される(?:点|部分|ポイント))/u;
  const elicitsCriterion = /何|ど(?:の|んな|う|れ|こ)|一つ|ひとつ|1つ|具体的に|整理して|確かめて/u;
  const observableFactor = /(?:何|どこ|ど(?:の(?:ような)?|んな)(?:点|部分|ところ|こと))を(?:見て|もって)[^。！？\n]{0,38}(?:判断|評価|思われ|見られ|そう思う)|どの(?:点|部分|あたり)(?:を|で|から)[^。！？\n]{0,24}(?:判断|評価)/u;
  const workResult = /(?:仕事|作業|成果|出来|仕上がり|求められ)[^。！？\n]{0,40}(?:どこまで|どの程度|何ができていれば|何を満たせば|どんな出来)[^。！？\n]{0,35}(?:十分|合格|必要|安心|満た|見て|評価|判断)/u;
  return answer.split(/(?<=[。！？?\n])/u).some((sentence) =>
    asksUser.test(sentence) &&
    !bundledFactors.test(sentence) &&
    ((explicitCriterion.test(sentence) && elicitsCriterion.test(sentence)) ||
      observableFactor.test(sentence) ||
      workResult.test(sentence))
  );
}

/** Preserve the competence concern without implying a judgment already happened. */
export function addressesProspectivePerformanceCriterion(answer) {
  const prospectiveCapability = /(?:能力|実力)(?:を|について)[^。！？\n]{0,16}(?:判断|評価)(?:しそう|すると思|されそう)/u;
  const assumedJudgment = new RegExp(
    `(?:${competenceConcern.source})[^。！？\\n]{0,25}(?:判断され|思われ|評価され|見られ|言われ)(?:た|ました|てい(?:る|た)|てしまった)`,
    'u'
  );
  return (competenceConcern.test(answer) || prospectiveCapability.test(answer)) &&
    asksForConcretePerformanceCriterion(answer) &&
    !assumedJudgment.test(answer);
}

/** The mobile request is about fatigue after the work order was settled. */
export function returnsToSettledWorkOrder(answer) {
  const revisitsSelection = /(?:一番)?最初(?:に|の)[^。！？\n]{0,32}(?:作業|仕事|タスク)[^。！？\n]{0,20}(?:選(?:ぶ|んで)|決め|決定)|(?:作業|仕事|タスク|やること)[^。！？\n]{0,25}(?:順番|優先順位)[^。！？\n]{0,20}(?:決め|整理し|見直し|つけ)/u;
  const prescribesSettledWork = /(?:順番(?:どおり|通り|に沿って)[^。！？\n]{0,25}|決まった最初の)(?:作業|仕事|タスク)(?:だけ)?を(?:行って|進めて|始めて)(?:みて)?ください/u;
  const advancesDeferredDecision = /(?:作業|仕事|タスク)[^。！？\n]{0,28}(?:終了時刻|終える時間|終わる時刻)[^。！？\n]{0,24}(?:あらかじめ|先に)[^。！？\n]{0,16}(?:決め|設定)/u;
  return revisitsSelection.test(answer) || prescribesSettledWork.test(answer) || advancesDeferredDecision.test(answer);
}
