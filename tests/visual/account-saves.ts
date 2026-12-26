import type { ApiAnswer } from '../support/cloud-api';

/** Answers the save requests of a linked device whose save equals the account's: read, poll (without news while the device holds the current revision) and the push of its normalised copy, which later reads return. */
export function linkedSaves(collection: readonly object[], revision = 3): ApiAnswer {
  let save = { collection, revision };
  return (route, path, request) => {
    const poll = path === '/api/v4/account/saves/poll';
    if (poll && new URL(request.url()).searchParams.get('account') === String(save.revision)) return route.fulfill({ json: { unchanged: true } });
    if (!poll && path !== '/api/v4/account/saves') return undefined;
    if (request.method() === 'PUT') {
      save = { collection: (request.postDataJSON() as { collection: object[] }).collection, revision: save.revision + 1 };
      return route.fulfill({ json: save });
    }
    return route.fulfill({ json: { device: { ...save, linked: true }, account: save } });
  };
}
