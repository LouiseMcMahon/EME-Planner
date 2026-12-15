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
  const stateOf = raw => { const n = Number(raw && raw.version), o = raw && raw.outcome; return { version: n >= 1 ? n : 0, outcome: o === 'done' || o === 'skipped' ? o : null }; };
  // Offer the tour on its own only to someone who has not seen this version and has no saved planner yet (a returning user is never interrupted).
  const shouldAutoStart = ({ saved, hasSavedPlanner }) => { const s = stateOf(saved); return !hasSavedPlanner && !(s.outcome && s.version >= VERSION); };
  const nextState = outcome => ({ version: VERSION, outcome: outcome === 'done' ? 'done' : 'skipped' });
  // Only the steps whose target exists on this page; `present` is a function(selector) -> boolean.
  const visibleSteps = (steps, present) => steps.filter(s => present(s.target));
  // The outcome to remember when the tour closes: finished only if you were on the last step.
  const outcomeOnClose = atLast => (atLast ? 'done' : 'skipped');
  // Button wording for the welcome popover and for the last step.
  const LABELS = { start: 'Take the tour', skip: 'Skip, I’ve used this before', next: 'Next', prev: 'Back', done: 'Done', progress: '{{current}} of {{total}}' };

  const api = { VERSION, WELCOME, STEPS, LABELS, stateOf, shouldAutoStart, nextState, visibleSteps, outcomeOnClose };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Tour = api;
})(globalThis);   // globalThis is window in a browser
