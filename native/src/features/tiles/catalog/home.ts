import { Platform } from 'react-native';
import { pendingTile } from '../pending';
import type { TileDef, TileMultiOption, TilePageConfig, TileSingleOption } from '../types';

// The newer tiles (mockup v32). None is in a starting layout: they are offered in Add a tile only.
const PIN_NUMBERS: TileMultiOption = {
  id: 'pick', label: 'Numbers', multi: true, min: 2, max: 4, def: 'steps,left,protein,sleep',
  choices: [['steps', 'Steps'], ['left', 'Calories left'], ['protein', 'Protein'], ['sleep', 'Sleep'], ['water', 'Water'], ['hrv', 'HRV'], ['weight', 'Weight'], ['ready', 'Readiness']],
};
const ACTION_BUTTONS: TileMultiOption = {
  id: 'pick', label: 'Buttons', multi: true, min: 1, max: 4, def: 'water,meal,weight,workout',
  choices: [['water', 'Water'], ['meal', 'Meal'], ['weight', 'Weight'], ['workout', 'Workout'], ['routine', 'Routine item'], ['photo', 'Photo']],
};
const LEAD: TileSingleOption = { id: 'lead', label: 'Lead with', choices: [['training', 'Training'], ['logging', 'Logging'], ['routines', 'Routines']] };
const METRIC: TileSingleOption = { id: 'metric', label: 'Number', choices: [['steps', 'Steps'], ['cal', 'Calories'], ['sleep', 'Sleep'], ['train', 'Training']] };
const MONTH: TileSingleOption = { id: 'month', label: 'Month', choices: [['this', 'This month'], ['last', 'Last month']] };
const newTiles: TileDef[] = [
  {
    id: 'pinned', title: 'Pinned numbers', sub: 'Two to four numbers you pick, side by side',
    icon: 'pin', color: 'accent', group: 'Today', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    label: 'Open Insight Score',
    render: pendingTile('home', 'pinned'),
    versions: [
      { key: 'A', name: 'Grid', sizes: ['S', 'M', 'L'], options: [PIN_NUMBERS], render: pendingTile('home', 'pinned', 'A') },
      { key: 'B', name: 'Row', sizes: ['M', 'L'], options: [PIN_NUMBERS], render: pendingTile('home', 'pinned', 'B') },
    ],
  },
  {
    id: 'streaks', title: 'Streaks', sub: 'Training, logging and routine streaks together',
    icon: 'flame', color: 'accent', group: 'Today', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    label: 'Open weekly report',
    render: pendingTile('home', 'streaks'),
    versions: [
      { key: 'A', name: 'Stack', sizes: ['S', 'M', 'L'], options: [LEAD], render: pendingTile('home', 'streaks', 'A') },
      { key: 'B', name: 'Calendar', sizes: ['M', 'L'], options: [LEAD], render: pendingTile('home', 'streaks', 'B') },
    ],
  },
  {
    id: 'compare', title: 'Week vs last', sub: 'Any number, this week against the week before',
    icon: 'swap', color: 'accent', group: 'Today', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    label: 'Open trend',
    render: pendingTile('home', 'compare'),
    versions: [
      { key: 'A', name: 'Columns', sizes: ['S', 'M', 'L'], options: [METRIC], render: pendingTile('home', 'compare', 'A') },
      { key: 'B', name: 'Lines', sizes: ['M', 'L'], options: [METRIC], render: pendingTile('home', 'compare', 'B') },
    ],
  },
  {
    id: 'vo2', title: 'VO2 max', sub: 'Cardio fitness from Apple Health, and its trend',
    icon: 'vo2', color: 'training', group: 'Training', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    label: 'VO2 max',
    render: pendingTile('home', 'vo2'),
    versions: [
      { key: 'A', name: 'Trend', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'vo2', 'A') },
      { key: 'B', name: 'Gauge', sizes: ['S', 'M'], render: pendingTile('home', 'vo2', 'B') },
    ],
  },
  {
    id: 'calendar', title: 'Workout calendar', sub: 'A month of workouts at a glance',
    icon: 'cal', color: 'training', group: 'Training', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    label: 'Open training trend',
    render: pendingTile('home', 'calendar'),
    versions: [{ key: 'A', name: 'Month', sizes: ['S', 'M', 'L'], options: [MONTH], render: pendingTile('home', 'calendar', 'A') }],
  },
  {
    id: 'weighin', title: 'Weigh in', sub: 'Log today’s weight in one tap',
    icon: 'scale', color: 'accent', group: 'Body', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
    label: 'Log weight',
    render: pendingTile('home', 'weighin'),
    versions: [
      { key: 'A', name: 'Button', sizes: ['S', 'M'], render: pendingTile('home', 'weighin', 'A') },
      { key: 'B', name: 'With trend', sizes: ['M', 'L'], render: pendingTile('home', 'weighin', 'B') },
    ],
  },
  {
    id: 'eta', title: 'Goal date', sub: 'When you’ll reach your weight goal at this pace',
    icon: 'target', color: 'accent', group: 'Body', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    label: 'Open body',
    render: pendingTile('home', 'eta'),
    versions: [
      { key: 'A', name: 'Countdown', sizes: ['S', 'M'], render: pendingTile('home', 'eta', 'A') },
      { key: 'B', name: 'Path', sizes: ['M', 'L'], render: pendingTile('home', 'eta', 'B') },
    ],
  },
  {
    id: 'heart', title: 'Heart rate today', sub: 'Today’s range and average',
    icon: 'pulse', color: 'recovery', group: 'Recovery & Sleep', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    label: 'Open heart rate trend',
    render: pendingTile('home', 'heart'),
    versions: [
      { key: 'A', name: 'Range', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'heart', 'A') },
      { key: 'B', name: 'Through the day', sizes: ['M', 'L'], render: pendingTile('home', 'heart', 'B') },
    ],
  },
  {
    id: 'bedtime', title: 'Bedtime', sub: 'When you fell asleep and woke, night by night',
    icon: 'bed', color: 'sleep', group: 'Recovery & Sleep', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    label: 'Open sleep',
    render: pendingTile('home', 'bedtime'),
    versions: [
      { key: 'A', name: 'Nights', sizes: ['M', 'L'], render: pendingTile('home', 'bedtime', 'A') },
      { key: 'B', name: 'Times', sizes: ['S', 'M'], render: pendingTile('home', 'bedtime', 'B') },
    ],
  },
  {
    id: 'actions', title: 'Quick actions', sub: 'Log water, a meal or weight, or start a workout',
    icon: 'bolt', color: 'accent', group: 'Shortcuts', sizes: ['S', 'M', 'L'], size: 'M', head: false, style: 'A',
    render: pendingTile('home', 'actions'),
    versions: [
      { key: 'A', name: 'Buttons', sizes: ['S', 'M', 'L'], options: [ACTION_BUTTONS], render: pendingTile('home', 'actions', 'A') },
      { key: 'B', name: 'Row', sizes: ['M'], options: [ACTION_BUTTONS], render: pendingTile('home', 'actions', 'B') },
    ],
  },
];

