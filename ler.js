// LER javascript

const DB_NAME = 'ler-books';
const DB_VERSION = 6;
const STORE_BOOKS_NAME = 'epubs';
const STORE_METADATA_NAME = 'metadata';
const STORE_COVERS_NAME = 'covers';
const STORE_BOOKMARKS_NAME = 'bookmarks';
const STORE_TAGS_NAME = 'tags';
const STORE_BOOK_TAGS_NAME = 'book_tags';
const UNTAGGED_TAG_FILTER = 'untagged';

let db;
let currentBook;
let currentCbzTaskId = 256;
let currentEpubNavTaskId = 0;
let currentStableEpubCfi = null;
let epubResizeTimer = null;
let pendingEpubRestoreCfi = null;
let currentRendition;
let currentBookId = null;
let currentBookType = null;
let currentBookDirection = 'ltr';
let currentBookLanguage = 'en-US'; // Default language for TTS
let currentFontSize = 100;
let currentLineHeight = 1.5;
let currentFont = 'sans-serif';
let isDarkMode = false;
let controlsTimer = null;
let currentBookLocationsPromise = null;
let isClosing = false;
let comicBookPages = [];
let currentComicPage = 0;
let pagesCurrentlyDisplayed = 1;
let soloPageExceptions = [];
let comicInfoPageLayouts = new Map();
let synth = window.speechSynthesis;
let currentUtterance = null;
let isAutoReading = false;
let isTTSPaused = false;
let ttsRate = 1.0;
let ttsPitch = 1.0;
let isSelectionModeActive = false;
let selectedBookIds = new Set();
let forceSimpleNext = true;
let activeCoverObjectUrls = [];
let activeBookmarkThumbUrls = [];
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
let isTouchDevice = false;
let lastTouchTime = 0;
let touchStartPos = null;

function showControls() {
  const readerView = document.getElementById('reader-view');
  const controls = document.getElementById('reader-controls');
  controls.classList.remove('controls-hidden');
  readerView.classList.add('controls-visible');

  clearTimeout(controlsTimer);
  controlsTimer = setTimeout(hideControls, 3000);
}

function hideControls() {
  const readerView = document.getElementById('reader-view');
  const controls = document.getElementById('reader-controls');
  const tocOverlay = document.getElementById('toc-overlay');
  clearTimeout(controlsTimer);
  controls.classList.add('controls-hidden');
  readerView.classList.remove('controls-visible');
  if (tocOverlay) {
    tocOverlay.style.display = 'none';
    tocOverlay.dataset.content = '';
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
  const tocOverlay = document.getElementById('toc-overlay');
  if (readerView.classList.contains('controls-visible') &&
      tocOverlay.style.display === 'none') {
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(hideControls, 3000);
  }
}

function markTouchInteraction() {
  lastTouchTime = Date.now();
  if (!isTouchDevice) {
    isTouchDevice = true;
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
  if (isTouchDevice || isSyntheticMouseEvent(event)) {
    return;
  }
  if (event.target && event.target.closest &&
      event.target.closest('#prev-page-area, #next-page-area')) {
    return;
  }
  showControls();
}

function addMouseHandler(element) {
  if (isTouchDevice) return;
  element.addEventListener('mousemove', handleMouseMove);
}

function removeMouseHandlers(element) {
  element.removeEventListener('mousemove', handleMouseMove);
}

function handleContentTouchStart(event) {
  markTouchInteraction();
  if (event.touches && event.touches.length === 1) {
    const touch = event.touches[0];
    touchStartPos = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now()
    };
  } else {
    touchStartPos = null;
  }
}

function handleContentTouchEnd(event, iframeElement = null) {
  markTouchInteraction();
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
    toggleControls();
  } else if (readerView.classList.contains('controls-visible')) {
    hideControls();
  }
}

