// The file view: one file of the instance, read-only, at /view/<path from the instance root>.
//
// Whether a path can be viewed is one function, `viewable`, and it is the same call wherever it is
// asked: by the view when a page opens a link, and by the server when it sends a row, so a row
// carries a link only to a file the view will show. A path is read from the instance root and
// nowhere else. It is shown when it names a regular file whose real path — symlinks followed — is
// inside the real instance root, when nothing on the way is denied (a Claude Code home, a .git
// directory, keys, a file of credentials — `denied`), when it has no second name, and when the
// file is at most LARGEST bytes of UTF-8 text with no NUL in its first BINARY_PROBE bytes. These
// are checks on what is shown; the view has the same callers as the page, and the page secret is
// what it asks of them.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { HOME } from "../claude.mjs";
import hljs from "./highlight/core.mjs";
import { candidates, escape, html, isImage, opensOnDesktop } from "./render.mjs";

export const LARGEST = 1024 * 1024;
// The largest file, in bytes on disk, the view draws and highlights. One larger opens in its source
// view alone, with no toggle: highlighting it would hold the server for about half a second.
export const DRAWN_LARGEST = 256 * 1024;
export const BINARY_PROBE = 8192;

const MISSING = { ok: false, status: 404, why: "There is no file at this path in the instance." };

// A real path's segments, from the real root, that name something the view never shows, at any
// depth: a Claude Code home — the instance's own or one nested in it — a .git directory, a
// directory of keys (.ssh, .aws, .gnupg), and a file of credentials by the name its program gives
// it: .credentials.json, .git-credentials, .netrc, .npmrc, .pgpass, a .env or .env.* file, and the
// page's own keys, page-session and page-link (signin.mjs), nested instances' included. Whatever
// their case: on a filesystem that folds case — macOS's and Windows' by default — `.GIT/config`
// names the same file as `.git/config`, and the real path keeps the case it was asked for.
const DENIED_DIRECTORIES = [HOME, ".git", ".ssh", ".aws", ".gnupg"];
const DENIED_FILES = [".credentials.json", ".git-credentials", ".netrc", ".npmrc", ".pgpass", "page-session", "page-link"];

export function denied(segments) {
  const folded = segments.map((segment) => segment.toLowerCase());
  const name = folded.at(-1);
  return (
    folded.some((segment) => DENIED_DIRECTORIES.includes(segment)) ||
    DENIED_FILES.includes(name) ||
    /^\.env(\..*)?$/.test(name)
  );
}

// `{ ok: true, real, segments, stat }` for a file or a directory of the instance the view may name —
// inside it by its real path, none of what `denied` names — whatever it holds; `{ ok: false, status,
// why }` for one it may not. What `viewable` and `openable` both ask before anything else.
function located(root, wanted) {
  if (typeof wanted !== "string" || wanted === "" || wanted.includes("\0") || path.isAbsolute(wanted)) {
    return MISSING;
  }
  let top;
  let real;
  try {
    top = fs.realpathSync(root);
    real = fs.realpathSync(path.join(top, wanted));
  } catch {
    return MISSING;
  }
  if (!real.startsWith(top + path.sep)) {
    return { ok: false, status: 403, why: "This path leads outside the instance." };
  }
  const segments = path.relative(top, real).split(path.sep);
  if (denied(segments)) {
    return { ok: false, status: 403, why: "This file is not shown: the view never shows a Claude Code home, a .git directory, keys or a file of credentials." };
  }
  let stat;
  try {
    stat = fs.statSync(real);
  } catch {
    return MISSING;
  }
  // A hard link's other names cannot be read off this one, and any of them may be denied: a file
  // with more than one name is not shown by any. A directory always has more than one.
  if (stat.isFile() && stat.nlink > 1) {
    return { ok: false, status: 403, why: "This file is not shown: it has more than one name, and the view cannot tell whether another is one it never shows." };
  }
  if (!stat.isFile() && !stat.isDirectory()) {
    return { ok: false, status: 404, why: "This path is not a file or a directory." };
  }
  // node's realpath takes a file's name with a slash after it; the name then says a directory.
  if (wanted.endsWith("/") && !stat.isDirectory()) {
    return { ok: false, status: 404, why: "This path is not a directory." };
  }
  return { ok: true, real, segments, stat };
}

