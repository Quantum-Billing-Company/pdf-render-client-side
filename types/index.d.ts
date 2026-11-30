export type Margin = number | { top?: number; right?: number; bottom?: number; left?: number };

export interface PageNumberOptions {
  /** Show page numbers. Default true. */
  enabled?: boolean;
  /** Text with {page} and {pages}. Default 'Page {page} of {pages}'. Arabic: 'صفحة {page} من {pages}'. */
  template?: string;
  /** Height of the number band in mm. Default 6. */
  height?: number;
  /** Default 'Tahoma, Arial, sans-serif'. */
  fontFamily?: string;
  /** Font size as a fraction of the band height. Default 0.55. */
  fontSize?: number;
  /** Default '#5f6b77'. */
  color?: string;
  /** Default 'center'. */
  align?: 'left' | 'center' | 'right';
  /** Default 'auto' (taken from the element's CSS direction). */
  direction?: 'auto' | 'rtl' | 'ltr';
}

export interface ProgressInfo {
  stage: 'prepare' | 'draw' | 'page' | 'done';
  current: number;
  total: number;
}

export interface RenderOptions {
  /** File name without extension. Default 'document'. */
  filename?: string;
  /** PDF metadata title. Defaults to the file name. */
  title?: string;
  /** Page size. Default 'a4'. Custom: [widthMm, heightMm]. */
  format?: 'a3' | 'a4' | 'a5' | 'letter' | 'legal' | [number, number];
  /** Default 'portrait'. */
  orientation?: 'portrait' | 'landscape';
  /** White margin around each page, mm. Default 10. */
  margin?: Margin;
  /** Space between header, content and footer, mm. Default 3. */
  gap?: number;
  /** Header repeated on pages: 'auto' = THEAD when the element is a <table>. Element, selector or null. Default 'auto'. */
  header?: 'auto' | Element | string | null;
  /** Footer repeated on pages: 'auto' = TFOOT when the element is a <table>. Element, selector or null. Default 'auto'. */
  footer?: 'auto' | Element | string | null;
  /** Header on every page (false: first page only). Default true. */
  repeatHeader?: boolean;
  /** Footer on every page (false: last page only). Default true. */
  repeatFooter?: boolean;
  /** Page number options, or false to turn them off. */
  pageNumbers?: PageNumberOptions | false;
  /** Drawing sharpness. Default 'auto' (targetWidth / element width, between 1 and maxPixelRatio). */
  pixelRatio?: 'auto' | number;
  /** Default 1600. */
  targetWidth?: number;
  /** Default 2. */
  maxPixelRatio?: number;
  /** How content is stored in the PDF. Default 'jpeg'. */
  imageType?: 'jpeg' | 'png';
  /** JPEG quality 0-1. Default 0.85. */
  imageQuality?: number;
  /** Page background. Default '#ffffff'. */
  background?: string;
  /** Elements whose bottom edge may end a page. Default 'tr, li, p, .pdf-break-point' (headings stay with what follows). */
  breakAt?: string;
  /** Never cut inside these. Default '.pdf-avoid-break, .card, figure'. */
  avoidBreakInside?: string;
  /** Minimum fill of a page before cutting at a break point (0-1). Default 0.5. */
  minPageFill?: number;
  /** Hidden while drawing. Default '.no-pdf'. */
  hide?: string;
  /** 'blank' (default): broken/empty images become blank space and are listed in issues. 'error': fail. */
  brokenImages?: 'blank' | 'error';
  /** ms to wait for images still loading. Default 3000. */
  imageTimeout?: number;
  /**
   * Fix markup that XML cannot take while drawing, then restore the page exactly. Default true.
   * Covers comments containing "--", invalid attribute names (a non-breaking space inside a tag,
   * Word o:spid), prefixed elements (<o:p>), control characters and lone surrogates.
   */
  sanitize?: boolean;
  /** ms for drawing one strip of the element; 0 = no limit. Default 90000. */
  drawTimeout?: number;
  /** Progress callback. */
  onProgress?: ((info: ProgressInfo) => void) | null;
}

export interface PdfResult {
  /** jsPDF instance (add pages, metadata, or call save()). */
  pdf: any;
  blob: Blob;
  filename: string;
  pages: number;
  /** Problems that did not stop the render (e.g. images that could not be loaded). */
  issues: string[];
}

export interface PageImage {
  blob: Blob;
  /** Object URL - revoke with URL.revokeObjectURL when done. */
  url: string;
  filename: string;
  width: number;
  height: number;
}

export interface ImagesResult {
  images: PageImage[];
  pages: number;
  issues: string[];
}

export type Target = Element | string;

export function toPdf(element: Target, options?: RenderOptions): Promise<PdfResult>;
export function toImages(element: Target, options?: RenderOptions): Promise<ImagesResult>;
export function layout(element: Target, options?: RenderOptions): Promise<any>;
export function downloadPdf(element: Target, options?: RenderOptions): Promise<PdfResult>;
export function downloadImages(element: Target, options?: RenderOptions): Promise<ImagesResult>;
export function download(result: PdfResult | ImagesResult, filename?: string): void;
/** Why an element cannot be drawn (the XML parser message), or '' when it is fine. For diagnostics. */
export function xmlProblem(element: Element): string;
/** System share sheet (phones, HTTPS). Resolves false when sharing files is not supported. */
export function share(result: PdfResult | ImagesResult, title?: string): Promise<boolean>;
export function createPdfRenderer(deps: {
  jsPDF?: any; toCanvas?: any; getJsPDF?: () => any; getToCanvas?: () => any;
}): {
  toPdf: typeof toPdf; toImages: typeof toImages; layout: typeof layout;
};
export const DEFAULTS: Required<Omit<RenderOptions, 'pageNumbers' | 'onProgress'>> & {
  pageNumbers: Required<PageNumberOptions>; onProgress: null;
};
