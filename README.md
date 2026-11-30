# pdf-render-client-side

[![npm](https://img.shields.io/npm/v/pdf-render-client-side)](https://www.npmjs.com/package/pdf-render-client-side)
[![CI](https://github.com/Quantum-Billing-Company/pdf-render-client-side/actions/workflows/ci.yml/badge.svg)](https://github.com/Quantum-Billing-Company/pdf-render-client-side/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/pdf-render-client-side)](LICENSE)
[![bundle size](https://img.shields.io/badge/size-~29%20KB-1f4e5f)](https://www.npmjs.com/package/pdf-render-client-side)

**[Live demo and documentation](https://quantum-billing-company.github.io/pdf-render-client-side/)** · [npm](https://www.npmjs.com/package/pdf-render-client-side) · [GitHub](https://github.com/Quantum-Billing-Company/pdf-render-client-side) · [Report an issue](https://github.com/Quantum-Billing-Company/pdf-render-client-side/issues)

Turn any part of a web page into a **paginated PDF** (or page **images**) right in the browser.

- **Header and footer on every page.** A table's `THEAD` / `TFOOT` are used automatically, or point to any element.
- **Page numbers** in any text and language, e.g. `Page 2 of 9` or `صفحة 2 من 9`.
- **Clean page breaks.** Pages end between table rows, paragraphs or list items. Cards are never cut, and headings stay with what follows.
- **Full Arabic and RTL support.** The browser draws the text, so Arabic letters join correctly and right-to-left layout is exact.
- **PDF or PNG images** with the same pages, plus share-sheet support on phones.
- **Very long documents** stay sharp: the page is drawn in strips, getting around the browser's 16,384 px canvas limit.
- **Keeps going when something breaks.** A missing logo becomes blank space and is reported in `issues`, instead of failing the whole file. Messy markup from user-edited templates or text pasted from Word (stray attribute names, `<o:p>`, control characters, comments with `--`) is fixed while drawing, and the page is put back exactly.
- **Plain HTML** (one script tag) and **React** (a hook and a ready-made button). About 29 KB, MIT licensed, and nothing runs on a server.

> يدعم اللغة العربية بالكامل: الحروف متصلة، والاتجاه من اليمين إلى اليسار، وأرقام الصفحات بالعربية، والترويسة والتذييل في كل صفحة. مناسب للفواتير والعقود والسندات والتقارير.

**Try it:** the [live demo](https://quantum-billing-company.github.io/pdf-render-client-side/#demo) exports an Arabic invoice to PDF and images in your browser. You can also try the [Arabic invoice example](https://quantum-billing-company.github.io/pdf-render-client-side/examples/arabic-invoice.html) and the [options playground](https://quantum-billing-company.github.io/pdf-render-client-side/examples/options-playground.html).

---

## Contents

- [Install](#install)
- [Quick start: plain HTML](#quick-start-plain-html)
- [Quick start: ES modules](#quick-start-es-modules)
- [React](#react)
- [Options and defaults](#options-and-defaults)
- [Results](#results)
- [API](#api)
- [Arabic and RTL](#arabic-and-rtl)
- [Header and footer](#header-and-footer)
- [Page breaks](#page-breaks)
- [Examples](#examples)
- [How it works](#how-it-works)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)
- [Browser support](#browser-support)
- [Publishing the docs (GitHub Pages)](#publishing-the-docs-github-pages)
- [Publishing to npm](#publishing-to-npm)
- [Development](#development)
- [License](#license)

---

## Install

```bash
npm install pdf-render-client-side jspdf html-to-image
```

[jsPDF](https://github.com/parallax/jsPDF) and [html-to-image](https://github.com/bubkoo/html-to-image) are peer dependencies. Both are MIT licensed.

Without a bundler, add three script tags:

```html
<script src="https://unpkg.com/jspdf@2.5.1/dist/jspdf.umd.min.js"></script>
<script src="https://unpkg.com/html-to-image@1.11.11/dist/html-to-image.js"></script>
<script src="https://unpkg.com/pdf-render-client-side@1.0.1/dist/pdf-render-client-side.js"></script>   <!-- adds window.PdfRender -->
```

The script order does not matter, because the libraries are looked up when you call the function.

## Quick start: plain HTML

```html
<table id="invoice">
  <thead><tr><td>…letterhead (repeated on every page)…</td></tr></thead>
  <tbody><tr><td>…content…</td></tr></tbody>
  <tfoot><tr><td>…footer (repeated on every page)…</td></tr></tfoot>
</table>

<button onclick="PdfRender.downloadPdf('#invoice', { filename: 'invoice' })">PDF</button>
<button onclick="PdfRender.downloadImages('#invoice', { filename: 'invoice' })">Images</button>
```

With options:

```js
PdfRender.downloadPdf('#invoice', {
  filename: 'invoice-2026-0457',
  format: 'a4',
  orientation: 'portrait',
  margin: 10,                                         // mm, or { top, right, bottom, left }
  pageNumbers: { template: 'صفحة {page} من {pages}' }
}).then(function (result) {
  console.log(result.pages + ' pages', result.issues);
});
```

To render first and then decide what to do with the file:

```js
PdfRender.toPdf('#invoice').then(function (result) {
  // result.blob, result.pdf (jsPDF), result.pages, result.issues
  return PdfRender.share(result).then(function (shared) {
    if (!shared) PdfRender.download(result);          // desktop: download instead
  });
});
```

## Quick start: ES modules

```js
import { toPdf, toImages, downloadPdf, downloadImages, download, share } from 'pdf-render-client-side';

const result = await toPdf('#report', {
  header: '#report-header',      // any element, inside or outside #report
  footer: '#report-footer',
  orientation: 'landscape',
  pageNumbers: { template: 'Page {page} of {pages}', align: 'right' },
});

// upload instead of downloading
const form = new FormData();
form.append('file', result.blob, result.filename);
await fetch('/api/upload', { method: 'POST', body: form });
```

## React

```jsx
import { useRef } from 'react';
import { usePdfRender, PdfExportButton } from 'pdf-render-client-side/react';

export default function Invoice() {
  const ref = useRef(null);
  const { exportPdf, exportImages, busy, error, issues } = usePdfRender(ref, {
    filename: 'invoice',
    pageNumbers: { template: 'صفحة {page} من {pages}' },
  });

  return (
    <>
      <button onClick={() => exportPdf()} disabled={busy}>Download PDF</button>
      <button onClick={() => exportPdf({ action: 'share' })}>Share</button>
      <button onClick={() => exportImages()}>Download images</button>

      {/* ready-made button, with its own options */}
      <PdfExportButton targetRef={ref} options={{ format: 'a5', orientation: 'landscape' }} busyLabel="…">
        A5 PDF
      </PdfExportButton>

      <table ref={ref}>
        <thead>…</thead>
        <tbody>…</tbody>
        <tfoot>…</tfoot>
      </table>
    </>
  );
}
```

`usePdfRender(ref, options)` returns:

| | |
|---|---|
| `exportPdf(call?)` | Renders a PDF. `call` can override options, plus `action`: `'download'` (default), `'share'` (share sheet, falling back to download), or `'none'`. Resolves to the [result](#results). |
| `exportImages(call?)` | Same, for page images. |
| `busy` | `true` while rendering. |
| `error` | The last error, or `null`. |
| `issues` | Problems from the last render that did not stop it. |

`<PdfExportButton>` props: `targetRef`, `options`, `mode` (`'pdf'` \| `'images'`), `action` (`'download'` \| `'share'`), `busyLabel`, `onDone(result)` and `onError(error)`. Any other `<button>` props are passed through.

The React file is plain JavaScript (no JSX), so it works without extra build setup. It is client-only: in Next.js, use it in a `'use client'` component.

## Options and defaults

Every option is optional. Lengths are in **millimetres**. The defaults are exported as `DEFAULTS` (or `PdfRender.DEFAULTS`).

| Option | Default | Description |
|---|---|---|
| `filename` | `'document'` | File name without extension. |
| `title` | `''` | PDF metadata title. When empty, the file name is used. |
| `format` | `'a4'` | `'a3'`, `'a4'`, `'a5'`, `'letter'`, `'legal'`, or `[widthMm, heightMm]`. |
| `orientation` | `'portrait'` | `'portrait'` or `'landscape'`. |
| `margin` | `10` | White margin around each page. A number, or `{ top, right, bottom, left }`. |
| `gap` | `3` | Space between the header, content and footer. |
| `header` | `'auto'` | `'auto'` uses the `THEAD` when the element is a `<table>`. Otherwise an element or CSS selector (inside or outside the exported element), or `null`. |
| `footer` | `'auto'` | `'auto'` uses the `TFOOT` when the element is a `<table>`. Otherwise an element, CSS selector, or `null`. |
| `repeatHeader` | `true` | Header on every page. `false` puts it on the first page only. |
| `repeatFooter` | `true` | Footer on every page. `false` puts it on the last page only. |
| `pageNumbers` | *(see below)* | Page number settings, or `false` to turn them off. |
| `pageNumbers.enabled` | `true` | Show page numbers. |
| `pageNumbers.template` | `'Page {page} of {pages}'` | Any text containing `{page}` and `{pages}`, e.g. `'صفحة {page} من {pages}'`. |
| `pageNumbers.height` | `6` | Height of the page-number band. |
| `pageNumbers.fontFamily` | `'Tahoma, Arial, sans-serif'` | Font used for the numbers. |
| `pageNumbers.fontSize` | `0.55` | Font size, as a fraction of the band height. |
| `pageNumbers.color` | `'#5f6b77'` | Text colour. |
| `pageNumbers.align` | `'center'` | `'left'`, `'center'` or `'right'`. |
| `pageNumbers.direction` | `'auto'` | `'auto'` takes the direction from the element's CSS `direction`. Can also be `'rtl'` or `'ltr'`. |
| `pixelRatio` | `'auto'` | Sharpness. `'auto'` uses `targetWidth / element width`, kept between 1 and `maxPixelRatio`. |
| `targetWidth` | `1600` | Pixel width aimed for when `pixelRatio` is `'auto'`. |
| `maxPixelRatio` | `2` | Upper limit for the automatic pixel ratio. |
| `imageType` | `'jpeg'` | How pages are stored in the PDF: `'jpeg'` (smaller files) or `'png'` (lossless). |
| `imageQuality` | `0.85` | JPEG quality, from 0 to 1. |
| `background` | `'#ffffff'` | Page background colour. |
| `breakAt` | `'tr, li, p, .pdf-break-point'` | Elements whose bottom edge may end a page. Headings are deliberately left out, so they stay with what follows. |
| `avoidBreakInside` | `'.pdf-avoid-break, .card, figure'` | The page is never cut inside these. |
| `minPageFill` | `0.5` | A page is filled at least this much (0–1) before it is cut at a break point. |
| `hide` | `'.no-pdf'` | Hidden while drawing, e.g. buttons and notes. |
| `brokenImages` | `'blank'` | `'blank'` draws broken or empty images as blank space and lists them in `issues`. `'error'` fails instead. |
| `imageTimeout` | `3000` | Milliseconds to wait for images that are still loading. |
| `sanitize` | `true` | Fixes markup that XML cannot take while drawing, then restores the page exactly. See [Troubleshooting](#troubleshooting). |
| `drawTimeout` | `90000` | Milliseconds allowed for drawing one strip; `0` means no limit. A picture that never loads cannot hang the export. |
| `onProgress` | `null` | Callback receiving `({ stage, current, total })`. Stages are `'prepare'`, `'draw'`, `'page'` and `'done'`. |

**CSS classes** you can use in your page:

| Class | Effect |
|---|---|
| `.no-pdf` | Visible on screen, hidden in the PDF and images. |
| `.pdf-avoid-break` | Kept on one page, never split. |
| `.pdf-break-point` | A page may end after this element. |

## Results

`toPdf()` resolves to:

```js
{
  pdf,        // jsPDF instance: add pages, set metadata, or call pdf.save()
  blob,       // the PDF as a Blob, ready to upload or attach
  filename,   // e.g. 'invoice.pdf'
  pages,      // number of pages
  issues      // string[]: problems that did not stop the render
}
```

`toImages()` resolves to:

```js
{
  images: [{ blob, url, filename, width, height }],   // url is an object URL: revoke it when done
  pages,
  issues
}
```

## API

| Function | Description |
|---|---|
| `toPdf(element, options?)` | Renders to a PDF and resolves to the result. `element` is an Element or a CSS selector. |
| `toImages(element, options?)` | Renders to PNG page images (the same pages as the PDF). |
| `downloadPdf(element, options?)` | `toPdf` followed by a download. |
| `downloadImages(element, options?)` | `toImages` followed by a download of every image. |
| `download(result, filename?)` | Downloads a PDF result, or every image of an images result. |
| `share(result, title?)` | Opens the system share sheet with the file(s). Resolves `false` when file sharing is not supported. |
| `layout(element, options?)` | Low level: the page layout as canvases, for custom output. |
| `createPdfRenderer({ jsPDF, toCanvas })` | Builds a renderer with your own copies of the two libraries. |
| `DEFAULTS` | The default options. |

## Arabic and RTL

The library was built for Arabic invoices, contracts and reports.

- **The browser draws the text.** Arabic letters join correctly, diacritics and ligatures are kept, and mixed Arabic, English and numbers keep their order. There are no PDF fonts to set up, so it works where text-based PDF generators usually fail.
- **Page numbers** are drawn by the browser too, so `'صفحة {page} من {pages}'` works. Their direction follows the element's CSS `direction` (`dir="rtl"`), or you can set `pageNumbers.direction`.
- **Web fonts** such as Cairo, Tajawal or Noto Naskh Arabic are embedded. For Google Fonts, add `crossorigin="anonymous"` to the `<link>` tag so the stylesheet can be read:

```html
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;700&display=swap"
      rel="stylesheet" crossorigin="anonymous">
```

- Call it after the fonts have loaded. If you render right on page load, wait first with `await document.fonts.ready`.

## Header and footer

| Situation | What to do |
|---|---|
| The element is a `<table>` with `THEAD` / `TFOOT` | Nothing. `header: 'auto'` and `footer: 'auto'` pick them up. |
| Header or footer are other elements | `header: '#my-header', footer: '#my-footer'`. They can be inside or outside the exported element. |
| No header or footer | `header: null, footer: null`. |
| Letterhead on the first page only | `repeatHeader: false` |
| Totals or signatures on the last page only | `repeatFooter: false` |

The space each page leaves for content is calculated from the real header and footer heights, so content never overlaps them.

## Page breaks

A page ends at the last allowed break point that fits. These are the bottoms of `breakAt` elements (table rows, list items, paragraphs) and of `avoidBreakInside` boxes. Elements inside an `avoidBreakInside` box are never used as break points, so cards stay whole. If nothing fits (one very tall element, for example), the page is cut at the full height. Use `minPageFill` to control how empty a page may be left in order to keep something together.

## Examples

| Example | Shows |
|---|---|
| [`examples/html/arabic-invoice.html`](examples/html/arabic-invoice.html) | An RTL invoice table with the letterhead and footer on every page, the Cairo web font, Arabic page numbers, a missing image reported in `issues`, and PDF, images and share buttons. |
| [`examples/html/options-playground.html`](examples/html/options-playground.html) | An English report with a separate header and footer, cards that never split, and live controls for format, orientation, margin, page numbers, header and footer repetition, and image type. |
| [`examples/react`](examples/react) | A Vite and React app using the hook, the ready-made button and the share action. Run `npm install && npm run dev` inside it. |

The HTML examples open straight from the file system. They also run online: [Arabic invoice](https://quantum-billing-company.github.io/pdf-render-client-side/examples/arabic-invoice.html) and [options playground](https://quantum-billing-company.github.io/pdf-render-client-side/examples/options-playground.html).

## How it works

1. Waits for images that are still loading. Broken or empty images are swapped for blank space of the same size and recorded in `issues`.
2. Hides `.no-pdf` elements and, with `sanitize`, temporarily fixes markup that XML cannot take (see [Troubleshooting](#troubleshooting)). Then it measures the element, its header, its footer and every allowed break point.
3. Draws the element with html-to-image, in strips of at most 16,000 px so long documents stay sharp. The browser's own rendering is used, so CSS, web fonts and Arabic shaping come out exactly as on screen.
4. Cuts the content into pages that fit between the header and footer, at the break points.
5. Builds each page (margin, header, content slice, footer, page number) into a jsPDF page or a PNG.
6. Puts the page back exactly as it was, even when something failed. Renders from the same renderer run one at a time, so two exports started together never overlap.

## Troubleshooting

html-to-image draws the page through XML (SVG `foreignObject`). HTML accepts things XML does not, and any one of them used to make the whole drawing fail with a bare `[object Event]`. Found in real pages, mostly user-edited templates and text pasted from Word:

| In the page | Example |
|---|---|
| Comment containing `--` | `<!-- ------ scripts ------ -->` |
| Non-breaking space or stray character inside a tag (read as an attribute named " ") | `<table border="0"&nbsp; align="center">` typed in an editor |
| Stray quote | `<td width=10">` |
| Word attributes and elements with a prefix | `o:spid="…"`, `<o:p></o:p>`, `<st1:place>`, `<v:shape>` |
| Control characters or a broken emoji in text or attribute values | U+000B, U+0001, a lone surrogate |

With `sanitize: true` (the default) these are fixed on the live page while drawing and restored afterwards: the same nodes, attribute objects and attribute order. Nothing visible changes.

When a render still fails, the error is an `Error` whose message includes the XML parser's explanation and the text around it. To check an element yourself:

```js
import { xmlProblem } from 'pdf-render-client-side';   // browser build: PdfRender.xmlProblem
console.log(xmlProblem(document.querySelector('#invoice')) || 'valid');
```

Other errors you may see: `the element has no size (hidden?)` when the element is `display: none`, and `drawing timed out after 90s` (see `drawTimeout`).

## Limitations

- **Pages are pictures.** The PDF contains images of the page, so the text is not selectable or searchable. Some viewers, such as recent Chrome and Edge, run OCR on their own. For text-based PDFs, use a server-side renderer.
- **Images from other sites** need CORS headers (`Access-Control-Allow-Origin`) or a same-origin copy, like any canvas drawing. Otherwise they are drawn blank and listed in `issues`.
- **Sharing files** with `share()` needs HTTPS and a browser that supports sharing files, which most phones do. On plain `http://` pages, browsers may warn about downloads; opening the PDF in a new tab (see the examples) avoids that.
- **File size and speed.** Expect roughly 250–350 KB per A4 page with JPEG at the default quality. A 250-row table takes about 4 seconds on a desktop. Lower `imageQuality` or `targetWidth` for smaller files.
- **Content must be in the page** (it can be scrolled out of view, but not `display: none`). To export something you don't show, render it off-screen (for example `position: absolute; left: -10000px`).

## Browser support

Current Chrome, Edge, Firefox and Safari, on desktop and mobile. It needs `Promise`, `canvas.toBlob` and SVG `foreignObject`, which all current browsers have.

## Publishing the docs (GitHub Pages)

The `docs/` folder is a complete static site with the live demo, documentation and examples.

1. Push the repository to GitHub.
2. Go to **Settings → Pages**, choose **Deploy from a branch**, select your branch, then the **`/docs`** folder, and save.
3. The site appears at `https://<user>.github.io/<repo>/`. This project's site is https://quantum-billing-company.github.io/pdf-render-client-side/.

`npm run build` refreshes `docs/assets/pdf-render-client-side.js` and `docs/examples/` from the sources.

## Publishing to npm

Releases are published by GitHub Actions (`.github/workflows/publish.yml`) when a GitHub **release** is published. Authorization uses npm **trusted publishing**, so no npm token is stored in GitHub.

**One-time setup:**

1. **First publish** (the package must exist on npm before trusted publishing can be configured). Pick one:
   - From your computer: `npm login`, then `npm publish --access public` in this folder.
   - Or from GitHub: create a short-lived granular access token on npmjs.com (**Access Tokens → Generate New Token → Granular**, *Read and write* for all packages, short expiry). Add it to the GitHub repository as the secret **`NPM_TOKEN`** (**Settings → Secrets and variables → Actions**), then publish a release as described below.
2. **Trust this repository** on npmjs.com: open the package, then **Settings → Trusted publishing → GitHub Actions**, and fill in:
   - Organization or user: your GitHub account or organization
   - Repository: this repository's name
   - Workflow filename: `publish.yml`
   - Environment: leave empty
3. **Lock it down** (recommended): in the same settings, set **Publishing access** to *Require two-factor authentication and disallow tokens*. Then delete the `NPM_TOKEN` secret and the npm token, if you created them.

**Each release:**

```bash
npm version patch        # or minor / major: updates package.json and creates the tag
npm run build            # refresh dist/ and docs/ (the version is in the build header)
git commit -am "Build v$(node -p "require('./package.json').version")"
git push --follow-tags
```

Then on GitHub, go to **Releases → Draft a new release**, choose the new tag (e.g. `v1.0.1`) and click **Publish release**. The workflow checks that the tag matches `package.json` and that the committed build is up to date, then publishes with a [provenance](https://docs.npmjs.com/generating-provenance-statements) badge.

To test without publishing, go to **Actions → Publish to npm → Run workflow**, keeping *Dry run* ticked.

## Development

```bash
npm run build      # builds dist/pdf-render-client-side.js and refreshes docs/
```

| Path | Contents |
|---|---|
| `src/core.js` | The library, with no dependencies (the two libraries are passed in). |
| `src/index.js` | ES module entry, wiring in `jspdf` and `html-to-image`. |
| `src/react.js` | React hook and button. |
| `dist/pdf-render-client-side.js` | Browser build (UMD, `window.PdfRender`), generated from `src/core.js`. |
| `types/` | TypeScript definitions. |
| `docs/` | GitHub Pages site. |
| `examples/` | HTML and React examples. |

## License

[MIT](LICENSE) © 2026 Quantum Billing LLC. jsPDF and html-to-image are also MIT licensed.
