/*! pdf-render-client-side v1.0.1 | MIT License */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) define([], factory);
    else if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PdfRender = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    /*!
     * pdf-render-client-side
     * Turn any part of a web page into a paginated PDF or page images, in the browser.
     * Repeats a header and footer on every page, numbers the pages, never cuts through a
     * table row or a card, and renders Arabic / RTL text exactly as the browser shows it.
     * MIT License
     */

    /**
     * Default options. Every option can be overridden per call.
     * Lengths are in millimetres unless stated otherwise.
     */
    var DEFAULTS = {
        filename: 'document',          // file name without extension
        title: '',                     // PDF metadata title (defaults to filename)

        format: 'a4',                  // 'a4' | 'a3' | 'a5' | 'letter' | 'legal' | [widthMm, heightMm]
        orientation: 'portrait',       // 'portrait' | 'landscape'
        margin: 10,                    // white margin around each page: number or {top, right, bottom, left}
        gap: 3,                        // space between header / content / footer

        header: 'auto',                // 'auto' (THEAD of a root <table>), an element, a CSS selector, or null
        footer: 'auto',                // 'auto' (TFOOT of a root <table>), an element, a CSS selector, or null
        repeatHeader: true,            // header on every page (false: first page only)
        repeatFooter: true,            // footer on every page (false: last page only)

        pageNumbers: {
            enabled: true,
            template: 'Page {page} of {pages}',   // e.g. 'صفحة {page} من {pages}'
            height: 6,                 // band height for the number
            fontFamily: 'Tahoma, Arial, sans-serif',
            fontSize: 0.55,            // fraction of the band height
            color: '#5f6b77',
            align: 'center',           // 'left' | 'center' | 'right'
            direction: 'auto'          // 'auto' (from the page) | 'rtl' | 'ltr'
        },

        pixelRatio: 'auto',            // drawing sharpness; 'auto' = targetWidth / element width, between 1 and maxPixelRatio
        targetWidth: 1600,             // pixel width aimed at when pixelRatio is 'auto'
        maxPixelRatio: 2,
        imageType: 'jpeg',             // how content is stored in the PDF: 'jpeg' (small) | 'png' (lossless)
        imageQuality: 0.85,            // jpeg quality (0-1)
        background: '#ffffff',

        breakAt: 'tr, li, p, .pdf-break-point',   // where a page may end (headings are not: they stay with what follows)
        avoidBreakInside: '.pdf-avoid-break, .card, figure',               // never cut inside these
        minPageFill: 0.5,              // a page is filled at least this much before cutting at a break point

        hide: '.no-pdf',               // hidden while drawing (buttons, toolbars...)
        brokenImages: 'blank',         // 'blank': draw broken/empty images as blank space and report them; 'error': fail
        imageTimeout: 3000,            // ms to wait for images still loading

        onProgress: null               // function ({stage, current, total}) - stages: 'prepare', 'draw', 'page', 'done'
    };

    var PAGE_SIZES = {               // mm, portrait
        a3: [297, 420], a4: [210, 297], a5: [148, 210],
        letter: [215.9, 279.4], legal: [215.9, 355.6]
    };

    var CANVAS_LIMIT = 16000;        // browsers cap a canvas side near 16384px; tall elements are drawn in strips
    var BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    function merge(defaults, opts) {
        var out = {};
        var k;
        for (k in defaults) out[k] = defaults[k];
        for (k in (opts || {})) {
            if (opts[k] === undefined) continue;
            out[k] = (k === 'pageNumbers' && opts[k] && typeof opts[k] === 'object')
                ? merge(defaults.pageNumbers, opts[k])
                : opts[k];
        }
        if (out.pageNumbers === false) out.pageNumbers = merge(defaults.pageNumbers, { enabled: false });
        return out;
    }

    function margins(m) {
        if (typeof m === 'number') return { top: m, right: m, bottom: m, left: m };
        m = m || {};
        return { top: m.top || 0, right: m.right || 0, bottom: m.bottom || 0, left: m.left || 0 };
    }

    function pageSize(o) {
        var s = Array.isArray(o.format) ? o.format : (PAGE_SIZES[String(o.format).toLowerCase()] || PAGE_SIZES.a4);
        var w = s[0], h = s[1];
        if (o.orientation === 'landscape') { var t = w; w = h; h = t; }
        return { w: w, h: h };
    }

    function resolveEl(v, root) {
        if (!v) return null;
        if (typeof v === 'string') return root.querySelector(v) || document.querySelector(v);
        return v.nodeType === 1 ? v : null;
    }

    function safeName(s) {
        return (String(s || 'document').replace(/[\\\/:*?"<>|]+/g, '_').trim() || 'document');
    }

    function progress(o, stage, current, total) {
        if (typeof o.onProgress === 'function') {
            try { o.onProgress({ stage: stage, current: current, total: total }); } catch (e) { /* ignore */ }
        }
    }

    // Wait until every image in root has loaded or failed (at most ms)
    function imagesSettled(root, ms) {
        var pending = Array.prototype.filter.call(root.querySelectorAll('img'), function (img) {
            var src = img.getAttribute('src');
            return src && src.trim() && !img.complete;
        });
        if (!pending.length) return Promise.resolve();
        return Promise.race([
            Promise.all(pending.map(function (img) {
                return new Promise(function (done) {
                    img.addEventListener('load', done, { once: true });
                    img.addEventListener('error', done, { once: true });
                });
            })),
            new Promise(function (done) { setTimeout(done, ms); })
        ]);
    }

    // Broken / empty images make the drawing fail: show them as blank space of the same size
    function patchBrokenImages(root, all, issues) {
        var undo = [];
        root.querySelectorAll('img').forEach(function (img) {
            var src = img.getAttribute('src');
            if (src === BLANK) return;
            var broken = !src || !src.trim() || img.naturalWidth === 0;
            if (!broken && !all) return;
            if (issues && broken && src && src.trim()) {
                issues.push('Image could not be loaded: ' + src.split('?')[0].split('/').pop());
            }
            var r = img.getBoundingClientRect();
            undo.push([img, src, img.style.width, img.style.height, img.getAttribute('srcset')]);
            img.style.width = r.width + 'px';
            img.style.height = r.height + 'px';
            img.removeAttribute('srcset');
            img.setAttribute('src', BLANK);
        });
        return function () {
            undo.forEach(function (u) {
                if (u[1] === null) u[0].removeAttribute('src'); else u[0].setAttribute('src', u[1]);
                if (u[4] !== null) u[0].setAttribute('srcset', u[4]);
                u[0].style.width = u[2];
                u[0].style.height = u[3];
            });
        };
    }

    // Box of el relative to the top of root (CSS px), or null when hidden / not inside root
    function boxIn(root, el) {
        if (!el || !root.contains(el) || !el.getClientRects().length) return null;
        var t = root.getBoundingClientRect().top, r = el.getBoundingClientRect();
        if (r.height < 1) return null;
        return { top: r.top - t, bottom: r.bottom - t, height: r.height };
    }

    // Positions (relative to root top) where a page may end: bottoms of break points that are
    // not inside an "avoid break" box, plus the bottoms of those boxes
    function breakPoints(root, from, to, o) {
        var top = root.getBoundingClientRect().top, pts = [];
        var sel = [o.breakAt, o.avoidBreakInside].filter(Boolean).join(', ');
        if (!sel) return pts;
        root.querySelectorAll(sel).forEach(function (n) {
            var box = o.avoidBreakInside && n.parentElement && n.parentElement.closest(o.avoidBreakInside);
            if (box && root.contains(box)) return;
            var b = n.getBoundingClientRect().bottom - top;
            if (b > from && b <= to) pts.push(b);
        });
        return pts.sort(function (a, b) { return a - b; });
    }

    function cutPages(start, endLimit, availPx, points, o) {
        var slices = [];
        while (start < endLimit - 2) {
            var end = Math.min(start + availPx, endLimit);
            if (end < endLimit) {
                var fit = points.filter(function (p) { return p > start + availPx * o.minPageFill && p <= start + availPx; });
                if (fit.length) end = fit[fit.length - 1];
            }
            slices.push([start, end]);
            start = end;
        }
        if (!slices.length) slices.push([start, Math.max(start + 1, endLimit)]);
        return slices;
    }

    // Page number band drawn by the browser (so Arabic letters join and RTL is right)
    function pageNumberCanvas(text, widthPx, heightPx, pn, dir) {
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(widthPx));
        c.height = Math.max(1, Math.round(heightPx));
        var ctx = c.getContext('2d');
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.fillStyle = pn.color;
        ctx.font = Math.round(c.height * pn.fontSize) + 'px ' + pn.fontFamily;
        ctx.textBaseline = 'middle';
        ctx.direction = dir;
        var x = pn.align === 'left' ? 0 : pn.align === 'right' ? c.width : c.width / 2;
        ctx.textAlign = pn.align === 'left' ? 'left' : pn.align === 'right' ? 'right' : 'center';
        ctx.fillText(text, x, c.height / 2);
        return c;
    }

    /**
     * Create a renderer bound to the two libraries:
     *   { jsPDF, toCanvas }          - the jsPDF class (npm "jspdf") and toCanvas (npm "html-to-image")
     *   { getJsPDF, getToCanvas }    - or functions returning them, looked up at call time
     *                                  (used by the browser build, so script order does not matter)
     */
    function createPdfRenderer(deps) {
        deps = deps || {};
        function lib(name) {
            var getter = deps['get' + name.charAt(0).toUpperCase() + name.slice(1)];
            var v = getter ? getter() : deps[name];
            if (!v) throw new Error('pdf-render-client-side: missing dependency "' + name + '" - load jspdf and html-to-image');
            return v;
        }

        // Draw el in strips (canvas size limit). Returns {ratio, crop(y0, y1) -> canvas}
        function capture(el, cssW, cssH, o, issues) {
            var toCanvas = lib('toCanvas');
            var ratio = o.pixelRatio === 'auto'
                ? Math.min(o.maxPixelRatio, Math.max(1, o.targetWidth / cssW))
                : Number(o.pixelRatio) || 1;
            ratio = Math.min(ratio, CANVAS_LIMIT / cssW);
            var stripCss = Math.floor(CANVAS_LIMIT / ratio);
            var strips = [];
            var total = Math.ceil(cssH / stripCss);
            var chain = Promise.resolve();
            for (var y = 0; y < cssH; y += stripCss) {
                (function (y0) {
                    var h = Math.min(stripCss, cssH - y0);
                    var opts = {
                        backgroundColor: o.background,
                        pixelRatio: ratio,
                        imagePlaceholder: BLANK,
                        width: Math.ceil(cssW),
                        height: Math.ceil(h),
                        // html-to-image also applies width/height as the element's CSS size; with
                        // content-box sizing that adds the padding (cut off on the right) and limits the
                        // height to one strip. Restore the real size (border-box) - this style is applied last.
                        // margin 0: a centred element (margin: auto) would otherwise be shifted and cut off.
                        style: {
                            margin: '0',
                            boxSizing: 'border-box',
                            width: cssW + 'px',
                            height: cssH + 'px',
                            maxWidth: 'none',
                            transform: y0 ? 'translateY(-' + y0 + 'px)' : 'none',
                            transformOrigin: 'top left'
                        }
                    };
                    chain = chain.then(function () {
                        progress(o, 'draw', strips.length + 1, total);
                        return toCanvas(el, opts).catch(function (err) {
                            if (o.brokenImages === 'error') throw err;
                            // report and carry on: redraw this strip with every picture blanked
                            issues.push('Part ' + (strips.length + 1) + ' was redrawn without its images');
                            var restore = patchBrokenImages(el, true);
                            return toCanvas(el, opts).finally(restore);
                        }).then(function (c) { strips.push({ y: y0, h: h, canvas: c }); });
                    });
                })(y);
            }
            return chain.then(function () {
                return {
                    ratio: ratio,
                    width: Math.round(Math.ceil(cssW) * ratio),
                    crop: function (y0, y1) {
                        var c = document.createElement('canvas');
                        c.width = Math.round(Math.ceil(cssW) * ratio);
                        c.height = Math.max(1, Math.round((y1 - y0) * ratio));
                        var ctx = c.getContext('2d');
                        ctx.fillStyle = o.background;
                        ctx.fillRect(0, 0, c.width, c.height);
                        strips.forEach(function (s) {
                            var a = Math.max(y0, s.y), b = Math.min(y1, s.y + s.h);
                            if (b <= a) return;
                            var sy = Math.round((a - s.y) * ratio);
                            var sh = Math.min(Math.round((b - a) * ratio), s.canvas.height - sy);
                            if (sh <= 0) return;
                            ctx.drawImage(s.canvas, 0, sy, s.canvas.width, sh, 0, Math.round((a - y0) * ratio), s.canvas.width, sh);
                        });
                        return c;
                    }
                };
            });
        }

        // Header / footer outside the root element: drawn on their own
        function captureSeparate(el, o, issues) {
            var w = el.getBoundingClientRect().width, h = el.scrollHeight;
            return capture(el, w, h, o, issues).then(function (shot) {
                return { canvas: shot.crop(0, h), cssW: w, cssH: h };
            });
        }

        /**
         * Lay the element out into pages. Resolves to
         *   { pages: [{header, body, footer, number}], pageMm, margin, ... , issues }
         * where header/body/footer are canvases with their size in mm.
         */
        function layout(element, options) {
            var o = merge(DEFAULTS, options);
            var root = typeof element === 'string' ? document.querySelector(element) : element;
            if (!root || root.nodeType !== 1) return Promise.reject(new Error('pdf-render-client-side: element not found'));
            var issues = [];
            progress(o, 'prepare', 0, 1);

            return imagesSettled(root, o.imageTimeout).then(function () {
                var hideStyle = null;
                if (o.hide) {
                    hideStyle = document.createElement('style');
                    hideStyle.textContent = o.hide.split(',').map(function (s) { return s.trim(); }).filter(Boolean)
                        .map(function (s) { return s + '{display:none !important}'; }).join('\n');
                    document.head.appendChild(hideStyle);
                }
                var restoreImages = o.brokenImages === 'error' ? function () {} : patchBrokenImages(root, false, issues);

                var headerEl = o.header === 'auto' ? (root.tagName === 'TABLE' ? root.tHead : null) : resolveEl(o.header, root);
                var footerEl = o.footer === 'auto' ? (root.tagName === 'TABLE' ? root.tFoot : null) : resolveEl(o.footer, root);
                var cssW = root.getBoundingClientRect().width;
                var cssH = root.scrollHeight;
                var hIn = boxIn(root, headerEl), fIn = boxIn(root, footerEl);
                var bodyTop = hIn ? hIn.bottom : 0;
                var bodyBottom = fIn ? fIn.top : cssH;
                var dir = o.pageNumbers.direction !== 'auto' ? o.pageNumbers.direction
                    : (getComputedStyle(root).direction === 'rtl' ? 'rtl' : 'ltr');

                return capture(root, cssW, cssH, o, issues).then(function (shot) {
                    var parts = [];
                    parts.push(hIn ? Promise.resolve({ canvas: shot.crop(hIn.top, hIn.bottom), cssW: cssW, cssH: hIn.height })
                        : (headerEl ? captureSeparate(headerEl, o, issues) : Promise.resolve(null)));
                    parts.push(fIn ? Promise.resolve({ canvas: shot.crop(fIn.top, fIn.bottom), cssW: cssW, cssH: fIn.height })
                        : (footerEl ? captureSeparate(footerEl, o, issues) : Promise.resolve(null)));
                    return Promise.all(parts).then(function (hf) {
                        var page = pageSize(o), m = margins(o.margin);
                        var contentW = page.w - m.left - m.right;
                        var mmPerPx = contentW / cssW;
                        var head = hf[0] ? { canvas: hf[0].canvas, mm: hf[0].cssH * (contentW / hf[0].cssW) } : null;
                        var foot = hf[1] ? { canvas: hf[1].canvas, mm: hf[1].cssH * (contentW / hf[1].cssW) } : null;
                        var pnH = o.pageNumbers.enabled ? o.pageNumbers.height : 0;

                        // Room for content on a page; first/last-only header/footer give more room elsewhere
                        var room = function (withHead, withFoot) {
                            var r = page.h - m.top - m.bottom - pnH -
                                (withHead && head ? head.mm + o.gap : 0) - (withFoot && foot ? foot.mm + o.gap : 0);
                            return Math.max(r, 40) / mmPerPx;
                        };
                        var points = breakPoints(root, bodyTop, bodyBottom, o);
                        var availPx = room(head && o.repeatHeader, foot && o.repeatFooter);
                        var slices = cutPages(bodyTop, bodyBottom, availPx, points, o);
                        if (!o.repeatHeader || !o.repeatFooter) {
                            // first page keeps the header, last page keeps the footer: recut with exact room
                            slices = [];
                            var start = bodyTop, first = true;
                            while (start < bodyBottom - 2 || first) {
                                var avail = room(o.repeatHeader || first, o.repeatFooter);
                                var s = cutPages(start, bodyBottom, avail, points, o)[0];
                                slices.push(s);
                                start = s[1];
                                first = false;
                                if (start >= bodyBottom - 2) break;
                            }
                            // footer only on the last page: make sure that page leaves room for it
                            if (foot && !o.repeatFooter) {
                                var lastS = slices[slices.length - 1];
                                var lastRoom = room(o.repeatHeader || slices.length === 1, true);
                                if (lastS[1] - lastS[0] > lastRoom) {
                                    slices.splice.apply(slices, [slices.length - 1, 1].concat(cutPages(lastS[0], lastS[1], lastRoom, points, o)));
                                }
                            }
                        }

                        var pages = slices.map(function (s, i) {
                            var last = i === slices.length - 1;
                            return {
                                number: i + 1,
                                header: (head && (o.repeatHeader || i === 0)) ? head : null,
                                footer: (foot && (o.repeatFooter || last)) ? foot : null,
                                body: { canvas: shot.crop(s[0], s[1]), mm: (s[1] - s[0]) * mmPerPx }
                            };
                        });
                        return {
                            options: o, page: page, margin: m, contentW: contentW, pages: pages,
                            pxPerMm: shot.width / contentW, direction: dir, issues: issues
                        };
                    });
                }).finally(function () {
                    restoreImages();
                    if (hideStyle) hideStyle.remove();
                });
            });
        }

        function numberText(o, n, total) {
            return String(o.pageNumbers.template).replace(/\{page\}/g, n).replace(/\{pages\}/g, total);
        }

        /**
         * Render element to a PDF.
         * Resolves to { pdf (jsPDF instance), blob, filename, pages, issues }.
         */
        function toPdf(element, options) {
            return layout(element, options).then(function (L) {
                var o = L.options, m = L.margin, page = L.page, JsPDF = lib('jsPDF');
                var pdf = new JsPDF({
                    orientation: page.w > page.h ? 'landscape' : 'portrait',
                    unit: 'mm', format: [Math.min(page.w, page.h), Math.max(page.w, page.h)], compress: true
                });
                var fmt = o.imageType === 'png' ? 'PNG' : 'JPEG';
                var enc = function (c) { return fmt === 'PNG' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', o.imageQuality); };
                var headData = null, footData = null;
                L.pages.forEach(function (p, i) {
                    progress(o, 'page', i + 1, L.pages.length);
                    if (i > 0) pdf.addPage();
                    var y = m.top;
                    if (p.header) {
                        headData = headData || enc(p.header.canvas);
                        pdf.addImage(headData, fmt, m.left, y, L.contentW, p.header.mm, 'prcs-head', 'FAST');
                        y += p.header.mm + o.gap;
                    }
                    pdf.addImage(enc(p.body.canvas), fmt, m.left, y, L.contentW, p.body.mm, undefined, 'FAST');
                    var bottom = page.h - m.bottom;
                    if (o.pageNumbers.enabled) {
                        var pn = pageNumberCanvas(numberText(o, p.number, L.pages.length), 800,
                            800 * o.pageNumbers.height / L.contentW, o.pageNumbers, L.direction);
                        pdf.addImage(pn.toDataURL('image/png'), 'PNG', m.left, bottom - o.pageNumbers.height, L.contentW, o.pageNumbers.height);
                        bottom -= o.pageNumbers.height;
                    }
                    if (p.footer) {
                        footData = footData || enc(p.footer.canvas);
                        pdf.addImage(footData, fmt, m.left, bottom - p.footer.mm, L.contentW, p.footer.mm, 'prcs-foot', 'FAST');
                    }
                });
                var name = safeName(o.filename);
                pdf.setProperties({ title: o.title || name });
                var blob = pdf.output('blob');
                progress(o, 'done', L.pages.length, L.pages.length);
                return { pdf: pdf, blob: blob, filename: name + '.pdf', pages: L.pages.length, issues: L.issues };
            });
        }

        /**
         * Render element to page images (same pages as the PDF: margins, header, footer, numbers).
         * Resolves to { images: [{blob, url, filename, width, height}], pages, issues }.
         * Call URL.revokeObjectURL(image.url) when done with them.
         */
        function toImages(element, options) {
            return layout(element, options).then(function (L) {
                var o = L.options, m = L.margin, page = L.page;
                var mm = function (v) { return Math.round(v * L.pxPerMm); };
                var name = safeName(o.filename);
                return Promise.all(L.pages.map(function (p, i) {
                    progress(o, 'page', i + 1, L.pages.length);
                    var c = document.createElement('canvas');
                    c.width = mm(page.w);
                    c.height = mm(page.h);
                    var ctx = c.getContext('2d');
                    ctx.fillStyle = o.background;
                    ctx.fillRect(0, 0, c.width, c.height);
                    var y = m.top;
                    if (p.header) { ctx.drawImage(p.header.canvas, mm(m.left), mm(y), mm(L.contentW), mm(p.header.mm)); y += p.header.mm + o.gap; }
                    ctx.drawImage(p.body.canvas, mm(m.left), mm(y), mm(L.contentW), mm(p.body.mm));
                    var bottom = page.h - m.bottom;
                    if (o.pageNumbers.enabled) {
                        ctx.drawImage(pageNumberCanvas(numberText(o, p.number, L.pages.length), mm(L.contentW), mm(o.pageNumbers.height), o.pageNumbers, L.direction),
                            mm(m.left), mm(bottom - o.pageNumbers.height));
                        bottom -= o.pageNumbers.height;
                    }
                    if (p.footer) ctx.drawImage(p.footer.canvas, mm(m.left), mm(bottom - p.footer.mm), mm(L.contentW), mm(p.footer.mm));
                    return new Promise(function (done) { c.toBlob(done, 'image/png'); }).then(function (blob) {
                        return {
                            blob: blob, url: URL.createObjectURL(blob), width: c.width, height: c.height,
                            filename: name + (L.pages.length > 1 ? '-' + (i + 1) : '') + '.png'
                        };
                    });
                })).then(function (images) {
                    progress(o, 'done', images.length, images.length);
                    return { images: images, pages: images.length, issues: L.issues };
                });
            });
        }

        return { toPdf: toPdf, toImages: toImages, layout: layout };
    }

    /** Save a toPdf() result, or every image of a toImages() result, as downloads. */
    function download(result, filename) {
        function save(blob, name) {
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = name;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        }
        if (result && result.blob) return save(result.blob, filename || result.filename);
        if (result && result.images) {
            result.images.forEach(function (img, i) {
                setTimeout(function () { save(img.blob, img.filename); }, i * 400);   // spaced: browsers allow several downloads
            });
        }
    }

    /**
     * Share a toPdf() / toImages() result with the system share sheet (phones, HTTPS).
     * Resolves true when shared, false when sharing files is not supported.
     */
    function share(result, title) {
        var files = result.blob
            ? [new File([result.blob], result.filename, { type: 'application/pdf' })]
            : (result.images || []).map(function (img) { return new File([img.blob], img.filename, { type: 'image/png' }); });
        if (!(navigator.canShare && navigator.canShare({ files: files }))) return Promise.resolve(false);
        return navigator.share({ files: files, title: title || files[0].name }).then(function () { return true; });
    }


    var renderer = createPdfRenderer({
        getJsPDF: function () { return (window.jspdf && window.jspdf.jsPDF) || window.jsPDF; },
        getToCanvas: function () { return window.htmlToImage && window.htmlToImage.toCanvas; }
    });

    return {
        version: '1.0.1',
        DEFAULTS: DEFAULTS,
        toPdf: renderer.toPdf,
        toImages: renderer.toImages,
        layout: renderer.layout,
        download: download,
        share: share,
        downloadPdf: function (el, o) { return renderer.toPdf(el, o).then(function (r) { download(r); return r; }); },
        downloadImages: function (el, o) { return renderer.toImages(el, o).then(function (r) { download(r); return r; }); },
        createPdfRenderer: createPdfRenderer
    };
});
