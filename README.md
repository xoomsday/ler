# Local Ebook Reader (ler)

## Goal

The Local Ebook Reader (ler) is a minimalist Progressive Web App (PWA)
designed for a completely local, offline-first reading experience. You
add EPUB and CBZ files from your device directly into your browser's
local storage (`IndexedDB`) and read them there—not a single bit of
your books, bookmarks, tags, or reading progress ever leaves the device
running the browser. There are no accounts, no cloud storage, and no
server-side processing; once the static HTML, CSS, and JavaScript files
are cached on your first visit, everything runs locally and offline.

The core philosophy is to keep the application simple and transparent,
using vanilla JavaScript, HTML, and CSS without heavy frameworks.

## Current Features

*   **Strictly Local, Offline-First PWA**: Install to your home screen
    and read completely offline after the initial visit. All book files,
    cover thumbnails, bookmarks, tags, and reading progress live
    exclusively inside your browser's local `IndexedDB`—nothing is ever
    uploaded to a server or leaves the machine running the browser.
*   **EPUB and CBZ Support**: Read both standard e-books and comic book
    archives.
*   **Advanced Comic Reader View**:
    *   **Dynamic Page Scaling**: To maximize screen real estate, the
      reader uses a JavaScript-based calculation to display one or two
      pages at a time. It analyzes the window's aspect ratio and the
      pages' dimensions to scale the content to fit the screen
      perfectly, minimizing wasted space. This calculation is re-run
      automatically whenever the window is resized.
    *   **Fit-Height Horizontal Pan Mode**: A device-local toolbar
      toggle (and the `h` keyboard shortcut) scales pages to fill the
      full screen height on narrow portrait screens, starting on the
      reading-direction edge (right side in RTL, left side in LTR).
      Advancing via the edge buttons, horizontal swipes, or keyboard
      smoothly pans across overlapping horizontal stops (2 stops on
      typical manga pages, more on wide double-page scans) before
      turning to the next page, and stepping backward reverses through
      the stops seamlessly.
    *   **In-App Pinch-Zoom & Pan**: In CBZ view (both fullscreen and
      normal/standalone modes), two-finger pinch (or `Ctrl`+wheel /
      trackpad pinch on desktop) and double-tap zoom smoothly up to
      `4×` anchored to the gesture point, with free 1-finger (or mouse)
      2D panning while keeping edge page-turn buttons, controls, and
      bookmark dog-ears pinned to the screen edges. Pinching back to
      `1×`, double-tapping again, pressing `0`, or turning the page
      resets zoom cleanly.
    *   **Manual Spread Control**: A compact pictogram pill (and the `s`
      keyboard shortcut) lets you manually override automatic spread
      layout in landscape view. On pairable portrait pages, it cycles
      through four states: paired spread, solo centered, solo aligned
      to the latter half (virtual blank before), and solo aligned to
      the earlier half (virtual blank after). On inherently solo
      portrait pages (such as the cover, the last page, or a page
      before a wide double-page scan), it cycles through center,
      latter, and earlier. Wide scans and portrait viewports stay
      centered automatically.
    *   **Intelligent Title Display**: The reader displays the book's
      title from its internal `ComicInfo.xml` file. If no title is
      found, it intelligently falls back to using the book's original
      filename (with the file extension removed).
*   **ComicInfo.xml & `ler-metadata.json` Support**: For CBZ files, the
    application parses an embedded `ComicInfo.xml` file to set the
    reading direction (Left-to-Right or Right-to-Left), seed solo/wide
    spread pages (`DoublePage="true"`), and populate the `☰` Table of
    Contents drawer from `<Page Bookmark="..."/>` entries. Optional
    `ler-metadata.json` entries preserve solo half-spread alignments
    and compatible content hashes across devices.

