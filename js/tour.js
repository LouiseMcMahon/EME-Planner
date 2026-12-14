/* The first-run tour of the planner page: the steps (all the wording), and the decisions about when to offer it and what to remember.
 * No page in here: js/app.js reads and writes localStorage and runs the Driver.js popovers (js/vendor/driver.js.iife.js). */
(function (root) {
  'use strict';
  // Bump this when the tour changes enough that people who skipped or finished it should be offered it again.
  const VERSION = 1;
  const WELCOME = { title: 'Welcome to the EME Planner',
    text: 'A two-minute tour of how to plan Moon windows through your own obstruction profile. Used it before? You can skip it, and bring it back any time with the Tour button at the top.' };
  const STEPS = [
    { target: '#sitesCard', title: 'Sites', side: 'right', text: 'Each site keeps its own location and obstruction profile. Save more than one if you operate from different places, and compare them.' },
    { target: '#stationCard', title: 'My station', side: 'right', text: 'Start here: type your locator (or latitude and longitude) and pick your band. Height above sea level sets the radio refraction at low Moon elevations.' },
    { target: '#antCard', title: 'My antenna & radio', side: 'right', text: 'Gain, power, feed losses and noise figure, saved separately for each band. These feed the link budget.' },
    { target: '#rulesCard', title: 'Usable-window rules', side: 'right', text: 'Set the minimum Moon elevation, the clearance margin above your obstructions, the Sun keep-out, and how much loss through foliage you will accept.' },
    { target: '#dxCard', title: 'DX stations', side: 'right', text: 'Add the stations you want to work (a callsign and locator). Pick one to see the windows when you can both see the Moon.' },
    { target: '#nowCard', title: 'Right now', side: 'bottom', text: 'Where the Moon is at the chosen time, how noisy the sky behind it is, and a plain verdict. Jump to now returns to the present.' },
    { target: '#linkCard', title: 'Link budget', side: 'top', text: 'Can a QSO happen at all? Choose a mode and a partner station to see the margin for your antenna, power and the current Moon distance.' },
    { target: '#skyCard', title: 'Sky chart', side: 'top', text: 'The Moon’s path across your sky over the top edge of your obstructions, on top of the hot and cold parts of the sky. Drag the time slider to move along it.' },
    { target: '#timelineCard', title: 'Timeline', side: 'top', text: 'Every usable window over the coming days. Click a day or a time to jump to it.' },
    { target: '#passCard', title: 'My usable windows', side: 'top', text: 'The same windows as a table, with how long each lasts and how good the sky is.' },
    { target: '#obsLink', title: 'Describe your obstructions', side: 'bottom', text: 'The windows are only as good as your obstruction profile. Scan it with your phone camera or draw it by hand here. Scans should say when they were taken, because foliage changes the profile through the year.' },
    { target: '#dataLink', title: 'Where the numbers come from', side: 'bottom', text: 'Every figure is explained here: its source, how it is calculated, what is assumed and what has not been verified.' },
  ];
  // The tour of the obstruction page (obstructions.html). It is remembered separately from the planner tour. `scan` marks the steps that also offer
  // a button straight to the phone scan, which is the quickest way to describe your obstructions.
  const OBSTRUCTIONS_WELCOME = { title: 'Describing your obstructions',
    text: 'The Moon can only be worked where its path clears the top edge of your obstructions. A short tour of how to describe them, starting with the quickest way: scanning with your phone. Used it before? Skip it, and bring it back with the Tour button.' };
  const OBSTRUCTIONS_STEPS = [
    { target: '#hz', title: 'Your obstruction profile', side: 'bottom', text: 'Left to right is the compass direction, up is how high the obstructions reach. Everything below the line is blocked, so the Moon is usable only above it.' },
    { target: '#scanBtn', title: 'Start with the phone scan', side: 'top', scan: true, text: 'The quickest and most accurate way to fill this in. Stand where the antenna is, open the planner on your phone and sweep the camera slowly round the skyline. It saves straight into your active site. Do this first.' },
    { target: '#photoBtn', title: 'No phone? Use a panorama photo', side: 'top', text: 'Load a 360° panorama taken where the antenna is, or reopen an earlier scan from Saved profiles. Scan again in another season: foliage changes the profile, so a scan should say when it was taken.' },
    { target: '#paintBox', title: 'Paint corrections by hand', side: 'bottom', text: 'Drag across the chart to set the obstruction height in the directions you sweep over, and drag to the bottom to clear it. Choose whether it is solid, deciduous or evergreen foliage so the loss estimate knows what the Moon path passes through.' },
    { target: '#blockCard', title: 'Add an obstruction by numbers', side: 'top', text: 'If you know a building spans 150° to 200° and is 25° high, type it in instead of painting it.' },
    { target: '#lossCard', title: 'Foliage loss estimates', side: 'top', text: 'How much signal the Moon path loses through foliage. The defaults come from a published table and your own depth and multipliers are not sourced, so replace them with measurements when you have them.' },
    { target: '#scanBtn', title: 'Ready? Scan with your phone', side: 'top', scan: true, text: 'Changes save automatically and apply to the active site. The phone scan is the best next step; the Tour button brings this tour back any time.' },
  ];
  const stateOf = raw => { const n = Number(raw && raw.version), o = raw && raw.outcome; return { version: n >= 1 ? n : 0, outcome: o === 'done' || o === 'skipped' ? o : null }; };
  // Offer the tour on its own only to someone who has not seen this version and has no saved planner yet (a returning user is never interrupted).
  const shouldAutoStart = ({ saved, hasSavedPlanner }) => { const s = stateOf(saved); return !hasSavedPlanner && !(s.outcome && s.version >= VERSION); };
  const nextState = outcome => ({ version: VERSION, outcome: outcome === 'done' ? 'done' : 'skipped' });
  // Someone who already has obstructions drawn is not interrupted on this page.
  const shouldAutoStartObstructions = ({ saved, hasObstructions }) => shouldAutoStart({ saved, hasSavedPlanner: hasObstructions });
  // Only the steps whose target exists on this page; `present` is a function(selector) -> boolean.
  const visibleSteps = (steps, present) => steps.filter(s => present(s.target));
  // The outcome to remember when the tour closes: finished only if you were on the last step.
  const outcomeOnClose = atLast => (atLast ? 'done' : 'skipped');
  // Button wording for the welcome popover and for the last step.
  const LABELS = { start: 'Take the tour', skip: 'Skip, I’ve used this before', next: 'Next', prev: 'Back', done: 'Done', progress: '{{current}} of {{total}}' };

  // The Driver.js steps: the welcome popover (no element), then one per step whose target is on the page. `hooks.welcome` runs when the welcome popover
  // is drawn and `hooks.scan` when a scan step is, so the page can add its buttons.
  const popoverList = (welcome, steps, present, hooks) => [{ popover: { title: welcome.title, description: welcome.text, nextBtnText: LABELS.start, showButtons: ['next', 'close'],
    showProgress: false, onPopoverRender: hooks.welcome } }]
    .concat(visibleSteps(steps, present).map(s => ({ element: s.target,
      popover: Object.assign({ title: s.title, description: s.text, side: s.side }, s.scan ? { onPopoverRender: hooks.scan } : {}) })));
  const driverOptions = list => ({ steps: list, showProgress: true, progressText: LABELS.progress, nextBtnText: LABELS.next,
    prevBtnText: LABELS.prev, doneBtnText: LABELS.done, smoothScroll: true });

  const api = { VERSION, WELCOME, STEPS, LABELS, OBSTRUCTIONS_WELCOME, OBSTRUCTIONS_STEPS, stateOf, shouldAutoStart, shouldAutoStartObstructions, nextState, visibleSteps,
    outcomeOnClose, popoverList, driverOptions };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Tour = api;
})(globalThis);   // globalThis is window in a browser
