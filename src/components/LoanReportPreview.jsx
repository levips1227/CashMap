import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createLoanReportPdf } from '../loanReportPdf';

async function loadRenderer() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

export default function LoanReportPreview({ report, children }) {
  const [source] = useState(report);
  const [pdf, setPdf] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const canvas = useRef(null);
  const viewport = useRef(null);
  const paper = useRef(null);
  const [size, setSize] = useState({ width: 816, height: 0, fit: 1 });
  const [zoom, setZoom] = useState(1);
  const anchor = useRef(null);
  const scale = size.fit * zoom;
  const maxZoom = 3 / size.fit;

  // Render the same Letter document as Download PDF, including page breaks and margins.
  useEffect(() => {
    let cancelled = false;
    let task;
    async function open() {
      const pdfjs = await loadRenderer();
      if (cancelled) return;
      const data = createLoanReportPdf(source).output('arraybuffer');
      task = pdfjs.getDocument({ data, useSystemFonts: true, isEvalSupported: false });
      const document = await task.promise;
      if (!cancelled) setPdf(document);
    }
    open().catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; task?.destroy(); };
  }, [source]);

  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    let task;
    async function render() {
      const sheet = await pdf.getPage(page);
      if (cancelled) return;
      const view = sheet.getViewport({ scale: 8 / 3 });
      const element = canvas.current;
      element.width = Math.round(view.width);
      element.height = Math.round(view.height);
      task = sheet.render({ canvasContext: element.getContext('2d'), viewport: view });
      await task.promise;
      if (!cancelled) setReady(true);
    }
    render().catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; task?.cancel(); };
  }, [pdf, page]);

  function turnPage(next) {
    setReady(false);
    setZoom(1);
    setPage(next);
    viewport.current.scrollTo(0, 0);
  }

  useLayoutEffect(() => {
    const view = viewport.current;
    const sheet = paper.current;
    function measure() {
      if (!view.clientWidth || !sheet.offsetHeight) return;
      const width = Math.max(sheet.offsetWidth, sheet.scrollWidth);
      const height = Math.max(sheet.offsetHeight, sheet.scrollHeight);
      const fit = Math.min(1, view.clientWidth / width, Math.floor(window.innerHeight * 0.72) / height);
      setSize({ width, height, fit });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    observer.observe(sheet);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  useLayoutEffect(() => {
    const point = anchor.current;
    const view = viewport.current;
    if (zoom === 1) view.scrollTo(0, 0);
    else if (point) {
      const rect = paper.current.getBoundingClientRect();
      view.scrollLeft += rect.left + point.u * rect.width - point.x;
      view.scrollTop += rect.top + point.v * rect.height - point.y;
    }
  }, [zoom]);

  function focus(x, y) {
    const rect = paper.current.getBoundingClientRect();
    anchor.current = { x, y, u: (x - rect.left) / rect.width, v: (y - rect.top) / rect.height };
  }

  function step(factor) {
    const rect = viewport.current.getBoundingClientRect();
    focus(rect.left + rect.width / 2, rect.top + rect.height / 2);
    setZoom(Math.max(1, Math.min(maxZoom, zoom * factor)));
  }

  useLayoutEffect(() => {
    const view = viewport.current;
    let initial = null;
    const distance = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    function start(event) {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      const [a, b] = event.touches;
      const rect = paper.current.getBoundingClientRect();
      focus((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      initial = rect.width / (size.width * size.fit * Math.max(1, distance(a, b)));
    }
    function move(event) {
      if (!initial || event.touches.length !== 2) return;
      event.preventDefault();
      setZoom(Math.max(1, Math.min(maxZoom, initial * distance(...event.touches))));
    }
    const end = () => { initial = null; };
    view.addEventListener('touchstart', start, { passive: false });
    view.addEventListener('touchmove', move, { passive: false });
    view.addEventListener('touchend', end);
    view.addEventListener('touchcancel', end);
    return () => {
      view.removeEventListener('touchstart', start);
      view.removeEventListener('touchmove', move);
      view.removeEventListener('touchend', end);
      view.removeEventListener('touchcancel', end);
    };
  }, [size.width, size.fit, maxZoom]);

  return <div className="lr-preview">
    <div className="lr-preview-label">Report preview
      {pdf?.numPages > 1 && <div className="lr-zoom">
        <button type="button" aria-label="Previous page" className="soft-button" disabled={page === 1} onClick={() => turnPage(page - 1)}>‹</button>
        <output>{page} / {pdf.numPages}</output>
        <button type="button" aria-label="Next page" className="soft-button" disabled={page === pdf.numPages} onClick={() => turnPage(page + 1)}>›</button>
      </div>}
      <div className="lr-zoom">
        <button type="button" className="soft-button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => step(1 / 1.3)}>−</button>
        <output>{Math.round(scale * 100)}%</output>
        <button type="button" className="soft-button" aria-label="Zoom in" disabled={zoom >= maxZoom} onClick={() => step(1.3)}>+</button>
        <button type="button" className="soft-button" onClick={() => setZoom(1)}>Fit page</button>
      </div>
    </div>
    {!ready && <p role="status" className="lr-status">{error ? 'Preview unavailable. You can still download the PDF.' : 'Preparing preview…'}</p>}
    <div className="lr-accessible-report">{children}</div>
    <div ref={viewport} className="lr-document-scroll" role="region" tabIndex={0} aria-label={report.title + ' preview'}>
      <div className="lr-page-size" style={{ width: Math.floor(size.width * scale), height: Math.ceil(size.height * scale) }}>
        <div ref={paper} className="lr-report-document" style={{ transform: `scale(${scale})` }}><canvas ref={canvas} aria-hidden="true" /></div>
      </div>
    </div>
  </div>;
}
