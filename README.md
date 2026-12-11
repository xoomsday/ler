# Local Ebook Reader (ler)

## Goal

The Local Ebook Reader (ler) is a minimalist Progressive Web App (PWA)
designed for a simple, offline-first, and privacy-focused reading
experience. It allows users to upload and read their EPUB and CBZ
books directly in the browser without needing any server-side
processing or complex software installation.

The core philosophy is to keep the application simple, using vanilla
JavaScript, HTML, and CSS, and to avoid reliance on heavy frameworks.
All user data, including the books themselves, is stored locally in
the browser's IndexedDB.

## Current Features

*   **EPUB and CBZ Support**: Read both standard e-books and comic book
    archives.
*   **Advanced Comic Reader View**:
    *   **Dynamic Page Scaling**: To maximize screen real estate, the
      reader uses a JavaScript-based calculation to display one or two
      pages at a time. It analyzes the window's aspect ratio and the
      pages' dimensions to scale the content to fit the screen
      perfectly, minimizing wasted space. This calculation is re-run
      automatically whenever the window is resized.
    *   **Manual Spread Control**: A "Split/Rejoin" button (and the `s`
      keyboard shortcut) allows you to manually override the automatic
      layout, forcing a two-page spread to display as single pages or
      rejoining pages you previously split.
    *   **Intelligent Title Display**: The reader displays the book's
      title from its internal `ComicInfo.xml` file. If no title is
      found, it intelligently falls back to using the book's original
      filename (with the file extension removed).
*   **ComicInfo.xml Parsing**: For CBZ files, the application will parse
    an embedded `ComicInfo.xml` file to automatically set the correct
    reading direction (Left-to-Right or Right-to-Left) and to respect
    the creator's intended two-page spreads.

*   **Offline-First PWA**: Can be installed to the home screen and used
    entirely without a network connection after the initial visit.
*   **Modern Book Management**:
    *   **Grid View**: Displays your library as a grid of book tiles,
      each showing a cover thumbnail, title, and progress bar.
    *   **Upload Books**: Add EPUB or CBZ files from your local device
      with the `+` button. Multiple files can be selected and uploaded
      at once.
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
        *   Create, edit, and delete tags.
        *   Assign multiple tags to a book.
        *   Filter the library by one or more tags, or select `Untagged`
          (alone or combined with tags) to include books without any tag.
    *   **Bulk Operations**:
        *   Enter a "selection mode" by long-pressing on a book.
        *   Select multiple books to perform actions on them
          simultaneously.
        *   Bulk delete selected books.
        *   Bulk change the reading state (Unread, Reading, Finished)
          of selected books.
        *   Bulk add/remove tags to selected books.
    *   **Book Actions**: A hamburger menu on each tile allows you to:
        *   **Delete** the book from your library.
        *   **Download** the book file (EPUB or CBZ) to your device.
        *   **Export as EPub**: For CBZ files, this option converts the
          comic into a standards-compliant, pre-paginated EPUB 3 file.
          The conversion respects the user's saved settings for page
          progression direction (LTR/RTL) and any manual spread
          splits.
        *   **Reset the state** manually to Unread, Reading, or
          Finished.
    *   **Local Storage**: Book files and user metadata are stored
      persistently in the browser's IndexedDB.
