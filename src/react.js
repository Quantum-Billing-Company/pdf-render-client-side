// React bindings. Plain JavaScript (no JSX) so it works without extra build setup.
import { useCallback, useRef, useState, createElement } from 'react';
import { toPdf, toImages, download, share } from './index.js';

/**
 * Hook: export the element behind `ref` as a PDF or page images.
 *
 *   const ref = useRef(null);
 *   const { exportPdf, exportImages, busy, error, issues } = usePdfRender(ref, { filename: 'invoice' });
 *
 * exportPdf({ action }) / exportImages({ action }):
 *   action 'download' (default) | 'share' (system share sheet, falls back to download) | 'none'
 * Both resolve to the render result ({ blob | images, pages, issues }).
 */
export function usePdfRender(ref, options) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [issues, setIssues] = useState([]);
    const optsRef = useRef(options);
    optsRef.current = options;

    const run = useCallback((render, extra) => {
        const target = ref && ref.current;
        if (!target) return Promise.reject(new Error('usePdfRender: ref is not attached to an element'));
        const { action = 'download', ...overrides } = extra || {};
        setBusy(true);
        setError(null);
        return render(target, { ...optsRef.current, ...overrides })
            .then((result) => {
                setIssues(result.issues || []);
                if (action === 'share') {
                    return share(result).then((shared) => { if (!shared) download(result); return result; },
                        (err) => { if (!err || err.name !== 'AbortError') download(result); return result; });
                }
                if (action === 'download') download(result);
                return result;
            })
            .catch((err) => { setError(err); throw err; })
            .finally(() => setBusy(false));
    }, [ref]);

    const exportPdf = useCallback((extra) => run(toPdf, extra), [run]);
    const exportImages = useCallback((extra) => run(toImages, extra), [run]);
    return { exportPdf, exportImages, busy, error, issues };
}

/**
 * Ready-made button.
 *
 *   <PdfExportButton targetRef={ref} options={{ filename: 'report' }}>Download PDF</PdfExportButton>
 *   <PdfExportButton targetRef={ref} mode="images" action="share">Share as images</PdfExportButton>
 *
 * Props: targetRef, options, mode 'pdf' | 'images', action 'download' | 'share',
 *        busyLabel, onDone(result), onError(error), plus any <button> props.
 */
export function PdfExportButton(props) {
    const {
        targetRef, options, mode = 'pdf', action = 'download',
        busyLabel = '…', onDone, onError, children, disabled, ...rest
    } = props;
    const { exportPdf, exportImages, busy } = usePdfRender(targetRef, options);
    const onClick = () => {
        const p = mode === 'images' ? exportImages({ action }) : exportPdf({ action });
        p.then((r) => onDone && onDone(r), (e) => onError && onError(e));
    };
    return createElement('button', { type: 'button', ...rest, disabled: disabled || busy, onClick, 'aria-busy': busy },
        busy ? busyLabel : children);
}
