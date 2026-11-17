import type { deWeeklyEvent } from '../lang/de/weekly-event';

const eventName = 'Name of a weekly-event variant (shown as heading/chip in the weekly event card and lobby). Short noun phrase, keep under 28 characters.';

export const ctxWeeklyEvent = {
  'event.standardQuick': 'Option/button label to use the normal quick search instead of the weekly event rules. Keep under 28 characters.',
  'event.playNew': 'Button shown after the event changed: switch to the new weekly event. Keep under 24 characters.',
  'event.title': 'Heading of the weekly-event card on the start screen ("event of the week"). Keep under 20 characters.',
  'event.name.jupiter': eventName + ' Ball/gravity themed like the planet Jupiter (heavy gravity). Planet name.',
  'event.name.moon': eventName + ' Low gravity like the Moon (the celestial body, not the month).',
  'event.name.mini': eventName + ' Very small ball. "Mini" is an adjective used as a name.',
  'event.name.moon-huge': eventName + ' Giant ball with Moon gravity.',
  'event.name.slow-mini': eventName + ' Small ball in slow motion.',
  'event.name.slow-jupiter': eventName + ' Jupiter variant in slow motion.',
  'event.remainingDays': 'Countdown on the event card. {days} and {hours} are numbers; plural forms {days|one|other} and {hours|one|other} choose the unit words. Keep under 40 characters.',
  'event.remainingHours': 'Countdown when under a day left. {hours} and {minutes} numbers with plural forms {hours|one|other}, {minutes|one|other}. Keep under 40 characters.',
  'event.remainingMinutes': 'Countdown when under an hour left. {minutes} number with plural form {minutes|one|other}. Keep under 28 characters.',
  'event.gravity': 'Rule line in the event details: gravity multiplier. {value} is a number like 0.5, the times sign stays. Keep under 24 characters.',
  'event.ball': 'Rule line: ball size multiplier. {value} is a number, times sign stays. Keep under 24 characters.',
  'event.speed': 'Rule line: game speed multiplier. "Tempo" = speed. {value} is a number, times sign stays. Keep under 24 characters.',
  'event.format': 'Fixed-rules line in the event details: one set played to 15 points, win by two ("2 Punkte Vorsprung"), at most three ball contacts per side. Separators " · " stay. Keep under 64 characters.',
  'event.reset': 'Detail line: the event changes every Monday at 00:00 UTC. {utc} is a UTC timestamp like 2026-11-23 00:00, {local} the same moment in the player\'s local time with zone; both are preformatted, keep as is. Keep under 80 characters.',
  'event.difficulty': 'Label of the bot difficulty selector in the event card. Keep under 24 characters.',
  'event.bot': 'Button: play the event against the computer opponent. Keep under 22 characters.',
  'event.quick': 'Button: search for an online opponent with the event rules (matchmaking). Keep under 18 characters.',
  'event.host': 'Button: create a private online room with the event rules. Keep under 18 characters.',
  'event.retry': 'Button: re-check whether online play for the event is available. Keep under 26 characters.',
  'event.offline': 'Info line: bot play also works offline; online availability is checked when the card opens. Keep under 80 characters.',
  'event.probing': 'Status line while the online availability check runs. Trailing ellipsis stays. Keep under 44 characters.',
  'event.ready': 'Status line: online play is available; the same fixed rules apply online. Keep under 60 characters.',
  'event.unavailable': 'Status line: online is not available or the server needs an update; bot play still works. Keep under 80 characters.',
  'event.changed': 'Notice when a new weekly event started while the card was open: review the rules and confirm the choice again. Keep under 110 characters.',
} as const satisfies Record<keyof typeof deWeeklyEvent, string>;
