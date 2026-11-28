import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import CoachingVoiceInput from '../src/components/CoachingVoiceInput';

it('renders the microphone startup as stoppable instead of looking inactive', () => {
  const html = renderToStaticMarkup(createElement(CoachingVoiceInput, { status: 'starting', disabled: false, onToggle: () => {} }));
  expect(html).toContain('音声入力を停止');
  expect(html).toContain('aria-pressed="true"');
  expect(html).not.toContain('disabled=""');
});
it('renders disabled and idle states accessibly', () => {
  const html = renderToStaticMarkup(createElement(CoachingVoiceInput, { status: 'idle', disabled: true, onToggle: () => {} }));
  expect(html).toContain('aria-label="音声入力"'); expect(html).toContain('disabled=""');
});
