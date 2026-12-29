import { FEEDBACK_LIMITS, memoryFeedbackStore } from '../src/feedback-store';
import { feedbackStoreContract } from './feedback-store-contract';

feedbackStoreContract('memory', limits => Promise.resolve({
  store: memoryFeedbackStore(id => (id.startsWith('a') ? 'Ada' : null), { ...FEEDBACK_LIMITS, ...limits }), accounts: ['a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002'],
}));
