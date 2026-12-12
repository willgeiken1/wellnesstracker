import { resetWalkSession, walkAllowed, walkFailed, walkSettled, walkStart, WALK_KEY, type WalkMark, type WalkStore } from '../src/features/home/hero/walk-guard';

/** The phone's local settings, kept across launches; a launch is a fresh session over the same store. */
function phone() {
  const kept = new Map<string, unknown>();
  const store: WalkStore = { localGet: <T,>(k: string) => kept.get(k) as T, localSave: (k, v) => { kept.set(k, v); } };
  return { store, mark: () => kept.get(WALK_KEY) as WalkMark | undefined };
}
const launch = (store: WalkStore, run: string) => { resetWalkSession(); walkAllowed(store, run); return walkStart(store, run); };

beforeEach(resetWalkSession);

test('a launch that draws the walk and settles leaves the next launch free to draw it', () => {
  const { store, mark } = phone();
  expect(launch(store, 'u1')).toBe(true);
  expect(mark()).toEqual({ run: 'u1', state: 'starting' });
  walkSettled(store, 'u1');
  expect(mark()).toEqual({ run: 'u1', state: 'ok' });
  expect(launch(store, 'u1')).toBe(true);
});

test('a launch that stops the app before the walk settles leaves the next one on the still picture, until new code arrives', () => {
  const { store, mark } = phone();
  expect(launch(store, 'u1')).toBe(true);
  // The app stopped here: nothing settled the walk. The next launch must open, so it keeps the still picture.
  expect(launch(store, 'u1')).toBe(false);
  expect(mark()).toEqual({ run: 'u1', state: 'off' });
  expect(launch(store, 'u1')).toBe(false);
  // An update is new code: the walk gets a fresh try.
  expect(launch(store, 'u2')).toBe(true);
  expect(mark()).toEqual({ run: 'u2', state: 'starting' });
});

test('asking while Home renders only reads; the mark is kept when the walk starts', () => {
  const { store, mark } = phone();
  expect(walkAllowed(store, 'u1')).toBe(true);
  expect(mark()).toBeUndefined();
  expect(walkStart(store, 'u1')).toBe(true);
  expect(mark()?.state).toBe('starting');
});

test('leaving Home and coming back keeps the launch\'s choice', () => {
  const { store } = phone();
  expect(launch(store, 'u1')).toBe(true);
  expect(walkAllowed(store, 'u1')).toBe(true);
  expect(walkStart(store, 'u1')).toBe(true);
});

test('an error in the walk turns it off now and for later launches of the same code', () => {
  const { store, mark } = phone();
  expect(launch(store, 'u1')).toBe(true);
  walkFailed(store, 'u1');
  expect(walkAllowed(store, 'u1')).toBe(false);
  walkSettled(store, 'u1');
  expect(mark()).toEqual({ run: 'u1', state: 'off' });
  expect(launch(store, 'u1')).toBe(false);
});

test('without a mark that can be kept, the still picture shows', () => {
  const store: WalkStore = { localGet: () => undefined, localSave: () => { throw new Error('no room'); } };
  expect(launch(store, 'u1')).toBe(false);
});