*   **Modern Book Management**:
    *   **Grid View**: Displays your library as a grid of book tiles,
      each showing a cover thumbnail, title, and progress bar.
    *   **Add Local Books**: Import EPUB or CBZ files from your local
      device directly into your browser's local library with the `+`
      button (nothing is sent over the network). Multiple files can be
      selected and added at once. Selected files are checked against
      your existing library (by SHA-256 content hash and CBZ
      `compatibleHashes`, as well as duplicates within the same
      selection); when duplicates are found, a confirmation modal lists
      every picked file and skips duplicates by default unless you
      explicitly check them to add copies anyway.
    *   **Cover Thumbnails**: Automatically extracts and displays a
      resized thumbnail of the book's cover for quick identification.
    *   **Reading Progress**: A progress bar on each tile shows your
      current position in the book.
    *   **Book States**: Each book is automatically tracked with one of
      three states, shown as an overlay on the cover:
        *   **Unread**: A newly added book.
        *   **Reading**: A book you have started reading.
        *   **Finished**: A book you have read to the end.
    *   **Filtering, Searching, and Sorting**:
        *   Filter your library by any combination of states (e.g.,
          only "Reading" and "Finished" books) or by tags.
        *   Narrow the library ad-hoc with the `🔍` title search (or
          press `/` in the library view) to show books whose titles
          partially match a case-insensitive string.
        *   Sort books by title (with version-aware sorting for series)
          or by the last time they were read.
    *   **Tagging System**:
        *   Create, rename, and delete tags directly from the
          `Edit Tags...` modal (at the bottom of the `Tag` filter
          dropdown), showing each tag's book count.
        *   Assign multiple tags to a book.
        *   Filter the library by one or more tags, or select `Untagged`
          (alone or combined with tags) to include books without any tag.
    *   **Bulk Operations**:
        *   Enter "selection mode" by long-pressing on a book or
          choosing `Select Books` from the bookshelf `⋮` menu.
        *   Select multiple books to perform actions on them
          simultaneously.
        *   Bulk delete selected books.
        *   Bulk change the reading state (Unread, Reading, Finished)
          of selected books.
        *   Bulk add/remove tags on selected books (including creating
          and applying a new tag inline via `+ New tag...`).
    *   **Book Actions**: A hamburger menu on each tile allows you to:
        *   **Delete** the book from your library.
        *   **Update ComicInfo**: For CBZ files (also shown as a save
          icon in the CBZ reader toolbar whenever there are unsaved
          direction, spread/alignment, or ToC edits), updates (or
          creates) `ComicInfo.xml` and `ler-metadata.json` in place
          with your saved reading direction, manual spread splits and
          solo alignments, ToC-marked bookmarks (graduating them into
          `ComicInfo.xml` while leaving personal bookmarks untouched),
          and removed ToC entries. Previous content hashes are recorded
          in `compatibleHashes` so progress sync remains compatible
          with earlier copies of the file on other devices.
        *   **Export CBZ / Export EPub**: Save the book file from your
          library back to your device.
        *   **Export as EPub**: For CBZ files, this option converts the
          comic into a standards-compliant, pre-paginated EPUB 3 file.
          The conversion respects the user's saved settings for page
          progression direction (LTR/RTL), manual spread splits and
          solo alignments (`page-spread-center`/`left`/`right`), and
          Table of Contents entries from `ComicInfo.xml` and ToC-marked
          bookmarks.
        *   **Reset the state** manually to Unread, Reading, or
          Finished.
    *   **Progress Export / Import**: Export and import reading
      progress and per-book metadata across devices as JSON, matching
      books by SHA-256 content hash as well as `compatibleHashes` when
      a CBZ's metadata has been updated.
    *   **Local Storage**: Book files and user metadata are stored
      persistently in the browser's IndexedDB.
