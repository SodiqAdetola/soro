// The database gate: shows a loading indicator, then provides the database; shows an error if
// the database cannot be opened.
import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { DbGate } from '../../src/db/DbGate.tsx';
import { useDb } from '../../src/db/context.tsx';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { renderWithProviders } from '../helpers/render.tsx';

function UsesDb() {
  useDb();
  return <Text>ready</Text>;
}

describe('DbGate', () => {
  it('provides the opened database to its children', async () => {
    const db = memoryDb();
    await renderWithProviders(
      <DbGate open={async () => db}>
        <UsesDb />
      </DbGate>,
    );
    expect(await screen.findByText('ready')).toBeTruthy();
  });

  it('shows a loading indicator with a label while opening', async () => {
    await renderWithProviders(
      <DbGate open={() => new Promise(() => {})}>
        <UsesDb />
      </DbGate>,
    );
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('shows an error when the database cannot be opened', async () => {
    await renderWithProviders(
      <DbGate open={async () => Promise.reject(new Error('disk'))}>
        <UsesDb />
      </DbGate>,
    );
    expect(await screen.findByText("Soro couldn't open its storage")).toBeTruthy();
    expect(screen.queryByText('ready')).toBeNull();
  });
});
