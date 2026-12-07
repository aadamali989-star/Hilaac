import React, { memo, useEffect, useRef, useState } from 'react';
import { Bookmark, Highlighter, Loader2 } from 'lucide-react';
import type { PdfDocumentProxy, PdfJsLib, PdfRenderTask } from '../utils/pdfLoader';

export interface CachedPageBitmap {
  key: string;
  pageNumber: number;
  rotation: number;
  cssWidth: number;
  cssHeight: number;
  canvas: HTMLCanvasElement;
}

const MAX_CACHE_ENTRIES = 18;

export class PdfPageBitmapCache {
  private map = new Map<string, CachedPageBitmap>();

  makeKey(pageNumber: number, rotation: number, cssWidth: number): string {
    return `${pageNumber}:${rotation}:${Math.round(cssWidth)}`;
  }

  getExact(pageNumber: number, rotation: number, cssWidth: number): CachedPageBitmap | undefined {
    const key = this.makeKey(pageNumber, rotation, cssWidth);
    const entry = this.map.get(key);
    if (entry) {
      // Refresh LRU order
      this.map.delete(key);
      this.map.set(key, entry);
    }
    return entry;
  }

  getAnyForPage(pageNumber: number, rotation: number): CachedPageBitmap | undefined {
    for (const entry of this.map.values()) {
      if (entry.pageNumber === pageNumber && entry.rotation === rotation) {
        return entry;
      }
    }
    return undefined;
  }

  set(entry: CachedPageBitmap): void {
    if (this.map.has(entry.key)) {
      this.map.delete(entry.key);
    }
    this.map.set(entry.key, entry);
    while (this.map.size > MAX_CACHE_ENTRIES) {
      const oldestKey = this.map.keys().next().value;
      if (!oldestKey) break;
      const evicted = this.map.get(oldestKey);
      if (evicted) {
        evicted.canvas.width = 0;
        evicted.canvas.height = 0;
      }
      this.map.delete(oldestKey);
    }
  }

  clear(): void {
    for (const entry of this.map.values()) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
    this.map.clear();
  }
}

export interface PdfPageCanvasProps {
  pdfDoc: PdfDocumentProxy;
  pdfjsLib: PdfJsLib;
  pageNumber: number;
  targetWidth: number;
  aspectRatio: number; // height / width at current rotation
  rotation: number;
  shouldRender: boolean;
  paperTone: 'white' | 'sepia' | 'dark';
  bitmapCache: PdfPageBitmapCache;
  searchQuery?: string;
  isBookmarked?: boolean;
  annotationCount?: number;
  enableTextLayer?: boolean;
  onMeasureRatio?: (pageNumber: number, unrotatedRatio: number) => void;
  onToggleBookmark?: (pageNumber: number) => void;
  onOpenPageAnnotations?: (pageNumber: number) => void;
  registerPageElement?: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const PdfPageCanvasInner: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pdfjsLib,
  pageNumber,
  targetWidth,
  aspectRatio,
  rotation,
  shouldRender,
  paperTone,
  bitmapCache,
  searchQuery = '',
  isBookmarked = false,
  annotationCount = 0,
  enableTextLayer = true,
  onMeasureRatio,
  onToggleBookmark,
  onOpenPageAnnotations,
  registerPageElement,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'idle' | 'rendering' | 'ready'>('idle');

  const safeWidth = Math.max(200, Math.round(targetWidth));
  const safeHeight = Math.max(160, Math.round(safeWidth * aspectRatio));

  useEffect(() => {
    registerPageElement?.(pageNumber, wrapperRef.current);
    return () => {
      registerPageElement?.(pageNumber, null);
    };
  }, [pageNumber, registerPageElement]);

