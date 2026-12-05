// T156: the app runs the engine self-check once at start-up and fails closed if it fails.
import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { engineStatus, initEngine } from '@soro/engine';
import { EngineGate } from '../../src/lesson/EngineGate.tsx';
import {
  checkEngineOnce,
  resetEngineCheck,
  setEngineFailureReporter,
} from '../../src/lesson/engineGuard.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';

type Normalize = typeof String.prototype.normalize;
const original: Normalize = String.prototype.normalize;

/** Simulates Hermes Unicode-Lite: normalize() returns its input unchanged. */
function breakNormalize() {
  String.prototype.normalize = function (this: string) {
    return String(this);
  } as Normalize;
}

afterEach(() => {
  String.prototype.normalize = original;
  resetEngineCheck();
  setEngineFailureReporter(() => {});
  initEngine();
});

const Lesson = () => <Text>lesson content</Text>;

describe('engine guard', () => {
  it('renders the app when the self-check passes', async () => {
    await renderWithProviders(
      <EngineGate>
        <Lesson />
      </EngineGate>,
    );
    expect(screen.getByText('lesson content')).toBeTruthy();
    expect(screen.queryByTestId('engine-unavailable')).toBeNull();
  });

  it('fails closed with a full-screen, screen-reader-labelled error when the check fails', async () => {
    breakNormalize();
    await renderWithProviders(
      <EngineGate>
        <Lesson />
      </EngineGate>,
    );
    expect(screen.queryByText('lesson content')).toBeNull();
    const alert = screen.getByRole('alert');
    expect(alert.props.accessibilityLabel).toMatch(/can't check answers on this device/);
    expect(screen.getByText("Soro can't check answers on this device")).toBeTruthy();
  });

  it('never grades while the check is failing: the engine reports ENGINE_UNAVAILABLE', () => {
    breakNormalize();
    expect(checkEngineOnce()).toEqual({ ok: false, reason: 'compositionFailed' });
    expect(engineStatus()).toEqual({ ok: false, reason: 'compositionFailed' });
  });

  it('runs the check once and reports a failure once', () => {
    breakNormalize();
    const report = jest.fn();
    setEngineFailureReporter(report);
    checkEngineOnce();
    checkEngineOnce();
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({ reason: 'compositionFailed' });
  });

  it('shows the error in the RTL pseudo-locale', async () => {
    breakNormalize();
    await renderRtl(
      <EngineGate>
        <Lesson />
      </EngineGate>,
    );
    expect(screen.getByText(pseudo("Soro can't check answers on this device"))).toBeTruthy();
  });
});