/** Home's tiles: every tile in its styles, the tray sections and Home's starting layout.
 * Each tile draws its own header and frame depth in the final design (head: false). Every renderer is a pending stub;
 * the Home packet replaces each style's `render` and adds `open`. Only options the tray offers are listed. */
const allHomeTiles: TilePageConfig = {
  id: 'home', label: 'Home', color: 'accent', variant: 'home',
  groups: [['Today', 'accent'], ['Training', 'training'], ['Food', 'food'], ['Body', 'accent-2'], ['Recovery & Sleep', 'sleep'], ['Routines', 'sleep'], ['Shortcuts', 'accent']],
  // The design's starting layout (v34): Next, Sleep score and Oura Readiness, then four small tiles. With no Oura ring,
  // Readiness says what fills it rather than drawing a number. Only a fresh Home starts here; a saved Home keeps its tiles.
  defaults: [['next', 'M', 'B'], ['recovery', 'M', 'A'], ['readiness', 'M', 'A'], ['protein', 'S', 'A'], ['water', 'S', 'E'], ['steps', 'S', 'A'], ['weight', 'S', 'A']],
  // The Workout tile was in Home's starting layout from soon after the first TestFlight builds until v34, and stays in
  // Add a tile; a Home saved before it joined gets it once, so the layouts it reached are never changed under anyone.
  arrivals: [{ id: 'workout', rev: 1, size: 'M', after: 'next' }],
  tiles: [
    {
      id: 'score', title: 'Insight Score', sub: 'Your day score and its three pillars',
      icon: 'score', color: 'accent', group: 'Today', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Open Insight Score',
      render: pendingTile('home', 'score'),
      versions: [
        { key: 'A', name: 'Dial', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'score', 'A') },
        { key: 'B', name: 'Rings', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'score', 'B') },
        { key: 'C', name: 'Trend', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'score', 'C') },
        { key: 'D', name: 'Balance', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'score', 'D') },
      ],
    },
    {
      id: 'week', title: 'This week', sub: 'Seven days at a glance',
      icon: 'week', color: 'accent', group: 'Today', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'C',
      label: 'Open weekly report',
      render: pendingTile('home', 'week'),
      versions: [
        { key: 'A', name: 'Rings', sizes: ['M', 'L'], render: pendingTile('home', 'week', 'A') },
        { key: 'B', name: 'Lanes', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'week', 'B') },
        { key: 'C', name: 'Columns', sizes: ['M', 'L'], render: pendingTile('home', 'week', 'C') },
        { key: 'D', name: 'Rose', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'week', 'D') },
      ],
    },
    {
      id: 'next', title: 'Next', sub: 'What to do now',
      icon: 'up-next', color: 'accent', group: 'Today', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'B',
      label: 'Open what is next',
      render: pendingTile('home', 'next'),
      versions: [
        { key: 'A', name: 'Gauge', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'next', 'A') },
        { key: 'B', name: 'Slots', sizes: ['M', 'L'], render: pendingTile('home', 'next', 'B') },
        { key: 'C', name: 'Timeline', sizes: ['M', 'L'], render: pendingTile('home', 'next', 'C') },
        { key: 'D', name: 'Focus', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'next', 'D') },
      ],
    },
    {
      id: 'nextup', title: 'Next up', sub: 'Your next routine item',
      icon: 'routine', color: 'sleep', group: 'Routines', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'B',
      label: 'Open Routines',
      render: pendingTile('home', 'nextup'),
      versions: [
        { key: 'A', name: 'Sun path', sizes: ['S', 'M'], render: pendingTile('home', 'nextup', 'A') },
        { key: 'B', name: 'Checklist', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'nextup', 'B') },
        { key: 'C', name: 'Clock', sizes: ['S', 'M'], render: pendingTile('home', 'nextup', 'C') },
        { key: 'D', name: 'Ruler', sizes: ['S', 'M'], render: pendingTile('home', 'nextup', 'D') },
      ],
    },
    {
      // Always on Home whatever the workout's state: the one in progress with Resume, or the next plan day with Start
      // (the design's Training "Workout in progress" tile). Drawn by the Training tab's own tile body.
      id: 'workout', title: 'Workout', sub: 'Start your next workout, or pick up the one in progress',
      icon: 'workouts', color: 'training', group: 'Training', sizes: ['S', 'M', 'L'], size: 'M', head: false,
      label: 'Open your workouts',
      options: [
        { id: 'show', label: 'Under the timer', choices: [['next', 'Next set'], ['exs', 'Exercises']] },
      ],
      render: pendingTile('home', 'workout'),
    },
    {
      id: 'volume', title: 'Volume', sub: 'Weight lifted over 7, 14 or 30 days',
      icon: 'volume', color: 'training', group: 'Training', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'C',
      label: 'Open Training',
      render: pendingTile('home', 'volume'),
      versions: [
        { key: 'A', name: 'Plate bars', sizes: ['S', 'M', 'L'],
          options: [
            { id: 'range', label: 'Range', choices: [['7', '7 days'], ['14', '14 days'], ['30', '30 days']] },
          ],
          render: pendingTile('home', 'volume', 'A') },
        { key: 'B', name: 'Loaded bar', sizes: ['S', 'M', 'L'],
          options: [
            { id: 'range', label: 'Range', choices: [['7', '7 days'], ['14', '14 days'], ['30', '30 days']] },
          ],
          render: pendingTile('home', 'volume', 'B') },
        { key: 'C', name: 'Versus', sizes: ['S', 'M', 'L'],
          options: [
            { id: 'range', label: 'Range', choices: [['7', '7 days'], ['14', '14 days'], ['30', '30 days']] },
          ],
          render: pendingTile('home', 'volume', 'C') },
        { key: 'D', name: 'Dot calendar', sizes: ['S', 'M', 'L'],
          options: [
            { id: 'range', label: 'Range', choices: [['7', '7 days'], ['14', '14 days'], ['30', '30 days']] },
          ],
          render: pendingTile('home', 'volume', 'D') },
      ],
    },
    {
      id: 'exercise', title: 'Exercise', sub: 'Exercise minutes today',
      icon: 'timer', color: 'training', group: 'Training', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Open training trend',
      render: pendingTile('home', 'exercise'),
      versions: [
        { key: 'A', name: 'Minute dial', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'exercise', 'A') },
        { key: 'B', name: 'Hour grid', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'exercise', 'B') },
        { key: 'C', name: 'Goal streak', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'exercise', 'C') },
        { key: 'D', name: 'Segments', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'exercise', 'D') },
      ],
    },
    {
      id: 'active', title: 'Active energy', sub: 'Active energy burned',
      icon: 'calories', color: 'training', group: 'Training', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Open active energy trend',
      render: pendingTile('home', 'active'),
      versions: [
        { key: 'A', name: 'Burn curve', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'active', 'A') },
        { key: 'B', name: 'Day gauge', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'active', 'B') },
        { key: 'C', name: 'Usual range', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'active', 'C') },
        { key: 'D', name: 'Day clock', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'active', 'D') },
      ],
    },
    {
      id: 'steps', title: 'Steps', sub: 'Steps so far today',
      icon: 'steps', color: 'accent-2', group: 'Body', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Open steps trend',
      render: pendingTile('home', 'steps'),
      versions: [
        { key: 'A', name: 'Day rhythm', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'steps', 'A') },
        { key: 'B', name: 'Step calendar', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'steps', 'B') },
        { key: 'C', name: 'Trail', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'steps', 'C') },
        { key: 'D', name: 'Milestones', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'steps', 'D') },
      ],
    },
    {
      id: 'calories', title: 'Calories', sub: 'Eaten and left today',
      icon: 'calories', color: 'food', group: 'Food', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'B',
      label: 'Open Food',
      render: pendingTile('home', 'calories'),
      versions: [
        { key: 'A', name: 'Ring', sizes: ['S', 'M'], render: pendingTile('home', 'calories', 'A') },
        { key: 'B', name: 'Meals', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'calories', 'B') },
        { key: 'C', name: 'Macros', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'calories', 'C') },
        { key: 'D', name: 'Week', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'calories', 'D') },
      ],
    },
    {
      id: 'protein', title: 'Protein', sub: 'Grams toward your goal',
      icon: 'protein', color: 'food', group: 'Food', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Open nutrition',
      render: pendingTile('home', 'protein'),
      versions: [
        { key: 'A', name: 'Dial', sizes: ['S', 'M'], render: pendingTile('home', 'protein', 'A') },
        { key: 'B', name: 'Goal days', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'protein', 'B') },
        { key: 'C', name: 'Goal line', sizes: ['S', 'M'], render: pendingTile('home', 'protein', 'C') },
        { key: 'D', name: 'Timeline', sizes: ['S', 'M'], render: pendingTile('home', 'protein', 'D') },
      ],
    },
    {
      id: 'water', title: 'Water', sub: 'Water toward your goal, or one tap to add',
      icon: 'water', color: 'food', group: 'Food', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'E',
      label: 'Log water',
      render: pendingTile('home', 'water'),
      versions: [
        { key: 'A', name: 'Level', sizes: ['S', 'M'], render: pendingTile('home', 'water', 'A') },
        { key: 'B', name: 'Clock', sizes: ['S', 'M'], render: pendingTile('home', 'water', 'B') },
        { key: 'C', name: 'Week levels', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'water', 'C') },
        { key: 'D', name: 'On pace', sizes: ['S', 'M'], render: pendingTile('home', 'water', 'D') },
        { key: 'E', name: 'Quick add', sizes: ['S', 'M'], render: pendingTile('home', 'water', 'E') },
      ],
    },
    {
      id: 'logMeal', title: 'Log a meal', sub: 'The next meal, or recent foods in one tap',
      icon: 'meal', color: 'food', group: 'Food', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Log a meal',
      render: pendingTile('home', 'logMeal'),
      versions: [
        { key: 'A', name: 'Next meal', sizes: ['S', 'M'],
          options: [
            { id: 'value', label: 'Shows', choices: [['kcal', 'Calories'], ['p', 'Protein']] },
          ],
          render: pendingTile('home', 'logMeal', 'A') },
        { key: 'B', name: 'Quick add', sizes: ['M', 'L'],
          options: [
            { id: 'list', label: 'List', choices: [['recent', 'Recent'], ['saved', 'Saved meals', 'Saved']] },
            { id: 'value', label: 'Shows', choices: [['kcal', 'Calories'], ['p', 'Protein']] },
          ],
          render: pendingTile('home', 'logMeal', 'B') },
      ],
    },
    {
      id: 'weight', title: 'Weight', sub: 'Trend toward your goal',
      icon: 'weight', color: 'accent-2', group: 'Body', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Open body',
      render: pendingTile('home', 'weight'),
      versions: [
        { key: 'A', name: 'Trend', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'weight', 'A') },
        { key: 'B', name: 'Weeks', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'weight', 'B') },
        { key: 'C', name: 'Weigh-ins', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'weight', 'C') },
        { key: 'D', name: 'Progress', sizes: ['S', 'M'], render: pendingTile('home', 'weight', 'D') },
      ],
    },
    {
      id: 'bodyFat', title: 'Body fat', sub: 'Body fat over 30 days',
      icon: 'pillar-recovery', color: 'accent-2', group: 'Body', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Open body',
      render: pendingTile('home', 'bodyFat'),
      versions: [
        { key: 'A', name: 'Readings', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'bodyFat', 'A') },
        { key: 'B', name: 'Dot grid', sizes: ['S', 'M'], render: pendingTile('home', 'bodyFat', 'B') },
        { key: 'C', name: 'Log', sizes: ['S', 'M'], render: pendingTile('home', 'bodyFat', 'C') },
        { key: 'D', name: 'Composition', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'bodyFat', 'D') },
      ],
    },
    {
      id: 'sleep', title: 'Sleep', sub: 'Last night, by stage',
      icon: 'sleep', color: 'sleep', group: 'Recovery & Sleep', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'D',
      label: 'Open sleep',
      render: pendingTile('home', 'sleep'),
      versions: [
        { key: 'A', name: 'Hypnogram', sizes: ['S', 'M', 'L'],
          options: [
            { id: 'show', label: 'Shows', choices: [['hours', 'Hours'], ['score', 'Oura score']] },
          ],
          render: pendingTile('home', 'sleep', 'A') },
        { key: 'B', name: 'Nights', sizes: ['S', 'M', 'L'],
          options: [
            { id: 'show', label: 'Shows', choices: [['hours', 'Hours'], ['score', 'Oura score']] },
          ],
          render: pendingTile('home', 'sleep', 'B') },
        { key: 'C', name: 'Night arc', sizes: ['S', 'M', 'L'],
          options: [
            { id: 'show', label: 'Shows', choices: [['hours', 'Hours'], ['score', 'Oura score']] },
          ],
          render: pendingTile('home', 'sleep', 'C') },
        { key: 'D', name: 'Stages', sizes: ['S', 'M', 'L'],
          options: [
            { id: 'show', label: 'Shows', choices: [['hours', 'Hours'], ['score', 'Oura score']] },
          ],
          render: pendingTile('home', 'sleep', 'D') },
      ],
    },
    {
      id: 'recovery', title: 'Sleep score', sub: 'The Sleep part of your day score, against your goal',
      icon: 'sleep', color: 'sleep', group: 'Recovery & Sleep', sizes: ['M', 'S'], size: 'M', head: false, style: 'A',
      label: 'Open Sleep',
      render: pendingTile('home', 'recovery'),
      versions: [{ key: 'A', name: 'Score and facts', sizes: ['M', 'S'], render: pendingTile('home', 'recovery', 'A') }],
    },
    {
      id: 'readiness', title: 'Oura Readiness', sub: 'Oura’s own number, not part of the Insight Score',
      icon: 'ring', color: 'recovery', group: 'Recovery & Sleep', sizes: ['M', 'S'], size: 'M', head: false, style: 'A',
      label: 'Open Sleep',
      render: pendingTile('home', 'readiness'),
      versions: [
        { key: 'A', name: 'Number and week', sizes: ['M', 'S'], render: pendingTile('home', 'readiness', 'A') },
        { key: 'B', name: 'Ring', sizes: ['M', 'S'], render: pendingTile('home', 'readiness', 'B') },
      ],
    },
    {
      id: 'sleepScore', title: 'Oura sleep score', sub: 'Oura’s own score for last night',
      icon: 'sleep', color: 'sleep', group: 'Recovery & Sleep', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'C',
      render: pendingTile('home', 'sleepScore'),
      versions: [
        { key: 'A', name: 'Ring', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'sleepScore', 'A') },
        { key: 'B', name: 'Parts', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'sleepScore', 'B') },
        { key: 'C', name: 'Horizon', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'sleepScore', 'C') },
        { key: 'D', name: 'Week', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'sleepScore', 'D') },
      ],
    },
    {
      id: 'mindful', title: 'Mindful minutes', sub: 'Minutes from Apple Health',
      icon: 'mindful', color: 'sleep', group: 'Recovery & Sleep', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'D',
      label: 'Mindful minutes',
      render: pendingTile('home', 'mindful'),
      versions: [
        { key: 'A', name: 'Ripples', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'mindful', 'A') },
        { key: 'B', name: 'Day line', sizes: ['S', 'M'], render: pendingTile('home', 'mindful', 'B') },
        { key: 'C', name: 'Calm days', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'mindful', 'C') },
        { key: 'D', name: 'Meter', sizes: ['S', 'M'], render: pendingTile('home', 'mindful', 'D') },
      ],
    },
    {
      id: 'hrv', title: 'HRV', sub: 'Heart rate variability from Oura',
      icon: 'heart', color: 'sleep', group: 'Recovery & Sleep', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'A',
      label: 'Open HRV trend',
      render: pendingTile('home', 'hrv'),
      versions: [
        { key: 'A', name: 'Band line', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'hrv', 'A') },
        { key: 'B', name: 'Range bar', sizes: ['S', 'M'], render: pendingTile('home', 'hrv', 'B') },
        { key: 'C', name: 'Your nights', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'hrv', 'C') },
        { key: 'D', name: 'Columns', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'hrv', 'D') },
      ],
    },
    {
      id: 'rhr', title: 'Resting heart rate', sub: 'Resting heart rate from Oura',
      icon: 'heart', color: 'sleep', group: 'Recovery & Sleep', sizes: ['S', 'M', 'L'], size: 'S', head: false, style: 'C',
      label: 'Open resting heart rate trend',
      render: pendingTile('home', 'rhr'),
      versions: [
        { key: 'A', name: 'Baseline', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'rhr', 'A') },
        { key: 'B', name: 'Dial', sizes: ['S', 'M'], render: pendingTile('home', 'rhr', 'B') },
        { key: 'C', name: 'Week row', sizes: ['S', 'M', 'L'], render: pendingTile('home', 'rhr', 'C') },
        { key: 'D', name: 'Orbit', sizes: ['S', 'M'], render: pendingTile('home', 'rhr', 'D') },
      ],
    },
    ...newTiles,
  ],
};

/** Tiles only Apple Health fills. Android has no Apple Health in v1, so there Home neither offers nor starts with them. */
export const APPLE_ONLY_TILES: readonly string[] = ['active', 'exercise', 'bodyFat', 'mindful', 'vo2', 'heart'];
const withoutAppleOnly = (cfg: TilePageConfig): TilePageConfig => ({
  ...cfg,
  defaults: cfg.defaults.filter(([id]) => !APPLE_ONLY_TILES.includes(id)),
  tiles: cfg.tiles.filter(d => !APPLE_ONLY_TILES.includes(d.id)),
});
export const homeTiles: TilePageConfig = Platform.OS === 'android' ? withoutAppleOnly(allHomeTiles) : allHomeTiles;
