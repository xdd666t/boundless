import { bindWorkerHandlers } from '../../workers';
import { PDF_LIB_WORKER_HANDLERS } from './pdfLib.handlers';

bindWorkerHandlers(PDF_LIB_WORKER_HANDLERS);
