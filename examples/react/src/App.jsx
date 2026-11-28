import React, { useRef, useState } from 'react';
import { usePdfRender, PdfExportButton } from 'pdf-render-client-side/react';

const items = Array.from({ length: 45 }, (_, i) => {
  const qty = (i % 4) + 1;
  const price = 120 + ((i * 53) % 700);
  return { id: i + 1, name: ['خدمة صيانة', 'توريد مواد', 'أعمال كهرباء', 'استشارة'][i % 4] + ' — بند ' + (i + 1), qty, price };
});
const total = items.reduce((s, it) => s + it.qty * it.price, 0);

// Shared options for both exports
const options = {
  filename: 'invoice-1024',
  margin: { top: 12, right: 10, bottom: 12, left: 10 },
  pageNumbers: { template: 'صفحة {page} من {pages}' },
};

export default function App() {
  const ref = useRef(null);
  const [note, setNote] = useState('');
  // Hook: full control (custom buttons, share, progress state)
  const { exportPdf, exportImages, busy, issues } = usePdfRender(ref, options);

  return (
    <div className="page">
      <div className="toolbar">
        <button onClick={() => exportPdf().then((r) => setNote(r.pages + ' صفحة'))} disabled={busy}>
          {busy ? 'جاري التجهيز…' : 'تنزيل PDF'}
        </button>
        <button className="alt" onClick={() => exportImages()} disabled={busy}>تنزيل كصور</button>
        <button className="alt" onClick={() => exportPdf({ action: 'share' })} disabled={busy}>مشاركة</button>

        {/* Ready-made button: landscape A5 PDF with different options */}
        <PdfExportButton
          className="alt"
          targetRef={ref}
          options={{ ...options, format: 'a5', orientation: 'landscape', filename: 'invoice-a5' }}
          busyLabel="…"
          onDone={(r) => setNote('A5: ' + r.pages + ' صفحة')}
        >
          PDF بحجم A5
        </PdfExportButton>
        <span className="note">{note}{issues.length ? ' — ' + issues.join('، ') : ''}</span>
      </div>

      {/* The exported element: a <table>, so THEAD / TFOOT repeat on every page */}
      <table ref={ref} className="doc">
        <thead>
          <tr><td>
            <div className="letterhead">
              <div><h1>شركة المثال</h1><small>الرقم الضريبي 300000000000003</small></div>
              <div className="logo">م</div>
            </div>
          </td></tr>
        </thead>
        <tbody>
          <tr><td>
            <p><b>فاتورة رقم:</b> 1024 — <b>العميل:</b> مؤسسة الأفق</p>
            <table className="items">
              <thead><tr><th>#</th><th>البيان</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.id}</td><td>{it.name}</td>
                    <td className="num">{it.qty}</td><td className="num">{it.price.toFixed(2)}</td>
                    <td className="num">{(it.qty * it.price).toFixed(2)}</td>
                  </tr>
                ))}
                <tr className="sum"><td colSpan={4}>الإجمالي</td><td className="num">{total.toFixed(2)}</td></tr>
              </tbody>
            </table>
            {/* class "no-pdf" (default `hide` option): visible on screen, not in the PDF */}
            <p className="no-pdf">هذه الملاحظة تظهر على الشاشة فقط ولا تظهر في ملف PDF.</p>
          </td></tr>
        </tbody>
        <tfoot>
          <tr><td><div className="footer">الرياض — هاتف 0110000000 — example.com</div></td></tr>
        </tfoot>
      </table>
    </div>
  );
}
