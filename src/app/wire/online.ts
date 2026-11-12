import { fetchIceServers } from '../ice-config';
import { createOnlineService, signalUrlFor } from '../online-service';
import { saveFile } from '../download';
import { inviteToken, recordLinkJoin, secret } from '../profile-service';
import { S, app } from '../host';
import * as G from '../../game/session';
import { mathRng } from '../../sim/rng';
import { BALL_STYLES } from '../../render/ball-styles';
import { ICE_SERVERS } from '../../config/net';
import { toast } from '../../ui/components/toast';
import type { UiContext } from '../../ui/context';
import type { Handles } from './handles';

/** Online area: the service is built on first use, because it needs `menu` and `controlHint`, which mount after the UI context. */
export function buildOnline(h: Handles): void {
  h.online = { service: null };
  h.onlineActions = createOnlineActions(h);
}

function createOnlineService_(h: Handles): ReturnType<typeof createOnlineService> {
  const { debug, deps } = h;
  return createOnlineService({
    profileChannel: debug.profileChannel,
    app,
    iceServers: debug.stunOnlyIce
      ? ICE_SERVERS : () => fetchIceServers({ fetch: (...args) => globalThis.fetch(...args), origin: '/api' }, ICE_SERVERS),
    rng: mathRng, seasons: h.seasons, ballStyleCount: BALL_STYLES.length, now: () => performance.now(),
    signalUrl: debug.signalUrl || signalUrlFor(location),
    build: debug.build, replay: deps.replay,
    openMatch: () => {
      h.visits.matchStart('online');   // once per handshake: a rematch opens a new match as well
      const fixture = debug.fixture();
      if (fixture === 'flight') { S.match.phase = 'play'; Object.assign(S.match.ball, { x: 350, y: 100, vx: 2, vy: -2 }); }
      if (fixture === 'set-break') {
        S.match.phase = 'play'; S.match.score = [G.effTarget(app) - 1, 0];
        Object.assign(S.match.ball, { x: 500, y: 599, vx: 0, vy: 5 });
      }
      if (h.settingsUi.matchStarted()) return;
      h.menu.closeMenu(); h.showControlHint(true); h.session.announce(); },
    changed: () => {
      if (!h.onlineStatus.el.hidden) h.onlineStatus.render();
      // Let an explicit lobby action publish its destination before automatic room/status replacement.
      queueMicrotask(() => queueMicrotask(() => { h.syncRoomAddress(); h.session.announce(); }));
    },
    download: saveFile,
    startBot: () => { S.mode = 'bot'; h.menu.applyModeDefaults(); h.session.startMatch(); },   // nothing saved: a bot match for the wait, not a new default
    notify: text => toast(text),
    rematchStarted: () => secret('rematch'),
    invite: { token: inviteToken, guestId: () => S.profile?.id ?? null, record: recordLinkJoin },
  });
}

function createOnlineActions(h: Handles): UiContext['actions']['online'] {
  const svc = () => h.online.service ??= createOnlineService_(h);
  return { endPause: () => svc().endPause(), host: r => svc().host(r), join: (c, v) => { const viaLink = v || h.dest.offeredRoom === c; h.dest.offeredRoom = null; svc().join(c, viaLink); }, quick: () => svc().quick(), start: () => svc().start(), rematch: () => svc().rematch(), playBotWhileWaiting: () => svc().playBotWhileWaiting(), leave: () => svc().leave() };
}
