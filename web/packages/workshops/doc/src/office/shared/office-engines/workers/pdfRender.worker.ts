import * as pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
import { bindWorkerHandlers } from '../../workers';
import { PDF_RENDER_WORKER_HANDLERS } from './pdfRender.handlers';

(globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = pdfWorker;

bindWorkerHandlers(PDF_RENDER_WORKER_HANDLERS);
