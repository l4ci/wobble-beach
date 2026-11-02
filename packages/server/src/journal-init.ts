import { initializeDeletionJournal } from './deletion-journal';

const path = process.env.DELETION_JOURNAL_PATH;
if (!path) throw new Error('DELETION_JOURNAL_PATH is required');
try {
  await initializeDeletionJournal(path);
  console.log('Deletion journal initialized. Keep this volume outside database backup/restore operations.');
} catch {
  console.error('Journal initialization failed. Existing journals are never replaced; check path, ownership and recovery state.');
  process.exitCode = 1;
}
