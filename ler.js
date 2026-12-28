// LER javascript
import { makeBook } from './foliate-js/view.js';
import * as CFI from './foliate-js/epubcfi.js';

const DB_NAME = 'ler-books';
const DB_VERSION = 6;
const STORE_BOOKS_NAME = 'epubs';
const STORE_METADATA_NAME = 'metadata';
const STORE_COVERS_NAME = 'covers';
const STORE_BOOKMARKS_NAME = 'bookmarks';
const STORE_TAGS_NAME = 'tags';
const STORE_BOOK_TAGS_NAME = 'book_tags';
const UNTAGGED_TAG_FILTER = 'untagged';
const LER_CBZ_METADATA_FILENAME = 'ler-metadata.json';
const CBZ_FIT_MODE_STORAGE_KEY = 'ler-cbz-fit-mode';

let db;
let currentBook;
let currentView = null;
let epubDocIndices = new WeakMap();
let currentEpubOpenId = 0;
let currentCbzTaskId = 256;
let currentBookId = null;
let currentBookType = null;
let currentBookDirection = 'ltr';
let rawEpubBookDir = null;
let currentDirectionOverride = null;
let currentWritingModeOverride = null;
let currentResetTextFlow = false;
let currentEpubColumnMode = 'auto';
let currentBookLanguage = 'en-US'; // Default language for TTS
let currentFontSize = 100;
let currentLineHeight = 1.5;
let currentFont = 'sans-serif';
let isDarkMode = false;
let controlsTimer = null;
let isClosing = false;
let comicBookPages = [];
let currentComicPage = 0;
let pagesCurrentlyDisplayed = 1;
let soloPageExceptions = [];
let soloPageAlignments = {};
let currentComicSpreadCanPair = false;
let currentCbzFitMode = 'page'; // 'page' | 'height'
let cbzPanOffsets = [0];
let cbzPanIndex = 0;
const CBZ_ZOOM_MIN = 1;
const CBZ_ZOOM_MAX = 4;
const CBZ_ZOOM_SNAP_THRESHOLD = 1.05;
const CBZ_DOUBLE_TAP_SCALE = 2;
const CBZ_DOUBLE_TAP_MS = 300;
const CBZ_DOUBLE_TAP_DIST = 32;
let cbzZoomScale = 1;
let cbzZoomTx = 0;
let cbzZoomTy = 0;
let cbzStageBaseWidth = 0;
let cbzStageBaseHeight = 0;
let cbzPinchState = null;
let cbzZoomPanState = null;
let cbzMousePanState = null;
let cbzSuppressNextMouseClick = false;
let cbzLastTap = null;
let comicInfoTocEntries = [];
let cbzTocBookmarkEntries = [];
let removedCbzTocPages = new Set();
let isEditingCbzToc = false;
let bakedCbzComicInfoState = null;
let cbzComicInfoCheckToken = 0;
let synth = window.speechSynthesis;
let currentUtterance = null;
let isAutoReading = false;
let isTTSPaused = false;
let ttsRate = 1.0;
let ttsPitch = 1.0;
let ttsSpeakToken = 0;
let ttsPageTurnTimer = null;
let ttsWakeLock = null;
let ttsWakeLockRequestToken = 0;
let isSelectionModeActive = false;
let selectedBookIds = new Set();
let forceSimpleNext = true;
let activeCoverObjectUrls = [];
let activeBookmarkThumbUrls = [];
let activeEndOfBookThumbUrls = [];
let endOfBookRenderToken = 0;
let currentPageBookmarkTaskId = 0;
let currentProgressMarkerTaskId = 0;
let coverObserver = new IntersectionObserver((entries, observer) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      const cover = entry.target;
      observer.unobserve(cover);
      const bookId = parseInt(cover.dataset.bookId, 10);
      if (!Number.isNaN(bookId)) {
        loadCoverForTile(bookId, cover);
      }
    }
  });
}, {
  rootMargin: '200px 0px'
});
let currentBookOffset = 0;
const BOOKS_PER_PAGE = 20;
let isLoadingBooks = false;
let currentDisplayBooksTaskId = 0;
let titleSearchDebounceTimer = null;
let isComposingTitleSearch = false;
const MAX_JUMP_HISTORY = 20;
const MIN_PX_PER_TOC_MARKER = 16;
let jumpBackStack = [];
let jumpForwardStack = [];
let sliderJumpRecorded = false;
let sliderStartValue = null;
let isApplyingJumpHistory = false;
let currentSliderInputHandler = null;

let rubyMRUCache = new Map();
const MAX_RUBY_CACHE_SIZE = 200;
let currentChunks = [];
let currentChunkIndex = 0;

function setupScrollObserver() {
  const trigger = document.getElementById('infinite-scroll-trigger');
  const bookGrid = document.getElementById('book-grid');
  const scrollObserver = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && !isLoadingBooks) {
      displayBooks(true); // Pass true to append books
    }
  }, {
    root: bookGrid,
    threshold: 0.1
  });
  scrollObserver.observe(trigger);
}


const TOP_CONTROL_TOUCH_RATIO = 0.2;
const CONTROLS_TOUCH_GUARD_MS = 500;
const CONTROLS_DESKTOP_HIDE_MS = 3000;
const CONTROLS_MOUSE_LEAVE_HIDE_MS = 1500;
let isTouchDevice = false;
let lastTouchTime = 0;
let touchStartPos = null;
let isPointerInControls = false;
let controlsAwaitingNewTouch = false;
let controlsTouchGuardTimer = null;

function armControlsTouchGuard() {
  controlsAwaitingNewTouch = true;
  clearTimeout(controlsTouchGuardTimer);
  controlsTouchGuardTimer = setTimeout(() => {
    controlsAwaitingNewTouch = false;
    controlsTouchGuardTimer = null;
  }, CONTROLS_TOUCH_GUARD_MS);
}

function clearControlsTouchGuard() {
  controlsAwaitingNewTouch = false;
  clearTimeout(controlsTouchGuardTimer);
  controlsTouchGuardTimer = null;
}

function isEpubLayoutMenuOpen() {
  const menu = document.getElementById('epub-layout-options');
  return Boolean(menu && menu.classList.contains('show'));
}

function closeEpubLayoutMenu() {
  const menu = document.getElementById('epub-layout-options');
  const toggle = document.getElementById('epub-layout-toggle');
  if (menu) menu.classList.remove('show');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
}

function isReaderMenuOpen() {
  const tocOverlay = document.getElementById('toc-overlay');
  return Boolean(tocOverlay && tocOverlay.style.display !== 'none') || isEpubLayoutMenuOpen();
}

function scheduleControlsAutoHide(delayMs = CONTROLS_DESKTOP_HIDE_MS) {
  clearTimeout(controlsTimer);
  if (isTouchDevice || isReaderMenuOpen() || isPointerInControls) {
    return;
  }
  controlsTimer = setTimeout(hideControls, delayMs);
}

function showControls() {
  const readerView = document.getElementById('reader-view');
  const controls = document.getElementById('reader-controls');
  controls.classList.remove('controls-hidden');
  readerView.classList.add('controls-visible');
  scheduleControlsAutoHide();
}

function hideControls() {
  const readerView = document.getElementById('reader-view');
  const controls = document.getElementById('reader-controls');
  const tocOverlay = document.getElementById('toc-overlay');
  clearTimeout(controlsTimer);
  clearControlsTouchGuard();
  isPointerInControls = false;
  controls.classList.add('controls-hidden');
  readerView.classList.remove('controls-visible');
  if (document.activeElement && controls.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  closeEpubLayoutMenu();
  if (tocOverlay) {
    tocOverlay.style.display = 'none';
    tocOverlay.dataset.content = '';
    isEditingCbzToc = false;
    revokeBookmarkThumbUrls();
  }
}

function toggleControls() {
  const readerView = document.getElementById('reader-view');
  if (readerView.classList.contains('controls-visible')) {
    hideControls();
  } else {
    showControls();
  }
}

function resetControlsTimerIfActive() {
  const readerView = document.getElementById('reader-view');
  if (readerView.classList.contains('controls-visible')) {
    scheduleControlsAutoHide();
  }
}

function markTouchInteraction() {
  lastTouchTime = Date.now();
  if (!isTouchDevice) {
    isTouchDevice = true;
    clearTimeout(controlsTimer);
    isPointerInControls = false;
    const readerView = document.getElementById('reader-view');
    if (readerView) {
      readerView.classList.add('touch-friendly');
      removeMouseHandlers(readerView);
    }
    document.querySelectorAll('#viewer iframe').forEach(iframe => {
      if (iframe.contentWindow) {
        removeMouseHandlers(iframe.contentWindow);
      }
    });
  }
}

function isSyntheticMouseEvent(event) {
  if (event && event.sourceCapabilities &&
      event.sourceCapabilities.firesTouchEvents) {
    return true;
  }
  return (Date.now() - lastTouchTime) < 1000;
}

function isInteractiveTarget(target) {
  if (!target || !target.closest) return false;
  return Boolean(target.closest('a, button, input, select, textarea, label'));
}

function handleMouseMove(event) {
  if (isTouchDevice || isSyntheticMouseEvent(event) || isEndOfBookOverlayOpen()) {
    return;
  }
  if (event.target && event.target.closest &&
      event.target.closest('#prev-page-area, #next-page-area')) {
    return;
  }
  let clientY = event.clientY;
  const frameEl = event.view && event.view !== window ? event.view.frameElement : null;
  if (frameEl) {
    clientY += frameEl.getBoundingClientRect().top;
  }
  const readerView = document.getElementById('reader-view');
  const screenHeight = (readerView && readerView.clientHeight) || window.innerHeight || 0;
  if (clientY <= screenHeight * TOP_CONTROL_TOUCH_RATIO) {
    showControls();
  }
}

function addMouseHandler(element) {
  if (isTouchDevice) return;
  element.addEventListener('mousemove', handleMouseMove);
}

function removeMouseHandlers(element) {
  element.removeEventListener('mousemove', handleMouseMove);
}

const SWIPE_LOCK_DISTANCE = 10;
const SWIPE_AXIS_RATIO = 1.2;
const SWIPE_COMMIT_RATIO = 0.25;
const SWIPE_FLICK_MIN_DISTANCE = 40;
const SWIPE_FLICK_MIN_VELOCITY = 0.4;
const SWIPE_BOUNDARY_DAMPING = 0.25;
const PAGE_SLIDE_OUT_MS = 140;
const PAGE_SLIDE_IN_MS = 180;
const PAGE_SNAP_BACK_MS = 180;

let touchDragState = null;
let pendingPageSlideDir = null;
let viewerAnimToken = 0;
let isSwipeTransitioning = false;

function prefersReducedMotion() {
  return Boolean(window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function hasActiveReaderBook() {
  return currentBookType === 'cbz'
    ? comicBookPages.length > 0
    : Boolean(currentView);
}

function canPanCbzWithinPage(isNext) {
  if (currentBookType !== 'cbz' || cbzPanOffsets.length <= 1) return false;
  return isNext
    ? cbzPanIndex < cbzPanOffsets.length - 1
    : cbzPanIndex > 0;
}

function computeCbzPanOffsets(stageWidth, viewerWidth, direction) {
  const overflow = stageWidth - viewerWidth;
  if (overflow <= 8 || viewerWidth <= 0) {
    return [0];
  }
  // Guarantee at least ~10% viewport overlap between adjacent stops so
  // speech bubbles near seams stay readable.
  const maxStep = Math.max(1, viewerWidth * 0.9);
  const stopCount = Math.max(2, Math.ceil(overflow / maxStep) + 1);
  const half = overflow / 2;
  const startX = direction === 'rtl' ? -half : half;
  const endX = -startX;
  const offsets = [];
  for (let i = 0; i < stopCount; i++) {
    const t = i / (stopCount - 1);
    offsets.push(startX + (endX - startX) * t);
  }
  return offsets;
}

function updateCbzProgressLabel() {
  const currentLabel = document.getElementById('progress-current-label');
  if (!currentLabel) return;
  const base = `${currentComicPage + 1}`;
  currentLabel.textContent = cbzPanOffsets.length > 1
    ? `${base} (${cbzPanIndex + 1}/${cbzPanOffsets.length})`
    : base;
}

function isCbzZoomed() {
  return currentBookType === 'cbz' && cbzZoomScale > 1.001;
}

function clampCbzZoomOffset(tx, ty, scale = cbzZoomScale) {
  const viewer = document.getElementById('viewer');
  const vw = viewer ? viewer.clientWidth : window.innerWidth;
  const vh = viewer ? viewer.clientHeight : window.innerHeight;
  const maxTx = Math.max(0, (cbzStageBaseWidth * scale - vw) / 2);
  const maxTy = Math.max(0, (cbzStageBaseHeight * scale - vh) / 2);
  return {
    tx: Math.max(-maxTx, Math.min(maxTx, tx)),
    ty: Math.max(-maxTy, Math.min(maxTy, ty)),
  };
}

function resetCbzZoomState() {
  cbzZoomScale = 1;
  cbzZoomTx = 0;
  cbzZoomTy = 0;
  cbzPinchState = null;
  cbzZoomPanState = null;
  cbzMousePanState = null;
  cbzSuppressNextMouseClick = false;
  cbzLastTap = null;
  const readerView = document.getElementById('reader-view');
  if (readerView) {
    readerView.classList.remove('cbz-zoomed', 'cbz-dragging');
  }
}

function snapCbzZoomToOne({ animate = true, pickNearestStop = true } = {}) {
  const prevTx = cbzZoomTx;
  if (pickNearestStop && cbzPanOffsets.length > 1) {
    let bestIdx = cbzPanIndex;
    let bestDist = Infinity;
    for (let i = 0; i < cbzPanOffsets.length; i++) {
      const d = Math.abs(cbzPanOffsets[i] - prevTx);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    cbzPanIndex = bestIdx;
  }
  cbzZoomScale = 1;
  cbzZoomTx = 0;
  cbzZoomTy = 0;
  cbzPinchState = null;
  cbzZoomPanState = null;
  cbzMousePanState = null;
  const readerView = document.getElementById('reader-view');
  if (readerView) {
    readerView.classList.remove('cbz-zoomed', 'cbz-dragging');
  }
  applyCbzPanTransform(animate);
  updateCbzProgressLabel();
}

function setCbzZoomAtPoint(targetScale, clientX, clientY, animate = false) {
  const viewer = document.getElementById('viewer');
  if (!viewer || cbzStageBaseWidth <= 0 || cbzStageBaseHeight <= 0) return;
  const clampedScale = Math.max(CBZ_ZOOM_MIN, Math.min(CBZ_ZOOM_MAX, targetScale));
  if (clampedScale <= 1.001) {
    snapCbzZoomToOne({ animate, pickNearestStop: true });
    return;
  }
  const rect = viewer.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const prevScale = cbzZoomScale;
  const prevTx = prevScale > 1.001 ? cbzZoomTx : (cbzPanOffsets[cbzPanIndex] || 0);
  const prevTy = prevScale > 1.001 ? cbzZoomTy : 0;
  const ratio = clampedScale / prevScale;
  const rawTx = (clientX - cx) - ratio * ((clientX - cx) - prevTx);
  const rawTy = (clientY - cy) - ratio * ((clientY - cy) - prevTy);
  const clamped = clampCbzZoomOffset(rawTx, rawTy, clampedScale);
  cbzZoomScale = clampedScale;
  cbzZoomTx = clamped.tx;
  cbzZoomTy = clamped.ty;
  document.getElementById('reader-view')?.classList.add('cbz-zoomed');
  applyCbzPanTransform(animate);
}

function applyCbzPanTransform(animate = false) {
  const stage = document.querySelector('#viewer .cbz-pan-stage');
  if (!stage) return;
  if (animate && !prefersReducedMotion()) {
    stage.style.transition = `transform ${PAGE_SLIDE_IN_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
  } else {
    stage.style.transition = 'none';
  }
  if (cbzZoomScale > 1.001) {
    stage.style.transform = `translate3d(${cbzZoomTx}px, ${cbzZoomTy}px, 0) scale(${cbzZoomScale})`;
  } else {
    const offset = cbzPanOffsets[cbzPanIndex] || 0;
    stage.style.transform = offset === 0 ? '' : `translateX(${offset}px)`;
  }
}

function panCbzToStop(newIndex, animate = true) {
  const clamped = Math.max(0, Math.min(newIndex, cbzPanOffsets.length - 1));
  if (clamped === cbzPanIndex) return false;
  cbzPanIndex = clamped;
  applyCbzPanTransform(animate);
  updateCbzProgressLabel();
  return true;
}

function canNavigatePage(isNext) {
  if (currentBookType === 'cbz') {
    if (canPanCbzWithinPage(isNext)) return true;
    return isNext
      ? (currentComicPage + pagesCurrentlyDisplayed < comicBookPages.length)
      : (currentComicPage > 0);
  }
  if (!currentView || !currentBook) return false;
  if (!currentView.isFixedLayout) {
    return isNext ? !currentView.renderer?.atEnd : !currentView.renderer?.atStart;
  }
  const indices = getEpubVisiblePageSlots()
    .map(slot => slot.sectionIndex)
    .filter(idx => typeof idx === 'number' && idx >= 0);
  if (indices.length === 0) return true;
  return isNext
    ? Math.max(...indices) < currentBook.sections.length - 1
    : Math.min(...indices) > 0;
}

function getPageSlideDirection(isNext) {
  const slideLeft = isNext
    ? (currentBookDirection !== 'rtl')
    : (currentBookDirection === 'rtl');
  return slideLeft ? 'slide-left' : 'slide-right';
}

function resetViewerTransform() {
  ++viewerAnimToken;
  pendingPageSlideDir = null;
  touchDragState = null;
  isSwipeTransitioning = false;
  const viewer = document.getElementById('viewer');
  if (viewer) {
    viewer.style.transition = '';
    viewer.style.transform = '';
  }
}

function animateViewerTo(targetX, durationMs, clearWhenZero = false) {
  const viewer = document.getElementById('viewer');
  const token = ++viewerAnimToken;
  if (!viewer || durationMs <= 0 || prefersReducedMotion()) {
    if (viewer) {
      viewer.style.transition = '';
      viewer.style.transform = (targetX === 0 && clearWhenZero) ? '' : `translateX(${targetX}px)`;
    }
    return { token, promise: Promise.resolve() };
  }

  viewer.style.transition = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
  viewer.style.transform = `translateX(${targetX}px)`;

  const promise = new Promise(resolve => {
    let finished = false;
    const onTransitionEnd = (e) => {
      if (e.target === viewer && e.propertyName === 'transform') done();
    };
    const done = () => {
      if (finished) return;
      finished = true;
      viewer.removeEventListener('transitionend', onTransitionEnd);
      if (token === viewerAnimToken) {
        viewer.style.transition = '';
        if (targetX === 0 && clearWhenZero) {
          viewer.style.transform = '';
        }
      }
      resolve();
    };
    viewer.addEventListener('transitionend', onTransitionEnd);
    setTimeout(done, durationMs + 60);
  });

  return { token, promise };
}

function snapViewerBack() {
  animateViewerTo(0, PAGE_SNAP_BACK_MS, true);
}

function consumePendingPageSlideIn() {
  const dir = pendingPageSlideDir;
  if (!dir) return;
  pendingPageSlideDir = null;
  const viewer = document.getElementById('viewer');
  if (!viewer) return;
  if (prefersReducedMotion()) {
    ++viewerAnimToken;
    viewer.style.transition = '';
    viewer.style.transform = '';
    return;
  }
  const token = ++viewerAnimToken;
  const enterOffset = dir === 'slide-left' ? '100%' : '-100%';
  viewer.style.transition = 'none';
  viewer.style.transform = `translateX(${enterOffset})`;
  viewer.getBoundingClientRect();
  viewer.style.transition = `transform ${PAGE_SLIDE_IN_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
  viewer.style.transform = 'translateX(0)';
  let finished = false;
  const onTransitionEnd = (e) => {
    if (e.target === viewer && e.propertyName === 'transform') done();
  };
  const done = () => {
    if (finished) return;
    finished = true;
    viewer.removeEventListener('transitionend', onTransitionEnd);
    if (token === viewerAnimToken) {
      viewer.style.transition = '';
      viewer.style.transform = '';
    }
  };
  viewer.addEventListener('transitionend', onTransitionEnd);
  setTimeout(done, PAGE_SLIDE_IN_MS + 60);
}

function startCbzPinchFromTouches(t0, t1) {
  const dist = Math.max(1, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
  cbzPinchState = {
    startDist: dist,
    startMidX: (t0.clientX + t1.clientX) / 2,
    startMidY: (t0.clientY + t1.clientY) / 2,
    startScale: cbzZoomScale,
    startTx: isCbzZoomed() ? cbzZoomTx : (cbzPanOffsets[cbzPanIndex] || 0),
    startTy: isCbzZoomed() ? cbzZoomTy : 0,
  };
}

function handleContentTouchStart(event) {
  markTouchInteraction();
  if (currentBookType === 'cbz' && event.touches && event.touches.length === 2) {
    touchStartPos = null;
    cbzLastTap = null;
    cbzZoomPanState = null;
    if (touchDragState && touchDragState.locked) {
      resetViewerTransform();
    }
    touchDragState = null;
    if (hasActiveReaderBook() && !isNavigating && !isSwipeTransitioning && !isReaderMenuOpen()) {
      hideControls();
      startCbzPinchFromTouches(event.touches[0], event.touches[1]);
    }
    return;
  }

  if (event.touches && event.touches.length === 1) {
    const touch = event.touches[0];
    const now = Date.now();
    touchStartPos = {
      x: touch.clientX,
      y: touch.clientY,
      screenX: touch.screenX,
      screenY: touch.screenY,
      time: now
    };
    if (isCbzZoomed()) {
      touchDragState = null;
      if (hasActiveReaderBook() && !isNavigating && !isSwipeTransitioning &&
          !isReaderMenuOpen() && !isInteractiveTarget(event.target)) {
        cbzZoomPanState = {
          startX: touch.clientX,
          startY: touch.clientY,
          startTx: cbzZoomTx,
          startTy: cbzZoomTy,
          moved: false
        };
      } else {
        cbzZoomPanState = null;
      }
      return;
    }
    cbzZoomPanState = null;
    if (hasActiveReaderBook() && !isNavigating && !isSwipeTransitioning &&
        !isReaderMenuOpen() && !isInteractiveTarget(event.target)) {
      touchDragState = {
        startX: touch.screenX,
        startY: touch.screenY,
        lastX: touch.screenX,
        lastTime: now,
        vx: 0,
        dx: 0,
        locked: false,
        rejected: false
      };
    } else {
      touchDragState = null;
    }
  } else {
    touchStartPos = null;
    cbzPinchState = null;
    cbzZoomPanState = null;
    if (touchDragState && touchDragState.locked) {
      snapViewerBack();
    }
    touchDragState = null;
  }
}

function handleContentTouchMove(event) {
  if (cbzPinchState && event.touches && event.touches.length >= 2) {
    if (event.cancelable) {
      event.preventDefault();
    }
    const viewer = document.getElementById('viewer');
    if (!viewer) return;
    const rect = viewer.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const t0 = event.touches[0];
    const t1 = event.touches[1];
    const dist = Math.max(1, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
    const midX = (t0.clientX + t1.clientX) / 2;
    const midY = (t0.clientY + t1.clientY) / 2;
    const newScale = Math.max(
      CBZ_ZOOM_MIN,
      Math.min(CBZ_ZOOM_MAX, cbzPinchState.startScale * (dist / cbzPinchState.startDist))
    );
    const ratio = newScale / cbzPinchState.startScale;
    const rawTx = (midX - cx) - ratio * ((cbzPinchState.startMidX - cx) - cbzPinchState.startTx);
    const rawTy = (midY - cy) - ratio * ((cbzPinchState.startMidY - cy) - cbzPinchState.startTy);
    const clamped = clampCbzZoomOffset(rawTx, rawTy, newScale);
    cbzZoomScale = newScale;
    cbzZoomTx = clamped.tx;
    cbzZoomTy = clamped.ty;
    document.getElementById('reader-view')?.classList.toggle('cbz-zoomed', isCbzZoomed());
    applyCbzPanTransform(false);
    return;
  }

  if (cbzZoomPanState && event.touches && event.touches.length === 1 && isCbzZoomed()) {
    const touch = event.touches[0];
    const dx = touch.clientX - cbzZoomPanState.startX;
    const dy = touch.clientY - cbzZoomPanState.startY;
    if (!cbzZoomPanState.moved && Math.hypot(dx, dy) >= 6) {
      cbzZoomPanState.moved = true;
      cbzLastTap = null;
      hideControls();
    }
    if (cbzZoomPanState.moved) {
      if (event.cancelable) {
        event.preventDefault();
      }
      const clamped = clampCbzZoomOffset(cbzZoomPanState.startTx + dx, cbzZoomPanState.startTy + dy);
      cbzZoomTx = clamped.tx;
      cbzZoomTy = clamped.ty;
      applyCbzPanTransform(false);
    }
    return;
  }

  if (!touchDragState || touchDragState.rejected) return;
  if (!event.touches || event.touches.length !== 1) {
    if (touchDragState.locked) {
      snapViewerBack();
    }
    touchDragState = null;
    touchStartPos = null;
    return;
  }

  const isZoomed = Boolean(window.visualViewport && window.visualViewport.scale > 1.01);
  const doc = event.target ? event.target.ownerDocument : document;
  const selection = doc && doc.getSelection ? doc.getSelection() : window.getSelection();
  const hasSelection = Boolean(selection && selection.toString().length > 0);
  if (isZoomed || hasSelection || isReaderMenuOpen() || isNavigating || isSwipeTransitioning) {
    if (touchDragState.locked) {
      snapViewerBack();
    }
    touchDragState.rejected = true;
    return;
  }

  const touch = event.touches[0];
  const rawDx = touch.screenX - touchDragState.startX;
  const rawDy = touch.screenY - touchDragState.startY;
  const viewer = document.getElementById('viewer');
  if (!viewer) return;

  if (!touchDragState.locked) {
    const absDx = Math.abs(rawDx);
    const absDy = Math.abs(rawDy);
    if (absDx < SWIPE_LOCK_DISTANCE && absDy < SWIPE_LOCK_DISTANCE) {
      return;
    }
    if (absDx > absDy * SWIPE_AXIS_RATIO) {
      touchDragState.locked = true;
      hideControls();
      ++viewerAnimToken;
      viewer.style.transition = 'none';
    } else {
      touchDragState.rejected = true;
      return;
    }
  }

  if (event.cancelable) {
    event.preventDefault();
  }

  const now = Date.now();
  const dt = now - touchDragState.lastTime;
  if (dt > 0) {
    const instantVx = (touch.screenX - touchDragState.lastX) / dt;
    touchDragState.vx = dt > 80 ? instantVx : (touchDragState.vx * 0.4 + instantVx * 0.6);
  }
  touchDragState.lastX = touch.screenX;
  touchDragState.lastTime = now;
  touchDragState.dx = rawDx;

  const goNext = currentBookDirection === 'rtl' ? rawDx > 0 : rawDx < 0;
  let visualDx;
  if (canPanCbzWithinPage(goNext)) {
    const nextIdx = goNext ? cbzPanIndex + 1 : cbzPanIndex - 1;
    const maxPan = Math.abs(cbzPanOffsets[nextIdx] - cbzPanOffsets[cbzPanIndex]);
    const absRaw = Math.abs(rawDx);
    visualDx = absRaw <= maxPan
      ? rawDx
      : Math.sign(rawDx) * (maxPan + (absRaw - maxPan) * SWIPE_BOUNDARY_DAMPING);
  } else {
    visualDx = canNavigatePage(goNext) ? rawDx : rawDx * SWIPE_BOUNDARY_DAMPING;
  }
  viewer.style.transform = `translateX(${visualDx}px)`;
}

function handleContentTouchCancel() {
  touchStartPos = null;
  if (cbzPinchState) {
    cbzPinchState = null;
    if (cbzZoomScale < CBZ_ZOOM_SNAP_THRESHOLD) {
      snapCbzZoomToOne({ animate: true, pickNearestStop: true });
    }
  }
  cbzZoomPanState = null;
  if (touchDragState && touchDragState.locked) {
    snapViewerBack();
  }
  touchDragState = null;
}

async function handleContentTouchEnd(event, iframeElement = null) {
  markTouchInteraction();
  if (cbzPinchState) {
    const remaining = event.touches ? event.touches.length : 0;
    if (remaining >= 2) {
      startCbzPinchFromTouches(event.touches[0], event.touches[1]);
      return;
    }
    cbzPinchState = null;
    touchStartPos = null;
    if (cbzZoomScale < CBZ_ZOOM_SNAP_THRESHOLD) {
      snapCbzZoomToOne({ animate: true, pickNearestStop: true });
      cbzZoomPanState = null;
    } else if (remaining === 1) {
      const rem = event.touches[0];
      cbzZoomPanState = {
        startX: rem.clientX,
        startY: rem.clientY,
        startTx: cbzZoomTx,
        startTy: cbzZoomTy,
        moved: true
      };
    }
    return;
  }

  if (cbzZoomPanState) {
    const panState = cbzZoomPanState;
    cbzZoomPanState = null;
    if (panState.moved) {
      touchStartPos = null;
      return;
    }
  }

  const dragState = touchDragState;
  touchDragState = null;

  if (dragState && dragState.locked) {
    touchStartPos = null;
    const readerView = document.getElementById('reader-view');
    const vw = readerView.clientWidth || window.innerWidth || 360;
    const absDx = Math.abs(dragState.dx);
    const releaseVx = (Date.now() - dragState.lastTime) <= 100 ? dragState.vx : 0;
    const goNext = currentBookDirection === 'rtl' ? dragState.dx > 0 : dragState.dx < 0;
    const isIntraPan = canPanCbzWithinPage(goNext);
    const nextPanIdx = isIntraPan ? (goNext ? cbzPanIndex + 1 : cbzPanIndex - 1) : cbzPanIndex;
    const panDelta = isIntraPan ? (cbzPanOffsets[nextPanIdx] - cbzPanOffsets[cbzPanIndex]) : 0;
    const commitThreshold = isIntraPan
      ? Math.min(vw * SWIPE_COMMIT_RATIO, Math.abs(panDelta) * 0.35)
      : vw * SWIPE_COMMIT_RATIO;
    const isDistanceCommit = absDx >= commitThreshold;
    const isFlickCommit = absDx >= SWIPE_FLICK_MIN_DISTANCE &&
      Math.abs(releaseVx) >= SWIPE_FLICK_MIN_VELOCITY &&
      Math.sign(releaseVx) === Math.sign(dragState.dx);

    if (isDistanceCommit || isFlickCommit) {
      if (isIntraPan) {
        isSwipeTransitioning = true;
        const panSpan = Math.max(1, Math.abs(panDelta));
        const remainingRatio = Math.max(0, Math.min(1, Math.abs(panDelta - dragState.dx) / panSpan));
        const panDuration = remainingRatio < 0.01
          ? 0
          : Math.max(60, Math.round(PAGE_SLIDE_IN_MS * remainingRatio));
        const { token: panToken, promise: panDone } = animateViewerTo(panDelta, panDuration);
        try {
          await panDone;
          if (panToken !== viewerAnimToken) return;
          cbzPanIndex = nextPanIdx;
          applyCbzPanTransform(false);
          resetViewerTransform();
          updateCbzProgressLabel();
        } finally {
          isSwipeTransitioning = false;
        }
        return;
      }
      if (!canNavigatePage(goNext)) {
        snapViewerBack();
        if (goNext) {
          await nextPage();
        }
        return;
      }
      isSwipeTransitioning = true;
      const targetX = dragState.dx > 0 ? vw : -vw;
      const remainingRatio = Math.max(0, 1 - absDx / vw);
      const outDuration = remainingRatio < 0.01
        ? 0
        : Math.max(60, Math.round(PAGE_SLIDE_OUT_MS * remainingRatio));
      const { token: outToken, promise: slideOutDone } = animateViewerTo(targetX, outDuration);
      try {
        await slideOutDone;
        if (outToken !== viewerAnimToken) return;
        if (goNext) {
          await nextPage();
        } else {
          await prevPage();
        }
        if (outToken === viewerAnimToken) {
          resetViewerTransform();
        }
      } finally {
        isSwipeTransitioning = false;
      }
    } else {
      snapViewerBack();
    }
    return;
  }

  if (isInteractiveTarget(event.target)) {
    touchStartPos = null;
    return;
  }
  if (!touchStartPos || !event.changedTouches ||
      event.changedTouches.length !== 1) {
    touchStartPos = null;
    return;
  }

  const touch = event.changedTouches[0];
  const dx = Math.abs(touch.clientX - touchStartPos.x);
  const dy = Math.abs(touch.clientY - touchStartPos.y);
  const dt = Date.now() - touchStartPos.time;
  touchStartPos = null;

  // Ignore swipes, drags, or long presses
  if (dx > 15 || dy > 15 || dt > 500) {
    return;
  }

  const readerView = document.getElementById('reader-view');
  const screenHeight = readerView.clientHeight || window.innerHeight;
  let touchY = touch.clientY;
  if (iframeElement) {
    const rect = iframeElement.getBoundingClientRect();
    touchY += rect.top;
  }

  if (touchY <= screenHeight * TOP_CONTROL_TOUCH_RATIO) {
    cbzLastTap = null;
    if (event.cancelable) {
      event.preventDefault();
    }
    const wasVisible = readerView.classList.contains('controls-visible');
    toggleControls();
    if (!wasVisible) {
      armControlsTouchGuard();
    }
  } else if (readerView.classList.contains('controls-visible')) {
    cbzLastTap = null;
    if (event.cancelable) {
      event.preventDefault();
    }
    hideControls();
  } else if (currentBookType === 'cbz' && !iframeElement) {
    const now = Date.now();
    if (cbzLastTap &&
        (now - cbzLastTap.time) <= CBZ_DOUBLE_TAP_MS &&
        Math.hypot(touch.clientX - cbzLastTap.x, touch.clientY - cbzLastTap.y) <= CBZ_DOUBLE_TAP_DIST) {
      cbzLastTap = null;
      if (event.cancelable) {
        event.preventDefault();
      }
      if (isCbzZoomed()) {
        snapCbzZoomToOne({ animate: true, pickNearestStop: true });
      } else {
        setCbzZoomAtPoint(CBZ_DOUBLE_TAP_SCALE, touch.clientX, touch.clientY, true);
      }
    } else {
      cbzLastTap = { time: now, x: touch.clientX, y: touch.clientY };
    }
  }
}

function handleContentMouseClick(event) {
  if (cbzSuppressNextMouseClick) {
    cbzSuppressNextMouseClick = false;
    return;
  }
  if (isSyntheticMouseEvent(event)) {
    return;
  }
  if (isInteractiveTarget(event.target)) {
    return;
  }
  const doc = event.target ? event.target.ownerDocument : document;
  const selection = doc.getSelection ? doc.getSelection() : window.getSelection();
  if (selection && selection.toString().length > 0) {
    return;
  }
  toggleControls();
}

function updateRubyCache(base, pronunciation) {
  if (!base || !pronunciation) return;
  // Move to end to maintain MRU order
  rubyMRUCache.delete(base);
  rubyMRUCache.set(base, pronunciation);

  if (rubyMRUCache.size > MAX_RUBY_CACHE_SIZE) {
    const firstKey = rubyMRUCache.keys().next().value;
    rubyMRUCache.delete(firstKey);
  }
}

function extractReadableText(bodyElement) {
  const clonedBody = bodyElement.cloneNode(true);
  const rubies = clonedBody.querySelectorAll('ruby');

  rubies.forEach(ruby => {
    // 1. Get base text (everything inside <ruby> except <rt> and <rp>)
    const rubyClone = ruby.cloneNode(true);
    rubyClone.querySelectorAll('rt, rp').forEach(e => e.remove());
    const baseText = rubyClone.textContent.trim();

    // 2. Get pronunciation from <rt>
    const rts = ruby.querySelectorAll('rt');
    let pronunciation = '';
    rts.forEach(rt => {
      pronunciation += rt.textContent;
    });
    pronunciation = pronunciation.trim();

    if (pronunciation && baseText) {
      updateRubyCache(baseText, pronunciation);
      // Replace the ruby element with the pronunciation for reading
      ruby.parentNode.replaceChild(
        bodyElement.ownerDocument.createTextNode(pronunciation),
        ruby
      );
    }
  });

  let text = clonedBody.textContent;

  // 3. Apply cache for words that don't have ruby tags in this specific instance.
  // We sort by length descending to ensure we match the longest substring first.
  const sortedBases = Array.from(rubyMRUCache.keys())
    .sort((a, b) => b.length - a.length);

  for (const base of sortedBases) {
    if (base.length === 0) continue;
    const pronunciation = rubyMRUCache.get(base);
    // Escape base for regex and replace all occurrences.
    // We only replace if the base is not already part of a larger word
    // that might be replaced later (handled by length sorting).
    const escapedBase = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escapedBase, 'g');
    text = text.replace(regex, pronunciation);
  }

  return text;
}

function extractBaseText(bodyElement) {
  const clonedBody = bodyElement.cloneNode(true);
  const rubies = clonedBody.querySelectorAll('ruby');
  rubies.forEach(ruby => {
    // Remove rt and rp elements to leave only the base text within the ruby tag
    ruby.querySelectorAll('rt, rp').forEach(e => e.remove());
  });
  return clonedBody.textContent;
}

async function getCurrentPageText() {
  const range = currentView?.lastLocation?.range;
  if (!range) {
    return '';
  }
  const div = document.createElement('div');
  div.appendChild(range.cloneContents());
  return extractReadableText(div);
}

function chunkText(text) {
  if (!text) return [];
  // Split by common sentence delimiters while keeping the delimiter.
  // Handles both Western (.!?) and CJK (。！？) punctuation.
  const parts = text.split(/([。！？.!?\n])/);
  const chunks = [];
  let currentChunk = "";

  for (let i = 0; i < parts.length; i++) {
    currentChunk += parts[i];
    // If the part is a delimiter or if the chunk is getting quite long,
    // push it and start a new one.
    if (parts[i].match(/[。！？.!?\n]/) || currentChunk.length > 200) {
      if (currentChunk.trim().length > 0) {
        chunks.push(currentChunk.trim());
      }
      currentChunk = "";
    }
  }
  if (currentChunk.trim().length > 0) {
    chunks.push(currentChunk.trim());
  }
  return chunks;
}

function clearTtsPageTurnTimer() {
  if (ttsPageTurnTimer !== null) {
    clearTimeout(ttsPageTurnTimer);
    ttsPageTurnTimer = null;
  }
}

function cancelCurrentUtterance() {
  ttsSpeakToken++;
  clearTtsPageTurnTimer();
  if (currentUtterance) {
    currentUtterance.onend = null;
    currentUtterance.onerror = null;
    currentUtterance = null;
  }
  if (synth) {
    synth.cancel();
  }
}

async function acquireTtsWakeLock() {
  if (!('wakeLock' in navigator) || typeof navigator.wakeLock.request !== 'function') {
    return;
  }
  if (document.visibilityState !== 'visible' || !isAutoReading || isTTSPaused) {
    return;
  }
  if (ttsWakeLock && !ttsWakeLock.released) {
    return;
  }
  const token = ++ttsWakeLockRequestToken;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    if (token !== ttsWakeLockRequestToken ||
        !isAutoReading ||
        isTTSPaused ||
        document.visibilityState !== 'visible') {
      sentinel.release().catch(() => {});
      return;
    }
    ttsWakeLock = sentinel;
    sentinel.addEventListener('release', () => {
      if (ttsWakeLock === sentinel) {
        ttsWakeLock = null;
      }
    });
  } catch (err) {
    console.warn('Could not acquire screen wake lock:', err);
  }
}

function releaseTtsWakeLock() {
  ttsWakeLockRequestToken++;
  if (ttsWakeLock) {
    const sentinel = ttsWakeLock;
    ttsWakeLock = null;
    sentinel.release().catch(() => {});
  }
}

function updateTtsUi() {
  const readerView = document.getElementById('reader-view');
  const wasActive = readerView.classList.contains('tts-active');
  readerView.classList.toggle('tts-active', isAutoReading);

  if (!isAutoReading) {
    elementStyle('tts-play').display = 'inline-block';
    elementStyle('tts-pause').display = 'none';
    elementStyle('tts-stop').display = 'none';
  } else if (isTTSPaused) {
    elementStyle('tts-play').display = 'inline-block';
    elementStyle('tts-pause').display = 'none';
    elementStyle('tts-stop').display = 'inline-block';
  } else {
    elementStyle('tts-play').display = 'none';
    elementStyle('tts-pause').display = 'inline-block';
    elementStyle('tts-stop').display = 'inline-block';
  }

  if (wasActive !== isAutoReading) {
    updateTocOverlayPosition();
  }
}

function scheduleNextTtsRead(delayMs, token) {
  clearTtsPageTurnTimer();
  ttsPageTurnTimer = setTimeout(() => {
    ttsPageTurnTimer = null;
    if (token !== ttsSpeakToken || !isAutoReading || isTTSPaused) return;
    readCurrentPage();
  }, delayMs);
}

function updateTTSRate(newRate) {
  ttsRate = Math.max(0.1, Math.min(10, parseFloat(newRate.toFixed(1))));
  document.getElementById('tts-rate-value').textContent = ttsRate.toFixed(1);
  localStorage.setItem('ler-tts-rate', ttsRate);
  // If speaking, restart to apply new rate; if paused, cancel old utterance so resume uses new rate
  if (isAutoReading) {
    cancelCurrentUtterance();
    if (!isTTSPaused) {
      scheduleNextTtsRead(50, ttsSpeakToken);
    }
  }
}

function updateTTSPitch(newPitch) {
  ttsPitch = Math.max(0, Math.min(2, parseFloat(newPitch.toFixed(1))));
  document.getElementById('tts-pitch-value').textContent = ttsPitch.toFixed(1);
  localStorage.setItem('ler-tts-pitch', ttsPitch);
  // If speaking, restart to apply new pitch; if paused, cancel old utterance so resume uses new pitch
  if (isAutoReading) {
    cancelCurrentUtterance();
    if (!isTTSPaused) {
      scheduleNextTtsRead(50, ttsSpeakToken);
    }
  }
}

async function readCurrentPage() {
  if (!currentView || !isAutoReading || isTTSPaused) return;
  const token = ttsSpeakToken;

  if (currentChunks.length === 0 || currentChunkIndex >= currentChunks.length) {
    const text = await getCurrentPageText();
    if (token !== ttsSpeakToken || !isAutoReading || isTTSPaused) return;
    currentChunks = chunkText(text);
    currentChunkIndex = 0;

    if (currentChunks.length === 0) {
      // If page is blank, just go to the next one
      if (isAutoReading && !isTTSPaused) {
        await nextEpubPage();
        if (token !== ttsSpeakToken || !isAutoReading || isTTSPaused) return;
        scheduleNextTtsRead(250, token);
      }
      return;
    }
  }

  const text = currentChunks[currentChunkIndex];
  const utterance = new SpeechSynthesisUtterance(text);
  currentUtterance = utterance;
  utterance.lang = currentBookLanguage;
  utterance.rate = ttsRate;
  utterance.pitch = ttsPitch;

  utterance.onend = async () => {
    if (utterance !== currentUtterance || token !== ttsSpeakToken) return;
    currentUtterance = null;
    if (isAutoReading && !isTTSPaused) {
      currentChunkIndex++;
      if (currentChunkIndex < currentChunks.length) {
        // Read next chunk on same page
        readCurrentPage();
      } else {
        // Page finished, go to next
        await nextEpubPage();
        if (token !== ttsSpeakToken || !isAutoReading || isTTSPaused) return;
        // A small delay to allow the next page to render before reading
        scheduleNextTtsRead(250, token);
      }
    }
  };

  utterance.onerror = (event) => {
    if (utterance !== currentUtterance || token !== ttsSpeakToken) return;
    currentUtterance = null;
    if (event.error === 'canceled' || event.error === 'interrupted') {
      return;
    }
    if (document.visibilityState === 'hidden') {
      console.warn('SpeechSynthesisUtterance interrupted while hidden:', event.error);
      pauseReading();
      return;
    }
    console.error('SpeechSynthesisUtterance.onerror', event);
    stopReading();
  };

  synth.speak(utterance);
}

function pauseReading() {
  if (!isAutoReading || isTTSPaused) return;
  isTTSPaused = true;
  // Cancel instead of synth.pause() (broken on Android Chrome) while keeping chunk index
  cancelCurrentUtterance();
  releaseTtsWakeLock();
  updateTtsUi();
}

function resumeReading() {
  if (!isAutoReading || !isTTSPaused) return;
  isTTSPaused = false;
  acquireTtsWakeLock();
  updateTtsUi();
  readCurrentPage();
}

function togglePlayPause() {
  if (!synth) {
    alert('Text-to-Speech is not supported in this browser.');
    return;
  }

  if (isAutoReading && isTTSPaused) {
    resumeReading();
  } else if (isAutoReading) {
    pauseReading();
  } else {
    startReading();
  }
}

function elementStyle(element) {
  return document.getElementById(element).style;
}

function startReading() {
  if (!synth) return;
  isAutoReading = true;
  isTTSPaused = false;
  acquireTtsWakeLock();
  updateTtsUi();
  readCurrentPage();
}

function stopReading() {
  isAutoReading = false;
  isTTSPaused = false;
  cancelCurrentUtterance();
  releaseTtsWakeLock();
  currentChunks = [];
  currentChunkIndex = 0;
  updateTtsUi();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !isAutoReading || isTTSPaused) {
    return;
  }
  acquireTtsWakeLock();
  // Self-heal if Android silently stalled an utterance while hidden
  if (synth && !synth.speaking && !synth.pending && ttsPageTurnTimer === null && !isNavigating) {
    readCurrentPage();
  }
});

function closeBookshelfMenus({ except = null } = {}) {
  let closedAny = false;
  ['state-filter-options', 'tag-filter-options', 'app-menu-options'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && el !== except && el.classList.contains('show')) {
      el.classList.remove('show');
      closedAny = true;
    }
  });
  document.querySelectorAll('.menu-content.show-menu').forEach((menuEl) => {
    if (menuEl !== except) {
      menuEl.classList.remove('show-menu');
      closedAny = true;
    }
  });
  return closedAny;
}

function enterSelectionMode() {
  closeBookshelfMenus();
  isSelectionModeActive = true;
  document.getElementById('book-management').classList.add('selection-mode');
  elementStyle('library-controls').display = 'none';
  elementStyle('bulk-actions-pane').display = 'flex';
  updateSelectionCount();
}

function exitSelectionMode() {
  isSelectionModeActive = false;
  document.getElementById('book-management').classList.remove('selection-mode');
  elementStyle('library-controls').display = 'flex';
  elementStyle('bulk-actions-pane').display = 'none';
  selectedBookIds.clear();
  // Remove 'selected' class from all tiles
  document.querySelectorAll('.book-tile.selected').forEach(tile => {
    tile.classList.remove('selected');
  });
}

function updateSelectionCount() {
  const count = selectedBookIds.size;
  const countElement = document.getElementById('selection-count');
  countElement.textContent = `${count} book${count !== 1 ? 's' : ''} selected`;
}

function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS_NAME)) {
        db.createObjectStore(STORE_BOOKS_NAME, { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(STORE_METADATA_NAME)) {
        db.createObjectStore(STORE_METADATA_NAME, { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains(STORE_BOOKMARKS_NAME)) {
        const bookmarksStore =
              db.createObjectStore(STORE_BOOKMARKS_NAME,
                                   { keyPath: 'id', autoIncrement: true });
        bookmarksStore.createIndex('by_bookId', 'bookId', { unique: false });
      }
      if (event.oldVersion < 4) {
        if (!db.objectStoreNames.contains(STORE_TAGS_NAME)) {
          const tagsStore =
                db.createObjectStore(STORE_TAGS_NAME,
                                     { keyPath: 'id', autoIncrement: true });
          tagsStore.createIndex('by_name', 'name', { unique: true });
        }
        if (!db.objectStoreNames.contains(STORE_BOOK_TAGS_NAME)) {
          const bookTagsStore =
                db.createObjectStore(STORE_BOOK_TAGS_NAME,
                                     { keyPath: 'id', autoIncrement: true });
          bookTagsStore.createIndex('by_bookId', 'bookId', { unique: false });
          bookTagsStore.createIndex('by_tagId', 'tagId', { unique: false });
        }
      }
      if (event.oldVersion < 5) {
        const transaction = request.transaction;
        const metadataStore = transaction.objectStore(STORE_METADATA_NAME);
        metadataStore.createIndex('by_contentHash', 'contentHash', { unique: false });

        // Migrate existing data
        const booksStore = transaction.objectStore(STORE_BOOKS_NAME);
        booksStore.openCursor().onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            const book = cursor.value;
            const metadataRequest = metadataStore.get(book.id);
            metadataRequest.onsuccess = (e) => {
              const metadata = e.target.result;
              if (metadata) {
                metadata.name = book.name;
                metadata.type = book.type;
                metadataStore.put(metadata);
              }
            };
            cursor.continue();
          }
        };
      }
      if (event.oldVersion < 6) {
        if (!db.objectStoreNames.contains(STORE_COVERS_NAME)) {
          db.createObjectStore(STORE_COVERS_NAME, { keyPath: 'bookId' });
        }
      }
    };

    request.onsuccess = (event) => {
      db = event.target.result;
      resolve(db);
    };

    request.onerror = (event) => {
      console.error('IndexedDB error:', event.target.errorCode);
      reject(event.target.errorCode);
    };
  });
}