  useEffect(() => {
    if (!shouldRender) {
      setStatus('idle');
      return;
    }

    let cancelled = false;
    let renderTask: PdfRenderTask | null = null;
    let activeTextLayer: { cancel?: () => void } | null = null;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const exact = bitmapCache.getExact(pageNumber, rotation, safeWidth);
    if (exact && exact.canvas.width > 0 && exact.canvas.height > 0) {
      canvas.width = exact.canvas.width;
      canvas.height = exact.canvas.height;
      canvas.style.width = `${exact.cssWidth}px`;
      canvas.style.height = `${exact.cssHeight}px`;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(exact.canvas, 0, 0);
      setStatus('ready');
    } else {
      // Blit previous zoom level bitmap immediately to prevent white flicker
      const fallback = bitmapCache.getAnyForPage(pageNumber, rotation);
      if (fallback && fallback.canvas.width > 0 && fallback.canvas.height > 0) {
        canvas.width = fallback.canvas.width;
        canvas.height = fallback.canvas.height;
        canvas.style.width = `${safeWidth}px`;
        canvas.style.height = `${safeHeight}px`;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(fallback.canvas, 0, 0);
      }
      setStatus('rendering');
    }

    async function renderPageAndText() {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseUnrotated = page.getViewport({ scale: 1, rotation: 0 });
        if (baseUnrotated.width > 0 && baseUnrotated.height > 0) {
          onMeasureRatio?.(pageNumber, baseUnrotated.height / baseUnrotated.width);
        }

        const rotatedUnit = page.getViewport({ scale: 1, rotation });
        const scale = safeWidth / Math.max(1, rotatedUnit.width);
        const viewport = page.getViewport({ scale, rotation });
        const cssWidth = Math.round(viewport.width);
        const cssHeight = Math.round(viewport.height);

        const needCanvasRender = !bitmapCache.getExact(pageNumber, rotation, safeWidth);

        if (needCanvasRender && canvasRef.current) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2.25);
          const offscreen = document.createElement('canvas');
          offscreen.width = Math.max(1, Math.floor(viewport.width * dpr));
          offscreen.height = Math.max(1, Math.floor(viewport.height * dpr));
          const offCtx = offscreen.getContext('2d', { alpha: false });

          if (offCtx) {
            offCtx.fillStyle = '#FFFFFF';
            offCtx.fillRect(0, 0, offscreen.width, offscreen.height);
            offCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

            renderTask = page.render({
              canvasContext: offCtx,
              viewport,
              canvas: offscreen,
            });
            await renderTask.promise;

            if (cancelled) {
              offscreen.width = 0;
              offscreen.height = 0;
              return;
            }

            const key = bitmapCache.makeKey(pageNumber, rotation, safeWidth);
            bitmapCache.set({
              key,
              pageNumber,
              rotation,
              cssWidth,
              cssHeight,
              canvas: offscreen,
            });

            const targetCanvas = canvasRef.current;
            const targetCtx = targetCanvas?.getContext('2d', { alpha: false });
            if (targetCanvas && targetCtx) {
              targetCanvas.width = offscreen.width;
              targetCanvas.height = offscreen.height;
              targetCanvas.style.width = `${cssWidth}px`;
              targetCanvas.style.height = `${cssHeight}px`;
              targetCtx.setTransform(1, 0, 0, 1, 0, 0);
              targetCtx.drawImage(offscreen, 0, 0);
            }
          }
        }

        if (!cancelled) {
          setStatus('ready');
        }

        // Render transparent selectable text layer for copying & search highlighting
        if (enableTextLayer && textLayerRef.current && !cancelled) {
          const container = textLayerRef.current;
          container.innerHTML = '';
          container.style.setProperty('--scale-factor', String(viewport.scale));
          container.style.width = `${cssWidth}px`;
          container.style.height = `${cssHeight}px`;

          const textContent = await page.getTextContent();
          if (cancelled || !textLayerRef.current) return;

          if (typeof pdfjsLib.TextLayer === 'function') {
            const tl = new pdfjsLib.TextLayer({
              textContentSource: textContent,
              container,
              viewport,
            });
            activeTextLayer = tl;
            await tl.render();
          }

          if (!cancelled && searchQuery.trim() && textLayerRef.current) {
            const q = searchQuery.trim().toLowerCase();
            const spans = textLayerRef.current.querySelectorAll('span');
            spans.forEach((span) => {
              const txt = (span.textContent || '').toLowerCase();
              if (txt && txt.includes(q)) {
                span.classList.add('hilaac-pdf-match');
              } else {
                span.classList.remove('hilaac-pdf-match');
              }
            });
          }
        }
      } catch {
        // Ignore cancelled render task exceptions during fast scrolling/zooming
      }
    }

    renderPageAndText();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
      if (activeTextLayer?.cancel) {
        try {
          activeTextLayer.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pdfjsLib, pageNumber, safeWidth, rotation, shouldRender, enableTextLayer, bitmapCache]);

  // Fast highlight update when search query changes without re-rendering canvas
  useEffect(() => {
    if (!shouldRender || !textLayerRef.current) return;
    const q = searchQuery.trim().toLowerCase();
    const spans = textLayerRef.current.querySelectorAll('span');
    spans.forEach((span) => {
      const txt = (span.textContent || '').toLowerCase();
      if (q && txt.includes(q)) {
        span.classList.add('hilaac-pdf-match');
      } else {
        span.classList.remove('hilaac-pdf-match');
      }
    });
  }, [searchQuery, shouldRender]);

  const filterClass =
    paperTone === 'dark'
      ? 'invert hue-rotate-180 brightness-[0.92] contrast-[0.94]'
      : paperTone === 'sepia'
      ? 'sepia-[0.22] brightness-[0.98] contrast-[0.97]'
      : '';

  return (
    <div
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      style={{ width: `${safeWidth}px`, height: `${safeHeight}px` }}
      className="relative mx-auto shrink-0 bg-white shadow-[0_2px_14px_rgba(15,23,42,0.10)] ring-1 ring-black/6 select-none overflow-hidden"
    >
      {shouldRender ? (
        <>
          <canvas
            ref={canvasRef}
            className={`block bg-white ${filterClass}`}
            style={{ width: `${safeWidth}px`, height: `${safeHeight}px` }}
          />
          {enableTextLayer && (
            <div ref={textLayerRef} className="hilaac-pdf-textlayer" />
          )}
          {status === 'rendering' && (
            <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5 rounded-md bg-[#18191C]/75 px-2 py-1 text-[11px] font-mono text-white">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>{pageNumber}</span>
            </div>
          )}
        </>
      ) : (
        <div className="h-full w-full flex flex-col items-center justify-center bg-white text-slate-400">
          <span className="font-mono text-xs tabular-nums">{pageNumber}</span>
        </div>
      )}

      {/* Subtle Bookmark Ribbon / Note Indicator on page corner */}
      {(isBookmarked || annotationCount > 0) && (
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1">
          {annotationCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenPageAnnotations?.(pageNumber);
              }}
              aria-label={`View ${annotationCount} notes on page ${pageNumber}`}
              className="h-7 px-2 rounded-md bg-amber-500/90 text-white shadow-sm flex items-center gap-1 text-[11px] font-bold hover:bg-amber-600"
            >
              <Highlighter className="w-3 h-3" />
              <span className="font-mono tabular-nums">{annotationCount}</span>
            </button>
          )}
          {isBookmarked && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBookmark?.(pageNumber);
              }}
              aria-label={`Remove bookmark on page ${pageNumber}`}
              className="h-7 w-7 rounded-md bg-[#079B62] text-white shadow-sm flex items-center justify-center hover:bg-[#058152]"
            >
              <Bookmark className="w-3.5 h-3.5 fill-current" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export const PdfPageCanvas = memo(PdfPageCanvasInner);
