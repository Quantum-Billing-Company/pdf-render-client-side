// ES module entry (bundlers: Vite, webpack, Next.js client components...)
import { jsPDF } from 'jspdf';
import { toCanvas } from 'html-to-image';
import { createPdfRenderer, download, share, xmlProblem, DEFAULTS } from './core.js';

const renderer = createPdfRenderer({ jsPDF, toCanvas });

/** Render an element (or CSS selector) to a PDF. See README for options. */
export const toPdf = renderer.toPdf;
/** Render an element (or CSS selector) to page images (PNG), same pages as the PDF. */
export const toImages = renderer.toImages;
/** Page layout only (canvases per page) - for custom output. */
export const layout = renderer.layout;

/** Render and download a PDF in one call. */
export function downloadPdf(element, options) {
    return toPdf(element, options).then((result) => { download(result); return result; });
}

/** Render and download page images in one call. */
export function downloadImages(element, options) {
    return toImages(element, options).then((result) => { download(result); return result; });
}

export { createPdfRenderer, download, share, xmlProblem, DEFAULTS };
