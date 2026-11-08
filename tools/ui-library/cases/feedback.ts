import type { LibraryCase } from '../types';
import { specimen } from '../scaffold';

export const feedback: LibraryCase[] = [
  {
    id: 'feedback-toast', title: 'Toast · text and achievement queue', group: 'Feedback',
    description: 'Real toast() writing into the production #toast element, including its queue and the achievement variant.',
    sources: [{ file: 'src/ui/components/toast.ts', symbol: 'toast', selector: '#toast / .achtoast' }, { file: 'src/styles/toast.css', symbol: 'production stylesheet', selector: '#toast' }],
    owners: ['global'], states: ['text-toast', 'achievement-toast'],
    capabilities: 'Production timers (2.8 s visible); no sound.',
    obligations: ['T5: toast and achievement queues over real screens, purist suppression, award presenter.'],
    expectations: [{ state: 'text-toast', selector: '#toast' }, { state: 'achievement-toast', selector: '#toast' }],
    async mount({ card }) {
      const { toast } = await import('../../../src/ui/components/toast');
      const root = specimen(card, 'toast()');
      const row = document.createElement('div'); row.className = 'row'; root.append(row);
      for (const [label, msg] of [['Show toast', 'Wobble Beach'], ['Show achievement toast', { ic: '🏆', title: 'Achievement', sub: 'Fixture' }]] as const) {
        const button = document.createElement('button'); button.className = 'chip'; button.textContent = label;
        button.addEventListener('click', () => toast(msg)); row.append(button);
      }
    },
  },
  {
    id: 'feedback-confirm', title: 'Destructive confirmation · cancel and countdown', group: 'Feedback',
    description: 'Real setupConfirm(): the red button arms a five second countdown, Cancel resets, and the final button only emits after the countdown ends.',
    sources: [{ file: 'src/ui/components/confirm.ts', symbol: 'setupConfirm', selector: '-cancel / -go' }, { file: 'src/ui/screens/profile.ts', symbol: 'pf-del', selector: '#pf-delgrp' }],
    owners: ['m-profile', 'm-replays'], states: ['idle', 'armed-countdown', 'confirm-ready'],
    capabilities: 'Production five second timer; the confirmed action only emits a fixture event.',
    obligations: ['T3: profile deletion in the real Profile screen.', 'T4: replay deletion confirmation.'],
    expectations: [{ state: 'idle', selector: '#fb-delete', absent: '#fb-delete[hidden]' }],
    async mount({ card, emit }) {
      const { setupConfirm } = await import('../../../src/ui/components/confirm');
      const root = specimen(card, 'setupConfirm()');
      const actions = document.createElement('div'); actions.className = 'actions';
      actions.innerHTML = `<span class="left"><button id="fb-delete" class="danger" data-i18n="screens.profile.delete"></button><button id="fb-delete-cancel" hidden data-i18n="screens.common.cancel"></button><button id="fb-delete-go" class="danger" hidden disabled data-i18n="screens.profile.deleteGo"></button></span>`;
      root.append(actions);
      setupConfirm('fb-delete', 'screens.profile.deleteGo', () => emit({ name: 'confirm.go' }));
    },
  },
];
