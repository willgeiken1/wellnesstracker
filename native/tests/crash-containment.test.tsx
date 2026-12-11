import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { ThemeProvider, useTheme } from '../src/design/theme-provider';
import { configureTileRoutes, configureTileToast, resetTileStores, tileEdit, type TileStorage } from '../src/features/tiles';
import { tilePage } from '../src/features/tiles/registry';
import { TileGrid } from '../src/features/tiles/tile-grid';
import { TileFrame } from '../src/features/tiles/tile-frame';
import type { TileDef } from '../src/features/tiles/types';
import { CrashScreen, restartApp } from '../src/features/shell/crash-screen';
import { reportCrash } from '../src/telemetry/sdk';

/* A screen or a tile that throws while it draws: the tile shows an empty body and the page goes on; anything else gets a
   calm full-screen message with Try again, instead of a white screen. */
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true } }));
jest.mock('../src/telemetry/sdk', () => ({ reportCrash: jest.fn() }));

function Boom(): ReactNode { throw new Error('Fixture tile failed'); }
let quiet: jest.SpyInstance;
beforeEach(() => { quiet = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { quiet.mockRestore(); });

function fakeStorage(): TileStorage {
  const data: Record<string, unknown> = {};
  return { owner: 'crash-owner', localGet: <T,>(k: string) => data[k] as T | undefined, localSave: (k: string, v: unknown) => { data[k] = v; } } as TileStorage;
}

describe('a tile that throws while it draws', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetTileStores(); tileEdit.end();
    configureTileRoutes({ tray: jest.fn(), customize: jest.fn(), section: jest.fn(), close: jest.fn() }); configureTileToast(() => {});
  });
  afterEach(() => { jest.useRealTimers(); });

  it('keeps its frame and header with an empty body, and the frame next to it still draws', async () => {
    const cfg = tilePage('progress'), real = cfg.tiles.find(d => d.id === 'weight')!;
    const broken = { ...real, versions: undefined, render: () => <Boom /> } as unknown as TileDef;
    const fine = { ...real, versions: undefined, render: () => <Text testID="fine-body">Fine</Text> } as unknown as TileDef;
    const Frames = () => { const { colors } = useTheme(); return <>
      <TileFrame cfg={cfg} def={broken} entry={{ size: 'M', style: 'A', options: {} }} colors={colors} mode="light" reduceMotion />
      <TileFrame cfg={cfg} def={fine} entry={{ size: 'M', style: 'A', options: {} }} colors={colors} mode="light" reduceMotion />
    </>; };
    await render(<ThemeProvider><Frames /></ThemeProvider>);
    expect(screen.getAllByText(real.title).length).toBe(2);
    expect(screen.getByTestId('fine-body')).toBeTruthy();
    expect(reportCrash).toHaveBeenCalled();
  });

  it('leaves the rest of its page working', async () => {
    const cfg = tilePage('food'), at = cfg.tiles.findIndex(d => d.id === 'water');
    const real = cfg.tiles[at];
    (cfg.tiles as TileDef[])[at] = { ...real, versions: undefined, render: () => <Boom /> } as unknown as TileDef;
    try {
      await render(<ThemeProvider><TileGrid page="food" storage={fakeStorage()} /></ThemeProvider>);
      expect(screen.getByText('Water')).toBeTruthy();
      expect(screen.getByText('Calories')).toBeTruthy();
      expect(screen.getByText('Add a tile')).toBeTruthy();
      expect(screen.queryByText('Something went wrong')).toBeNull();
    } finally { (cfg.tiles as TileDef[])[at] = real; }
  });
});

describe('the app root error screen', () => {
  it('says something went wrong in plain words, without the error text, and Try again draws the app again', async () => {
    const retry = jest.fn(async () => {});
    await render(<CrashScreen error={new Error('Fixture: weight 82.5 kg')} retry={retry} restart={null} />);
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText("Insight ran into a problem showing this screen. What you've saved is still here.")).toBeTruthy();
    expect(screen.queryByText(/82\.5|Fixture/)).toBeNull();
    expect(screen.queryByTestId('crash-restart')).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId('crash-try-again')); });
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('hands the error to crash reports, which send only while that switch is on', async () => {
    const error = new Error('Fixture crash');
    await render(<CrashScreen error={error} retry={async () => {}} restart={null} />);
    expect(reportCrash).toHaveBeenCalledWith(error);
  });

  it('offers a restart only where the build takes updates', async () => {
    const reloadAsync = jest.fn(async () => {});
    expect(restartApp(null)).toBeNull();
    expect(restartApp({ isEnabled: false, reloadAsync })).toBeNull();
    const restart = restartApp({ isEnabled: true, reloadAsync })!;
    await render(<CrashScreen error={new Error('Fixture')} retry={async () => {}} restart={restart} />);
    await act(async () => { fireEvent.press(screen.getByTestId('crash-restart')); });
    expect(reloadAsync).toHaveBeenCalledTimes(1);
  });

  it('is the app root\'s error boundary', () => {
    const layout = jest.requireActual('../src/app/_layout') as { ErrorBoundary?: unknown };
    expect(typeof layout.ErrorBoundary).toBe('function');
  });
});
