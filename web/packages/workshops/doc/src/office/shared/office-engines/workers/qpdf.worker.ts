import { bindWorkerHandlers } from '../../workers';
import { QPDF_WORKER_HANDLERS } from './qpdf.handlers';

bindWorkerHandlers(QPDF_WORKER_HANDLERS);
