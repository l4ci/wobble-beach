import { localStorageKv } from '../storage/local-storage-repository';
import { createTouchLayoutStore } from '../storage/touch-layout-codec';

/** The one store of the own places (#3247): the input reads it, the editor that loads late saves to it. */
export const touchStore = createTouchLayoutStore(localStorageKv());
