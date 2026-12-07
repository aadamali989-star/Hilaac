import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  Eye,
  FileDown,
  FileImage,
  FileText,
  Hash,
  Highlighter,
  Info,
  LayoutGrid,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  MoreVertical,
  PenLine,
  Printer,
  RefreshCw,
  RotateCw,
  ScrollText,
  Search,
  Share2,
  Smartphone,
  Sparkles,
  Trash2,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AppLanguage, HealthBook, ReaderAnnotation } from '../types';
import { loadPdfJs, type PdfDocumentProxy, type PdfJsLib } from '../utils/pdfLoader';
import { loadPdfBinary } from '../utils/pdfStorage';
import { PdfPageBitmapCache, PdfPageCanvas } from './PdfPageCanvas';

export type PdfScrollMode = 'vertical' | 'single' | 'horizontal';
export type PdfFitMode = 'width' | 'page';
export type PdfPaperTone = 'white' | 'sepia' | 'dark';
type BottomToolTab = 'none' | 'edit' | 'annotate' | 'convert' | 'tools';
type DrawerTab = 'toc' | 'bookmarks' | 'notes';

interface PdfOutlineItem {
  id: string;
  title: string;
  pageNumber: number | null;
  level: number;
}

interface PdfBookmark {
  page: number;
  label: string;
  createdAt: string;
}

interface PdfSearchMatch {
  page: number;
  snippet: string;
  count: number;
}

export interface FullScreenPdfReaderProps {
  book: HealthBook;
  userId: string;
  language: AppLanguage;
  initialPage?: number;
  initialPaperTone?: PdfPaperTone;
  annotations: ReaderAnnotation[];
  onClose: () => void;
  onPageChange?: (page: number, totalPages: number) => void;
  onSaveAnnotation?: (annotation: {
    bookId: string;
    pageTitle: string;
    highlightText: string;
    note: string;
    color: 'amber' | 'emerald' | 'navy';
  }) => Promise<void>;
  onDeleteAnnotation?: (id: string) => Promise<void>;
}