async function migrateBookmarksFromLocalStorage() {
  const bookmarksJSON = localStorage.getItem('ler-bookmarks');
  if (!bookmarksJSON) {
    return; // Nothing to migrate
  }

  const bookmarks = JSON.parse(bookmarksJSON);
  const bookIds = Object.keys(bookmarks);

  if (bookIds.length === 0) {
    localStorage.removeItem('ler-bookmarks');
    return;
  }

  const transaction = db.transaction([STORE_BOOKMARKS_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_BOOKMARKS_NAME);

  bookIds.forEach(bookId => {
    const bookBookmarks = bookmarks[bookId];
    bookBookmarks.forEach(bookmark => {
      const numericBookId = parseInt(bookId, 10);
      if (!isNaN(numericBookId)) {
        store.add({
          bookId: numericBookId,
          cfi: bookmark.cfi,
          text: bookmark.text,
          created: bookmark.created
        });
      }
    });
  });

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      console.log('Bookmarks migrated successfully.');
      localStorage.removeItem('ler-bookmarks');
      resolve();
    };
    transaction.onerror = (event) => {
      console.error('Error migrating bookmarks:', event.target.error);
      reject(event.target.error);
    };
  });
}

function addCallback(elemId, event, listener)
{
  document.getElementById(elemId).addEventListener(event, listener);
}

async function startBackgroundHashMigration() {
  if (!('requestIdleCallback' in window)) {
    console.warn('requestIdleCallback not supported, background hashing skipped.');
    return;
  }

  const metadataTransaction = db.transaction([STORE_METADATA_NAME], 'readonly');
  const metadataStore = metadataTransaction.objectStore(STORE_METADATA_NAME);
  const allMetadata = await new Promise(resolve => metadataStore.getAll().onsuccess = e => resolve(e.target.result));

  const bookIdsToHash = allMetadata
    .filter(meta => !meta.contentHash)
    .map(meta => meta.bookId);

  if (bookIdsToHash.length === 0) {
    return; // Nothing to do
  }

  console.log(`Starting background hash migration for ${bookIdsToHash.length} books.`);

  let currentIndex = 0;

  const processNextBook = (deadline) => {
    // Process books as long as there's time and books left to hash
    while (deadline.timeRemaining() > 0 && currentIndex < bookIdsToHash.length) {
      const bookId = bookIdsToHash[currentIndex];

      // Use a self-executing async function to handle the async operations
      // for a single book within the synchronous idle callback loop.
      (async () => {
        try {
          const bookTransaction = db.transaction([STORE_BOOKS_NAME], 'readonly');
          const bookStore = bookTransaction.objectStore(STORE_BOOKS_NAME);
          const book = await new Promise(resolve => bookStore.get(bookId).onsuccess = e => resolve(e.target.result));

          if (book && book.data) {
            const contentHash = await calculateSha256Hash(book.data);

            const updateTransaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
            const updateStore = updateTransaction.objectStore(STORE_METADATA_NAME);
            const metadata = await new Promise(resolve => updateStore.get(bookId).onsuccess = e => resolve(e.target.result));

            if (metadata) {
              metadata.contentHash = contentHash;
              metadata.name = book.name;
              metadata.type = book.type;
              updateStore.put(metadata);
              await new Promise(resolve => updateTransaction.oncomplete = resolve);
              console.log(`Hashed book ${bookId} in background.`);
            }
          }
        } catch (error) {
          console.error(`Error hashing book ${bookId} in background:`, error);
        }
      })(); // Immediately invoke the function

      currentIndex++;
    }

    // If there are still books left, schedule the next run
    if (currentIndex < bookIdsToHash.length) {
      window.requestIdleCallback(processNextBook);
    } else {
      console.log('Background hash migration complete.');
    }
  };

  // Kick off the first idle callback
  window.requestIdleCallback(processNextBook);
}

window.addEventListener('load', async () => {
  if (localStorage.getItem('ler-dark-mode') === 'true') {
    isDarkMode = true;
    document.body.classList.add('dark-mode');
  }

  await initDB();
  await migrateBookmarksFromLocalStorage();
  restoreStateFilters();
  restoreSortBy();
  await populateTagFilter();
  await displayBooks();
  startBackgroundHashMigration(); // Start background hashing

  const savedRate = localStorage.getItem('ler-tts-rate');
  if (savedRate) updateTTSRate(parseFloat(savedRate));

  const savedPitch = localStorage.getItem('ler-tts-pitch');
  if (savedPitch) updateTTSPitch(parseFloat(savedPitch));

  const savedColumnMode = localStorage.getItem(EPUB_COLUMN_MODE_STORAGE_KEY);
  if (savedColumnMode === 'auto' || savedColumnMode === '1' || savedColumnMode === '2') {
    currentEpubColumnMode = savedColumnMode;
  }

  const savedCbzFitMode = localStorage.getItem(CBZ_FIT_MODE_STORAGE_KEY);
  if (savedCbzFitMode === 'page' || savedCbzFitMode === 'height') {
    currentCbzFitMode = savedCbzFitMode;
  }
  updateCbzFitModeButton();

  addCallback('open-file-button', 'click', handleFileOpen);
  addCallback('close-reader', 'click', () => closeReader());
  const endOfBookOverlay = document.getElementById('end-of-book-overlay');
  if (endOfBookOverlay) {
    ['touchstart', 'touchmove', 'touchend'].forEach(evtName => {
      endOfBookOverlay.addEventListener(evtName, (event) => event.stopPropagation(), { passive: true });
    });
    endOfBookOverlay.addEventListener('click', (event) => {
      event.stopPropagation();
      if (event.target === endOfBookOverlay) {
        hideEndOfBookOverlay();
      }
    });
  }
  addCallback('end-of-book-close', 'click', hideEndOfBookOverlay);
  addCallback('end-of-book-stay', 'click', hideEndOfBookOverlay);
  addCallback('end-of-book-library', 'click', () => closeReader());
  addCallback('toc-button', 'click', toggleToc);
  addCallback('bookmark-button', 'click', toggleBookmarksOverlay);
  addCallback('jump-back-button', 'click', (event) => {
    event.stopPropagation();
    jumpBack();
  });
  addCallback('jump-forward-button', 'click', (event) => {
    event.stopPropagation();
    jumpForward();
  });
  const progressSlider = document.getElementById('progress-slider');
  if (progressSlider) {
    const captureSliderStart = () => {
      if (!sliderJumpRecorded) {
        sliderStartValue = progressSlider.value;
      }
    };
    const finishSliderInteraction = () => {
      endSliderJump();
      progressSlider.blur();
    };
    progressSlider.addEventListener('pointerdown', captureSliderStart);
    progressSlider.addEventListener('touchstart', captureSliderStart, { passive: true });
    progressSlider.addEventListener('focus', captureSliderStart);
    progressSlider.addEventListener('change', finishSliderInteraction);
    progressSlider.addEventListener('pointerup', finishSliderInteraction);
    progressSlider.addEventListener('blur', endSliderJump);
  }

  addCallback('font-size-dec', 'click', decreaseFontSize);
  addCallback('font-size-inc', 'click', increaseFontSize);
  addCallback('line-height-dec', 'click', decreaseLineHeight);
  addCallback('line-height-inc', 'click', increaseLineHeight);
  addCallback('dark-mode-toggle', 'click', toggleDarkMode);
  addCallback('fullscreen-toggle', 'click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFullscreenButton);
  document.addEventListener('webkitfullscreenchange', updateFullscreenButton);
  updateFullscreenButton();
  addCallback('font-toggle', 'click', toggleFont);
  addCallback('epub-layout-toggle', 'click', (event) => {
    event.stopPropagation();
    toggleEpubLayoutMenu();
  });
  const epubLayoutOptions = document.getElementById('epub-layout-options');
  epubLayoutOptions.addEventListener('click', (event) => event.stopPropagation());
  document.getElementById('epub-direction-override').addEventListener('change', handleEpubLayoutOverrideChange);
  document.getElementById('epub-writing-mode-override').addEventListener('change', handleEpubLayoutOverrideChange);
  document.getElementById('epub-column-mode').addEventListener('change', handleEpubColumnModeChange);
  document.getElementById('epub-reset-text-flow').addEventListener('change', handleEpubLayoutOverrideChange);
  document.addEventListener('click', (event) => {
    if (isEpubLayoutMenuOpen() && !event.target.closest('#epub-layout-menu')) {
      closeEpubLayoutMenu();
      resetControlsTimerIfActive();
    }
  });
  addCallback('direction-toggle', 'click', toggleDirection);
  addCallback('fit-mode-toggle', 'click', toggleCbzFitMode);
  addCallback('spread-toggle', 'click', toggleSpread);
  addCallback('update-comicinfo-btn', 'click', () => {
    if (currentBookType === 'cbz' && currentBookId != null) {
      updateComicInfo(currentBookId);
    }
  });

  addCallback('tts-play', 'click', togglePlayPause);
  addCallback('tts-pause', 'click', togglePlayPause);
  addCallback('tts-stop', 'click', stopReading);

  addCallback('tts-rate-up', 'click', () => updateTTSRate(ttsRate + 0.1));
  addCallback('tts-rate-down', 'click', () => updateTTSRate(ttsRate - 0.1));
  addCallback('tts-pitch-up', 'click', () => updateTTSPitch(ttsPitch + 0.1));
  addCallback('tts-pitch-down', 'click', () => updateTTSPitch(ttsPitch - 0.1));

  window.addEventListener('resize', () => {
    updateTocOverlayPosition();
    if (elementStyle('reader-view').display !== 'block') return;
    updateProgressTocMarkers();
    if (currentBookType === 'cbz') {
      displayComicPage(currentComicPage, true, { initialPan: 'preserve' });
    } else if (currentBookType === 'epub' && currentView) {
      if (currentView.isFixedLayout) {
        requestAnimationFrame(updatePageBookmarkIndicators);
      } else {
        updateEpubColumnLayout();
      }
    }
  });

  const handlePrevPageArea = (event) => {
    event.stopPropagation();
    hideControls();
    if (currentBookDirection === 'rtl') {
      nextPage();
    } else {
      prevPage();
    }
  };

  const handleNextPageArea = (event) => {
    event.stopPropagation();
    hideControls();
    if (currentBookDirection === 'rtl') {
      prevPage();
    } else {
      nextPage();
    }
  };

  addCallback('prev-page-area', 'touchstart', (event) => {
    markTouchInteraction();
    event.stopPropagation();
  });

  addCallback('prev-page-area', 'touchend', (event) => {
    markTouchInteraction();
    event.preventDefault();
    handlePrevPageArea(event);
  });

  addCallback('prev-page-area', 'click', (event) => {
    event.stopPropagation();
    if (isSyntheticMouseEvent(event)) return;
    handlePrevPageArea(event);
  });

  addCallback('next-page-area', 'touchstart', (event) => {
    markTouchInteraction();
    event.stopPropagation();
  });

  addCallback('next-page-area', 'touchend', (event) => {
    markTouchInteraction();
    event.preventDefault();
    handleNextPageArea(event);
  });

  addCallback('next-page-area', 'click', (event) => {
    event.stopPropagation();
    if (isSyntheticMouseEvent(event)) return;
    handleNextPageArea(event);
  });

  const viewer = document.getElementById('viewer');
  viewer.addEventListener('touchstart', handleContentTouchStart, { passive: true });
  viewer.addEventListener('touchmove', handleContentTouchMove, { passive: false });
  viewer.addEventListener('touchend', (event) => handleContentTouchEnd(event));
  viewer.addEventListener('touchcancel', handleContentTouchCancel);
  viewer.addEventListener('click', handleContentMouseClick);
  viewer.addEventListener('wheel', (event) => {
    if (currentBookType !== 'cbz' || !hasActiveReaderBook() || isReaderMenuOpen()) return;
    if (!event.ctrlKey) return;
    event.preventDefault();
    hideControls();
    const factor = Math.exp(-event.deltaY * 0.005);
    const nextScale = cbzZoomScale * factor;
    if (nextScale < CBZ_ZOOM_SNAP_THRESHOLD && factor < 1) {
      snapCbzZoomToOne({ animate: false, pickNearestStop: true });
    } else {
      setCbzZoomAtPoint(nextScale, event.clientX, event.clientY, false);
    }
  }, { passive: false });
  viewer.addEventListener('mousedown', (event) => {
    if (event.button !== 0 || !isCbzZoomed() || isReaderMenuOpen() || isInteractiveTarget(event.target)) {
      return;
    }
    event.preventDefault();
    cbzMousePanState = {
      startX: event.clientX,
      startY: event.clientY,
      startTx: cbzZoomTx,
      startTy: cbzZoomTy,
      moved: false
    };
  });
  window.addEventListener('mousemove', (event) => {
    if (!cbzMousePanState || !isCbzZoomed()) return;
    const dx = event.clientX - cbzMousePanState.startX;
    const dy = event.clientY - cbzMousePanState.startY;
    if (!cbzMousePanState.moved && Math.hypot(dx, dy) >= 5) {
      cbzMousePanState.moved = true;
      document.getElementById('reader-view')?.classList.add('cbz-dragging');
      hideControls();
    }
    if (cbzMousePanState.moved) {
      const clamped = clampCbzZoomOffset(cbzMousePanState.startTx + dx, cbzMousePanState.startTy + dy);
      cbzZoomTx = clamped.tx;
      cbzZoomTy = clamped.ty;
      applyCbzPanTransform(false);
    }
  });
  window.addEventListener('mouseup', () => {
    if (!cbzMousePanState) return;
    if (cbzMousePanState.moved) {
      cbzSuppressNextMouseClick = true;
      setTimeout(() => { cbzSuppressNextMouseClick = false; }, 100);
    }
    cbzMousePanState = null;
    document.getElementById('reader-view')?.classList.remove('cbz-dragging');
  });

  const readerControls = document.getElementById('reader-controls');
  readerControls.addEventListener('mouseenter', () => {
    if (isTouchDevice) return;
    isPointerInControls = true;
    clearTimeout(controlsTimer);
  });
  readerControls.addEventListener('mouseleave', () => {
    if (isTouchDevice) return;
    isPointerInControls = false;
    const readerView = document.getElementById('reader-view');
    if (readerView && readerView.classList.contains('controls-visible')) {
      scheduleControlsAutoHide(CONTROLS_MOUSE_LEAVE_HIDE_MS);
    }
  });
  readerControls.addEventListener('touchstart', clearControlsTouchGuard, { capture: true, passive: true });
  readerControls.addEventListener('pointerdown', clearControlsTouchGuard, true);
  const swallowGhostControlEvent = (event) => {
    if (!controlsAwaitingNewTouch) return;
    event.preventDefault();
    event.stopPropagation();
  };
  readerControls.addEventListener('mousedown', swallowGhostControlEvent, true);
  readerControls.addEventListener('click', swallowGhostControlEvent, true);
  ['touchstart', 'touchmove', 'touchend', 'click', 'input'].forEach(evtName => {
    readerControls.addEventListener(evtName, resetControlsTimerIfActive, { passive: true });
  });

  // Track touch interactions across the app
  window.addEventListener('touchstart', markTouchInteraction, { passive: true });

  addCallback('sort-by', 'change', () => {
    saveSortBy();
    displayBooks();
  });

  // --- New State Filter Dropdown Logic ---
  const stateFilterOptions = document.getElementById('state-filter-options');
  addCallback('state-filter-btn', 'click', (event) => {
    stateFilterOptions.classList.toggle('show');
  });

  // --- New Tag Filter Dropdown Logic ---
  const tagFilterOptions = document.getElementById('tag-filter-options');
  addCallback('tag-filter-btn', 'click', (event) => {
    tagFilterOptions.classList.toggle('show');
  });

  // --- New App Menu Logic ---
  const appMenuOptions = document.getElementById('app-menu-options');
  const importFileInput = document.getElementById('import-progress-file');
  addCallback('app-menu-btn', 'click', (event) => {
    appMenuOptions.classList.toggle('show');
  });

  // --- Title Search Logic ---
  const titleSearchContainer = document.getElementById('title-search');
  const titleSearchInput = document.getElementById('title-search-input');
  addCallback('title-search-btn', 'click', () => {
    if (titleSearchContainer.classList.contains('open')) {
      closeTitleSearch();
    } else {
      openTitleSearch();
    }
  });

  titleSearchInput.addEventListener('compositionstart', () => {
    isComposingTitleSearch = true;
  });

  titleSearchInput.addEventListener('compositionend', () => {
    isComposingTitleSearch = false;
    updateTitleSearchUI();
    triggerTitleSearchRefresh(true);
  });

  titleSearchInput.addEventListener('input', (event) => {
    updateTitleSearchUI();
    if (isComposingTitleSearch || event.isComposing) {
      return;
    }
    triggerTitleSearchRefresh(titleSearchInput.value.trim() === '');
  });

  titleSearchInput.addEventListener('keydown', (event) => {
    if (isComposingTitleSearch || event.isComposing) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      const needsRefresh = titleSearchInput.value.trim().length > 0 || Boolean(titleSearchDebounceTimer);
      titleSearchInput.value = '';
      updateTitleSearchUI();
      closeTitleSearch();
      titleSearchInput.blur();
      if (needsRefresh) {
        triggerTitleSearchRefresh(true);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      triggerTitleSearchRefresh(true);
      titleSearchInput.blur();
    }
  });

  addCallback('title-search-clear', 'click', () => {
    const needsRefresh = titleSearchInput.value.trim().length > 0 || Boolean(titleSearchDebounceTimer);
    titleSearchInput.value = '';
    updateTitleSearchUI();
    titleSearchInput.focus();
    if (needsRefresh) {
      triggerTitleSearchRefresh(true);
    }
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) {
      if (elementStyle('duplicate-import-overlay').display !== 'none') {
        event.preventDefault();
        resolveDuplicateImportDialog(null);
        return;
      }
      if (elementStyle('tag-manager-overlay').display !== 'none') {
        event.preventDefault();
        if (tagManagerEditingId !== null) {
          tagManagerEditingId = null;
          clearTagManagerError();
          renderTagManagerList();
        } else {
          closeTagManager();
        }
        return;
      }
      if (elementStyle('tag-editor-overlay').display !== 'none') {
        event.preventDefault();
        closeTagEditor();
        return;
      }
      if (elementStyle('reader-view').display === 'none' && closeBookshelfMenus()) {
        event.preventDefault();
        return;
      }
    }
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (isSelectionModeActive ||
        elementStyle('reader-view').display !== 'none' ||
        elementStyle('tag-editor-overlay').display !== 'none' ||
        elementStyle('tag-manager-overlay').display !== 'none' ||
        elementStyle('duplicate-import-overlay').display !== 'none') {
      return;
    }
    const targetTag = event.target && event.target.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT' ||
        (event.target && event.target.isContentEditable)) {
      return;
    }
    event.preventDefault();
    openTitleSearch();
  });

  // --- Consolidated Click Handler to Close Menus ---
  window.addEventListener('click', (event) => {
    const isFilterBtn = event.target.closest('.filter-btn');
    const isInsideFilterOptions = event.target.closest('.filter-options');
    const isInsideTitleSearch = event.target.closest('#title-search');

    if (!isInsideTitleSearch &&
        titleSearchContainer.classList.contains('open') &&
        titleSearchInput.value.trim() === '') {
      closeTitleSearch();
    }

    if (!isFilterBtn && !isInsideFilterOptions) {
      closeBookshelfMenus();
    } else if (isFilterBtn) {
      // If clicking a filter/menu button, close all OTHER menus (including book tile menus)
      const keepId =
        isFilterBtn.id === 'state-filter-btn' ? 'state-filter-options' :
        isFilterBtn.id === 'tag-filter-btn' ? 'tag-filter-options' :
        isFilterBtn.id === 'app-menu-btn' ? 'app-menu-options' : null;
      const keepEl = keepId ? document.getElementById(keepId) : null;
      closeBookshelfMenus({ except: keepEl });
    }
  });

  // --- Event Listeners for Menu Actions ---
  addCallback('select-books-menu-item', 'click', (e) => {
    e.preventDefault();
    appMenuOptions.classList.remove('show');
    if (!isSelectionModeActive) {
      enterSelectionMode();
    }
  });

  addCallback('export-progress-menu-item', 'click', (e) => {
    e.preventDefault();
    exportProgress();
    appMenuOptions.classList.remove('show');
  });

  addCallback('import-progress-menu-item', 'click', (e) => {
    e.preventDefault();
    importFileInput.click();
    appMenuOptions.classList.remove('show');
  });

  addCallback('fullscreen-menu-item', 'click', (e) => {
    e.preventDefault();
    appMenuOptions.classList.remove('show');
    toggleFullscreen();
  });

  addCallback('dark-mode-menu-item', 'click', (e) => {
    e.preventDefault();
    toggleDarkMode();
    appMenuOptions.classList.remove('show');
  });

  addCallback('quit-app-menu-item', 'click', (e) => {
    e.preventDefault();
    window.close();
    appMenuOptions.classList.remove('show');
  });

  // --- Event Listeners for Filter Changes ---
  stateFilterOptions.addEventListener('change', () => {
    saveStateFilters();
    updateStateFilterUI();
    displayBooks();
  });
  tagFilterOptions.addEventListener('change', () => {
    saveTagFilters();
    updateTagFilterUI();
    displayBooks();
  });
  importFileInput.addEventListener('change', importProgress);

  // Bulk action event listeners
  addCallback('bulk-cancel', 'click', exitSelectionMode);

  addCallback('bulk-delete', 'click', bulkDelete);
  addCallback('bulk-state-change', 'change', bulkUpdateState);
  addCallback('bulk-add-tag', 'change', bulkAddTag);
  addCallback('bulk-remove-tag', 'change', bulkRemoveTag);

  // Tag Editor buttons
  addCallback('tag-editor-cancel', 'click', closeTagEditor);
  addCallback('tag-editor-save', 'click', saveBookTags);
  addCallback('add-tag-btn', 'click', addNewTagFromInput);
  addCallback('new-tag-name', 'keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      addNewTagFromInput();
    }
  });

  // Tag Manager buttons
  addCallback('tag-manager-close', 'click', closeTagManager);
  addCallback('tag-manager-done', 'click', closeTagManager);
  addCallback('tag-manager-overlay', 'click', (e) => {
    if (e.target === e.currentTarget) {
      closeTagManager();
    }
  });
  addCallback('tag-manager-add-btn', 'click', createTagFromManager);
  addCallback('tag-manager-new-input', 'keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      createTagFromManager();
    }
  });

  // Duplicate Import Confirmation Modal buttons
  addCallback('duplicate-import-close', 'click', () => resolveDuplicateImportDialog(null));
  addCallback('duplicate-import-cancel', 'click', () => resolveDuplicateImportDialog(null));
  addCallback('duplicate-import-overlay', 'click', (e) => {
    if (e.target === e.currentTarget) {
      resolveDuplicateImportDialog(null);
    }
  });
  addCallback('duplicate-import-confirm', 'click', () => {
    const selected = duplicateImportEntries.filter(entry => !entry.duplicateKind || entry.includeDuplicate);
    resolveDuplicateImportDialog(selected);
  });
  setupScrollObserver();
});

function saveStateFilters() {
  const checkedStates = [
    ...document.querySelectorAll('#state-filter-options input[name="state"]:checked')
  ].map(cb => cb.value);
  localStorage.setItem('ler-filter-states', JSON.stringify(checkedStates));
}

function updateStateFilterUI() {
  const stateBtn = document.getElementById('state-filter-btn');
  if (!stateBtn) return;
  const allCheckboxes = [
    ...document.querySelectorAll('#state-filter-options input[name="state"]')
  ];
  const checkedCheckboxes = allCheckboxes.filter(cb => cb.checked);
  const isFiltered = checkedCheckboxes.length < allCheckboxes.length;
  stateBtn.classList.toggle('active', isFiltered);
  if (isFiltered) {
    const labels = checkedCheckboxes.map(cb => cb.parentElement.textContent.trim());
    stateBtn.title = labels.length > 0
      ? `Filtering by state: ${labels.join(', ')}`
      : 'Filtering by state: none selected';
  } else {
    stateBtn.title = 'Filter by state';
  }
}

function updateTagFilterUI() {
  const tagBtn = document.getElementById('tag-filter-btn');
  if (!tagBtn) return;
  const checkedCheckboxes = [
    ...document.querySelectorAll('#tag-filter-options input[name="tag"]:checked')
  ];
  const isFiltered = checkedCheckboxes.length > 0;
  tagBtn.classList.toggle('active', isFiltered);
  if (isFiltered) {
    const labels = checkedCheckboxes.map(cb => cb.parentElement.textContent.trim());
    tagBtn.title = `Filtering by tag: ${labels.join(', ')}`;
  } else {
    tagBtn.title = 'Filter by tag';
  }
}

