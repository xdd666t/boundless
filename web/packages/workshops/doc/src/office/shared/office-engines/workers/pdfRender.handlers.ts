import {
  buildIdCardHighResPngOffscreen,
  recompressPptMediaBatch,
  removeWhiteBgStampOffscreen,
} from './pdfRenderImage.helpers';
import {
  extractPdfEmbeddedImagesTask,
  extractPdfTextPagesTask,
  probePdfPageCountTask,
  renderAndStitchLongImagesTask,
  renderPagesBatchTask,
  renderSinglePageTask,
} from './pdfRenderPdf.helpers';

export const PDF_RENDER_WORKER_HANDLERS = {
  probePdfPageCount: probePdfPageCountTask,
  renderSinglePage: renderSinglePageTask,
  renderPagesBatch: renderPagesBatchTask,
  renderAndStitchLongImages: renderAndStitchLongImagesTask,
  extractPdfEmbeddedImages: extractPdfEmbeddedImagesTask,
  extractPdfTextPages: extractPdfTextPagesTask,
  recompressPptMediaBatch,
  removeWhiteBgStamp: removeWhiteBgStampOffscreen,
  buildIdCardHighResPng: buildIdCardHighResPngOffscreen,
};

export type PdfRenderWorkerHandlers = typeof PDF_RENDER_WORKER_HANDLERS;
