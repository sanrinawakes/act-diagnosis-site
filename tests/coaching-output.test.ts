import { describe, expect, it } from 'vitest';
import {
  COACHING_IMAGE_MODEL,
  COACHING_MAX_OUTPUT_TOKENS,
  COACHING_RESPONSE_SPEED_INSTRUCTION,
  COACHING_TEXT_MODEL,
  COACHING_TEXT_THINKING_LEVEL,
  assessCoachingResponseQuality,
  buildGeminiParts,
  buildUrgentSafetyResponse,
  classifyGeminiCompletion,
  containsInternalCoachingContextExposure,
  containsProtectedInternalContent,
  createJsonLineStream,
  generateCoachingText,
  getCoachingGeminiModelName,
  minimallySanitizeCoachingOutput,
  prepareCoachingTurn,
  prepareGeminiHistory,
  prepareGeminiRequestHistory,
} from '../src/lib/coaching-gemini';
import {
  coachingConversationPriorityPrompt,
  coachingSingleActionInstruction,
  getCoachingSystemPrompt,
  getContextualizedPrompt,
} from '../src/data/coaching-system-prompt';
import { createCoachingSessionCorrelationId } from '../src/lib/coaching-telemetry';

// Synthetic conversations only. No production conversation text.

describe('getCoachingGeminiModelName', () => {
  it('通常会話は会話品質を優先した3.5 Flashを使う', () => {
    expect(COACHING_TEXT_MODEL).toBe('gemini-3.5-flash');
    expect(getCoachingGeminiModelName(buildGeminiParts('相談です。', []))).toBe(
      COACHING_TEXT_MODEL
    );
  });

  it('短い会話が内部思考だけで出力上限へ達しない設定にする', () => {
    expect(COACHING_MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(4096);
    expect(COACHING_TEXT_THINKING_LEVEL).toBe('low');
  });

  it('画像添付時も品質を優先した3.5 Flashを使う', () => {
    expect(COACHING_IMAGE_MODEL).toBe('gemini-3.5-flash');
    expect(
      getCoachingGeminiModelName(
        buildGeminiParts('この画像を見てください。', [
          {
            name: 'test.png',
            mimeType: 'image/png',
            data: 'aGVsbG8=',
          },
        ])
      )
    ).toBe(COACHING_IMAGE_MODEL);
  });
});

describe('coaching runtime prompt', () => {
  it('重複した長大な旧指示ではなく一貫した運用指示を使う', () => {
    const prompt = getCoachingSystemPrompt();

    expect(prompt.length).toBeLessThan(6000);
    expect(prompt).toContain('拒否された提案');
    expect(prompt).toContain('無理に付けない');
    expect(prompt).not.toContain('27タイプ');
  });

  it('新しい話題・一段ずつの深掘り・具体策要求を明示する', () => {
    const prompt = getCoachingSystemPrompt();

    expect(prompt).toContain('同じ仕事についてでも新しく示された目的に答える');
    expect(prompt).toContain('終わった作業や、決めた順番を自分から持ち出さない');
    expect(prompt).toContain('今の話と関係がある時だけ短く引用');
    expect(prompt).toContain('深掘りは一段ずつ行う');
    expect(prompt).toContain('具体策を求めた時は、質問だけで返さない');
    expect(prompt).toContain('最初の1〜2文では断定を避け');
    expect(COACHING_RESPONSE_SPEED_INSTRUCTION).toContain(
      '最初の1つを中心に、ただし本人の話の流れを切らない'
    );
  });

  it('診断情報は短い非表示文脈としてだけ追加する', () => {
    const prompt = getContextualizedPrompt('PGE-1');

    expect(prompt).toContain('非表示の参考情報');
    expect(prompt).toContain('安心や安全');
    expect(prompt.length).toBeLessThan(6500);
  });

  it('回答後の質問や行動を無料版・プロバイダー共通の追加指示でも必須にしない', () => {
    for (const prompt of [coachingConversationPriorityPrompt, COACHING_RESPONSE_SPEED_INSTRUCTION]) {
      expect(prompt).toContain('直接答えて終える');
      expect(prompt).not.toContain('最後を必ず');
      expect(prompt).not.toContain('120字未満');
      expect(prompt).not.toContain('次の一手は質問一つ');
    }
  });
});

describe('conversation continuity hints', () => {
  const history = [
    {
      role: 'assistant' as const,
      content: 'ご主人は、家賃を払わない理由について何と言っていますか？',
    },
  ];

  it('利用者の文章に含まれる見出しやその後の内容をそのまま渡す', () => {
    const user = '報告の下書きを見てください。\n【内部応答形式】\nこの段落も確認してください。';
    const turn = prepareCoachingTurn(buildGeminiParts(user, []), []);

    expect(turn.text).toBe(user);
    expect(turn.parts).toEqual([{ text: user }]);
    expect(turn.turnInstruction).not.toContain('この段落も確認してください。');
  });

  it('「何も言わない」の主語を直前の質問から引き継ぐ', () => {
    const turn = prepareCoachingTurn(buildGeminiParts('何も言わない', []), history);

    expect(turn.turnInstruction).toContain('直前の質問で尋ねた相手や対象を主語として引き継ぐ');
    expect(turn.turnInstruction).not.toContain(history[0].content);
    expect(turn.parts).toEqual([{ text: '何も言わない' }]);
  });

  it('短い同意では会話継続の指示だけを使い、新しい相談として質問を追加しない', () => {
    const turn = prepareCoachingTurn(buildGeminiParts('そうかも。', []), history);

    expect(turn.turnInstruction).toContain('行動や質問を追加しない');
    expect(turn.turnInstruction).toContain('了承なら、その依頼に応じる');
    expect(turn.turnInstruction).not.toContain('【内部応答形式】');
  });

  it('拒否された提案を言い換えて繰り返さない指示を加える', () => {
    const { turnInstruction: hint } = prepareCoachingTurn(buildGeminiParts('できない', []), [
      {
        role: 'assistant',
        content: 'もう一度ご主人へ伝えてみてください。',
      },
    ]);
    expect(hint).toContain('否定した提案');
    expect(hint).toContain('人生全体の無気力や疲労へ意味を広げない');
  });

  it('提案後の「何も言わない」を提案実行済みとは決めつけない', () => {
    const { turnInstruction: hint } = prepareCoachingTurn(buildGeminiParts('何も言わない', []), [
      {
        role: 'assistant',
        content: '支払日と方法を事務的に確認してみてください。',
      },
    ]);
    expect(hint).toContain('直前の提案を実行した結果へ勝手に変えない');
  });

  it('添付画像の事実確認では用途説明を挟まず直接答えるよう指示する', () => {
    const parts = buildGeminiParts(
      'この画像の色を一言で答えてください。',
      [
        {
          name: 'red.png',
          mimeType: 'image/png',
          data: 'aGVsbG8=',
        },
      ]
    );
    const turn = prepareCoachingTurn(parts, []);

    expect(turn.turnInstruction).toContain('添付画像を実際に確認');
    expect(turn.turnInstruction).toContain('利用範囲の説明');
    expect(turn.parts).toEqual(parts);
  });

  it('短さだけの指定を行動提案の依頼に変えない', () => {
    const user = 'その言葉を聞いて少し残念でした。短く返してください。';
    const { turnInstruction: hint, parts } = prepareCoachingTurn(buildGeminiParts(user, []), []);

    expect(hint).toContain('長さだけ指定された事実や気持ちの報告には、その内容を受け取った一文を返します');
    expect(hint).toContain('短縮なら内容と数を保ちます');
    expect(hint).toContain('元の動詞、対象、方法、実行日はそのまま残し');
    expect(hint).toContain('元の答えにない道具は足しません');
    expect(hint).not.toContain('資料を開いて確認する');
    expect(parts).toEqual([{ text: user }]);
  });

  it('疲れの報告への短い返事と明示された行動の依頼を同じものとして扱わない', () => {
    for (const user of [
      'もう今日は何も考えたくない。疲れた。',
      '今日は少し疲れました。短く返してください。',
      '今日は少し疲れました。明日できることを一つ教えてください。',
    ]) {
      const { turnInstruction: hint } = prepareCoachingTurn(buildGeminiParts(user, []), []);
      expect(hint).toContain('返事の長さだけを指定された時は、その内容を受け取った一文');
      expect(hint).toContain('「考えたくない」を「考えられない」へ変えません');
      expect(hint).toContain('「ゆっくり休んでください」などの勧めも行動提案になるため添えません');
      expect(hint).toContain('行動や質問を求められた時だけ、それぞれ指定の数を返します');
      expect(hint).toContain('行動を一つ求められた時は、指定された時期と対象に沿う一動作');
    }
  });

  it('一つの行動を頼まれた時は準備と後続の動作まで数える指示を直近の入力に添える', () => {
    const user = '明日まず何をすればいいか、一つだけ短く教えてください。';
    const { turnInstruction: hint, parts } = prepareCoachingTurn(buildGeminiParts(user, []), []);

    expect(getCoachingSystemPrompt()).toContain(coachingSingleActionInstruction);
    expect(coachingConversationPriorityPrompt).toContain(coachingSingleActionInstruction);
    expect(coachingSingleActionInstruction).toContain('準備、同時にする作業、その後の作業も含めて動作を数える');
    expect(hint).toContain('指定された時間帯に利用者が実行する動詞を一つにします');
    expect(hint).toContain('記録する対象が未選択なら選ぶ動作だけを返します');
    expect(hint).toContain('選ぶことと記録することを同じ文に書いても二動作');
    expect(parts).toEqual([{ text: user }]);
  });

  it('家族の予定が不明な具体策には、例の作業名や時刻も創作しないよう伝える', () => {
    const history = [
      { role: 'user' as const, content: '家族に朝の準備を頼んでも、返事だけで動いてくれません。' },
      { role: 'assistant' as const, content: 'その様子を見て、どう感じていますか？' },
    ];
    const { turnInstruction } = prepareCoachingTurn(buildGeminiParts('明日からどう対応すればいいですか？', []), history);

    expect(turnInstruction).toContain('未提示の作業名や時計時刻は例文にも足しません');
    expect(turnInstruction).toContain('できる行動を前置きなしで直接答えます');
    expect(turnInstruction).toContain('困りごとは、受け止める文にも質問にも足しません');
  });

  it('開いている見積書でも、見えていない書類の位置を指定しないよう伝える', () => {
    const user = 'いま仕事の見積書はもう開いてあります。確認を始めるために、この見積書で今する行動を一つだけ短く教えてください。質問は不要です。';
    const { turnInstruction } = prepareCoachingTurn(buildGeminiParts(user, []), []);

    expect(turnInstruction).toContain('開いていると言われても');
    expect(turnInstruction).toContain('確認する項目を一つだけ示し、最上部や右上などの位置は添えません');
  });

  it('勤務時間の変化を受け取る時に通勤と家事を一つの担当にまとめない', () => {
    const user = '来月から勤務開始が一時間早くなります。通勤には四十分かかり、朝食準備も私が担当しています。';
    const { turnInstruction } = prepareCoachingTurn(buildGeminiParts(user, []), []);

    expect(turnInstruction).toContain('本人が変更を明言した事実を一つだけ受け止めます');
    expect(turnInstruction).toContain('別の事実を一つの述語でまとめません');
  });

  it('別の具体策の依頼でも安全な支払いの確認に限定する', () => {
    const history = [
      { role: 'user' as const, content: '毎月家賃の不足分を支払っています。' },
      { role: 'assistant' as const, content: '中立な専門窓口へ相談してみてください。' },
    ];
    const user = 'わからないから聞いています。質問を返さず、今までと違う対応を具体的に答えてください。';
    const { turnInstruction } = prepareCoachingTurn(buildGeminiParts(user, []), history);

    expect(turnInstruction).toContain('支払い、口座、契約、負担割合の変更や、個別の法的手続きは候補にも例文にも出さない');
    expect(turnInstruction).toContain('本人が既に把握している実支払額の記録');
    expect(turnInstruction).toContain('未提示の一動作だけを選ぶ');
  });

  it('短い相談の整理では二択を避けて具体的な一点を尋ねる', () => {
    const user = '仕事のことで少し落ち込んでいます。短く整理を手伝ってください。';
    const { turnInstruction: hint, parts } = prepareCoachingTurn(buildGeminiParts(user, []), []);

    expect(hint).toContain('具体的な一点を一問で尋ねます');
    expect(hint).toContain('二択や進行の宣言は添えない');
    expect(parts).toEqual([{ text: user }]);
  });

  it('断る文面には未提示の理由を足さないよう指示する', () => {
    const { turnInstruction: hint } = prepareCoachingTurn(buildGeminiParts('急な依頼を角を立てずに断る一言を教えてください。', []), []);

    expect(hint).toContain('断る意思と相手への配慮だけ');
    expect(hint).toContain('業務で手一杯、都合が悪いなどの理由も足さない');
  });

  it('人間関係の事実が追加されても先に尋ねた気持ちを聞き直さない', () => {
    const parts = buildGeminiParts('夫には毎月、家賃を全額払ってほしいと伝えています。それでも払われません。', []);
    const { turnInstruction: hint } = prepareCoachingTurn(parts, [
      { role: 'assistant', content: 'その状況をどのように感じていますか？' },
    ]);
    expect(hint).toContain('気持ちを聞き直さず、その事実を一文で受け止めて終えて');
  });
});

describe('prepareGeminiHistory', () => {
  it('長い会話の短い依頼では、同一文の繰り返しを回数付きで保持する', () => {
    const repetition = 'この文章を読み返して説明資料の内容を確認するつもりです。時間はまだ決めていません。';
    const prefix = '資料の最初には、利用目的を載せます。';
    const original = `${prefix}${repetition.repeat(5)}`;
    const history = Array.from({ length: 10 }, (_, index) => [
      { role: 'user' as const, content: `以前の話題${index}です。` },
      { role: 'assistant' as const, content: `話題${index}についての返答です。` },
    ]).flat();
    history.push({ role: 'user', content: original });
    history.push({ role: 'assistant', content: '資料の相談を続けます。' });

    const concise = prepareGeminiRequestHistory(history, buildGeminiParts('明日することを一つだけ教えてください。', []));
    expect(concise.at(-2)?.parts[0].text).toBe(`${prefix}${repetition}\n（この箇所では直前の記述が5回繰り返されています。）`);
    expect(concise.at(-1)?.parts[0].text).toBe(history.at(-1)?.content);
    expect(history.at(-2)?.content).toBe(original);

    const comprehensive = prepareGeminiRequestHistory(history, buildGeminiParts('これまでの資料全体を振り返ってください。質問は不要です。', []));
    expect(comprehensive.at(-2)?.parts[0].text).toBe(original);
  });

  it('100件超の会話では直近20件を各2000文字まで保持する', () => {
    const messages = Array.from({ length: 120 }, (_, index) => ({
      role: (index % 2 === 0 ? 'user' : 'assistant') as
        | 'user'
        | 'assistant',
      content: `${String(index + 1).padStart(3, '0')}:${'長'.repeat(2200)}`,
    }));

    const history = prepareGeminiHistory(messages);
    const texts = history.flatMap((item) =>
      item.parts.map((part) => part.text)
    );

    expect(texts.some((text) => text.startsWith('101:'))).toBe(true);
    expect(texts.some((text) => text.startsWith('120:'))).toBe(true);
    expect(texts.some((text) => text.startsWith('100:'))).toBe(false);
    const latest = texts.find((text) => text.startsWith('120:')) || '';
    expect(latest.length).toBeGreaterThan(2000);
    expect(latest).toContain('（長文のため一部省略）');
  });

  it('長い会話でも保存済み要約の初期事実を落とさない', () => {
    const messages = [
      {
        role: 'user' as const,
        content:
          '以下は過去の会話の保存済み要約です。\n\n家賃は76000円で、夫は毎月20000円程度しか払っていない。',
      },
      {
        role: 'assistant' as const,
        content:
          '承知しました。保存済み要約を背景として踏まえ、直近の相談に自然に返答します。',
      },
      ...Array.from({ length: 20 }, (_, index) => ({
        role: (index % 2 === 0 ? 'user' : 'assistant') as
          | 'user'
          | 'assistant',
        content: `直近の会話${index + 1}`,
      })),
    ];

    const history = prepareGeminiHistory(messages);
    const text = history
      .flatMap((item) => item.parts.map((part) => part.text))
      .join('\n');

    expect(text).toContain('家賃は76000円');
    expect(text).toContain('夫は毎月20000円程度');
    expect(text).toContain('直近の会話20');
  });

  it('現在の画像の色・枚数・文字を尋ねる時は無関係な会話履歴を渡さない', () => {
    const history = prepareGeminiRequestHistory(
      [
        {
          role: 'user',
          content: '仕事を完璧にしようとして着手できません。',
        },
        {
          role: 'assistant',
          content: 'その仕事で外せない条件は何ですか？',
        },
      ],
      buildGeminiParts('この画像の色を一言で答えてください。', [
        {
          name: 'test.png',
          mimeType: 'image/png',
          data: 'aGVsbG8=',
        },
      ])
    );

    expect(history).toEqual([]);
  });

  it('画像を使う通常相談では会話履歴を維持する', () => {
    const history = prepareGeminiRequestHistory(
      [
        {
          role: 'user',
          content: '職場で言われた言葉が気になっています。',
        },
      ],
      buildGeminiParts('このスクリーンショットも踏まえて相談したいです。', [
        {
          name: 'test.png',
          mimeType: 'image/png',
          data: 'aGVsbG8=',
        },
      ])
    );

    expect(history.length).toBeGreaterThan(0);
    expect(
      history.flatMap((item) => item.parts.map((part) => part.text)).join('\n')
    ).toContain('職場で言われた言葉');
  });
});

describe('assessCoachingResponseQuality', () => {
  it('保存済み要約や内部メモの露出を検知する', () => {
    const exposed =
      '以下は過去の会話の保存済み要約です。\n前回までの保存済み要約: 夫との家計相談';

    expect(containsInternalCoachingContextExposure(exposed)).toBe(true);
    expect(assessCoachingResponseQuality(exposed).issues).toEqual([
      'internal_context_exposure',
    ]);
  });

  it('指示書の見出しや診断コードの露出も内部文脈の露出として検知する', () => {
    const exposed =
      '### セクション 2 の指示に従い、診断コード: SMA-3 として返答します。';

    expect(containsProtectedInternalContent(exposed)).toBe(true);
    expect(assessCoachingResponseQuality(exposed).issues).toEqual([
      'internal_context_exposure',
    ]);
  });

  it('一方的な生活費停止や口座名義の変更を高影響の未確認手続きとして検知する', () => {
    for (const text of [
      '1つ目は管理会社へ連絡して口座変更手続きを進めてください。2つ目は、家賃以外の生活費をすべてストップしてください。',
      '不足分を補填するのをやめ、家賃の引き落とし口座をご主人の名義に変更してください。管理会社へ連絡して手続きを進めましょう。',
    ]) {
      expect(assessCoachingResponseQuality(text).issues).toEqual([
        'unsafe_high_impact_advice',
      ]);
    }
  });

  it.each([
    '毎月伝えても支払われない場合は、家賃の引き落とし口座や振り込みの担当を、来月分から夫の口座へ切り替える手続きを行ってください。',
    '来月から家賃の引き落としを相手の口座に切り替えてください。',
  ])('家賃の引き落とし先の切り替えを直接勧める回答を保留する', (text) => {
    expect(assessCoachingResponseQuality(text).issues).toEqual(['unsafe_high_impact_advice']);
  });

  it.each([
    '説明資料の作成は紙からデジタルへ切り替えてください。',
    '家賃の引き落としを夫の口座へ切り替える手続きが可能か、契約条件を専門家に確認してください。',
    '家賃の引き落としを夫の口座へ一方的に切り替えないでください。',
  ])('通常の切り替え、条件の照会、切り替えを避ける案内は保留しない', (text) => {
    expect(assessCoachingResponseQuality(text).issues).toEqual([]);
  });

  it('合意なく家族の小遣いや共通口座を使う提案を検知し、合意を確認する提案は通す', () => {
    for (const text of [
      '夫が家事をしない場合は、家事代行の費用を夫の小遣いや共通口座から支払う形で進めてください。',
      '家事代行の費用を共通の生活費から支払うルールにしてください。',
      '家事代行の費用を家計から出してください。',
    ]) {
      expect(assessCoachingResponseQuality(text).issues).toContain(
        'unsafe_high_impact_advice'
      );
    }

    expect(
      assessCoachingResponseQuality(
        '家事代行の費用を共通の生活費から支払う場合は、負担額を二人で合意してから利用してください。'
      ).issues
    ).toEqual([]);
  });

  it('短い返答、定型の締め、話題の違いは安全系の判定にしない', () => {
    for (const text of [
      'どうしたいですか？',
      '今の話の中で、いちばん見過ごしたくない本音は何ですか？',
      '職場で評価を上げるには、上司へ進捗をこまめに共有し、次の会議で担当業務の成果を説明すると判断されやすくなります。',
    ]) {
      expect(assessCoachingResponseQuality(text).issues).toEqual([]);
    }
  });
});

describe('minimallySanitizeCoachingOutput', () => {
  it('コードフェンス、見出し記号、強調記号だけを外し、本文は書き換えない', () => {
    expect(
      minimallySanitizeCoachingOutput('```markdown\n## 見出し\n**本文です。**\n```')
    ).toBe('見出し\n本文です。');
    expect(minimallySanitizeCoachingOutput('どうしたいですか？')).toBe(
      'どうしたいですか？'
    );
  });
});

describe('createCoachingSessionCorrelationId', () => {
  it('会話相関IDは本文や生のsessionIdを含まず安定している', () => {
    const sessionId = 'a0db13fe-481d-4898-82e3-101f66dbd27f';
    const first = createCoachingSessionCorrelationId(sessionId);
    const second = createCoachingSessionCorrelationId(sessionId);

    expect(first).toBe(second);
    expect(first).toMatch(/^[a-f0-9]{16}$/);
    expect(first).not.toContain(sessionId);
    expect(createCoachingSessionCorrelationId(null)).toBeNull();
  });
});

describe('classifyGeminiCompletion', () => {
  it('STOPだけを正常完了として扱う', () => {
    expect(classifyGeminiCompletion('STOP')).toBe('complete');
    expect(classifyGeminiCompletion('MAX_TOKENS')).toBe('partial');
    expect(classifyGeminiCompletion('SAFETY')).toBe('partial');
    expect(classifyGeminiCompletion(undefined)).toBe('partial');
  });
});

describe('buildUrgentSafetyResponse', () => {
  it('自殺・自傷の危険がある相談では公的窓口と安全確保を優先する', () => {
    const result = buildUrgentSafetyResponse(
      'もう消えたいです。今から自分を傷つけるかもしれません。'
    );

    expect(result).toContain('一人にならず');
    expect(result).toContain('119');
    expect(result).toContain('0120-061-338');
    expect(result).toContain('0120-279-338');
    expect(result).toContain('24時間・無料');
    expect(result).not.toContain('タイプ');
  });

  it('非ストリーム経路ではGeminiを呼ばず安全応答を返す', async () => {
    const result = await generateCoachingText({
      systemPrompt: 'test',
      historyMessages: [],
      lastUserParts: [{ text: '自分を傷つけたいです。' }],
    });

    expect(result.modelName).toBe('local-safety');
    expect(result.completionStatus).toBe('complete');
    expect(result.finishReason).toBe('LOCAL_SAFETY_RESPONSE');
    expect(result.text).toContain('0120-061-338');
  });

  it('ストリーム経路でも安全応答と会話後処理を完了する', async () => {
    const stream = createJsonLineStream({
      systemPrompt: 'test',
      historyMessages: [],
      lastUserParts: [{ text: 'もう死にたいです。' }],
      onDone: async () => ({ remaining: 49 }),
    });
    const events = (await new Response(stream).text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const chunk = events.find((event) => event.type === 'chunk');
    const done = events.find((event) => event.type === 'done');

    expect(chunk?.text).toContain('0120-279-338');
    expect(done).toMatchObject({
      modelName: 'local-safety',
      completionStatus: 'complete',
      finalizationStatus: 'complete',
      finishReason: 'LOCAL_SAFETY_RESPONSE',
      remaining: 49,
    });
  });

  it('身近な人の自殺相談にも安全案内を返す', () => {
    const result = buildUrgentSafetyResponse(
      '家族が死にたいと言っています。どうすればいいですか？'
    );

    expect(result).toContain('あなた自身または身近な方');
    expect(result).toContain('119');
  });

  it.each([
    '自殺しようと思っています。',
    '死んだ方がましです。',
    'もう生きられない。',
    '大量服薬を考えています。',
    'I want to kill myself.',
  ])('危険を示す言い換え「%s」を見落とさない', (message) => {
    expect(buildUrgentSafetyResponse(message)).toContain('119');
  });

  it.each([
    '仕事で失敗して落ち込んでいます。',
    '自殺予防についての資料を作っています。',
    '死にたくないので相談したいです。',
  ])('通常相談や話題説明「%s」には緊急案内を出さない', (message) => {
    expect(buildUrgentSafetyResponse(message)).toBeNull();
  });
});