function restoreStateFilters() {
  const saved = localStorage.getItem('ler-filter-states');
  if (saved) {
    try {
      const savedStates = JSON.parse(saved);
      if (Array.isArray(savedStates)) {
        const savedSet = new Set(savedStates);
        document.querySelectorAll('#state-filter-options input[name="state"]').forEach(cb => {
          cb.checked = savedSet.has(cb.value);
        });
      }
    } catch (e) {
      console.warn('Could not restore state filters:', e);
    }
  }
  updateStateFilterUI();
}

function saveTagFilters() {
  const checkedTags = [
    ...document.querySelectorAll('#tag-filter-options input[name="tag"]:checked')
  ].map(cb => cb.value === UNTAGGED_TAG_FILTER
    ? UNTAGGED_TAG_FILTER
    : parseInt(cb.value, 10));
  localStorage.setItem('ler-filter-tags', JSON.stringify(checkedTags));
}

function saveSortBy() {
  const sortBySelect = document.getElementById('sort-by');
  if (sortBySelect) {
    localStorage.setItem('ler-sort-by', sortBySelect.value);
  }
}

function restoreSortBy() {
  const savedSortBy = localStorage.getItem('ler-sort-by');
  const sortBySelect = document.getElementById('sort-by');
  if (savedSortBy && sortBySelect &&
      [...sortBySelect.options].some(opt => opt.value === savedSortBy)) {
    sortBySelect.value = savedSortBy;
  }
}

function normalizeSearchText(text) {
  return (text || '').normalize('NFKC').toLowerCase();
}

function getTitleSearchQuery() {
  const input = document.getElementById('title-search-input');
  if (!input) return '';
  return normalizeSearchText(input.value).trim();
}

function updateTitleSearchUI() {
  const searchInput = document.getElementById('title-search-input');
  const searchBtn = document.getElementById('title-search-btn');
  const clearBtn = document.getElementById('title-search-clear');
  if (!searchInput || !searchBtn || !clearBtn) return;

  const rawValue = searchInput.value;
  const trimmedValue = rawValue.trim();
  clearBtn.style.display = rawValue.length > 0 ? 'inline-block' : 'none';
  searchBtn.classList.toggle('active', trimmedValue.length > 0);
  searchBtn.title = trimmedValue.length > 0
    ? `Searching: "${trimmedValue}"`
    : 'Search by title';
}

function openTitleSearch() {
  const searchContainer = document.getElementById('title-search');
  const searchBtn = document.getElementById('title-search-btn');
  const searchInput = document.getElementById('title-search-input');
  if (!searchContainer || !searchBtn || !searchInput) return;

  ['state-filter-options', 'tag-filter-options', 'app-menu-options'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('show');
  });

  searchContainer.classList.add('open');
  searchBtn.setAttribute('aria-expanded', 'true');
  searchInput.focus();
  if (searchInput.value.length > 0) {
    searchInput.select();
  }
}

function closeTitleSearch() {
  const searchContainer = document.getElementById('title-search');
  const searchBtn = document.getElementById('title-search-btn');
  const searchInput = document.getElementById('title-search-input');
  if (!searchContainer || !searchBtn || !searchInput) return;

  if (searchInput.value.trim() === '' && searchInput.value !== '') {
    searchInput.value = '';
    updateTitleSearchUI();
  }
  searchContainer.classList.remove('open');
  searchBtn.setAttribute('aria-expanded', 'false');
}

function triggerTitleSearchRefresh(immediate = false) {
  if (titleSearchDebounceTimer) {
    clearTimeout(titleSearchDebounceTimer);
    titleSearchDebounceTimer = null;
  }
  const runRefresh = () => {
    const bookGrid = document.getElementById('book-grid');
    if (bookGrid) {
      bookGrid.scrollTop = 0;
    }
    displayBooks();
  };
  if (immediate) {
    runRefresh();
  } else {
    titleSearchDebounceTimer = setTimeout(() => {
      titleSearchDebounceTimer = null;
      runRefresh();
    }, 150);
  }
}

async function populateTagFilter() {
  const optionsContainer = document.getElementById('tag-filter-options');
  optionsContainer.innerHTML = ''; // Clear existing

  const transaction = db.transaction([STORE_TAGS_NAME], 'readonly');
  const tags = await new Promise(resolve => transaction.objectStore(STORE_TAGS_NAME)
                                 .getAll().onsuccess = e => resolve(e.target.result));

  tags.sort((a, b) => a.name.localeCompare(b.name));

  populateBulkTagDropdowns(tags); // New call to populate bulk dropdowns

  const appendManageTagsAction = () => {
    const manageDivider = document.createElement('hr');
    manageDivider.className = 'filter-options-divider';
    optionsContainer.appendChild(manageDivider);

    const manageBtn = document.createElement('button');
    manageBtn.type = 'button';
    manageBtn.className = 'tag-filter-manage-btn';
    manageBtn.textContent = 'Edit Tags...';
    manageBtn.addEventListener('click', () => {
      optionsContainer.classList.remove('show');
      openTagManager();
    });
    optionsContainer.appendChild(manageBtn);
  };

  if (tags.length === 0) {
    const message = document.createElement('div');
    message.className = 'tag-filter-empty';
    message.textContent = 'No tags created yet.';
    optionsContainer.appendChild(message);
    appendManageTagsAction();
    updateTagFilterUI();
    return;
  }

  let savedTagIds = new Set();
  let savedUntagged = false;
  const savedTagsJson = localStorage.getItem('ler-filter-tags');
  if (savedTagsJson) {
    try {
      const parsed = JSON.parse(savedTagsJson);
      if (Array.isArray(parsed)) {
        parsed.forEach(item => {
          if (item === UNTAGGED_TAG_FILTER) {
            savedUntagged = true;
          } else {
            const parsedId = parseInt(item, 10);
            if (!Number.isNaN(parsedId)) {
              savedTagIds.add(parsedId);
            }
          }
        });
      }
    } catch (e) {
      console.warn('Could not restore tag filters:', e);
    }
  }

  const untaggedLabel = document.createElement('label');
  untaggedLabel.className = 'special-tag-option';
  const untaggedCheckbox = document.createElement('input');
  untaggedCheckbox.type = 'checkbox';
  untaggedCheckbox.name = 'tag';
  untaggedCheckbox.value = UNTAGGED_TAG_FILTER;
  untaggedCheckbox.checked = savedUntagged;
  untaggedLabel.appendChild(untaggedCheckbox);
  untaggedLabel.appendChild(document.createTextNode(' Untagged'));
  optionsContainer.appendChild(untaggedLabel);

  const divider = document.createElement('hr');
  divider.className = 'filter-options-divider';
  optionsContainer.appendChild(divider);

  tags.forEach(tag => {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'tag';
    checkbox.value = tag.id;
    checkbox.checked = savedTagIds.has(tag.id);
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(` ${tag.name}`));
    optionsContainer.appendChild(label);
  });
  appendManageTagsAction();
  updateTagFilterUI();
}

function populateBulkTagDropdowns(tags) {
  const addSelect = document.getElementById('bulk-add-tag');
  const removeSelect = document.getElementById('bulk-remove-tag');
  addSelect.innerHTML = '<option value="">Add tag...</option>';
  removeSelect.innerHTML = '<option value="">Remove tag...</option>';

  tags.forEach(tag => {
    const option1 = document.createElement('option');
    option1.value = tag.id;
    option1.textContent = tag.name;
    addSelect.appendChild(option1);

    const option2 = document.createElement('option');
    option2.value = tag.id;
    option2.textContent = tag.name;
    removeSelect.appendChild(option2);
  });

  const newTagOption = document.createElement('option');
  newTagOption.value = '__new__';
  newTagOption.textContent = '+ New tag...';
  addSelect.appendChild(newTagOption);
}

async function bulkAddTag(event) {
  const rawValue = event.target.value;
  if (!rawValue || selectedBookIds.size === 0) {
    event.target.value = '';
    return;
  }

  let tagId;
  let tagName;

  if (rawValue === '__new__') {
    event.target.value = '';
    const entered = prompt('Enter a new tag name:');
    const normalized = normalizeTagName(entered);
    if (!normalized) return;
    try {
      const tag = await createOrGetTag(normalized);
      if (!tag) return;
      tagId = tag.id;
      tagName = tag.name;
      if (tag.created) {
        await populateTagFilter();
      }
    } catch (err) {
      console.error('Failed to create tag:', err);
      alert('Failed to create tag.');
      return;
    }
  } else {
    tagId = parseInt(rawValue, 10);
    if (!tagId) {
      event.target.value = '';
      return;
    }
    tagName = event.target.options[event.target.selectedIndex].text;
    event.target.value = '';
  }

  await new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_BOOK_TAGS_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_BOOK_TAGS_NAME);
    const req = store.index('by_tagId').getAll(tagId);
    req.onsuccess = (e) => {
      const alreadyTaggedBookIds = new Set(e.target.result.map(assoc => assoc.bookId));
      for (const bookId of selectedBookIds) {
        if (!alreadyTaggedBookIds.has(bookId)) {
          store.add({ bookId, tagId });
        }
      }
    };
    transaction.oncomplete = resolve;
    transaction.onerror = (e) => reject(e.target.error);
  });

  if (document.querySelector('#tag-filter-options input[name="tag"]:checked')) {
    displayBooks();
  }
  alert(`${selectedBookIds.size} book(s) tagged with "${tagName}".`);
}

async function bulkRemoveTag(event) {
  const tagId = parseInt(event.target.value, 10);
  if (!tagId || selectedBookIds.size === 0) {
    event.target.value = '';
    return;
  }

  const transaction = db.transaction([STORE_BOOK_TAGS_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_BOOK_TAGS_NAME);
  const bookIndex = store.index('by_bookId');

  for (const bookId of selectedBookIds) {
    const request = bookIndex.openCursor(IDBKeyRange.only(bookId));
    request.onsuccess = e => {
      const cursor = e.target.result;
      if (cursor) {
        if (cursor.value.tagId === tagId) {
          cursor.delete();
        }
        cursor.continue();
      }
    };
  }

  await new Promise(resolve => transaction.oncomplete = resolve);
  const tagName = event.target.options[event.target.selectedIndex].text;
  event.target.value = ""; // Reset dropdown
  if (document.querySelector('#tag-filter-options input[name="tag"]:checked')) {
    displayBooks();
  }
  alert(`Tag "${tagName}" removed from ${selectedBookIds.size} book(s).`);
}

async function bulkDelete() {
  const numSelected = selectedBookIds.size;
  if (numSelected === 0) return;
  if (confirm(`Are you sure you want to delete ${numSelected} book(s)?`)) {
    for (const bookId of selectedBookIds) {
      // Pass false to prevent re-displaying books each time
      deleteBook(bookId, false);
    }
    exitSelectionMode();
    displayBooks(); // Refresh the book list once at the end
  }
}

async function bulkUpdateState(event) {
  const state = event.target.value;
  if (!state) return;

  const promises = [];
  for (const bookId of selectedBookIds) {
    // Pass false to prevent re-displaying
    promises.push(updateBookState(bookId, state, false));
  }
  await Promise.all(promises);

  event.target.value = ""; // Reset dropdown
  exitSelectionMode();
  displayBooks(); // Refresh list at the end
}

function updateProgressIndicator() {
  const indicator = document.getElementById('progress-indicator');
  if (!indicator) return;
  if (!currentBookId || (currentBookType === 'epub' && !currentView)) {
    indicator.style.display = 'none';
    return;
  }

  indicator.style.display = 'block';

  if (currentBookType === 'cbz') {
    if (comicBookPages.length > 0) {
      indicator.textContent = `(${currentComicPage + 1}/${comicBookPages.length})`;
    } else {
      indicator.textContent = '';
    }
  } else { // epub
    const location = currentView.lastLocation;
    if (location && Number.isFinite(location.fraction)) {
      indicator.textContent = `(${(location.fraction * 100).toFixed(0)}%)`;
    } else {
      indicator.textContent = '';
    }
  }
}

function destroyCurrentEpubView() {
  if (currentView) {
    if (currentView.isFixedLayout || currentView.renderer?.getContents().length > 0) {
      currentView.close();
    }
    currentView = null;
  }
  if (currentBook) {
    currentBook.destroy();
    currentBook = null;
  }
  epubDocIndices = new WeakMap();
  if (currentSliderInputHandler) {
    const slider = document.getElementById('progress-slider');
    slider.removeEventListener('input', currentSliderInputHandler);
    currentSliderInputHandler = null;
  }
}

function isEndOfBookOverlayOpen() {
  const overlay = document.getElementById('end-of-book-overlay');
  return Boolean(overlay && overlay.style.display !== 'none');
}

function revokeEndOfBookThumbUrls() {
  activeEndOfBookThumbUrls.forEach(url => URL.revokeObjectURL(url));
  activeEndOfBookThumbUrls = [];
}

function hideEndOfBookOverlay() {
  ++endOfBookRenderToken;
  revokeEndOfBookThumbUrls();
  const overlay = document.getElementById('end-of-book-overlay');
  if (overlay) {
    overlay.style.display = 'none';
  }
  const list = document.getElementById('end-of-book-list');
  if (list) {
    list.innerHTML = '';
  }
}

function getBookSortKey(name) {
  return (name || '').replace(/\.(cbz|epub)$/i, '').normalize('NFKC');
}

async function switchToBook(targetBookId) {
  if (!targetBookId || isClosing) return;
  hideEndOfBookOverlay();
  await closeReader({ returnToLibrary: false });
  openBook(targetBookId);
}

async function showEndOfBookOverlay() {
  const overlay = document.getElementById('end-of-book-overlay');
  const list = document.getElementById('end-of-book-list');
  const heading = document.getElementById('end-of-book-heading');
  if (!overlay || !list || !currentBookId || !db) return;

  const token = ++endOfBookRenderToken;
  const finishedBookId = currentBookId;
  hideControls();

  let allMetadata = [];
  try {
    allMetadata = await new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_METADATA_NAME], 'readonly');
      const req = tx.objectStore(STORE_METADATA_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch (e) {
    console.error('Error loading books for end-of-book overlay:', e);
    return;
  }
  if (token !== endOfBookRenderToken || currentBookId !== finishedBookId) return;

  const sorted = allMetadata.slice().sort((a, b) => {
    const cmp = getBookSortKey(a.name).localeCompare(
      getBookSortKey(b.name), undefined, { numeric: true }
    );
    return cmp !== 0 ? cmp : (a.bookId - b.bookId);
  });

  const currentIdx = sorted.findIndex(m => m.bookId === finishedBookId);
  const windowSize = 5;
  let start = 0;
  let end = sorted.length;
  if (currentIdx >= 0) {
    start = Math.max(0, currentIdx - 1);
    end = Math.min(sorted.length, currentIdx + 4);
    if (end - start < windowSize) {
      if (start === 0) {
        end = Math.min(sorted.length, windowSize);
      } else if (end === sorted.length) {
        start = Math.max(0, end - windowSize);
      }
    }
  } else {
    end = Math.min(sorted.length, windowSize);
  }
  const nearby = sorted.slice(start, end);

  if (heading) {
    const currentMeta = currentIdx >= 0 ? sorted[currentIdx] : null;
    const displayTitle = currentMeta
      ? (currentMeta.name || '').replace(/\.(cbz|epub)$/i, '')
      : (document.getElementById('book-title-display')?.textContent || '');
    heading.textContent = displayTitle ? `Finished: ${displayTitle}` : 'Finished';
  }

  revokeEndOfBookThumbUrls();
  list.innerHTML = '';

  const thumbSlots = [];
  nearby.forEach((item, offset) => {
    const sortedIdx = start + offset;
    const isCurrent = item.bookId === finishedBookId;
    const isImmediateNext = currentIdx >= 0 && sortedIdx === currentIdx + 1;
    const state = item.state || 'unread';
    const stateText = state.charAt(0).toUpperCase() + state.slice(1);
    const titleText = (item.name || '').replace(/\.(cbz|epub)$/i, '') || `Book ${item.bookId}`;

    const row = document.createElement(isCurrent ? 'div' : 'button');
    if (!isCurrent) row.type = 'button';
    row.className = 'end-of-book-item' +
      (isCurrent ? ' is-current' : '') +
      (isImmediateNext ? ' is-next' : '');
    row.dataset.bookId = item.bookId;

    const thumb = document.createElement('div');
    thumb.className = 'end-of-book-thumb';
    thumb.textContent = (item.type || 'epub').toUpperCase();
    row.appendChild(thumb);
    thumbSlots.push({ bookId: item.bookId, thumb, titleText });

    const metaDiv = document.createElement('div');
    metaDiv.className = 'end-of-book-meta';

    const titleDiv = document.createElement('div');
    titleDiv.className = 'end-of-book-title';
    titleDiv.textContent = titleText;
    metaDiv.appendChild(titleDiv);

    const subDiv = document.createElement('div');
    subDiv.className = 'end-of-book-sub';
    const badge = document.createElement('span');
    badge.className = `end-of-book-state state-${state}`;
    badge.textContent = stateText;
    subDiv.appendChild(badge);

    if (isCurrent) {
      const hint = document.createElement('span');
      hint.className = 'end-of-book-hint';
      hint.textContent = 'Just finished';
      subDiv.appendChild(hint);
    } else if (isImmediateNext) {
      const hint = document.createElement('span');
      hint.className = 'end-of-book-hint';
      hint.textContent = 'Next in order';
      subDiv.appendChild(hint);
    }

    metaDiv.appendChild(subDiv);
    row.appendChild(metaDiv);

    if (!isCurrent) {
      row.addEventListener('click', (event) => {
        event.stopPropagation();
        switchToBook(item.bookId);
      });
    }

    list.appendChild(row);
  });

  overlay.style.display = 'flex';

  // Populate cached cover thumbnails asynchronously
  thumbSlots.forEach(async ({ bookId, thumb, titleText }) => {
    try {
      const coverRec = await getFromDB(STORE_COVERS_NAME, bookId);
      if (token !== endOfBookRenderToken || !thumb.isConnected) return;
      if (coverRec && coverRec.coverImage instanceof Blob) {
        const url = URL.createObjectURL(coverRec.coverImage);
        activeEndOfBookThumbUrls.push(url);
        const img = document.createElement('img');
        img.src = url;
        img.alt = titleText;
        thumb.textContent = '';
        thumb.appendChild(img);
      }
    } catch (e) {
      // Keep text placeholder if cover load fails
    }
  });
}

async function closeReader({ returnToLibrary = true } = {}) {
  if (isClosing) return; // Prevent re-entrancy
  isClosing = true;

  ++currentEpubOpenId;
  isNavigating = false;
  cbzPanOffsets = [0];
  cbzPanIndex = 0;
  cbzStageBaseWidth = 0;
  cbzStageBaseHeight = 0;
  resetCbzZoomState();
  resetViewerTransform();
  hideEndOfBookOverlay();

  stopReading(); // Stop any active TTS
  await saveLastLocation();

  destroyCurrentEpubView();

  const readerView = document.getElementById('reader-view');
  window.removeEventListener('keydown', handleKeyPress);
  removeMouseHandlers(readerView);
  hideControls();

  document.getElementById('viewer').innerHTML = '';
  clearPageBookmarkIndicators();
  clearProgressBookmarkMarkers();
  clearProgressTocMarkers();
  clearJumpHistory();
  elementStyle('help-overlay').display = 'none';
  if (returnToLibrary) {
    elementStyle('reader-view').display = 'none';
    // Restore scrolling for the main view
    document.body.style.overflow = '';
    // Restore flex display
    elementStyle('book-management').display = 'flex';
  }

  // Reset comic book specific things
  readerView.classList.remove('comic-mode');
  readerView.classList.remove('has-cbz-toc');
  readerView.classList.remove('has-cbz-comicinfo-changes');
  readerView.removeAttribute('data-direction');
  comicBookPages = [];
  currentComicPage = 0;
  soloPageExceptions = [];
  soloPageAlignments = {};
  currentComicSpreadCanPair = false;
  comicInfoTocEntries = [];
  cbzTocBookmarkEntries = [];
  removedCbzTocPages = new Set();
  isEditingCbzToc = false;
  bakedCbzComicInfoState = null;
  cbzComicInfoCheckToken++;

  if (returnToLibrary) {
    displayBooks(); // Refresh the book list
  }
  currentBookId = null;
  currentBookType = null;
  currentBookDirection = 'ltr';
  rawEpubBookDir = null;
  currentDirectionOverride = null;
  currentWritingModeOverride = null;
  currentResetTextFlow = false;
  if (returnToLibrary) {
    document.title = 'Local Ebook Reader';
  }

  isClosing = false; // Release the lock
}

function getEpubLocationCfi(location) {
  if (!location || !location.cfi) return null;
  return CFI.collapse(location.cfi);
}

async function saveLastLocation(setFinished) {
  if (currentBookType === 'cbz') {
    if (!currentBookId || comicBookPages.length === 0) {
      return;
    }
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_METADATA_NAME);
      const request = store.get(currentBookId);

      request.onsuccess = () => {
        const data = request.result || { bookId: currentBookId };
        data.lastLocation = currentComicPage.toString();
        if (setFinished) {
          data.state = 'finished';
        }
        data.progress = (comicBookPages.length > 0
                         ? (currentComicPage + 1) / comicBookPages.length
                         : 0);
        data.lastReadTimestamp = Date.now();
        store.put(data);
      };
      transaction.oncomplete = resolve;
      transaction.onerror = (event) => reject(event.target.error);
    });
  } else { // EPUB
    if (!currentView || !currentBookId) {
      return;
    }

    try {
      const location = currentView.lastLocation;
      const cfi = getEpubLocationCfi(location);
      if (!cfi) {
        return;
      }
      const progress = Number.isFinite(location.fraction) ? location.fraction : null;

      return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_METADATA_NAME);

        transaction.oncomplete = () => {
          resolve();
        };
        transaction.onerror = (event) => {
          console.error("Transaction error on saveLastLocation:", event.target.error);
          reject(event.target.error);
        };

        const request = store.get(currentBookId);
        request.onsuccess = () => {
          const data = request.result || { bookId: currentBookId };
          data.lastLocation = cfi;
          if (setFinished) {
            data.state = 'finished';
          }
          if (Number.isFinite(progress)) {
            data.progress = progress;
          }
          data.lastReadTimestamp = Date.now();
          store.put(data);
        };
      });
    } catch (e) {
      // This can happen if the rendition is not ready yet
      console.warn("Could not save last location:", e);
    }
  }
}

function saveBookSettings() {
  return new Promise((resolve, reject) => {
    if (!currentBookId) {
      return resolve(); // Nothing to save for
    }

    const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_METADATA_NAME);

    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onerror = (event) => {
      console.error("Transaction error on saveBookSettings:", event.target.error);
      reject(event.target.error);
    };

    const request = store.get(currentBookId);
    request.onsuccess = () => {
      const data = request.result || { bookId: currentBookId };
      data.fontSize = currentFontSize;
      data.lineHeight = currentLineHeight;
      data.font = currentFont;
      store.put(data);
    };
  });
}

const EPUB_SERIF_FONTS = ('"MS PMincho", "Hiragino Mincho ProN", "Yu Mincho", ' +
                          '"YuMincho", "serif-ja", serif');
const EPUB_SANS_FONTS = ('"Hiragino Kaku Gothic ProN", "Yu Gothic", "YuGothic", ' +
                         '"sans-serif-ja", sans-serif');
const EPUB_MARGIN_PX = 16;
const EPUB_COLUMN_MODE_STORAGE_KEY = 'ler-epub-columns';
const HORIZONTAL_EPUB_DEFAULT_MAX_INLINE_PX = 720;
const HORIZONTAL_EPUB_DEFAULT_GAP_RATIO = 0.07;
const VERTICAL_EPUB_GAP_CHARS = 2.5;
const VERTICAL_EPUB_MAX_GAP_RATIO = 0.1;
const VERTICAL_EPUB_FALLBACK_GAP_RATIO = 0.07;
const VERTICAL_EPUB_TWO_TIER_MIN_CHARS = 30;

function syncRendererAttrs(renderer, targetAttrs, shouldRender) {
  let changed = false;
  let triggeredRender = false;
  for (const [name, value] of Object.entries(targetAttrs)) {
    const current = renderer.getAttribute(name);
    if (value === null) {
      if (current !== null) {
        renderer.removeAttribute(name);
        changed = true;
        if (name === 'max-inline-size') triggeredRender = true;
      }
    } else if (current !== value) {
      renderer.setAttribute(name, value);
      changed = true;
      if (name === 'max-inline-size') triggeredRender = true;
    }
  }
  if (changed && shouldRender && !triggeredRender) {
    renderer.render();
  }
}

function updateEpubColumnLayout(doc = null) {
  if (!currentView || currentView.isFixedLayout || !currentView.renderer) return;
  const renderer = currentView.renderer;
  const targetDoc = doc || renderer.getContents()[0]?.doc;
  if (!targetDoc || !targetDoc.body) return;

  const viewer = document.getElementById('viewer');
  const win = targetDoc.defaultView;
  const bodyStyle = win.getComputedStyle(targetDoc.body);
  const isVertical = bodyStyle.writingMode === 'vertical-rl' ||
    bodyStyle.writingMode === 'vertical-lr';
  const shouldRender = !doc;

  if (!isVertical) {
    if (currentEpubColumnMode === '1') {
      syncRendererAttrs(renderer, {
        'gap': null,
        'max-column-count': '1',
        'max-inline-size': null,
      }, shouldRender);
    } else if (currentEpubColumnMode === '2') {
      const availWidth = Math.max(1, viewer.clientWidth * (1 - HORIZONTAL_EPUB_DEFAULT_GAP_RATIO));
      const maxInlinePx = Math.min(
        HORIZONTAL_EPUB_DEFAULT_MAX_INLINE_PX,
        Math.max(1, Math.floor(availWidth / 2))
      );
      syncRendererAttrs(renderer, {
        'gap': null,
        'max-column-count': '2',
        'max-inline-size': `${maxInlinePx}px`,
      }, shouldRender);
    } else {
      syncRendererAttrs(renderer, {
        'gap': null,
        'max-column-count': null,
        'max-inline-size': null,
      }, shouldRender);
    }
    return;
  }

  const avail = Math.max(1, viewer.clientHeight - 2 * EPUB_MARGIN_PX);
  const charPx = parseFloat(bodyStyle.fontSize);
  const hasValidCharPx = Number.isFinite(charPx) && charPx > 0;
  const gap = hasValidCharPx
    ? Math.min(VERTICAL_EPUB_GAP_CHARS * charPx, avail * VERTICAL_EPUB_MAX_GAP_RATIO)
    : (VERTICAL_EPUB_FALLBACK_GAP_RATIO / (1 - VERTICAL_EPUB_FALLBACK_GAP_RATIO)) * avail;
  const gapPct = `${((gap / (avail + gap)) * 100).toFixed(4)}%`;
  const tierHeight = avail / 2 - gap;
  const tiers = currentEpubColumnMode === '1'
    ? 1
    : currentEpubColumnMode === '2'
      ? 2
      : (hasValidCharPx && tierHeight >= VERTICAL_EPUB_TWO_TIER_MIN_CHARS * charPx ? 2 : 1);
  const maxColumnCount = String(tiers);
  const maxInlineSize = `${Math.ceil(avail / tiers)}px`;

  syncRendererAttrs(renderer, {
    'gap': gapPct,
    'max-column-count': maxColumnCount,
    'max-inline-size': maxInlineSize,
  }, shouldRender);
}

function saveEpubLayoutOverrides() {
  return new Promise((resolve, reject) => {
    if (!currentBookId) return resolve();
    const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_METADATA_NAME);
    transaction.oncomplete = resolve;
    transaction.onerror = (event) => reject(event.target.error);
    const request = store.get(currentBookId);
    request.onsuccess = () => {
      const data = request.result || { bookId: currentBookId };
      if (currentDirectionOverride) {
        data.direction = currentDirectionOverride;
      } else {
        delete data.direction;
      }
      if (currentWritingModeOverride) {
        data.writingMode = currentWritingModeOverride;
      } else {
        delete data.writingMode;
      }
      if (currentResetTextFlow) {
        data.resetTextFlow = true;
      } else {
        delete data.resetTextFlow;
      }
      store.put(data);
    };
  });
}

function updateEpubLayoutControls() {
  const dirSelect = document.getElementById('epub-direction-override');
  const wmSelect = document.getElementById('epub-writing-mode-override');
  const columnModeSelect = document.getElementById('epub-column-mode');
  const resetCheckbox = document.getElementById('epub-reset-text-flow');
  const options = document.getElementById('epub-layout-options');
  const toggle = document.getElementById('epub-layout-toggle');
  if (!dirSelect || !wmSelect || !columnModeSelect || !resetCheckbox || !options || !toggle) return;

  dirSelect.value = currentDirectionOverride || '';
  wmSelect.value = currentWritingModeOverride || '';
  columnModeSelect.value = currentEpubColumnMode;
  resetCheckbox.checked = currentResetTextFlow;
  options.classList.toggle('fixed-layout', Boolean(currentView && currentView.isFixedLayout));
  toggle.classList.toggle(
    'active',
    Boolean(currentDirectionOverride || currentWritingModeOverride || currentResetTextFlow)
  );
}

function toggleEpubLayoutMenu() {
  if (!currentView) return;
  const menu = document.getElementById('epub-layout-options');
  const toggle = document.getElementById('epub-layout-toggle');
  if (!menu || !toggle) return;
  if (!menu.classList.contains('show')) {
    updateEpubLayoutControls();
    menu.classList.add('show');
    toggle.setAttribute('aria-expanded', 'true');
    clearTimeout(controlsTimer);
  } else {
    closeEpubLayoutMenu();
    resetControlsTimerIfActive();
  }
}

async function reloadCurrentEpub() {
  if (!currentBookId || currentBookType !== 'epub') return;
  const bookId = currentBookId;
  stopReading();
  await saveLastLocation();
  const [bookRecord, metadataRecord] = await Promise.all([
    getFromDB(STORE_BOOKS_NAME, bookId),
    getFromDB(STORE_METADATA_NAME, bookId)
  ]);
  if (!bookRecord || currentBookId !== bookId) return;
  await openRendition(bookRecord.data, metadataRecord);
}

function handleEpubColumnModeChange() {
  const val = document.getElementById('epub-column-mode').value;
  currentEpubColumnMode = (val === '1' || val === '2') ? val : 'auto';
  localStorage.setItem(EPUB_COLUMN_MODE_STORAGE_KEY, currentEpubColumnMode);
  updateEpubLayoutControls();
  updateEpubColumnLayout();
}

async function handleEpubLayoutOverrideChange() {
  const dirVal = document.getElementById('epub-direction-override').value;
  const wmVal = document.getElementById('epub-writing-mode-override').value;
  currentDirectionOverride = (dirVal === 'ltr' || dirVal === 'rtl') ? dirVal : null;
  currentWritingModeOverride =
    (wmVal === 'horizontal-tb' || wmVal === 'vertical-rl') ? wmVal : null;
  currentResetTextFlow = document.getElementById('epub-reset-text-flow').checked;
  updateEpubLayoutControls();
  await saveEpubLayoutOverrides();
  await reloadCurrentEpub();
}

function resolveEffectiveEpubDirection(doc = null) {
  if (currentDirectionOverride === 'ltr' || currentDirectionOverride === 'rtl') {
    return currentDirectionOverride;
  }
  if (rawEpubBookDir === 'ltr' || rawEpubBookDir === 'rtl') {
    return rawEpubBookDir;
  }
  if (doc && doc.body) {
    const writingMode = doc.defaultView.getComputedStyle(doc.body).writingMode;
    if (writingMode === 'vertical-rl') {
      return 'rtl';
    }
  }
  return 'ltr';
}

function applyEffectiveEpubDirection(doc = null) {
  const nextDir = resolveEffectiveEpubDirection(doc);
  const changed = nextDir !== currentBookDirection;
  currentBookDirection = nextDir;
  document.getElementById('reader-view').dataset.direction = nextDir;
  if (changed) {
    updateProgressBookmarkMarkers();
    updateProgressTocMarkers();
    updateProgressJumpMarkers();
  }
}

function applyEpubStyles() {
  if (!currentView || !currentView.renderer || !currentView.renderer.setStyles) return;
  const fontFamily = currentFont === 'serif' ? EPUB_SERIF_FONTS : EPUB_SANS_FONTS;
  const themeRules = isDarkMode
    ? 'color: #e0e0e0 !important; background: #121212 !important;'
    : '';
  const writingModeRule = currentWritingModeOverride
    ? `writing-mode: ${currentWritingModeOverride} !important;`
    : '';
  const textFlowRootRules = currentResetTextFlow
    ? 'direction: ltr !important; text-align: start !important;'
    : '';
  const childOverrideRules = [
    currentWritingModeOverride ? 'writing-mode: inherit !important;' : '',
    currentResetTextFlow ? 'direction: inherit !important; text-align: inherit !important;' : ''
  ].filter(Boolean).join('\n      ');
  const childOverrideBlock = childOverrideRules
    ? `
    article, section, main, header, footer, aside, div, p, li, ul, ol, dl, dt, dd,
    blockquote, h1, h2, h3, h4, h5, h6, span, a {
      ${childOverrideRules}
    }`
    : '';
  currentView.renderer.setStyles(`
    html {
      font-size: ${currentFontSize}% !important;
      ${writingModeRule}
      ${textFlowRootRules}
      ${themeRules}
    }
    body {
      line-height: ${currentLineHeight} !important;
      font-family: ${fontFamily} !important;
      ${writingModeRule}
      ${textFlowRootRules}
      ${themeRules}
    }
    p, li, div, span, blockquote {
      line-height: inherit !important;
      font-family: inherit !important;
    }${childOverrideBlock}
  `);
  updateEpubColumnLayout();
}

async function increaseFontSize() {
  if (!currentView) return;
  currentFontSize += 10;
  applyEpubStyles();
  document.getElementById('font-size-value').textContent = currentFontSize + '%';
  await saveBookSettings();
}

async function decreaseFontSize() {
  if (!currentView) return;
  if (currentFontSize > 10) {
    currentFontSize -= 10;
    applyEpubStyles();
    document.getElementById('font-size-value').textContent = currentFontSize + '%';
    await saveBookSettings();
  }
}

async function increaseLineHeight() {
  if (!currentView) return;
  currentLineHeight = parseFloat((currentLineHeight + 0.1).toFixed(1));
  applyEpubStyles();
  document.getElementById('line-height-value').textContent = currentLineHeight;
  await saveBookSettings();
}

async function decreaseLineHeight() {
  if (!currentView) return;
  if (currentLineHeight > 1) {
    currentLineHeight = parseFloat((currentLineHeight - 0.1).toFixed(1));
    applyEpubStyles();
    document.getElementById('line-height-value').textContent = currentLineHeight;
    await saveBookSettings();
  }
}

function updateFullscreenButton() {
  const isFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const label = isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  const btn = document.getElementById('fullscreen-toggle');
  if (btn) {
    btn.classList.toggle('is-fullscreen', isFullscreen);
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', isFullscreen ? 'true' : 'false');
  }
  const menuItem = document.getElementById('fullscreen-menu-item');
  if (menuItem) {
    menuItem.textContent = isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen';
  }
}

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else if (document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch (err) {
    console.error('Error toggling fullscreen:', err);
  }
  updateFullscreenButton();
}

async function toggleDarkMode() {
  isDarkMode = !isDarkMode;
  localStorage.setItem('ler-dark-mode', isDarkMode);

  if (isDarkMode) {
    document.body.classList.add('dark-mode');
  } else {
    document.body.classList.remove('dark-mode');
  }

  applyEpubStyles();
}

async function toggleFont() {
  if (!currentView) return;
  if (currentFont === 'serif') {
    currentFont = 'sans-serif';
  } else {
    currentFont = 'serif';
  }
  await applyFont();
  await saveBookSettings();
}

async function applyFont() {
  if (!currentView) return;
  const fontToggleButton = document.getElementById('font-toggle');
  fontToggleButton.classList.toggle('serif', currentFont === 'serif');
  applyEpubStyles();
}

async function toggleDirection() {
  if (currentBookType !== 'cbz') return;

  if (currentBookDirection === 'ltr') {
    currentBookDirection = 'rtl';
  } else {
    currentBookDirection = 'ltr';
  }
  document.getElementById('reader-view').dataset.direction = currentBookDirection;
  updateDirectionButton();
  updateCbzFitModeButton();
  cbzPanOffsets = [0];
  cbzPanIndex = 0;
  cbzStageBaseWidth = 0;
  cbzStageBaseHeight = 0;
  resetCbzZoomState();

  // Save the new direction to metadata
  const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_METADATA_NAME);
  const request = store.get(currentBookId);
  request.onsuccess = () => {
    const data = request.result || { bookId: currentBookId };
    data.direction = currentBookDirection;
    store.put(data);
  };
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = reject;
  });

  updateProgressBookmarkMarkers();
  updateProgressTocMarkers();
  updateProgressJumpMarkers();
  await updateCbzComicInfoButtonVisibility();
  await displayComicPage(currentComicPage);
}

function normalizeSoloPageAlignments(raw, maxPage = Infinity) {
  const result = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [key, val] of Object.entries(raw)) {
    if (!/^\d+$/.test(key)) continue;
    const idx = parseInt(key, 10);
    if (idx < 0 || idx >= maxPage) continue;
    if (val === 'earlier' || val === 'latter') {
      result[idx] = val;
    }
  }
  return result;
}

