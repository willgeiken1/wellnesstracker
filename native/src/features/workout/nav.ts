import { router, type NativeStackNavigationOptions } from 'expo-router';
import { largeSheet, mediumSheet } from '../navigation/presentation';

/** Every Training route in one place. The logger and its summary live in the workout modal; workout detail, exercise
 * detail and the plan push as cards at the app root, and the picker, rest timer, rest length and cardio log open as sheets there,
 * so they open the same way from the Training tab and from inside a workout (registered in app/_layout.tsx). */
export const trainingRoutes = {
  logger: '/workout',
  summary: '/workout/summary',
  detail: '/training/detail',
  exercise: '/training/exercise',
  plan: '/training/plan',
  picker: '/training/picker',
  rest: '/training/rest',
  restEdit: '/training/rest-edit',
  cardio: '/training/cardio',
  splitLibrary: '/training/split-library',
  splitSetup: '/training/split-setup',
  splitNew: '/training/split-new',
  splitDay: '/training/split-day',
  splitSheet: '/training/split-sheet',
  splitPick: '/training/split-pick',
  splitExercise: '/training/split-exercise',
} as const;

export const trainingNav = {
  logger: (routine?: string) => router.push(routine ? { pathname: trainingRoutes.logger, params: { routine } } : trainingRoutes.logger),
  summary: (id: string) => router.replace({ pathname: trainingRoutes.summary, params: { id } }),
  detail: (id: string) => router.push({ pathname: trainingRoutes.detail, params: { id } }),
  exercise: (name: string) => router.push({ pathname: trainingRoutes.exercise, params: { name } }),
  plan: () => router.push(trainingRoutes.plan),
  picker: (params: { mode?: 'add' | 'replace' | 'routine' | 'browse' | 'swap'; entry?: string; routine?: string; session?: string; index?: string } = {}) => router.push({ pathname: trainingRoutes.picker, params }),
  rest: (entry?: string) => router.push(entry ? { pathname: trainingRoutes.rest, params: { entry } } : trainingRoutes.rest),
  /** One exercise's rest, on a short sheet with a stepper (mockup v36 `rest-edit`): the exercise tray's Rest. */
  restEdit: (entry: string) => router.push({ pathname: trainingRoutes.restEdit, params: { entry } }),
  cardio: () => router.push(trainingRoutes.cardio),
  splitLibrary: () => router.push(trainingRoutes.splitLibrary),
  splitSetup: (key: string) => router.push({ pathname: trainingRoutes.splitSetup, params: { key } }),
  /** Start blank; `fromLibrary` gives it a back arrow to Change split. */
  splitNew: (fromLibrary = false) => router.push(fromLibrary ? { pathname: trainingRoutes.splitNew, params: { from: 'library' } } : trainingRoutes.splitNew),
  /** A split day's own page: its exercises to reorder, swap, remove and add. */
  splitDay: (id: string) => router.push({ pathname: trainingRoutes.splitDay, params: { id } }),
  /** The split's sheet: its name, how it runs, your splits and New split (or one weekday's choice). */
  splitSheet: (params: { view?: 'cell' | 'new'; w?: string } = {}) => router.push({ pathname: trainingRoutes.splitSheet, params }),
  /** Train a different day. */
  splitPick: () => router.push(trainingRoutes.splitPick),
  /** One exercise of a split day: what Insight learned from the logs, Swap and Remove. */
  splitExercise: (routine: string, name: string) => router.push({ pathname: trainingRoutes.splitExercise, params: { routine, name } }),
};

/** Training's form sheets: the picker and cardio log open large, the rest timer at the design's medium height. */
export const trainingSheetOptions: Record<'large' | 'medium', NativeStackNavigationOptions> = {
  large: largeSheet,
  medium: mediumSheet('rest-timer'),
};