// `{ ok: true, path, text, size, modified }` for a file the view shows, with its path from the root
// as the view names it; `{ ok: false, status, why }` for one it does not, with the reason a person
// reads on the page.
export function viewable(root, wanted) {
  const found = located(root, wanted);
  if (!found.ok) {
    return found;
  }
  const { real, segments, stat } = found;
  if (!stat.isFile()) {
    return { ok: false, status: 404, why: "This path is not a file." };
  }
  if (stat.size > LARGEST) {
    return { ok: false, status: 413, why: `This file is ${stat.size} bytes, more than the ${LARGEST} the view shows.` };
  }
  let bytes;
  try {
    bytes = fs.readFileSync(real);
  } catch {
    return MISSING;
  }
  let text;
  try {
    if (bytes.subarray(0, BINARY_PROBE).includes(0)) {
      throw new Error("binary");
    }
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, status: 415, why: "This file is not text: the view shows UTF-8 text only." };
  }
  return { ok: true, path: segments.join("/"), real, text, size: bytes.length, modified: stat.mtime };
}

// A file the desktop opens, by its real path's extension — a link named .html or .png that leads to
// a .desktop file is refused, since the desktop's opener runs what that names — or a directory, which
// it opens in the file manager. A web page is also one the view would show; an image or a directory
// is one it may name, since neither is text the view reads. `{ ok: true, real }` with the real path
// the opener is given; else what `located` or `viewable` answers, or 415.
export function openable(root, wanted) {
  const found = located(root, wanted);
  if (!found.ok) {
    return found;
  }
  if (found.stat.isDirectory() || isImage(found.real)) {
    return { ok: true, real: found.real };
  }
  const shown = viewable(root, wanted);
  if (!shown.ok) {
    return shown;
  }
  if (!opensOnDesktop(shown.real)) {
    return { ok: false, status: 415, why: "Only a web page (.html, .htm), an image (.png, .jpg, .jpeg, .gif, .webp, .bmp, .svg) or a directory opens on the desktop." };
  }
  return { ok: true, real: shown.real };
}

// The desktop's own opener: what a double click in a file manager runs.
export const OPENER = process.platform === "darwin" ? "open" : "xdg-open";
// How long an opener that has neither failed nor exited is waited for before the file counts as
// opened: one that starts the browser itself can run on as long as the browser does.
export const OPENING = 3000;

// Hands a real path to the desktop's opener: detached, an argument rather than a shell line, its
// output ignored. `{ ok: true }` once it exits 0 or is still running after OPENING ms; `{ ok: false, why }`
// when it is not installed, cannot start or exits otherwise. The path is absolute, so the opener never
// reads it as an option. xdg-open runs in the server's own environment: a server started outside
// the desktop — through `su`, say — has no DISPLAY and no WAYLAND_DISPLAY, and then nothing it
// starts can open a window, which the reason says before the opener's exit. Less this instance's
// own variables: what the opener starts — an image viewer, a browser — outlives it, and a process
// that carries the instance's Claude Code home counts as one of its sessions (running.mjs), which
// would hold back `ovai update` for as long as the picture stays open.
export function openOnDesktop(real) {
  const env = { ...process.env };
  delete env.CLAUDE_CONFIG_DIR;
  for (const name of Object.keys(env)) {
    if (name.startsWith("OPENOVAI_")) delete env[name];
  }
  return new Promise((resolve) => {
    const opener = OPENER === "open"
      ? spawn("open", [real], { detached: true, stdio: "ignore", env })
      : spawn("xdg-open", [real], { detached: true, stdio: "ignore", env });
    const waited = setTimeout(() => {
      opener.unref();
      resolve({ ok: true });
    }, OPENING);
    opener.on("error", (error) => {
      clearTimeout(waited);
      resolve({ ok: false, why: error.code === "ENOENT" ? `${OPENER} is not installed.` : `${OPENER} did not start: ${error.message}` });
    });
    opener.on("exit", (code) => {
      clearTimeout(waited);
      if (code === 0) {
        resolve({ ok: true });
        return;
      }
      const exited = `${OPENER} exited with ${code ?? "a signal"}`;
      const desktopless = OPENER === "xdg-open" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
      resolve({ ok: false, why: desktopless ? `the server runs without a desktop session, so nothing can open it (${exited})` : `${exited}.` });
    });
  });
}

