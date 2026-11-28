import type { RefObject, ButtonHTMLAttributes, ReactNode } from 'react';
import type { RenderOptions, PdfResult, ImagesResult } from './index';

export interface ExportCall extends RenderOptions {
  /** 'download' (default) | 'share' (system share sheet, falls back to download) | 'none'. */
  action?: 'download' | 'share' | 'none';
}

export function usePdfRender(
  ref: RefObject<Element | null>,
  options?: RenderOptions
): {
  exportPdf: (call?: ExportCall) => Promise<PdfResult>;
  exportImages: (call?: ExportCall) => Promise<ImagesResult>;
  busy: boolean;
  error: Error | null;
  issues: string[];
};

export interface PdfExportButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onError'> {
  targetRef: RefObject<Element | null>;
  options?: RenderOptions;
  /** Default 'pdf'. */
  mode?: 'pdf' | 'images';
  /** Default 'download'. */
  action?: 'download' | 'share';
  /** Shown while rendering. Default '…'. */
  busyLabel?: ReactNode;
  onDone?: (result: PdfResult | ImagesResult) => void;
  onError?: (error: Error) => void;
}

export function PdfExportButton(props: PdfExportButtonProps): JSX.Element;
