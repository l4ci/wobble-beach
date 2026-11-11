import { fileDeletionJournal } from './deletion-store';
import { describeError } from './error-log';
import type { DocStore } from './store';
/**
 * The production startup gate. A missing/unreadable/corrupt journal never becomes an empty replacement.
 * Any failure keeps cloud and accounts locked until a restart (docs/account-operations.md); the log names the failure
 * class and message so the operator can tell a corrupt journal from a disk or database error. No ids, mail addresses or hashes.
 */
export async function prepareCloud(store:DocStore,journalPath:string|undefined,log:(line:string)=>void=console.error):Promise<boolean> {
 if(!journalPath){log('cloud and accounts locked at start: DELETION_JOURNAL_PATH is not set');return false;}
 try{await store.deletions.reconcile(fileDeletionJournal(journalPath));return true;}
 catch(error){log(`cloud and accounts locked at start: deletion journal reconcile failed: ${describeError(error)}`);return false;}
}