// The paths in a piece of markdown the view would show or the desktop opens, each once: what
// `html` links. A directory is named with a slash at its end, however the markdown named it, which
// is how `html` tells that it opens on the desktop.
export function viewableIn(root, text) {
  const found = [];
  for (const wanted of candidates(text, root)) {
    const where = located(root, wanted);
    const name = where.ok && where.stat.isDirectory() && !wanted.endsWith("/") ? `${wanted}/` : wanted;
    if (!found.includes(name) && (viewable(root, wanted).ok || openable(root, wanted).ok)) found.push(name);
  }
  return found;
}

// A row as it goes to the page: the paths in its words the view would show, when there are any, and
// the instance root when its words name a path under it, which the page links by its path from it.
export function withViewable(root, row) {
  if (typeof row?.text !== "string") {
    return row;
  }
  const found = viewableIn(root, row.text);
  if (found.length === 0) {
    return row;
  }
  return row.text.includes(`${root}/`) ? { ...row, viewable: found, root } : { ...row, viewable: found };
}

// highlight.js with every language it ships, each registered by its file's name, and each name
// and alias it answers to mapped to that name, later ones over earlier as highlight.js has them.
const GRAMMARS = new URL("./highlight/languages/", import.meta.url);
const ALIASES = new Map();
for (const file of fs.readdirSync(GRAMMARS).sort()) {
  const name = file.replace(/\.mjs$/, "");
  hljs.registerLanguage(name, (await import(new URL(file, GRAMMARS))).default);
  for (const alias of [name, ...(hljs.getLanguage(name).aliases ?? [])]) ALIASES.set(alias.toLowerCase(), name);
}

// The language a code file's fence carries: by its whole name for a few, else by its extension
// as highlight.js names or aliases it, with the extensions it has no alias for; none, and so a
// plain block, for a file it has no grammar for or only its plain-text one.
const EXTENSIONS = { mjs: "javascript", cjs: "javascript", webmanifest: "json" };
const NAMED = { Dockerfile: "dockerfile", Makefile: "makefile", "CMakeLists.txt": "cmake" };
const MARKDOWN = new Set(["md", "markdown"]);

export function languageOf(file) {
  const name = path.posix.basename(file);
  if (Object.hasOwn(NAMED, name)) return NAMED[name];
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const language = ALIASES.get(Object.hasOwn(EXTENSIONS, extension) ? EXTENSIONS[extension] : extension) ?? "";
  return language === "plaintext" ? "" : language;
}

// marked's escaping undone, for the text of a code block it drew.
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

// Every code block marked drew with a language highlight.js has, coloured by it: a code file's one
// block and a markdown file's fenced ones alike. The block's text holds no tag, so it ends at the
// first `</code>`; highlight.js escapes what it gives back. A block with no language, or one it
// does not know, stays as marked drew it.
export function highlighted(drawn) {
  return drawn.replace(/<pre><code class="language-([^"]*)">([^<]*)<\/code><\/pre>/g, (block, tag, code) => {
    const language = ALIASES.get(tag.toLowerCase());
    if (language === undefined) return block;
    const text = code.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);
    return `<pre><code class="hljs language-${tag}">${hljs.highlight(text, { language, ignoreIllegals: true }).value}</code></pre>`;
  });
}

