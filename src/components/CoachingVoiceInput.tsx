import type { VoiceInputStatus } from '@/lib/coaching-voice-input';

export function getVoiceInputLabel(status: VoiceInputStatus) {
  return status === 'idle' ? '音声入力' : status === 'stopping' ? '音声入力の停止中' : '音声入力を停止';
}

export default function CoachingVoiceInput(props: {
  status: VoiceInputStatus;
  disabled: boolean;
  onToggle: () => void;
}) {
  const active = props.status !== 'idle';
  return (
    <button type="button" onClick={props.onToggle}
      disabled={props.disabled || props.status === 'stopping'}
      className={`order-2 sm:order-none flex-shrink-0 px-4 py-3 rounded-lg transition-colors ${active ? 'bg-red-500 hover:bg-red-600 text-white animate-pulse' : 'bg-blue-100 hover:bg-blue-200 text-blue-600'} disabled:opacity-50 disabled:cursor-not-allowed`}
      title={getVoiceInputLabel(props.status)} aria-label={getVoiceInputLabel(props.status)} aria-pressed={active}
      aria-describedby="coaching-voice-status">
      {active ? '🛑' : '🎤'}
    </button>
  );
}
