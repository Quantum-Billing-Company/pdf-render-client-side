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
        sanitize: true,                // fix markup that XML cannot take while drawing (see xmlSafe); the page is restored exactly
        drawTimeout: 90000,            // ms for drawing one strip; 0 = no limit (a picture that never loads must not hang)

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

    // Broken / empty images make the drawing fail: show them as blank space of the same size.
    // Returns a function that puts back the exact attributes (a missing style stays missing).
    function patchBrokenImages(root, all, issues) {
        var undo = [];
        root.querySelectorAll('img').forEach(function (img) {
            var src = img.getAttribute('src');
            if (src === BLANK) return;
            var broken = !src || !src.trim() || img.naturalWidth === 0;
            if (!broken && !all) return;
            if (issues && broken && src && src.trim()) {
                var file = src.split('?')[0].split('/').pop() || src;
                try { file = decodeURIComponent(file); } catch (e) { /* keep as is */ }
                issues.push('Image could not be loaded: ' + file);
            }
            var r = img.getBoundingClientRect();
            undo.push([img, src, img.getAttribute('style'), img.getAttribute('srcset')]);
            img.style.width = r.width + 'px';
            img.style.height = r.height + 'px';
            img.removeAttribute('srcset');
            img.setAttribute('src', BLANK);
        });
        return function () {
            undo.forEach(function (u) {
                try {
                    if (u[1] === null) u[0].removeAttribute('src'); else u[0].setAttribute('src', u[1]);
                    if (u[3] !== null) u[0].setAttribute('srcset', u[3]);
                    if (u[2] === null) u[0].removeAttribute('style'); else u[0].setAttribute('style', u[2]);
                } catch (e) { /* image removed meanwhile */ }
            });
        };
    }

    /*
     * html-to-image draws through XML (SVG foreignObject). HTML accepts things XML does not, and any
     * one of them makes the whole drawing fail with a bare DOM Event ("[object Event]"). Seen in real
     * pages - user-edited templates and text pasted from Word:
     *   - comments containing "--"
     *   - stray attribute names: a non-breaking space inside a tag (<table border="0"  align>),
     *     a quote (<td width=10">), Word attributes with an undeclared prefix (o:spid, v:shape)
     *   - elements with a prefix or an invalid name: <o:p>, <st1:place>, <w:sdt>
     *   - control characters (U+0000-U+001F except tab/newline/CR) or lone surrogates
     * xmlSafe() fixes these on the live page while drawing and returns a function that restores
     * everything exactly (same nodes, same attribute objects, same attribute order).
     */
    var NAME_START = 'A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD';
    var XML_NAME = new RegExp('^[' + NAME_START + '][' + NAME_START + '\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040]*$');
    var BAD_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    var HTML_NS = 'http://www.w3.org/1999/xhtml';

    function warn(msg, e) { if (typeof console !== 'undefined') console.warn('pdf-render-client-side: ' + msg, e); }

    function cleanChars(s) {
        if (!BAD_CHARS.test(s)) return s;
        var out = '';
        for (var i = 0; i < s.length; i++) {
            var c = s.charCodeAt(i);
            if (c >= 0xD800 && c <= 0xDBFF) {   // keep a surrogate only as a full pair
                var d = s.charCodeAt(i + 1);
                if (d >= 0xDC00 && d <= 0xDFFF) { out += s[i] + s[i + 1]; i++; }
                continue;
            }
            if (c >= 0xDC00 && c <= 0xDFFF) continue;
            if ((c < 0x20 && c !== 9 && c !== 10 && c !== 13) || c === 0xFFFE || c === 0xFFFF) { out += ' '; continue; }
            out += s[i];
        }
        return out;
    }

    // Comments are never drawn; "--" inside one is an XML error. Remove them while drawing.
    function removeComments(root) {
        var undo = [];
        try {
            var walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT), list = [], n;
            while ((n = walker.nextNode())) list.push(n);
            list.forEach(function (c) {
                try { undo.push([c, c.parentNode, c.nextSibling]); c.parentNode.removeChild(c); } catch (e) { undo.pop(); }
            });
        } catch (e) { warn('removeComments', e); }
        return function () {
            for (var i = undo.length - 1; i >= 0; i--) {
                try { undo[i][1].insertBefore(undo[i][0], undo[i][2]); } catch (e) { /* node moved meanwhile */ }
            }
        };
    }

    function xmlSafe(root) {
        var undo = [];   // functions, run in reverse order
        try {
            // 1. HTML elements whose names XML cannot take become a <span> with the same display
            var renamed = [];
            root.querySelectorAll('*').forEach(function (el) {
                if (el.namespaceURI !== HTML_NS) return;   // SVG / MathML keep their namespaces
                if (el.localName.indexOf(':') === -1 && XML_NAME.test(el.localName)) return;
                renamed.push(el);
            });
            renamed.reverse().forEach(function (el) {   // innermost first
                try {
                    var rep = document.createElement('span');
                    var display = getComputedStyle(el).display;
                    for (var i = 0; i < el.attributes.length; i++) {
                        var a = el.attributes[i];
                        if (a.name.indexOf(':') === -1 && XML_NAME.test(a.name)) rep.setAttribute(a.name, a.value);
                    }
                    rep.style.display = display;
                    var parent = el.parentNode;
                    while (el.firstChild) rep.appendChild(el.firstChild);
                    parent.replaceChild(rep, el);
                    undo.push(function () {
                        while (rep.firstChild) el.appendChild(rep.firstChild);
                        if (rep.parentNode) rep.parentNode.replaceChild(el, rep);
                    });
                } catch (e) { warn('xmlSafe element', e); }
            });

            // 2. Attributes: invalid names removed (restored in their original order), bad characters in values blanked
            root.querySelectorAll('*').forEach(function (el) {
                var list = Array.prototype.slice.call(el.attributes);
                var removedAny = false;
                list.forEach(function (a) {
                    try {
                        if (a.namespaceURI === null && (a.name.indexOf(':') !== -1 || !XML_NAME.test(a.name))) {
                            el.removeAttributeNode(a);
                            removedAny = true;
                            return;
                        }
                        var v = cleanChars(a.value);
                        if (v !== a.value) {
                            var old = a.value;
                            a.value = v;
                            undo.push(function () { a.value = old; });
                        }
                    } catch (e) { warn('xmlSafe attribute', e); }
                });
                if (removedAny) {
                    undo.push(function () {
                        Array.prototype.slice.call(el.attributes).forEach(function (a) { el.removeAttributeNode(a); });
                        list.forEach(function (a) { try { el.setAttributeNode(a); } catch (e) { /* ignore */ } });
                    });
                }
            });

            // 3. Text: control characters become spaces, lone surrogates are dropped
            var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;
            while ((n = walker.nextNode())) {
                var t = cleanChars(n.data);
                if (t !== n.data) {
                    (function (node, old, fixed) {
                        node.data = fixed;
                        undo.push(function () { node.data = old; });
                    })(n, n.data, t);
                }
            }
        } catch (e) { warn('xmlSafe', e); }
        return function () {
            for (var i = undo.length - 1; i >= 0; i--) {
                try { undo[i](); } catch (e) { /* node moved meanwhile */ }
            }
        };
    }

    /**
     * Why an element cannot be drawn: parses the same XML the drawing uses.
     * Returns '' when it is valid, otherwise the parser message with the text around the error.
     */
    function xmlProblem(el) {
        try {
            var head = '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject>';
            var x = head + new XMLSerializer().serializeToString(el);
            var d = new DOMParser().parseFromString(x + '</foreignObject></svg>', 'image/svg+xml');
            var pe = d.getElementsByTagName('parsererror')[0];
            if (!pe) return '';
            var msg = (pe.textContent || '').replace(/\s+/g, ' ').trim();
            var m = /line (\d+) at column (\d+)/.exec(msg);
            if (m) {
                var line = x.split('\n')[+m[1] - 1] || '';
                msg += ' :: ' + line.substr(Math.max(0, +m[2] - 60), 120).trim();
            }
            return msg.slice(0, 400);
        } catch (e) { return ''; }
    }

    // html-to-image rejects with a DOM Event when its picture cannot load: always hand back an Error
    function asError(err, el) {
        if (err instanceof Error) return err;
        var why = el ? xmlProblem(el) : '';
        var e = new Error('pdf-render-client-side: drawing failed' +
            (why ? ' (invalid XML: ' + why + ')' : (err && err.type ? ' (' + err.type + ' event)' : '')));
        e.cause = err;
        return e;
    }

    function withTimeout(p, ms, what) {
        if (!ms) return p;
        return new Promise(function (resolve, reject) {
            var t = setTimeout(function () { reject(new Error('pdf-render-client-side: ' + what + ' timed out after ' + Math.round(ms / 1000) + 's')); }, ms);
            p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
        });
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
                        return withTimeout(toCanvas(el, opts), o.drawTimeout, 'drawing').catch(function (err) {
                            if (o.brokenImages === 'error') throw asError(err, el);
                            // report and carry on: redraw this strip with every picture blanked
                            issues.push('Part ' + (strips.length + 1) + ' was redrawn without its images');
                            warn('strip retry', asError(err, el));
                            var restore = patchBrokenImages(el, true);
                            return withTimeout(toCanvas(el, opts), o.drawTimeout, 'drawing').then(function (c) {
                                restore();
                                return c;
                            }, function (err2) {
                                var e = asError(err2, el);   // diagnose while the pictures are still blanked
                                restore();
                                throw e;
                            });
                        }).then(function (c) {
                            if (!c || !c.width || !c.height) throw new Error('pdf-render-client-side: drawing returned an empty picture');
                            strips.push({ y: y0, h: h, canvas: c });
                        });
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
        // One render at a time per renderer: each one changes the page briefly and puts it back,
        // so two at once (e.g. PDF and images requested together) must not overlap
        var queue = Promise.resolve();
        function layout(element, options) {
            var run = queue.then(function () { return layoutNow(element, options); });
            queue = run.catch(function () { /* the next job runs anyway */ });
            return run;
        }

        function layoutNow(element, options) {
            var o = merge(DEFAULTS, options);
            var root = typeof element === 'string' ? document.querySelector(element) : element;
            if (!root || root.nodeType !== 1) return Promise.reject(new Error('pdf-render-client-side: element not found'));
            var issues = [];
            progress(o, 'prepare', 0, 1);

            return imagesSettled(root, o.imageTimeout).then(function () {
                var hideStyle = null;
                var restores = [];   // run in reverse order, each on its own, exactly once
                var cleaned = false;
                var cleanup = function () {
                    if (cleaned) return;
                    cleaned = true;
                    for (var i = restores.length - 1; i >= 0; i--) {
                        try { restores[i](); } catch (e) { warn('restore', e); }
                    }
                    try { if (hideStyle) hideStyle.remove(); } catch (e) { /* already gone */ }
                };
                var headerEl, footerEl, cssW, cssH, hIn, fIn, bodyTop, bodyBottom, dir;
                try {
                    if (o.hide) {
                        hideStyle = document.createElement('style');
                        hideStyle.textContent = o.hide.split(',').map(function (s) { return s.trim(); }).filter(Boolean)
                            .map(function (s) { return s + '{display:none !important}'; }).join('\n');
                        document.head.appendChild(hideStyle);
                    }
                    headerEl = o.header === 'auto' ? (root.tagName === 'TABLE' ? root.tHead : null) : resolveEl(o.header, root);
                    footerEl = o.footer === 'auto' ? (root.tagName === 'TABLE' ? root.tFoot : null) : resolveEl(o.footer, root);
                    // everything that is drawn: the root, plus a header/footer that lives outside it
                    var drawn = [root];
                    [headerEl, footerEl].forEach(function (x) { if (x && !root.contains(x)) drawn.push(x); });
                    drawn.forEach(function (x) {
                        if (o.brokenImages !== 'error') restores.push(patchBrokenImages(x, false, issues));
                        if (o.sanitize) { restores.push(removeComments(x)); restores.push(xmlSafe(x)); }
                    });
                    cssW = root.getBoundingClientRect().width;
                    cssH = root.scrollHeight;
                    if (!(cssW >= 1) || !(cssH >= 1)) throw new Error('pdf-render-client-side: the element has no size (hidden?)');
                    hIn = boxIn(root, headerEl); fIn = boxIn(root, footerEl);
                    bodyTop = hIn ? hIn.bottom : 0;
                    bodyBottom = fIn ? fIn.top : cssH;
                    dir = o.pageNumbers.direction !== 'auto' ? o.pageNumbers.direction
                        : (getComputedStyle(root).direction === 'rtl' ? 'rtl' : 'ltr');
                } catch (e) {
                    cleanup();
                    return Promise.reject(e);
                }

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
                }).finally(cleanup);
            }).catch(function (err) {
                throw asError(err);   // callers always get an Error with a readable message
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
        xmlProblem: xmlProblem,
        downloadPdf: function (el, o) { return renderer.toPdf(el, o).then(function (r) { download(r); return r; }); },
        downloadImages: function (el, o) { return renderer.toImages(el, o).then(function (r) { download(r); return r; }); },
        createPdfRenderer: createPdfRenderer
    };
});
