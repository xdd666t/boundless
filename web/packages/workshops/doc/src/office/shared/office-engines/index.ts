/**
 * Lightweight barrel for office engines.
 * Heavy engines are lazily loaded and executed inside dedicated offline Web Workers
 * so initial startup stays ultra-fast and UI thread never blocks during heavy processing.
 */
export * from './fileFormat';
export * from './canvasText';

export const loadZipEngine = () => import('./zip');
export const loadArchiveWorkerClient = () => import('./workers/archiveClient');
export const loadPdfLibWorkerClient = () => import('./workers/pdfLibClient');
export const loadExcelWorkerClient = () => import('./workers/excelClient');
export const loadWordPptWorkerClient = () => import('./workers/wordPptClient');
export const loadPdfRenderWorkerClient = () => import('./workers/pdfRenderClient');
export const loadPdfJsEngine = () => import('./pdfjs');
export const loadPdfLibEngine = () => import('./pdfLib');
export const loadQpdfEngine = () => import('./qpdf');
export const loadMammothEngine = () => import('./mammoth');
export const loadExcelEngine = () => import('./excel');
