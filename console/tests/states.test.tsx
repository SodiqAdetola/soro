// Spec 002 T036 (FR-038): the shared screen states.
import { ThemeProvider } from '@soro/frontend/theme';
import { fireEvent, render, screen } from '@testing-library/react';
import { ConsoleI18nProvider } from '../src/i18n/index.ts';
import { Empty, ErrorState, Loading, PartialResult } from '../src/ui/states.tsx';

const show = (ui: React.ReactNode) =>
  render(
    <ThemeProvider>
      <ConsoleI18nProvider>{ui}</ConsoleI18nProvider>
    </ThemeProvider>,
  );

describe('screen states', () => {
  it('loading is announced politely', () => {
    show(<Loading />);
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('empty says nothing is waiting', () => {
    show(<Empty />);
    expect(screen.getByText('Nothing waiting for review in this unit')).toBeTruthy();
  });

  it('an error says what happened in plain words and what to do, with its code', () => {
    const retry = jest.fn();
    show(<ErrorState errors={[{ code: 'BRIDGE_UNREACHABLE' }]} onRetry={retry} />);
    expect(screen.getByRole('alert').textContent).toMatch(/Start it with pnpm soro console/);
    expect(screen.getByText('Reason code: BRIDGE_UNREACHABLE')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });

  it('a code without words of its own gives the command’s reason, not a general sentence', () => {
    show(<ErrorState errors={[{ code: 'SOMETHING_NEW', message: 'the file is locked' }]} />);
    expect(screen.getByRole('alert').textContent).toMatch(/The step stopped: the file is locked/);
    expect(screen.getByText('Reason code: SOMETHING_NEW')).toBeTruthy();
  });

  it('a language file that cannot be read says which file and what is wrong', () => {
    const message = 'yo/profile.json: conversation: Unrecognized key: "x" {y}';
    show(<ErrorState errors={[{ code: 'BUNDLE_INVALID', message }]} />);
    expect(screen.getByRole('alert').textContent).toContain(message);
  });

  it('no reason at all still says what to do next', () => {
    show(<ErrorState errors={[]} />);
    expect(screen.getByRole('alert').textContent).toMatch(/run it with the soro command/);
  });

  it('a partial result lists recorded and not-recorded parts', () => {
    show(
      <PartialResult
        parts={[
          { label: 'Form', recorded: true },
          { label: 'Meaning', recorded: false, code: 'CONFLICT' },
        ]}
      />,
    );
    expect(screen.getByText('Recorded')).toBeTruthy();
    expect(screen.getByText('Not recorded')).toBeTruthy();
    expect(screen.getByText('Reason code: CONFLICT')).toBeTruthy();
  });
});