function dataUriToBytes(dataUri: string): Uint8Array | null {
  try {
    const commaIdx = dataUri.indexOf(',');
    if (commaIdx === -1) return null;
    const base64 = dataUri.slice(commaIdx + 1);
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function bookmarksStorageKey(userId: string, bookId: string): string {
  return `hilaac_pdf_bookmarks_v1_${userId}_${bookId}`;
}

function readerSettingsStorageKey(): string {
  return 'hilaac_pdf_reader_settings_v1';
}

function loadBookmarks(userId: string, bookId: string): PdfBookmark[] {
  try {
    const raw = localStorage.getItem(bookmarksStorageKey(userId, bookId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PdfBookmark =>
          Boolean(item) &&
          typeof (item as PdfBookmark).page === 'number' &&
          typeof (item as PdfBookmark).label === 'string'
      )
      .sort((a, b) => a.page - b.page);
  } catch {
    return [];
  }
}

function loadSavedPdfPrefs(): {
  scrollMode: PdfScrollMode;
  fitMode: PdfFitMode;
} {
  try {
    const raw = localStorage.getItem(readerSettingsStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw) as { scrollMode?: PdfScrollMode; fitMode?: PdfFitMode };
      return {
        scrollMode:
          parsed.scrollMode === 'single' || parsed.scrollMode === 'horizontal' || parsed.scrollMode === 'vertical'
            ? parsed.scrollMode
            : 'vertical',
        fitMode: parsed.fitMode === 'page' ? 'page' : 'width',
      };
    }
  } catch {
    // ignore
  }
  return { scrollMode: 'vertical', fitMode: 'width' };
}

function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function safeFileSlug(title: string): string {
  return (title || 'document').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').slice(0, 60) || 'document';
}

function parsePageFromAnnotationTitle(pageTitle: string): number | null {
  const match = pageTitle.match(/\b(?:Page|Bogga)\s+(\d+)\b/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

export const FullScreenPdfReader: React.FC<FullScreenPdfReaderProps> = ({
  book,
  userId,
  language,
  initialPage = 1,
  initialPaperTone = 'white',
  annotations,
  onClose,
  onPageChange,
  onSaveAnnotation,
  onDeleteAnnotation,
}) => {
  const isSo = language === 'so';
  const savedPrefs = useMemo(() => loadSavedPdfPrefs(), []);

  const [pdfjsLib, setPdfjsLib] = useState<PdfJsLib | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
  const [sliderPage, setSliderPage] = useState(Math.max(1, initialPage));
  const [isScrubbing, setIsScrubbing] = useState(false);

  const [scrollMode, setScrollMode] = useState<PdfScrollMode>(savedPrefs.scrollMode);
  const [fitMode, setFitMode] = useState<PdfFitMode>(savedPrefs.fitMode);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [paperTone, setPaperTone] = useState<PdfPaperTone>(initialPaperTone);
  const [readMode, setReadMode] = useState(false);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const [orientationHint, setOrientationHint] = useState<'auto' | 'portrait' | 'landscape'>('auto');

  const [defaultRatio, setDefaultRatio] = useState(1.414); // A4 portrait fallback
  const [pageRatios, setPageRatios] = useState<Record<number, number>>({});
  const [viewportSize, setViewportSize] = useState({ width: 420, height: 760 });
  const [visibleRange, setVisibleRange] = useState<[number, number]>([
    Math.max(1, initialPage - 2),
    Math.max(1, initialPage + 2),
  ]);

  const [loadingDoc, setLoadingDoc] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [bookmarks, setBookmarks] = useState<PdfBookmark[]>(() => loadBookmarks(userId, book.id));
  const [docMeta, setDocMeta] = useState<{ title?: string; author?: string; creator?: string; fileSizeBytes?: number }>(
    {}
  );

  // Panels & Popovers
  const [showDisplayPopover, setShowDisplayPopover] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('toc');
  const [showJumpDialog, setShowJumpDialog] = useState(false);
  const [jumpInput, setJumpInput] = useState(String(Math.max(1, initialPage)));
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [showDocInfo, setShowDocInfo] = useState(false);
  const [activeBottomTab, setActiveBottomTab] = useState<BottomToolTab>('none');

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<PdfSearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState(0);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const searchAbortRef = useRef<{ aborted: boolean }>({ aborted: false });

  // Selection & Annotation state
  const [selectedText, setSelectedText] = useState('');
  const [highlightQuote, setHighlightQuote] = useState('');
  const [marginNote, setMarginNote] = useState('');
  const [highlightColor, setHighlightColor] = useState<'amber' | 'emerald' | 'navy'>('amber');
  const [savingNote, setSavingNote] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Refs
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const bitmapCacheRef = useRef<PdfPageBitmapCache>(new PdfPageBitmapCache());
  const textCacheRef = useRef<Map<number, string>>(new Map());
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const didScrollToInitialRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const lastTapTimeRef = useRef(0);
  const touchSwipeRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const onPageChangeRef = useRef(onPageChange);
  onPageChangeRef.current = onPageChange;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  // Lock background page scroll while full-screen PDF reader is mounted
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Persist scrollMode & fitMode
  useEffect(() => {
    try {
      localStorage.setItem(readerSettingsStorageKey(), JSON.stringify({ scrollMode, fitMode }));
    } catch {
      // ignore
    }
  }, [scrollMode, fitMode]);

  // Persist bookmarks
  useEffect(() => {
    try {
      localStorage.setItem(bookmarksStorageKey(userId, book.id), JSON.stringify(bookmarks));
    } catch {
      // ignore
    }
  }, [bookmarks, userId, book.id]);

  // Reload bookmarks if book changes
  useEffect(() => {
    setBookmarks(loadBookmarks(userId, book.id));
  }, [userId, book.id]);

  // Track viewport size for crisp horizontal centering & fit calculations
  useEffect(() => {
    const el = scrollContainerRef.current;
    const measure = () => {
      const target = scrollContainerRef.current;
      if (target) {
        setViewportSize({
          width: Math.max(280, target.clientWidth),
          height: Math.max(300, target.clientHeight),
        });
      } else {
        setViewportSize({
          width: Math.max(280, window.innerWidth),
          height: Math.max(300, window.innerHeight - 120),
        });
      }
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [readMode, activeBottomTab, showSearchBar]);

  // Track fullscreen API state
  useEffect(() => {
    const handleFs = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFs);
    return () => document.removeEventListener('fullscreenchange', handleFs);
  }, []);

  // Load PDF document from IndexedDB, Data URI, Blob URL, or HTTPS URL
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PdfDocumentProxy | null = null;
    const cache = bitmapCacheRef.current;

    async function loadDocument() {
      setLoadingDoc(true);
      setLoadError(null);
      setPdfDoc(null);
      setNumPages(0);
      setOutline([]);
      setPageRatios({});
      cache.clear();
      textCacheRef.current.clear();
      pdfBytesRef.current = null;
      didScrollToInitialRef.current = false;

      try {
        let docSource: { data: Uint8Array } | { url: string } | null = null;
        let fileSizeBytes: number | undefined;

        const storedBytes = await loadPdfBinary(book.id);
        if (storedBytes && storedBytes.byteLength > 0) {
          pdfBytesRef.current = storedBytes;
          fileSizeBytes = storedBytes.byteLength;
          // Pass a copy so pdfjs worker transfer does not detach our stored download reference
          docSource = { data: storedBytes.slice(0) };
        } else if (book.pdfUrl) {
          if (book.pdfUrl.startsWith('data:')) {
            const bytes = dataUriToBytes(book.pdfUrl);
            if (bytes) {
              pdfBytesRef.current = bytes;
              fileSizeBytes = bytes.byteLength;
              docSource = { data: bytes.slice(0) };
            }
          } else {
            docSource = { url: book.pdfUrl };
          }
        }

        if (!docSource) {
          throw new Error(
            isSo
              ? 'Faylka PDF lagama helin qalabkan. Fadlan dib uga dooro qalabka.'
              : 'PDF file data was not found on this device. Please re-import the PDF from your device.'
          );
        }

        const lib = await loadPdfJs();
        if (cancelled) return;
        setPdfjsLib(lib);

        const task = lib.getDocument({
          ...docSource,
          // Keep large 300-500 page documents responsive
          disableAutoFetch: false,
          disableStream: false,
        });
        const doc = await task.promise;
        if (cancelled) {
          await doc.cleanup().catch(() => {});
          return;
        }
        loadedDoc = doc;

        const total = Math.max(1, doc.numPages || 1);
        const startPage = Math.min(total, Math.max(1, initialPage || 1));

        // Probe first page (or start page) aspect ratio for accurate instant placeholders
        try {
          const samplePage = await doc.getPage(startPage);
          if (!cancelled) {
            const vp = samplePage.getViewport({ scale: 1, rotation: 0 });
            if (vp.width > 0 && vp.height > 0) {
              setDefaultRatio(vp.height / vp.width);
            }
          }
        } catch {
          // keep A4 fallback
        }

        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(total);
        setCurrentPage(startPage);
        setSliderPage(startPage);
        setJumpInput(String(startPage));
        setVisibleRange([Math.max(1, startPage - 2), Math.min(total, startPage + 2)]);
        onPageChangeRef.current?.(startPage, total);

        // Load metadata & PDF Table of Contents asynchronously in the background
        doc
          .getMetadata()
          .then((meta) => {
            if (cancelled) return;
            const info = (meta?.info || {}) as Record<string, unknown>;
            setDocMeta({
              title: typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : book.title,
              author: typeof info.Author === 'string' && info.Author.trim() ? info.Author.trim() : book.author,
              creator: typeof info.Creator === 'string' ? info.Creator.trim() : undefined,
              fileSizeBytes,
            });
          })
          .catch(() => {
            if (!cancelled) {
              setDocMeta({ title: book.title, author: book.author, fileSizeBytes });
            }
          });

        doc
          .getOutline()
          .then(async (rawOutline) => {
            if (cancelled || !rawOutline || rawOutline.length === 0) return;
            const flattened: PdfOutlineItem[] = [];
            let seq = 0;

            const walk = async (items: typeof rawOutline, level: number) => {
              for (const item of items) {
                if (cancelled || flattened.length >= 250) return;
                let pageNumber: number | null = null;
                try {
                  let dest: unknown = item.dest;
                  if (typeof dest === 'string') {
                    dest = await doc.getDestination(dest);
                  }
                  if (Array.isArray(dest) && dest[0]) {
                    const idx = await doc.getPageIndex(dest[0]);
                    if (Number.isFinite(idx) && idx >= 0) {
                      pageNumber = idx + 1;
                    }
                  }
                } catch {
                  pageNumber = null;
                }
                flattened.push({
                  id: `toc-${seq++}`,
                  title: (item.title || 'Untitled Section').trim(),
                  pageNumber,
                  level,
                });
                if (item.items && item.items.length > 0 && level < 3) {
                  await walk(item.items, level + 1);
                }
              }
            };

            await walk(rawOutline, 0);
            if (!cancelled) setOutline(flattened);
          })
          .catch(() => {
            // Outline optional
          });
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error
              ? err.message
              : isSo
              ? 'PDF-ka lama furi karin gudaha app-ka.'
              : 'Unable to open PDF inside the app.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingDoc(false);
        }
      }
    }

    loadDocument();

    return () => {
      cancelled = true;
      searchAbortRef.current.aborted = true;
      cache.clear();
      if (loadedDoc) {
        loadedDoc.cleanup().catch(() => {});
      }
    };
  }, [book.id, book.pdfUrl]);

  // Report page progress immediately whenever currentPage changes
  useEffect(() => {
    if (numPages > 0) {
      onPageChangeRef.current?.(currentPage, numPages);
      if (!isScrubbing) {
        setSliderPage(currentPage);
      }
    }
  }, [currentPage, numPages, isScrubbing]);

  // Listen to native text selection inside PDF pages
  useEffect(() => {
    const handleSelectionChange = () => {
      const sel = window.getSelection()?.toString().replace(/\s+/g, ' ').trim() || '';
      if (sel.length >= 2 && rootRef.current) {
        const anchor = window.getSelection()?.anchorNode;
        if (anchor && rootRef.current.contains(anchor)) {
          setSelectedText(sel.slice(0, 600));
          return;
        }
      }
      if (!sel) {
        setSelectedText('');
      }
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, []);

  const registerPageElement = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageElementsRef.current.set(pageNumber, el);
    } else {
      pageElementsRef.current.delete(pageNumber);
    }
  }, []);

  const handleMeasureRatio = useCallback((pageNumber: number, unrotatedRatio: number) => {
    setPageRatios((prev) => {
      const existing = prev[pageNumber];
      if (existing && Math.abs(existing - unrotatedRatio) < 0.004) return prev;
      return { ...prev, [pageNumber]: unrotatedRatio };
    });
  }, []);

  const getEffectiveRatio = useCallback(
    (pageNumber: number): number => {
      const base = pageRatios[pageNumber] ?? defaultRatio;
      const isQuarterTurn = rotation % 180 !== 0;
      return isQuarterTurn ? 1 / Math.max(0.2, base) : base;
    },
    [pageRatios, defaultRatio, rotation]
  );

  // Compute crisp centered page width in CSS pixels
  const computePageWidth = useCallback(
    (pageNumber: number): number => {
      const ratio = getEffectiveRatio(pageNumber);
      const horizontalPad = viewportSize.width < 640 ? 12 : 40;
      const verticalPad = viewportSize.width < 640 ? 20 : 36;
      const availW = Math.max(240, viewportSize.width - horizontalPad);
      const availH = Math.max(260, viewportSize.height - verticalPad);

      const maxComfortableW = Math.min(availW, 980);
      let baseWidth = maxComfortableW;
      if (fitMode === 'page') {
        const widthFromHeight = availH / Math.max(0.25, ratio);
        baseWidth = Math.min(maxComfortableW, widthFromHeight);
      }
      return Math.round(Math.max(200, baseWidth * zoom));
    },
    [getEffectiveRatio, viewportSize, fitMode, zoom]
  );

  // Jump cleanly to any page across all 3 reading modes
  const goToPage = useCallback(
    (targetPage: number, behavior: ScrollBehavior = 'smooth') => {
      if (numPages <= 0) return;
      const clamped = Math.min(numPages, Math.max(1, Math.round(targetPage)));
      setCurrentPage(clamped);
      setSliderPage(clamped);
      setJumpInput(String(clamped));
      setVisibleRange([Math.max(1, clamped - 2), Math.min(numPages, clamped + 2)]);

      if (scrollMode === 'vertical') {
        const el = pageElementsRef.current.get(clamped);
        const container = scrollContainerRef.current;
        if (el && container) {
          programmaticScrollRef.current = true;
          const top = el.offsetTop - 12;
          container.scrollTo({ top: Math.max(0, top), behavior });
          window.setTimeout(() => {
            programmaticScrollRef.current = false;
          }, behavior === 'smooth' ? 420 : 80);
        }
      } else if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
    },
    [numPages, scrollMode]
  );

  // Jump immediately to saved initial page once vertical page slots mount
  useEffect(() => {
    if (!loadingDoc && numPages > 0 && scrollMode === 'vertical' && !didScrollToInitialRef.current) {
      didScrollToInitialRef.current = true;
      if (currentPage > 1) {
        requestAnimationFrame(() => {
          goToPage(currentPage, 'auto');
        });
      }
    }
  }, [loadingDoc, numPages, scrollMode, currentPage, goToPage]);

  // Continuous vertical scroll observer: tracks currentPage & visible virtual window
  useEffect(() => {
    if (scrollMode !== 'vertical' || numPages <= 0 || loadingDoc) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    let rafId: number | null = null;
    const updateFromScroll = () => {
      rafId = null;
      const scrollTop = container.scrollTop;
      const viewH = container.clientHeight;
      const midY = scrollTop + viewH * 0.42;

      let closestPage = currentPage;
      let closestDist = Infinity;
      let firstVisible = numPages;
      let lastVisible = 1;

      pageElementsRef.current.forEach((el, pageNum) => {
        const top = el.offsetTop;
        const bottom = top + el.offsetHeight;
        if (bottom >= scrollTop - viewH * 0.6 && top <= scrollTop + viewH * 1.6) {
          if (pageNum < firstVisible) firstVisible = pageNum;
          if (pageNum > lastVisible) lastVisible = pageNum;
        }
        const center = top + el.offsetHeight / 2;
        const dist = Math.abs(center - midY);
        if (dist < closestDist) {
          closestDist = dist;
          closestPage = pageNum;
        }
      });

      if (firstVisible <= lastVisible) {
        const start = Math.max(1, firstVisible - 2);
        const end = Math.min(numPages, lastVisible + 2);
        setVisibleRange((prev) => (prev[0] === start && prev[1] === end ? prev : [start, end]));
      }

      if (!programmaticScrollRef.current && closestPage >= 1 && closestPage <= numPages) {
        setCurrentPage((prev) => (prev === closestPage ? prev : closestPage));
      }
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(updateFromScroll);
      }
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    updateFromScroll();
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [scrollMode, numPages, loadingDoc, zoom, rotation, fitMode]);

  // Keep virtual window synced for single / horizontal modes
  useEffect(() => {
    if (scrollMode !== 'vertical' && numPages > 0) {
      setVisibleRange([Math.max(1, currentPage - 1), Math.min(numPages, currentPage + 1)]);
    }
  }, [scrollMode, currentPage, numPages]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowSearchBar(true);
        setReadMode(false);
        return;
      }

      if (e.key === 'Escape') {
        if (showJumpDialog) setShowJumpDialog(false);
        else if (showDocInfo) setShowDocInfo(false);
        else if (showSearchBar) setShowSearchBar(false);
        else if (showDrawer) setShowDrawer(false);
        else if (showDisplayPopover) setShowDisplayPopover(false);
        else if (showMoreMenu) setShowMoreMenu(false);
        else if (activeBottomTab !== 'none') setActiveBottomTab('none');
        else if (readMode) setReadMode(false);
        else onClose();
        return;
      }

      if (inInput) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (scrollMode !== 'vertical' || e.key === 'PageDown') {
          e.preventDefault();
          goToPage(currentPage + 1);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (scrollMode !== 'vertical' || e.key === 'PageUp') {
          e.preventDefault();
          goToPage(currentPage - 1);
        }
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))));
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentPage,
    scrollMode,
    showJumpDialog,
    showDocInfo,
    showSearchBar,
    showDrawer,
    showDisplayPopover,
    showMoreMenu,
    activeBottomTab,
    readMode,
    goToPage,
    onClose,
  ]);

  // Progressive background search across all pages without freezing the browser
  const runPdfSearch = useCallback(
    async (query: string) => {
      searchAbortRef.current.aborted = true;
      const trimmed = query.trim();
      if (!trimmed || !pdfDoc) {
        setSearchMatches([]);
        setIsSearching(false);
        setSearchProgress(0);
        return;
      }

      const token = { aborted: false };
      searchAbortRef.current = token;
      setIsSearching(true);
      setSearchMatches([]);
      setSearchProgress(0);
      setActiveMatchIdx(0);

      const lowerQ = trimmed.toLowerCase();
      const found: PdfSearchMatch[] = [];

      for (let p = 1; p <= pdfDoc.numPages; p++) {
        if (token.aborted) return;
        let text = textCacheRef.current.get(p);
        if (text === undefined) {
          try {
            const page = await pdfDoc.getPage(p);
            const content = await page.getTextContent();
            text = content.items
              .map((item) => ('str' in item ? item.str : ''))
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            textCacheRef.current.set(p, text);
          } catch {
            text = '';
          }
        }
        if (token.aborted) return;

        if (text) {
          const lowerText = text.toLowerCase();
          let idx = lowerText.indexOf(lowerQ);
          if (idx !== -1) {
            let count = 0;
            const firstIdx = idx;
            while (idx !== -1) {
              count++;
              idx = lowerText.indexOf(lowerQ, idx + lowerQ.length);
            }
            const start = Math.max(0, firstIdx - 38);
            const end = Math.min(text.length, firstIdx + trimmed.length + 62);
            const snippet = `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
            found.push({ page: p, snippet, count });
            setSearchMatches([...found]);
          }
        }

        if (p % 6 === 0 || p === pdfDoc.numPages) {
          setSearchProgress(Math.round((p / pdfDoc.numPages) * 100));
          // Yield to UI thread so scrolling stays 60fps
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      if (!token.aborted) {
        setIsSearching(false);
        if (found.length > 0) {
          goToPage(found[0].page);
        } else {
          showToast(isSo ? 'Wax natiijo ah lagama helin.' : 'No matches found in this PDF.');
        }
      }
    },
    [pdfDoc, goToPage, showToast, isSo]
  );

  // Extract single page text on demand
  const getPagePlainText = useCallback(
    async (pageNum: number): Promise<string> => {
      const cached = textCacheRef.current.get(pageNum);
      if (cached !== undefined) return cached;
      if (!pdfDoc) return '';
      try {
        const page = await pdfDoc.getPage(pageNum);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        textCacheRef.current.set(pageNum, text);
        return text;
      } catch {
        return '';
      }
    },
    [pdfDoc]
  );

  // Bookmark toggle
  const isCurrentBookmarked = useMemo(
    () => bookmarks.some((b) => b.page === currentPage),
    [bookmarks, currentPage]
  );

  const toggleBookmark = useCallback(
    (pageNum: number) => {
      setBookmarks((prev) => {
        const exists = prev.some((b) => b.page === pageNum);
        if (exists) {
          showToast(isSo ? `Calaamaddii bogga ${pageNum} waa la saaray.` : `Removed bookmark on page ${pageNum}.`);
          return prev.filter((b) => b.page !== pageNum);
        }
        showToast(isSo ? `Bogga ${pageNum} waa la calaamadeeyay.` : `Bookmarked page ${pageNum}.`);
        return [
          ...prev,
          {
            page: pageNum,
            label: `${isSo ? 'Bogga' : 'Page'} ${pageNum}`,
            createdAt: new Date().toLocaleDateString(),
          },
        ].sort((a, b) => a.page - b.page);
      });
    },
    [isSo, showToast]
  );

  // Per-book annotations map by page
  const bookAnnotations = useMemo(
    () => annotations.filter((a) => a.bookId === book.id),
    [annotations, book.id]
  );

  const annotationCountByPage = useMemo(() => {
    const counts: Record<number, number> = {};
    bookAnnotations.forEach((ann) => {
      const p = parsePageFromAnnotationTitle(ann.pageTitle);
      if (p) counts[p] = (counts[p] || 0) + 1;
    });
    return counts;
  }, [bookAnnotations]);

  // Orientation lock / rotation handler
  const handleRotateAndOrientation = async () => {
    setRotation((r) => (r + 90) % 360);
    showToast(isSo ? 'Bogga waa la rogay 90°.' : 'Rotated document 90°.');
  };

  const handleToggleScreenOrientation = async (target: 'portrait' | 'landscape') => {
    setOrientationHint(target);
    try {
      const orient = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
      if (orient && typeof orient.lock === 'function') {
        await orient.lock(target);
        showToast(
          target === 'landscape'
            ? isSo
              ? 'Jiho-jiif (Landscape) waa shidan yahay.'
              : 'Locked to landscape orientation.'
            : isSo
            ? 'Jiho-taagan (Portrait) waa shidan yahay.'
            : 'Locked to portrait orientation.'
        );
        return;
      }
    } catch {
      // Many browsers require fullscreen or disallow orientation.lock
    }
    setRotation(target === 'landscape' ? 90 : 0);
    showToast(
      target === 'landscape'
        ? isSo
          ? 'Bogga waxaa loo beddelay qaab jiif ah.'
          : 'Switched view to landscape layout.'
        : isSo
        ? 'Bogga waxaa loo beddelay qaab taagan.'
        : 'Switched view to portrait layout.'
    );
  };

  // Share book / page citation
  const handleShare = async () => {
    const shareText = `${book.title} — ${isSo ? 'Bogga' : 'Page'} ${currentPage}/${numPages || '?'}`;
    const shareUrl = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: book.title,
          text: shareText,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // user canceled share sheet
    }
    try {
      await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
      showToast(isSo ? 'Macluumaadka buugga waa la koobiyay.' : 'Book reference copied to clipboard.');
    } catch {
      showToast(shareText);
    }
  };

  // Download original PDF
  const handleDownloadPdf = () => {
    const filename = `${safeFileSlug(book.title)}.pdf`;
    if (pdfBytesRef.current) {
      const copy = new Uint8Array(pdfBytesRef.current.byteLength);
      copy.set(pdfBytesRef.current);
      const blob = new Blob([copy.buffer], { type: 'application/pdf' });
      triggerFileDownload(blob, filename);
      showToast(isSo ? 'PDF-ka waa la soo dejinayaa...' : 'Downloading PDF...');
    } else if (book.pdfUrl) {
      const a = document.createElement('a');
      a.href = book.pdfUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast(isSo ? 'PDF-ka waa la soo dejinayaa...' : 'Downloading PDF...');
    } else {
      showToast(isSo ? 'Faylka lama heli karo.' : 'PDF file is not available for download.');
    }
  };

  // Convert: Export current page as high-res PNG
  const handleExportPagePng = async () => {
    if (!pdfDoc) return;
    try {
      showToast(isSo ? 'Diyaarinaya sawirka bogga...' : 'Rendering high-res PNG...');
      const page = await pdfDoc.getPage(currentPage);
      const vp = page.getViewport({ scale: 2, rotation });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      canvas.toBlob((blob) => {
        if (blob) {
          triggerFileDownload(blob, `${safeFileSlug(book.title)}_page_${currentPage}.png`);
          showToast(isSo ? `Bogga ${currentPage} (PNG) waa la kaydiyay.` : `Saved page ${currentPage} as PNG.`);
        }
        canvas.width = 0;
        canvas.height = 0;
      }, 'image/png');
    } catch {
      showToast(isSo ? 'Sawirka lama sameyn karin.' : 'Could not export page image.');
    }
  };

  // Convert: Export current page text as .txt
  const handleExportPageTxt = async () => {
    const text = await getPagePlainText(currentPage);
    if (!text) {
      showToast(isSo ? 'Boggan qoraal la soo saari karo ma leh.' : 'No selectable text found on this page.');
      return;
    }
    const header = `${book.title} — Page ${currentPage}/${numPages}\n${'='.repeat(40)}\n\n`;
    const blob = new Blob([header + text], { type: 'text/plain;charset=utf-8' });
    triggerFileDownload(blob, `${safeFileSlug(book.title)}_page_${currentPage}.txt`);
    showToast(isSo ? 'Qoraalka bogga (.txt) waa la kaydiyay.' : `Exported page ${currentPage} text (.txt).`);
  };

  // Convert: Copy current page text
  const handleCopyCurrentPageText = async () => {
    const text = await getPagePlainText(currentPage);
    if (!text) {
      showToast(isSo ? 'Boggan qoraal la koobiyeyo ma leh.' : 'No selectable text found on this page.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast(isSo ? `Qoraalka bogga ${currentPage} waa la koobiyay.` : `Copied page ${currentPage} text.`);
    } catch {
      setHighlightQuote(text.slice(0, 600));
      setActiveBottomTab('annotate');
    }
  };

  // Convert: Export all highlights & bookmarks as Markdown
  const handleExportNotesMarkdown = () => {
    const lines: string[] = [
      `# ${book.title}`,
      `Author: ${book.author} | Subject: ${book.subject}`,
      `Total Pages: ${numPages} | Last Read Page: ${currentPage}`,
      '',
    ];
    if (bookmarks.length > 0) {
      lines.push('## Bookmarks');
      bookmarks.forEach((b) => lines.push(`- Page ${b.page}: ${b.label} (${b.createdAt})`));
      lines.push('');
    }
    if (bookAnnotations.length > 0) {
      lines.push('## Highlights & Study Notes');
      bookAnnotations.forEach((a) => {
        lines.push(`### ${a.pageTitle}`);
        lines.push(`> ${a.highlightText}`);
        if (a.note) lines.push(`Note: ${a.note}`);
        lines.push('');
      });
    }
    if (bookmarks.length === 0 && bookAnnotations.length === 0) {
      showToast(isSo ? 'Weli xusuus-qor ama calaamad laguma darin.' : 'No bookmarks or highlights to export yet.');
      return;
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    triggerFileDownload(blob, `${safeFileSlug(book.title)}_notes.md`);
    showToast(isSo ? 'Xusuus-qorka (.md) waa la kaydiyay.' : 'Exported highlights & bookmarks (.md).');
  };

  // Save Highlight / Note directly into app state / Firestore
  const handleSaveHighlight = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const quote = highlightQuote.trim();
    if (!quote || !onSaveAnnotation) return;
    setSavingNote(true);
    try {
      await onSaveAnnotation({
        bookId: book.id,
        pageTitle: `Page ${currentPage}`,
        highlightText: quote.slice(0, 500),
        note: marginNote.trim().slice(0, 500),
        color: highlightColor,
      });
      setHighlightQuote('');
      setMarginNote('');
      setSelectedText('');
      window.getSelection()?.removeAllRanges();
      showToast(isSo ? `Calaamadda bogga ${currentPage} waa la kaydiyay.` : `Saved highlight on page ${currentPage}.`);
    } catch {
      showToast(isSo ? 'Waa la kaydin waayay.' : 'Failed to save annotation.');
    } finally {
      setSavingNote(false);
    }
  };

  // Toggle native browser fullscreen
  const handleToggleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback: toggle read mode
      setReadMode((m) => !m);
    }
  };

  // Touch gestures: pinch-to-zoom, double-tap-to-zoom, horizontal swipe
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = { dist: Math.hypot(dx, dy), zoom };
      touchSwipeRef.current = null;
      return;
    }
    if (e.touches.length === 1) {
      touchSwipeRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        time: Date.now(),
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / Math.max(10, pinchStartRef.current.dist);
      const next = Math.min(3, Math.max(0.5, Number((pinchStartRef.current.zoom * ratio).toFixed(2))));
      setZoom(next);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pinchStartRef.current && e.touches.length < 2) {
      pinchStartRef.current = null;
      return;
    }
    if (!touchSwipeRef.current || e.changedTouches.length !== 1) {
      touchSwipeRef.current = null;
      return;
    }

    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchSwipeRef.current.x;
    const dy = touch.clientY - touchSwipeRef.current.y;
    const elapsed = Date.now() - touchSwipeRef.current.time;
    touchSwipeRef.current = null;

    const sel = window.getSelection()?.toString().trim();
    if (sel) return;

    // Horizontal swipe in horizontal or single-page mode (when not deeply zoomed)
    if (
      (scrollMode === 'horizontal' || scrollMode === 'single') &&
      zoom <= 1.25 &&
      Math.abs(dx) > 52 &&
      Math.abs(dx) > Math.abs(dy) * 1.3
    ) {
      if (dx < 0 && currentPage < numPages) {
        goToPage(currentPage + 1);
      } else if (dx > 0 && currentPage > 1) {
        goToPage(currentPage - 1);
      }
      return;
    }

    // Double-tap to zoom (short stationary tap within 290ms)
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && elapsed < 260) {
      const now = Date.now();
      if (now - lastTapTimeRef.current < 290) {
        lastTapTimeRef.current = 0;
        setZoom((z) => (z > 1.15 ? 1 : 1.75));
      } else {
        lastTapTimeRef.current = now;
      }
    }
  };

  // Single tap on reading stage in Read Mode toggles toolbars; double-click on desktop toggles zoom
  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, textarea')) return;
    const sel = window.getSelection()?.toString().trim();
    if (sel) return;
    setZoom((z) => (z > 1.15 ? 1 : 1.75));
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, textarea')) return;
    if (showDisplayPopover) setShowDisplayPopover(false);
    if (showMoreMenu) setShowMoreMenu(false);

    if (readMode) {
      const sel = window.getSelection()?.toString().trim();
      if (sel) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      if (scrollMode !== 'vertical') {
        if (relX < 0.22 && currentPage > 1) {
          goToPage(currentPage - 1);
          return;
        }
        if (relX > 0.78 && currentPage < numPages) {
          goToPage(currentPage + 1);
          return;
        }
      }
      setReadMode(false);
    }
  };

  const closeTopPopovers = () => {
    setShowDisplayPopover(false);
    setShowMoreMenu(false);
  };

  const toggleBottomTab = (tab: BottomToolTab) => {
    closeTopPopovers();
    setActiveBottomTab((prev) => (prev === tab ? 'none' : tab));
  };

  const stageBgClass =
    paperTone === 'dark'
      ? 'bg-[#111317]'
      : paperTone === 'sepia'
      ? 'bg-[#ECE1C8]'
      : 'bg-[#FFFFFF] sm:bg-[#F3F4F6]';

  const progressPct = numPages > 1 ? ((sliderPage - 1) / (numPages - 1)) * 100 : 100;

  const pageNumbers = useMemo(
    () => Array.from({ length: numPages }, (_, i) => i + 1),
    [numPages]
  );

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${book.title} PDF Reader`}
      className="fixed inset-0 z-[70] flex flex-col bg-[#1A1C20] text-white select-none"
    >
      {/* 1. DARK TOP NAVIGATION BAR */}
      {!readMode && (
        <header className="relative z-30 h-13 shrink-0 bg-[#1B1D21] border-b border-white/10 px-1.5 sm:px-3 flex items-center justify-between gap-1 text-white">
          {/* Left: Back button + Page Counter + Book title on desktop */}
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label={isSo ? 'Dib u noqo' : 'Back to library'}
              className="h-10 w-10 rounded-lg flex items-center justify-center text-white/90 hover:bg-white/10 active:bg-white/15 shrink-0 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setJumpInput(String(currentPage));
                setShowJumpDialog(true);
                closeTopPopovers();
              }}
              aria-label={isSo ? 'U bood bogga' : 'Jump to page'}
              className="h-8 px-2.5 rounded-md bg-white/10 hover:bg-white/15 font-mono text-xs font-semibold tabular-nums text-white shrink-0 transition-colors"
            >
              {numPages > 0 ? `${currentPage}/${numPages}` : '—'}
            </button>

            <span className="hidden md:inline-block ml-2 text-xs font-semibold text-white/80 truncate max-w-[260px] lg:max-w-[380px]">
              {book.title}
            </span>
          </div>

          {/* Right: Display Settings, Orientation, TOC, Share, More */}
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {/* Page Display & Layout Settings */}
            <button
              type="button"
              onClick={() => {
                setShowDisplayPopover((v) => !v);
                setShowMoreMenu(false);
              }}
              aria-label={isSo ? 'Habka muujinta bogga' : 'Page display and layout settings'}
              title={isSo ? 'Habka Muujinta' : 'Display & Layout'}
              className={`h-10 w-10 rounded-lg flex items-center justify-center transition-colors ${
                showDisplayPopover ? 'bg-[#079B62] text-white' : 'text-white/90 hover:bg-white/10'
              }`}
            >
              <LayoutGrid className="w-[18px] h-[18px]" />
            </button>

            {/* Reading Orientation / Rotate */}
            <button
              type="button"
              onClick={handleRotateAndOrientation}
              aria-label={isSo ? 'Rog bogga' : 'Rotate page orientation'}
              title={isSo ? 'Rog 90°' : 'Rotate 90°'}
              className="h-10 w-10 rounded-lg flex items-center justify-center text-white/90 hover:bg-white/10 transition-colors"
            >
              <RotateCw className="w-[18px] h-[18px]" />
            </button>

            {/* Table of Contents / Bookmarks / Notes Drawer */}
            <button
              type="button"
              onClick={() => {
                closeTopPopovers();
                setShowDrawer(true);
              }}
              aria-label={isSo ? 'Tusmada buugga' : 'Table of contents'}
              title={isSo ? 'Tusmada & Calaamadaha' : 'Table of Contents'}
              className={`h-10 w-10 rounded-lg flex items-center justify-center transition-colors ${
                showDrawer ? 'bg-[#079B62] text-white' : 'text-white/90 hover:bg-white/10'
              }`}
            >
              <List className="w-5 h-5" />
            </button>

            {/* Share */}
            <button
              type="button"
              onClick={handleShare}
              aria-label={isSo ? 'La wadaag' : 'Share document'}
              title={isSo ? 'La wadaag' : 'Share'}
              className="h-10 w-10 rounded-lg flex items-center justify-center text-white/90 hover:bg-white/10 transition-colors"
            >
              <Share2 className="w-[18px] h-[18px]" />
            </button>

            {/* More Options */}
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu((v) => !v);
                setShowDisplayPopover(false);
              }}
              aria-label={isSo ? 'Ikhtiyaaro dheeraad ah' : 'More options'}
              title={isSo ? 'Dheeraad' : 'More'}
              className={`h-10 w-10 rounded-lg flex items-center justify-center transition-colors ${
                showMoreMenu ? 'bg-white/20 text-white' : 'text-white/90 hover:bg-white/10'
              }`}
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          </div>

          {/* Display & Layout Settings Popover */}
          {showDisplayPopover && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-2 sm:right-4 top-14 w-[min(320px,calc(100vw-16px))] rounded-2xl bg-[#24262B] border border-white/12 shadow-2xl p-4 space-y-4 z-40 text-white"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white/90">
                  {isSo ? 'Habka Akhriska & Muujinta' : 'Page Display & Layout'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowDisplayPopover(false)}
                  className="p-1 rounded-md text-white/60 hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scroll Mode */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-white/60">
                  {isSo ? 'Nooca rogidda' : 'Reading Mode'}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'vertical', icon: ScrollText, label: isSo ? 'Toosan' : 'Vertical' },
                      { id: 'single', icon: FileText, label: isSo ? 'Hal bog' : 'Single' },
                      { id: 'horizontal', icon: Columns2, label: isSo ? 'Jiidid' : 'Swipe' },
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    const active = scrollMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setScrollMode(m.id)}
                        className={`py-2 px-2 rounded-xl text-[11px] font-semibold flex flex-col items-center gap-1 border transition-colors ${
                          active
                            ? 'bg-[#079B62] border-[#079B62] text-white'
                            : 'bg-white/5 border-white/10 text-white/75 hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Fit & Zoom */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-white/60">
                  <span>{isSo ? 'Cabbirka & Zoom' : 'Fit & Zoom'}</span>
                  <span className="font-mono tabular-nums text-white/90">{Math.round(zoom * 100)}%</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFitMode('width');
                      setZoom(1);
                    }}
                    className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                      fitMode === 'width'
                        ? 'bg-white text-[#18191C] border-white'
                        : 'bg-white/5 border-white/10 text-white/80 hover:bg-white/10'
                    }`}
                  >
                    {isSo ? 'Buuxi Ballaca' : 'Fit to Width'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFitMode('page');
                      setZoom(1);
                    }}
                    className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                      fitMode === 'page'
                        ? 'bg-white text-[#18191C] border-white'
                        : 'bg-white/5 border-white/10 text-white/80 hover:bg-white/10'
                    }`}
                  >
                    {isSo ? 'Buuxi Bogga' : 'Fit to Page'}
                  </button>
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                    aria-label="Zoom out"
                    className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/15 flex items-center justify-center shrink-0"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={50}
                    max={300}
                    step={5}
                    value={Math.round(zoom * 100)}
                    onChange={(e) => setZoom(Number(e.target.value) / 100)}
                    className="hilaac-pdf-slider flex-1 bg-white/20"
                  />
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
                    aria-label="Zoom in"
                    className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/15 flex items-center justify-center shrink-0"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Orientation Controls */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-white/60">
                  {isSo ? 'Jihada Akhriska' : 'Orientation'}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleToggleScreenOrientation('portrait')}
                    className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 ${
                      orientationHint === 'portrait'
                        ? 'bg-[#079B62] border-[#079B62] text-white'
                        : 'bg-white/5 border-white/10 text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>{isSo ? 'Taagan' : 'Portrait'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleScreenOrientation('landscape')}
                    className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 ${
                      orientationHint === 'landscape'
                        ? 'bg-[#079B62] border-[#079B62] text-white'
                        : 'bg-white/5 border-white/10 text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5 rotate-90" />
                    <span>{isSo ? 'Jiif' : 'Landscape'}</span>
                  </button>
                </div>
              </div>

              {/* Background Paper Tone */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-white/60">
                  {isSo ? 'Midabka Bogga' : 'Reading Background'}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'white', label: isSo ? 'Cad' : 'White', swatch: 'bg-white' },
                      { id: 'sepia', label: 'Sepia', swatch: 'bg-[#F3E7CD]' },
                      { id: 'dark', label: isSo ? 'Madow' : 'Night', swatch: 'bg-[#111317]' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setPaperTone(t.id)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 ${
                        paperTone === t.id
                          ? 'border-[#079B62] bg-[#079B62]/20 text-white'
                          : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full border border-white/40 ${t.swatch}`} />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* More Options Dropdown Menu */}
          {showMoreMenu && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-2 sm:right-3 top-14 w-56 rounded-xl bg-[#24262B] border border-white/12 shadow-2xl py-1.5 z-40 text-xs text-white"
            >
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  setShowSearchBar(true);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 text-left"
              >
                <Search className="w-4 h-4 text-white/75" />
                <span>{isSo ? 'Ka raadi PDF-ka' : 'Search inside PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  setJumpInput(String(currentPage));
                  setShowJumpDialog(true);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 text-left"
              >
                <Hash className="w-4 h-4 text-white/75" />
                <span>{isSo ? 'U bood bogga...' : 'Jump to page...'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  toggleBookmark(currentPage);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 text-left"
              >
                <Bookmark className={`w-4 h-4 ${isCurrentBookmarked ? 'text-[#079B62] fill-current' : 'text-white/75'}`} />
                <span>
                  {isCurrentBookmarked
                    ? isSo
                      ? 'Ka saar calaamadda boggan'
                      : 'Remove bookmark'
                    : isSo
                    ? 'Calaamadee boggan'
                    : 'Bookmark this page'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  handleToggleBrowserFullscreen();
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 text-left"
              >
                {isBrowserFullscreen ? (
                  <Minimize2 className="w-4 h-4 text-white/75" />
                ) : (
                  <Maximize2 className="w-4 h-4 text-white/75" />
                )}
                <span>
                  {isBrowserFullscreen
                    ? isSo
                      ? 'Ka bax shaashadda buuxda'
                      : 'Exit fullscreen'
                    : isSo
                    ? 'Shaashad buuxda'
                    : 'Fullscreen mode'}
                </span>
              </button>
              <div className="my-1 border-t border-white/10" />
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  handleDownloadPdf();
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 text-left"
              >
                <Download className="w-4 h-4 text-[#079B62]" />
                <span>{isSo ? 'Soo dejiso PDF' : 'Download PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  window.print();
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 text-left"
              >
                <Printer className="w-4 h-4 text-white/75" />
                <span>{isSo ? 'Daabac / Kaydi' : 'Print'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  setShowDocInfo(true);
                }}
                className="w-full px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-white/10 text-left"
              >
                <Info className="w-4 h-4 text-white/75" />
                <span>{isSo ? 'Macluumaadka buugga' : 'Document info'}</span>
              </button>
            </div>
          )}
        </header>
      )}

      {/* IN-PDF SEARCH BAR */}
      {showSearchBar && !readMode && (
        <div className="z-20 shrink-0 bg-[#23252A] border-b border-white/10 px-3 py-2 space-y-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runPdfSearch(searchQuery);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-white/50 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isSo ? 'Raadi erey ama jumlad gudaha PDF-ka...' : 'Search words or sentences in PDF...'}
                className="w-full h-9 rounded-lg bg-[#15171A] border border-white/15 pl-8 pr-3 text-xs text-white placeholder:text-white/40 focus:border-[#079B62] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!searchQuery.trim() || isSearching}
              className="h-9 px-3 rounded-lg bg-[#079B62] hover:bg-[#058152] disabled:opacity-40 text-xs font-bold shrink-0"
            >
              {isSearching ? `${searchProgress}%` : isSo ? 'Raadi' : 'Find'}
            </button>
            {searchMatches.length > 0 && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = (activeMatchIdx - 1 + searchMatches.length) % searchMatches.length;
                    setActiveMatchIdx(next);
                    goToPage(searchMatches[next].page);
                  }}
                  aria-label="Previous match"
                  className="h-8 w-8 rounded-md bg-white/10 hover:bg-white/15 flex items-center justify-center"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-mono text-[11px] tabular-nums text-white/80 px-1">
                  {activeMatchIdx + 1}/{searchMatches.length}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = (activeMatchIdx + 1) % searchMatches.length;
                    setActiveMatchIdx(next);
                    goToPage(searchMatches[next].page);
                  }}
                  aria-label="Next match"
                  className="h-8 w-8 rounded-md bg-white/10 hover:bg-white/15 flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                searchAbortRef.current.aborted = true;
                setIsSearching(false);
                setShowSearchBar(false);
                setSearchQuery('');
                setSearchMatches([]);
              }}
              aria-label="Close search"
              className="h-9 w-9 rounded-lg hover:bg-white/10 flex items-center justify-center text-white/70 hover:text-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </form>

          {searchMatches.length > 0 && (
            <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
              {searchMatches.slice(0, 40).map((m, idx) => (
                <button
                  key={`${m.page}-${idx}`}
                  type="button"
                  onClick={() => {
                    setActiveMatchIdx(idx);
                    goToPage(m.page);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] flex items-start gap-2 transition-colors ${
                    idx === activeMatchIdx ? 'bg-[#079B62]/25 text-white' : 'bg-white/5 text-white/80 hover:bg-white/10'
                  }`}
                >
                  <span className="font-mono font-bold text-[#34D399] shrink-0 tabular-nums">
                    p.{m.page}
                  </span>
                  <span className="line-clamp-1 flex-1">{m.snippet}</span>
                  <span className="font-mono text-[10px] text-white/50 shrink-0">×{m.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. READING VIEWPORT STAGE (WHITE READING BACKGROUND BY DEFAULT) */}
      <div
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={handleStageClick}
        onDoubleClick={handleStageDoubleClick}
        className={`relative flex-1 overflow-auto overscroll-contain transition-colors duration-200 ${stageBgClass}`}
      >
        {loadingDoc ? (
          <div className="h-full min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-600 px-6">
            <Loader2 className="w-7 h-7 animate-spin text-[#079B62]" />
            <div className="text-sm font-semibold text-[#10234B]">
              {isSo ? 'Furaya buugga PDF...' : 'Opening PDF book...'}
            </div>
            <div className="text-xs text-slate-500 text-center max-w-xs truncate">{book.title}</div>
          </div>
        ) : loadError ? (
          <div className="h-full min-h-[60vh] flex flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="max-w-sm rounded-2xl bg-white border border-slate-200 shadow-sm p-6 space-y-3">
              <FileText className="w-8 h-8 text-red-500 mx-auto" />
              <p className="text-sm font-bold text-slate-900">
                {isSo ? 'PDF-ka lama furi karin' : 'Unable to open PDF'}
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">{loadError}</p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  {isSo ? 'Dib u noqo' : 'Go Back'}
                </button>
                {book.pdfUrl && (
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="px-4 py-2 rounded-lg bg-[#079B62] text-xs font-bold text-white hover:bg-[#058152]"
                  >
                    {isSo ? 'Soo dejiso' : 'Download'}
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : pdfDoc && pdfjsLib ? (
          scrollMode === 'vertical' ? (
            <div className="min-w-full w-fit mx-auto py-3 sm:py-5 px-1.5 sm:px-5 flex flex-col items-center gap-3 sm:gap-4">
              {pageNumbers.map((pageNum) => {
                const inWindow = pageNum >= visibleRange[0] && pageNum <= visibleRange[1];
                return (
                  <PdfPageCanvas
                    key={pageNum}
                    pdfDoc={pdfDoc}
                    pdfjsLib={pdfjsLib}
                    pageNumber={pageNum}
                    targetWidth={computePageWidth(pageNum)}
                    aspectRatio={getEffectiveRatio(pageNum)}
                    rotation={rotation}
                    shouldRender={inWindow}
                    paperTone={paperTone}
                    bitmapCache={bitmapCacheRef.current}
                    searchQuery={showSearchBar ? searchQuery : ''}
                    isBookmarked={bookmarks.some((b) => b.page === pageNum)}
                    annotationCount={annotationCountByPage[pageNum] || 0}
                    onMeasureRatio={handleMeasureRatio}
                    onToggleBookmark={toggleBookmark}
                    onOpenPageAnnotations={() => {
                      setDrawerTab('notes');
                      setShowDrawer(true);
                    }}
                    registerPageElement={registerPageElement}
                  />
                );
              })}
            </div>
          ) : (
            /* Single-Page & Horizontal Page-Swiping Mode */
            <div className="min-h-full min-w-full w-fit mx-auto py-3 sm:py-6 px-2 sm:px-6 flex flex-col items-center justify-center relative">
              <PdfPageCanvas
                key={currentPage}
                pdfDoc={pdfDoc}
                pdfjsLib={pdfjsLib}
                pageNumber={currentPage}
                targetWidth={computePageWidth(currentPage)}
                aspectRatio={getEffectiveRatio(currentPage)}
                rotation={rotation}
                shouldRender={true}
                paperTone={paperTone}
                bitmapCache={bitmapCacheRef.current}
                searchQuery={showSearchBar ? searchQuery : ''}
                isBookmarked={isCurrentBookmarked}
                annotationCount={annotationCountByPage[currentPage] || 0}
                onMeasureRatio={handleMeasureRatio}
                onToggleBookmark={toggleBookmark}
                onOpenPageAnnotations={() => {
                  setDrawerTab('notes');
                  setShowDrawer(true);
                }}
              />

              {/* Side tap arrows for desktop/mouse navigation in single/swipe mode */}
              {!readMode && numPages > 1 && (
                <>
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      goToPage(currentPage - 1);
                    }}
                    aria-label={isSo ? 'Bogga hore' : 'Previous page'}
                    className="hidden sm:flex fixed left-4 top-1/2 -translate-y-1/2 z-20 h-11 w-11 rounded-full bg-[#1B1D21]/80 hover:bg-[#1B1D21] disabled:opacity-25 text-white items-center justify-center shadow-lg transition-all"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    disabled={currentPage >= numPages}
                    onClick={(e) => {
                      e.stopPropagation();
                      goToPage(currentPage + 1);
                    }}
                    aria-label={isSo ? 'Bogga xiga' : 'Next page'}
                    className="hidden sm:flex fixed right-4 top-1/2 -translate-y-1/2 z-20 h-11 w-11 rounded-full bg-[#1B1D21]/80 hover:bg-[#1B1D21] disabled:opacity-25 text-white items-center justify-center shadow-lg transition-all"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          )
        ) : null}

        {/* Floating Native Text Selection Action Bar */}
        {selectedText && !readMode && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-28 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 rounded-full bg-[#1B1D21] border border-white/15 shadow-2xl px-2 py-1.5 text-xs font-semibold text-white"
          >
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(selectedText);
                  showToast(isSo ? 'Qoraalka waa la koobiyay.' : 'Copied selected text.');
                } catch {
                  showToast(isSo ? 'Koobiyeyntu ma suuroobin.' : 'Unable to copy.');
                }
                window.getSelection()?.removeAllRanges();
                setSelectedText('');
              }}
              className="px-3 py-1 rounded-full hover:bg-white/12 inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{isSo ? 'Koobi' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setHighlightQuote(selectedText);
                setActiveBottomTab('annotate');
              }}
              className="px-3 py-1 rounded-full bg-[#079B62] hover:bg-[#058152] inline-flex items-center gap-1.5"
            >
              <Highlighter className="w-3.5 h-3.5" />
              <span>{isSo ? 'Calaamadee' : 'Highlight'}</span>
            </button>
          </div>
        )}

        {/* Distraction-Free Read Mode Minimal Corner Controls */}
        {readMode && numPages > 0 && (
          <div className="fixed bottom-4 inset-x-4 z-30 flex items-center justify-between pointer-events-none">
            <div className="pointer-events-auto rounded-full bg-[#1B1D21]/80 backdrop-blur-sm text-white px-3 py-1.5 font-mono text-[11px] font-semibold tabular-nums shadow-md">
              {currentPage}/{numPages}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setReadMode(false);
              }}
              className="pointer-events-auto rounded-full bg-[#1B1D21]/85 hover:bg-[#1B1D21] backdrop-blur-sm text-white px-3.5 py-1.5 text-xs font-semibold shadow-md inline-flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5 text-[#34D399]" />
              <span>{isSo ? 'Muuji Qalabka' : 'Show Controls'}</span>
            </button>
          </div>
        )}

        {/* Toast Notification */}
        {toast && (
          <div
            role="status"
            className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#1B1D21]/95 border border-white/15 px-4 py-2 text-xs font-semibold text-white shadow-xl whitespace-nowrap max-w-[92vw] truncate"
          >
            {toast}
          </div>
        )}
      </div>

      {/* 3. BOTTOM CONTEXTUAL TOOL SHEETS (Edit / Annotate / Convert / Tools) */}
      {!readMode && activeBottomTab !== 'none' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="z-30 shrink-0 bg-[#23252A] border-t border-white/12 px-4 py-3.5 text-white max-h-[44vh] overflow-y-auto"
        >
          <div className="max-w-2xl mx-auto">
            {activeBottomTab === 'edit' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">
                    {isSo ? `Wax ka beddelka — Bogga ${currentPage}` : `Quick Edit — Page ${currentPage}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveBottomTab('none')}
                    className="p-1 text-white/60 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setActiveBottomTab('annotate')}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <PenLine className="w-4 h-4 text-[#34D399]" />
                    <span>{isSo ? 'Ku dar Qoraal' : 'Add Note'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleBookmark(currentPage)}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <Bookmark className={`w-4 h-4 ${isCurrentBookmarked ? 'text-[#079B62] fill-current' : 'text-amber-400'}`} />
                    <span>{isCurrentBookmarked ? (isSo ? 'Ka saar' : 'Bookmarked') : isSo ? 'Calaamadee' : 'Bookmark'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyCurrentPageText}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <Copy className="w-4 h-4 text-sky-400" />
                    <span>{isSo ? 'Koobi Bogga' : 'Copy Text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRotateAndOrientation}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <RotateCw className="w-4 h-4 text-purple-300" />
                    <span>{isSo ? 'Rog 90°' : 'Rotate 90°'}</span>
                  </button>
                </div>
              </div>
            )}

            {activeBottomTab === 'annotate' && (
              <form onSubmit={handleSaveHighlight} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Highlighter className="w-4 h-4 text-amber-400" />
                    <span className="text-xs font-bold">
                      {isSo ? `Calaamadee & Xusuus-qor (Bogga ${currentPage})` : `Highlight & Note (Page ${currentPage})`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerTab('notes');
                        setShowDrawer(true);
                      }}
                      className="text-[11px] font-semibold text-[#34D399] hover:underline"
                    >
                      {isSo ? `Eeg (${bookAnnotations.length})` : `View All (${bookAnnotations.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveBottomTab('none')}
                      className="p-1 text-white/60 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <textarea
                  rows={2}
                  required
                  value={highlightQuote}
                  onChange={(e) => setHighlightQuote(e.target.value)}
                  placeholder={
                    isSo
                      ? 'Ka dooro qoraal bogga PDF-ka ama halkan ku qor jumlad muhiim ah...'
                      : 'Select text directly on the PDF page or type a key sentence here...'
                  }
                  className="w-full rounded-xl bg-[#15171A] border border-white/15 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-[#079B62] focus:outline-none"
                />

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={marginNote}
                    onChange={(e) => setMarginNote(e.target.value)}
                    placeholder={isSo ? 'Faallo / xusuus-qor (ikhtiyaari)...' : 'Add personal note (optional)...'}
                    className="flex-1 h-9 rounded-lg bg-[#15171A] border border-white/15 px-3 text-xs text-white placeholder:text-white/40 focus:border-[#079B62] focus:outline-none"
                  />
                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: 'amber', swatch: 'bg-amber-400' },
                          { id: 'emerald', swatch: 'bg-emerald-500' },
                          { id: 'navy', swatch: 'bg-sky-500' },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setHighlightColor(c.id)}
                          aria-label={`Highlight color ${c.id}`}
                          className={`w-6 h-6 rounded-full ${c.swatch} flex items-center justify-center ${
                            highlightColor === c.id ? 'ring-2 ring-white ring-offset-2 ring-offset-[#23252A]' : 'opacity-70'
                          }`}
                        >
                          {highlightColor === c.id && <Check className="w-3 h-3 text-slate-950" />}
                        </button>
                      ))}
                    </div>
                    <button
                      type="submit"
                      disabled={!highlightQuote.trim() || savingNote || !onSaveAnnotation}
                      className="h-9 px-4 rounded-lg bg-[#079B62] hover:bg-[#058152] disabled:opacity-40 text-xs font-bold text-white"
                    >
                      {savingNote ? '...' : isSo ? 'Kaydi' : 'Save'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {activeBottomTab === 'convert' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">
                    {isSo ? 'U Beddel & Soo Saar (Export)' : 'Convert & Export'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveBottomTab('none')}
                    className="p-1 text-white/60 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={handleExportPagePng}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold text-center"
                  >
                    <FileImage className="w-4 h-4 text-sky-400" />
                    <span>{isSo ? 'Bogga → PNG' : 'Page to PNG'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPageTxt}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold text-center"
                  >
                    <FileText className="w-4 h-4 text-amber-400" />
                    <span>{isSo ? 'Bogga → TXT' : 'Page to TXT'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportNotesMarkdown}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold text-center"
                  >
                    <FileDown className="w-4 h-4 text-[#34D399]" />
                    <span>{isSo ? 'Xusuus → MD' : 'Notes to MD'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold text-center"
                  >
                    <Printer className="w-4 h-4 text-white/80" />
                    <span>{isSo ? 'Daabac PDF' : 'Print PDF'}</span>
                  </button>
                </div>
              </div>
            )}

            {activeBottomTab === 'tools' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">
                    {isSo ? 'Qalabka PDF-ka' : 'Reading Tools'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveBottomTab('none')}
                    className="p-1 text-white/60 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveBottomTab('none');
                      setShowSearchBar(true);
                    }}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <Search className="w-4 h-4 text-[#34D399]" />
                    <span>{isSo ? 'Raadi' : 'Search'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveBottomTab('none');
                      setJumpInput(String(currentPage));
                      setShowJumpDialog(true);
                    }}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <Hash className="w-4 h-4 text-sky-400" />
                    <span>{isSo ? 'U bood' : 'Go to Page'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveBottomTab('none');
                      setDrawerTab('bookmarks');
                      setShowDrawer(true);
                    }}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <Bookmark className="w-4 h-4 text-amber-400" />
                    <span>{isSo ? 'Calaamad' : 'Bookmarks'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <RefreshCw className="w-4 h-4 text-white/80" />
                    <span>{isSo ? '100% Zoom' : 'Reset Zoom'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleBrowserFullscreen}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    {isBrowserFullscreen ? (
                      <Minimize2 className="w-4 h-4 text-purple-300" />
                    ) : (
                      <Maximize2 className="w-4 h-4 text-purple-300" />
                    )}
                    <span>{isSo ? 'Shaashad' : 'Fullscreen'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 flex flex-col items-center gap-1.5 font-semibold"
                  >
                    <Download className="w-4 h-4 text-[#079B62]" />
                    <span>{isSo ? 'Soo dejiso' : 'Download'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. DARK BOTTOM READING TOOLBAR */}
      {!readMode && (
        <footer className="relative z-30 shrink-0 bg-[#1B1D21] border-t border-white/10 pb-safe">
          {/* Tier 1: Progress Slider + Page Counter */}
          {numPages > 0 && (
            <div className="px-3 sm:px-5 pt-2.5 pb-1.5 flex items-center gap-2.5 max-w-4xl mx-auto">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => goToPage(currentPage - 1)}
                aria-label={isSo ? 'Bogga hore' : 'Previous page'}
                className="h-7 w-7 rounded-md flex items-center justify-center text-white/75 hover:bg-white/10 disabled:opacity-30 shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="relative flex-1 flex items-center">
                {isScrubbing && (
                  <div
                    className="pointer-events-none absolute -top-9 -translate-x-1/2 rounded-md bg-[#079B62] px-2.5 py-1 font-mono text-[11px] font-bold text-white shadow-lg tabular-nums whitespace-nowrap"
                    style={{ left: `${Math.min(96, Math.max(4, progressPct))}%` }}
                  >
                    {sliderPage} / {numPages}
                  </div>
                )}
                <input
                  type="range"
                  min={1}
                  max={Math.max(1, numPages)}
                  value={sliderPage}
                  aria-label={isSo ? 'Horumarka akhriska' : 'Reading progress slider'}
                  onMouseDown={() => setIsScrubbing(true)}
                  onTouchStart={() => setIsScrubbing(true)}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setSliderPage(next);
                  }}
                  onMouseUp={() => {
                    setIsScrubbing(false);
                    goToPage(sliderPage, 'auto');
                  }}
                  onTouchEnd={() => {
                    setIsScrubbing(false);
                    goToPage(sliderPage, 'auto');
                  }}
                  onKeyUp={() => {
                    goToPage(sliderPage, 'auto');
                  }}
                  style={{
                    background: `linear-gradient(to right, #079B62 ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                  }}
                  className="hilaac-pdf-slider w-full"
                />
              </div>

              <button
                type="button"
                disabled={currentPage >= numPages}
                onClick={() => goToPage(currentPage + 1)}
                aria-label={isSo ? 'Bogga xiga' : 'Next page'}
                className="h-7 w-7 rounded-md flex items-center justify-center text-white/75 hover:bg-white/10 disabled:opacity-30 shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <span className="font-mono text-[11px] font-semibold tabular-nums text-white/75 min-w-[54px] text-right shrink-0">
                {sliderPage}/{numPages}
              </span>
            </div>
          )}

          {/* Tier 2: 5 Primary Action Tabs (Edit · Read · Annotate · Convert · Tools) */}
          <nav
            aria-label="PDF Reader Tools"
            className="grid grid-cols-5 gap-0.5 px-1.5 py-1 max-w-4xl mx-auto"
          >
            <button
              type="button"
              onClick={() => toggleBottomTab('edit')}
              className={`min-h-[46px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                activeBottomTab === 'edit' ? 'text-[#34D399] bg-white/8' : 'text-white/80 hover:bg-white/5'
              }`}
            >
              <PenLine className="w-[18px] h-[18px]" />
              <span>{isSo ? 'Wax ka beddel' : 'Edit'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveBottomTab('none');
                closeTopPopovers();
                setReadMode(true);
                showToast(
                  isSo
                    ? 'Habka Akhriska: Taabo bogga si aad u soo celiso qalabka.'
                    : 'Read Mode active · Tap page to show controls.'
                );
              }}
              className="min-h-[46px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-white/80 hover:bg-white/5 transition-colors"
            >
              <BookOpen className="w-[18px] h-[18px]" />
              <span>{isSo ? 'Akhri' : 'Read'}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleBottomTab('annotate')}
              className={`min-h-[46px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                activeBottomTab === 'annotate' ? 'text-[#34D399] bg-white/8' : 'text-white/80 hover:bg-white/5'
              }`}
            >
              <Highlighter className="w-[18px] h-[18px]" />
              <span>{isSo ? 'Calaamadee' : 'Annotate'}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleBottomTab('convert')}
              className={`min-h-[46px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                activeBottomTab === 'convert' ? 'text-[#34D399] bg-white/8' : 'text-white/80 hover:bg-white/5'
              }`}
            >
              <Sparkles className="w-[18px] h-[18px]" />
              <span>{isSo ? 'U Beddel' : 'Convert'}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleBottomTab('tools')}
              className={`min-h-[46px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                activeBottomTab === 'tools' ? 'text-[#34D399] bg-white/8' : 'text-white/80 hover:bg-white/5'
              }`}
            >
              <Wrench className="w-[18px] h-[18px]" />
              <span>{isSo ? 'Qalabka' : 'Tools'}</span>
            </button>
          </nav>
        </footer>
      )}

      {/* 5. SLIDE-OVER DRAWER: TABLE OF CONTENTS / BOOKMARKS / ANNOTATIONS */}
      {showDrawer && (
        <div
          onClick={() => setShowDrawer(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex justify-end"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-[min(360px,88vw)] h-full bg-[#1F2126] border-l border-white/10 shadow-2xl flex flex-col text-white"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{book.title}</div>
                <div className="text-[11px] text-white/55 font-mono tabular-nums">
                  {currentPage}/{numPages || '—'} {isSo ? 'bog' : 'pages'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDrawer(false)}
                aria-label="Close drawer"
                className="h-8 w-8 rounded-lg hover:bg-white/10 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 p-2 border-b border-white/10 bg-[#181A1E]">
              {(
                [
                  { id: 'toc', label: isSo ? 'Tusmo' : 'Contents' },
                  { id: 'bookmarks', label: `${isSo ? 'Calaamad' : 'Bookmarks'} (${bookmarks.length})` },
                  { id: 'notes', label: `${isSo ? 'Xusuus' : 'Notes'} (${bookAnnotations.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDrawerTab(t.id)}
                  className={`py-2 px-2 rounded-lg text-[11px] font-semibold truncate transition-colors ${
                    drawerTab === t.id ? 'bg-[#079B62] text-white' : 'text-white/65 hover:bg-white/8'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {drawerTab === 'toc' &&
                (outline.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-2 text-white/60">
                    <List className="w-6 h-6 mx-auto opacity-50" />
                    <p className="text-xs font-semibold text-white/80">
                      {isSo ? 'Tusmo ku dhex jirta PDF-kan ma jirto' : 'No embedded table of contents'}
                    </p>
                    <p className="text-[11px] leading-relaxed">
                      {isSo
                        ? 'Adeegso slider-ka hoose, raadinta, ama "U bood bogga" si aad degdeg ugu guurto.'
                        : 'Use the bottom slider, Search, or Jump to Page to navigate quickly.'}
                    </p>
                  </div>
                ) : (
                  outline.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!item.pageNumber}
                      onClick={() => {
                        if (item.pageNumber) {
                          goToPage(item.pageNumber);
                          setShowDrawer(false);
                        }
                      }}
                      style={{ paddingLeft: `${10 + item.level * 14}px` }}
                      className={`w-full pr-2.5 py-2 rounded-lg text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                        item.pageNumber === currentPage
                          ? 'bg-[#079B62]/25 text-[#34D399] font-bold'
                          : 'text-white/85 hover:bg-white/8'
                      }`}
                    >
                      <span className="truncate">{item.title}</span>
                      {item.pageNumber && (
                        <span className="font-mono text-[11px] text-white/50 tabular-nums shrink-0">
                          {item.pageNumber}
                        </span>
                      )}
                    </button>
                  ))
                ))}

              {drawerTab === 'bookmarks' && (
                <>
                  <button
                    type="button"
                    onClick={() => toggleBookmark(currentPage)}
                    className="w-full mb-2 py-2 px-3 rounded-xl bg-[#079B62] hover:bg-[#058152] text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>
                      {isCurrentBookmarked
                        ? isSo
                          ? `Ka saar bogga ${currentPage}`
                          : `Remove page ${currentPage} bookmark`
                        : isSo
                        ? `Calaamadee bogga ${currentPage}`
                        : `Bookmark page ${currentPage}`}
                    </span>
                  </button>
                  {bookmarks.length === 0 ? (
                    <div className="py-8 text-center text-xs text-white/55">
                      {isSo ? 'Weli bog laguma calaamadeyn.' : 'No bookmarks saved yet.'}
                    </div>
                  ) : (
                    bookmarks.map((b) => (
                      <div
                        key={b.page}
                        className="rounded-xl bg-white/6 px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            goToPage(b.page);
                            setShowDrawer(false);
                          }}
                          className="flex-1 text-left min-w-0"
                        >
                          <div className="text-xs font-bold text-white truncate">{b.label}</div>
                          <div className="text-[10px] text-white/50 font-mono tabular-nums">
                            {isSo ? 'Bogga' : 'Page'} {b.page} · {b.createdAt}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleBookmark(b.page)}
                          aria-label={`Delete bookmark page ${b.page}`}
                          className="p-1.5 rounded-md text-white/50 hover:text-red-400 hover:bg-white/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </>
              )}

              {drawerTab === 'notes' &&
                (bookAnnotations.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-2 text-white/60">
                    <Highlighter className="w-6 h-6 mx-auto opacity-50" />
                    <p className="text-xs font-semibold text-white/80">
                      {isSo ? 'Weli xusuus-qor ma jiro' : 'No highlights or notes yet'}
                    </p>
                    <p className="text-[11px]">
                      {isSo
                        ? 'Dooro qoraal bogga ama taabo "Calaamadee" hoose.'
                        : 'Select text on a page or tap Annotate below.'}
                    </p>
                  </div>
                ) : (
                  bookAnnotations.map((ann) => {
                    const pNum = parsePageFromAnnotationTitle(ann.pageTitle);
                    const dotColor =
                      ann.color === 'emerald'
                        ? 'bg-emerald-400'
                        : ann.color === 'amber' || ann.color === 'rose'
                        ? 'bg-amber-400'
                        : 'bg-sky-400';
                    return (
                      <div
                        key={ann.id}
                        className="rounded-xl bg-white/6 border border-white/8 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (pNum) {
                                goToPage(pNum);
                                setShowDrawer(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold text-[#34D399] hover:underline"
                          >
                            <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                            <span>{ann.pageTitle}</span>
                          </button>
                          {onDeleteAnnotation && (
                            <button
                              type="button"
                              onClick={() => onDeleteAnnotation(ann.id)}
                              aria-label="Delete annotation"
                              className="p-1 text-white/45 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-white/90 leading-relaxed select-text">
                          “{ann.highlightText}”
                        </p>
                        {ann.note && (
                          <p className="text-[11px] text-white/65 border-t border-white/8 pt-1.5">
                            {ann.note}
                          </p>
                        )}
                      </div>
                    );
                  })
                ))}
            </div>
          </aside>
        </div>
      )}

      {/* 6. JUMP TO PAGE MODAL */}
      {showJumpDialog && (
        <div
          onClick={() => setShowJumpDialog(false)}
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(jumpInput);
              if (Number.isFinite(n) && n >= 1 && n <= Math.max(1, numPages)) {
                goToPage(n, 'auto');
                setShowJumpDialog(false);
              }
            }}
            className="w-full max-w-xs rounded-2xl bg-[#24262B] border border-white/12 p-5 shadow-2xl space-y-4 text-white"
          >
            <div className="text-sm font-bold">
              {isSo ? 'U Bood Bogga' : 'Jump to Page'}
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] text-white/60 block">
                {isSo ? `Geli lambar u dhexeeya 1 ilaa ${numPages}` : `Enter a page number (1 – ${numPages})`}
              </label>
              <input
                type="number"
                autoFocus
                min={1}
                max={Math.max(1, numPages)}
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
                className="w-full h-11 rounded-xl bg-[#15171A] border border-white/15 px-3 font-mono text-base font-bold text-center text-white focus:border-[#079B62] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowJumpDialog(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white/75 hover:bg-white/10"
              >
                {isSo ? 'Jooji' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#079B62] hover:bg-[#058152] text-xs font-bold text-white"
              >
                {isSo ? 'Tag' : 'Go'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 7. DOCUMENT INFO MODAL */}
      {showDocInfo && (
        <div
          onClick={() => setShowDocInfo(false)}
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#24262B] border border-white/12 p-5 shadow-2xl space-y-3 text-white text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">{isSo ? 'Macluumaadka PDF-ka' : 'Document Info'}</span>
              <button
                type="button"
                onClick={() => setShowDocInfo(false)}
                className="p-1 text-white/60 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="space-y-2 text-white/80">
              <div className="flex justify-between gap-4 border-b border-white/8 pb-1.5">
                <dt className="text-white/50">{isSo ? 'Cinwaanka' : 'Title'}</dt>
                <dd className="text-right font-semibold">{docMeta.title || book.title}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-white/8 pb-1.5">
                <dt className="text-white/50">{isSo ? 'Qoraaga' : 'Author'}</dt>
                <dd className="text-right">{docMeta.author || book.author}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-white/8 pb-1.5">
                <dt className="text-white/50">{isSo ? 'Maaddada' : 'Subject'}</dt>
                <dd className="text-right">{book.subject}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-white/8 pb-1.5">
                <dt className="text-white/50">{isSo ? 'Bogagga' : 'Pages'}</dt>
                <dd className="text-right font-mono tabular-nums">{numPages}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-white/8 pb-1.5">
                <dt className="text-white/50">{isSo ? 'Bogga hadda' : 'Last Read'}</dt>
                <dd className="text-right font-mono tabular-nums">
                  {currentPage} ({Math.round((currentPage / Math.max(1, numPages)) * 100)}%)
                </dd>
              </div>
              {docMeta.fileSizeBytes && (
                <div className="flex justify-between gap-4">
                  <dt className="text-white/50">{isSo ? 'Cabbirka' : 'File Size'}</dt>
                  <dd className="text-right font-mono tabular-nums">
                    {(docMeta.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
};

/* Compact inline launch card displayed inside ReaderAndBooksView when full-screen reader is closed */
interface InAppPdfViewerProps {
  book: HealthBook;
  paperTheme: 'white' | 'sepia' | 'dark';
  language: AppLanguage;
  initialPage?: number;
  totalPages?: number;
  onOpenFullScreen: () => void;
}

export const InAppPdfViewer: React.FC<InAppPdfViewerProps> = ({
  book,
  paperTheme,
  language,
  initialPage = 1,
  totalPages,
  onOpenFullScreen,
}) => {
  const isSo = language === 'so';
  const cardBg =
    paperTheme === 'dark'
      ? 'bg-[#10234B] border-[#1E2E4D] text-[#E2E8F0]'
      : paperTheme === 'sepia'
      ? 'bg-[#F4EAD2] border-[#E4D5B7] text-[#3B2C1A]'
      : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#10234B]';

  return (
    <div className={`mt-4 rounded-[14px] border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${cardBg}`}>
      <div className="flex items-start gap-3 min-w-0">
        <div className="h-11 w-11 rounded-xl bg-[#1B1D21] text-white flex items-center justify-center shrink-0 shadow-sm">
          <FileText className="w-5 h-5 text-[#34D399]" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-display font-extrabold truncate">
            {isSo ? 'Akhristaha Buugga PDF (Shaashad Buuxda)' : 'Full-Screen PDF Book Reader'}
          </div>
          <p className="mt-0.5 text-xs opacity-80 leading-relaxed">
            {totalPages
              ? isSo
                ? `Halkii aad joogtay: Bogga ${initialPage}/${totalPages} · Scroll toosan, zoom, raadin, calaamadeyn & xusuus-qor.`
                : `Resume at Page ${initialPage}/${totalPages} · Vertical scroll, zoom, search, bookmarks & highlights.`
              : isSo
              ? `Ka bilow Bogga ${initialPage} · Scroll toosan, double-tap zoom, raadin, tusmo & xusuus-qor.`
              : `Resume at Page ${initialPage} · Smooth vertical scroll, double-tap zoom, search, TOC & notes.`}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenFullScreen}
          className="min-h-[42px] px-4 py-2 rounded-[10px] bg-[#079B62] hover:bg-[#058152] text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors w-full sm:w-auto"
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span>
            {initialPage > 1
              ? isSo
                ? `Sii Wad (Bogga ${initialPage})`
                : `Continue (Page ${initialPage})`
              : isSo
              ? 'Fur Buugga PDF'
              : 'Open PDF Reader'}
          </span>
        </button>
      </div>
    </div>
  );
};