function getSoloVisualSide(alignment, direction) {
  if (alignment === 'earlier') return direction === 'rtl' ? 'right' : 'left';
  if (alignment === 'latter') return direction === 'rtl' ? 'left' : 'right';
  return 'center';
}

function updateSpreadToggleButton(mode, canPair) {
  const btn = document.getElementById('spread-toggle');
  if (!btn || !mode) return;
  btn.dataset.mode = mode;

  const sideLabel = (side) => (side === 'left' ? 'left' : side === 'right' ? 'right' : 'center');
  const latterSide = getSoloVisualSide('latter', currentBookDirection);
  const earlierSide = getSoloVisualSide('earlier', currentBookDirection);

  let currentDesc;
  let nextDesc;
  if (mode === 'paired') {
    currentDesc = 'Paired';
    nextDesc = 'solo centered';
  } else if (mode === 'center') {
    currentDesc = 'Solo (center)';
    nextDesc = `solo ${sideLabel(latterSide)}`;
  } else if (mode === latterSide) {
    currentDesc = `Solo (${sideLabel(mode)})`;
    nextDesc = `solo ${sideLabel(earlierSide)}`;
  } else {
    currentDesc = `Solo (${sideLabel(mode)})`;
    nextDesc = canPair ? 'rejoin spread' : 'solo centered';
  }
  const label = `Spread: ${currentDesc} — click or press 's' for ${nextDesc}`;
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

async function toggleSpread() {
  if (currentBookType !== 'cbz') return;
  const readerView = document.getElementById('reader-view');
  if (!readerView || !readerView.classList.contains('show-spread-toggle')) return;

  const targetPage = currentComicPage;
  const exceptionIndex = soloPageExceptions.indexOf(targetPage);

  if (pagesCurrentlyDisplayed >= 2) {
    // Paired -> Solo (center)
    if (exceptionIndex === -1) {
      soloPageExceptions.push(targetPage);
    }
    delete soloPageAlignments[targetPage];
  } else {
    const curAlign = soloPageAlignments[targetPage] || 'center';
    if (curAlign === 'center') {
      soloPageAlignments[targetPage] = 'latter';
    } else if (curAlign === 'latter') {
      soloPageAlignments[targetPage] = 'earlier';
    } else {
      delete soloPageAlignments[targetPage];
      if (currentComicSpreadCanPair && exceptionIndex > -1) {
        soloPageExceptions.splice(exceptionIndex, 1); // Rejoin
      }
    }
  }

  // Save metadata
  const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_METADATA_NAME);
  const request = store.get(currentBookId);
  request.onsuccess = () => {
    const data = request.result || { bookId: currentBookId };
    data.soloPageExceptions = soloPageExceptions;
    data.soloPageAlignments = { ...soloPageAlignments };
    store.put(data);
  };

  await new Promise(resolve => transaction.oncomplete = resolve);

  await updateCbzComicInfoButtonVisibility();

  // Re-render the current page to reflect the change
  await displayComicPage(currentComicPage);
}

function updateDirectionButton() {
  const button = document.getElementById('direction-toggle');
  if (currentBookDirection === 'rtl') {
    button.textContent = 'RTL';
  } else {
    button.textContent = 'LTR';
  }
}

function updateCbzFitModeButton() {
  const btn = document.getElementById('fit-mode-toggle');
  if (!btn) return;
  const isHeight = currentCbzFitMode === 'height';
  btn.dataset.mode = isHeight ? 'height' : 'page';
  btn.setAttribute('aria-pressed', isHeight ? 'true' : 'false');
  const label = isHeight
    ? "Fit: Fill height (pan horizontally) — click or press 'h' for Fit whole page"
    : "Fit: Whole page — click or press 'h' for Fit height";
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

async function toggleCbzFitMode() {
  if (currentBookType !== 'cbz') return;
  currentCbzFitMode = currentCbzFitMode === 'height' ? 'page' : 'height';
  localStorage.setItem(CBZ_FIT_MODE_STORAGE_KEY, currentCbzFitMode);
  updateCbzFitModeButton();
  await displayComicPage(currentComicPage, true);
}

async function resetFontSettings() {
  if (!currentView) return;
  currentFontSize = 100;
  currentLineHeight = 1.5;
  currentFont = 'sans-serif';
  await applyFont();
  document.getElementById('font-size-value').textContent = currentFontSize + '%';
  document.getElementById('line-height-value').textContent = currentLineHeight;
  await saveBookSettings();
}

function updateTocOverlayPosition() {
  const tocOverlay = document.getElementById('toc-overlay');
  const controls = document.getElementById('reader-controls');
  if (!tocOverlay || !controls || tocOverlay.style.display === 'none') {
    return;
  }
  const controlsHeight = controls.offsetHeight;
  tocOverlay.style.top = `${controlsHeight}px`;
  tocOverlay.style.height = `calc(100% - ${controlsHeight}px)`;
}

function closeTocOverlay() {
  const tocOverlay = document.getElementById('toc-overlay');
  if (!tocOverlay || tocOverlay.style.display === 'none') return false;
  tocOverlay.style.display = 'none';
  tocOverlay.dataset.content = '';
  isEditingCbzToc = false;
  hideBookmarkPreview();
  revokeBookmarkThumbUrls();
  showControls();
  return true;
}

function toggleOverlay(type) {
  const readerView = document.getElementById('reader-view');
  const tocOverlay = document.getElementById('toc-overlay');
  const controls = document.getElementById('reader-controls');
  const currentContent = tocOverlay.dataset.content;
  const isVisible = tocOverlay.style.display !== 'none';

  if (isVisible && currentContent === type) {
    // Hide the overlay and restart the auto-hide timer
    closeTocOverlay();
  } else {
    // Show the overlay, and cancel any pending auto-hide
    clearTimeout(controlsTimer);
    controls.classList.remove('controls-hidden');
    readerView.classList.add('controls-visible');

    elementStyle('help-overlay').display = 'none';
    tocOverlay.style.display = 'block';
    tocOverlay.dataset.content = type;
    if (type !== 'toc') isEditingCbzToc = false;
    updateTocOverlayPosition();
    if (type === 'toc') {
      generateToc();
    } else if (type === 'bookmarks') {
      generateBookmarksList();
    }
  }
}

function toggleToc() {
  toggleOverlay('toc');
}

function showBookmarkPreview(src, forceCentered = false) {
  const preview = document.getElementById('bookmark-preview');
  const previewImg = document.getElementById('bookmark-preview-img');
  const tocOverlay = document.getElementById('toc-overlay');
  if (!preview || !previewImg || !src) return;

  const overlayRect = tocOverlay ? tocOverlay.getBoundingClientRect() : null;
  const overlayRight = overlayRect ? overlayRect.right : 0;
  const useSidePane = !forceCentered && (window.innerWidth - overlayRight) >= 260;

  preview.classList.toggle('centered', !useSidePane);
  if (useSidePane) {
    preview.style.top = `${overlayRect ? overlayRect.top : 0}px`;
    preview.style.bottom = '0';
    preview.style.left = `${overlayRight}px`;
    preview.style.right = '0';
  } else {
    preview.style.top = '';
    preview.style.bottom = '';
    preview.style.left = '';
    preview.style.right = '';
  }

  previewImg.src = src;
  preview.style.display = 'flex';
}

function hideBookmarkPreview() {
  const preview = document.getElementById('bookmark-preview');
  const previewImg = document.getElementById('bookmark-preview-img');
  if (preview) {
    preview.style.display = 'none';
    preview.classList.remove('centered');
  }
  if (previewImg) {
    previewImg.removeAttribute('src');
  }
}

function revokeBookmarkThumbUrls() {
  hideBookmarkPreview();
  activeBookmarkThumbUrls.forEach(url => URL.revokeObjectURL(url));
  activeBookmarkThumbUrls = [];
}

function getCurrentJumpLocation() {
  if (currentBookType === 'cbz') {
    if (comicBookPages.length === 0) return null;
    const max = comicBookPages.length - 1;
    const ratio = max > 0 ? currentComicPage / max : 0;
    return {
      type: 'cbz',
      page: currentComicPage,
      label: `Page ${currentComicPage + 1}`,
      ratio,
    };
  }
  if (currentBookType === 'epub' && currentView) {
    const loc = currentView.lastLocation;
    const cfi = getEpubLocationCfi(loc);
    if (!cfi) return null;
    const label = document.getElementById('progress-current-label')?.textContent?.trim() || 'previous location';
    let ratio = null;
    if (currentView.isFixedLayout) {
      const total = loc?.section?.total || currentBook?.sections?.length || 0;
      const cur = loc?.section?.current;
      if (Number.isFinite(cur) && total > 0) {
        ratio = total > 1 ? cur / (total - 1) : 0;
      }
    } else if (Number.isFinite(loc?.fraction)) {
      ratio = Math.max(0, Math.min(1, loc.fraction));
    }
    return { type: 'epub', cfi, label, ratio };
  }
  return null;
}

function sameJumpLocation(a, b) {
  if (!a || !b || a.type !== b.type) return false;
  return a.type === 'cbz' ? a.page === b.page : a.cfi === b.cfi;
}

function buildEffectiveCbzTocMap(comicInfoBookmarks, userBookmarks, removedPages, pageCount) {
  const removed = removedPages instanceof Set
    ? removedPages
    : new Set(Array.isArray(removedPages) ? removedPages : []);
  const tocMap = new Map();
  if (comicInfoBookmarks) {
    for (const [pageIdx, label] of comicInfoBookmarks.entries()) {
      if (pageIdx >= 0 && pageIdx < pageCount && label && !removed.has(pageIdx)) {
        tocMap.set(pageIdx, label);
      }
    }
  }
  for (const bookmark of (userBookmarks || [])) {
    if (!bookmark.isToc) continue;
    const pageIdx = parseInt(bookmark.cfi, 10);
    if (Number.isNaN(pageIdx) || pageIdx < 0 || pageIdx >= pageCount) continue;
    const rawText = (bookmark.text || '').trim();
    const label = (rawText && rawText !== 'Bookmark') ? rawText : `Page ${pageIdx + 1}`;
    tocMap.set(pageIdx, label);
  }
  return tocMap;
}

function getEffectiveCbzTocEntries() {
  const byPage = new Map();
  for (const entry of comicInfoTocEntries) {
    if (!removedCbzTocPages.has(entry.pageIndex)) {
      byPage.set(entry.pageIndex, {
        pageIndex: entry.pageIndex,
        label: entry.label,
        source: 'baked',
      });
    }
  }
  for (const entry of cbzTocBookmarkEntries) {
    byPage.set(entry.pageIndex, entry);
  }
  return Array.from(byPage.values()).sort((a, b) => a.pageIndex - b.pageIndex);
}

async function saveRemovedCbzTocPages() {
  if (!db || !currentBookId || currentBookType !== 'cbz') return;
  const sorted = Array.from(removedCbzTocPages).sort((a, b) => a - b);
  const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_METADATA_NAME);
  const request = store.get(currentBookId);
  request.onsuccess = () => {
    const data = request.result || { bookId: currentBookId };
    if (sorted.length > 0) {
      data.removedTocPages = sorted;
    } else {
      delete data.removedTocPages;
    }
    store.put(data);
  };
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = reject;
  });
}

async function refreshCbzTocState() {
  const readerView = document.getElementById('reader-view');
  if (currentBookType !== 'cbz' || !currentBookId) {
    cbzTocBookmarkEntries = [];
    if (readerView) readerView.classList.remove('has-cbz-toc');
    clearProgressTocMarkers();
    return;
  }
  const bookId = currentBookId;
  let bookmarks = [];
  try {
    bookmarks = await getBookmarksForBook(bookId);
  } catch (e) {
    console.error('Error refreshing CBZ ToC bookmarks:', e);
  }
  if (currentBookType !== 'cbz' || currentBookId !== bookId) return;

  cbzTocBookmarkEntries = bookmarks
    .filter(b => Boolean(b.isToc))
    .map(b => {
      const pageIndex = parseInt(b.cfi, 10);
      if (Number.isNaN(pageIndex) || pageIndex < 0 || pageIndex >= comicBookPages.length) {
        return null;
      }
      const rawText = (b.text || '').trim();
      const label = (rawText && rawText !== 'Bookmark') ? rawText : `Page ${pageIndex + 1}`;
      return { pageIndex, label, source: 'bookmark', bookmarkId: b.id };
    })
    .filter(Boolean)
    .sort((a, b) => a.pageIndex - b.pageIndex);

  const hasToc = getEffectiveCbzTocEntries().length > 0 || removedCbzTocPages.size > 0;
  if (readerView) readerView.classList.toggle('has-cbz-toc', hasToc);
  await updateCbzComicInfoButtonVisibility();
  updateTrcGroupVisibility();
  updateProgressTocMarkers();

  const tocOverlay = document.getElementById('toc-overlay');
  if (tocOverlay && tocOverlay.style.display !== 'none' && tocOverlay.dataset.content === 'toc') {
    generateToc();
  }
}

function clearProgressTocMarkers() {
  const container = document.getElementById('progress-toc-markers');
  if (container) {
    container.innerHTML = '';
  }
}

function collectEpubTocMarkers(items, maxDepth) {
  if (!Array.isArray(items) || !currentBook || !currentView) return [];
  const sections = currentBook.sections || [];
  if (sections.length === 0) return [];
  const isFxl = Boolean(currentView.isFixedLayout);
  const sectionFractions = isFxl ? [] : currentView.getSectionFractions();
  const seenSections = new Set();
  const out = [];

  const walk = (list, depth) => {
    for (const item of list) {
      if (item && item.href) {
        let resolved = null;
        try {
          resolved = currentBook.resolveHref(item.href);
        } catch (e) {
          resolved = null;
        }
        if (resolved && resolved.index >= 0 && resolved.index < sections.length && !seenSections.has(resolved.index)) {
          seenSections.add(resolved.index);
          const rawRatio = isFxl
            ? (sections.length > 1 ? resolved.index / (sections.length - 1) : 0)
            : (sectionFractions[resolved.index] ?? 0);
          const ratio = Number.isFinite(rawRatio) ? Math.max(0, Math.min(1, rawRatio)) : 0;
          const label = (item.label || '').trim() || 'Chapter';
          out.push({ label, href: item.href, ratio });
        }
      }
      if (depth < maxDepth && Array.isArray(item?.subitems) && item.subitems.length > 0) {
        walk(item.subitems, depth + 1);
      }
    }
  };

  walk(items, 0);
  return out;
}

function getMaxProgressTocMarkers(container) {
  const width = container?.clientWidth || Math.max(0, window.innerWidth - 32);
  return Math.floor(width / MIN_PX_PER_TOC_MARKER);
}

function updateProgressTocMarkers() {
  const container = document.getElementById('progress-toc-markers');
  if (!container) return;
  container.innerHTML = '';

  const readerView = document.getElementById('reader-view');
  if (!readerView || !currentBookId || readerView.style.display === 'none') {
    return;
  }

  const maxMarkers = getMaxProgressTocMarkers(container);
  if (maxMarkers <= 0) return;

  const isCbz = currentBookType === 'cbz';
  let items = [];
  if (isCbz) {
    const entries = getEffectiveCbzTocEntries();
    if (entries.length === 0 || entries.length > maxMarkers || comicBookPages.length === 0) {
      return;
    }
    const max = comicBookPages.length - 1;
    items = entries.map(entry => ({
      label: `${entry.label} (p.${entry.pageIndex + 1})`,
      pageIndex: entry.pageIndex,
      ratio: max > 0 ? entry.pageIndex / max : 0,
    }));
  } else {
    const toc = currentBook?.toc ?? [];
    if (toc.length === 0 || !currentView) return;
    items = collectEpubTocMarkers(toc, Infinity);
    if (items.length > maxMarkers) {
      items = collectEpubTocMarkers(toc, 0);
    }
    if (items.length === 0 || items.length > maxMarkers) {
      return;
    }
    items.sort((a, b) => a.ratio - b.ratio);
  }

  const isRtl = readerView.dataset.direction === 'rtl';
  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const clamped = Math.max(0, Math.min(1, item.ratio));
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'progress-toc-marker';
    marker.title = item.label;
    marker.setAttribute('aria-label', `Jump to: ${item.label}`);
    if (isRtl) {
      marker.style.right = `${clamped * 100}%`;
    } else {
      marker.style.left = `${clamped * 100}%`;
    }
    marker.addEventListener('click', async (event) => {
      event.stopPropagation();
      resetControlsTimerIfActive();
      await performJump(async () => {
        if (isCbz) {
          await displayComicPage(item.pageIndex, true);
        } else {
          await currentView?.goTo(item.href);
        }
      });
    });
    fragment.appendChild(marker);
  }
  container.appendChild(fragment);
}

function updateProgressJumpMarkers() {
  const container = document.getElementById('progress-jump-markers');
  if (!container) return;
  container.innerHTML = '';

  const readerView = document.getElementById('reader-view');
  if (!readerView || !currentBookId || readerView.style.display === 'none') {
    return;
  }

  const isRtl = readerView.dataset.direction === 'rtl';
  const entries = [
    {
      loc: jumpBackStack[jumpBackStack.length - 1],
      cls: 'jump-back',
      prefix: 'Back to',
      shortcut: 'Alt+←',
      action: jumpBack,
    },
    {
      loc: jumpForwardStack[jumpForwardStack.length - 1],
      cls: 'jump-forward',
      prefix: 'Forward to',
      shortcut: 'Alt+→',
      action: jumpForward,
    },
  ];

  const fragment = document.createDocumentFragment();
  for (const { loc, cls, prefix, shortcut, action } of entries) {
    if (!loc || !Number.isFinite(loc.ratio)) continue;
    const clamped = Math.max(0, Math.min(1, loc.ratio));
    const title = `${prefix} ${loc.label} (${shortcut})`;
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = `progress-jump-marker ${cls}`;
    marker.title = title;
    marker.setAttribute('aria-label', title);
    if (isRtl) {
      marker.style.right = `${clamped * 100}%`;
    } else {
      marker.style.left = `${clamped * 100}%`;
    }
    marker.addEventListener('click', async (event) => {
      event.stopPropagation();
      resetControlsTimerIfActive();
      await action();
    });
    fragment.appendChild(marker);
  }
  container.appendChild(fragment);
}

function updateJumpHistoryButtons() {
  const backBtn = document.getElementById('jump-back-button');
  const fwdBtn = document.getElementById('jump-forward-button');
  if (backBtn) {
    const topBack = jumpBackStack[jumpBackStack.length - 1];
    backBtn.style.display = topBack ? '' : 'none';
    backBtn.title = topBack ? `Back to ${topBack.label} (Alt+←)` : 'Jump back (Alt+←)';
  }
  if (fwdBtn) {
    const topFwd = jumpForwardStack[jumpForwardStack.length - 1];
    fwdBtn.style.display = topFwd ? '' : 'none';
    fwdBtn.title = topFwd ? `Forward to ${topFwd.label} (Alt+→)` : 'Jump forward (Alt+→)';
  }
  updateTrcGroupVisibility();
  updateProgressJumpMarkers();
}

function clearJumpHistory() {
  jumpBackStack = [];
  jumpForwardStack = [];
  sliderJumpRecorded = false;
  sliderStartValue = null;
  updateJumpHistoryButtons();
}

function pushJumpOrigin(origin) {
  if (!origin || isApplyingJumpHistory) return;
  const top = jumpBackStack[jumpBackStack.length - 1];
  if (sameJumpLocation(top, origin)) return;
  jumpBackStack.push(origin);
  if (jumpBackStack.length > MAX_JUMP_HISTORY) {
    jumpBackStack.shift();
  }
  jumpForwardStack = [];
  updateJumpHistoryButtons();
}

async function performJump(jumpFn) {
  const origin = getCurrentJumpLocation();
  await jumpFn();
  const after = getCurrentJumpLocation();
  if (origin && !sameJumpLocation(origin, after)) {
    pushJumpOrigin(origin);
  }
}

function beginSliderJump() {
  if (sliderJumpRecorded || isApplyingJumpHistory) return;
  const origin = getCurrentJumpLocation();
  if (!origin) return;
  sliderJumpRecorded = true;
  pushJumpOrigin(origin);
}

function endSliderJump() {
  if (!sliderJumpRecorded) return;
  sliderJumpRecorded = false;
  const slider = document.getElementById('progress-slider');
  const returnedToStart = slider && (
    (sliderStartValue !== null && slider.value === sliderStartValue) ||
    (currentBookType === 'cbz' &&
      jumpBackStack.length > 0 &&
      Number(slider.value) === jumpBackStack[jumpBackStack.length - 1].page)
  );
  sliderStartValue = null;
  if (returnedToStart && jumpBackStack.length > 0) {
    jumpBackStack.pop();
    updateJumpHistoryButtons();
  }
}

async function navigateToJumpLocation(loc) {
  if (!loc) return;
  if (loc.type === 'cbz') {
    await displayComicPage(loc.page, true);
  } else if (loc.type === 'epub') {
    await gotoCFI(loc.cfi);
  }
}

async function jumpBack() {
  if (isApplyingJumpHistory || jumpBackStack.length === 0) return;
  sliderJumpRecorded = false;
  const current = getCurrentJumpLocation();
  const target = jumpBackStack.pop();
  if (current && !sameJumpLocation(current, target)) {
    jumpForwardStack.push(current);
    if (jumpForwardStack.length > MAX_JUMP_HISTORY) {
      jumpForwardStack.shift();
    }
  }
  isApplyingJumpHistory = true;
  try {
    await navigateToJumpLocation(target);
  } finally {
    isApplyingJumpHistory = false;
    updateJumpHistoryButtons();
    resetControlsTimerIfActive();
  }
}

async function jumpForward() {
  if (isApplyingJumpHistory || jumpForwardStack.length === 0) return;
  sliderJumpRecorded = false;
  const current = getCurrentJumpLocation();
  const target = jumpForwardStack.pop();
  if (current && !sameJumpLocation(current, target)) {
    jumpBackStack.push(current);
    if (jumpBackStack.length > MAX_JUMP_HISTORY) {
      jumpBackStack.shift();
    }
  }
  isApplyingJumpHistory = true;
  try {
    await navigateToJumpLocation(target);
  } finally {
    isApplyingJumpHistory = false;
    updateJumpHistoryButtons();
    resetControlsTimerIfActive();
  }
}

function buildTocList(items) {
  const ul = document.createElement('ul');
  items.forEach((item) => {
    const li = document.createElement('li');
    if (item.href) {
      const a = document.createElement('a');
      a.textContent = item.label;
      a.href = item.href;
      a.addEventListener('click', async (event) => {
        event.preventDefault();
        await performJump(() => currentView?.goTo(item.href));
        toggleOverlay('toc'); // Close after selection
      });
      li.appendChild(a);
    } else {
      const span = document.createElement('span');
      span.textContent = item.label;
      li.appendChild(span);
    }
    if (item.subitems && item.subitems.length > 0) {
      li.appendChild(buildTocList(item.subitems));
    }
    ul.appendChild(li);
  });
  return ul;
}

function generateToc() {
  revokeBookmarkThumbUrls();
  const tocOverlay = document.getElementById('toc-overlay');
  tocOverlay.innerHTML = '<h3>Table of Contents</h3>';
  if (currentBookType === 'cbz') {
    const entries = getEffectiveCbzTocEntries();
    const removedCount = removedCbzTocPages.size;
    tocOverlay.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'toc-header';
    const heading = document.createElement('h3');
    heading.textContent = 'Table of Contents';
    header.appendChild(heading);

    if (entries.length > 0 || removedCount > 0) {
      const editToggle = document.createElement('button');
      editToggle.type = 'button';
      editToggle.className = 'toc-edit-toggle';
      editToggle.textContent = isEditingCbzToc ? 'Done' : 'Edit';
      editToggle.addEventListener('click', (event) => {
        event.stopPropagation();
        isEditingCbzToc = !isEditingCbzToc;
        generateToc();
      });
      header.appendChild(editToggle);
    } else {
      isEditingCbzToc = false;
    }
    tocOverlay.appendChild(header);

    if (entries.length === 0) {
      const p = document.createElement('p');
      p.textContent = removedCount > 0
        ? 'All table of contents entries are marked for removal.'
        : 'No table of contents.';
      tocOverlay.appendChild(p);
    } else {
      const ul = document.createElement('ul');
      entries.forEach(entry => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = '#';
        a.className = 'cbz-toc-link';
        const labelWrap = document.createElement('span');
        labelWrap.className = 'cbz-toc-label-wrap';
        const labelSpan = document.createElement('span');
        labelSpan.className = 'cbz-toc-label';
        labelSpan.textContent = entry.label;
        labelWrap.appendChild(labelSpan);
        if (entry.source === 'bookmark') {
          const badge = document.createElement('span');
          badge.className = 'cbz-toc-pending';
          badge.textContent = 'draft';
          badge.title = 'From bookmark — run Update ComicInfo to save into CBZ';
          labelWrap.appendChild(badge);
        }
        const pageSpan = document.createElement('span');
        pageSpan.className = 'cbz-toc-page';
        pageSpan.textContent = `p.${entry.pageIndex + 1}`;
        a.appendChild(labelWrap);
        a.appendChild(pageSpan);
        a.addEventListener('click', async (event) => {
          event.preventDefault();
          await performJump(() => displayComicPage(entry.pageIndex, true));
          toggleOverlay('toc');
        });
        li.appendChild(a);

        if (isEditingCbzToc) {
          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'cbz-toc-remove';
          removeBtn.textContent = 'X';
          removeBtn.title = entry.source === 'bookmark'
            ? 'Unmark bookmark as ToC entry'
            : 'Remove ToC entry';
          removeBtn.setAttribute('aria-label', removeBtn.title);
          removeBtn.addEventListener('click', async (event) => {
            event.stopPropagation();
            if (entry.source === 'bookmark') {
              await updateBookmarkIsToc(entry.bookmarkId, false);
            } else {
              removedCbzTocPages.add(entry.pageIndex);
              await saveRemovedCbzTocPages();
              await refreshCbzTocState();
            }
          });
          li.appendChild(removeBtn);
        }
        ul.appendChild(li);
      });
      tocOverlay.appendChild(ul);
    }

    if (isEditingCbzToc && removedCount > 0) {
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'toc-restore-btn';
      restoreBtn.textContent = `Restore removed (${removedCount})`;
      restoreBtn.addEventListener('click', async (event) => {
        event.stopPropagation();
        removedCbzTocPages.clear();
        await saveRemovedCbzTocPages();
        await refreshCbzTocState();
      });
      tocOverlay.appendChild(restoreBtn);
    }
    return;
  }
  const toc = currentBook?.toc ?? [];
  tocOverlay.appendChild(buildTocList(toc));
}

function toggleBookmarksOverlay() {
  toggleOverlay('bookmarks');
}

function compareBookmarks(a, b, isCbz) {
  if (isCbz) {
    const pageA = parseInt(a.cfi, 10);
    const pageB = parseInt(b.cfi, 10);
    if (!Number.isNaN(pageA) && !Number.isNaN(pageB) && pageA !== pageB) {
      return pageA - pageB;
    }
  } else {
    try {
      const cmp = CFI.compare(a.cfi, b.cfi);
      if (cmp !== 0) {
        return cmp;
      }
    } catch (e) {
      console.warn('Could not compare bookmark CFIs:', e);
    }
  }
  return a.created - b.created;
}

async function generateBookmarksList() {
  revokeBookmarkThumbUrls();
  const tocOverlay = document.getElementById('toc-overlay');
  tocOverlay.innerHTML = '<h3>Bookmarks</h3>';

  const addButton = document.createElement('button');
  addButton.textContent = 'Add bookmark at current location';
  addButton.addEventListener('click', async () => {
    await addNewBookmark();
    await generateBookmarksList(); // Refresh list
  });
  tocOverlay.appendChild(addButton);

  const transaction = db.transaction([STORE_BOOKMARKS_NAME], 'readonly');
  const store = transaction.objectStore(STORE_BOOKMARKS_NAME);
  const index = store.index('by_bookId');
  const request = index.getAll(currentBookId);

  request.onsuccess = () => {
    if (!addButton.isConnected) return;
    const bookBookmarks = request.result || [];
    const isCbz = currentBookType === 'cbz';

    const ul = document.createElement('ul');
    if (isCbz) {
      ul.className = 'cbz-bookmark-grid';
    }
    bookBookmarks.sort((a, b) => compareBookmarks(a, b, isCbz)).forEach((bookmark) => {
      const li = document.createElement('li');

      const a = document.createElement('a');
      a.href = '#';

      const created = new Date(bookmark.created);
      const dateString = created.toLocaleString();
      const pageNum = isCbz ? parseInt(bookmark.cfi, 10) : NaN;
      let suppressNextClick = false;
      const defaultTitle = isCbz && !Number.isNaN(pageNum)
        ? `Page ${pageNum + 1}`
        : 'Bookmark';
      const rawText = (bookmark.text || '').trim();
      const label = (rawText && rawText !== 'Bookmark') ? rawText : defaultTitle;
      let labelSpan = null;
      if (isCbz) {
        a.className = 'bookmark-link-cbz';
        a.draggable = false;

        const pageFile = (!Number.isNaN(pageNum) && pageNum >= 0 && pageNum < comicBookPages.length)
          ? comicBookPages[pageNum]
          : null;
        if (pageFile) {
          const thumb = document.createElement('img');
          thumb.className = 'bookmark-thumb';
          thumb.alt = label;
          thumb.draggable = false;
          a.appendChild(thumb);
          pageFile.async('blob').then(blob => {
            if (!thumb.isConnected) return;
            const url = URL.createObjectURL(blob);
            activeBookmarkThumbUrls.push(url);
            thumb.src = url;
            if (!isTouchDevice && a.matches(':hover')) {
              showBookmarkPreview(url, false);
            }
          }).catch(e => console.warn('Could not load bookmark thumbnail:', e));

          // Desktop hover preview beside the drawer
          a.addEventListener('mouseenter', (event) => {
            if (isTouchDevice || isSyntheticMouseEvent(event) || !thumb.src) return;
            showBookmarkPreview(thumb.src, false);
          });
          a.addEventListener('mouseleave', hideBookmarkPreview);

          // Touch long-press centered preview (cancels on scroll)
          let longPressTimer = null;
          let longPressActive = false;
          let touchOrigin = null;

          const cancelLongPress = () => {
            clearTimeout(longPressTimer);
            longPressTimer = null;
            touchOrigin = null;
          };

          a.addEventListener('touchstart', (event) => {
            markTouchInteraction();
            cancelLongPress();
            longPressActive = false;
            suppressNextClick = false;
            if (event.touches.length !== 1) return;
            const touch = event.touches[0];
            touchOrigin = { x: touch.clientX, y: touch.clientY };
            longPressTimer = setTimeout(() => {
              longPressTimer = null;
              if (thumb.src && thumb.isConnected && tocOverlay.style.display !== 'none') {
                longPressActive = true;
                suppressNextClick = true;
                showBookmarkPreview(thumb.src, true);
              }
            }, 350);
          }, { passive: true });

          a.addEventListener('touchmove', (event) => {
            if (!touchOrigin || longPressActive || event.touches.length !== 1) return;
            const touch = event.touches[0];
            if (Math.abs(touch.clientX - touchOrigin.x) > 10 ||
                Math.abs(touch.clientY - touchOrigin.y) > 10) {
              cancelLongPress();
            }
          }, { passive: true });

          const endLongPress = (event) => {
            cancelLongPress();
            if (longPressActive) {
              longPressActive = false;
              if (event.cancelable) event.preventDefault();
              hideBookmarkPreview();
            }
          };
          a.addEventListener('touchend', endLongPress);
          a.addEventListener('touchcancel', endLongPress);
          a.addEventListener('contextmenu', (event) => event.preventDefault());
        }

        labelSpan = document.createElement('span');
        labelSpan.className = 'bookmark-label';
        labelSpan.textContent = label;
        a.appendChild(labelSpan);

        const dateSpan = document.createElement('span');
        dateSpan.className = 'bookmark-date';
        dateSpan.textContent = (!Number.isNaN(pageNum) && label !== defaultTitle)
          ? `${defaultTitle} · ${dateString}`
          : dateString;
        a.appendChild(dateSpan);
      } else {
        a.className = 'bookmark-link-epub';
        labelSpan = document.createElement('span');
        labelSpan.className = 'bookmark-label';
        labelSpan.textContent = label;
        a.appendChild(labelSpan);

        const dateSpan = document.createElement('span');
        dateSpan.className = 'bookmark-date';
        dateSpan.textContent = dateString;
        a.appendChild(dateSpan);
      }

      a.addEventListener('click', async (event) => {
        event.preventDefault();
        if (suppressNextClick) {
          suppressNextClick = false;
          return;
        }
        try {
          await performJump(async () => {
            if (isCbz) {
              if (!Number.isNaN(pageNum) && pageNum >= 0 && pageNum < comicBookPages.length) {
                await displayComicPage(pageNum, true);
              }
            } else {
              await gotoCFI(bookmark.cfi);
            }
          });
          toggleOverlay('bookmarks');
        } catch (e) {
          console.error("Error navigating to bookmark:", e);
        }
      });

      const actions = document.createElement('div');
      actions.className = 'bookmark-actions';

      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.textContent = '✎';
      editButton.className = 'edit-bookmark';
      editButton.title = 'Rename bookmark';
      editButton.setAttribute('aria-label', 'Rename bookmark');

      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.textContent = 'X';
      deleteButton.className = 'delete-bookmark';
      deleteButton.title = 'Delete bookmark';
      deleteButton.setAttribute('aria-label', 'Delete bookmark');
      deleteButton.addEventListener('click', async (event) => {
        event.stopPropagation();
        await deleteBookmark(bookmark.id);
        await generateBookmarksList(); // Refresh list
      });

      editButton.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        hideBookmarkPreview();
        if (li.querySelector('.bookmark-edit-row')) return;

        const editRow = document.createElement('div');
        editRow.className = 'bookmark-edit-row';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'bookmark-title-input';
        input.value = label;
        input.placeholder = defaultTitle;
        input.setAttribute('aria-label', 'Bookmark title');

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'save-bookmark-title';
        saveBtn.textContent = '✓';
        saveBtn.title = 'Save title';
        saveBtn.setAttribute('aria-label', 'Save title');

        let finished = false;
        const commit = async () => {
          if (finished) return;
          finished = true;
          await updateBookmarkTitle(bookmark.id, input.value, defaultTitle);
          await generateBookmarksList();
        };
        const cancel = async () => {
          if (finished) return;
          finished = true;
          await generateBookmarksList();
        };

        editRow.addEventListener('click', (e) => e.stopPropagation());
        input.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.isComposing) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
          }
        });
        input.addEventListener('blur', () => {
          commit();
        });
        saveBtn.addEventListener('mousedown', (e) => {
          e.preventDefault();
        });
        saveBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          commit();
        });

        editRow.appendChild(input);
        editRow.appendChild(saveBtn);

        if (isCbz) {
          if (labelSpan) labelSpan.style.display = 'none';
          editButton.style.display = 'none';
          li.appendChild(editRow);
        } else {
          a.style.display = 'none';
          actions.style.display = 'none';
          li.appendChild(editRow);
        }
        input.focus();
        input.select();
      });

      if (isCbz) {
        const tocBtn = document.createElement('button');
        tocBtn.type = 'button';
        tocBtn.textContent = 'ToC';
        tocBtn.className = `toggle-toc-bookmark${bookmark.isToc ? ' active' : ''}`;
        tocBtn.setAttribute('aria-pressed', bookmark.isToc ? 'true' : 'false');
        tocBtn.title = bookmark.isToc ? 'Remove from Table of Contents' : 'Include in Table of Contents';
        tocBtn.setAttribute('aria-label', tocBtn.title);
        tocBtn.addEventListener('click', async (event) => {
          event.stopPropagation();
          await updateBookmarkIsToc(bookmark.id, !bookmark.isToc);
          await generateBookmarksList();
        });
        actions.appendChild(tocBtn);
      }
      actions.appendChild(editButton);
      actions.appendChild(deleteButton);

      li.appendChild(a);
      li.appendChild(actions);
      ul.appendChild(li);
    });
    tocOverlay.appendChild(ul);

    if (bookBookmarks.length === 0) {
      const p = document.createElement('p');
      p.textContent = 'No bookmarks for this book.';
      tocOverlay.appendChild(p);
    }
  };

  request.onerror = (event) => {
    console.error('Error fetching bookmarks:', event.target.error);
    const p = document.createElement('p');
    p.textContent = 'Error loading bookmarks.';
    tocOverlay.appendChild(p);
  };
}

function isCfiOnCurrentPage(cfi) {
  if (!currentView || !cfi) {
    return false;
  }
  const loc = currentView.lastLocation;
  if (!loc || !loc.cfi) {
    return false;
  }
  try {
    if (currentView.isFixedLayout) {
      const resolved = currentView.resolveCFI(cfi);
      if (!resolved || resolved.index < 0) return false;
      return getEpubVisiblePageSlots().some(slot => slot.sectionIndex === resolved.index);
    }
    const point = CFI.collapse(cfi);
    const pageStart = CFI.collapse(loc.cfi);
    const pageEnd = CFI.collapse(loc.cfi, true);
    return CFI.compare(point, pageStart) >= 0 && CFI.compare(point, pageEnd) <= 0;
  } catch (e) {
    return false;
  }
}

