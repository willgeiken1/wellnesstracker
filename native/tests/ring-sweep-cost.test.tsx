import { act, render } from '@testing-library/react-native';
import { Profiler } from 'react';
import Svg from 'react-native-svg';
import { RingArc } from '../src/components/ring-arc';
import type { Motion, RingLook } from '../src/design/looks';

/** How many times React redraws one ring while it sweeps to its value: each redraw is JavaScript work on the app's thread,
 * in the frames when a tab opens and its rings appear. */
/** Runs `ms` of time one frame at a time, as a phone would: each frame is its own task, so nothing batches them together. */
async function frames(ms: number) { for (let t = 0; t < ms; t += 16) await act(async () => { jest.advanceTimersByTime(16); }); }

async function redrawsWhileSweeping(look: RingLook, motion: Motion) {
  jest.useFakeTimers();
  let commits = 0;
  const ring = (progress: number) => <Profiler id="ring" onRender={() => { commits++; }}>
    <Svg><RingArc look={look} cx={50} cy={50} r={40} width={12} progress={progress} color="#112233" track="#000000" ink="#FFFFFF" dark motion={motion} /></Svg>
  </Profiler>;
  const view = await render(ring(0.5));
  await frames(800);
  const appear = commits;
  commits = 0;
  await view.rerender(ring(0.9));
  await frames(800);
  const change = commits;
  jest.useRealTimers();
  return { appear, change };
}

test.each(['contour', 'glass'] as const)('a %s ring sweeps without React redrawing it each frame', async look => {
  for (const motion of ['calm', 'lively'] as const) {
    const { appear, change } = await redrawsWhileSweeping(look, motion);
    // Once to draw it, once for the change of value; the sweep itself runs on the UI thread.
    expect({ look, motion, appear, change }).toEqual({ look, motion, appear: 1, change: 1 });
  }
});
