import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVoiceInputController, type VoiceRecognition } from '../src/lib/coaching-voice-input';

function fixture() {
  const recognition: VoiceRecognition = { lang: '', continuous: true, interimResults: false, onstart: null, onend: null, onerror: null, onresult: null, start: vi.fn(), stop: vi.fn(), abort: vi.fn() };
  const onStatus = vi.fn(), onError = vi.fn(), onFinal = vi.fn(), onInterim = vi.fn();
  const createRecognition = vi.fn(() => recognition as VoiceRecognition | null);
  const controller = createVoiceInputController({ createRecognition, onStatus, onError, onFinal, onInterim });
  return { recognition, onStatus, onError, onFinal, onInterim, createRecognition, controller };
}
afterEach(() => vi.useRealTimers());
describe('coaching microphone lifecycle', () => {
  it('shows a reason instead of silently resetting when microphone permission is denied', () => {
    const f = fixture(); f.controller.start();
    f.recognition.onerror?.({ error: 'not-allowed' });
    expect(f.onError).toHaveBeenLastCalledWith(expect.stringContaining('マイクの使用が許可されていません'));
    expect(f.onStatus).toHaveBeenLastCalledWith('idle');
    expect(f.recognition.abort).toHaveBeenCalledOnce();
    expect(f.onFinal).not.toHaveBeenCalled();
  });
  it.each(['network', 'audio-capture', 'no-speech', 'service-not-allowed', 'unknown'])('gives actionable feedback after %s', (error) => {
    const f = fixture(); f.controller.start(); f.recognition.onerror?.({ error });
    expect(f.onError.mock.calls.at(-1)?.[0]).toBeTruthy();
    expect(f.onStatus).toHaveBeenLastCalledWith('idle');
  });
  it('starts only once and waits for the actual start event', () => {
    const f = fixture(); f.controller.start(); f.controller.start();
    expect(f.createRecognition).toHaveBeenCalledOnce();
    expect(f.recognition.start).toHaveBeenCalledOnce();
    expect(f.onStatus).toHaveBeenLastCalledWith('starting');
    f.recognition.onstart?.();
    expect(f.onStatus).toHaveBeenLastCalledWith('listening');
  });
  it('does not insert interim results or failure messages into the user input', () => {
    const f = fixture(); f.controller.start(); f.recognition.onstart?.();
    f.recognition.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: '途中の音声' } }] });
    expect(f.onFinal).not.toHaveBeenCalled();
    expect(f.onInterim).toHaveBeenLastCalledWith('途中の音声');
    f.recognition.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: '確定した音声' } }] });
    expect(f.onFinal).toHaveBeenCalledExactlyOnceWith('確定した音声');
    f.recognition.onend?.(); expect(f.onError).toHaveBeenLastCalledWith(null);
  });
  it('catches a synchronous start failure and allows retry', () => {
    const f = fixture(); vi.mocked(f.recognition.start).mockImplementationOnce(() => { throw Error('blocked'); });
    expect(() => f.controller.start()).not.toThrow();
    expect(f.onError.mock.calls.at(-1)?.[0]).toContain('開始できません');
    f.controller.start(); expect(f.recognition.start).toHaveBeenCalledTimes(2);
  });
  it('cleans up stale events and stops a permission prompt that never completes', () => {
    vi.useFakeTimers(); const f = fixture(); f.controller.start();
    const staleStart = f.recognition.onstart;
    vi.advanceTimersByTime(15000);
    expect(f.onStatus).toHaveBeenLastCalledWith('idle');
    expect(f.recognition.abort).toHaveBeenCalledOnce();
    staleStart?.(); expect(f.onStatus).toHaveBeenLastCalledWith('idle');
  });
  it('stops idempotently without claiming microphone failure', () => {
    vi.useFakeTimers(); const f = fixture(); f.controller.start(); f.controller.stop(); f.controller.stop();
    expect(f.recognition.stop).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(3000);
    expect(f.onStatus).toHaveBeenLastCalledWith('idle');
    expect(f.onError).toHaveBeenLastCalledWith(null);
  });
  it('reports unsupported browsers without attempting to start', () => {
    const f = fixture(); f.createRecognition.mockReturnValue(null); f.controller.start();
    expect(f.recognition.start).not.toHaveBeenCalled();
    expect(f.onError.mock.calls.at(-1)?.[0]).toContain('音声入力を利用できません');
  });
  it('aborts and detaches recognition on navigation', () => {
    const f = fixture(); f.controller.start(); const staleResult = f.recognition.onresult;
    f.controller.dispose(); staleResult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: '古い音声' } }] });
    expect(f.onFinal).not.toHaveBeenCalled(); expect(f.recognition.onresult).toBeNull();
  });
});