function handleContentMouseClick(event) {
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
  if (!currentRendition) {
    return '';
  }
  const location = currentRendition.currentLocation();
  if (!location || !location.start || !location.end) {
    return '';
  }

  const startCfi = location.start.cfi;
  const endCfi = location.end.cfi;

  try {
    const startRange = await currentBook.getRange(startCfi);
    const endRange = await currentBook.getRange(endCfi);

    // Check if the ranges are in the same document
    if (startRange.startContainer.ownerDocument !== endRange.endContainer.ownerDocument) {
      // This can happen in spread mode where two different chapter files are displayed.
      // We need to handle this by creating two ranges and combining their text.
      const doc1 = startRange.startContainer.ownerDocument;
      const range1 = doc1.createRange();
      range1.setStart(startRange.startContainer, startRange.startOffset);
      range1.setEnd(doc1.body, doc1.body.childNodes.length);
      const fragment1 = range1.cloneContents();
      const div1 = document.createElement('div');
      div1.appendChild(fragment1);
      const text1 = extractReadableText(div1);

      const doc2 = endRange.endContainer.ownerDocument;
      const range2 = doc2.createRange();
      range2.setStart(doc2.body, 0); // Start from the beginning of the second document
      range2.setEnd(endRange.endContainer, endRange.endOffset);
      const fragment2 = range2.cloneContents();
      const div2 = document.createElement('div');
      div2.appendChild(fragment2);
      const text2 = extractReadableText(div2);

      return text1 + " " + text2;
    }

    const range = startRange.startContainer.ownerDocument.createRange();
    range.setStart(startRange.startContainer, startRange.startOffset);
    range.setEnd(endRange.endContainer, endRange.endOffset);

    const fragment = range.cloneContents();
    const div = document.createElement('div');
    div.appendChild(fragment);
    return extractReadableText(div);

  } catch (e) {
    console.error("Error getting page text for TTS:", e);
    // Fallback to the old method if the new one fails
    const view = currentRendition.manager.views.last();
    if (view && view.iframe) {
      return extractReadableText(view.iframe.contentWindow.document.body);
    }
    return '';
  }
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

function cancelCurrentUtterance() {
  if (currentUtterance) {
    currentUtterance.onend = null;
    currentUtterance.onerror = null;
    currentUtterance = null;
  }
  if (synth) {
    synth.cancel();
  }
}

function updateTTSRate(newRate) {
  ttsRate = Math.max(0.1, Math.min(10, parseFloat(newRate.toFixed(1))));
  document.getElementById('tts-rate-value').textContent = ttsRate.toFixed(1);
  localStorage.setItem('ler-tts-rate', ttsRate);
  // If speaking, restart to apply new rate; if paused, cancel old utterance so resume uses new rate
  if (isAutoReading) {
    cancelCurrentUtterance();
    if (!isTTSPaused) {
      readCurrentPage();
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
      readCurrentPage();
    }
  }
}

async function readCurrentPage() {
  if (!currentRendition || !isAutoReading) return;

  if (currentChunks.length === 0 || currentChunkIndex >= currentChunks.length) {
    const text = await getCurrentPageText();
    currentChunks = chunkText(text);
    currentChunkIndex = 0;

    if (currentChunks.length === 0) {
      // If page is blank, just go to the next one
      if (isAutoReading) {
        await nextEpubPage();
        // The relocated event will handle clearing/resetting if needed,
        // but for auto-reading we just call it again.
        setTimeout(readCurrentPage, 250);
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
    if (utterance !== currentUtterance) return;
    if (isAutoReading) {
      currentChunkIndex++;
      if (currentChunkIndex < currentChunks.length) {
        // Read next chunk on same page
        readCurrentPage();
      } else {
        // Page finished, go to next
        await nextEpubPage();
        // A small delay to allow the next page to render before reading
        setTimeout(readCurrentPage, 250);
      }
    }
  };

  utterance.onerror = (event) => {
    if (utterance !== currentUtterance) return;
    if (event.error === 'canceled' || event.error === 'interrupted') {
      return;
    }
    console.error('SpeechSynthesisUtterance.onerror', event);
    stopReading();
  };

  synth.speak(utterance);
}

function togglePlayPause() {
  if (!synth) {
    alert('Text-to-Speech is not supported in this browser.');
    return;
  }

  const playButton = document.getElementById('tts-play');
  const pauseButton = document.getElementById('tts-pause');

  if (isAutoReading && isTTSPaused) { // It's paused, so resume
    isTTSPaused = false;
    if (synth.paused && currentUtterance) {
      synth.resume();
    } else {
      readCurrentPage();
    }
    playButton.style.display = 'none';
    pauseButton.style.display = 'inline-block';
  } else if (isAutoReading) { // It's speaking, so pause
    isTTSPaused = true;
    synth.pause();
    playButton.style.display = 'inline-block';
    pauseButton.style.display = 'none';
  } else { // It's not started, so play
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
  readCurrentPage();

  document.getElementById('reader-view').classList.add('tts-active');
  elementStyle('tts-play').display = 'none';
  elementStyle('tts-pause').display = 'inline-block';
  elementStyle('tts-stop').display = 'inline-block';
  updateTocOverlayPosition();
}

function stopReading() {
  isAutoReading = false;
  isTTSPaused = false;
  cancelCurrentUtterance();
  currentChunks = [];
  currentChunkIndex = 0;

  document.getElementById('reader-view').classList.remove('tts-active');
  elementStyle('tts-play').display = 'inline-block';
  elementStyle('tts-pause').display = 'none';
  elementStyle('tts-stop').display = 'none';
  updateTocOverlayPosition();
}

function enterSelectionMode() {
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

  addCallback('open-file-button', 'click', handleFileOpen);
  addCallback('close-reader', 'click', closeReader);
  addCallback('toc-button', 'click', toggleToc);
  addCallback('bookmark-button', 'click', toggleBookmarksOverlay);

  addCallback('font-size-dec', 'click', decreaseFontSize);
  addCallback('font-size-inc', 'click', increaseFontSize);
  addCallback('line-height-dec', 'click', decreaseLineHeight);
  addCallback('line-height-inc', 'click', increaseLineHeight);
  addCallback('dark-mode-toggle', 'click', toggleDarkMode);
  addCallback('fullscreen-toggle', 'click', toggleFullscreen);
  addCallback('font-toggle', 'click', toggleFont);
  addCallback('direction-toggle', 'click', toggleDirection);
  addCallback('spread-toggle', 'click', toggleSpread);

  addCallback('tts-play', 'click', togglePlayPause);
  addCallback('tts-pause', 'click', togglePlayPause);
  addCallback('tts-stop', 'click', stopReading);

  addCallback('tts-rate-up', 'click', () => updateTTSRate(ttsRate + 0.1));
  addCallback('tts-rate-down', 'click', () => updateTTSRate(ttsRate - 0.1));
  addCallback('tts-pitch-up', 'click', () => updateTTSPitch(ttsPitch + 0.1));
  addCallback('tts-pitch-down', 'click', () => updateTTSPitch(ttsPitch - 0.1));

  window.addEventListener('resize', () => {
    updateTocOverlayPosition();
    if (currentBookType === 'cbz' &&
        elementStyle('reader-view').display === 'block') {
      displayComicPage(currentComicPage, true);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!currentRendition || currentBookType !== 'epub' ||
        elementStyle('reader-view').display !== 'block') {
      return;
    }
    if (document.visibilityState === 'hidden') {
      if (currentStableEpubCfi) {
        pendingEpubRestoreCfi = pendingEpubRestoreCfi || currentStableEpubCfi;
      }
      isNavigating = true;
    } else if (document.visibilityState === 'visible') {
      scheduleEpubResizeRestore(
        pendingEpubRestoreCfi || currentStableEpubCfi,
        true
      );
    }
  });

  const handlePrevPageArea = (event) => {
    event.stopPropagation();
    if (currentBookDirection === 'rtl') {
      nextPage();
    } else {
      prevPage();
    }
  };

  const handleNextPageArea = (event) => {
    event.stopPropagation();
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
  viewer.addEventListener('touchend', (event) => handleContentTouchEnd(event));
  viewer.addEventListener('click', handleContentMouseClick);

  const readerControls = document.getElementById('reader-controls');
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
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (isSelectionModeActive ||
        elementStyle('reader-view').display !== 'none' ||
        elementStyle('tag-editor-overlay').display !== 'none') {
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
      if (stateFilterOptions.classList.contains('show')) {
        stateFilterOptions.classList.remove('show');
      }
      if (tagFilterOptions.classList.contains('show')) {
        tagFilterOptions.classList.remove('show');
      }
      if (appMenuOptions.classList.contains('show')) {
        appMenuOptions.classList.remove('show');
      }
    } else if (isFilterBtn) {
      // If clicking a filter button, close OTHER menus
      if (isFilterBtn.id !== 'state-filter-btn' && stateFilterOptions.classList.contains('show')) {
        stateFilterOptions.classList.remove('show');
      }
      if (isFilterBtn.id !== 'tag-filter-btn' && tagFilterOptions.classList.contains('show')) {
        tagFilterOptions.classList.remove('show');
      }
      if (isFilterBtn.id !== 'app-menu-btn' && appMenuOptions.classList.contains('show')) {
        appMenuOptions.classList.remove('show');
      }
    }
  });

  // --- Event Listeners for Menu Actions ---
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
    if (e.key === 'Enter') {
      e.preventDefault();
      addNewTagFromInput();
    }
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

  if (tags.length === 0) {
    const message = document.createElement('div');
    message.style.padding = '12px 16px';
    message.style.color = '#888';
    message.style.fontSize = '0.9em';
    message.textContent = 'No tags created yet.';
    optionsContainer.appendChild(message);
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
}

async function bulkAddTag(event) {
  const tagId = parseInt(event.target.value, 10);
  if (!tagId || selectedBookIds.size === 0) return;

  const transaction = db.transaction([STORE_BOOK_TAGS_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_BOOK_TAGS_NAME);

  for (const bookId of selectedBookIds) {
    // This could create duplicates, but it's safe for now.
    // A robust implementation would check for existence first.
    store.add({ bookId, tagId });
  }

  await new Promise(resolve => transaction.oncomplete = resolve);
  const tagName = event.target.options[event.target.selectedIndex].text;
  alert(`${selectedBookIds.size} book(s) tagged with "${tagName}".`);
  event.target.value = ""; // Reset dropdown
}

async function bulkRemoveTag(event) {
  const tagId = parseInt(event.target.value, 10);
  if (!tagId || selectedBookIds.size === 0) return;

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
  alert(`Tag "${tagName}" removed from ${selectedBookIds.size} book(s).`);
  event.target.value = ""; // Reset dropdown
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
  if (!currentBookId || (currentBookType === 'epub' && !currentRendition)) {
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
    if (currentBook && currentBook.locations &&
        currentRendition && currentRendition.currentLocation()) {
      const location = currentRendition.currentLocation();
      const percentage = currentBook.locations.percentageFromCfi(location.start.cfi);
      if (percentage !== null && !isNaN(percentage)) {
        indicator.textContent = `(${(percentage * 100).toFixed(0)}%)`;
      } else {
        try {
          const pos = location.start.index;
          const len = currentBook.locations.spine.items.length;
          indicator.textContent = `(${pos + 1}/${len})`;
        } catch (e) {
          indicator.textContent = '';
        }
      }
    } else {
      indicator.textContent = '';
    }
  }
}

async function closeReader() {
  if (isClosing) return; // Prevent re-entrancy
  isClosing = true;

  if (epubResizeTimer) {
    clearTimeout(epubResizeTimer);
    epubResizeTimer = null;
  }
  pendingEpubRestoreCfi = null;
  ++currentEpubNavTaskId;
  isNavigating = false;

  stopReading(); // Stop any active TTS
  await saveLastLocation();

  const readerView = document.getElementById('reader-view');
  window.removeEventListener('keydown', handleKeyPress);
  removeMouseHandlers(readerView);
  hideControls();

  if (currentSliderInputHandler) {
    const slider = document.getElementById('progress-slider');
    slider.removeEventListener('input', currentSliderInputHandler);
    currentSliderInputHandler = null;
  }

  elementStyle('reader-view').display = 'none';
  document.getElementById('viewer').innerHTML = '';
  clearPageBookmarkIndicators();
  clearProgressBookmarkMarkers();
  // Restore scrolling for the main view
  document.body.style.overflow = '';
  // Restore flex display
  elementStyle('book-management').display = 'flex';
  elementStyle('help-overlay').display = 'none';

  // Reset comic book specific things
  readerView.classList.remove('comic-mode');
  readerView.removeAttribute('data-direction');
  comicBookPages = [];
  currentComicPage = 0;

  displayBooks(); // Refresh the book list
  currentRendition = null;
  currentBook = null;
  currentBookId = null;
  currentBookType = null;
  currentBookDirection = 'ltr';
  currentBookLocationsPromise = null;
  currentStableEpubCfi = null;
  document.title = 'Local Ebook Reader';

  isClosing = false; // Release the lock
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
    if (!currentRendition || !currentBookId || !currentBook ||
        !currentBookLocationsPromise) {
      return; // Nothing to save or generation not started
    }

    try {
      await currentBookLocationsPromise; // Ensure locations are ready

      let progress = null;
      const locations = currentBook.locations;
      const location = currentRendition.currentLocation();
      const cfi = (location && location.start && location.start.cfi)
        ? location.start.cfi
        : currentStableEpubCfi;
      if (!cfi) {
        return;
      }
      if (document.visibilityState !== 'hidden' && !pendingEpubRestoreCfi) {
        currentStableEpubCfi = cfi;
      }
      const locationIndex = locations.locationFromCfi(cfi);
      if (locationIndex !== -1 && locations.total > 0) {
        progress = locationIndex / locations.total;
      } else {
        try {
          const pos = location.start.index;
          const len = locations.spine.items.length;
          progress = pos / len;
        } catch (e) {
          progress = null;
        }
      }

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

async function increaseFontSize() {
  if (!currentRendition) return;
  currentFontSize += 10;
  currentRendition.themes.fontSize(currentFontSize + '%');
  document.getElementById('font-size-value').textContent = currentFontSize + '%';
  await saveBookSettings();
}

async function decreaseFontSize() {
  if (!currentRendition) return;
  if (currentFontSize > 10) {
    currentFontSize -= 10;
    currentRendition.themes.fontSize(currentFontSize + '%');
    document.getElementById('font-size-value').textContent = currentFontSize + '%';
    await saveBookSettings();
  }
}

async function increaseLineHeight() {
  if (!currentRendition) return;
  currentLineHeight = parseFloat((currentLineHeight + 0.1).toFixed(1));
  currentRendition.themes.override('line-height', currentLineHeight);
  document.getElementById('line-height-value').textContent = currentLineHeight;
  await saveBookSettings();
}

async function decreaseLineHeight() {
  if (!currentRendition) return;
  if (currentLineHeight > 1) {
    currentLineHeight = parseFloat((currentLineHeight - 0.1).toFixed(1));
    currentRendition.themes.override('line-height', currentLineHeight);
    document.getElementById('line-height-value').textContent = currentLineHeight;
    await saveBookSettings();
  }
}

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else if (document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch (err) {
    console.error('Error toggling fullscreen:', err);
  }
}

async function toggleDarkMode() {
  isDarkMode = !isDarkMode;
  localStorage.setItem('ler-dark-mode', isDarkMode);

  if (isDarkMode) {
    document.body.classList.add('dark-mode');
  } else {
    document.body.classList.remove('dark-mode');
  }

  if (currentRendition) {
    if (isDarkMode) {
      currentRendition.themes.override('color', '#e0e0e0');
      currentRendition.themes.override('background', '#121212');
    } else {
      currentRendition.themes.override('color', ''); // Revert to default
      currentRendition.themes.override('background', ''); // Revert to default
    }
  }
}

async function toggleFont() {
  if (!currentRendition) return;
  if (currentFont === 'serif') {
    currentFont = 'sans-serif';
  } else {
    currentFont = 'serif';
  }
  await applyFont();
  await saveBookSettings();
}

async function applyFont() {
  if (!currentRendition) return;
  const fontToggleButton = document.getElementById('font-toggle');
  const serifFonts = ('"MS PMincho", "Hiragino Mincho ProN", "Yu Mincho", ' +
                      '"YuMincho", "serif-ja", serif');
  const sansFonts = ('"Hiragino Kaku Gothic ProN", "Yu Gothic", "YuGothic",' +
                     '"sans-serif-ja", sans-serif');

  if (currentFont === 'serif') {
    currentRendition.themes.override('font-family', serifFonts);
    fontToggleButton.classList.add('serif');
  } else {
    currentRendition.themes.override('font-family', sansFonts);
    fontToggleButton.classList.remove('serif');
  }
}

async function toggleDirection() {
  if (currentBookType !== 'cbz') return;

  if (currentBookDirection === 'ltr') {
    currentBookDirection = 'rtl';
  } else {
    currentBookDirection = 'ltr';
  }
  updateDirectionButton();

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
}

async function toggleSpread() {
  if (currentBookType !== 'cbz') return;

  const targetPage = currentComicPage;

  const exceptionIndex = soloPageExceptions.indexOf(targetPage);
  if (exceptionIndex > -1) {
    soloPageExceptions.splice(exceptionIndex, 1); // Rejoin
  } else {
    soloPageExceptions.push(targetPage); // Split
  }

  // Save metadata
  const transaction = db.transaction([STORE_METADATA_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_METADATA_NAME);
  const request = store.get(currentBookId);
  request.onsuccess = () => {
    const data = request.result || { bookId: currentBookId };
    data.soloPageExceptions = soloPageExceptions;
    store.put(data);
  };

  await new Promise(resolve => transaction.oncomplete = resolve);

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

async function resetFontSettings() {
  if (!currentRendition) return;
  currentFontSize = 100;
  currentLineHeight = 1.5;
  currentFont = 'sans-serif';
  currentRendition.themes.fontSize(currentFontSize + '%');
  currentRendition.themes.override('line-height', currentLineHeight);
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

function toggleOverlay(type) {
  const readerView = document.getElementById('reader-view');
  const tocOverlay = document.getElementById('toc-overlay');
  const controls = document.getElementById('reader-controls');
  const currentContent = tocOverlay.dataset.content;
  const isVisible = tocOverlay.style.display !== 'none';

  if (isVisible && currentContent === type) {
    // Hide the overlay and restart the auto-hide timer
    tocOverlay.style.display = 'none';
    tocOverlay.dataset.content = '';
    revokeBookmarkThumbUrls();
    showControls();
  } else {
    // Show the overlay, and cancel any pending auto-hide
    clearTimeout(controlsTimer);
    controls.classList.remove('controls-hidden');
    readerView.classList.add('controls-visible');

    elementStyle('help-overlay').display = 'none';
    tocOverlay.style.display = 'block';
    tocOverlay.dataset.content = type;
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

function generateToc() {
  revokeBookmarkThumbUrls();
  const tocOverlay = document.getElementById('toc-overlay');
  tocOverlay.innerHTML = '<h3>Table of Contents</h3>';

  currentBook.loaded.navigation.then((toc) => {
    const tocList = document.createElement('ul');
    toc.forEach((item) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.textContent = item.label;
      a.href = item.href;
      a.addEventListener('click', (event) => {
        event.preventDefault();
        currentRendition.display(item.href);
        toggleOverlay('toc'); // Close after selection
      });
      li.appendChild(a);
      tocList.appendChild(li);
    });
    tocOverlay.appendChild(tocList);
  });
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
  } else if (currentRendition && currentRendition.epubcfi) {
    try {
      const cmp = currentRendition.epubcfi.compare(a.cfi, b.cfi);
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
      let text = bookmark.text;
      if (isCbz) {
        const label = (text && text !== 'Bookmark')
          ? text
          : (!Number.isNaN(pageNum) ? `Page ${pageNum + 1}` : 'Bookmark');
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

        const labelSpan = document.createElement('span');
        labelSpan.className = 'bookmark-label';
        labelSpan.textContent = label;
        a.appendChild(labelSpan);

        const dateSpan = document.createElement('span');
        dateSpan.className = 'bookmark-date';
        dateSpan.textContent = dateString;
        a.appendChild(dateSpan);
      } else {
        if (text === 'Bookmark' || !text) {
          text = `Bookmark from ${dateString}`;
        } else {
          text = `${text}... (${dateString})`;
        }
        a.textContent = text;
      }

      a.addEventListener('click', async (event) => {
        event.preventDefault();
        if (suppressNextClick) {
          suppressNextClick = false;
          return;
        }
        try {
          if (isCbz) {
            if (!Number.isNaN(pageNum) && pageNum >= 0 && pageNum < comicBookPages.length) {
              await displayComicPage(pageNum, true);
            }
          } else {
            await gotoCFI(bookmark.cfi);
          }
          toggleOverlay('bookmarks');
        } catch (e) {
          console.error("Error navigating to bookmark:", e);
        }
      });

      const deleteButton = document.createElement('button');
      deleteButton.textContent = 'X';
      deleteButton.className = 'delete-bookmark';
      deleteButton.addEventListener('click', async () => {
        await deleteBookmark(bookmark.id);
        await generateBookmarksList(); // Refresh list
      });

      li.appendChild(a);
      li.appendChild(deleteButton);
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
  if (!currentRendition || !cfi || !currentRendition.manager ||
      !currentRendition.manager.views ||
      currentRendition.manager.views.length === 0) {
    return false;
  }
  const loc = currentRendition.currentLocation();
  if (!loc || !loc.start || !loc.end || !loc.start.cfi || !loc.end.cfi) {
    return false;
  }
  try {
    const cmpStart = currentRendition.epubcfi.compare(cfi, loc.start.cfi);
    const cmpEnd = currentRendition.epubcfi.compare(cfi, loc.end.cfi);
    return cmpStart >= 0 && cmpEnd <= 0;
  } catch (e) {
    return false;
  }
}

function scheduleEpubResizeRestore(targetCfi, checkCurrentPageFirst = false) {
  if (!currentRendition || currentBookType !== 'epub') return;
  const cfiToRestore = targetCfi || pendingEpubRestoreCfi || currentStableEpubCfi;
  if (!cfiToRestore) return;

  pendingEpubRestoreCfi = cfiToRestore;
  isNavigating = true;
  ++currentEpubNavTaskId;

  if (epubResizeTimer) {
    clearTimeout(epubResizeTimer);
    epubResizeTimer = null;
  }

  if (document.visibilityState === 'hidden') {
    return;
  }

  epubResizeTimer = setTimeout(async () => {
    epubResizeTimer = null;
    if (document.visibilityState === 'hidden' || !currentRendition) {
      return;
    }
    const cfi = pendingEpubRestoreCfi;
    pendingEpubRestoreCfi = null;
    if (!cfi) {
      isNavigating = false;
      return;
    }
    if (checkCurrentPageFirst && isCfiOnCurrentPage(cfi)) {
      isNavigating = false;
      return;
    }
    await gotoCFI(cfi, true);
  }, 200);
}

async function gotoCFI(cfi, allowPreempt = false) {
  if (!currentRendition || !cfi || (isNavigating && !allowPreempt)) return;

  const taskId = ++currentEpubNavTaskId;
  isNavigating = true;
  try {
    // First, display the section. This may not be the exact page.
    await currentRendition.display(cfi);
    if (taskId !== currentEpubNavTaskId) return;

    // Now, loop until the target CFI is within the current visible range.
    // We pass skipSave=true to avoid dozens of DB writes.
    let lastCFI = null;
    for (let i = 0; i < 500; i++) {
      if (taskId !== currentEpubNavTaskId) return;
      const currentLocation = currentRendition.currentLocation();
      if (!currentLocation || !currentLocation.start || !currentLocation.end) {
        break;
      }
      const startCFI = currentLocation.start.cfi;
      const endCFI = currentLocation.end.cfi;

      // Detect if we are stuck on the same page
      if (lastCFI === startCFI) {
        break;
      }
      lastCFI = startCFI;

      const compareStart = currentRendition.epubcfi.compare(cfi, startCFI);
      const compareEnd = currentRendition.epubcfi.compare(cfi, endCFI);

      if (compareStart < 0) {
        // The target is before the current page.
        await prevEpubPage(true);
      } else if (compareEnd > 0) {
        // The target is after the current page.
        await nextEpubPage(true);
      } else {
        // The target is on the current page (start <= cfi <= end).
        break;
      }
    }
    if (taskId !== currentEpubNavTaskId) return;
    // Perform a single save after the final position is reached.
    await saveLastLocation();
  } finally {
    if (taskId === currentEpubNavTaskId) {
      isNavigating = false;
    }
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

async function updateProgressBookmarkMarkers() {
  const container = document.getElementById('progress-bookmark-markers');
  const readerView = document.getElementById('reader-view');
  if (!container || !readerView || !currentBookId || readerView.style.display === 'none') {
    return;
  }

  const isCbz = currentBookType === 'cbz';
  const epubReady = Boolean(currentBook && currentBook.locations && currentBook.locations.total > 0);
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
  const fragment = document.createDocumentFragment();

  bookmarks.sort((a, b) => compareBookmarks(a, b, isCbz)).forEach(bookmark => {
    let ratio;
    let label;
    let pageNum = NaN;

    if (isCbz) {
      pageNum = parseInt(bookmark.cfi, 10);
      if (Number.isNaN(pageNum) || pageNum < 0 || pageNum >= comicBookPages.length) {
        return;
      }
      const max = comicBookPages.length - 1;
      ratio = max > 0 ? pageNum / max : 0;
      label = (bookmark.text && bookmark.text !== 'Bookmark')
        ? bookmark.text
        : `Page ${pageNum + 1}`;
    } else {
      const locIdx = currentBook.locations.locationFromCfi(bookmark.cfi);
      if (locIdx === -1) {
        return;
      }
      const max = currentBook.locations.total - 1;
      ratio = max > 0 ? locIdx / max : 0;
      label = (bookmark.text && bookmark.text !== 'Bookmark')
        ? `${bookmark.text}...`
        : 'Bookmark';
    }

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
      if (isCbz) {
        await displayComicPage(pageNum, true);
      } else {
        await gotoCFI(bookmark.cfi);
      }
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
    rect: img.getBoundingClientRect(),
    bookmarks: []
  })).filter(slot => !Number.isNaN(slot.pageIndex) && slot.rect.width > 0 && slot.rect.height > 0);

  if (slots.length === 0) return [];
  if (slots.length === 1) {
    slots[0].side = 'right';
    return slots;
  }
  slots.sort((a, b) => a.rect.left - b.rect.left);
  slots[0].side = 'left';
  slots[slots.length - 1].side = 'right';
  return [slots[0], slots[slots.length - 1]];
}

function getEpubVisiblePageSlots() {
  if (!currentRendition || !currentRendition.manager) return [];
  const loc = currentRendition.currentLocation();
  if (!loc || !loc.start || !loc.end || !loc.start.cfi || !loc.end.cfi) {
    return [];
  }
  const manager = currentRendition.manager;
  const layout = manager.layout;
  const isPrePaginated = Boolean(layout && layout.name === 'pre-paginated');
  const visible = manager.visible ? manager.visible() : [];
  const viewerRect = document.getElementById('viewer').getBoundingClientRect();
  if (viewerRect.width === 0 || viewerRect.height === 0) return [];

  // Two iframe views side by side (pre-paginated spread or adjacent sections)
  if (visible.length >= 2) {
    const sections = manager.currentLocation() || [];
    const mapped = visible.slice(0, 2).map(view => {
      const sec = sections.find(s => s.index === view.section.index);
      const rect = (isPrePaginated && view.iframe)
        ? view.iframe.getBoundingClientRect()
        : viewerRect;
      return {
        type: 'epub',
        startCfi: sec && sec.mapping ? sec.mapping.start : loc.start.cfi,
        endCfi: sec && sec.mapping ? sec.mapping.end : loc.end.cfi,
        rect,
        bookmarks: []
      };
    }).sort((a, b) => a.rect.left - b.rect.left);
    mapped[0].side = 'left';
    mapped[1].side = 'right';
    return mapped;
  }

  // Single iframe view laid out as a 2-column reflowable spread
  if (visible.length === 1 && layout && layout.divisor === 2 &&
      !isPrePaginated && manager.mapping && manager.container) {
    const view = visible[0];
    const container = manager.container.getBoundingClientRect();
    const position = view.position();
    const isRtl = manager.settings && manager.settings.direction === 'rtl';
    let start;
    let end;
    if (isRtl) {
      const pageWidth = Math.min(Math.abs(container.right - position.left), layout.width);
      end = position.width - (position.right - container.right);
      start = end - pageWidth;
    } else {
      const pageWidth = Math.min(position.right - container.left, layout.width);
      start = container.left - position.left;
      end = start + pageWidth;
    }

    if (end - start > layout.columnWidth + 1) {
      const mid = start + layout.pageWidth;
      const leftMap = manager.mapping.page(view.contents, view.section.cfiBase, start, mid);
      const rightMap = manager.mapping.page(view.contents, view.section.cfiBase, mid, end);
      const halfWidth = viewerRect.width / 2;
      const leftRect = {
        left: viewerRect.left,
        right: viewerRect.left + halfWidth,
        top: viewerRect.top,
        bottom: viewerRect.bottom
      };
      const rightRect = {
        left: viewerRect.left + halfWidth,
        right: viewerRect.right,
        top: viewerRect.top,
        bottom: viewerRect.bottom
      };
      const slots = [];
      if (leftMap && leftMap.start && leftMap.end) {
        slots.push({
          type: 'epub',
          side: 'left',
          startCfi: leftMap.start,
          endCfi: leftMap.end,
          rect: leftRect,
          bookmarks: []
        });
      }
      if (rightMap && rightMap.start && rightMap.end &&
          (!leftMap || rightMap.start !== leftMap.start || rightMap.end !== leftMap.end)) {
        slots.push({
          type: 'epub',
          side: 'right',
          startCfi: rightMap.start,
          endCfi: rightMap.end,
          rect: rightRect,
          bookmarks: []
        });
      }
      if (slots.length > 0) {
        return slots;
      }
    }
  }

  // Single visible page
  const singleRect = (isPrePaginated && visible.length === 1 && visible[0].iframe)
    ? visible[0].iframe.getBoundingClientRect()
    : viewerRect;
  return [{
    type: 'epub',
    side: 'right',
    startCfi: loc.start.cfi,
    endCfi: loc.end.cfi,
    rect: singleRect,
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

  const cfiCompare = currentRendition && currentRendition.epubcfi;
  if (!cfiCompare) return;
  bookmarks.forEach(bookmark => {
    if (!bookmark.cfi) return;
    let matchedSlot = null;
    for (const slot of slots) {
      try {
        if (cfiCompare.compare(bookmark.cfi, slot.startCfi) >= 0 &&
            cfiCompare.compare(bookmark.cfi, slot.endCfi) <= 0) {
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

  const readerRect = readerView.getBoundingClientRect();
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

    btn.style.bottom = `${Math.max(0, readerRect.bottom - slot.rect.bottom)}px`;
    if (slot.side === 'left') {
      btn.style.left = `${Math.max(0, slot.rect.left - readerRect.left)}px`;
    } else {
      btn.style.right = `${Math.max(0, readerRect.right - slot.rect.right)}px`;
    }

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
        await addNewBookmark({ startCfi: slot.startCfi, endCfi: slot.endCfi });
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
  let endCfi = null;
  let targetPage = currentComicPage;

  if (isCbz) {
    if (comicBookPages.length === 0) return;
    if (target && typeof target.page === 'number') {
      targetPage = target.page;
    }
    startCfi = targetPage.toString();
  } else if (target && target.startCfi && target.endCfi) {
    startCfi = target.startCfi;
    endCfi = target.endCfi;
  } else {
    if (!currentRendition) return;
    const location = currentRendition.currentLocation();
    if (!location || !location.start || !location.end) {
      return;
    }
    startCfi = location.start.cfi;
    endCfi = location.end.cfi;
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
  } else {
    try {
      const startRange = await currentBook.getRange(startCfi);
      const endRange = await currentBook.getRange(endCfi);
      const range = startRange.startContainer.ownerDocument.createRange();
      range.setStart(startRange.startContainer, startRange.startOffset);
      range.setEnd(endRange.endContainer, endRange.endOffset);

      const fragment = range.cloneContents();
      const div = document.createElement('div');
      div.appendChild(fragment);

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
      resolve();
    };
    transaction.onerror = event => reject(event.target.error);
  });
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

async function nextEpubPage(skipSave = false) {
  if (!currentRendition || (isNavigating && !skipSave)) return;

  const originalNavigating = isNavigating;
  isNavigating = true;
  try {
    let setFinished = false;
    const prelocation = currentRendition.currentLocation();
    const preStart = prelocation.start;
    const preEnd = prelocation.end;

    await currentRendition.next();

    // A small delay to allow the layout engine to settle.
    // This helps in some browsers where currentLocation() might
    // return the old value immediately after next() resolves.
    await new Promise(resolve => setTimeout(resolve, 100));

    const { start, end } = currentRendition.currentLocation();

    // Stuck detection: If the location hasn't changed, we are likely at a boundary
    // that epub.js cannot cross automatically due to rounding errors.
    if (preStart.cfi === start.cfi && preEnd.cfi === end.cfi) {
      const currentSection = currentRendition.manager.views.last().section;
      const nextSection = currentSection.next();
      if (nextSection) {
        await currentRendition.display(nextSection.href);
      } else {
        setFinished = true;
      }
    }

    if (!skipSave) {
      await saveLastLocation(setFinished);
    }
  } finally {
    isNavigating = originalNavigating;
  }
}

async function prevEpubPage(skipSave = false) {
  if (!currentRendition || (isNavigating && !skipSave)) return;

  const originalNavigating = isNavigating;
  isNavigating = true;
  try {
    await currentRendition.prev();
    if (!skipSave) {
      await saveLastLocation();
    }
  } finally {
    isNavigating = originalNavigating;
  }
}

async function nextCbzPage() {
  const nextPageNum = currentComicPage + pagesCurrentlyDisplayed;
  if (nextPageNum < comicBookPages.length) {
    await displayComicPage(nextPageNum);
  } else {
    await saveLastLocation(true); // Mark as finished
  }
}

async function prevCbzPage() {
  if (currentComicPage <= 0) return;
  await displayComicPage(currentComicPage - 1, true);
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
    if (should_move_to_next(event.key)) {
      nextCbzPage();
    } else {
      prevCbzPage();
    }
    break;
  case 'd':
    toggleDirection();
    break;
  case 's':
    toggleSpread();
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
      { key: '←', description: 'Previous page' },
      { key: '→', description: 'Next page' },
      { key: 'd', description: 'Toggle reading direction (LTR/RTL)' },
      { key: 's', description: 'Toggle split/rejoin for current page' },
      { key: 'm', description: 'Toggle Bookmarks' },
      { key: 'b', description: 'Add bookmark' },
      { key: 'B', description: 'Remove bookmark' },
      { key: '?', description: 'Show/hide this help' }
    ];
  } else { // epub
    shortcuts = [
      { key: '←', description: 'Previous page' },
      { key: '→', description: 'Next page' },
      { key: '↑', description: 'Increase font size' },
      { key: '↓', description: 'Decrease font size' },
      { key: 'f', description: 'Toggle font (serif/sans-serif)' },
      { key: 'd', description: 'Toggle dark mode' },
      { key: 'm', description: 'Toggle TOC/Bookmark' },
      { key: 'b', description: 'Add bookmark' },
      { key: 'B', description: 'Remove bookmark' },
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
      (!currentRendition && currentBookType !== 'cbz')) {
    return;
  }
  event.stopPropagation();

  // Delegate to mode-specific handlers
  if (currentBookType === 'cbz') {
    await handleCbzKeyPress(event);
  } else {
    await handleEpubKeyPress(event);
  }
}

async function handleFileOpen() {
  if (!window.showOpenFilePicker) {
    alert('File System Access API is not supported in this browser.');
    return;
  }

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

    const promises = fileHandles.map(async (fileHandle) => {
      const file = await fileHandle.getFile();
      if (file.name.endsWith('.epub')) {
        return storeBook(file);
      } else if (file.name.endsWith('.cbz')) {
        return storeComicBook(file);
      } else {
        console.warn(`Unsupported file type: ${file.name}`);
      }
    });

    await Promise.all(promises);
    displayBooks();
  } catch (err) {
    if (err.name === 'AbortError') {
      // User cancelled the file picker
      return;
    }
    console.error('Error opening files:', err);
  }
}

async function calculateSha256Hash(data) {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hexHash = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return `SHA-256:${hexHash}`;
}

function storeBook(file) {
  return new Promise(async (resolve, reject) => {
    try {
      const name = file.name;
      const data = await file.arrayBuffer();
      const bookInstance = ePub(data);
      const coverUrl = await bookInstance.coverUrl();
      let coverImage = null;

      if (coverUrl) {
        const response = await fetch(coverUrl);
        const originalBlob = await response.blob();
        coverImage = await resizeImageBlob(originalBlob);
        URL.revokeObjectURL(coverUrl); // Clean up blob URL
      }

      const book = { name, data, type: 'epub' };
      const contentHash = await calculateSha256Hash(data);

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

async function storeComicBook(file) {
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
      const contentHash = await calculateSha256Hash(book.data);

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

  const tagsById = new Map(tagEditorState.allTags.map(t => [t.id, t]));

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
  const tagName = input.value.trim().toLowerCase();
  if (!tagName) return;

  // Check if tag already exists
  const existingTag = tagEditorState.allTags.find(t => t.name === tagName);
  if (existingTag) {
    tagEditorState.currentTagIds.add(existingTag.id);
    input.value = '';
    renderTagsInEditor();
    return;
  }

  // Tag doesn't exist, create it
  const transaction = db.transaction([STORE_TAGS_NAME], 'readwrite');
  const request = transaction.objectStore(STORE_TAGS_NAME).add({ name: tagName });

  request.onsuccess = (event) => {
    const newTagId = event.target.result;
    tagEditorState.allTags.push({ id: newTagId, name: tagName });
    tagEditorState.currentTagIds.add(newTagId);
    input.value = '';
    populateTagFilter(); // Refresh the filter dropdown
    renderTagsInEditor();
  };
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

async function exportAsEpub(bookId) {
  const notification = document.createElement('div');
  notification.id = 'toast-notification';
  notification.textContent = 'Starting EPub export. This may take a moment...';
  document.body.appendChild(notification);

  // Helper to get image dimensions
  const getImageDimensions = (imageFile) => {
    return new Promise((resolve, reject) => {
      if (!imageFile) return resolve({ width: 0, height: 0 });
      imageFile.async('blob').then(blob => {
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
  };

  try {
    // 1. Get Book Data and Metadata
    const book = await getFromDB(STORE_BOOKS_NAME, bookId);
    const metadata = await getFromDB(STORE_METADATA_NAME, bookId) || {};
    if (!book || !book.data) {
      throw new Error('Book data not found.');
    }
    const bookName = book.name.replace(/\.cbz$/i, "");

    // 2. Read CBZ and User Settings
    const zip = await JSZip.loadAsync(book.data);
    const imageFiles = Object.values(zip.files).filter(file =>
      !file.dir && /\.(jpe?g|png|gif|webp)$/i.test(file.name)
    ).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    if (imageFiles.length === 0) {
      throw new Error("No images found in the CBZ file.");
    }

    const pageDirection = (metadata && metadata.direction === 'ltr') ? 'ltr' : 'rtl';
    const soloExceptions = new Set(metadata.soloPageExceptions || []);
    const epubZip = new JSZip();

    // 3. Generate EPUB Structure
    // a. mimetype file (must be first and uncompressed)
    epubZip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

    // b. META-INF/container.xml
    const containerXml = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;
    epubZip.file('META-INF/container.xml', containerXml);

    // Determine viewport from the first page
    const firstPageDimensions = await getImageDimensions(imageFiles[0]);
    const viewBoxWidth = firstPageDimensions.width;
    const viewBoxHeight = firstPageDimensions.height;

    // c. OEBPS/Text/style.css
    const styleCss = `
body {
    color: #000;
    background: #FFF;
    top: 0;
    left: 0;
    margin: 0;
    padding: 0;
    width: ${viewBoxWidth}px;
    height: ${viewBoxHeight}px;
    text-align: center;
}
img {
  position: absolute;
  margin:0;
  padding:0;
  z-index:0;
  object-fit: contain;
}`;
    epubZip.file('OEBPS/Text/style.css', styleCss);

    const imageItems = [];
    const xhtmlItems = [];
    const spineItems = [];
    const tocListItems = [];

    // d. Process images and create XHTML files
    var side1 = 'right';
    var side2 = 'left';
    if (pageDirection === 'ltr') {
      side1 = 'left';
      side2 = 'right';
    }
    var side = side2;

    for (let i = 0; i < imageFiles.length; i++) {
      const imageFile = imageFiles[i];
      const pageNum = i + 1;
      const imageExt = imageFile.name.split('.').pop().toLowerCase();
      const imageMime = `image/${imageExt === 'jpg' ? 'jpeg' : imageExt}`;
      const imagePath = `OEBPS/Images/page_${pageNum}.${imageExt}`;
      const xhtmlPath = `OEBPS/Text/page_${pageNum}.xhtml`;

      const dimensions = await getImageDimensions(imageFile);
      const topOffset = (viewBoxHeight - dimensions.height) / 2;
      const leftOffset = (viewBoxWidth - dimensions.width) / 2;

      // Add items for manifest
      imageItems.push(`<item id="img_${pageNum}" ` +
                      `href="Images/page_${pageNum}.${imageExt}" ` +
                      `media-type="${imageMime}"/>`);
      xhtmlItems.push(`<item id="page_${pageNum}" ` +
                      `href="Text/page_${pageNum}.xhtml" ` +
                      `media-type="application/xhtml+xml"/>`);

      // Add item for spine
      let spineItem = `<itemref idref="page_${pageNum}"`;
      if (soloExceptions.has(i)) { // 'i' is the 0-based index
        side = side2;
      }
      spineItem += ` properties="rendition:page-spread-${side}"`;
      side = (side === side1) ? side2 : side1;

      spineItem += ` />`;
      spineItems.push(spineItem);

      // Add item for TOC
      tocListItems.push(`<li><a href="Text/page_${pageNum}.xhtml">` +
                        `Page ${pageNum}</a></li>`);

      // Add image file to the new zip
      const imageBlob = await imageFile.async('blob');
      epubZip.file(imagePath, imageBlob);

      // Create and add XHTML file
      const xhtmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"
      xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
<head>
  <title>Page ${pageNum}</title>
  <link href="style.css" type="text/css" rel="stylesheet"/>
  <meta name="viewport" content="width=${viewBoxWidth}, height=${viewBoxHeight}"/>
</head>
<body>
  <img src="../Images/page_${pageNum}.${imageExt}" alt="Page ${pageNum}"
       style="width:${dimensions.width}px; height:${dimensions.height}px; ` +
            `top:${topOffset}px; left:${leftOffset}px;"/>
</body>
</html>`;
      epubZip.file(xhtmlPath, xhtmlContent);
    }

    const now_iso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

    // e. OEBPS/content.opf
    const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book-id"
         version="3.0" prefix="rendition: http://www.idpf.org/2013/rendition/">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"
            xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>${bookName}</dc:title>
    <dc:creator>LER Export</dc:creator>
    <dc:language>en</dc:language>
    <dc:identifier id="book-id">urn:uuid:${crypto.randomUUID()}</dc:identifier>
    <meta property="dcterms:modified">${now_iso}</meta>
    <meta property="rendition:layout">pre-paginated</meta>
    <meta property="rendition:orientation">auto</meta>
    <meta property="rendition:spread">auto</meta>
    <meta name="cover" content="img_1" />
    <opf:meta name="fixed-layout" content="true"/>
    <opf:meta name="original-resolution" content="${viewBoxWidth}x${viewBoxHeight}"/>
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
    epubZip.file('OEBPS/content.opf', contentOpf);

    // f. OEBPS/toc.xhtml
    const tocXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head>
    <title>${bookName}</title>
  </head>
  <body>
    <nav epub:type="toc" id="toc">
      <h2>${bookName}</h2>
      <ol>
        ${tocListItems.join('\n        ')}
      </ol>
    </nav>
  </body>
</html>`;
    epubZip.file('OEBPS/toc.xhtml', tocXhtml);


    // 4. Create EPUB ZIP and Trigger Download
    const blob = await epubZip.generateAsync({
      type: 'blob',
      mimeType: 'application/epub+zip'
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = bookName + ".epub";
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
  ['soloPageExceptions', (value) => Array.isArray(value) && value.every(item => typeof item === 'number')]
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
      const localMeta = localHashMap.get(hash);

      if (localMeta && importedMeta) {
        const localTimestamp = localMeta.lastReadTimestamp || 0;
        const importedTimestamp = importedMeta.lastReadTimestamp || 0;

        if (importedTimestamp > localTimestamp) {
          let hasValidChanges = false;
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

          if (hasValidChanges) {
            updateStore.put(localMeta);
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

  const bookInstance = ePub(book.data);
  const url = await bookInstance.coverUrl();
  if (!url) return null;
  try {
    const response = await fetch(url);
    const originalBlob = await response.blob();
    return await resizeImageBlob(originalBlob);
  } finally {
    URL.revokeObjectURL(url);
  }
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

        const downloadLink = document.createElement('a');
        downloadLink.href = '#';
        downloadLink.textContent = 'Download';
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

        menu.appendChild(menuContent);

        menu.addEventListener('click', (event) => {
          event.stopPropagation();
          menuContent.classList.toggle('show-menu');
        });

        deleteLink.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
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

async function openComicBook(bookRecord, metadata) {
  soloPageExceptions = ((metadata && metadata.soloPageExceptions)
                        ? metadata.soloPageExceptions
                        : []);
  comicInfoPageLayouts = new Map(); // Clear for new book

  elementStyle('book-management').display = 'none';
  const readerView = document.getElementById('reader-view');
  readerView.style.display = 'block';
  readerView.classList.add('comic-mode'); // Add class to hide epub controls
  hideControls();
  updateTrcGroupVisibility();

  window.addEventListener('keydown', handleKeyPress);
  addMouseHandler(readerView);

  let title = bookRecord.name || '';
  document.getElementById('book-title-display').textContent =
    title.replace(/\.(cbz|epub)$/i, ''); // Use filename as default, remove extension

  const zip = await JSZip.loadAsync(bookRecord.data);

  // Look for ComicInfo.xml
  const comicInfoFile = Object.values(zip.files)
        .find(file => file.name.toLowerCase().endsWith('comicinfo.xml'));
  let directionFromComicInfo = 'rtl'; // Default

  if (comicInfoFile) {
    const xmlString = await comicInfoFile.async('string');
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlString, "text/xml");
    const title = xmlDoc.getElementsByTagName('Title')[0]?.textContent;
    if (title) {
      document.getElementById('book-title-display').textContent = title;
    }
    const direction = xmlDoc.getElementsByTagName('ReadingDirection')[0]?.textContent;
    if (direction && direction.toLowerCase() !== 'righttoleft') {
      directionFromComicInfo = 'ltr';
    }

    // Parse page layout information
    const pagesElement = xmlDoc.getElementsByTagName('Pages')[0];
    if (pagesElement) {
      const pageElements = pagesElement.getElementsByTagName('Page');
      for (let i = 0; i < pageElements.length; i++) {
        const pageElement = pageElements[i];
        const imageAttribute = pageElement.getAttribute('Image');
        const doublePageAttribute = pageElement.getAttribute('DoublePage');

        if (imageAttribute && doublePageAttribute === 'true') {
          comicInfoPageLayouts.set(imageAttribute, 'double');
        }
      }
    }
  }

  // Set direction based on priority: 1. Saved Metadata, 2. ComicInfo, 3. Default
  if (metadata && metadata.direction) {
    currentBookDirection = metadata.direction;
  } else {
    currentBookDirection = directionFromComicInfo;
  }

  document.getElementById('reader-view').dataset.direction = currentBookDirection;
  updateDirectionButton();

  const slider = document.getElementById('progress-slider');
  const currentLabel = document.getElementById('progress-current-label');
  const totalLabel = document.getElementById('progress-total-label');

  currentSliderInputHandler = () => {
    const pageNum = parseInt(slider.value, 10);
    displayComicPage(pageNum, true);
  };
  slider.addEventListener('input', currentSliderInputHandler);

  comicBookPages = Object.values(zip.files).filter(file =>
    !file.dir && /\.(jpe?g|png|gif|webp)$/i.test(file.name)
  ).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  slider.max = comicBookPages.length - 1;
  totalLabel.textContent = comicBookPages.length;
  updateProgressBookmarkMarkers();

  // Now that comicBookPages is populated,
  // resolve filenames to indices for comicInfoPageLayouts
  const resolvedComicInfoPageLayouts = new Map();
  comicBookPages.forEach((file, index) => {
    if (comicInfoPageLayouts.get(file.name)) {
      resolvedComicInfoPageLayouts.set(index, comicInfoPageLayouts.get(file.name));
    }
  });
  comicInfoPageLayouts = resolvedComicInfoPageLayouts;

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

function computeComicPageLayout(pageNumber, page1Dims, page2Dims, viewerDims) {
  // 1. Level 1: Manual User Override (Highest Priority)
  if (soloPageExceptions.includes(pageNumber)) {
    return 'single';
  }
  // Edge cases: Cover page or no next page always single
  if (pageNumber === 0 || !page2Dims) {
    return 'single';
  }
  // 2. Level 2: Explicit Metadata from ComicInfo.xml (Second Priority)
  if (comicInfoPageLayouts.get(pageNumber) === 'double') {
    return 'double';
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
      i > 0 &&
      i + 1 < comicBookPages.length &&
      !soloPageExceptions.includes(i) &&
      (comicInfoPageLayouts.get(i) === 'double' || isLandscape)
    );
    const step = canPair ? 2 : 1;
    if (i + step > pageNumber) {
      return i;
    }
    i += step;
  }
  return pageNumber;
}

async function displayComicPage(pageNumber, alignToSpread = false) {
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
    const spreadToggleButton = document.getElementById('spread-toggle');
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
    spreadToggleButton.textContent = 'Split';

    const isSoloException = soloPageExceptions.includes(targetPage);
    if (isSoloException) {
      readerView.classList.add('show-spread-toggle');
      spreadToggleButton.textContent = 'Rejoin';
    }
    updateTrcGroupVisibility();


    const filesToRender = [];
    if (layout === 'double') {
      filesToRender.push(page1File, page2File);
      pagesCurrentlyDisplayed = 2;
      readerView.classList.add('show-spread-toggle');
    } else {
      filesToRender.push(page1File);
      pagesCurrentlyDisplayed = 1;
    }

    const imagePromises = filesToRender.map(file => file.async('blob')
                                            .then(blob => URL.createObjectURL(blob)));
    const imageUrls = await Promise.all(imagePromises);

    if (taskId !== currentCbzTaskId) {
      imageUrls.forEach(url => URL.revokeObjectURL(url));
      return;
    }

    viewer.innerHTML = ''; // Clear previous content
    viewer.style.display = 'flex'; // Use flexbox for layout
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

    // Calculate the total dimensions of the spread
    const totalWidth = allDims.reduce((sum, dim) => sum + dim.width, 0);
    const maxHeight = Math.max(...allDims.map(dim => dim.height));

    // Calculate the scale factor to fit the spread in the viewer
    const viewerWidth = viewer.clientWidth;
    const viewerHeight = viewer.clientHeight;
    const scale = Math.min(viewerWidth / totalWidth, viewerHeight / maxHeight);

    // Apply the calculated dimensions to each image
    allDims.forEach((dim, index) => {
      imageElements[index].style.width = `${dim.width * scale}px`;
      imageElements[index].style.height = `${dim.height * scale}px`;
    });


    if (currentBookDirection === 'rtl') {
      Array.from(fragment.children).reverse().forEach(child => viewer.appendChild(child));
    } else {
      viewer.appendChild(fragment);
    }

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

function openRendition(bookData, metadata) {
  // Reset settings to default before applying book-specific ones
  currentFontSize = 100;
  currentLineHeight = 1.5;
  currentFont = 'sans-serif';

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
  }

  document.getElementById('font-size-value').textContent = currentFontSize + '%';
  document.getElementById('line-height-value').textContent = currentLineHeight;

  const cfi = metadata ? metadata.lastLocation : null;
  currentStableEpubCfi = cfi || null;
  pendingEpubRestoreCfi = null;

  elementStyle('book-management').display = 'none';
  const readerView = document.getElementById('reader-view');
  readerView.style.display = 'block';
  hideControls();

  window.addEventListener('keydown', handleKeyPress);
  addMouseHandler(readerView);

  currentBook = ePub(bookData);

  currentBook.loaded.metadata.then(meta => {
    document.getElementById('book-title-display').textContent = meta.title;
    currentBookLanguage = meta.language || 'en-US'; // Store the book's language
  });

  currentBook.ready.then(async () => {
    currentBookLocationsPromise = currentBook.locations.generate();
    currentBookDirection = currentBook.packaging.metadata.direction || 'ltr';
    document.getElementById('reader-view').dataset.direction = currentBookDirection;

    const renderOptions = {
      width: '100%',
      height: '100%'
    };

    const isPrePaginated = currentBook.packaging.metadata.layout === 'pre-paginated';
    if (isPrePaginated) {
      renderOptions.layout = 'pre-paginated';
    }

    currentRendition = currentBook.renderTo('viewer', renderOptions);
    currentRendition.onResized = (size, epubcfi) => {
      currentRendition.emit('resized', {
        width: size.width,
        height: size.height
      }, epubcfi);
      const targetCfi = epubcfi || pendingEpubRestoreCfi || currentStableEpubCfi ||
        (currentRendition.location && currentRendition.location.start &&
         currentRendition.location.start.cfi);
      if (targetCfi) {
        scheduleEpubResizeRestore(targetCfi, false);
      }
    };

    const slider = document.getElementById('progress-slider');
    const currentLabel = document.getElementById('progress-current-label');
    const totalLabel = document.getElementById('progress-total-label');

    currentSliderInputHandler = () => {
      const cfi = currentBook.locations.cfiFromLocation(slider.value);
      gotoCFI(cfi);
    };
    slider.addEventListener('input', currentSliderInputHandler);

    await currentBookLocationsPromise; // Ensure locations are generated
    slider.max = currentBook.locations.total - 1;
    totalLabel.textContent = currentBook.locations.total - 1;
    updateProgressBookmarkMarkers();

    currentRendition.on('relocated', (location) => {
      const currentLocation = currentBook.locations.locationFromCfi(location.start.cfi);

      if (currentLocation < 0) {
        console.log(`cannot happen ${currentLocation} < 0`);
      }
      slider.value = currentLocation;

      const percentage = currentBook.locations.percentageFromCfi(location.start.cfi);
      if (percentage !== null && !isNaN(percentage)) {
        currentLabel.textContent =
          `(${(percentage * 100).toFixed(0)}%) ${currentLocation}`;
      } else {
        currentLabel.textContent = currentLocation;
      }

      // --- Manual Spread Handling for Pre-paginated Books ---
      if (isPrePaginated) {
        const section = currentBook.spine.get(location.start.index);
        // For pages that are manually split, force a single page view.
        // Otherwise, allow the rendition to automatically handle spreads.
        if (section && section.properties &&
            section.properties.includes('page-spread-center')) {
          currentRendition.spread('none');
        } else {
          currentRendition.spread('auto');
        }
      }

      if (!isNavigating && document.visibilityState !== 'hidden' &&
          !pendingEpubRestoreCfi) {
        // Reset TTS chunks when user manually relocates
        if (!isAutoReading) {
          currentChunks = [];
          currentChunkIndex = 0;
        }
        saveLastLocation();
      }
      updatePageBookmarkIndicators();
    });

    currentRendition.on('rendered', (section, renderedView) => {
      const view = renderedView || currentRendition.manager.views.last();
      if (view && view.iframe) {
        const iframeWin = view.iframe.contentWindow;
        const iframeDoc = iframeWin.document;
        iframeWin.addEventListener('keydown', handleKeyPress);
        addMouseHandler(iframeWin);
        iframeDoc.addEventListener('touchstart', handleContentTouchStart, { passive: true });
        iframeDoc.addEventListener('touchend', (event) => handleContentTouchEnd(event, view.iframe));
        iframeDoc.addEventListener('click', handleContentMouseClick);
        iframeWin.focus();
      }
    });

    // Apply themes that might have been set before rendition was ready
    currentRendition.themes.fontSize(currentFontSize + '%');
    currentRendition.themes.override('line-height', currentLineHeight);
    applyFont();
    if (isDarkMode) {
      currentRendition.themes.override('color', '#e0e0e0');
      currentRendition.themes.override('background', '#121212');
    }
    updateTrcGroupVisibility();

    if (cfi) {
      await gotoCFI(cfi);
    } else {
      await currentRendition.display();
    }

    await saveLastLocation();
  });
}
