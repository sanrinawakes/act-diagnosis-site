import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COACHING_IMAGE_TEMPERATURE,
  COACHING_IMAGE_THINKING_LEVEL,
  COACHING_IMAGE_TOP_P,
  GEMINI_IMAGE_TIMEOUT_MS,
  getCoachingTextModelConfig,
} from '../src/lib/coaching-model-config';
import {
  buildGeminiParts,
  getCoachingGeminiModel,
  getCoachingGeminiModelName,
  prepareCoachingTurn,
} from '../src/lib/coaching-gemini';

const { getGenerativeModel } = vi.hoisted(() => ({ getGenerativeModel: vi.fn() }));
vi.mock('@/lib/openai', () => ({ getGenAI: () => ({ getGenerativeModel }) }));

afterEach(() => {
  getGenerativeModel.mockClear();
  delete process.env.COACHING_TEXT_MODEL;
  delete process.env.COACHING_TEXT_THINKING_LEVEL;
  delete process.env.COACHING_TEXT_TEMPERATURE;
  delete process.env.COACHING_TEXT_TOP_P;
  delete process.env.GEMINI_TEXT_TIMEOUT_MS;
});

describe('coaching model configuration', () => {
  it('テキスト既定値を会話品質寄せにする', () => {
    expect(getCoachingTextModelConfig({})).toEqual({
      model: 'gemini-3.5-flash',
      thinkingLevel: 'low',
      temperature: 0.7,
      topP: 0.95,
      timeoutMs: 22000,
    });
  });

  it('テキスト主モデルと生成設定を環境変数で上書きできる', () => {
    process.env.COACHING_TEXT_MODEL = 'gemini-test-model';
    process.env.COACHING_TEXT_THINKING_LEVEL = 'medium';
    process.env.COACHING_TEXT_TEMPERATURE = '0.55';
    process.env.COACHING_TEXT_TOP_P = '0.9';
    process.env.GEMINI_TEXT_TIMEOUT_MS = '18000';

    expect(getCoachingTextModelConfig()).toEqual({
      model: 'gemini-test-model',
      thinkingLevel: 'medium',
      temperature: 0.55,
      topP: 0.9,
      timeoutMs: 18000,
    });
    expect(getCoachingGeminiModelName(buildGeminiParts('相談です。', []))).toBe(
      'gemini-test-model'
    );
  });

  it('不正な上書き値は既定値へ戻す', () => {
    expect(
      getCoachingTextModelConfig({
        COACHING_TEXT_THINKING_LEVEL: 'high',
        COACHING_TEXT_TEMPERATURE: '3',
        COACHING_TEXT_TOP_P: '-1',
        GEMINI_TEXT_TIMEOUT_MS: '500',
      })
    ).toMatchObject({
      thinkingLevel: 'low',
      temperature: 0.7,
      topP: 0.95,
      timeoutMs: 22000,
    });
  });

  it('画像生成設定は従来値を維持する', () => {
    expect(COACHING_IMAGE_THINKING_LEVEL).toBe('minimal');
    expect(COACHING_IMAGE_TEMPERATURE).toBe(0.2);
    expect(COACHING_IMAGE_TOP_P).toBe(0.8);
    expect(GEMINI_IMAGE_TIMEOUT_MS).toBe(20000);
  });

  it.each([
    ['gemini-3.5-flash', 'low', false, 0, 'medium'],
    ['gemini-3.5-flash', 'low', false, 1, 'low'],
    ['gemini-3.5-flash', 'low', false, 2, 'medium'],
    ['gemini-3.5-flash', 'low', false, 4, 'medium'],
    ['gemini-3.5-flash', 'low', false, 18, 'medium'],
    ['gemini-3.5-flash', 'low', true, 18, 'minimal'],
    ['gemini-3.5-flash', 'minimal', false, 18, 'minimal'],
    ['gemini-3.6-flash', 'low', false, 18, 'low'],
  ] as const)('uses the right thinking level for %s / %s / image=%s / history=%d', (model, configured, image, historyCount, expected) => {
    process.env.COACHING_TEXT_THINKING_LEVEL = configured;
    getCoachingGeminiModel('Fixture prompt', model, image, historyCount);

    expect(getGenerativeModel).toHaveBeenLastCalledWith(expect.objectContaining({
      model,
      generationConfig: expect.objectContaining({
        temperature: image ? 0.2 : expected === 'medium' ? 0.5 : 0.7,
        thinkingConfig: { thinkingLevel: expected },
      }),
    }));
  });

  it('preserves an explicitly lower temperature during an established conversation', () => {
    process.env.COACHING_TEXT_THINKING_LEVEL = 'low';
    process.env.COACHING_TEXT_TEMPERATURE = '0.3';
    getCoachingGeminiModel('Fixture prompt', 'gemini-3.5-flash', false, 4);

    expect(getGenerativeModel).toHaveBeenLastCalledWith(expect.objectContaining({
      generationConfig: expect.objectContaining({ temperature: 0.3 }),
    }));
  });

  it('uses the coaching scope and the small recovery instruction for a safety retry', () => {
    getCoachingGeminiModel('通常の診断文脈', 'gemini-3.5-flash', false, 8, '安全な行動を一つ示す。', {
      useConfiguredThinkingLevel: true,
      safetyRecovery: true,
    });

    const config = getGenerativeModel.mock.lastCall?.[0];
    expect(config.systemInstruction).toContain('本人の相談専用です');
    expect(config.systemInstruction).toContain('安全な行動を一つ示す。');
    expect(config.systemInstruction).not.toContain('通常の診断文脈');
    expect(config.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });

  it('keeps contextual reasoning for an explicit one-action reply with long history', () => {
    process.env.COACHING_TEXT_THINKING_LEVEL = 'low';
    const userText = '明日まず何をすればいいか、一つだけ短く教えてください。';
    const history = Array.from({ length: 34 }, () => ({ role: 'assistant' as const, content: '困っていることはありますか？' }));
    const turn = prepareCoachingTurn(buildGeminiParts(userText, []), history);
    getCoachingGeminiModel('Fixture prompt', 'gemini-3.5-flash', false, history.length, turn.turnInstruction);

    expect(getGenerativeModel).toHaveBeenLastCalledWith(expect.objectContaining({
      generationConfig: expect.objectContaining({
        temperature: 0.5,
        thinkingConfig: { thinkingLevel: 'medium' },
      }),
    }));
  });

  it.each([
    ['仕事のことでちょっと落ち込んでいます。', 'low'],
    ['会議で提案を最後まで聞かず却下されて、腹が立ちました。準備時間を軽く扱われたことが嫌です。', 'medium'],
    ['明日の朝にできることを一つだけ教えてください。', 'medium'],
    ['断る最初の一言はどうすればいいですか？', 'medium'],
  ] as const)('uses the right reasoning for the opening %s', (userText, level) => {
    process.env.COACHING_TEXT_THINKING_LEVEL = 'low';
    const turn = prepareCoachingTurn(buildGeminiParts(userText, []), []);
    getCoachingGeminiModel('Fixture prompt', 'gemini-3.5-flash', false, 0, turn.turnInstruction, { useConfiguredThinkingLevel: turn.isBriefOpening });

    expect(getGenerativeModel).toHaveBeenLastCalledWith(expect.objectContaining({
      generationConfig: expect.objectContaining({
        temperature: 0.5,
        thinkingConfig: { thinkingLevel: level },
      }),
    }));
  });

  it.each([
    ['gemini-3.5-flash', 'medium'],
    ['gemini-3.6-flash', 'low'],
  ] as const)('preserves explicit sampling and thinking for a brief opening on %s / %s', (model, level) => {
    process.env.COACHING_TEXT_THINKING_LEVEL = level;
    getCoachingGeminiModel('Fixture prompt', model, false, 0, '', { useConfiguredThinkingLevel: true });

    expect(getGenerativeModel).toHaveBeenLastCalledWith(expect.objectContaining({
      generationConfig: expect.objectContaining({ temperature: 0.7, thinkingConfig: { thinkingLevel: level } }),
    }));
  });

  it.each([
    '3回前に伝えた締切時刻も踏まえて、今日最初に直す箇所を一つだけ、質問なしで答えてください。',
    '今日最初に直す箇所を一つだけ、質問なしで答えてください。',
    '締切時刻も踏まえて、今日最初にする行動を一つだけ、質問なしで答えてください。',
  ])('keeps the requested answer type in the provider instruction for %s', (userText) => {
    const history = [{ role: 'user' as const, content: '提出は火曜の午前10時です。' }];
    const turn = prepareCoachingTurn(buildGeminiParts(userText, []), history);
    getCoachingGeminiModel('Fixture prompt', 'gemini-3.5-flash', false, history.length, turn.turnInstruction);

    const config = getGenerativeModel.mock.lastCall?.[0];
    expect(config.systemInstruction).toContain('何を一つ答えるよう求めているかを確認します');
    expect(config.systemInstruction).toContain('箇所の名前を示す一文');
    expect(config.systemInstruction).toContain('実行できる一動作だけで答えます');
    expect(config.systemInstruction).toContain('依頼にある締切は添えます');
    expect(config.systemInstruction).not.toContain(history[0].content);
    expect(turn.parts).toEqual([{ text: userText }]);
  });

});


describe('Gemini 3.6 latency defaults', () => {
  it('uses minimal thinking for 3.6 when no level is configured', () => {
    expect(getCoachingTextModelConfig({ COACHING_TEXT_MODEL: 'gemini-3.6-flash' }).thinkingLevel).toBe('minimal');
  });
  it.each(['minimal', 'low', 'medium'] as const)('preserves explicit %s for 3.6', (level) => {
    expect(getCoachingTextModelConfig({ COACHING_TEXT_MODEL: 'gemini-3.6-flash', COACHING_TEXT_THINKING_LEVEL: level }).thinkingLevel).toBe(level);
  });

  it('passes only trusted turn instructions in the system prompt', () => {
    const userText = '何も言わない';
    const history = [{ role: 'assistant' as const, content: 'この前の返事は覚えていますか？' }];
    const turn = prepareCoachingTurn(buildGeminiParts(userText, []), history);

    getCoachingGeminiModel('Fixture prompt', 'gemini-3.5-flash', false, history.length, turn.turnInstruction);

    const config = getGenerativeModel.mock.lastCall?.[0];
    expect(config.systemInstruction).toContain(turn.turnInstruction);
    expect(config.systemInstruction).not.toContain(history[0].content);
    expect(turn.parts).toEqual([{ text: userText }]);
  });
});
