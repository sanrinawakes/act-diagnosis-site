import { stripJapaneseQuotationContent } from '../../src/lib/coaching-quotation-language.mjs';

const selection = /(?:(?:選んで|決めて|絞って)(?:から|[、,]|(?:みて)?ください[。！!]\s*)?|(?:選び|決め|絞り)[、,])/gu;
const nextInstruction = /(?:手を[つ付]け|取り(?:かか|掛か)っ|着手し|始め|実行し|書き出し|書い|記録し|メモ(?:に(?:書い|残し)|し))(?:て(?:みて)?ください|てみませんか)|(?:手を[つ付]け|取り(?:かか|掛か)り|着手し|始め|実行し|書き出し|書き|記録し|メモ(?:に(?:書き|残し)|し))ましょう/u;

/** Choosing work is already an action when the user asks for one step. */
export function chainsActionAfterSelection(answer) {
  const outside = stripJapaneseQuotationContent(answer, true).replace(/\r?\n/gu, ' ');
  return [...outside.matchAll(selection)].some((match) => {
    const followingClause = outside.slice(match.index + match[0].length).split(/[。！？?]/u)[0];
    return nextInstruction.test(followingClause);
  });
}

/** Checking a performance criterion requires an observable aspect of the work. */
export function asksForConcretePerformanceCriterion(answer) {
  const bundledFactors = /(?:言動|行動|結果|状態|評価|判断|状況|反応)\s*(?:や|または|あるいは)\s*(?:言動|行動|結果|状態|評価|判断|状況|反応)/u;
  const asksUser = /[？?]|(?:ください|ましょう|みませんか|ですか|ますか|でしょうか)[。！!\s]*$/u;
  const explicitCriterion = /(?:評価|判断)(?:の?(?:基準|目安|材料)|される(?:点|部分|ポイント))/u;
  const elicitsCriterion = /何|ど(?:の|んな|う|れ)|一つ|ひとつ|1つ|具体的に|整理して|確かめて/u;
  const observableFactor = /(?:何|どの点|どんな点|どんなところ)を(?:見て|もって)[^。！？\n]{0,38}(?:判断|評価|思われ|見られ|そう思う)|どの(?:点|部分|あたり)(?:を|で|から)[^。！？\n]{0,24}(?:判断|評価)/u;
  const workResult = /(?:仕事|作業|成果|出来|仕上がり|求められ)[^。！？\n]{0,40}(?:どこまで|どの程度|何ができていれば|何を満たせば|どんな出来)[^。！？\n]{0,35}(?:十分|合格|必要|安心|満た|見て|評価|判断)/u;
  return answer.split(/(?<=[。！？?\n])/u).some((sentence) =>
    asksUser.test(sentence) &&
    !bundledFactors.test(sentence) &&
    ((explicitCriterion.test(sentence) && elicitsCriterion.test(sentence)) ||
      observableFactor.test(sentence) ||
      workResult.test(sentence))
  );
}
