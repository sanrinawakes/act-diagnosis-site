export type VoiceInputStatus = 'idle' | 'starting' | 'listening' | 'stopping';
export interface VoiceRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; [index: number]: { transcript: string } }>;
  }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export function getVoiceInputErrorMessage(code: string): string {
  if (code === 'not-allowed') return 'マイクの使用が許可されていません。ブラウザのサイト設定でACTIのマイクを許可してください。Macをお使いの場合は、システム設定の「プライバシーとセキュリティ」→「マイク」でもブラウザへの許可を確認してください。';
  if (code === 'audio-capture') return 'マイクから音声を取得できませんでした。マイクの接続と、ブラウザで選択している入力機器を確認してください。';
  if (code === 'network') return '音声認識サービスに接続できませんでした。通信環境を確認して再度お試しください。文章を直接入力して相談を続けることもできます。';
  if (code === 'no-speech') return '音声を聞き取れませんでした。もう一度マイクボタンを押してから話してください。';
  if (code === 'unsupported' || code === 'service-not-allowed' || code === 'language-not-supported') return 'このブラウザまたは環境では音声入力を利用できません。最新版のChromeやSafariで開くか、キーボードの音声入力・文字入力をご利用ください。';
  return '音声入力を開始できませんでした。マイクの許可と接続を確認し、もう一度お試しください。文章を直接入力して相談を続けることもできます。';
}

export function createVoiceInputController(options: {
  createRecognition: () => VoiceRecognition | null;
  onStatus: (status: VoiceInputStatus) => void;
  onFinal: (text: string) => void;
  onInterim: (text: string) => void;
  onError: (message: string | null) => void;
}) {
  let active: VoiceRecognition | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let heard = false;
  const clearTimer = () => { if (timer) clearTimeout(timer); timer = null; };
  const finish = (recognition: VoiceRecognition, error?: string, abort = false) => {
    if (active !== recognition) return;
    active = null;
    clearTimer();
    recognition.onstart = recognition.onend = recognition.onerror = recognition.onresult = null;
    if (abort) { try { recognition.abort(); } catch { /* Already stopped. */ } }
    options.onStatus('idle');
    options.onInterim('');
    if (error) options.onError(getVoiceInputErrorMessage(error));
  };
  return {
    start() {
      if (active) return;
      options.onError(null);
      let recognition: VoiceRecognition | null;
      try { recognition = options.createRecognition(); }
      catch { options.onError(getVoiceInputErrorMessage('start-failed')); return; }
      if (!recognition) { options.onError(getVoiceInputErrorMessage('unsupported')); return; }
      active = recognition;
      stopped = false;
      heard = false;
      recognition.lang = 'ja-JP';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.onstart = () => {
        if (active !== recognition || stopped) return;
        clearTimer();
        options.onStatus('listening');
      };
      recognition.onresult = (event) => {
        if (active !== recognition) return;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal && text.trim()) { heard = true; options.onFinal(text.trim()); }
          else interim += text;
        }
        options.onInterim(interim);
      };
      recognition.onerror = (event) => finish(recognition, stopped && event.error === 'aborted' ? undefined : event.error || 'unknown', true);
      recognition.onend = () => finish(recognition, !stopped && !heard ? 'no-speech' : undefined);
      options.onStatus('starting');
      timer = setTimeout(() => finish(recognition, 'start-timeout', true), 15000);
      try { recognition.start(); }
      catch { finish(recognition, 'start-failed', true); }
    },
    stop() {
      const recognition = active;
      if (!recognition || stopped) return;
      stopped = true;
      clearTimer();
      options.onStatus('stopping');
      timer = setTimeout(() => finish(recognition, undefined, true), 3000);
      try { recognition.stop(); } catch { finish(recognition, undefined, true); }
    },
    dispose() {
      if (active) finish(active, undefined, true);
      clearTimer();
    },
  };
}