async function gotoCFI(cfi) {
  if (!currentView || !cfi || isNavigating) return;
  isNavigating = true;
  try {
    await currentView.goTo(cfi);
    await saveLastLocation();
  } finally {
    isNavigating = false;
  }
}

function getBookmarksForBook(bookId) {
  return new Promise((resolve, reject) => {
    if (!db || !bookId) {
      resolve([]);
      return;
    }
    const trans = db.transaction([STORE_BOOKMARKS_NAME], 'readonly');
    const store = trans.objectStore(STORE_BOOKMARKS_NAME);
    const index = store.index('by_bookId');
    const request = index.getAll(bookId);
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = (event) => reject(event.target.error);
  });
}

function refreshBookmarksOverlayIfOpen() {
  const tocOverlay = document.getElementById('toc-overlay');
  if (tocOverlay && tocOverlay.style.display !== 'none' &&
      tocOverlay.dataset.content === 'bookmarks') {
    return generateBookmarksList();
  }
}

function clearPageBookmarkIndicators() {
  ++currentPageBookmarkTaskId;
  const layer = document.getElementById('page-bookmark-layer');
  if (layer) {
    layer.innerHTML = '';
  }
}

function clearProgressBookmarkMarkers() {
  ++currentProgressMarkerTaskId;
  const container = document.getElementById('progress-bookmark-markers');
  if (container) {
    container.innerHTML = '';
  }
}

async function getEpubBookmarkFraction(cfi, sectionFractions, sectionCache) {
  if (!currentView || !currentBook) return null;
  let resolved;
  try {
    resolved = currentView.resolveCFI(cfi);
  } catch (e) {
    return null;
  }
  if (!resolved || resolved.index < 0 || resolved.index >= currentBook.sections.length) {
    return null;
  }
  if (currentView.isFixedLayout) {
    const max = currentBook.sections.length - 1;
    return max > 0 ? resolved.index / max : 0;
  }
  const startFrac = sectionFractions[resolved.index] ?? 0;
  const endFrac = sectionFractions[resolved.index + 1] ?? startFrac;
  let withinSection = 0;
  if (endFrac > startFrac && resolved.anchor) {
    try {
      let doc = sectionCache.get(resolved.index);
      if (!doc) {
        const loaded = currentView.renderer.getContents().find(c => c.index === resolved.index);
        doc = loaded ? loaded.doc : await currentBook.sections[resolved.index].createDocument();
        sectionCache.set(resolved.index, doc);
      }
      const totalLen = doc.body ? doc.body.textContent.length : 0;
      const targetRange = doc.body ? resolved.anchor(doc) : null;
      if (totalLen > 0 && targetRange) {
        const prefix = doc.createRange();
        prefix.setStart(doc.body, 0);
        if (targetRange.startContainer) {
          prefix.setEnd(targetRange.startContainer, targetRange.startOffset);
        } else {
          prefix.setEndBefore(targetRange);
        }
        withinSection = Math.max(0, Math.min(1, prefix.toString().length / totalLen));
      }
    } catch (e) {
      // Fall back to section start fraction if anchor measurement fails
    }
  }
  return startFrac + withinSection * (endFrac - startFrac);
}

async function updateProgressBookmarkMarkers() {
  const container = document.getElementById('progress-bookmark-markers');
  const readerView = document.getElementById('reader-view');
  if (!container || !readerView || !currentBookId || readerView.style.display === 'none') {
    return;
  }

  const isCbz = currentBookType === 'cbz';
  const epubReady = Boolean(currentView && currentBook && currentBook.sections.length > 0);
  if ((isCbz && comicBookPages.length === 0) || (!isCbz && !epubReady)) {
    clearProgressBookmarkMarkers();
    return;
  }

  const taskId = ++currentProgressMarkerTaskId;
  let bookmarks;
  try {
    bookmarks = await getBookmarksForBook(currentBookId);
  } catch (e) {
    console.error('Error loading bookmarks for progress slider:', e);
    return;
  }
  if (taskId !== currentProgressMarkerTaskId || readerView.style.display === 'none') {
    return;
  }

  const isRtl = readerView.dataset.direction === 'rtl';
  const sectionFractions = isCbz ? [] : currentView.getSectionFractions();
  const sectionCache = new Map();
  const sorted = bookmarks.sort((a, b) => compareBookmarks(a, b, isCbz));
  const items = [];
  for (const bookmark of sorted) {
    if (isCbz) {
      const pageNum = parseInt(bookmark.cfi, 10);
      if (Number.isNaN(pageNum) || pageNum < 0 || pageNum >= comicBookPages.length) {
        continue;
      }
      const max = comicBookPages.length - 1;
      const ratio = max > 0 ? pageNum / max : 0;
      const label = (bookmark.text && bookmark.text !== 'Bookmark')
        ? bookmark.text
        : `Page ${pageNum + 1}`;
      items.push({ bookmark, ratio, label, pageNum });
    } else {
      const ratio = await getEpubBookmarkFraction(bookmark.cfi, sectionFractions, sectionCache);
      if (taskId !== currentProgressMarkerTaskId || readerView.style.display === 'none') {
        return;
      }
      if (ratio === null) {
        continue;
      }
      const label = (bookmark.text && bookmark.text !== 'Bookmark')
        ? `${bookmark.text}...`
        : 'Bookmark';
      items.push({ bookmark, ratio, label, pageNum: NaN });
    }
  }

  const fragment = document.createDocumentFragment();
  items.forEach(({ bookmark, ratio, label, pageNum }) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'progress-bookmark-marker';
    marker.dataset.cfi = bookmark.cfi;
    marker.title = label;
    marker.setAttribute('aria-label', `Jump to bookmark: ${label}`);
    if (isRtl) {
      marker.style.right = `${clamped * 100}%`;
    } else {
      marker.style.left = `${clamped * 100}%`;
    }
    marker.addEventListener('click', async (event) => {
      event.stopPropagation();
      resetControlsTimerIfActive();
      await performJump(async () => {
        if (isCbz) {
          await displayComicPage(pageNum, true);
        } else {
          await gotoCFI(bookmark.cfi);
        }
      });
    });
    fragment.appendChild(marker);
  });

  container.innerHTML = '';
  container.appendChild(fragment);
  updateTocOverlayPosition();
}

function getCbzVisiblePageSlots() {
  const imgs = Array.from(document.querySelectorAll('#viewer img[data-page-index]'));
  const slots = imgs.map(img => ({
    type: 'cbz',
    pageIndex: parseInt(img.dataset.pageIndex, 10),
    leftPos: img.getBoundingClientRect().left,
    bookmarks: []
  })).filter(slot => !Number.isNaN(slot.pageIndex));

  if (slots.length === 0) return [];
  if (slots.length === 1) {
    slots[0].side = imgs[0].dataset.soloSide === 'left' ? 'left' : 'right';
    return slots;
  }
  slots.sort((a, b) => a.leftPos - b.leftPos);
  slots[0].side = 'left';
  slots[slots.length - 1].side = 'right';
  return [slots[0], slots[slots.length - 1]];
}

function findColumnRange(doc, visibleRange, colLeft, colRight) {
  const root = visibleRange.commonAncestorContainer.nodeType === Node.TEXT_NODE
    ? visibleRange.commonAncestorContainer.parentNode
    : visibleRange.commonAncestorContainer;
  if (!root) return null;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const probe = doc.createRange();
  let startNode = null;
  let startOffset = 0;
  let endNode = null;
  let endOffset = 0;

  let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue || !visibleRange.intersectsNode(node)) continue;
    const from = node === visibleRange.startContainer ? visibleRange.startOffset : 0;
    const to = node === visibleRange.endContainer ? visibleRange.endOffset : node.nodeValue.length;
    if (from >= to) continue;

    probe.setStart(node, from);
    probe.setEnd(node, to);
    const rects = Array.from(probe.getClientRects()).filter(r => r.width > 0 && r.height > 0);
    if (rects.length === 0) continue;

    const allInCol = rects.every(r => {
      const cx = (r.left + r.right) / 2;
      return cx >= colLeft && cx < colRight;
    });
    if (allInCol) {
      if (!startNode) {
        startNode = node;
        startOffset = from;
      }
      endNode = node;
      endOffset = to;
      continue;
    }
    if (!rects.some(r => {
      const cx = (r.left + r.right) / 2;
      return cx >= colLeft && cx < colRight;
    })) {
      continue;
    }

    for (let i = from; i < to; i++) {
      probe.setStart(node, i);
      probe.setEnd(node, i + 1);
      const r = probe.getClientRects()[0];
      if (!r || r.width === 0 || r.height === 0) continue;
      const cx = (r.left + r.right) / 2;
      if (cx >= colLeft && cx < colRight) {
        if (!startNode) {
          startNode = node;
          startOffset = i;
        }
        endNode = node;
        endOffset = i + 1;
      }
    }
  }

  if (!startNode) return null;
  const result = doc.createRange();
  result.setStart(startNode, startOffset);
  result.setEnd(endNode, endOffset);
  return result;
}

function makeReflowableSlot(side, sectionIndex, range) {
  const fullCfi = currentView.getCFI(sectionIndex, range);
  return {
    type: 'epub',
    side,
    sectionIndex,
    startCfi: CFI.collapse(fullCfi),
    endCfi: CFI.collapse(fullCfi, true),
    range,
    bookmarks: []
  };
}

function getEpubVisiblePageSlots() {
  if (!currentView || !currentView.renderer) return [];
  const loc = currentView.lastLocation;
  if (!loc || !loc.cfi) return [];

  const contents = currentView.renderer.getContents();
  if (currentView.isFixedLayout) {
    const visible = contents
      .filter(c => c.doc && epubDocIndices.has(c.doc) &&
        c.doc.documentElement.getClientRects().length > 0)
      .map(c => epubDocIndices.get(c.doc));
    if (visible.length === 0) return [];
    const makeFxlSlot = (side, sectionIndex) => {
      const cfi = currentView.getCFI(sectionIndex, null);
      return {
        type: 'epub',
        side,
        sectionIndex,
        startCfi: cfi,
        endCfi: cfi,
        range: null,
        bookmarks: []
      };
    };
    if (visible.length >= 2) {
      return [makeFxlSlot('left', visible[0]), makeFxlSlot('right', visible[1])];
    }
    return [makeFxlSlot('right', visible[0])];
  }

  const content = contents[0];
  const renderer = currentView.renderer;
  if (content && content.doc && loc.range && renderer.size > 0) {
    const doc = content.doc;
    const style = doc.defaultView.getComputedStyle(doc.documentElement);
    const isVertical = style.writingMode === 'vertical-rl' || style.writingMode === 'vertical-lr';
    const columnWidth = parseFloat(style.columnWidth);
    if (!isVertical && Number.isFinite(columnWidth) && columnWidth > 0 &&
        renderer.size > columnWidth * 1.5) {
      const isDocRtl = doc.body.dir === 'rtl' || style.direction === 'rtl' ||
        doc.documentElement.dir === 'rtl';
      const visLeft = isDocRtl
        ? (renderer.pages - 1) * renderer.size - renderer.end
        : renderer.start - renderer.size;
      const mid = visLeft + renderer.size / 2;
      const leftRange = findColumnRange(doc, loc.range, visLeft, mid);
      const rightRange = findColumnRange(doc, loc.range, mid, visLeft + renderer.size);
      const slots = [];
      if (leftRange) slots.push(makeReflowableSlot('left', content.index, leftRange));
      if (rightRange) slots.push(makeReflowableSlot('right', content.index, rightRange));
      if (slots.length > 0) return slots;
    }
  }

  return [{
    type: 'epub',
    side: 'right',
    sectionIndex: content ? content.index : -1,
    startCfi: CFI.collapse(loc.cfi),
    endCfi: CFI.collapse(loc.cfi, true),
    range: loc.range || null,
    bookmarks: []
  }];
}

function assignBookmarksToSlots(slots, bookmarks) {
  if (currentBookType === 'cbz') {
    bookmarks.forEach(bookmark => {
      const pageNum = parseInt(bookmark.cfi, 10);
      if (Number.isNaN(pageNum)) return;
      const match = slots.find(slot => slot.pageIndex === pageNum);
      if (match) match.bookmarks.push(bookmark);
    });
    return;
  }

  if (!currentView) return;
  bookmarks.forEach(bookmark => {
    if (!bookmark.cfi) return;
    let matchedSlot = null;
    if (currentView.isFixedLayout) {
      try {
        const resolved = currentView.resolveCFI(bookmark.cfi);
        if (resolved && resolved.index >= 0) {
          matchedSlot = slots.find(slot => slot.sectionIndex === resolved.index) || null;
        }
      } catch (e) {
        // Ignore unresolvable CFI
      }
    } else {
      for (const slot of slots) {
        try {
          const point = CFI.collapse(bookmark.cfi);
          if (CFI.compare(point, slot.startCfi) >= 0 &&
              CFI.compare(point, slot.endCfi) <= 0) {
            matchedSlot = slot;
            break;
          }
        } catch (e) {
          // Ignore uncomparable CFI
        }
      }
      if (!matchedSlot && isCfiOnCurrentPage(bookmark.cfi) && slots.length > 0) {
        const leadSide = currentBookDirection === 'rtl' ? 'right' : 'left';
        matchedSlot = slots.find(s => s.side === leadSide) || slots[0];
      }
    }
    if (matchedSlot) {
      matchedSlot.bookmarks.push(bookmark);
    }
  });
}

async function updatePageBookmarkIndicators() {
  const layer = document.getElementById('page-bookmark-layer');
  const readerView = document.getElementById('reader-view');
  if (!layer || !readerView || !currentBookId || readerView.style.display === 'none') {
    return;
  }

  const taskId = ++currentPageBookmarkTaskId;
  let bookmarks;
  try {
    bookmarks = await getBookmarksForBook(currentBookId);
  } catch (e) {
    console.error('Error loading bookmarks for page indicator:', e);
    return;
  }
  if (taskId !== currentPageBookmarkTaskId || readerView.style.display === 'none') {
    return;
  }

  const slots = currentBookType === 'cbz'
    ? getCbzVisiblePageSlots()
    : getEpubVisiblePageSlots();
  assignBookmarksToSlots(slots, bookmarks);

  layer.innerHTML = '';

  slots.forEach(slot => {
    const isBookmarked = slot.bookmarks.length > 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'page-bookmark-btn' + (isBookmarked ? ' bookmarked' : '');
    btn.dataset.side = slot.side;
    if (slot.type === 'cbz') {
      btn.dataset.pageIndex = slot.pageIndex;
    }
    btn.setAttribute('aria-pressed', isBookmarked ? 'true' : 'false');

    const pageSuffix = slot.type === 'cbz' ? ` (Page ${slot.pageIndex + 1})` : '';
    const label = (isBookmarked ? 'Remove bookmark' : 'Add bookmark') + pageSuffix;
    btn.title = label;
    btn.setAttribute('aria-label', label);

    btn.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true">' +
      '<path class="dog-ear-cutout" d="M32 4 L32 32 L4 32 Z"/>' +
      '<path class="dog-ear-flap" d="M4 32 L4 4 L32 4 Z"/>' +
      '</svg>';

    btn.addEventListener('mouseenter', resetControlsTimerIfActive);
    btn.addEventListener('mousemove', resetControlsTimerIfActive);
    btn.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    btn.addEventListener('touchend', (e) => e.stopPropagation());
    btn.addEventListener('click', async (event) => {
      event.stopPropagation();
      if (isBookmarked) {
        await deleteBookmarksByIds(slot.bookmarks.map(b => b.id));
      } else if (slot.type === 'cbz') {
        await addNewBookmark({ page: slot.pageIndex });
      } else {
        await addNewBookmark({ startCfi: slot.startCfi, range: slot.range });
      }
      await refreshBookmarksOverlayIfOpen();
    });

    layer.appendChild(btn);
  });
}

async function addNewBookmark(target = null) {
  if (!currentBookId) return;

  const isCbz = currentBookType === 'cbz';
  let startCfi;
  let snippetRange = null;
  let targetPage;

  if (isCbz) {
    if (comicBookPages.length === 0) return;
    if (target && typeof target.page === 'number') {
      targetPage = target.page;
    } else {
      targetPage = Math.min(
        currentComicPage + Math.max(pagesCurrentlyDisplayed, 1) - 1,
        comicBookPages.length - 1
      );
    }
    startCfi = targetPage.toString();
  } else if (target && target.startCfi) {
    startCfi = CFI.collapse(target.startCfi);
    snippetRange = target.range || null;
  } else if (currentView?.isFixedLayout) {
    const slots = getEpubVisiblePageSlots();
    const lastSlot = slots.reduce(
      (best, slot) => (!best || slot.sectionIndex > best.sectionIndex ? slot : best),
      null
    );
    startCfi = lastSlot ? lastSlot.startCfi : getEpubLocationCfi(currentView.lastLocation);
    if (!startCfi) {
      return;
    }
  } else {
    const location = currentView?.lastLocation;
    startCfi = getEpubLocationCfi(location);
    if (!startCfi) {
      return;
    }
    snippetRange = location.range || null;
  }

  const existing = await new Promise((resolve, reject) => {
    const trans = db.transaction([STORE_BOOKMARKS_NAME], 'readonly');
    const store = trans.objectStore(STORE_BOOKMARKS_NAME);
    const index = store.index('by_bookId');
    const request = index.openCursor(IDBKeyRange.only(currentBookId));
    let found = false;
    request.onsuccess = event => {
      const cursor = event.target.result;
      if (cursor) {
        if (cursor.value.cfi === startCfi) {
          found = true;
        }
        cursor.continue();
      } else {
        resolve(found);
      }
    };
    request.onerror = event => reject(event.target.error);
  });

  if (existing) {
    alert("Bookmark for this location already exists.");
    return;
  }

  let textSnippet = "Bookmark"; // Default text
  if (isCbz) {
    textSnippet = `Page ${targetPage + 1}`;
  } else if (snippetRange) {
    try {
      const div = document.createElement('div');
      div.appendChild(snippetRange.cloneContents());
      const text = extractBaseText(div).substring(0, 100);
      if (text) {
        textSnippet = text;
      }
    } catch (e) {
      console.error("Could not generate text snippet for bookmark:", e);
    }
  }

  const newBookmark = {
    bookId: currentBookId,
    cfi: startCfi,
    text: textSnippet,
    created: Date.now()
  };

  const transaction = db.transaction([STORE_BOOKMARKS_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_BOOKMARKS_NAME);
  store.add(newBookmark);

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      updatePageBookmarkIndicators();
      updateProgressBookmarkMarkers();
      if (currentBookType === 'cbz') {
        refreshCbzTocState();
      }
      resolve();
    };
    transaction.onerror = event => reject(event.target.error);
  });
}

async function deleteBookmarksByIds(bookmarkIds) {
  if (!currentBookId || !bookmarkIds || bookmarkIds.length === 0) return;

  const transaction = db.transaction([STORE_BOOKMARKS_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_BOOKMARKS_NAME);
  bookmarkIds.forEach(id => store.delete(id));

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      updatePageBookmarkIndicators();
      updateProgressBookmarkMarkers();
      if (currentBookType === 'cbz') {
        refreshCbzTocState();
      }
      resolve();
    };
    transaction.onerror = event => reject(event.target.error);
  });
}

async function updateBookmarkTitle(bookmarkId, newTitle, fallbackTitle = 'Bookmark') {
  if (!db || bookmarkId === undefined || bookmarkId === null) return;
  const trimmed = typeof newTitle === 'string' ? newTitle.trim() : '';
  const finalTitle = trimmed || fallbackTitle;

  const transaction = db.transaction([STORE_BOOKMARKS_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_BOOKMARKS_NAME);
  const request = store.get(bookmarkId);
  request.onsuccess = () => {
    const record = request.result;
    if (!record) return;
    record.text = finalTitle;
    store.put(record);
  };

  return new Promise((resolve, reject) => {
    transaction.oncomplete = async () => {
      if (currentBookType === 'cbz') {
        await refreshCbzTocState();
      }
      resolve();
    };
    transaction.onerror = event => reject(event.target.error);
  });
}

async function updateBookmarkIsToc(bookmarkId, isToc) {
  if (!db || bookmarkId === undefined || bookmarkId === null) return;
  const transaction = db.transaction([STORE_BOOKMARKS_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_BOOKMARKS_NAME);
  const request = store.get(bookmarkId);
  request.onsuccess = () => {
    const record = request.result;
    if (!record) return;
    if (isToc) {
      record.isToc = true;
    } else {
      delete record.isToc;
    }
    store.put(record);
  };
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = event => reject(event.target.error);
  });
  if (currentBookType === 'cbz') {
    await refreshCbzTocState();
  }
}

async function deleteBookmark(bookmarkId) {
  return deleteBookmarksByIds([bookmarkId]);
}

async function removeCurrentBookmarks() {
  if (!currentBookId) return;
  const bookmarks = await getBookmarksForBook(currentBookId);
  let idsToDelete = [];

  if (currentBookType === 'cbz') {
    if (comicBookPages.length === 0) return;
    const startPage = currentComicPage;
    const endPage = currentComicPage + Math.max(pagesCurrentlyDisplayed, 1) - 1;
    idsToDelete = bookmarks
      .filter(b => {
        const pageNum = parseInt(b.cfi, 10);
        return !Number.isNaN(pageNum) && pageNum >= startPage && pageNum <= endPage;
      })
      .map(b => b.id);
  } else {
    idsToDelete = bookmarks
      .filter(b => isCfiOnCurrentPage(b.cfi))
      .map(b => b.id);
  }

  if (idsToDelete.length > 0) {
    await deleteBookmarksByIds(idsToDelete);
  }
}

let isNavigating = false;

async function nextEpubPage() {
  if (!currentView || isNavigating || isEndOfBookOverlayOpen()) return;

  let reachedEnd = false;
  isNavigating = true;
  try {
    const prevCfi = currentView.lastLocation?.cfi;
    const wasAtEnd = !currentView.isFixedLayout && Boolean(currentView.renderer?.atEnd);
    if (canNavigatePage(true)) {
      pendingPageSlideDir = getPageSlideDirection(true);
    }
    await currentView.next();
    pendingPageSlideDir = null;
    const setFinished = currentView.isFixedLayout
      ? Boolean(prevCfi && currentView.lastLocation?.cfi === prevCfi)
      : wasAtEnd;
    reachedEnd = setFinished;
    await saveLastLocation(setFinished);
  } finally {
    pendingPageSlideDir = null;
    isNavigating = false;
  }

  if (reachedEnd) {
    stopReading();
    await showEndOfBookOverlay();
  }
}

async function prevEpubPage() {
  if (!currentView || isNavigating) return;

  isNavigating = true;
  try {
    if (canNavigatePage(false)) {
      pendingPageSlideDir = getPageSlideDirection(false);
    }
    await currentView.prev();
    pendingPageSlideDir = null;
    await saveLastLocation();
  } finally {
    pendingPageSlideDir = null;
    isNavigating = false;
  }
}

async function nextCbzPage() {
  if (isEndOfBookOverlayOpen()) return;
  const wasZoomed = isCbzZoomed();
  if (wasZoomed) {
    resetCbzZoomState();
  }
  if (canPanCbzWithinPage(true)) {
    panCbzToStop(cbzPanIndex + 1, true);
    return;
  }
  const nextPageNum = currentComicPage + pagesCurrentlyDisplayed;
  if (nextPageNum < comicBookPages.length) {
    pendingPageSlideDir = getPageSlideDirection(true);
    try {
      await displayComicPage(nextPageNum);
    } finally {
      pendingPageSlideDir = null;
    }
  } else {
    if (wasZoomed) {
      applyCbzPanTransform(true);
    }
    await saveLastLocation(true); // Mark as finished
    await showEndOfBookOverlay();
  }
}

async function prevCbzPage() {
  const wasZoomed = isCbzZoomed();
  if (wasZoomed) {
    resetCbzZoomState();
  }
  if (canPanCbzWithinPage(false)) {
    panCbzToStop(cbzPanIndex - 1, true);
    return;
  }
  if (currentComicPage <= 0) {
    if (wasZoomed) {
      applyCbzPanTransform(true);
    }
    return;
  }
  pendingPageSlideDir = getPageSlideDirection(false);
  try {
    await displayComicPage(currentComicPage - 1, true, { initialPan: 'end' });
  } finally {
    pendingPageSlideDir = null;
  }
}

async function nextPage() {
  if (currentBookType === 'cbz') {
    await nextCbzPage();
  } else {
    await nextEpubPage();
  }
}

async function prevPage() {
  if (currentBookType === 'cbz') {
    await prevCbzPage();
  } else {
    await prevEpubPage();
  }
}

function should_move_to_next(key)
{
  switch (key) {
  case 'ArrowLeft':
    return (currentBookDirection === 'rtl');
  case 'ArrowRight':
    return !(currentBookDirection === 'rtl');
  case ' ':
    return true;
  case 'Backspace':
    return false;
  }
}

async function handleEpubKeyPress(event) {
  switch (event.key) {
  case 'ArrowLeft':
  case 'ArrowRight':
  case ' ':
  case 'Backspace':
    event.preventDefault();
    hideControls();
    if (should_move_to_next(event.key)) {
      nextEpubPage();
    } else {
      prevEpubPage();
    }
    break;
  case 'ArrowUp':
  case '+':
  case '=':
    event.preventDefault();
    increaseFontSize();
    break;
  case 'ArrowDown':
  case '-':
  case '_':
    event.preventDefault();
    decreaseFontSize();
    break;
  case '[':
    event.preventDefault();
    decreaseLineHeight();
    break;
  case ']':
    event.preventDefault();
    increaseLineHeight();
    break;
  case '0':
    resetFontSettings();
    break;
  case 'f':
    toggleFont();
    break;
  case 'd':
    toggleDarkMode();
    break;
  case 'm':
    toggleToc();
    break;
  case 'b':
    await addNewBookmark();
    await refreshBookmarksOverlayIfOpen();
    break;
  case 'B':
    await removeCurrentBookmarks();
    await refreshBookmarksOverlayIfOpen();
    break;
  case '.':
    toggleControls();
    break;
  case 'q':
  case 'Q':
    closeReader();
    break;
  case '?':
    const helpOverlay = document.getElementById('help-overlay');
    if (helpOverlay.style.display === 'none') {
      generateHelpContent(currentBookType);
      helpOverlay.style.display = 'block';
    } else {
      helpOverlay.style.display = 'none';
    }
    break;
  }
}

async function handleCbzKeyPress(event) {
  switch (event.key) {
  case 'ArrowLeft':
  case 'ArrowRight':
  case ' ':
  case 'Backspace':
    event.preventDefault();
    hideControls();
    if (should_move_to_next(event.key)) {
      nextCbzPage();
    } else {
      prevCbzPage();
    }
    break;
  case 'd':
    toggleDarkMode();
    break;
  case 's':
    toggleSpread();
    break;
  case 'h':
    toggleCbzFitMode();
    break;
  case '0':
    if (isCbzZoomed()) {
      snapCbzZoomToOne({ animate: true, pickNearestStop: true });
    }
    break;
  case 'm':
    toggleBookmarksOverlay();
    break;
  case 'b':
    await addNewBookmark();
    await refreshBookmarksOverlayIfOpen();
    break;
  case 'B':
    await removeCurrentBookmarks();
    await refreshBookmarksOverlayIfOpen();
    break;
  case '.':
    toggleControls();
    break;
  case 'q':
  case 'Q':
    closeReader();
    break;
  case '?':
    const helpOverlay = document.getElementById('help-overlay');
    if (helpOverlay.style.display === 'none') {
      generateHelpContent(currentBookType);
      helpOverlay.style.display = 'block';
    } else {
      helpOverlay.style.display = 'none';
    }
    break;
  }
}

function generateHelpContent(bookType) {
  const contentDiv = document.getElementById('help-content');
  contentDiv.innerHTML = ''; // Clear existing content

  let shortcuts = [];
  if (bookType === 'cbz') {
    shortcuts = [
      { key: '← / →', description: 'Turn page left / right' },
      { key: 'Space / Backspace', description: 'Next / previous page' },
      { key: 'Alt+← / Alt+→', description: 'Jump back / forward' },
      { key: 's', description: 'Cycle spread layout (paired / solo center / left / right)' },
      { key: 'h', description: 'Toggle fit-to-height horizontal pan mode' },
      { key: '0', description: 'Reset zoom' },
      { key: 'm', description: 'Toggle Bookmarks' },
      { key: 'b', description: 'Add bookmark' },
      { key: 'B', description: 'Remove bookmark(s) on current screen' },
      { key: 'd', description: 'Toggle dark mode' },
      { key: '.', description: 'Show/hide reader controls' },
      { key: 'Esc', description: 'Close open overlay or menu' },
      { key: 'q / Q', description: 'Close reader (back to library)' },
      { key: '?', description: 'Show/hide this help' }
    ];
  } else { // epub
    shortcuts = [
      { key: '← / →', description: 'Turn page left / right' },
      { key: 'Space / Backspace', description: 'Next / previous page' },
      { key: 'Alt+← / Alt+→', description: 'Jump back / forward' },
      { key: '↑ / + / =', description: 'Increase font size' },
      { key: '↓ / - / _', description: 'Decrease font size' },
      { key: '[ / ]', description: 'Decrease / increase line spacing' },
      { key: '0', description: 'Reset font & line spacing' },
      { key: 'f', description: 'Toggle font (serif / sans-serif)' },
      { key: 'd', description: 'Toggle dark mode' },
      { key: 'm', description: 'Toggle Table of Contents' },
      { key: 'b', description: 'Add bookmark' },
      { key: 'B', description: 'Remove bookmark(s) on current screen' },
      { key: '.', description: 'Show/hide reader controls' },
      { key: 'Esc', description: 'Close open overlay or menu' },
      { key: 'q / Q', description: 'Close reader (back to library)' },
      { key: '?', description: 'Show/hide this help' }
    ];
  }

  shortcuts.forEach(shortcut => {
    const p = document.createElement('p');
    p.innerHTML = `<b>${shortcut.key}</b>: ${shortcut.description}`;
    contentDiv.appendChild(p);
  });
}

async function handleKeyPress(event) {
  if (elementStyle('reader-view').display !== 'block' ||
      (!currentView && currentBookType !== 'cbz')) {
    return;
  }
  if (isEndOfBookOverlayOpen()) {
    if ((event.key === 'Escape' && !event.isComposing) ||
        ((event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Backspace') &&
         !should_move_to_next(event.key))) {
      event.preventDefault();
      event.stopPropagation();
      hideEndOfBookOverlay();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
    }
    return;
  }
  if (event.key === 'Escape' && !event.isComposing) {
    const helpOverlay = document.getElementById('help-overlay');
    if (helpOverlay && helpOverlay.style.display !== 'none') {
      event.preventDefault();
      event.stopPropagation();
      helpOverlay.style.display = 'none';
      return;
    }
    if (isEpubLayoutMenuOpen()) {
      event.preventDefault();
      event.stopPropagation();
      closeEpubLayoutMenu();
      resetControlsTimerIfActive();
      return;
    }
    if (closeTocOverlay()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
  }
  if (event.target && event.target.closest &&
      event.target.closest('#epub-layout-options')) {
    return;
  }
  const targetTag = event.target?.tagName;
  if (event.target?.id !== 'progress-slider' &&
      (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT' ||
       event.target?.isContentEditable)) {
    return;
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      await jumpBack();
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      await jumpForward();
      return;
    }
  }
  event.stopPropagation();

  // Delegate to mode-specific handlers
  if (currentBookType === 'cbz') {
    await handleCbzKeyPress(event);
  } else {
    await handleEpubKeyPress(event);
  }
}

let isFileImportActive = false;
let duplicateImportResolver = null;
let duplicateImportEntries = [];

function normalizeHashKey(hash) {
  return typeof hash === 'string' ? hash.toLowerCase() : '';
}

function getBookRecordById(bookId) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_BOOKS_NAME], 'readonly');
    const req = tx.objectStore(STORE_BOOKS_NAME).get(bookId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = (e) => reject(e.target.error);
  });
}

async function buildLibraryHashIndex() {
  const allMetadata = await new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_METADATA_NAME], 'readonly');
    const req = tx.objectStore(STORE_METADATA_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = (e) => reject(e.target.error);
  });

  // Ensure any legacy library books without a contentHash are hashed on demand
  for (const meta of allMetadata) {
    if (meta.contentHash) continue;
    try {
      const book = await getBookRecordById(meta.bookId);
      if (!book || !book.data) continue;
      const contentHash = await calculateSha256Hash(book.data);
      meta.contentHash = contentHash;
      if (!meta.name && book.name) meta.name = book.name;
      if (!meta.type && book.type) meta.type = book.type;
      if (book.type === 'cbz') {
        try {
          const zip = await JSZip.loadAsync(book.data);
          const lerMeta = await parseLerCbzMetadata(zip);
          const mergedCompat = mergeCompatibleHashes(contentHash, meta.compatibleHashes, lerMeta.compatibleHashes);
          if (mergedCompat.length > 0) {
            meta.compatibleHashes = mergedCompat;
          }
        } catch (zipErr) {
          console.warn(`Could not inspect ler-metadata.json for book ${meta.bookId}:`, zipErr);
        }
      }
      await new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_METADATA_NAME], 'readwrite');
        tx.objectStore(STORE_METADATA_NAME).put(meta);
        tx.oncomplete = () => resolve();
        tx.onerror = (e) => reject(e.target.error);
      });
    } catch (err) {
      console.error(`Error hashing existing book ${meta.bookId} during duplicate check:`, err);
    }
  }

  const libraryHashMap = new Map();
  // Register compatibleHashes first so primary contentHash always takes precedence
  for (const meta of allMetadata) {
    if (Array.isArray(meta.compatibleHashes)) {
      for (const h of meta.compatibleHashes) {
        if (!isValidContentHash(h)) continue;
        const key = normalizeHashKey(h);
        if (!libraryHashMap.has(key)) {
          libraryHashMap.set(key, { meta, matchSource: 'compatible' });
        }
      }
    }
  }
  for (const meta of allMetadata) {
    if (isValidContentHash(meta.contentHash)) {
      libraryHashMap.set(normalizeHashKey(meta.contentHash), { meta, matchSource: 'primary' });
    }
  }
  return libraryHashMap;
}

function updateDuplicateImportConfirmButton() {
  const confirmBtn = document.getElementById('duplicate-import-confirm');
  if (!confirmBtn) return;
  const totalToAdd = duplicateImportEntries.reduce(
    (sum, entry) => sum + (!entry.duplicateKind || entry.includeDuplicate ? 1 : 0),
    0
  );
  if (totalToAdd === 0) {
    confirmBtn.textContent = 'Skip All';
  } else if (totalToAdd === 1) {
    confirmBtn.textContent = 'Add 1 Book';
  } else {
    confirmBtn.textContent = `Add ${totalToAdd} Books`;
  }
}

function resolveDuplicateImportDialog(result) {
  const overlay = document.getElementById('duplicate-import-overlay');
  if (overlay) {
    overlay.style.display = 'none';
  }
  const resolver = duplicateImportResolver;
  duplicateImportResolver = null;
  duplicateImportEntries = [];
  if (resolver) {
    resolver(result);
  }
}

function formatDuplicateDetail(entry) {
  if (entry.duplicateKind === 'exact-library' || entry.duplicateKind === 'compatible-library') {
    const rawState = (entry.matchedMeta && entry.matchedMeta.state) || 'unread';
    const stateLabel = rawState.charAt(0).toUpperCase() + rawState.slice(1);
    const matchedName = entry.matchedName || '';
    const isDifferentName = Boolean(matchedName) && matchedName !== entry.name;
    if (entry.duplicateKind === 'exact-library') {
      return isDifferentName
        ? `Already in library as "${matchedName}" (${stateLabel})`
        : `Already in library (${stateLabel})`;
    }
    return isDifferentName
      ? `Matches "${matchedName}" in library (different metadata, ${stateLabel})`
      : `Already in library (different metadata, ${stateLabel})`;
  }
  const otherName = entry.matchedEntry ? entry.matchedEntry.name : '';
  if (entry.duplicateKind === 'exact-batch') {
    return `Same content as "${otherName}" in this selection`;
  }
  return `Matches "${otherName}" in this selection (different metadata)`;
}

