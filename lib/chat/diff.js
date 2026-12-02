// The diff view's controls: one file at a time with the list of files beside it, which can be
// hidden; side by side or unified; folds opened one at a time or all at once; next and previous
// change and file. The layout and whether the list is shown are kept in the browser's storage
// (when it has any) and set before the first paint: this runs in the head, before the body.
const DIFF_KEYS = { layout: "openovai-diff-layout", files: "openovai-diff-files", wrap: "openovai-diff-wrap" };

function diffKept(key) {
  try { return localStorage.getItem(key); } catch (error) { return null; }
}

function diffKeep(key, value) {
  try { localStorage.setItem(key, value); } catch (error) {}
}

// How far Next or Previous moves inside a change too long to be seen at once: this many lines, and
// never more than this share of the window's height, so what came before stays on screen.
const DIFF_STEP = { lines: 20, share: 0.3 };

// Where the line a change is put at when it is gone to is: this share of the view below the file's
// head, so what came before it shows above it and what comes next below.
const DIFF_LINE = 0.5;

// A step inside the change gone to: the accent line (at `mark`) moves a step down the change, or up,
// and the view scrolls only as far as it takes to keep the accent line from passing the line a
// change is put at, cut to the room the view has. So at a file's top, where the view cannot bring a
// change up to that line, the accent line moves down to it first. Down goes on while the change ends
// below the view's bottom; up, while the accent line is below the change's first row. `scroll` is
// in pixels, up when negative, and `mark` is where the accent line is once the view has scrolled.
// Null when the change has nothing more to show that way, and the next or previous one is gone to.
function diffStep(by, change, mark, line, bottom, step, room) {
  if (by > 0) {
    const left = Math.min(change.bottom - bottom, room);
    if (left <= 1) return null;
    const scroll = Math.min(Math.max(0, mark + step - line), step, left);
    return { scroll, mark: mark + step - scroll };
  }
  const to = Math.max(mark - step, change.top);
  if (to >= mark - 1) return null;
  const scroll = Math.min(Math.max(0, line - to), step, room);
  return { scroll: -scroll, mark: to + scroll };
}

// Which of a change's rows the accent line is on, given where each row's top is and where the line
// is: the row the line falls in, or the change's first row while the line is above it.
function diffMarked(tops, line) {
  const at = tops.findLastIndex((top) => top <= line + 1);
  return at < 0 ? 0 : at;
}

// Where the next step starts once the accent line is put at `line` on a row whose top is `top`: the
// row's top when the line has moved on to a new row, and the line itself while it is still on the
// row it was on, so a row taller than a step (a long paragraph, wrapped) is moved through instead of
// started again from its top on every step.
function diffHeld(line, top, same) {
  return same ? Math.max(line, top) : top;
}

document.documentElement.classList.toggle("unified", diffKept(DIFF_KEYS.layout) === "unified");
document.documentElement.classList.toggle("no-files", diffKept(DIFF_KEYS.files) === "hidden");
document.documentElement.classList.toggle("no-wrap", diffKept(DIFF_KEYS.wrap) === "off");