*   **Reader View**:
    *   **Remembers Your Place**: The application automatically saves
      your last reading position on every page turn and returns you to
      it when you reopen a book.
    *   **EPUB Navigation**: Direct CFI, TOC, and fraction-based jumping
        via `foliate-js`, with RTL, `vertical-rl`, and pre-paginated
        spread support and automatic position preservation across window
        resizes.
    *   **Per-Book Display Settings**:
        *   **For EPUBs**: Font size, line height, and font face
          (serif/sans-serif) are saved for each book individually. Newly
          opened EPUBs automatically adopt the majority display settings
          from already-configured books on your bookshelf, matching your
          preferred scale and device resolution. A compact `⚙` menu in
          the reader toolbar also provides per-book overrides for page
          direction (Auto/LTR/RTL), writing mode (Auto/Horizontal/Vertical),
          and alignment reset (start) for poorly formatted EPUBs (not
          copied to other books), plus a device-local **Columns / tiers**
          selector (`Auto`/`Single`/`Double`) for reflowable layouts.
        *   **For Comics**: The user's preferred reading direction and
          any manual spread splits and solo alignments are saved for
          each comic individually.
    *   **Dark Mode & Fullscreen**: Toggle dark mode or fullscreen from
      both the bookshelf `⋮` menu and the reader toolbar (available in
      both EPUB and CBZ views). Dark mode is saved globally, and
      fullscreen state persists when switching between the bookshelf and
      reader.
    *   **EPUB Rendering**: Opens and displays EPUB files using the
      `foliate-js` library.
    *   **Table of Contents (TOC) & Bookmarking**: Create, rename
      inline (`✎`), delete, and navigate to bookmarks in both EPUB
      (with text snippets) and CBZ (with page labels and live page
      thumbnails, including hover/long-press previews) views. For CBZ
      files, individual bookmarks can be toggled as draft **ToC**
      entries so they appear alongside `ComicInfo.xml` chapters in the
      `☰` Table of Contents drawer (which also offers an `Edit` mode to
      remove or restore baked ToC entries before running **Update
      ComicInfo**). A clickable dog-ear icon at the bottom outer corner
      of each visible page (matching the displayed side on spreads and
      aligned solo pages) indicates bookmarked pages and toggles them
      directly. When the reader controls are shown, clickable red `▲`
      bookmark markers appear below the progress slider, while subtle
      width-adaptive ToC ticks (`|`) and jump history markers (`▼`/`▽`)
      appear above it. A unified overlay lets you switch between TOC
      and Bookmarks without closing the drawer.
    *   **Jump Back / Forward History**: Session-only browser-style `↩`
      and `↪` toolbar buttons (and `Alt+←` / `Alt+→`) let you step back
      and forward after non-sequential jumps (TOC, bookmarks, internal
      EPUB links, or progress-slider scrubs), with clickable markers
      (`▼` back, `▽` forward) above the progress slider.
    *   **End-of-Book Adjacent Books Overlay**: Turning past the final
      page of a CBZ or EPUB marks it `Finished` and opens a modal
      showing the book in context among adjacent titles sorted
      naturally (ignoring active bookshelf filters), complete with
      cover thumbnails and state badges, so you can jump straight into
      the next volume in a series.
    *   **Immersive Reader Interface**:
        *   **Auto-Hiding Controls**: To minimize distractions, the top
          control bar hides immediately when turning pages (via edge
          buttons, swipes, or arrow keys) and auto-fades on desktop
          after your pointer leaves the bar (staying open while hovered
          and reappearing when moving to the top 1/5 or clicking
          content). On touch devices, tapping the top 1/5 keeps the
          controls open with no timer until you tap the page or turn a
          page.
        *   **Book Title Display**: The title of the current book is
          shown in the center of the top control bar.
        *   **Intuitive Display Controls**: Font size, line height, and
          font face are managed with "pill" shaped controls that always
          show the current value.
        *   **Progress Indicator**: A progress indicator is now
          displayed, showing the current page number and total pages
          for CBZ files, and the percentage completed for EPUB files.
        *   **Dynamic Help**: A help screen showing keyboard shortcuts
          can be brought up at any time by pressing the `?` key. The
          content of this screen is context-aware, showing only the
          shortcuts relevant to the current view (EPUB or CBZ).
    *   **Text-to-Speech (TTS)**:
        *   **Granular Control**: Adjust speech rate and pitch to suit
          your preference.
        *   **Robust Reading**: Uses intelligent text chunking to avoid
          browser buffer limits on long pages.
        *   **Automatic Page Turning**: Automatically turns to the next
          page and continues reading seamlessly.
        *   **Ruby/Furigana Support**: Intelligently handles `<ruby>`
          tags and maintains a cache to remember pronunciations for
          words even when omitted in later occurrences.
        *   **Screen Wake Lock**: Keeps the display awake while TTS is
          actively speaking (releasing on pause, stop, or reader close)
          so screen timeout does not interrupt reading aloud.
    *   **Keyboard Navigation**:
        *   **For All Views**:
            *   `ArrowLeft` / `ArrowRight`: Turn page left / right.
            *   `Space` / `Backspace`: Next / previous page.
            *   `Alt+←` / `Alt+→`: Jump back / forward through recent
              jump history.
            *   `d`: Toggle **d**ark mode.
            *   `.`: Show/hide reader controls.
            *   `Esc`: Close open reader overlay or menu.
            *   `q` / `Q`: Close reader (return to library).
            *   `?`: Show or hide the keyboard shortcuts help screen.
        *   **For EPUB Reader**:
            *   `ArrowUp` / `+` / `=`: Increase the font size.
            *   `ArrowDown` / `-` / `_`: Decrease the font size.
            *   `[` / `]`: Decrease or increase the line spacing.
            *   `0`: Reset font size, line spacing, and font face.
            *   `f`: Toggle **f**ont (serif/sans-serif).
            *   `m`: Toggle TOC/**m**enu overlay.
            *   `b`: Add **b**ookmark at current location.
            *   `B`: Remove **b**ookmark(s) on the current screen.
        *   **For Comic Reader**:
            *   `s`: Cycle **s**pread layout (paired / solo center /
              left / right).
            *   `h`: Toggle fit-to-**h**eight horizontal pan mode.
            *   `0`: Reset CBZ zoom to `1×`.
            *   `m`: Toggle Bookmarks overlay.
            *   `b`: Add **b**ookmark at current page (latter page in a
              spread).
            *   `B`: Remove **b**ookmark(s) on the current screen.
    *   **Interactive Content**: The main content area of the book is
      fully interactive, allowing you to click on hyperlinks within
      the EPUB text (e.g., in a table of contents page).
    *   **Touch & Mouse Navigation**:
        *   Click or tap the viewport-scaled `‹` and `›` buttons on the
          left and right edges of the screen to turn pages without
          opening the top control bar.
        *   On touch devices, swipe horizontally with live finger-drag
          feedback and slide-in transitions to turn pages matching the
          book's reading direction (right-to-left to advance in LTR
          books; left-to-right to advance in RTL books).
        *   Move the mouse into the top edge (top 1/5), click on the
          book's main content area with a mouse, or tap near the top
          edge (top 1/5) of the screen on touch devices (but not on a
          link) to show the navigation controls.
    *   **Close Reader**: Return to the book management view.

## How to Use

1.  **Serve the Directory**: This application must be served from a web
    server (even a local one) for the Service Worker and other features
    to work correctly. A simple server can be run with `python3 -m
    http.server` or a similar tool.
2.  **Open the Application**: Navigate to `LocalEbookReader.html` in your
    browser.
3.  **Add Books**: Click the `+` button in the top pane and select one
    or more `.epub` or `.cbz` files from your device to store them in
    your browser's local library. They will appear in the book grid.
4.  **Read a Book**: Click on a book's tile. It will open to your last
    read position.
5.  **Manage Books**: Use the filter, `🔍` title search, and sort
    controls in the top pane to organize your library. Use the hamburger
    menu on a book tile to delete it or change its state.
6.  **Navigate**:
    *   **Keyboard**: Use the `ArrowLeft` and `ArrowRight` keys.
    *   **Touch/Mouse**: Click/tap the `‹` and `›` buttons on the screen
      edges.
7.  **Show Controls**: Move your mouse, click the book's content, or tap
    near the top edge of the screen on touch devices.
8.  **Adjust Display (EPUB)**: Use the on-screen pill controls to
    adjust font size, line height, and font face, or use the
    corresponding keyboard shortcuts (`+`/`-`/`[`/`]`/`f`). Press `0`
    to reset.
9.  **Adjust TTS**: Use the controls in the TTS pill to adjust speech
    rate and pitch.
10. **Adjust Display (Comic)**: Use the on-screen pill controls to
    toggle reading direction (LTR/RTL), switch between Fit-Page and
    Fit-Height horizontal pan (`h`), or cycle spread layout (paired /
    solo center / left / right, `s`).
11. **Use TOC/Bookmarks**: Click the `☰` (Table of Contents, EPUB and
    CBZ with ToC entries) or `🔖` (Bookmarks, EPUB and CBZ) buttons to
    access those features, and `↩` / `↪` (or `Alt+←` / `Alt+→`) to jump
    back and forward after non-sequential jumps.
12. **Close or Continue**: Turning past the last page opens an overlay
    with adjacent titles so you can continue directly to the next book
    or return to the library. Click the `X` button at any time to
    return to the book grid; your position is saved automatically.

## Technology Stack

*   **Frontend**: Vanilla JavaScript (ES6+), HTML5, CSS3
*   **Storage**: Local browser IndexedDB for storing EPUB and CBZ book
    files, covers, bookmarks, tags, and reading metadata.
*   **PWA**: Service Worker for offline caching of the static app shell.
*   **Core Libraries**: `foliate-js` for EPUB parsing and rendering,
    and `JSZip` for CBZ archive handling.