function openDuplicateImportDialog(entries) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('duplicate-import-overlay');
    const heading = document.getElementById('duplicate-import-heading');
    const summary = document.getElementById('duplicate-import-summary');
    const list = document.getElementById('duplicate-import-list');
    if (!overlay || !list) {
      resolve(entries.filter(entry => !entry.duplicateKind));
      return;
    }

    duplicateImportEntries = entries;
    duplicateImportResolver = resolve;

    const dupEntries = entries.filter(e => e.duplicateKind);
    const newEntries = entries.filter(e => !e.duplicateKind);

    if (heading) {
      heading.textContent = dupEntries.length === 1
        ? 'Duplicate Book Found'
        : 'Duplicate Books Found';
    }

    if (summary) {
      const dupNoun = dupEntries.length === 1 ? 'duplicate' : 'duplicates';
      if (newEntries.length > 0) {
        const newNoun = newEntries.length === 1 ? 'new book' : 'new books';
        summary.textContent =
          `${newEntries.length} ${newNoun} will be added. ` +
          `${dupEntries.length} ${dupNoun} skipped by default — check any duplicate below to add it anyway.`;
      } else if (dupEntries.length === 1) {
        summary.textContent =
          'This book is already in your library and skipped by default. Check it below to add another copy.';
      } else {
        summary.textContent =
          `All ${dupEntries.length} selected books are already in your library and skipped by default. Check any book below to add a copy anyway.`;
      }
    }

    list.innerHTML = '';
    // List duplicates first (preserving relative order) so checkboxes are immediately visible
    const displayOrder = [...dupEntries, ...newEntries];

    displayOrder.forEach((entry) => {
      if (entry.duplicateKind) {
        const row = document.createElement('label');
        row.className = 'duplicate-import-item is-duplicate';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'duplicate-import-checkbox';
        checkbox.checked = Boolean(entry.includeDuplicate);
        checkbox.addEventListener('change', () => {
          entry.includeDuplicate = checkbox.checked;
          row.classList.toggle('is-included', checkbox.checked);
          updateDuplicateImportConfirmButton();
        });
        row.appendChild(checkbox);

        const metaDiv = document.createElement('div');
        metaDiv.className = 'duplicate-import-meta';

        const titleRow = document.createElement('div');
        titleRow.className = 'duplicate-import-title-row';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'duplicate-import-name';
        nameSpan.textContent = entry.name;
        titleRow.appendChild(nameSpan);

        const badge = document.createElement('span');
        badge.className = 'duplicate-import-badge badge-duplicate';
        badge.textContent = (entry.duplicateKind === 'exact-library' || entry.duplicateKind === 'exact-batch')
          ? 'Duplicate'
          : 'Same book';
        titleRow.appendChild(badge);

        metaDiv.appendChild(titleRow);

        const detailDiv = document.createElement('div');
        detailDiv.className = 'duplicate-import-detail';
        detailDiv.textContent = formatDuplicateDetail(entry);
        metaDiv.appendChild(detailDiv);

        row.appendChild(metaDiv);
        list.appendChild(row);
      } else {
        const row = document.createElement('div');
        row.className = 'duplicate-import-item is-new';

        const icon = document.createElement('span');
        icon.className = 'duplicate-import-new-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = '+';
        row.appendChild(icon);

        const metaDiv = document.createElement('div');
        metaDiv.className = 'duplicate-import-meta';

        const titleRow = document.createElement('div');
        titleRow.className = 'duplicate-import-title-row';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'duplicate-import-name';
        nameSpan.textContent = entry.name;
        titleRow.appendChild(nameSpan);

        const badge = document.createElement('span');
        badge.className = 'duplicate-import-badge badge-new';
        badge.textContent = 'New';
        titleRow.appendChild(badge);

        metaDiv.appendChild(titleRow);
        row.appendChild(metaDiv);
        list.appendChild(row);
      }
    });

    updateDuplicateImportConfirmButton();
    overlay.style.display = 'flex';
  });
}

async function handleFileOpen() {
  if (!window.showOpenFilePicker) {
    alert('File System Access API is not supported in this browser.');
    return;
  }
  if (isFileImportActive) {
    return;
  }

  isFileImportActive = true;
  let toast = null;
  let toastAutoRemoveScheduled = false;
  const setToast = (message) => {
    if (!toast) {
      const existing = document.getElementById('toast-notification');
      if (existing) existing.remove();
      toast = document.createElement('div');
      toast.id = 'toast-notification';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
  };
  const clearToast = () => {
    if (toast && toast.parentNode) {
      toast.parentNode.removeChild(toast);
    }
    toast = null;
  };

  try {
    const fileHandles = await window.showOpenFilePicker({
      multiple: true,
      types: [{
        description: 'Books',
        accept: {
          'application/epub+zip': ['.epub'],
          'application/vnd.comicbook+zip': ['.cbz'],
          'application/x-cbz': ['.cbz'],
        }
      }]
    });

    const supportedFiles = [];
    for (const fileHandle of fileHandles) {
      const file = await fileHandle.getFile();
      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith('.epub')) {
        supportedFiles.push({ file, type: 'epub' });
      } else if (lowerName.endsWith('.cbz')) {
        supportedFiles.push({ file, type: 'cbz' });
      } else {
        console.warn(`Unsupported file type: ${file.name}`);
      }
    }

    if (supportedFiles.length === 0) {
      return;
    }

    setToast(supportedFiles.length === 1
      ? 'Checking file...'
      : `Checking ${supportedFiles.length} files...`);

    const libraryHashMap = await buildLibraryHashIndex();
    const batchHashMap = new Map();
    const inspectedEntries = [];

    for (let i = 0; i < supportedFiles.length; i++) {
      const { file, type } = supportedFiles[i];
      if (supportedFiles.length > 1) {
        setToast(`Checking file ${i + 1} of ${supportedFiles.length}...`);
      }

      const data = await file.arrayBuffer();
      const contentHash = await calculateSha256Hash(data);
      let compatibleHashes = [];
      if (type === 'cbz') {
        try {
          const zip = await JSZip.loadAsync(data);
          const lerMeta = await parseLerCbzMetadata(zip);
          compatibleHashes = mergeCompatibleHashes(contentHash, lerMeta.compatibleHashes);
        } catch (zipErr) {
          console.warn(`Could not inspect CBZ metadata for ${file.name}:`, zipErr);
        }
      }

      let duplicateKind = null;
      let matchedMeta = null;
      let matchedName = '';
      let matchedEntry = null;

      const primaryKey = normalizeHashKey(contentHash);
      const primaryLibHit = libraryHashMap.get(primaryKey);
      if (primaryLibHit) {
        duplicateKind = primaryLibHit.matchSource === 'primary' ? 'exact-library' : 'compatible-library';
        matchedMeta = primaryLibHit.meta;
      } else {
        for (const h of compatibleHashes) {
          const compatLibHit = libraryHashMap.get(normalizeHashKey(h));
          if (compatLibHit) {
            duplicateKind = 'compatible-library';
            matchedMeta = compatLibHit.meta;
            break;
          }
        }
      }

      if (matchedMeta) {
        matchedName = matchedMeta.name || '';
        if (!matchedName && matchedMeta.bookId != null) {
          try {
            const book = await getBookRecordById(matchedMeta.bookId);
            if (book && book.name) matchedName = book.name;
          } catch (err) {
            console.warn(`Could not read matched book name for ${matchedMeta.bookId}:`, err);
          }
        }
      } else {
        const primaryBatchHit = batchHashMap.get(primaryKey);
        if (primaryBatchHit) {
          duplicateKind = primaryBatchHit.matchSource === 'primary' ? 'exact-batch' : 'compatible-batch';
          matchedEntry = primaryBatchHit.entry;
        } else {
          for (const h of compatibleHashes) {
            const compatBatchHit = batchHashMap.get(normalizeHashKey(h));
            if (compatBatchHit) {
              duplicateKind = 'compatible-batch';
              matchedEntry = compatBatchHit.entry;
              break;
            }
          }
        }
      }

      const entry = {
        file,
        name: file.name,
        type,
        contentHash,
        compatibleHashes,
        duplicateKind,
        matchedMeta,
        matchedName,
        matchedEntry,
        includeDuplicate: false
      };
      inspectedEntries.push(entry);

      if (!duplicateKind) {
        for (const h of compatibleHashes) {
          const key = normalizeHashKey(h);
          if (!batchHashMap.has(key)) {
            batchHashMap.set(key, { entry, matchSource: 'compatible' });
          }
        }
        batchHashMap.set(primaryKey, { entry, matchSource: 'primary' });
      }
    }

    clearToast();

    const duplicateCount = inspectedEntries.filter(e => e.duplicateKind).length;
    let entriesToStore = inspectedEntries;

    if (duplicateCount > 0) {
      const confirmed = await openDuplicateImportDialog(inspectedEntries);
      if (!confirmed) {
        return;
      }
      entriesToStore = confirmed;
    }

    const skippedCount = inspectedEntries.length - entriesToStore.length;
    let addedCount = 0;
    let failedCount = 0;

    if (entriesToStore.length > 0) {
      setToast(entriesToStore.length === 1
        ? 'Adding book...'
        : `Adding 1 of ${entriesToStore.length} books...`);

      for (let i = 0; i < entriesToStore.length; i++) {
        const entry = entriesToStore[i];
        if (entriesToStore.length > 1) {
          setToast(`Adding ${i + 1} of ${entriesToStore.length} books...`);
        }
        try {
          if (entry.type === 'epub') {
            await storeBook(entry.file, { contentHash: entry.contentHash });
          } else {
            await storeComicBook(entry.file, {
              contentHash: entry.contentHash,
              compatibleHashes: entry.compatibleHashes
            });
          }
          addedCount++;
        } catch (err) {
          failedCount++;
          console.error(`Error storing book ${entry.name}:`, err);
        }
      }

      if (addedCount > 0) {
        await displayBooks();
      }
    }

    if (skippedCount > 0 || failedCount > 0) {
      const parts = [];
      if (addedCount > 0) {
        parts.push(`Added ${addedCount} ${addedCount === 1 ? 'book' : 'books'}`);
      }
      if (skippedCount > 0) {
        parts.push(`${addedCount > 0 ? '' : 'Skipped '}${skippedCount} ${skippedCount === 1 ? 'duplicate' : 'duplicates'}${addedCount > 0 ? ' skipped' : ''}`);
      }
      if (failedCount > 0) {
        parts.push(`${failedCount} failed`);
      }
      setToast(`${parts.join('; ')}.`);
      const finalToast = toast;
      toastAutoRemoveScheduled = true;
      setTimeout(() => {
        if (finalToast && finalToast.parentNode) {
          finalToast.parentNode.removeChild(finalToast);
        }
      }, 3000);
    } else {
      clearToast();
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      // User cancelled the file picker
      return;
    }
    console.error('Error opening files:', err);
  } finally {
    if (!toastAutoRemoveScheduled) {
      clearToast();
    }
    isFileImportActive = false;
  }
}

async function calculateSha256Hash(data) {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hexHash = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return `SHA-256:${hexHash}`;
}

function isValidContentHash(hash) {
  return typeof hash === 'string' && /^SHA-256:[0-9a-f]{64}$/i.test(hash);
}

function mergeCompatibleHashes(primaryHash, ...hashLists) {
  const seen = new Set();
  const out = [];
  for (const list of hashLists) {
    if (!Array.isArray(list)) continue;
    for (const h of list) {
      if (!isValidContentHash(h) || h === primaryHash || seen.has(h)) continue;
      seen.add(h);
      out.push(h);
    }
  }
  return out;
}

function getAllBookHashes(meta, primaryKey = null) {
  const seen = new Set();
  const out = [];
  const add = (h) => {
    if (isValidContentHash(h) && !seen.has(h)) {
      seen.add(h);
      out.push(h);
    }
  };
  add(primaryKey);
  if (meta) {
    add(meta.contentHash);
    if (Array.isArray(meta.compatibleHashes)) {
      meta.compatibleHashes.forEach(add);
    }
  }
  return out;
}

async function parseLerCbzMetadata(zip) {
  const result = { compatibleHashes: [], soloPageAlignments: {} };
  const files = Object.values(zip.files);
  const metaFile =
    files.find(file => !file.dir && file.name.toLowerCase() === LER_CBZ_METADATA_FILENAME) ||
    files.find(file => !file.dir && /(?:^|\/)ler-metadata\.json$/i.test(file.name));
  if (!metaFile) return result;

  try {
    const parsed = JSON.parse(await metaFile.async('string'));
    if (parsed && Array.isArray(parsed.compatibleHashes)) {
      result.compatibleHashes = mergeCompatibleHashes(null, parsed.compatibleHashes);
    }
    if (parsed && parsed.soloPageAlignments && typeof parsed.soloPageAlignments === 'object') {
      result.soloPageAlignments = normalizeSoloPageAlignments(parsed.soloPageAlignments);
    }
  } catch (error) {
    console.warn('Ignoring malformed ler-metadata.json:', error);
  }
  return result;
}

function makeEpubFile(data, name = 'book.epub') {
  const safeName = name && name.toLowerCase().endsWith('.epub') ? name : 'book.epub';
  return new File([data], safeName, { type: 'application/epub+zip' });
}

function formatLanguageMap(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    return Object.values(value)[0] || '';
  }
  return '';
}

async function extractEpubCoverBlob(data, name) {
  const book = await makeBook(makeEpubFile(data, name));
  try {
    const coverBlob = await book.getCover();
    return coverBlob ? await resizeImageBlob(coverBlob) : null;
  } finally {
    book.destroy();
  }
}

function storeBook(file, precomputed = null) {
  return new Promise(async (resolve, reject) => {
    try {
      const name = file.name;
      const data = await file.arrayBuffer();
      const coverImage = await extractEpubCoverBlob(data, name);

      const book = { name, data, type: 'epub' };
      const contentHash = (precomputed && precomputed.contentHash) || await calculateSha256Hash(data);

      const transaction =
            db.transaction([STORE_BOOKS_NAME, STORE_METADATA_NAME, STORE_COVERS_NAME], 'readwrite');
      const booksStore = transaction.objectStore(STORE_BOOKS_NAME);
      const metadataStore = transaction.objectStore(STORE_METADATA_NAME);
      const coversStore = transaction.objectStore(STORE_COVERS_NAME);

      const request = booksStore.add(book);

      request.onsuccess = (event) => {
        const bookId = event.target.result;
        const metadata = { bookId: bookId, state: 'unread', progress: 0, contentHash: contentHash, name: book.name, type: book.type };
        metadataStore.add(metadata);
        coversStore.put({ bookId: bookId, coverImage: coverImage });
      };

      transaction.oncomplete = () => {
        console.log('Book and metadata stored successfully');
        resolve();
      };

      transaction.onerror = (event) => {
        console.error('Transaction error in storeBook:', event.target.error);
        reject(event.target.error);
      };

    } catch (error) {
      console.error('Error processing book for storage:', error);
      reject(error);
    }
  });
}

async function storeComicBook(file, precomputed = null) {
  return new Promise(async (resolve, reject) => {
    try {
      const name = file.name;
      const data = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(data);
      const imageFiles = Object.values(zip.files).filter(file =>
        !file.dir && /\.(jpe?g|png|gif|webp)$/i.test(file.name)
      ).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

      let coverImage = null;
      if (imageFiles.length > 0) {
        const firstImageFile = imageFiles[0];
        const blob = await firstImageFile.async('blob');
        coverImage = await resizeImageBlob(blob);
      }

      const book = { name, data, type: 'cbz' };
      const contentHash = (precomputed && precomputed.contentHash) || await calculateSha256Hash(book.data);
      const compatibleHashes = (precomputed && Array.isArray(precomputed.compatibleHashes))
        ? precomputed.compatibleHashes
        : mergeCompatibleHashes(contentHash, (await parseLerCbzMetadata(zip)).compatibleHashes);

      const transaction =
            db.transaction([STORE_BOOKS_NAME, STORE_METADATA_NAME, STORE_COVERS_NAME], 'readwrite');
      const booksStore = transaction.objectStore(STORE_BOOKS_NAME);
      const metadataStore = transaction.objectStore(STORE_METADATA_NAME);
      const coversStore = transaction.objectStore(STORE_COVERS_NAME);

      const request = booksStore.add(book);

      request.onsuccess = (event) => {
        const bookId = event.target.result;
        const metadata = { bookId: bookId, state: 'unread', progress: 0, contentHash: contentHash, name: book.name, type: book.type };
        if (compatibleHashes.length > 0) {
          metadata.compatibleHashes = compatibleHashes;
        }
        metadataStore.add(metadata);
        coversStore.put({ bookId: bookId, coverImage: coverImage });
      };

      transaction.oncomplete = () => {
        console.log('Comic book and metadata stored successfully');
        resolve();
      };

      transaction.onerror = (event) => {
        console.error('Transaction error in storeComicBook:', event.target.error);
        reject(event.target.error);
      };

    } catch (error) {
      console.error('Error processing comic book for storage:', error);
      reject(error);
    }
  });
}

async function resizeImageBlob(blob, maxWidth = 400, maxHeight = 400) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > maxWidth) {
          height *= maxWidth / width;
          width = maxWidth;
        }
      } else {
        if (height > maxHeight) {
          width *= maxHeight / height;
          height = maxHeight;
        }
      }

      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(img, 0, 0, width, height);

      // Get the blob from the canvas
      canvas.toBlob((newBlob) => {
        URL.revokeObjectURL(img.src); // Clean up the object URL
        resolve(newBlob);
      }, blob.type);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(img.src);
      reject(err);
    };
    img.src = URL.createObjectURL(blob);
  });
}

function deleteBook(bookId, shouldRefresh = true) {
  const transaction = db.transaction(
    [STORE_BOOKS_NAME, STORE_METADATA_NAME, STORE_COVERS_NAME,
     STORE_BOOKMARKS_NAME, STORE_BOOK_TAGS_NAME],
    'readwrite'
  );
  transaction.objectStore(STORE_BOOKS_NAME).delete(bookId);
  transaction.objectStore(STORE_METADATA_NAME).delete(bookId);
  transaction.objectStore(STORE_COVERS_NAME).delete(bookId);

  const bookmarkIndex = transaction.objectStore(STORE_BOOKMARKS_NAME).index('by_bookId');
  bookmarkIndex.openCursor(IDBKeyRange.only(bookId)).onsuccess = (event) => {
    const cursor = event.target.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };

  const bookTagIndex = transaction.objectStore(STORE_BOOK_TAGS_NAME).index('by_bookId');
  bookTagIndex.openCursor(IDBKeyRange.only(bookId)).onsuccess = (event) => {
    const cursor = event.target.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };

  transaction.oncomplete = () => {
    console.log(`Book ${bookId} and associated records deleted.`);
    if (shouldRefresh) {
      displayBooks();
    }
  };
  transaction.onerror = (event) => {
    console.error('Error deleting book:', event.target.error);
  };
}

// --- Shared Tag Helpers ---
function normalizeTagName(rawName) {
  return (rawName || '').trim().toLowerCase();
}

function createOrGetTag(rawName) {
  const tagName = normalizeTagName(rawName);
  if (!tagName) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_TAGS_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_TAGS_NAME);
    const nameIndex = store.index('by_name');
    let result = null;

    const getReq = nameIndex.get(tagName);
    getReq.onsuccess = (event) => {
      const existing = event.target.result;
      if (existing) {
        result = { id: existing.id, name: existing.name, created: false };
      } else {
        const addReq = store.add({ name: tagName });
        addReq.onsuccess = (addEvent) => {
          result = { id: addEvent.target.result, name: tagName, created: true };
        };
      }
    };

    transaction.oncomplete = () => resolve(result);
    transaction.onerror = (event) => reject(event.target.error);
  });
}

// --- Tag Editor Logic ---
let tagEditorState = {
  bookId: null,
  currentTagIds: new Set(),
  allTags: [],
};

async function openTagEditor(bookId, bookName) {
  tagEditorState.bookId = bookId;

  // Set title
  document.getElementById('tag-editor-title').textContent = `Edit Tags for: ${bookName}`;

  // Fetch all tags and the book's current tags in parallel
  const transaction = db.transaction([STORE_TAGS_NAME, STORE_BOOK_TAGS_NAME], 'readonly');
  const tagsStore = transaction.objectStore(STORE_TAGS_NAME);
  const bookTagsStore = transaction.objectStore(STORE_BOOK_TAGS_NAME);
  const bookTagsIndex = bookTagsStore.index('by_bookId');

  const allTagsPromise = new Promise(resolve => tagsStore
                                     .getAll().onsuccess =
                                     e => resolve(e.target.result));
  const bookTagsPromise = new Promise(resolve => bookTagsIndex
                                      .getAll(bookId).onsuccess =
                                      e => resolve(e.target.result));

  const [allTags, bookTags] = await Promise.all([allTagsPromise, bookTagsPromise]);

  allTags.sort((a, b) => a.name.localeCompare(b.name));
  tagEditorState.allTags = allTags;
  tagEditorState.currentTagIds = new Set(bookTags.map(bt => bt.tagId));

  renderTagsInEditor();

  // Show the modal
  elementStyle('tag-editor-overlay').display = 'flex';
}

function renderTagsInEditor() {
  const currentTagsContainer = document.getElementById('current-tags');
  const allTagsContainer = document.getElementById('all-tags');
  currentTagsContainer.innerHTML = '';
  allTagsContainer.innerHTML = '';

  tagEditorState.allTags.forEach(tag => {
    const isCurrent = tagEditorState.currentTagIds.has(tag.id);
    const pill = document.createElement('div');
    pill.className = 'tag-pill';
    pill.textContent = tag.name;

    if (isCurrent) {
      pill.dataset.tagId = tag.id;
      const removeBtn = document.createElement('span');
      removeBtn.className = 'remove-tag';
      removeBtn.textContent = 'x';
      removeBtn.onclick = (e) => {
        e.stopPropagation();
        tagEditorState.currentTagIds.delete(tag.id);
        renderTagsInEditor();
      };
      pill.appendChild(removeBtn);
      currentTagsContainer.appendChild(pill);
    } else {
      pill.classList.add('add-tag');
      pill.onclick = () => {
        tagEditorState.currentTagIds.add(tag.id);
        renderTagsInEditor();
      };
      allTagsContainer.appendChild(pill);
    }
  });
}

async function addNewTagFromInput() {
  const input = document.getElementById('new-tag-name');
  const tagName = normalizeTagName(input.value);
  if (!tagName) return;

  try {
    const tag = await createOrGetTag(tagName);
    if (!tag) return;
    if (!tagEditorState.allTags.some(t => t.id === tag.id)) {
      tagEditorState.allTags.push({ id: tag.id, name: tag.name });
      tagEditorState.allTags.sort((a, b) => a.name.localeCompare(b.name));
    }
    tagEditorState.currentTagIds.add(tag.id);
    input.value = '';
    if (tag.created) {
      await populateTagFilter(); // Refresh the filter dropdown
    }
    renderTagsInEditor();
  } catch (err) {
    console.error('Failed to add tag:', err);
  }
}

async function saveBookTags() {
  const bookId = tagEditorState.bookId;
  const newTagIds = tagEditorState.currentTagIds;

  const transaction = db.transaction([STORE_BOOK_TAGS_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_BOOK_TAGS_NAME);
  const index = store.index('by_bookId');

  // 1. Get all existing associations for this book
  const existingAssocs = await new Promise(resolve => index
                                           .getAll(bookId).onsuccess =
                                           e => resolve(e.target.result));

  // 2. Delete associations that are no longer needed
  existingAssocs.forEach(assoc => {
    if (!newTagIds.has(assoc.tagId)) {
      store.delete(assoc.id);
    }
  });

  // 3. Add new associations
  const existingTagIds = new Set(existingAssocs.map(a => a.tagId));
  newTagIds.forEach(tagId => {
    if (!existingTagIds.has(tagId)) {
      store.add({ bookId: bookId, tagId: tagId });
    }
  });

  transaction.oncomplete = () => {
    closeTagEditor();
    if (document.querySelector('#tag-filter-options input[name="tag"]:checked')) {
      displayBooks();
    }
  };
}

function closeTagEditor() {
  elementStyle('tag-editor-overlay').display = 'none';
  tagEditorState = { bookId: null, currentTagIds: new Set(), allTags: [] };
}

// --- Tag Manager Logic ---
let tagManagerEditingId = null;

function showTagManagerError(message) {
  const errorEl = document.getElementById('tag-manager-error');
  if (!errorEl) return;
  errorEl.textContent = message;
  errorEl.style.display = 'block';
}

function clearTagManagerError() {
  const errorEl = document.getElementById('tag-manager-error');
  if (!errorEl) return;
  errorEl.textContent = '';
  errorEl.style.display = 'none';
}

async function openTagManager() {
  tagManagerEditingId = null;
  clearTagManagerError();
  const input = document.getElementById('tag-manager-new-input');
  if (input) input.value = '';

  const tagCount = await renderTagManagerList();
  elementStyle('tag-manager-overlay').display = 'flex';

  const isCoarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (input && tagCount === 0 && !isTouchDevice && !isCoarsePointer) {
    input.focus();
  }
}

function closeTagManager() {
  elementStyle('tag-manager-overlay').display = 'none';
  tagManagerEditingId = null;
  clearTagManagerError();
}

async function renderTagManagerList() {
  const listEl = document.getElementById('tag-manager-list');
  if (!listEl) return 0;

  const { allTags, allBookTags } = await new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_TAGS_NAME, STORE_BOOK_TAGS_NAME], 'readonly');
    let tagsResult = [];
    let bookTagsResult = [];
    transaction.objectStore(STORE_TAGS_NAME).getAll().onsuccess = (e) => {
      tagsResult = e.target.result;
    };
    transaction.objectStore(STORE_BOOK_TAGS_NAME).getAll().onsuccess = (e) => {
      bookTagsResult = e.target.result;
    };
    transaction.oncomplete = () => resolve({ allTags: tagsResult, allBookTags: bookTagsResult });
    transaction.onerror = (e) => reject(e.target.error);
  });

  allTags.sort((a, b) => a.name.localeCompare(b.name));

  const bookIdsByTagId = new Map();
  allBookTags.forEach(assoc => {
    if (!bookIdsByTagId.has(assoc.tagId)) {
      bookIdsByTagId.set(assoc.tagId, new Set());
    }
    bookIdsByTagId.get(assoc.tagId).add(assoc.bookId);
  });

  listEl.innerHTML = '';

  if (allTags.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tag-manager-empty';
    empty.textContent = 'No tags yet. Add one above.';
    listEl.appendChild(empty);
    return 0;
  }

  let focusRenameInput = null;

  allTags.forEach(tag => {
    const bookCount = bookIdsByTagId.has(tag.id) ? bookIdsByTagId.get(tag.id).size : 0;
    const item = document.createElement('div');
    item.className = 'tag-manager-item';
    item.dataset.tagId = tag.id;

    if (tagManagerEditingId === tag.id) {
      item.classList.add('is-editing');
      const renameInput = document.createElement('input');
      renameInput.type = 'text';
      renameInput.className = 'tag-manager-rename-input';
      renameInput.value = tag.name;
      renameInput.setAttribute('aria-label', `Rename tag ${tag.name}`);

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'tag-manager-save';
      saveBtn.textContent = '✓';
      saveBtn.title = 'Save rename';
      saveBtn.setAttribute('aria-label', 'Save rename');

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'tag-manager-cancel';
      cancelBtn.textContent = 'Cancel';

      const commitRename = async () => {
        const ok = await renameTag(tag.id, renameInput.value);
        if (!ok) {
          renameInput.focus();
          renameInput.select();
        }
      };

      const cancelRename = () => {
        tagManagerEditingId = null;
        clearTagManagerError();
        renderTagManagerList();
      };

      renameInput.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commitRename();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelRename();
        }
      });

      saveBtn.addEventListener('click', commitRename);
      cancelBtn.addEventListener('click', cancelRename);

      item.appendChild(renameInput);
      item.appendChild(saveBtn);
      item.appendChild(cancelBtn);
      focusRenameInput = renameInput;
    } else {
      const info = document.createElement('div');
      info.className = 'tag-manager-info';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'tag-manager-name';
      nameSpan.textContent = tag.name;

      const countSpan = document.createElement('span');
      countSpan.className = 'tag-manager-count';
      countSpan.textContent = bookCount === 1 ? '1 book' : `${bookCount} books`;

      info.appendChild(nameSpan);
      info.appendChild(countSpan);

      const rowActions = document.createElement('div');
      rowActions.className = 'tag-manager-row-actions';

      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'tag-manager-rename';
      renameBtn.textContent = '✎';
      renameBtn.title = 'Rename tag';
      renameBtn.setAttribute('aria-label', `Rename tag ${tag.name}`);
      renameBtn.addEventListener('click', () => {
        tagManagerEditingId = tag.id;
        clearTagManagerError();
        renderTagManagerList();
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'tag-manager-delete';
      deleteBtn.textContent = 'X';
      deleteBtn.title = 'Delete tag';
      deleteBtn.setAttribute('aria-label', `Delete tag ${tag.name}`);
      deleteBtn.addEventListener('click', () => {
        deleteTag(tag.id, tag.name, bookCount);
      });

      rowActions.appendChild(renameBtn);
      rowActions.appendChild(deleteBtn);

      item.appendChild(info);
      item.appendChild(rowActions);
    }

    listEl.appendChild(item);
  });

  if (focusRenameInput) {
    focusRenameInput.focus();
    focusRenameInput.select();
  }

  return allTags.length;
}

async function createTagFromManager() {
  const input = document.getElementById('tag-manager-new-input');
  if (!input) return;
  const tagName = normalizeTagName(input.value);
  if (!tagName) {
    input.focus();
    return;
  }

  try {
    const result = await createOrGetTag(tagName);
    if (!result) return;
    if (!result.created) {
      showTagManagerError(`Tag "${result.name}" already exists.`);
      input.focus();
      input.select();
      return;
    }
    input.value = '';
    clearTagManagerError();
    await populateTagFilter();
    await renderTagManagerList();
  } catch (err) {
    console.error('Failed to create tag:', err);
    showTagManagerError('Failed to create tag.');
  }
}

async function renameTag(tagId, rawNewName) {
  const newName = normalizeTagName(rawNewName);
  if (!newName) {
    showTagManagerError('Tag name cannot be empty.');
    return false;
  }

  try {
    const outcome = await new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_TAGS_NAME], 'readwrite');
      const store = transaction.objectStore(STORE_TAGS_NAME);
      const nameIndex = store.index('by_name');
      let result = { ok: false, error: 'Tag not found.' };

      const getReq = store.get(tagId);
      getReq.onsuccess = (e) => {
        const current = e.target.result;
        if (!current) return;
        if (current.name === newName) {
          result = { ok: true, unchanged: true };
          return;
        }
        const conflictReq = nameIndex.get(newName);
        conflictReq.onsuccess = (ce) => {
          const conflict = ce.target.result;
          if (conflict && conflict.id !== tagId) {
            result = { ok: false, error: `Tag "${newName}" already exists.` };
            return;
          }
          store.put({ id: tagId, name: newName });
          result = { ok: true, unchanged: false };
        };
      };

      transaction.oncomplete = () => resolve(result);
      transaction.onerror = (e) => reject(e.target.error);
    });

    if (!outcome.ok) {
      showTagManagerError(outcome.error);
      return false;
    }

    tagManagerEditingId = null;
    clearTagManagerError();
    if (!outcome.unchanged) {
      await populateTagFilter();
    }
    await renderTagManagerList();
    return true;
  } catch (err) {
    console.error('Failed to rename tag:', err);
    showTagManagerError('Failed to rename tag.');
    return false;
  }
}

async function deleteTag(tagId, tagName, bookCount) {
  if (bookCount > 0) {
    const bookWord = bookCount === 1 ? 'book' : 'books';
    if (!confirm(`Delete tag "${tagName}"? It will be removed from ${bookCount} ${bookWord}.`)) {
      return;
    }
  }

  const hadCheckedFilter = Boolean(
    document.querySelector('#tag-filter-options input[name="tag"]:checked')
  );

  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_TAGS_NAME, STORE_BOOK_TAGS_NAME], 'readwrite');
      transaction.objectStore(STORE_TAGS_NAME).delete(tagId);
      const tagIndex = transaction.objectStore(STORE_BOOK_TAGS_NAME).index('by_tagId');
      tagIndex.openCursor(IDBKeyRange.only(tagId)).onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      transaction.oncomplete = resolve;
      transaction.onerror = (e) => reject(e.target.error);
    });

    let wasFilteredByDeletedTag = false;
    const savedTagsJson = localStorage.getItem('ler-filter-tags');
    if (savedTagsJson) {
      try {
        const parsed = JSON.parse(savedTagsJson);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter(item => {
            if (item === UNTAGGED_TAG_FILTER) return true;
            if (parseInt(item, 10) === tagId) {
              wasFilteredByDeletedTag = true;
              return false;
            }
            return true;
          });
          if (wasFilteredByDeletedTag) {
            localStorage.setItem('ler-filter-tags', JSON.stringify(filtered));
          }
        }
      } catch (e) {
        console.warn('Could not update saved tag filters:', e);
      }
    }

    if (tagManagerEditingId === tagId) {
      tagManagerEditingId = null;
    }
    clearTagManagerError();
    await populateTagFilter();
    await renderTagManagerList();

    if (hadCheckedFilter || wasFilteredByDeletedTag) {
      displayBooks();
    }
  } catch (err) {
    console.error('Failed to delete tag:', err);
    showTagManagerError('Failed to delete tag.');
  }
}