document.addEventListener("DOMContentLoaded", () => {
  const root = document.documentElement;
  const main = document.querySelector("main.files-shown");
  if (main === null) return;
  const sections = [...main.querySelectorAll("section.file")];
  const links = [...document.querySelectorAll("nav.files a")];
  const position = document.querySelector(".bar .position");
  const layout = document.querySelector(".bar .layout");
  const filesToggle = document.querySelector(".bar .toggle-files");
  const wrap = document.querySelector(".bar .wrap");
  const hscroll = document.querySelector(".hscroll");
  let shown = -1;
  // The first row of the change gone to, the row of it the accent line is on, and where the next
  // step starts, as a scrollTop-free position (its top on screen plus main's scrollTop).
  let current = null;
  let marked = null;
  let held = 0;

  const pressed = () => {
    layout.setAttribute("aria-pressed", String(root.classList.contains("unified")));
    filesToggle.setAttribute("aria-pressed", String(!root.classList.contains("no-files")));
    wrap.setAttribute("aria-pressed", String(!root.classList.contains("no-wrap")));
    measure();
  };
  pressed();

  // Lines not wrapped: every line of the file shown is moved left by the one scrollbar's position
  // (--x, a transform of each line's span in diff.css), so both sides scroll together, short lines
  // too, as one editor's would. The scrollbar is as wide as the longest line's overflow past the
  // room its cell gives it; a transform does not change a span's width, so nothing is reset first.
  const shift = () => main.style.setProperty("--x", String(hscroll.scrollLeft));
  function measure() {
    if (!root.classList.contains("no-wrap") || shown < 0) {
      hscroll.hidden = true;
      main.style.setProperty("--x", "0");
      return;
    }
    let over = 0;
    let padding = null;
    for (const line of sections[shown].querySelectorAll(root.classList.contains("unified") ? "table.unified td.c > .l" : "table.side td.c > .l")) {
      if (line.offsetParent === null) continue;
      const cell = line.parentElement;
      if (padding === null) {
        const style = getComputedStyle(cell);
        padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      }
      over = Math.max(over, Math.ceil(line.offsetWidth - (cell.clientWidth - padding)));
    }
    hscroll.hidden = over <= 0;
    if (!hscroll.hidden) hscroll.firstElementChild.style.width = `${hscroll.clientWidth + over}px`;
    shift();
  }
  hscroll.addEventListener("scroll", shift);
  new ResizeObserver(() => measure()).observe(main);
  main.addEventListener("wheel", (event) => {
    if (hscroll.hidden) return;
    const across = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
    if (across === 0 || (!event.shiftKey && Math.abs(event.deltaX) <= Math.abs(event.deltaY))) return;
    hscroll.scrollLeft += across;
    event.preventDefault();
  }, { passive: false });

  // A section's body, fetched once, the first time it is shown.
  function load(section) {
    const body = section.querySelector(".body");
    if (body.dataset.loading === undefined) {
      body.dataset.loading = "";
      body.textContent = "Loading...";
      body.loaded = fetch(body.dataset.src, { credentials: "same-origin" })
        .then((answer) => answer.text().then((text) => ({ ok: answer.ok, status: answer.status, text })))
        .then(({ ok, status, text }) => {
          body.innerHTML = ok || text.startsWith("<p") ? text : `<p class="note">This file did not load (${status}).</p>`;
        })
        .catch(() => {
          body.innerHTML = `<p class="note">This file did not load: the server did not answer.</p>`;
        });
    }
    return body.loaded;
  }

  async function show(index) {
    if (index < 0 || index >= sections.length) return;
    if (index !== shown) {
      sections.forEach((section, at) => { section.hidden = at !== index; });
      links.forEach((link, at) => link.classList.toggle("active", at === index));
      links[index].scrollIntoView({ block: "nearest" });
      position.textContent = `${index + 1} / ${sections.length}`;
      history.replaceState(null, "", `#f${index + 1}`);
      shown = index;
      unmark();
      main.scrollTop = 0;
      hscroll.scrollLeft = 0;
    }
    await load(sections[index]);
    measure();
  }

  // The first row of every change in the layout shown, in the file shown.
  const starts = () => [...sections[shown].querySelectorAll(root.classList.contains("unified") ? "table.unified tr.start" : "table.side tr.start")];

  // A change's rows: its first, then every changed row before the next change or an unchanged row.
  function changeRows(start) {
    const rows = [start];
    for (let row = start.nextElementSibling; row !== null && !row.classList.contains("start") && row.querySelector(".del, .add") !== null; row = row.nextElementSibling) rows.push(row);
    return rows;
  }

  // Where a change is on screen, and how many rows it has.
  function extent(start) {
    const rows = changeRows(start);
    return { top: start.getBoundingClientRect().top, bottom: rows.at(-1).getBoundingClientRect().bottom, rows: rows.length };
  }

  // The bottom of what the view shows of a file: above the scrollbar while it shows.
  const viewBottom = () => main.getBoundingClientRect().bottom - (hscroll.hidden ? 0 : hscroll.offsetHeight);

  // The top of what the view shows of a file's lines: below its head, which stays.
  const viewTop = () => main.getBoundingClientRect().top + sections[shown].querySelector(".file-head").getBoundingClientRect().height;

  // The line a change is put at when it is gone to.
  const landing = () => viewTop() + DIFF_LINE * (viewBottom() - viewTop());

  function unmark() {
    if (marked !== null) marked.classList.remove("current");
    current = null;
    marked = null;
  }

  // The accent line goes on the row of the change gone to that `line` falls in.
  function mark(line) {
    const was = marked;
    if (marked !== null) marked.classList.remove("current");
    const rows = changeRows(current);
    marked = rows[diffMarked(rows.map((row) => row.getBoundingClientRect().top), line)];
    marked.classList.add("current");
    held = diffHeld(line, marked.getBoundingClientRect().top, marked === was) + main.scrollTop;
  }

  // A change gone to is put at the landing line, and the accent line on its first row, wherever the
  // view could bring it; gone back to, one too long to be seen at once is put with its end at the
  // view's bottom instead, and the accent line at the landing line, so Previous moves up through it.
  function goTo(row, by) {
    current = row;
    main.scrollTop += row.getBoundingClientRect().top - landing();
    const over = extent(row).bottom - viewBottom();
    if (by < 0 && over > 0) {
      main.scrollTop += over;
      mark(landing());
    } else mark(row.getBoundingClientRect().top);
  }

  // The step inside a long change, in pixels: DIFF_STEP.lines of the change's rows, as tall as its
  // rows are on average, at most DIFF_STEP.share of the window's height.
  const stepSize = (spanned) => Math.min(DIFF_STEP.lines * (spanned.bottom - spanned.top) / spanned.rows, DIFF_STEP.share * window.innerHeight);

  // The next or previous change: from the one last gone to while any of it is on screen, else from
  // the one the view's top is inside of, scrolled into by hand, else from what is on screen: Next
  // goes to the first change that starts on screen (a file just opened: its first change), Previous
  // to the last that starts above it; past the last in a file, the first of the next file that has
  // one. A change too long to be seen at once is moved through first, a step at a time.
  async function change(by) {
    const rows = starts();
    const top = viewTop();
    const line = landing();
    const seen = (spanned) => spanned.bottom > top + 2 && spanned.top < viewBottom();
    let spanned = current !== null && rows.includes(current) ? extent(current) : null;
    if (spanned === null || !seen(spanned)) {
      const into = rows.findLast((row) => row.getBoundingClientRect().top < top - 2);
      spanned = into === undefined ? null : extent(into);
      if (spanned !== null && seen(spanned)) {
        unmark();
        current = into;
      } else spanned = null;
    }
    // Where the accent line is: where the last step left it while that shows, else at the change's
    // first row where that shows, else at the view's top.
    const marks = marked !== null && held - main.scrollTop;
    const at = marks !== false && marks >= top && marks <= viewBottom() ? marks : spanned !== null && spanned.top >= top ? spanned.top : top;
    let target;
    if (spanned !== null) {
      // A step that neither scrolls nor takes the accent line off its row shows nothing, so it is
      // taken again from where it left the line, until one shows or the change has nothing more.
      for (let from = at; ; from = held - main.scrollTop) {
        const room = by > 0 ? main.scrollHeight - main.clientHeight - main.scrollTop : main.scrollTop;
        const step = diffStep(by, spanned, from, line, viewBottom(), stepSize(spanned), room);
        if (step === null) break;
        const was = marked;
        main.scrollTop += step.scroll;
        mark(step.mark);
        if (Math.abs(step.scroll) >= 1 || marked !== was) return;
      }
      target = rows[rows.indexOf(current) + by];
    } else {
      target = by > 0 ? rows.find((row) => row.getBoundingClientRect().top >= top - 2) : rows.findLast((row) => row.getBoundingClientRect().top < top - 2);
    }
    if (target !== undefined) {
      goTo(target, by);
      return;
    }
    for (let index = shown + by; index >= 0 && index < sections.length; index += by) {
      await show(index);
      const next = starts();
      if (next.length > 0) {
        goTo(by > 0 ? next[0] : next.at(-1), by);
        return;
      }
    }
  }

  function unfold(section, fold, open) {
    for (const body of section.querySelectorAll(`tbody[data-fold="${fold}"]`)) {
      body.hidden = body.classList.contains("fold") ? open : !open;
    }
  }

  function everyFold(open) {
    for (const section of sections) {
      for (const body of section.querySelectorAll("tbody.fold")) unfold(section, body.dataset.fold, open);
    }
    measure();
  }

  document.querySelector(".bar").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button === null) return;
    if (button.dataset.go === "file") show(shown + Number(button.dataset.by));
    else if (button.dataset.go === "change") change(Number(button.dataset.by));
    else if (button.classList.contains("expand")) everyFold(true);
    else if (button.classList.contains("collapse")) everyFold(false);
    else if (button === layout) {
      root.classList.toggle("unified");
      diffKeep(DIFF_KEYS.layout, root.classList.contains("unified") ? "unified" : "side");
      unmark();
      pressed();
    } else if (button === wrap) {
      root.classList.toggle("no-wrap");
      diffKeep(DIFF_KEYS.wrap, root.classList.contains("no-wrap") ? "off" : "on");
      pressed();
    } else if (button === filesToggle) {
      root.classList.toggle("no-files");
      diffKeep(DIFF_KEYS.files, root.classList.contains("no-files") ? "hidden" : "shown");
      pressed();
    }
  });

  document.querySelector("nav.files").addEventListener("click", (event) => {
    const link = event.target.closest("a[data-index]");
    if (link === null) return;
    event.preventDefault();
    // Clicked, the entry lets the focus go, so the next key does not ring it as if it were chosen.
    if (event.detail > 0) link.blur();
    show(Number(link.dataset.index));
  });

  main.addEventListener("click", (event) => {
    const button = event.target.closest("button.unfold");
    if (button === null) return;
    unfold(button.closest("section.file"), button.closest("tbody").dataset.fold, true);
    measure();
  });

  // A selection stays on the side it starts on: the other side's code is not selectable meanwhile.
  main.addEventListener("mousedown", (event) => {
    const cell = event.target.closest("table.side td.c");
    if (cell !== null) cell.closest("table").dataset.select = cell.classList.contains("a") ? "a" : "b";
  });

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest("input, textarea, select") !== null) return;
    if (event.key === "n" || (event.key === "F7" && !event.shiftKey)) change(1);
    else if (event.key === "p" || (event.key === "F7" && event.shiftKey)) change(-1);
    else if (event.key === "]") show(shown + 1);
    else if (event.key === "[") show(shown - 1);
    else return;
    event.preventDefault();
  });

  const fromHash = () => {
    const found = /^#f(\d+)$/.exec(location.hash);
    return found === null ? 0 : Math.min(Math.max(Number(found[1]) - 1, 0), sections.length - 1);
  };
  window.addEventListener("hashchange", () => show(fromHash()));
  show(fromHash());
});