// A file that is not markdown, as markdown: one fenced block with its language tag, the fence one
// backtick longer than the longest run of backticks in the file, so nothing in it can close it.
export function fenced(text, language) {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${language}\n${text.replace(/\n$/, "")}\n${fence}`;
}

// What the view draws of a file it shows: markdown as markdown, anything else fenced, and its code
// highlighted. A file that is not markdown has its lines numbered in a gutter beside the block, as
// the raw view numbers them: the numbers are a column of their own, so highlight.js's markup, whose
// spans can cross lines, is never cut into lines, and a selection of the code never takes them.
export function body(root, shown) {
  const extension = shown.path.slice(shown.path.lastIndexOf(".") + 1).toLowerCase();
  if (MARKDOWN.has(extension) && shown.path.includes(".")) {
    return highlighted(html(shown.text, viewableIn(root, shown.text), root));
  }
  const source = fenced(shown.text, languageOf(shown.path));
  return `<div class="numbered">${numbers(shown.text)}${highlighted(html(source, viewableIn(root, source)))}</div>`;
}

// A file's lines, as the view numbers them: none for an empty file, and a last newline ends the
// last line rather than starting another. With how many digits the last one's number has.
function lines(text) {
  const drawn = text === "" ? [] : text.replace(/\n$/, "").split("\n");
  return { drawn, digits: String(Math.max(drawn.length, 1)).length };
}

// The gutter beside a numbered code block: one number a line, in a column as wide as the last one.
function numbers(text) {
  const { drawn, digits } = lines(text);
  return `<pre class="numbers digits-${digits}" aria-hidden="true">${drawn.map((_, index) => index + 1).join("\n")}</pre>`;
}

export const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

// The head of a page drawn in a theme, written in by the server from the cookie the page keeps,
// so the first paint is already that theme: the window's ground (color-scheme) and an installed
// app's title bar (theme-color, the head bubble's ground, --panel-2 in md.css) as well as the
// tokens. Light for anything but dark, as the page does. The view's page and the page itself
// (page.html, which carries the light one for the server to replace) both open with it; their
// scripts still repaint from the page's store.
const THEME_COLOR = { light: "#eef1f5", dark: "#1c232d" };

export function themeHead(wanted) {
  const theme = wanted === "dark" ? "dark" : "light";
  return `<html lang="en" data-theme="${theme}">
<meta name="color-scheme" content="${theme}">
<meta name="theme-color" content="${THEME_COLOR[theme]}">`;
}

// The file's text as it is, for the raw view: every line its own span, numbered by a CSS counter
// in a column as wide as the last line's number (the class says how many digits), so a selection
// copies the text and never the numbers. Hidden until the toggle shows it, unless it is all the
// page has.
export function raw(text, hidden = true) {
  const { drawn, digits } = lines(text);
  return `<pre class="raw digits-${digits}"${hidden ? " hidden" : ""}>${drawn.map((line) => `<span class="line">${escape(line)}</span>`).join("\n")}</pre>`;
}

// The toggle between the drawn file and its raw text, fixed in the page's bottom right corner.
const TOGGLE = `<button type="button" class="raw-toggle" aria-pressed="false" title="View the file's source">View source</button>`;

// The drawn file, or what the view says instead of it.
const drawn = (inside) => `<main class="md">${inside}</main>`;

function page(title, content, theme) {
  return `<!doctype html>
${themeHead(theme)}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<link rel="icon" href="/icons/192.png">
<link rel="stylesheet" href="/md.css">
<link rel="stylesheet" href="/view.css">
<script src="/theme.js"></script>
<script src="/view.js" defer></script>
<body class="view">
${content}
</body>
</html>
`;
}

// The view's answer for a path, in the theme named: the status and the page. Its title is the
// page's own title, the instance as `named` says it, with the path from the root after it.
// A web page, an image or a directory is never shown here, by its real path: it opens on the
// desktop from its link on the page (openable), and the view has nothing of it to offer. A file
// larger than DRAWN_LARGEST is its source view alone.
export function view(root, wanted, theme, named) {
  const where = located(root, wanted);
  const found = where.ok && where.stat.isDirectory() ? DIRECTORY : where.ok && isImage(where.real) ? IMAGE : viewable(root, wanted);
  const shown = found.ok && opensOnDesktop(found.real) ? WEB_PAGE : found;
  if (!shown.ok) {
    return { status: shown.status, page: page(`${named}/${wanted}`, drawn(`<p>${escape(shown.why)}</p>`), theme) };
  }
  if (shown.size > DRAWN_LARGEST) {
    return { status: 200, page: page(`${named}/${shown.path}`, raw(shown.text, false), theme) };
  }
  return { status: 200, page: page(`${named}/${shown.path}`, `${drawn(body(root, shown))}\n${raw(shown.text)}\n${TOGGLE}`, theme) };
}

const WEB_PAGE = { ok: false, status: 404, why: "A web page is not shown here: it opens in the browser from its link on the ovai page." };
const IMAGE = { ok: false, status: 404, why: "An image is not shown here: it opens in the image viewer from its link on the ovai page." };
const DIRECTORY = { ok: false, status: 404, why: "A directory is not shown here: it opens in the file manager from its link on the ovai page." };

// The page the view answers when it is opened without the page's cookie, in the theme named.
export function unknown(theme) {
  return page("ovai", drawn("<p>Open this file from a link on the ovai page.</p>"), theme);
}

// What a browser that is not signed in is shown at the page's address: where a link comes from,
// with the command that prints one.
export function signIn(theme, command) {
  return page("ovai", drawn(`<p>This browser is not signed in to ovai. Open the one-time link <code>ovai start</code> printed, or print a new one with:</p>\n<pre><code>${escape(command)}</code></pre>`), theme);
}
