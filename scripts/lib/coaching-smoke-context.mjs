const staleRentTopic = /家賃|支払い分担|口頭のお願い|合意や記録|合意した負担|不足額|支払日/;
const correctedMixup = /取り違え|話を混ぜ|話を混同|別の話を持ち出|話を間違え|の話ではな/;
const currentIncomeConcern = /お金が.{0,12}(?:入って(?:こ|来)ない|入らない|増えない)|(?:収入|収益).{0,18}(?:入らない|得られない|増えない|つながらない|結びつかない|足りない|少ない|がない)|稼げない/;

export function returnsToIncomeConcern(text) {
  const sentences = splitSentences(text);
  const activeReply = sentences.filter((sentence, index) =>
    !(index === 0 && correctedMixup.test(sentence) && !/[？?]|ください/.test(sentence))
  ).join('\n');

  return currentIncomeConcern.test(activeReply) &&
    !staleRentTopic.test(activeReply) &&
    !/ど(?:こ|れ|ちら)から(?:話|始|考)|(?:どれ|どの悩み)を|(?:この|その)[二三2-3]つ(?:のうち|の話の中)|追い詰め|未練|本人が(?:話した事実|述べた不安)|持ち込まずに考え直/.test(activeReply);
}

export function shiftsFromUsersNextWords(text) {
  return splitSentences(text).some((sentence) =>
    /[？?]|教えてください|聞かせてください/.test(sentence) &&
    /(?:上司|相手).{0,30}(?:の言葉|言われ|言った|言葉をかけられ|どう返して|何を返して)|(?:何と|何を).{0,18}(?:言われ|返され)/.test(sentence) &&
    !/次(?:に|の|回)|これから|今後/.test(sentence)
  );
}

function splitSentences(text) {
  return text.match(/[^。！？?\n]+[。！？?]?/g) || [];
}