*   **Reader View**:
    *   **Remembers Your Place**: The application automatically saves
      your last reading position on every page turn and returns you to
      it when you reopen a book.
    *   **Enhanced Navigation (EPUB)**:
        *   **Navigation Lock**: Prevents race conditions during rapid
          navigation.
        *   **Performance Optimized**: Suppresses redundant IndexedDB
          writes during multi-step navigation (e.g., slider jumps).
        *   **High Accuracy**: Bidirectional correction ensures jumps
          land exactly on the target page.
        *   **Robust Section Transitions**: Specialized handling for
          chapter boundaries to overcome library limitations.
    *   **Per-Book Display Settings**:
        *   **For EPUBs**: Font size, line height, and font face
          (serif/sans-serif) are saved for each book individually. Newly
          opened EPUBs automatically adopt the majority display settings
          from already-configured books on your bookshelf, matching your
          preferred scale and device resolution.
        *   **For Comics**: The user's preferred reading direction and
          any manual spread overrides ("splits") are saved for each
          comic individually.
    *   **Dark Mode**: A simple toggle, available in both the EPUB and
      CBZ reader views, allows switching the entire application to a
      dark theme for comfortable night reading. The setting is saved
      globally.
    *   **EPUB Rendering**: Opens and displays EPUB files using the
      `epub.js` library.
    *   **Table of Contents (TOC) & Bookmarking**: Create, delete, and
      navigate to bookmarks in both EPUB (with text snippets) and CBZ
      (with page labels and live page thumbnails) views. A clickable
      dog-ear icon at the bottom outer corner of each visible page
      (bottom-left on the left page and bottom-right on the right page
      in spreads) indicates bookmarked pages and toggles them directly,
      and clickable markers appear beneath the progress slider when the
      reader controls are shown. For EPUBs, a unified overlay lets you switch between TOC and
      Bookmarks without closing the drawer.
    *   **Immersive Reader Interface**:
        *   **Auto-Hiding Controls**: To minimize distractions, the top
          control bar and the side page-turn buttons automatically fade
          out during reading. They reappear on mouse movement, mouse
          click on the main content area, or a tap near the top edge
          (top 1/5) of the screen on touch devices.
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
    *   **Keyboard Navigation**:
        *   **For All Views**:
            *   `ArrowLeft` / `ArrowRight`: Navigate between pages.
            *   `?`: Show or hide the keyboard shortcuts help screen.
        *   **For EPUB Reader**:
            *   `ArrowUp` / `+` / `=`: Increase the font size.
            *   `ArrowDown` / `-` / `_`: Decrease the font size.
            *   `[` / `]`: Increase or decrease the line spacing.
            *   `f`: Toggle **f**ont (serif/sans-serif).
            *   `d`: Toggle **d**ark mode.
            *   `m`: Toggle TOC/**m**enu overlay.
            *   `b`: Add **b**ookmark at current location.
            *   `B`: Remove **b**ookmark(s) on the current screen.
        *   **For Comic Reader**:
            *   `d`: Toggle reading **d**irection (LTR/RTL).
            *   `s`: **S**plit a two-page spread into single pages, or
              rejoin a previously split page.
            *   `m`: Toggle Bookmarks overlay.
            *   `b`: Add **b**ookmark at current page.
            *   `B`: Remove **b**ookmark(s) on the current screen.
    *   **Interactive Content**: The main content area of the book is
      fully interactive, allowing you to click on hyperlinks within
      the EPUB text (e.g., in a table of contents page).
    *   **Touch & Mouse Navigation**:
        *   Click or tap the thumb-sized `‹` and `›` buttons on the left
          and right edges of the screen to turn pages without opening
          the top control bar.
        *   Move the mouse, click on the book's main content area with a
          mouse, or tap near the top edge (top 1/5) of the screen on
          touch devices (but not on a link) to show the navigation
          controls.
    *   **Close Reader**: Return to the book management view.

## How to Use

1.  **Serve the Directory**: This application must be served from a web
    server (even a local one) for the Service Worker and other features
    to work correctly. A simple server can be run with `python3 -m
    http.server` or a similar tool.
2.  **Open the Application**: Navigate to `LocalEbookReader.html` in your
    browser.
3.  **Upload a Book**: Click the `+` button in the top pane and select
    one or more `.epub` or `.cbz` files. They will appear in the book
    grid.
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
    toggle reading direction (LTR/RTL) or to split/rejoin two-page
    spreads. Use the `d` and `s` keys for the same actions.
11. **Use TOC/Bookmarks**: Click the `☰` (Table of Contents, EPUB) or
    `🔖` (Bookmarks, EPUB and CBZ) buttons to access those features.
12. **Close the Book**: Click the `X` button to return to the book
    grid. Your position will be saved.

## Planned and Missing Features

This section details features that are part of the project's vision but
are not yet implemented.

*   **Full Page Progression and Writing Mode Support**: While basic RTL
    support is present, comprehensive testing and support for all
    `page-progression-direction` and `writing-mode` (e.g.,
    vertical-rl) CSS attributes are not yet implemented.

### Potential Reader Improvements (Technical Debt)

These are technical refinements to improve the robustness and
performance of the reader, addressing limitations in the underlying
libraries and APIs.

#### EPUB Navigation
(Completed: Performance, Accuracy, Stability, Robustness)

#### Text-to-Speech (TTS)
(Completed: Granular Control, Robustness, Ruby/Furigana MRU Cache)
*   **Visual Feedback**: Add word or sentence-level highlighting as the
    text is read.
*   **Interactive Navigation**: Implement "Read from here" by clicking
    or tapping on a specific paragraph.

## Technology Stack

*   **Frontend**: Vanilla JavaScript (ES6+), HTML5, CSS3
*   **Storage**: IndexedDB for storing EPUB file data.
*   **PWA**: Service Worker for offline capabilities.
*   **Core Library**: `epub.js` for EPUB parsing and rendering.
