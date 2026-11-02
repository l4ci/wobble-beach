import { fileDeletionJournal } from './deletion-store';
import type { DocStore } from './store';
/** The production startup gate. A missing/unreadable/corrupt journal never becomes an empty replacement. */
export async function prepareCloud(store:DocStore,journalPath:string|undefined):Promise<boolean> {
 if(!journalPath)return false;
 try{await store.deletions.reconcile(fileDeletionJournal(journalPath));return true;}catch{return false;}
}
