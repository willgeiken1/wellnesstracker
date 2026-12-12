import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import type { RidgeCanvasProps, RidgeLive } from './ridge-canvas-impl';

export type { RidgeCanvasProps, RidgeLive };
/** The web build (design checks only) loads Skia's CanvasKit first, then draws the same canvas as the phone. */
export function RidgeCanvas(p: RidgeCanvasProps) {
  return <WithSkiaWeb getComponent={() => import('./ridge-canvas-impl')} componentProps={p} fallback={null} opts={{ locateFile: (f: string) => `/${f}` }} />;
}
