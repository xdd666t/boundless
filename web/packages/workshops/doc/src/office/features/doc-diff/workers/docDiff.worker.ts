import { bindWorkerHandlers } from '../../../shared/workers';
import { DOC_DIFF_WORKER_HANDLERS } from './docDiff.handlers';

bindWorkerHandlers(DOC_DIFF_WORKER_HANDLERS);
