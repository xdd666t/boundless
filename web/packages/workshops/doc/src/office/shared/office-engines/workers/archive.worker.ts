import { bindWorkerHandlers } from '../../workers';
import { ARCHIVE_WORKER_HANDLERS } from './archive.handlers';

bindWorkerHandlers(ARCHIVE_WORKER_HANDLERS);
