import { FEEDBACK_ROUTES, routePath, type AdminFeedbackMessages, type AdminFeedbackRatings, type FeedbackKind } from '@wobble/shared/protocol';
import type { HomeReturn } from '../ui/router';
import type { AdminFeedbackCode, AdminFeedbackUi } from '../ui/contracts/admin';
import { adminFeedbackCode } from '../ui/screens/admin-feedback';
import { watchFeedbackReplay } from './admin-replay';
import type { AdminRead, createAdminService } from './admin-service';
import type { Host } from './host';
import { loadTeamCode } from './team-load';
import type { InputGroup } from './wire/input';
import type { ProfileScreens } from './wire/screens';

type AdminReads = Pick<ReturnType<typeof createAdminService>, 'view' | 'reads' | 'load'>;

/** What the Feedback tab of the admin screen reads (#3096), over the guarded requests of the admin service. Loads with the tab. */
export function createAdminFeedback(admin: AdminReads, viewer: Omit<Parameters<typeof watchFeedbackReplay>[0], 'load'>): AdminFeedbackUi {
  const read = <T>(): AdminRead<T> => { const r: AdminRead<T> = { data: null, status: 'idle', request: 0 }; admin.reads.push(r); return r; };
  const ratings = read<AdminFeedbackRatings>(), texts = read<AdminFeedbackMessages>(), bugs = read<AdminFeedbackMessages>(), replay = read<unknown>();
  const anything = (_: unknown): _ is unknown => true;
  const data = <T>(read: { data: T | null }): T | null => admin.view.allowed ? read.data : null;
  const status = (read: { status: AdminFeedbackUi['view']['ratingsStatus'] }): AdminFeedbackUi['view']['ratingsStatus'] => admin.view.allowed ? read.status : 'denied';
  /** The replay as it was sent, unchecked. Only the newest request may answer. */
  async function load(id: string): Promise<{ doc: unknown } | 'gone' | 'failed' | 'rate-limited' | 'stale'> {
    const done = admin.load(replay, { ...FEEDBACK_ROUTES.adminFeedbackReplay, path: routePath(FEEDBACK_ROUTES.adminFeedbackReplay.path, { id }), res: anything }), mine = replay.request;
    await done;
    if (mine !== replay.request) return 'stale';
    const { data: doc, status, code } = replay;
    replay.data = null;
    return status === 'ready' ? { doc } : status === 'rate-limited' ? status : status !== 'error' ? 'stale' : code === 404 ? 'gone' : 'failed';
  }
  return {
    view: {
      get allowed() { return admin.view.allowed; },
      get ratings() { return data(ratings); }, get ratingsStatus() { return status(ratings); },
      get texts() { return data(texts); }, get textsStatus() { return status(texts); },
      get bugs() { return data(bugs); }, get bugsStatus() { return status(bugs); },
    },
    loadRatings: () => admin.load(ratings, FEEDBACK_ROUTES.adminFeedbackRatings, '', true),
    loadMessages(kind: FeedbackKind, cursor?: string) {
      const route = FEEDBACK_ROUTES.adminFeedbackMessages, res = (v: unknown): v is AdminFeedbackMessages => route.res(v) && v.kind === kind;
      return admin.load(kind === 'bug' ? bugs : texts, { ...route, res }, `?${new URLSearchParams({ kind, ...(cursor === undefined ? {} : { cursor }) }).toString()}`, true);
    },
    watchReplay: (id, wanted) => watchFeedbackReplay({ ...viewer, load }, id, wanted),
  };
}
/** The groups this tab takes its parts from; the wiring passes itself, so that nothing of this is in the first load. */
interface Wiring {
  core: { host: Pick<Host, 'S' | 'replayService'> };
  account: { adminService: AdminReads };
  input: Pick<InputGroup, 'inputApi'>;
  profileScreens: Pick<ProfileScreens, 'openSharedReplay' | 'adminScreen'>;
  routing: { home: Pick<HomeReturn, 'to'> };
}
/** The tab with the real viewer, whose Back leads to the admin screen again, or home without the right to it. */
export function adminFeedback({ core: { host }, account: { adminService }, input, profileScreens, routing }: Wiring): AdminFeedbackCode {
  return adminFeedbackCode(createAdminFeedback(adminService, { verify: doc => host.replayService.verify(doc), loadTeam: () => loadTeamCode(input.inputApi, host.S),
    play: doc => { profileScreens.openSharedReplay(doc, () => { if (adminService.view.allowed) profileScreens.adminScreen.show(); else routing.home.to('m-step1'); }); } }));
}