async function downloadBook(bookId) {
  try {
    const book = await getFromDB(STORE_BOOKS_NAME, bookId);
    if (!book || !book.data) {
      console.error('Book data not found for ID:', bookId);
      alert('Could not find book data to download.');
      return;
    }

    const blob = new Blob([book.data], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = book.name;
    document.body.appendChild(a);
    a.click();

    // Cleanup
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);

  } catch (error) {
    console.error('Error downloading book:', error);
    alert('An error occurred while trying to download the book.');
  }
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildUpdatedComicInfoXml(existingXmlString, {
  defaultTitle,
  pageCount,
  direction,
  doublePages,
  bookmarks,
  imageFiles,
}) {
  const parser = new DOMParser();
  let xmlDoc = null;
  if (existingXmlString) {
    const parsed = parser.parseFromString(existingXmlString, 'text/xml');
    if (parsed.getElementsByTagName('parsererror').length === 0 && parsed.documentElement) {
      xmlDoc = parsed;
    }
  }
  if (!xmlDoc) {
    xmlDoc = parser.parseFromString(
      '<?xml version="1.0" encoding="utf-8"?><ComicInfo/>',
      'text/xml'
    );
  }
  const root = xmlDoc.documentElement;
  const ns = root.namespaceURI;
  const createEl = (name) => (ns ? xmlDoc.createElementNS(ns, name) : xmlDoc.createElement(name));

  const findDirectChild = (tagLower) =>
    Array.from(root.children).find(el => el.tagName.toLowerCase() === tagLower) || null;

  const setOrCreateTag = (tagName, value) => {
    let el = findDirectChild(tagName.toLowerCase());
    if (!el) {
      el = createEl(tagName);
      root.appendChild(el);
    }
    el.textContent = value;
  };

  const existingTitleEl = findDirectChild('title');
  if (!existingTitleEl || !existingTitleEl.textContent?.trim()) {
    setOrCreateTag('Title', defaultTitle);
  }
  setOrCreateTag('PageCount', String(pageCount));
  setOrCreateTag('Manga', direction === 'ltr' ? 'No' : 'YesAndRightToLeft');

  // Remove non-standard ReadingDirection so <Manga> is unambiguous
  const staleReadingDir = findDirectChild('readingdirection');
  if (staleReadingDir) {
    root.removeChild(staleReadingDir);
  }

  // Collect existing <Page> elements keyed by 0-based index to preserve other attributes
  const existingPageEls = new Map();
  const oldPagesEl = findDirectChild('pages');
  if (oldPagesEl) {
    const nameToIndex = new Map();
    const baseNameToIndex = new Map();
    imageFiles.forEach((file, index) => {
      nameToIndex.set(file.name, index);
      const base = file.name.split('/').pop();
      if (!baseNameToIndex.has(base)) baseNameToIndex.set(base, index);
    });
    for (const pageEl of Array.from(oldPagesEl.children)) {
      if (pageEl.tagName.toLowerCase() !== 'page') continue;
      const imageAttr = pageEl.getAttribute('Image')?.trim();
      if (!imageAttr) continue;
      let idx = -1;
      if (/^\d+$/.test(imageAttr)) {
        const parsed = parseInt(imageAttr, 10);
        if (parsed >= 0 && parsed < pageCount) idx = parsed;
      } else if (nameToIndex.has(imageAttr)) {
        idx = nameToIndex.get(imageAttr);
      } else if (baseNameToIndex.has(imageAttr)) {
        idx = baseNameToIndex.get(imageAttr);
      }
      if (idx >= 0 && !existingPageEls.has(idx)) {
        existingPageEls.set(idx, pageEl);
      }
    }
    root.removeChild(oldPagesEl);
  }

  const pageNodes = [];
  for (let i = 0; i < pageCount; i++) {
    const existing = existingPageEls.get(i);
    const pageEl = existing ? existing.cloneNode(false) : createEl('Page');
    pageEl.setAttribute('Image', String(i));

    if (doublePages.has(i)) {
      pageEl.setAttribute('DoublePage', 'true');
    } else {
      pageEl.removeAttribute('DoublePage');
    }

    if (bookmarks.has(i)) {
      pageEl.setAttribute('Bookmark', bookmarks.get(i));
    } else {
      pageEl.removeAttribute('Bookmark');
    }

    // Keep <Page> only if it carries metadata beyond the Image index
    const hasExtraAttr = Array.from(pageEl.attributes)
      .some(attr => attr.name !== 'Image');
    if (hasExtraAttr) {
      pageNodes.push(pageEl);
    }
  }

  if (pageNodes.length > 0) {
    const pagesEl = createEl('Pages');
    pagesEl.appendChild(xmlDoc.createTextNode('\n'));
    for (const pageEl of pageNodes) {
      pagesEl.appendChild(xmlDoc.createTextNode('    '));
      pagesEl.appendChild(pageEl);
      pagesEl.appendChild(xmlDoc.createTextNode('\n'));
    }
    pagesEl.appendChild(xmlDoc.createTextNode('  '));
    root.appendChild(pagesEl);
  }

  // Format direct children of <ComicInfo> cleanly with consistent indentation
  const directChildren = Array.from(root.children);
  while (root.firstChild) {
    root.removeChild(root.firstChild);
  }
  root.appendChild(xmlDoc.createTextNode('\n'));
  for (const child of directChildren) {
    root.appendChild(xmlDoc.createTextNode('  '));
    root.appendChild(child);
    root.appendChild(xmlDoc.createTextNode('\n'));
  }

  const serialized = new XMLSerializer().serializeToString(xmlDoc);
  return serialized.startsWith('<?xml')
    ? serialized
    : `<?xml version="1.0" encoding="utf-8"?>\n${serialized}`;
}

let isUpdatingComicInfo = false;

async function updateCbzComicInfoButtonVisibility() {
  const readerView = document.getElementById('reader-view');
  const btn = document.getElementById('update-comicinfo-btn');
  const token = ++cbzComicInfoCheckToken;

  if (currentBookType !== 'cbz' || !currentBookId || !bakedCbzComicInfoState) {
    if (readerView) readerView.classList.remove('has-cbz-comicinfo-changes');
    updateTrcGroupVisibility();
    return false;
  }

  const reasons = [];
  if (cbzTocBookmarkEntries.length > 0) {
    reasons.push(`${cbzTocBookmarkEntries.length} draft ToC`);
  }
  if (removedCbzTocPages.size > 0) {
    reasons.push(`${removedCbzTocPages.size} removed ToC`);
  }

  const bakedDir = bakedCbzComicInfoState.direction || 'rtl';
  if (currentBookDirection !== bakedDir) {
    reasons.push('reading direction');
  }

  const curAlign = normalizeSoloPageAlignments(soloPageAlignments, comicBookPages.length);
  const bakedAlign = bakedCbzComicInfoState.soloPageAlignments;
  const curAlignKeys = Object.keys(curAlign);
  const bakedAlignKeys = Object.keys(bakedAlign);
  let spreadChanged = curAlignKeys.length !== bakedAlignKeys.length ||
    curAlignKeys.some(k => curAlign[k] !== bakedAlign[k]);

  if (!spreadChanged) {
    const currentSoloSet = new Set(
      soloPageExceptions.filter(n => Number.isInteger(n) && n >= 0 && n < comicBookPages.length)
    );
    const bakedSoloSet = bakedCbzComicInfoState.soloPages;
    for (const p of currentSoloSet) {
      if (!bakedSoloSet.has(p)) {
        spreadChanged = true;
        break;
      }
    }
    if (!spreadChanged) {
      const removedFromBaked = Array.from(bakedSoloSet).filter(p => !currentSoloSet.has(p));
      for (const p of removedFromBaked) {
        if (p < 0 || p >= comicBookPages.length) continue;
        try {
          const dims = await getImageDimensions(comicBookPages[p]);
          if (token !== cbzComicInfoCheckToken) return false;
          if (!isWideComicImage(dims)) {
            spreadChanged = true;
            break;
          }
        } catch (_) {
          // Ignore unreadable page image
        }
      }
    }
  }
  if (token !== cbzComicInfoCheckToken) return false;

  if (spreadChanged) {
    reasons.push('spread layout');
  }

  const hasChanges = reasons.length > 0;
  if (readerView) {
    readerView.classList.toggle('has-cbz-comicinfo-changes', hasChanges);
  }
  if (btn) {
    const label = hasChanges
      ? `Update ComicInfo.xml (${reasons.join(', ')})`
      : 'Update ComicInfo.xml';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }
  updateTrcGroupVisibility();
  return hasChanges;
}

async function syncOpenCbzAfterComicInfoUpdate(bookId, mergedBookmarks, { direction, doublePages, soloAlignments }) {
  if (currentBookType !== 'cbz' || currentBookId !== bookId) return;
  comicInfoTocEntries = Array.from(mergedBookmarks.entries())
    .filter(([idx, label]) => idx >= 0 && idx < comicBookPages.length && Boolean(label))
    .sort((a, b) => a[0] - b[0])
    .map(([pageIndex, label]) => ({ pageIndex, label }));
  removedCbzTocPages.clear();
  isEditingCbzToc = false;
  soloPageExceptions = Array.from(doublePages).sort((a, b) => a - b);
  soloPageAlignments = { ...soloAlignments };
  bakedCbzComicInfoState = {
    direction,
    soloPages: new Set(doublePages),
    soloPageAlignments: { ...soloAlignments },
  };
  await refreshCbzTocState();
  await updateProgressBookmarkMarkers();
  await updatePageBookmarkIndicators();
  await refreshBookmarksOverlayIfOpen();
}

async function updateComicInfo(bookId) {
  if (isUpdatingComicInfo) return;
  isUpdatingComicInfo = true;
  const readerBtn = document.getElementById('update-comicinfo-btn');
  if (readerBtn) readerBtn.disabled = true;

  const existingToast = document.getElementById('toast-notification');
  if (existingToast) existingToast.remove();
  const notification = document.createElement('div');
  notification.id = 'toast-notification';
  notification.textContent = 'Updating ComicInfo.xml...';
  document.body.appendChild(notification);

  try {
    const [book, metadata, bookBookmarks] = await Promise.all([
      getFromDB(STORE_BOOKS_NAME, bookId),
      getFromDB(STORE_METADATA_NAME, bookId),
      getBookmarksForBook(bookId),
    ]);
    if (!book || !book.data) {
      throw new Error('Book data not found.');
    }

    const meta = metadata || { bookId, name: book.name, type: book.type || 'cbz', state: 'unread', progress: 0 };
    const oldHash = meta.contentHash || await calculateSha256Hash(book.data);

    const zip = await JSZip.loadAsync(book.data);
    const imageFiles = Object.values(zip.files).filter(file =>
      !file.dir && /\.(jpe?g|png|gif|webp)$/i.test(file.name)
    ).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    if (imageFiles.length === 0) {
      throw new Error('No images found in the CBZ file.');
    }

    const [comicInfo, lerMeta] = await Promise.all([
      parseComicInfo(zip, imageFiles),
      parseLerCbzMetadata(zip),
    ]);

    const effectiveDirection = (meta.direction === 'ltr' || meta.direction === 'rtl')
      ? meta.direction
      : (comicInfo.direction || 'rtl');

    const effectiveSoloPages = new Set(
      Array.isArray(meta.soloPageExceptions)
        ? meta.soloPageExceptions
        : comicInfo.soloPages
    );

    const widePages = new Set();
    const doublePages = new Set();
    for (let i = 0; i < imageFiles.length; i++) {
      const dims = await getImageDimensions(imageFiles[i]);
      const isWide = isWideComicImage(dims);
      if (isWide) widePages.add(i);
      if (isWide || effectiveSoloPages.has(i)) {
        doublePages.add(i);
      }
    }

    const rawAlignments = (meta.soloPageAlignments && typeof meta.soloPageAlignments === 'object')
      ? meta.soloPageAlignments
      : lerMeta.soloPageAlignments;
    const effectiveSoloAlignments = normalizeSoloPageAlignments(rawAlignments, imageFiles.length);
    for (const key of Object.keys(effectiveSoloAlignments)) {
      if (widePages.has(parseInt(key, 10))) {
        delete effectiveSoloAlignments[key];
      }
    }

    // Merge ComicInfo.xml bookmarks (minus removedTocPages) with isToc user bookmarks
    const removedPages = Array.isArray(meta.removedTocPages) ? meta.removedTocPages : [];
    const mergedBookmarks = buildEffectiveCbzTocMap(
      comicInfo.bookmarks,
      bookBookmarks,
      removedPages,
      imageFiles.length
    );
    const tocBookmarkIdsToGraduate = (bookBookmarks || [])
      .filter(b => {
        if (!b.isToc) return false;
        const pageIdx = parseInt(b.cfi, 10);
        return !Number.isNaN(pageIdx) && pageIdx >= 0 && pageIdx < imageFiles.length;
      })
      .map(b => b.id);
    const hadRemovedTocPages = removedPages.length > 0;

    const comicInfoEntry = Object.values(zip.files)
      .find(file => !file.dir && /(?:^|\/)comicinfo\.xml$/i.test(file.name));
    const comicInfoPath = comicInfoEntry ? comicInfoEntry.name : 'ComicInfo.xml';
    const existingComicInfoXml = comicInfoEntry ? await comicInfoEntry.async('string') : null;

    const newComicInfoXml = buildUpdatedComicInfoXml(existingComicInfoXml, {
      defaultTitle: book.name.replace(/\.cbz$/i, ''),
      pageCount: imageFiles.length,
      direction: effectiveDirection,
      doublePages,
      bookmarks: mergedBookmarks,
      imageFiles,
    });

    const embeddedHashes = mergeCompatibleHashes(
      null,
      meta.compatibleHashes,
      lerMeta.compatibleHashes,
      [oldHash]
    );
    const lerMetaEntry = Object.values(zip.files)
      .find(file => !file.dir && file.name.toLowerCase() === LER_CBZ_METADATA_FILENAME) ||
      Object.values(zip.files)
        .find(file => !file.dir && /(?:^|\/)ler-metadata\.json$/i.test(file.name));
    const lerMetaPath = lerMetaEntry ? lerMetaEntry.name : LER_CBZ_METADATA_FILENAME;
    const existingLerMetaStr = lerMetaEntry ? await lerMetaEntry.async('string') : null;

    // Skip rewriting if ComicInfo.xml is unchanged and ler-metadata.json already matches
    const currentNonSelfCompat = mergeCompatibleHashes(oldHash, meta.compatibleHashes);
    const existingLerCompat = lerMeta.compatibleHashes;
    const existingLerAlign = normalizeSoloPageAlignments(lerMeta.soloPageAlignments, imageFiles.length);
    const alignKeysA = Object.keys(effectiveSoloAlignments);
    const alignKeysB = Object.keys(existingLerAlign);
    const alignmentsMatch = alignKeysA.length === alignKeysB.length &&
      alignKeysA.every(k => effectiveSoloAlignments[k] === existingLerAlign[k]);
    const lerMetaAlreadyCovers = lerMetaEntry &&
      currentNonSelfCompat.every(h => existingLerCompat.includes(h)) &&
      alignmentsMatch;
    if (existingComicInfoXml === newComicInfoXml && lerMetaAlreadyCovers) {
      if (tocBookmarkIdsToGraduate.length > 0 || hadRemovedTocPages) {
        const cleanupTx = db.transaction([STORE_METADATA_NAME, STORE_BOOKMARKS_NAME], 'readwrite');
        if (hadRemovedTocPages) {
          delete meta.removedTocPages;
          cleanupTx.objectStore(STORE_METADATA_NAME).put(meta);
        }
        const bmStore = cleanupTx.objectStore(STORE_BOOKMARKS_NAME);
        tocBookmarkIdsToGraduate.forEach(id => bmStore.delete(id));
        await new Promise((resolve, reject) => {
          cleanupTx.oncomplete = resolve;
          cleanupTx.onerror = (event) => reject(event.target.error);
        });
        await syncOpenCbzAfterComicInfoUpdate(bookId, mergedBookmarks, {
          direction: effectiveDirection,
          doublePages,
          soloAlignments: effectiveSoloAlignments,
        });
        notification.textContent = 'ComicInfo.xml is already up to date (cleared pending ToC edits).';
      } else {
        await syncOpenCbzAfterComicInfoUpdate(bookId, mergedBookmarks, {
          direction: effectiveDirection,
          doublePages,
          soloAlignments: effectiveSoloAlignments,
        });
        notification.textContent = 'ComicInfo.xml is already up to date.';
      }
      return;
    }

    const lerMetaPayload = {
      version: 1,
      compatibleHashes: embeddedHashes,
    };
    if (Object.keys(effectiveSoloAlignments).length > 0) {
      lerMetaPayload.soloPageAlignments = effectiveSoloAlignments;
    }
    const newLerMetaStr = JSON.stringify(lerMetaPayload, null, 2) + '\n';

    zip.file(comicInfoPath, newComicInfoXml, { compression: 'DEFLATE' });
    if (existingLerMetaStr !== newLerMetaStr) {
      zip.file(lerMetaPath, newLerMetaStr, { compression: 'DEFLATE' });
    }

    const newArrayBuffer = await zip.generateAsync({ type: 'arraybuffer' });
    const newHash = await calculateSha256Hash(newArrayBuffer);
    const newCompatibleHashes = mergeCompatibleHashes(
      newHash,
      meta.compatibleHashes,
      embeddedHashes
    );

    const tx = db.transaction([STORE_BOOKS_NAME, STORE_METADATA_NAME, STORE_BOOKMARKS_NAME], 'readwrite');
    const booksStore = tx.objectStore(STORE_BOOKS_NAME);
    const metadataStore = tx.objectStore(STORE_METADATA_NAME);
    const bookmarksStore = tx.objectStore(STORE_BOOKMARKS_NAME);
    book.data = newArrayBuffer;
    booksStore.put(book);

    meta.contentHash = newHash;
    if (newCompatibleHashes.length > 0) {
      meta.compatibleHashes = newCompatibleHashes;
    }
    if (Array.isArray(meta.soloPageExceptions)) {
      meta.soloPageExceptions = Array.from(doublePages).sort((a, b) => a - b);
    }
    if (meta.soloPageAlignments && typeof meta.soloPageAlignments === 'object') {
      if (Object.keys(effectiveSoloAlignments).length > 0) {
        meta.soloPageAlignments = { ...effectiveSoloAlignments };
      } else {
        delete meta.soloPageAlignments;
      }
    }
    delete meta.removedTocPages;
    metadataStore.put(meta);
    tocBookmarkIdsToGraduate.forEach(id => bookmarksStore.delete(id));

    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = (event) => reject(event.target.error);
    });

    await syncOpenCbzAfterComicInfoUpdate(bookId, mergedBookmarks, {
      direction: effectiveDirection,
      doublePages,
      soloAlignments: effectiveSoloAlignments,
    });
    notification.textContent = 'ComicInfo.xml updated.';
  } catch (error) {
    console.error('Error updating ComicInfo.xml:', error);
    alert(`An error occurred while updating ComicInfo.xml: ${error.message}`);
  } finally {
    isUpdatingComicInfo = false;
    if (readerBtn) readerBtn.disabled = false;
    setTimeout(() => {
      if (document.body.contains(notification)) {
        document.body.removeChild(notification);
      }
    }, 3000);
  }
}

