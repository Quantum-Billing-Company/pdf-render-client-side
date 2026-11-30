// Builds dist/pdf-render-client-side.js: a plain <script> build of src/core.js.
// No dependencies: it wraps the core in a UMD wrapper and looks up jsPDF / html-to-image
// from the page globals (window.jspdf.jsPDF, window.htmlToImage.toCanvas) at call time.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
let core = readFileSync(join(root, 'src/core.js'), 'utf8');

// drop the ES module export line
core = core.replace(/^export \{[^}]*\};?\s*$/m, '');

const out = `/*! pdf-render-client-side v${pkg.version} | MIT License */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) define([], factory);
    else if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PdfRender = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
${core.split('\n').map((l) => (l ? '    ' + l : l)).join('\n')}
    var renderer = createPdfRenderer({
        getJsPDF: function () { return (window.jspdf && window.jspdf.jsPDF) || window.jsPDF; },
        getToCanvas: function () { return window.htmlToImage && window.htmlToImage.toCanvas; }
    });

    return {
        version: '${pkg.version}',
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
`;

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/pdf-render-client-side.js'), out);
console.log('built dist/pdf-render-client-side.js (' + out.length + ' bytes)');

// GitHub Pages site (docs/): its own copy of the build and of the HTML examples,
// because Pages serves only the docs folder
mkdirSync(join(root, 'docs/assets'), { recursive: true });
mkdirSync(join(root, 'docs/examples'), { recursive: true });
writeFileSync(join(root, 'docs/assets/pdf-render-client-side.js'), out);
for (const f of readdirSync(join(root, 'examples/html')).filter((n) => n.endsWith('.html'))) {
  const html = readFileSync(join(root, 'examples/html', f), 'utf8')
    .replace(/\.\.\/\.\.\/dist\/pdf-render-client-side\.js/g, '../assets/pdf-render-client-side.js');
  writeFileSync(join(root, 'docs/examples', f), html);
}
writeFileSync(join(root, 'docs/.nojekyll'), '');
console.log('updated docs/assets and docs/examples');
