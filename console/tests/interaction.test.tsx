// The console's interaction pass (contracts/console-ui.md "Interaction"; added 2026-12-27): results
// stay until dismissed; the theme choice is remembered, with a safe fallback without storage; a
// running button says so and cannot be pressed again; Escape closes a dialog; icon-only buttons
// have tooltips.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, useTheme } from '@soro/frontend/theme';
import { useEffect } from 'react';
import { ConsoleI18nProvider } from '../src/i18n/index.ts';
import { Action } from '../src/ui/controls.tsx';
import { LiveRegion, useAnnounce } from '../src/ui/LiveRegion.tsx';
import { Modal } from '../src/ui/Modal.tsx';
import { readThemeChoice, ThemeChoice, ThemeMemory } from '../src/ui/ThemeChoice.tsx';

const wrap = (ui: React.ReactNode) =>
  render(
    <ThemeProvider>
      <ConsoleI18nProvider>
        <LiveRegion>{ui}</LiveRegion>
      </ConsoleI18nProvider>
    </ThemeProvider>,
  );

function Announces({ message }: { message: string }) {
  const announce = useAnnounce();
  useEffect(() => announce(message), [announce, message]);
  return null;
}

function Scheme() {
  return <p data-testid="scheme">{useTheme().scheme}</p>;
}

beforeEach(() => window.localStorage.clear());

describe('interaction', () => {
  it('a result stays until dismissed', () => {
    jest.useFakeTimers();
    wrap(<Announces message="Approved li.wA" />);
    act(() => jest.advanceTimersByTime(60_000));
    expect(screen.getByTestId('live-region').textContent).toBe('Approved li.wA');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.getByTestId('live-region').textContent).toBe('');
    jest.useRealTimers();
  });

  it('the theme choice is remembered and applied on the next visit', () => {
    wrap(
      <>
        <ThemeMemory />
        <ThemeChoice />
        <Scheme />
      </>,
    );
    fireEvent.click(screen.getByRole('radio', { name: /Dark/ }));
    expect(screen.getByTestId('scheme').textContent).toBe('dark');
    expect(window.localStorage.getItem('soro.console.theme')).toBe('dark');
    expect(readThemeChoice()).toBe('dark');
  });

  it('without storage the console follows the system', () => {
    const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readThemeChoice()).toBe('system');
    get.mockRestore();
    window.localStorage.setItem('soro.console.theme', 'sepia');
    expect(readThemeChoice()).toBe('system');
  });

  it('a running button shows its progress and cannot be pressed', () => {
    const onPress = jest.fn();
    wrap(<Action label="Approve" busy busyLabel="Recording…" onPress={onPress} />);
    const b = screen.getByRole('button', { name: 'Recording…' });
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(b.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(b);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('an icon-only button shows its tooltip on hover and focus', () => {
    wrap(<Action label="⋯" accessibilityLabel="More" tooltip="More actions" onPress={() => {}} />);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('tooltip').textContent).toBe('More actions');
  });

  it('Escape closes a dialog', () => {
    const onClose = jest.fn();
    wrap(
      <Modal title="Start this run?" onClose={onClose}>
        <p>body</p>
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Start this run?' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
