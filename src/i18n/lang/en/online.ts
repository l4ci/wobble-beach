import type { deOnline } from '../de/online';
import type { Msg } from '../../types';

export const enOnline = {
  // ----- lobby -----
  'online.title': 'Online',
  'online.create.title': 'Create room',
  'online.create.go': 'CREATE ROOM',
  'online.join.title': 'Enter code',
  'online.join.codePlaceholder': 'Code',
  'online.join.codeAria': 'Room code',
  'online.join.go': 'JOIN',
  // ----- status -----
  'online.status.waiting': 'Waiting for opponent',
  'online.status.shareCode': 'Share this code:',
  'online.status.creating': 'Creating room …',
  'online.status.connecting': 'Connecting …',
  'online.status.room': 'Room {code}',
  'online.status.found': 'Match found',
  'online.status.waitStart': 'Waiting for {name} to start',
  'online.status.vs': 'vs',
  'online.status.reload': 'RELOAD',
  'online.link.lan': 'Direct on the LAN',
  'online.link.net': 'Over the internet',
  // ----- errors -----
  'online.err.not-found': 'Room not found',
  'online.err.full': 'Room is full',
  'online.err.no-direct': 'No direct connection possible',
  'online.err.version': 'Different version – reload the page',
  'online.err.closed': 'Your opponent ended the connection',
  'online.err.room-gone': 'Room is gone',
  'online.err.other': 'Connection failed',
  // ----- host rules (the guest only reads them) -----
  'online.rule.turbo': 'Turbo',
  'online.rule.normal': 'Normal',
  'online.rule.bestOf': 'Best of {n}',
  'online.rule.custom': 'Custom',
  'online.rule.speed': 'Speed ×{n}',
  'online.rule.leadOn': 'with lead',
  'online.rule.leadOff': 'without lead',
  'online.rule.gravity': 'Gravity ×{n}',
  'online.rule.ball': 'Ball ×{n}',
  'online.rule.touches': 'Touches {n}',
  // ----- pause and lost link -----
  'online.pause.reconnecting': 'Connection lost – {n} s left',
  'online.pause.remote': 'Opponent paused ({why})',
  'online.pause.focus': 'switched away',
  'online.pause.menu': 'menu',
  // ----- match end -----
  'online.end.rematch': 'Rematch',
  'online.end.waiting': 'Waiting for opponent …',
  'online.end.newRoom': 'Create new room',
  'online.end.leave': 'Leave',
  'online.end.saveLog': 'Save input log',
  'online.msg.abandoned': 'The pause ran too long. The match ended without a result.',
  'online.msg.disconnected': 'The connection dropped. The match ended without a result.',
  'online.msg.left': 'Your opponent gave up. The match ended without a result.',
  'online.msg.desync': 'The game states diverged (tick {tick}). The match was ended.',
} as const satisfies Record<keyof typeof deOnline, Msg>;
