import { expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ComposerProvider, useComposer } from '@/context/ComposerContext';

it('invalidates each draft synchronously on close and replacement', () => {
  const signals: AbortSignal[] = [];
  function Probe() {
    const composer = useComposer();
    return <>
      <button onClick={() => composer.openComposer()}>Open</button>
      <button onClick={() => {
        if (!composer.draftSession) throw new Error('missing draft');
        signals.push(composer.draftSession.signal);
        composer.closeComposer();
        expect(signals.at(-1)?.aborted).toBe(true);
        composer.openComposer();
      }}>Close and reopen</button>
      <button onClick={() => {
        if (!composer.draftSession) throw new Error('missing draft');
        signals.push(composer.draftSession.signal);
        composer.openComposer();
        expect(signals.at(-1)?.aborted).toBe(true);
      }}>Replace open draft</button>
    </>;
  }
  render(<ComposerProvider><Probe /></ComposerProvider>);
  fireEvent.click(screen.getByText('Open'));
  fireEvent.click(screen.getByText('Close and reopen'));
  fireEvent.click(screen.getByText('Replace open draft'));
  expect(signals).toHaveLength(2);
  expect(signals[1]).not.toBe(signals[0]);
});