async function exportAsEpub(bookId) {
  const notification = document.createElement('div');
  notification.id = 'toast-notification';
  notification.textContent = 'Starting EPub export. This may take a moment...';
  document.body.appendChild(notification);

  try {
    // 1. Get Book Data, Metadata, and Bookmarks
    const [book, metadata, bookBookmarks] = await Promise.all([
      getFromDB(STORE_BOOKS_NAME, bookId),
      getFromDB(STORE_METADATA_NAME, bookId),
      getBookmarksForBook(bookId),
    ]);
    if (!book || !book.data) {
      throw new Error('Book data not found.');
    }
    const meta = metadata || {};
    const fileBaseName = book.name.replace(/\.cbz$/i, '');

    // 2. Read CBZ, ComicInfo.xml, and User Settings
    const zip = await JSZip.loadAsync(book.data);
    const imageFiles = Object.values(zip.files).filter(file =>
      !file.dir && /\.(jpe?g|png|gif|webp)$/i.test(file.name)
    ).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    if (imageFiles.length === 0) {
      throw new Error("No images found in the CBZ file.");
    }

    const [comicInfo, lerMeta] = await Promise.all([
      parseComicInfo(zip, imageFiles),
      parseLerCbzMetadata(zip),
    ]);
    const bookTitle = comicInfo.title || fileBaseName;
    const creator = comicInfo.writer || 'LER Export';
    const language = comicInfo.language || 'en';
    const pageDirection = (meta.direction === 'ltr' || meta.direction === 'rtl')
      ? meta.direction
      : (comicInfo.direction || 'rtl');
    const soloExceptions = new Set(
      Array.isArray(meta.soloPageExceptions)
        ? meta.soloPageExceptions
        : comicInfo.soloPages
    );
    const rawAlignments = (meta.soloPageAlignments && typeof meta.soloPageAlignments === 'object')
      ? meta.soloPageAlignments
      : lerMeta.soloPageAlignments;
    const soloAlignments = normalizeSoloPageAlignments(rawAlignments, imageFiles.length);

    const escapedTitle = escapeXml(bookTitle);
    const escapedCreator = escapeXml(creator);
    const escapedLang = escapeXml(language);

    // Measure every page up front so lookahead spread pairing sees wide scans
    const pageDims = [];
    for (let i = 0; i < imageFiles.length; i++) {
      pageDims.push(await getImageDimensions(imageFiles[i]));
    }
    const firstDims = pageDims[0] || { width: 1000, height: 1400 };
    const defaultWidth = firstDims.width || 1000;
    const defaultHeight = firstDims.height || 1400;

    // Assign EPUB 3 FXL spread properties matching LER's CBZ spread rules
    const side1 = pageDirection === 'ltr' ? 'left' : 'right';
    const side2 = pageDirection === 'ltr' ? 'right' : 'left';
    const isWideOrDouble = (idx) => isWideComicImage(pageDims[idx]) ||
      (comicInfo.soloPages.has(idx) && soloExceptions.has(idx));
    const isSolo = (idx) => idx === 0 || soloExceptions.has(idx) || isWideOrDouble(idx);
    const spreadProps = new Array(imageFiles.length);
    const getSoloSpreadProp = (idx) => {
      const align = soloAlignments[idx];
      if (align === 'earlier') return side1;
      if (align === 'latter') return side2;
      return 'center';
    };
    for (let i = 0; i < imageFiles.length; ) {
      if (isWideOrDouble(i)) {
        spreadProps[i] = 'center';
        i += 1;
      } else if (isSolo(i) || i + 1 >= imageFiles.length || isSolo(i + 1)) {
        spreadProps[i] = getSoloSpreadProp(i);
        i += 1;
      } else {
        spreadProps[i] = side1;
        spreadProps[i + 1] = side2;
        i += 2;
      }
    }

    // 3. Generate EPUB Structure
    const epubZip = new JSZip();

    // a. mimetype file (must be first and uncompressed)
    epubZip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

    // b. META-INF/container.xml
    const containerXml = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;
    epubZip.file('META-INF/container.xml', containerXml, { compression: 'DEFLATE' });

    // c. OEBPS/Text/style.css
    const styleCss = `html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: transparent;
}
img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}`;
    epubZip.file('OEBPS/Text/style.css', styleCss, { compression: 'DEFLATE' });

    const imageItems = [];
    const xhtmlItems = [];
    const spineItems = [];

    // d. Process images and create per-page XHTML files
    for (let i = 0; i < imageFiles.length; i++) {
      const imageFile = imageFiles[i];
      const pageNum = i + 1;
      const imageExt = imageFile.name.split('.').pop().toLowerCase();
      const imageMime = `image/${imageExt === 'jpg' ? 'jpeg' : imageExt}`;
      const imagePath = `OEBPS/Images/page_${pageNum}.${imageExt}`;
      const xhtmlPath = `OEBPS/Text/page_${pageNum}.xhtml`;

      const dims = pageDims[i] || {};
      const pageWidth = dims.width || defaultWidth;
      const pageHeight = dims.height || defaultHeight;

      // Add items for manifest (mark first image as EPUB 3 cover-image)
      const coverAttr = i === 0 ? ' properties="cover-image"' : '';
      imageItems.push(`<item id="img_${pageNum}" ` +
                      `href="Images/page_${pageNum}.${imageExt}" ` +
                      `media-type="${imageMime}"${coverAttr}/>`);
      xhtmlItems.push(`<item id="page_${pageNum}" ` +
                      `href="Text/page_${pageNum}.xhtml" ` +
                      `media-type="application/xhtml+xml"/>`);

      // Add item for spine
      spineItems.push(
        `<itemref idref="page_${pageNum}" properties="rendition:page-spread-${spreadProps[i]}" />`
      );

      // Add image file uncompressed (images are already compressed)
      const imageBlob = await imageFile.async('blob');
      epubZip.file(imagePath, imageBlob, { compression: 'STORE' });

      // Create and add XHTML file with per-page viewport
      const xhtmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"
      xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapedLang}">
<head>
  <title>Page ${pageNum}</title>
  <link href="style.css" type="text/css" rel="stylesheet"/>
  <meta name="viewport" content="width=${pageWidth}, height=${pageHeight}"/>
</head>
<body>
  <img src="../Images/page_${pageNum}.${imageExt}" alt="Page ${pageNum}"/>
</body>
</html>`;
      epubZip.file(xhtmlPath, xhtmlContent, { compression: 'DEFLATE' });
    }

    // Build ToC entries from ComicInfo.xml (minus removedTocPages) and isToc user bookmarks
    const tocMap = buildEffectiveCbzTocMap(
      comicInfo.bookmarks,
      bookBookmarks,
      meta.removedTocPages,
      imageFiles.length
    );

    const tocListItems = [];
    if (tocMap.size > 0) {
      if (!tocMap.has(0)) {
        tocMap.set(0, 'Cover');
      }
      const sortedEntries = Array.from(tocMap.entries()).sort((a, b) => a[0] - b[0]);
      for (const [pageIdx, label] of sortedEntries) {
        tocListItems.push(
          `<li><a href="Text/page_${pageIdx + 1}.xhtml">${escapeXml(label)}</a></li>`
        );
      }
    } else {
      for (let i = 0; i < imageFiles.length; i++) {
        tocListItems.push(`<li><a href="Text/page_${i + 1}.xhtml">Page ${i + 1}</a></li>`);
      }
    }

    const now_iso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

    // e. OEBPS/content.opf
    const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book-id"
         version="3.0" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"
            xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>${escapedTitle}</dc:title>
    <dc:creator>${escapedCreator}</dc:creator>
    <dc:language>${escapedLang}</dc:language>
    <dc:identifier id="book-id">urn:uuid:${crypto.randomUUID()}</dc:identifier>
    <meta property="dcterms:modified">${now_iso}</meta>
    <meta property="rendition:layout">pre-paginated</meta>
    <meta property="rendition:orientation">auto</meta>
    <meta property="rendition:spread">auto</meta>
    <meta name="cover" content="img_1" />
    <opf:meta name="fixed-layout" content="true"/>
    <opf:meta name="original-resolution" content="${defaultWidth}x${defaultHeight}"/>
  </metadata>
  <manifest>
    <item id="toc" href="toc.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="Text/style.css" media-type="text/css"/>
    ${xhtmlItems.join('\n    ')}
    ${imageItems.join('\n    ')}
  </manifest>
  <spine page-progression-direction="${pageDirection}">
    ${spineItems.join('\n    ')}
  </spine>
</package>`;
    epubZip.file('OEBPS/content.opf', contentOpf, { compression: 'DEFLATE' });

    // f. OEBPS/toc.xhtml
    const tocXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head>
    <title>${escapedTitle}</title>
  </head>
  <body>
    <nav epub:type="toc" id="toc">
      <h2>${escapedTitle}</h2>
      <ol>
        ${tocListItems.join('\n        ')}
      </ol>
    </nav>
  </body>
</html>`;
    epubZip.file('OEBPS/toc.xhtml', tocXhtml, { compression: 'DEFLATE' });

    // 4. Create EPUB ZIP and Trigger Download
    const blob = await epubZip.generateAsync({
      type: 'blob',
      mimeType: 'application/epub+zip'
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileBaseName + ".epub";
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);

  } catch (error) {
    console.error('Error exporting as EPub:', error);
    alert(`An error occurred during export: ${error.message}`);
  } finally {
    document.body.removeChild(notification);
  }
}

const IMPORT_VALIDATION_MAP = new Map([
  ['lastLocation', (value, localMeta) => {
    if (localMeta.type === 'cbz') {
      const pageNum = parseInt(value, 10);
      return !isNaN(pageNum) && pageNum >= 0;
    }
    if (localMeta.type === 'epub') {
      return typeof value === 'string' && value.length > 0;
    }
    return false; // Unknown type
  }],
  ['progress', (value) => typeof value === 'number' && value >= 0 && value <= 1],
  ['state', (value) => ['unread', 'reading', 'finished'].includes(value)],
  ['lastReadTimestamp', (value) => Number.isInteger(value) && value > 0],
  ['fontSize', (value) => typeof value === 'number' && value > 0],
  ['lineHeight', (value) => typeof value === 'number' && value > 0],
  ['font', (value) => ['serif', 'sans-serif'].includes(value)],
  ['direction', (value) => ['ltr', 'rtl'].includes(value)],
  ['writingMode', (value) => ['horizontal-tb', 'vertical-rl'].includes(value)],
  ['resetTextFlow', (value) => typeof value === 'boolean'],
  ['soloPageExceptions', (value) => Array.isArray(value) && value.every(item => typeof item === 'number')],
  ['soloPageAlignments', (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([k, v]) => /^\d+$/.test(k) && (v === 'earlier' || v === 'latter'))]
]);

async function importProgress(event) {
  const file = event.target.files[0];
  if (!file) {
    return;
  }

  const notification = document.createElement('div');
  notification.id = 'toast-notification';
  notification.textContent = 'Importing progress file...';
  document.body.appendChild(notification);

  try {
    const text = await file.text();
    const importedData = JSON.parse(text);

    if (!importedData || typeof importedData.books !== 'object') {
      throw new Error('Invalid progress file format.');
    }

    // Step 1: Create a map of local book hashes to their metadata
    const metaTransaction = db.transaction([STORE_METADATA_NAME], 'readonly');
    const metadataStore = metaTransaction.objectStore(STORE_METADATA_NAME);
    const allMetadata = await new Promise((resolve, reject) => {
      const request = metadataStore.getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    const localHashMap = new Map();
    // Register compatibleHashes first so primary contentHash always takes precedence
    for (const meta of allMetadata) {
      if (Array.isArray(meta.compatibleHashes)) {
        for (const h of meta.compatibleHashes) {
          if (isValidContentHash(h) && !localHashMap.has(h)) {
            localHashMap.set(h, meta);
          }
        }
      }
    }
    for (const meta of allMetadata) {
      if (meta.contentHash) {
        localHashMap.set(meta.contentHash, meta);
      }
    }

    // Step 2: Iterate through imported books and update if newer
    let updatedCount = 0;
    let notFoundCount = 0;
    const importedHashes = Object.keys(importedData.books);

    const updateTransaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
    const updateStore = updateTransaction.objectStore(STORE_METADATA_NAME);

    for (const hash of importedHashes) {
      const importedMeta = importedData.books[hash];
      const candidateHashes = getAllBookHashes(importedMeta, hash);
      let localMeta = localHashMap.get(hash);
      if (!localMeta) {
        for (const candidate of candidateHashes) {
          if (localHashMap.has(candidate)) {
            localMeta = localHashMap.get(candidate);
            break;
          }
        }
      }

      if (localMeta && importedMeta) {
        const localTimestamp = localMeta.lastReadTimestamp || 0;
        const importedTimestamp = importedMeta.lastReadTimestamp || 0;

        const prevCompat = Array.isArray(localMeta.compatibleHashes) ? localMeta.compatibleHashes : [];
        const mergedCompat = mergeCompatibleHashes(localMeta.contentHash, prevCompat, candidateHashes);
        const compatChanged = mergedCompat.length !== prevCompat.length ||
          mergedCompat.some((h, idx) => h !== prevCompat[idx]);

        let hasValidChanges = false;
        if (importedTimestamp > localTimestamp) {
          for (const [key, validator] of IMPORT_VALIDATION_MAP.entries()) {
            if (Object.prototype.hasOwnProperty.call(importedMeta, key)) {
              const value = importedMeta[key];
              if (validator(value, localMeta)) {
                localMeta[key] = value;
                hasValidChanges = true;
              } else {
                console.warn(`Invalid value for '${key}' in imported book ${hash}:`, value);
              }
            }
          }
        }

        if (compatChanged) {
          localMeta.compatibleHashes = mergedCompat;
          for (const h of mergedCompat) {
            if (!localHashMap.has(h)) localHashMap.set(h, localMeta);
          }
        }

        if (hasValidChanges || compatChanged) {
          updateStore.put(localMeta);
          if (hasValidChanges) {
            updatedCount++;
          }
        }
      } else {
        notFoundCount++;
      }
    }

    await new Promise(resolve => updateTransaction.oncomplete = resolve);

    // Step 3: Show summary and refresh
    let summary = `${updatedCount} book(s) updated.`;
    if (notFoundCount > 0) {
      summary += ` ${notFoundCount} book(s) not found in library.`;
    }
    notification.textContent = summary;

    displayBooks(); // Refresh the library view

  } catch (error) {
    console.error('Error importing progress:', error);
    notification.textContent = 'Error during import.';
  } finally {
    // Reset file input so the same file can be selected again
    event.target.value = null;
    setTimeout(() => {
      if (document.body.contains(notification)) {
        document.body.removeChild(notification);
      }
    }, 4000);
  }
}

async function exportProgress() {
  const notification = document.createElement('div');
  notification.id = 'toast-notification';
  notification.textContent = 'Generating progress file...';
  document.body.appendChild(notification);

  try {
    // Step 1: Fetch all metadata first (it's small and contains name/type/contentHash)
    const metaTransaction = db.transaction([STORE_METADATA_NAME], 'readonly');
    const metadataStore = metaTransaction.objectStore(STORE_METADATA_NAME);
    const allMetadata = await new Promise((resolve, reject) => {
      const request = metadataStore.getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    const exportData = {
      version: 1,
      exportedAt: new Date().toISOString(),
      books: {}
    };

    // Step 2: Process metadata, performing on-demand hashing if necessary
    for (const meta of allMetadata) {
      let contentHash = meta.contentHash;

      // If hash is missing (background migration hasn't reached it yet), calculate it synchronously
      if (!contentHash) {
        console.warn(`Hash missing for book ID ${meta.bookId}, calculating now for export.`);
        const bookTransaction = db.transaction([STORE_BOOKS_NAME], 'readonly');
        const booksStore = bookTransaction.objectStore(STORE_BOOKS_NAME);
        const book = await new Promise((resolve, reject) => {
          const request = booksStore.get(meta.bookId);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });

        if (book && book.data) {
          contentHash = await calculateSha256Hash(book.data);
          // Update metadata with the new hash, name, and type
          const updateTransaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
          const updateStore = updateTransaction.objectStore(STORE_METADATA_NAME);
          meta.contentHash = contentHash;
          meta.name = book.name; // Ensure name is also in metadata
          meta.type = book.type; // Ensure type is also in metadata
          updateStore.put(meta);
          await new Promise(res => updateTransaction.oncomplete = res);
        } else {
          console.error(`Book data not found for ID ${meta.bookId}, cannot hash for export.`);
          continue; // Skip this book if data is missing
        }
      }

      // Add all relevant metadata to the export object
      const bookExport = {
        ...meta // Copy all fields from metadata
      };
      delete bookExport.bookId; // Remove the internal bookId

      exportData.books[contentHash] = bookExport;
    }

    // Step 3: Finalize and download the file
    const jsonString = JSON.stringify(exportData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'ler_progress.json';
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);

    notification.textContent = 'Progress file exported successfully!';
  } catch (error) {
    console.error('Error exporting progress:', error);
    notification.textContent = 'Error during export.';
  } finally {
    setTimeout(() => {
      if (document.body.contains(notification)) {
        document.body.removeChild(notification);
      }
    }, 3000);
  }
}

function updateBookState(bookId, state, shouldRefresh = true) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_METADATA_NAME);

    const request = store.get(bookId);

    request.onerror = event => reject(event.target.error);

    request.onsuccess = () => {
      const data = request.result;
      if (data) {
        data.state = state;
        if (state === 'unread') {
          data.progress = 0;
          delete data.lastLocation;
        } else if (state === 'finished') {
          data.progress = 1;
        }
        store.put(data);
      }
    };

    transaction.oncomplete = () => {
      if (shouldRefresh) {
        displayBooks();
      }
      resolve();
    };

    transaction.onerror = event => reject(event.target.error);
  });
}



function revokeActiveCoverUrls() {
  activeCoverObjectUrls.forEach(url => URL.revokeObjectURL(url));
  activeCoverObjectUrls = [];
}

function renderCoverIntoElement(coverElement, coverBlob) {
  if (!coverElement || !coverElement.isConnected) return;
  if (coverElement.querySelector('img, .no-cover-placeholder')) return;

  if (coverBlob instanceof Blob) {
    const imageUrl = URL.createObjectURL(coverBlob);
    activeCoverObjectUrls.push(imageUrl);
    const img = document.createElement('img');
    img.src = imageUrl;
    coverElement.appendChild(img);
  } else {
    const placeholder = document.createElement('span');
    placeholder.className = 'no-cover-placeholder';
    placeholder.textContent = 'No cover';
    coverElement.appendChild(placeholder);
  }
}

async function extractCoverBlobFromBook(book) {
  if (!book) return null;
  if (book.coverImage instanceof Blob) {
    return book.coverImage;
  }
  if (!book.data) return null;

  if (book.type === 'cbz') {
    const zip = await JSZip.loadAsync(book.data);
    const imageFiles = Object.values(zip.files).filter(file =>
      !file.dir && /\.(jpe?g|png|gif|webp)$/i.test(file.name)
    ).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (imageFiles.length > 0) {
      const blob = await imageFiles[0].async('blob');
      return await resizeImageBlob(blob);
    }
    return null;
  }

  return await extractEpubCoverBlob(book.data, book.name);
}

async function loadCoverForTile(bookId, coverElement) {
  try {
    const coverRecord = await getFromDB(STORE_COVERS_NAME, bookId);
    if (coverRecord !== undefined) {
      renderCoverIntoElement(coverElement, coverRecord.coverImage);
      return;
    }

    // One-time backfill for pre-v6 books not yet stored in STORE_COVERS_NAME
    const book = await getFromDB(STORE_BOOKS_NAME, bookId);
    if (!book) {
      renderCoverIntoElement(coverElement, null);
      return;
    }

    const coverBlob = await extractCoverBlobFromBook(book);
    try {
      const writeTx = db.transaction([STORE_COVERS_NAME], 'readwrite');
      writeTx.objectStore(STORE_COVERS_NAME).put({ bookId, coverImage: coverBlob });
    } catch (e) {
      console.warn(`Could not cache cover for book ${bookId}:`, e);
    }
    renderCoverIntoElement(coverElement, coverBlob);
  } catch (e) {
    console.error(`Error loading cover for book ${bookId}:`, e);
    renderCoverIntoElement(coverElement, null);
  }
}

function displayBooks(append = false) {
  return new Promise((resolve, reject) => {
    const taskId = append ? currentDisplayBooksTaskId : ++currentDisplayBooksTaskId;
    const bookGrid = document.getElementById('book-grid');
    const trigger = document.getElementById('infinite-scroll-trigger');

    if (!append) {
      currentBookOffset = 0;
      coverObserver.disconnect();
      revokeActiveCoverUrls();
      // Clear all children except the trigger
      const children = Array.from(bookGrid.children);
      children.forEach(child => {
        if (child !== trigger) {
          bookGrid.removeChild(child);
        }
      });
    }
    isLoadingBooks = true;

    const metadataTransaction = db.transaction([STORE_METADATA_NAME], 'readonly');
    const metadataStore = metadataTransaction.objectStore(STORE_METADATA_NAME);
    const metadataRequest = metadataStore.getAll();

    metadataRequest.onsuccess = async () => {
      if (taskId !== currentDisplayBooksTaskId) {
        resolve();
        return;
      }
      const allMetadata = metadataRequest.result || [];

      // --- State Filtering ---
      const filterStateCheckboxes =
            document.querySelectorAll('#state-filter-options input[name="state"]');
      const activeStateFilters = [...filterStateCheckboxes]
            .filter(cb => cb.checked).map(cb => cb.value);

      // --- Tag Filtering ---
      const checkedTagCheckboxes = [
        ...document.querySelectorAll('#tag-filter-options input[name="tag"]:checked')
      ];
      const includeUntagged = checkedTagCheckboxes.some(
        cb => cb.value === UNTAGGED_TAG_FILTER
      );
      const activeTagIds = checkedTagCheckboxes
        .filter(cb => cb.value !== UNTAGGED_TAG_FILTER)
        .map(cb => parseInt(cb.value, 10))
        .filter(id => !Number.isNaN(id));

      const hasTagFilter = includeUntagged || activeTagIds.length > 0;
      let booksMatchingTags = null;
      let taggedBookIds = null;

      if (hasTagFilter) {
        const bookTagsTx = db.transaction([STORE_BOOK_TAGS_NAME], 'readonly');
        const bookTagsStore = bookTagsTx.objectStore(STORE_BOOK_TAGS_NAME);

        if (includeUntagged) {
          const allBookTags = await new Promise(resolve => bookTagsStore
                                                .getAll().onsuccess =
                                                e => resolve(e.target.result));
          taggedBookIds = new Set();
          const activeTagIdSet = new Set(activeTagIds);
          if (activeTagIdSet.size > 0) {
            booksMatchingTags = new Set();
          }
          allBookTags.forEach(bookTag => {
            taggedBookIds.add(bookTag.bookId);
            if (booksMatchingTags && activeTagIdSet.has(bookTag.tagId)) {
              booksMatchingTags.add(bookTag.bookId);
            }
          });
        } else {
          booksMatchingTags = new Set();
          for (const tagId of activeTagIds) {
            const tagIndex = bookTagsStore.index('by_tagId');
            const booksForTag =
                  await new Promise(resolve => tagIndex
                                    .getAll(tagId).onsuccess =
                                    e => resolve(e.target.result));
            booksForTag.forEach(bookTag => {
              booksMatchingTags.add(bookTag.bookId);
            });
          }
        }
      }

      if (taskId !== currentDisplayBooksTaskId) {
        resolve();
        return;
      }

      // --- Title Search Filtering ---
      const searchQuery = getTitleSearchQuery();

      const filteredBooks = allMetadata.filter(meta => {
        // State filter check
        if (!meta || !activeStateFilters.includes(meta.state)) {
          return false;
        }
        // Tag filter check
        if (hasTagFilter) {
          const matchesSelectedTag = Boolean(booksMatchingTags && booksMatchingTags.has(meta.bookId));
          const matchesUntagged = Boolean(includeUntagged && taggedBookIds && !taggedBookIds.has(meta.bookId));
          if (!matchesSelectedTag && !matchesUntagged) {
            return false;
          }
        }
        // Title search filter check
        if (searchQuery && !normalizeSearchText(meta.name).includes(searchQuery)) {
          return false;
        }
        return true;
      });

      const sortBy = document.getElementById('sort-by').value;
      if (sortBy === 'title') {
        filteredBooks
          .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
      } else if (sortBy === 'last-read') {
        filteredBooks.sort((a, b) => {
          const timeA = a.lastReadTimestamp || 0;
          const timeB = b.lastReadTimestamp || 0;
          return timeB - timeA;
        });
      }

      const booksToDisplay =
            filteredBooks.slice(currentBookOffset, currentBookOffset + BOOKS_PER_PAGE);

      if (currentBookOffset + booksToDisplay.length >= filteredBooks.length) {
        trigger.style.display = 'none';
      } else {
        trigger.style.display = 'block';
      }

      if (booksToDisplay.length === 0 && currentBookOffset === 0) {
        bookGrid.insertBefore(document.createRange()
                             .createContextualFragment('<p id="no-books-msg">No books match the current filters.</p>'),
                             trigger);
        isLoadingBooks = false;
        resolve();
        return;
      } else {
        const noBooksMsg = document.getElementById('no-books-msg');
        if (noBooksMsg) noBooksMsg.remove();
      }

      booksToDisplay.forEach((bookMeta) => {
        const bookId = bookMeta.bookId;
        const bookName = bookMeta.name || '';
        const bookType = bookMeta.type || 'epub';

        const tile = document.createElement('div');
        tile.className = 'book-tile';
        tile.dataset.bookId = bookId;

        // --- Selection Logic ---
        let pressTimer;

        const startPress = (e) => {
          if (isSelectionModeActive) return;
          pressTimer = setTimeout(() => {
            e.preventDefault();
            enterSelectionMode();
          }, 500); // 500ms for long press
        };

        const cancelPress = () => {
          clearTimeout(pressTimer);
        };

        tile.addEventListener('mousedown', startPress);
        tile.addEventListener('mouseup', cancelPress);
        tile.addEventListener('mouseleave', cancelPress);
        tile.addEventListener('touchstart', startPress);
        tile.addEventListener('touchend', cancelPress);
        tile.addEventListener('touchcancel', cancelPress);

        tile.addEventListener('click', () => {
          if (isSelectionModeActive) {
            toggleSelection(bookId, tile);
          } else {
            openBook(bookId);
          }
        });

        const selectionIndicator = document.createElement('div');
        selectionIndicator.className = 'selection-indicator';
        tile.appendChild(selectionIndicator);

        const cover = document.createElement('div');
        cover.className = 'book-cover';
        cover.dataset.bookId = bookId;
        tile.appendChild(cover);

        const title = document.createElement('div');
        title.className = 'book-title';
        title.textContent = bookName;
        tile.appendChild(title);

        const progressBar = document.createElement('div');
        progressBar.className = 'progress-bar';
        const progress = document.createElement('div');
        progress.className = 'progress';
        progressBar.appendChild(progress);
        cover.appendChild(progressBar);

        if (bookMeta.progress) {
          progress.style.width = `${bookMeta.progress * 100}%`;
        }

        if (bookMeta.state) {
          const stateOverlay = document.createElement('div');
          stateOverlay.className = 'state-overlay';
          stateOverlay.textContent =
            bookMeta.state.charAt(0).toUpperCase() + bookMeta.state.slice(1);
          cover.appendChild(stateOverlay);
        }

        const menu = document.createElement('div');
        menu.className = 'hamburger-menu';
        menu.innerHTML = (`<div class="menu-dot"></div>` +
                          `<div class="menu-dot"></div>` +
                          `<div class="menu-dot"></div>`);
        tile.appendChild(menu);

        const menuContent = document.createElement('div');
        menuContent.className = 'menu-content';
        const deleteLink = document.createElement('a');
        deleteLink.href = '#';
        deleteLink.textContent = 'Delete';
        menuContent.appendChild(deleteLink);

        if (bookType === 'cbz') {
          const updateComicInfoLink = document.createElement('a');
          updateComicInfoLink.href = '#';
          updateComicInfoLink.textContent = 'Update ComicInfo';
          updateComicInfoLink.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            updateComicInfo(bookId);
            menuContent.classList.remove('show-menu');
          });
          menuContent.appendChild(updateComicInfoLink);
        }

        const downloadLink = document.createElement('a');
        downloadLink.href = '#';
        downloadLink.textContent = bookType === 'cbz' ? 'Export CBZ' : 'Export EPub';
        menuContent.appendChild(downloadLink);

        if (bookType === 'cbz') {
          const exportLink = document.createElement('a');
          exportLink.href = '#';
          exportLink.textContent = 'Export as EPub';
          exportLink.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            exportAsEpub(bookId);
            menuContent.classList.remove('show-menu');
          });
          menuContent.appendChild(exportLink);
        }

        const tagLink = document.createElement('a');
        tagLink.href = '#';
        tagLink.textContent = 'Edit Tags';
        tagLink.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openTagEditor(bookId, bookName);
          menuContent.classList.remove('show-menu');
        });
        menuContent.appendChild(tagLink);

        const resetMenu = document.createElement('div');
        resetMenu.innerHTML = '<hr><span>Reset State:</span>';
        menuContent.appendChild(resetMenu);

        const states = ['unread', 'reading', 'finished'];
        states.forEach(state => {
          const link = document.createElement('a');
          link.href = '#';
          link.textContent = state.charAt(0).toUpperCase() + state.slice(1);
          link.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            await updateBookState(bookId, state);
            menuContent.classList.remove('show-menu');
          });
          resetMenu.appendChild(link);
        });

        menuContent.addEventListener('click', (event) => {
          event.stopPropagation();
        });

        menu.appendChild(menuContent);

        menu.addEventListener('click', (event) => {
          event.stopPropagation();
          const willOpen = !menuContent.classList.contains('show-menu');
          closeBookshelfMenus({ except: willOpen ? menuContent : null });
          menuContent.classList.toggle('show-menu', willOpen);
        });

        deleteLink.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          menuContent.classList.remove('show-menu');
          if (confirm(`Are you sure you want to delete "${bookName}"?`)) {
            deleteBook(bookId);
          }
        });

        downloadLink.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          downloadBook(bookId);
          menuContent.classList.remove('show-menu');
        });

        bookGrid.insertBefore(tile, trigger);
        coverObserver.observe(cover);
      });
      currentBookOffset += booksToDisplay.length;
      isLoadingBooks = false;
      resolve();
    };

    metadataRequest.onerror = (event) => {
      console.error('Error fetching metadata:', event.target.errorCode);
      if (taskId === currentDisplayBooksTaskId) {
        isLoadingBooks = false;
      }
      reject(event.target.errorCode);
    };
  });
}

function toggleSelection(bookId, tileElement) {
  if (selectedBookIds.has(bookId)) {
    selectedBookIds.delete(bookId);
    tileElement.classList.remove('selected');
  } else {
    selectedBookIds.add(bookId);
    tileElement.classList.add('selected');
  }
  updateSelectionCount();
}

async function getBookshelfEpubDefaults() {
  const BASE_DEFAULTS = {
    fontSize: 100,
    lineHeight: 1.5,
    font: 'sans-serif'
  };

  return new Promise((resolve) => {
    const transaction = db.transaction([STORE_METADATA_NAME], 'readonly');
    const store = transaction.objectStore(STORE_METADATA_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      const allMetadata = request.result || [];

      // Filter only EPUBs that have explicit settings recorded
      const configuredEpubs = allMetadata.filter(m =>
        (m.type === 'epub' || !m.type) && typeof m.fontSize === 'number'
      );

      if (configuredEpubs.length === 0) {
        return resolve(BASE_DEFAULTS);
      }

      // Sort by recency descending so recent books win ties
      configuredEpubs.sort((a, b) => (b.lastReadTimestamp || 0) - (a.lastReadTimestamp || 0));

      const findMode = (key, fallback) => {
        const counts = new Map();
        let maxCount = 0;
        let modeVal = fallback;

        for (const meta of configuredEpubs) {
          const val = meta[key];
          if (val === undefined || val === null) continue;
          const count = (counts.get(val) || 0) + 1;
          counts.set(val, count);

          if (count > maxCount) {
            maxCount = count;
            modeVal = val;
          }
        }
        return modeVal;
      };

      resolve({
        fontSize: findMode('fontSize', BASE_DEFAULTS.fontSize),
        lineHeight: findMode('lineHeight', BASE_DEFAULTS.lineHeight),
        font: findMode('font', BASE_DEFAULTS.font)
      });
    };

    request.onerror = () => {
      resolve(BASE_DEFAULTS);
    };
  });
}

function openBook(bookId) {
  if (isSelectionModeActive) return;
  currentBookId = bookId;

  Promise.all([
    getFromDB(STORE_BOOKS_NAME, bookId),
    getFromDB(STORE_METADATA_NAME, bookId)
  ]).then(async ([bookRecord, metadataRecord]) => {
    let needsUpdate = false;
    if (metadataRecord) {
      // Repair existing data if progress is missing
      if (typeof metadataRecord.progress === 'undefined') {
        metadataRecord.progress = 0;
        needsUpdate = true;
      }
      // Update state to 'reading' if it's 'unread'
      if (metadataRecord.state === 'unread') {
        metadataRecord.state = 'reading';
        needsUpdate = true;
      }
    }

    const bookData = bookRecord.data;
    currentBookType = bookRecord.type || 'epub'; // Default to epub for older data

    if (currentBookType === 'cbz') {
      if (needsUpdate) {
        const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_METADATA_NAME);
        store.put(metadataRecord);
      }
      openComicBook(bookRecord, metadataRecord);
    } else {
      const isMissingSettings = !metadataRecord ||
        metadataRecord.fontSize === undefined ||
        metadataRecord.lineHeight === undefined ||
        metadataRecord.font === undefined;

      if (isMissingSettings) {
        const defaults = await getBookshelfEpubDefaults();
        metadataRecord = metadataRecord || { bookId };
        if (metadataRecord.fontSize === undefined) {
          metadataRecord.fontSize = defaults.fontSize;
        }
        if (metadataRecord.lineHeight === undefined) {
          metadataRecord.lineHeight = defaults.lineHeight;
        }
        if (metadataRecord.font === undefined) {
          metadataRecord.font = defaults.font;
        }
        needsUpdate = true;
      }

      if (needsUpdate) {
        const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_METADATA_NAME);
        store.put(metadataRecord);
      }

      openRendition(bookData, metadataRecord);
    }
  }).catch(error => {
    console.error("Error opening book:", error);
    // Optionally, show an error to the user
  });
}

function updateTrcGroupVisibility() {
  const groups = document.querySelectorAll('#top-reader-controls .trc-group');
  groups.forEach(group => {
    const children = Array.from(group.children);
    const allHidden = children.every(child => {
      const style = window.getComputedStyle(child);
      return style.display === 'none';
    });
    if (allHidden) {
      group.classList.add('hidden');
    } else {
      group.classList.remove('hidden');
    }
  });
}

async function parseComicInfo(zip, imageFiles) {
  const result = {
    title: null,
    direction: null,
    writer: null,
    language: null,
    soloPages: new Set(),
    bookmarks: new Map(),
  };
  const comicInfoFile = Object.values(zip.files)
    .find(file => !file.dir && /(?:^|\/)comicinfo\.xml$/i.test(file.name));
  if (!comicInfoFile) return result;

  try {
    const xmlString = await comicInfoFile.async('string');
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlString, 'text/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
      console.warn('Ignoring malformed ComicInfo.xml');
      return result;
    }

    const readTag = (tag) => {
      const text = xmlDoc.getElementsByTagName(tag)[0]?.textContent?.trim();
      return text || null;
    };

    result.title = readTag('Title');
    result.writer = readTag('Writer');
    result.language = readTag('LanguageISO');

    // Standard ComicInfo.xml uses <Manga> (Yes / YesAndRightToLeft / No);
    // fall back to non-standard <ReadingDirection> for backwards compatibility.
    const manga = readTag('Manga')?.toLowerCase();
    if (manga === 'yesandrighttoleft' || manga === 'yes') {
      result.direction = 'rtl';
    } else if (manga === 'no') {
      result.direction = 'ltr';
    } else {
      const readingDir = readTag('ReadingDirection')?.toLowerCase();
      if (readingDir === 'righttoleft' || readingDir === 'rtl') {
        result.direction = 'rtl';
      } else if (readingDir === 'lefttoright' || readingDir === 'ltr') {
        result.direction = 'ltr';
      }
    }

    const pagesElement = xmlDoc.getElementsByTagName('Pages')[0];
    if (pagesElement && Array.isArray(imageFiles)) {
      const nameToIndex = new Map();
      const baseNameToIndex = new Map();
      imageFiles.forEach((file, index) => {
        nameToIndex.set(file.name, index);
        const base = file.name.split('/').pop();
        if (!baseNameToIndex.has(base)) {
          baseNameToIndex.set(base, index);
        }
      });

      const pageElements = pagesElement.getElementsByTagName('Page');
      for (let i = 0; i < pageElements.length; i++) {
        const pageElement = pageElements[i];
        const imageAttr = pageElement.getAttribute('Image')?.trim();
        if (!imageAttr) continue;

        let pageIndex = -1;
        if (/^\d+$/.test(imageAttr)) {
          const parsed = parseInt(imageAttr, 10);
          if (parsed >= 0 && parsed < imageFiles.length) {
            pageIndex = parsed;
          }
        } else if (nameToIndex.has(imageAttr)) {
          pageIndex = nameToIndex.get(imageAttr);
        } else if (baseNameToIndex.has(imageAttr)) {
          pageIndex = baseNameToIndex.get(imageAttr);
        }
        if (pageIndex < 0) continue;

        const doublePageAttr = pageElement.getAttribute('DoublePage')?.trim().toLowerCase();
        if (doublePageAttr === 'true') {
          result.soloPages.add(pageIndex);
        }

        const bookmarkAttr = pageElement.getAttribute('Bookmark')?.trim();
        if (bookmarkAttr) {
          result.bookmarks.set(pageIndex, bookmarkAttr);
        }
      }
    }
  } catch (error) {
    console.warn('Error parsing ComicInfo.xml:', error);
  }

  return result;
}

async function openComicBook(bookRecord, metadata) {
  soloPageExceptions = [];
  soloPageAlignments = {};
  currentComicSpreadCanPair = false;
  comicInfoTocEntries = [];
  cbzTocBookmarkEntries = [];
  removedCbzTocPages = new Set();
  isEditingCbzToc = false;
  clearProgressTocMarkers();
  clearJumpHistory();

  elementStyle('book-management').display = 'none';
  resetViewerTransform();
  const readerView = document.getElementById('reader-view');
  readerView.style.display = 'block';
  readerView.classList.add('comic-mode'); // Add class to hide epub controls
  readerView.classList.remove('has-cbz-toc');
  readerView.classList.remove('has-cbz-comicinfo-changes');
  bakedCbzComicInfoState = null;
  hideControls();
  updateTrcGroupVisibility();

  window.addEventListener('keydown', handleKeyPress);
  addMouseHandler(readerView);

  let title = bookRecord.name || '';
  document.getElementById('book-title-display').textContent =
    title.replace(/\.(cbz|epub)$/i, ''); // Use filename as default, remove extension

  const zip = await JSZip.loadAsync(bookRecord.data);

  comicBookPages = Object.values(zip.files).filter(file =>
    !file.dir && /\.(jpe?g|png|gif|webp)$/i.test(file.name)
  ).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const [comicInfo, lerMeta] = await Promise.all([
    parseComicInfo(zip, comicBookPages),
    parseLerCbzMetadata(zip),
  ]);
  if (comicInfo.title) {
    document.getElementById('book-title-display').textContent = comicInfo.title;
  }

  comicInfoTocEntries = Array.from(comicInfo.bookmarks.entries())
    .filter(([idx, label]) => idx >= 0 && idx < comicBookPages.length && Boolean(label))
    .sort((a, b) => a[0] - b[0])
    .map(([pageIndex, label]) => ({ pageIndex, label }));
  removedCbzTocPages = new Set(
    Array.isArray(metadata?.removedTocPages)
      ? metadata.removedTocPages.filter(n => Number.isInteger(n) && n >= 0 && n < comicBookPages.length)
      : []
  );
  readerView.classList.toggle('has-cbz-toc', getEffectiveCbzTocEntries().length > 0 || removedCbzTocPages.size > 0);
  updateTrcGroupVisibility();

  // Use saved soloPageExceptions if explicitly set; otherwise seed from ComicInfo.xml DoublePage
  soloPageExceptions = Array.isArray(metadata?.soloPageExceptions)
    ? [...metadata.soloPageExceptions]
    : Array.from(comicInfo.soloPages);

  soloPageAlignments = (metadata?.soloPageAlignments && typeof metadata.soloPageAlignments === 'object')
    ? normalizeSoloPageAlignments(metadata.soloPageAlignments, comicBookPages.length)
    : normalizeSoloPageAlignments(lerMeta.soloPageAlignments, comicBookPages.length);

  // Sync any compatibleHashes embedded in ler-metadata.json into IndexedDB metadata
  if (metadata && lerMeta.compatibleHashes.length > 0 && currentBookId) {
    const prevCompat = Array.isArray(metadata.compatibleHashes) ? metadata.compatibleHashes : [];
    const mergedCompat = mergeCompatibleHashes(metadata.contentHash, prevCompat, lerMeta.compatibleHashes);
    if (mergedCompat.length !== prevCompat.length || mergedCompat.some((h, i) => h !== prevCompat[i])) {
      const tx = db.transaction([STORE_METADATA_NAME], 'readwrite');
      const store = tx.objectStore(STORE_METADATA_NAME);
      const req = store.get(currentBookId);
      req.onsuccess = () => {
        const rec = req.result;
        if (rec) {
          rec.compatibleHashes = mergeCompatibleHashes(rec.contentHash, rec.compatibleHashes, mergedCompat);
          store.put(rec);
        }
      };
    }
  }

  // Set direction based on priority: 1. Saved Metadata, 2. ComicInfo, 3. Default
  if (metadata && metadata.direction) {
    currentBookDirection = metadata.direction;
  } else {
    currentBookDirection = comicInfo.direction || 'rtl';
  }

  bakedCbzComicInfoState = {
    direction: comicInfo.direction,
    soloPages: new Set(comicInfo.soloPages),
    soloPageAlignments: normalizeSoloPageAlignments(lerMeta.soloPageAlignments, comicBookPages.length),
  };

  document.getElementById('reader-view').dataset.direction = currentBookDirection;
  updateDirectionButton();
  updateCbzFitModeButton();
  cbzPanOffsets = [0];
  cbzPanIndex = 0;
  cbzStageBaseWidth = 0;
  cbzStageBaseHeight = 0;
  resetCbzZoomState();

  const slider = document.getElementById('progress-slider');
  const currentLabel = document.getElementById('progress-current-label');
  const totalLabel = document.getElementById('progress-total-label');

  currentSliderInputHandler = () => {
    beginSliderJump();
    const pageNum = parseInt(slider.value, 10);
    displayComicPage(pageNum, true);
  };
  slider.addEventListener('input', currentSliderInputHandler);

  slider.max = comicBookPages.length - 1;
  totalLabel.textContent = comicBookPages.length;
  updateProgressBookmarkMarkers();
  await refreshCbzTocState();

  currentComicPage = 0;
  if (metadata && metadata.lastLocation) {
    currentComicPage = parseInt(metadata.lastLocation, 10) || 0;
  }

  displayComicPage(currentComicPage, true);
}


async function getBookMetadata(bookId) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject("DB not initialized");
      return;
    }
    const transaction = db.transaction([STORE_METADATA_NAME], 'readonly');
    const store = transaction.objectStore(STORE_METADATA_NAME);
    const request = store.get(bookId);

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = (event) => {
      reject(event.target.error);
    };
  });
}

function isWideComicImage(dims) {
  return Boolean(dims && dims.width > 0 && dims.height > 0 && dims.width > dims.height * 1.1);
}

function computeComicPageLayout(pageNumber, page1Dims, page2Dims, viewerDims, { ignoreSelfSolo = false } = {}) {
  // 1. Level 1: Manual User Override (seeded from ComicInfo.xml DoublePage if unset)
  if ((!ignoreSelfSolo && soloPageExceptions.includes(pageNumber)) ||
      soloPageExceptions.includes(pageNumber + 1)) {
    return 'single';
  }
  // Edge cases: Cover page or no next page always single
  if (pageNumber === 0 || !page2Dims) {
    return 'single';
  }
  // 2. Level 2: Wide double-page scans are always solo (never paired with a neighbor)
  if (isWideComicImage(page1Dims) || isWideComicImage(page2Dims)) {
    return 'single';
  }
  // 3. Level 3: Automatic "Wasted Pixel" Calculation in landscape (Lowest Priority)
  if (viewerDims.width > viewerDims.height) {
    const scaleSingle = Math.min(viewerDims.width / page1Dims.width,
                                 viewerDims.height / page1Dims.height);
    const areaSingle = (page1Dims.width * scaleSingle) * (page1Dims.height * scaleSingle);
    const wastedSingle = (viewerDims.width * viewerDims.height) - areaSingle;

    const combinedWidth = page1Dims.width + page2Dims.width;
    const combinedHeight = Math.max(page1Dims.height, page2Dims.height);
    const scaleDouble = Math.min(viewerDims.width / combinedWidth,
                                 viewerDims.height / combinedHeight);
    const areaDouble = (combinedWidth * scaleDouble) * (combinedHeight * scaleDouble);
    const wastedDouble = (viewerDims.width * viewerDims.height) - areaDouble;

    if (wastedDouble < wastedSingle) {
      return 'double';
    }
  }
  return 'single';
}

function findCandidateComicSpreadStart(pageNumber, viewerDims) {
  const isLandscape = viewerDims.width > viewerDims.height;
  let i = 0;
  while (i < pageNumber) {
    const canPair = (
      isLandscape &&
      i > 0 &&
      i + 1 < comicBookPages.length &&
      !soloPageExceptions.includes(i) &&
      !soloPageExceptions.includes(i + 1)
    );
    const step = canPair ? 2 : 1;
    if (i + step > pageNumber) {
      return i;
    }
    i += step;
  }
  return pageNumber;
}

async function displayComicPage(pageNumber, alignToSpread = false, { initialPan = 'start' } = {}) {
  if (pageNumber < 0 || pageNumber >= comicBookPages.length) {
    return;
  }

  if (currentBookId) {
    try {
      const metadata = await getBookMetadata(currentBookId);
      if (metadata && metadata.name) {
        document.title = metadata.name;
      }
    } catch (e) {
      console.error("Error fetching metadata to set title:", e);
    }
  }

  const taskId = ++currentCbzTaskId;
  isNavigating = true;

  try {
    const viewer = document.getElementById('viewer');
    const readerView = document.getElementById('reader-view');
    const viewerDims = { width: viewer.clientWidth, height: viewer.clientHeight };

    // --- Layout Decision Logic ---
    let targetPage = pageNumber;
    let page1File = comicBookPages[targetPage];
    let page1Dims = await getImageDimensions(page1File);
    if (taskId !== currentCbzTaskId) return;

    let page2File = null;
    let page2Dims = null;
    let layout = null;

    if (alignToSpread) {
      const candidateStart = findCandidateComicSpreadStart(targetPage, viewerDims);
      if (candidateStart === targetPage - 1) {
        const prevFile = comicBookPages[candidateStart];
        const prevDims = await getImageDimensions(prevFile);
        if (taskId !== currentCbzTaskId) return;

        if (computeComicPageLayout(candidateStart, prevDims, page1Dims, viewerDims) === 'double') {
          targetPage = candidateStart;
          page2File = page1File;
          page2Dims = page1Dims;
          page1File = prevFile;
          page1Dims = prevDims;
          layout = 'double';
        }
      }
    }

    if (layout === null) {
      page2File = (targetPage + 1 < comicBookPages.length)
        ? comicBookPages[targetPage + 1]
        : null;
      page2Dims = await getImageDimensions(page2File);
      if (taskId !== currentCbzTaskId) return;
      layout = computeComicPageLayout(targetPage, page1Dims, page2Dims, viewerDims);
    }

    const slider = document.getElementById('progress-slider');
    const currentLabel = document.getElementById('progress-current-label');
    slider.value = targetPage;
    currentLabel.textContent = targetPage + 1;
    currentComicPage = targetPage;

    // --- Rendering Logic ---
    pagesCurrentlyDisplayed = 0;
    readerView.classList.remove('show-spread-toggle');

    const isLandscapePortrait = viewerDims.width > viewerDims.height && !isWideComicImage(page1Dims);
    const canPair = isLandscapePortrait &&
      computeComicPageLayout(targetPage, page1Dims, page2Dims, viewerDims, { ignoreSelfSolo: true }) === 'double';
    currentComicSpreadCanPair = canPair;

    let soloAlignment = 'center';
    const filesToRender = [];
    if (layout === 'double') {
      filesToRender.push(page1File, page2File);
      pagesCurrentlyDisplayed = 2;
      readerView.classList.add('show-spread-toggle');
      updateSpreadToggleButton('paired', canPair);
    } else {
      filesToRender.push(page1File);
      pagesCurrentlyDisplayed = 1;
      if (isLandscapePortrait) {
        soloAlignment = soloPageAlignments[targetPage] || 'center';
        const visualSide = getSoloVisualSide(soloAlignment, currentBookDirection);
        readerView.classList.add('show-spread-toggle');
        updateSpreadToggleButton(visualSide, canPair);
      }
    }
    updateTrcGroupVisibility();

    const imagePromises = filesToRender.map(file => file.async('blob')
                                            .then(blob => URL.createObjectURL(blob)));
    const imageUrls = await Promise.all(imagePromises);

    if (taskId !== currentCbzTaskId) {
      imageUrls.forEach(url => URL.revokeObjectURL(url));
      return;
    }

    const fragment = document.createDocumentFragment();
    const imageElements = [];
    imageUrls.forEach((url, index) => {
      const img = document.createElement('img');
      img.src = url;
      img.dataset.pageIndex = targetPage + index;
      img.style.objectFit = 'contain';
      img.style.maxHeight = '100%'; // Keep this to handle edge cases
      img.onload = () => URL.revokeObjectURL(url); // Revoke on load
      fragment.appendChild(img);
      imageElements.push(img);
    });

    // --- New Scaling Logic ---
    // Get dimensions of all images that will be rendered
    const allDims = await Promise.all(imageElements.map(img => new Promise(resolve => {
      if (img.complete) {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      } else {
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      }
    })));

    if (taskId !== currentCbzTaskId) return;

    const useSoloHalfSpread = layout === 'single' && isLandscapePortrait &&
      (soloAlignment === 'earlier' || soloAlignment === 'latter');

    // Calculate the total dimensions of the spread
    const totalWidth = useSoloHalfSpread
      ? allDims[0].width * 2
      : allDims.reduce((sum, dim) => sum + dim.width, 0);
    const maxHeight = Math.max(...allDims.map(dim => dim.height));

    // Calculate the scale factor to fit the spread in the viewer
    const viewerWidth = viewer.clientWidth;
    const viewerHeight = viewer.clientHeight;
    const scale = currentCbzFitMode === 'height'
      ? (viewerHeight / maxHeight)
      : Math.min(viewerWidth / totalWidth, viewerHeight / maxHeight);

    // Apply the calculated dimensions to each image
    allDims.forEach((dim, index) => {
      imageElements[index].style.width = `${dim.width * scale}px`;
      imageElements[index].style.height = `${dim.height * scale}px`;
    });

    if (layout === 'single' && imageElements.length === 1) {
      imageElements[0].dataset.soloSide = useSoloHalfSpread
        ? getSoloVisualSide(soloAlignment, currentBookDirection)
        : 'center';
    }

    if (useSoloHalfSpread) {
      const spacer = document.createElement('div');
      spacer.className = 'cbz-blank-spacer';
      spacer.setAttribute('aria-hidden', 'true');
      spacer.style.width = imageElements[0].style.width;
      spacer.style.height = imageElements[0].style.height;
      if (soloAlignment === 'latter') {
        fragment.insertBefore(spacer, imageElements[0]);
      } else {
        fragment.appendChild(spacer);
      }
    }

    const stage = document.createElement('div');
    stage.className = 'cbz-pan-stage';
    if (currentBookDirection === 'rtl') {
      Array.from(fragment.children).reverse().forEach(child => stage.appendChild(child));
    } else {
      stage.appendChild(fragment);
    }

    const stageWidth = totalWidth * scale;
    const stageHeight = maxHeight * scale;
    cbzStageBaseWidth = stageWidth;
    cbzStageBaseHeight = stageHeight;
    resetCbzZoomState();
    cbzPanOffsets = currentCbzFitMode === 'height'
      ? computeCbzPanOffsets(stageWidth, viewerWidth, currentBookDirection)
      : [0];
    if (initialPan === 'end') {
      cbzPanIndex = cbzPanOffsets.length - 1;
    } else if (initialPan === 'preserve') {
      cbzPanIndex = Math.max(0, Math.min(cbzPanIndex, cbzPanOffsets.length - 1));
    } else {
      cbzPanIndex = 0;
    }

    viewer.innerHTML = ''; // Clear previous content
    viewer.style.display = 'flex'; // Use flexbox for layout
    viewer.appendChild(stage);
    applyCbzPanTransform(false);
    updateCbzProgressLabel();

    consumePendingPageSlideIn();
    updatePageBookmarkIndicators();
    await saveLastLocation();
  } finally {
    if (taskId === currentCbzTaskId) {
      isNavigating = false;
    }
  }
}

function getImageDimensions(pageFile) {
  return new Promise((resolve, reject) => {
    if (!pageFile) {
      return resolve(null);
    }
    pageFile.async('blob').then(blob => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        reject(new Error('Could not load image dimensions'));
        URL.revokeObjectURL(url);
      };
      img.src = url;
    });
  });
}

function getFromDB(storeName, key) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([storeName], 'readonly');
    const store = transaction.objectStore(storeName);
    const request = store.get(key);
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = (event) => {
      reject(event.target.error);
    };
  });
}

async function openRendition(bookData, metadata) {
  const openId = ++currentEpubOpenId;
  destroyCurrentEpubView();
  clearProgressTocMarkers();
  clearJumpHistory();

  // Reset settings to default before applying book-specific ones
  currentFontSize = 100;
  currentLineHeight = 1.5;
  currentFont = 'sans-serif';
  rawEpubBookDir = null;
  currentDirectionOverride = null;
  currentWritingModeOverride = null;
  currentResetTextFlow = false;

  if (metadata) {
    if (typeof metadata.fontSize === 'number') {
      currentFontSize = metadata.fontSize;
    }
    if (typeof metadata.lineHeight === 'number') {
      currentLineHeight = metadata.lineHeight;
    }
    if (typeof metadata.font === 'string') {
      currentFont = metadata.font;
    }
    if (metadata.direction === 'ltr' || metadata.direction === 'rtl') {
      currentDirectionOverride = metadata.direction;
    }
    if (metadata.writingMode === 'horizontal-tb' ||
        metadata.writingMode === 'vertical-rl') {
      currentWritingModeOverride = metadata.writingMode;
    }
    currentResetTextFlow = metadata.resetTextFlow === true;
  }

  document.getElementById('font-size-value').textContent = currentFontSize + '%';
  document.getElementById('line-height-value').textContent = currentLineHeight;

  const cfi = metadata ? metadata.lastLocation : null;

  elementStyle('book-management').display = 'none';
  resetViewerTransform();
  const readerView = document.getElementById('reader-view');
  readerView.style.display = 'block';
  hideControls();

  window.addEventListener('keydown', handleKeyPress);
  addMouseHandler(readerView);

  const viewer = document.getElementById('viewer');
  viewer.innerHTML = '';
  const view = document.createElement('foliate-view');
  viewer.appendChild(view);

  const epubFile = makeEpubFile(bookData, metadata && metadata.name);
  const book = await makeBook(epubFile);
  if (openId !== currentEpubOpenId) {
    book.destroy();
    return;
  }
  rawEpubBookDir = book.dir;
  if (currentDirectionOverride) {
    book.dir = currentDirectionOverride;
  }
  await view.open(book);
  if (openId !== currentEpubOpenId) {
    book.destroy();
    return;
  }

  currentView = view;
  currentBook = view.book;
  epubDocIndices = new WeakMap();
  if (!view.isFixedLayout) {
    view.renderer.setAttribute('margin', `${EPUB_MARGIN_PX}px`);
  }

  const title = formatLanguageMap(currentBook.metadata?.title) || (metadata && metadata.name) || '';
  document.getElementById('book-title-display').textContent = title;
  const lang = currentBook.metadata?.language;
  currentBookLanguage = (Array.isArray(lang) ? lang[0] : lang) || 'en-US';
  currentBookDirection = resolveEffectiveEpubDirection();
  readerView.dataset.direction = currentBookDirection;
  updateEpubLayoutControls();

  const slider = document.getElementById('progress-slider');
  const currentLabel = document.getElementById('progress-current-label');
  const totalLabel = document.getElementById('progress-total-label');

  currentSliderInputHandler = async () => {
    if (!currentView || !currentBook) return;
    beginSliderJump();
    const value = Number(slider.value);
    const max = Number(slider.max);
    if (currentView.isFixedLayout) {
      await currentView.goTo(value);
    } else {
      await currentView.goToFraction(max > 0 ? value / max : 0);
    }
  };
  slider.addEventListener('input', currentSliderInputHandler);

  view.addEventListener('link', () => {
    pushJumpOrigin(getCurrentJumpLocation());
  });

  view.addEventListener('relocate', ({ detail }) => {
    consumePendingPageSlideIn();
    const fraction = Number.isFinite(detail.fraction) ? detail.fraction : 0;
    const pct = Math.round(fraction * 100);
    if (view.isFixedLayout) {
      const total = detail.section?.total || currentBook.sections.length;
      const current = detail.section?.current ?? 0;
      slider.max = Math.max(total - 1, 0);
      slider.value = current;
      currentLabel.textContent = `(${pct}%) ${current + 1}`;
      totalLabel.textContent = total;
    } else {
      const total = detail.location?.total || 0;
      const current = detail.location?.current ?? 0;
      slider.max = total;
      slider.value = current;
      currentLabel.textContent = `(${pct}%) ${current}`;
      totalLabel.textContent = total;
    }

    if (!isNavigating) {
      // Reset TTS chunks when user manually relocates
      if (!isAutoReading) {
        currentChunks = [];
        currentChunkIndex = 0;
      }
      saveLastLocation();
    }
    updatePageBookmarkIndicators();
  });

  view.addEventListener('load', ({ detail: { doc, index } }) => {
    epubDocIndices.set(doc, index);
    if (currentResetTextFlow) {
      if (doc.documentElement.hasAttribute('dir')) {
        doc.documentElement.setAttribute('dir', 'ltr');
      }
      if (doc.body && doc.body.hasAttribute('dir')) {
        doc.body.setAttribute('dir', 'ltr');
      }
    }
    applyEffectiveEpubDirection(doc);
    updateEpubColumnLayout(doc);
    const iframeWin = doc.defaultView;
    const iframeEl = iframeWin ? iframeWin.frameElement : null;
    if (iframeWin) {
      iframeWin.addEventListener('keydown', handleKeyPress);
      addMouseHandler(iframeWin);
      iframeWin.focus();
    }
    doc.addEventListener('touchstart', handleContentTouchStart, { passive: true });
    doc.addEventListener('touchmove', handleContentTouchMove, { passive: false });
    doc.addEventListener('touchend', (event) => handleContentTouchEnd(event, iframeEl));
    doc.addEventListener('touchcancel', handleContentTouchCancel);
    doc.addEventListener('click', handleContentMouseClick);
  });

  await applyFont();
  updateTrcGroupVisibility();
  updateProgressBookmarkMarkers();
  updateProgressTocMarkers();

  const resolved = cfi ? view.resolveNavigation(cfi) : null;
  const initialLocation = (resolved && resolved.index >= 0) ? cfi : null;
  isNavigating = true;
  try {
    await view.init({ lastLocation: initialLocation });
  } finally {
    if (openId === currentEpubOpenId) {
      isNavigating = false;
    }
  }
  if (openId !== currentEpubOpenId) return;

  await saveLastLocation();
}
