import { bindWorkerHandlers } from '../../workers';
import { WORD_PPT_WORKER_HANDLERS } from './wordPpt.handlers';

bindWorkerHandlers(WORD_PPT_WORKER_HANDLERS);
