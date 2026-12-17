// The page's stylesheet, read as rules: the token table per theme, no colour outside it, no token
// outside the table, a rule for every class the page emits, no rule for a class it never
// does, no selector on an attribute the script never sets, and no selector declared twice. The page is read as text
// and never run here, and the stylesheet is parsed rather than grepped, so a check is about a rule
// and its value rather than about a string being somewhere in the file. Every mutation in
// tests/mutations-page.json names the check it was written to redden.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { repo, styleRules } from "./helpers.mjs";
import { row } from "../lib/chat/render.mjs";
import { voiceLine } from "../lib/chat/panels.mjs";

const source = fs.readFileSync(path.join(repo, "lib", "chat", "page.html"), "utf8");
// Two scripts: the head one that sets the theme before the first paint, and the page's own module.
const opened = source.indexOf('<script type="module">');
const script = source.slice(opened, source.indexOf("</script>", opened));
// The page's styles are /md.css — the tokens and the markdown, shared with the file view — then
// its own block, in the order the page loads them.
const shared = fs.readFileSync(path.join(repo, "lib", "chat", "md.css"), "utf8");
const rules = [...styleRules(`<style>${shared}</style>`), ...styleRules(source)];
const tokens = JSON.parse(fs.readFileSync(path.join(repo, "tests", "page-tokens.json"), "utf8"));

// A token block is a rule that declares custom properties. The light one is bare :root; the dark
// one is the second, and sits under the theme attribute the page sets.
const isToken = (property) => property.startsWith("--");
const tokenBlocks = rules.filter((rule) => Object.keys(rule.declarations).some(isToken));
const only = (declarations, keep) => Object.fromEntries(Object.entries(declarations).filter(([property]) => keep(property)));

// The CSS named colours, so a `background: white` is as much a raw colour as a hex.
const NAMED = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon
darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey
dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey
honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral
lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue
lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine
mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred
midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple
red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray
slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow
yellowgreen`.split(/\s+/));

// Every class the page puts on an element, read from its source: the literals the script assigns
// (`className = "…"`, `classList.add|toggle("…")`, `class="…"` in a template), the static head of a
// template literal (`row ${kind}` names `row`), the row kinds that template is filled with
// (`kind: "…"` in render.mjs), and the classes the markup outside the script carries. A dialog
// line (from dialog.mjs) is drawn under one of two literal classes, the raw block or the reason
// line, so its kind never reaches the page as a class.
function classes() {
  const emitted = new Set();
  const add = (list) => list.split(/\s+/).forEach((name) => name !== "" && emitted.add(name));
  const assigned = /className = "([^"]*)"|className = `([^`$]*)\$\{|classList\.(?:add|toggle)\("([^"]*)"/g;
  for (const found of script.matchAll(assigned)) add(found[1] ?? found[2] ?? found[3]);
  for (const [, list] of source.matchAll(/class="([^"]*)"/g)) add(list);
  assert.ok(emitted.size >= 10, `the page names only ${emitted.size} classes, so this check read almost nothing`);
  const render = fs.readFileSync(path.join(repo, "lib", "chat", "render.mjs"), "utf8");
  const kinds = [...render.matchAll(/\bkind: "([\w-]+)"/g)].map(([, kind]) => kind);
  assert.ok(kinds.length >= 5, `render.mjs names only ${kinds.length} row kinds, so this check read almost nothing`);
  kinds.forEach((kind) => emitted.add(kind));
  return { emitted, selectors: rules.map((rule) => rule.selector).join(" ") };
}

// A class the page emits without a rule of its own, taking its defaults. The check keeps this
// list honest by refusing a rule for a name on it.
const UNSTYLED = new Set([]);

const named = (name) => new RegExp(`\\.${name}(?![\\w-])`);

describe("the token table", () => {
  it("declares the light tokens in bare :root and the dark ones under the theme attribute, each with its colour-scheme", () => {
    assert.equal(tokenBlocks.length, 2, "two token blocks, light then dark");
    const [light, dark] = tokenBlocks;
    assert.equal(light.selector, ":root");
    assert.equal(light.media, null);
    assert.deepEqual(only(light.declarations, isToken), tokens.light);
    assert.equal(light.declarations["color-scheme"], "light");
    assert.equal(dark.selector, ':root[data-theme="dark"]', "dark is the page's own choice, never the system's");
    assert.equal(dark.media, null);
    assert.deepEqual({ ...tokens.light, ...only(dark.declarations, isToken) }, tokens.dark);
    assert.equal(dark.declarations["color-scheme"], "dark");
  });

  it("colours the installed app's title bar with the light panel head", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(repo, "lib", "chat", "manifest.webmanifest"), "utf8"));
    assert.equal(manifest.theme_color, tokens.light["--panel-2"]);
  });

  // The icons: one mark, a ring on a ground of its own colour, drawn from three SVG sources the
  // script renders to the PNGs the server serves. The asking icon is the plain one with the ring
  // in the page's warn colour — the colour an asking panel's name already gets — and nothing else
  // changed; the maskable one keeps the ground full-bleed with no corner cut.
  it("draws the icons from SVG sources on the one ground, the asking one differing in its ring alone", () => {
    const icons = path.join(repo, "lib", "chat", "icons");
    const read = (name) => fs.readFileSync(path.join(icons, name), "utf8");
    const plain = read("icon.svg");
    const asking = read("icon-asking.svg");
    const maskable = read("maskable.svg");
    for (const [name, svg] of [["icon.svg", plain], ["icon-asking.svg", asking], ["maskable.svg", maskable]]) {
      assert.match(svg, /<rect width="512" height="512"[^>]* fill="#2c7770"\/>/, `${name} is on the one ground`);
    }
    assert.match(plain, /<rect width="512" height="512" rx="102" fill="#2c7770"\/>/, "the plain icon's corners are rounded");
    assert.match(maskable, /<rect width="512" height="512" fill="#2c7770"\/>/, "the maskable icon's ground is full-bleed");
    assert.match(plain, /<circle cx="256" cy="256" r="125" fill="none" stroke="#f8fafc" stroke-width="58"\/>/, "a ring in the light page colour");
    assert.equal(asking, plain.replace('stroke="#f8fafc"', `stroke="${tokens.light["--warn"]}"`), "the asking icon is the plain one with the ring in the warn colour");
    for (const svg of [plain, asking]) assert.doesNotMatch(svg, /<svg[^>]* (width|height)=/, "a source drawn at more than one size carries no size of its own");
    const script = read("make-icons.sh");
    assert.match(script, /--default-background-color=00000000/, "the corners come out transparent");
    assert.match(script, /^render icon\.svg 192 192\.png\nrender icon\.svg 512 512\.png\nrender icon-asking\.svg 192 192-asking\.png\nrender maskable\.svg 512 512-maskable\.png\n$/m);
  });
});

describe("the rules", () => {
  it("set the page's type in rem on the sans stack, one and a half lines high", () => {
    const body = rules.find((rule) => rule.selector === "body" && rule.media === null);
    assert.equal(body.declarations.font, "1rem/1.5 var(--sans)");
  });

  it("mark a panel whose process is gone, or whose page has no stream, with a red dot on its head", () => {
    const dot = rules.find((rule) => rule.selector === ".panel.gone .phead .name::before");
    assert.equal(dot.declarations.background, "var(--bad)");
  });

  // The three state rules share a specificity, so the order decides: a process gone mid-turn is
  // red, never the amber of the turn it was on.
  it("mark a panel whose turn is running with an amber dot, and let a gone process outrank it", () => {
    const at = (selector) => rules.findIndex((rule) => rule.selector === `.panel.${selector} .phead .name::before`);
    assert.equal(rules[at("busy")].declarations.background, "var(--warn)");
    assert.equal(rules[at("idle")].declarations.background, "var(--ok)");
    assert.ok(at("gone") > at("busy") && at("gone") > at("idle"), "the gone rule sits above a state rule, which then wins on a gone panel");
  });

  // Every word on a head is pinned and the head clips at its right edge: the context is never the
  // part that goes, whatever the width. The Leader's buttons are pushed to that edge.
  it("pin every word of a head, clip the head at its edge, and push the Leader's buttons to it", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.equal(declared(".phead").overflow, "hidden");
    assert.equal(declared(".phead")["white-space"], "nowrap");
    for (const part of [".phead .info", ".phead .state", ".phead .version, .phead .quota"]) assert.equal(declared(part).flex, "0 0 auto", part);
    assert.equal(declared(".phead .info")["text-overflow"], undefined, "the model and the context are shown whole or clipped, never cut to a fragment");
    assert.equal(declared(".phead .tools").position, "absolute", "held at the right edge, so a narrow head clips its words under them and never the gear");
    assert.equal(declared(".phead .tools").right, "0");
    assert.equal(declared(".phead .tools").background, "var(--panel-2)");
    assert.equal(declared(".phead.leads").position, "relative");
    assert.match(script, /tools\.append\(commsSwitch\(rows\), statusSwitch\(standing\), gear\);\s*headLine\.append\(tools\);/);
  });

  // The stop glyph is out of the flow, over the box at its right edge: the box and the room for
  // what is typed are the same width with the glyph and without it — no rule on the box changes
  // under any class — and the glyph sits on the box's own ground with a 2px ring of it, so it
  // reads over letters under it. It takes its default display, so the hidden attribute hides it.
  it("keep the stop glyph out of the flow, over the box on its own ground, the box the same width with it and without it", () => {
    const group = rules.find((rule) => rule.selector === ".composer .controls").declarations;
    assert.equal(group.position, "absolute");
    assert.equal(group.right, "9px");
    assert.equal(group["pointer-events"], "none", "the gap between the buttons is the box's");
    assert.equal(rules.find((rule) => rule.selector === ".composer .controls > *").declarations["pointer-events"], "auto");
    const glyph = rules.find((rule) => rule.selector === ".composer .stop").declarations;
    assert.equal(glyph.position, undefined, "placed by its group");
    assert.equal(glyph.display, undefined, "a display of its own would outrank the hidden attribute");
    assert.equal(glyph.background, "var(--bg)");
    assert.equal(glyph["box-shadow"], "0 0 0 2px var(--bg)");
    assert.equal(rules.find((rule) => rule.selector === ".composer").declarations.position, "relative");
    const box = rules.find((rule) => rule.selector === "textarea").declarations;
    assert.equal(box.width, "100%");
    assert.equal(box.padding, "8px 10px");
    for (const rule of rules) {
      if (rule.selector === "textarea" || !/textarea/.test(rule.selector)) continue;
      for (const property of Object.keys(rule.declarations)) assert.doesNotMatch(property, /^(padding|width|margin|box-sizing)/, `${rule.selector} sizes the box: ${property}`);
    }
    assert.doesNotMatch(script, /stoppable/, "the composer is marked while the glyph is there: a rule under that mark would size the box");
  });

  // The bottom area — the Leader's status, the cards of the panel's questions, then the composer —
  // is in the panel's column under the rows, never over them: the rows give it its room and
  // shrink. It takes no more than most of the panel, and the status and the cards scroll inside
  // it past that, so they leave the rows and the composer in sight.
  it("keep the bottom area in the panel's column under the rows, taking its room from them", () => {
    const bottom = rules.find((rule) => rule.selector === ".bottom").declarations;
    assert.equal(bottom.position, undefined, "a position of its own takes the bottom area out of the column and over the rows");
    assert.equal(bottom.flex, "0 0 auto", "a bottom area that shrinks clips its cards under the composer");
    assert.equal(bottom["max-height"], "75%");
    assert.equal(bottom.display, "flex");
    assert.equal(bottom["flex-direction"], "column");
    const cards = rules.find((rule) => rule.selector === ".cards").declarations;
    assert.equal(cards["overflow-y"], "auto");
    assert.equal(cards["min-height"], "0");
    const rows = rules.find((rule) => rule.selector === ".rows").declarations;
    assert.equal(rows.flex, "1 1 auto", "rows sized by what they hold: a narrow page's one column sizes each panel from its content");
    assert.equal(rows["min-height"], "0", "rows that cannot shrink push the bottom area out of the panel");
    assert.equal(rules.find((rule) => rule.selector === ".composer").declarations.flex, "0 0 auto");
    assert.match(script, /bottom\.append\(\.\.\.\(standing === null \? \[cards, composer\] : \[standing, cards, composer\]\)\);\s*section\.append\(headLine, rows, \.\.\.\(pills === null \? \[\] : \[pills\]\), bottom\);/, "the bottom area is the panel's last child: the Leader's status, the cards, then the composer in it; the Leader's pill row stands between it and the rows");
  });

  // The space below the head and the space above the composer are the space between two rows,
  // whatever the rows have scrolled to: the panel puts the gap between its head, its rows and its
  // bottom area, and the first row and the last leave their outer margin to it (the rows scroll, so
  // a margin of theirs never collapses into the gap, and one of the head's would be added to it).
  // The last row is the one before a Worker's jump pill, which the script always puts last among
  // its rows, and the last child of the Leader's rows, whose pills stand in a row under them.
  it("stand the first row from the head, and the composer from the last row, the gap between two rows", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    const rowGap = declared(".msg").margin.split(" ")[0];
    assert.equal(rowGap, "var(--gap)");
    assert.equal(declared(".panel").gap, rowGap, "the head and the bottom area stand from the rows as a row from the next");
    assert.equal(declared(".col").gap, rowGap, "a panel stands from the next as a row from the next");
    for (const side of ["margin", "margin-bottom"]) assert.equal(declared(".phead")[side], undefined, `a ${side} on the head adds to the panel's gap`);
    assert.deepEqual(declared(".rows > :first-child"), { "margin-top": "0" }, "the first row's own margin adds to the panel's gap");
    assert.deepEqual(declared(".rows > :has(+ .jump)"), { "margin-bottom": "0" }, "the last row's own margin adds to the panel's gap");
    assert.deepEqual(declared(".rows > :last-child"), { "margin-bottom": "0" }, "the last of the Leader's rows: its own margin adds to the gap above the pill row");
    const off = rules.find((rule) => rule.selector.startsWith(".rows.comms-hidden ") && rule.declarations.display === "none").selector.slice(".rows.comms-hidden ".length);
    assert.deepEqual(declared(`.rows.comms-hidden > :not(${off}):not(:not(${off}) ~ *)`), { "margin-top": "0" }, "with the messages off, the first drawn row's own margin adds to the panel's gap");
    assert.deepEqual(declared(`.rows.comms-hidden > :not(${off}):not(:has(~ :not(${off})))`), { "margin-bottom": "0" }, "with the messages off, the last drawn row's own margin adds to the gap above the pill row");
    assert.match(script, /\} else \{\s*rows\.append\(jump\);\s*\}/, "a Worker's jump pill is the last of its rows");
    assert.match(script, /pills\.append\(side, doing, jump, tip\);/, "the Leader's pills are in a row of their own, not among the rows");
  });

  // A card keeps no margin, standing a row's gap from the rows, the next card and the composer; an
  // empty stack of cards takes no room and so adds no gap of the bottom area's.
  it("leave between a card and its neighbours the gap between two rows", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    const rowGap = declared(".msg").margin.split(" ")[0];
    assert.deepEqual(declared(".cards:empty"), { display: "none" }, "an empty stack is a flex item, and the bottom area's gap under it is a second gap above the composer");
    assert.equal(declared(".bottom").gap, rowGap, "a card stands from the composer as a row from the next");
    assert.deepEqual(declared(".cards .msg"), { margin: "0" });
    assert.deepEqual(declared(".cards .msg + .msg"), { "margin-top": rowGap });
  });

  // The pill between two sessions and the one that says when one started or ended stand among the
  // rows as a tool line does: the same margin, and a box of its own, so its padding and border are
  // inside its row's height rather than spilling over the rows beside it.
  it("space a pill among the rows as a tool line, its border inside its own row", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.equal(declared(".divider").margin, declared(".rows .line").margin);
    assert.equal(declared(".divider span").display, "inline-block", "an inline pill's padding and border reach over the rows beside it");
  });

  it("draw what the User typed on the User's own ground", () => {
    const bubble = rules.find((rule) => rule.selector === ".msg.user .bubble");
    assert.equal(bubble.declarations.background, "var(--me)");
  });

  it("draw the deny button of a question on the ground of what goes to the session", () => {
    const deny = rules.find((rule) => rule.selector === ".msg.perm .acts button[data-decision=deny]");
    assert.equal(deny.declarations.background, "var(--to)");
  });

  // A card's decisions fill its width in equal shares whatever their labels say, a label too long
  // for a narrow panel wrapping inside its button rather than pushing it out of the card; the deny
  // reason takes a whole row under them; the rules an Always press saves wrap at any character.
  it("share a question's row equally between its buttons, wrap a label inside its button, and give the deny reason a row of its own", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    const button = declared(".msg.perm .acts button");
    assert.equal(button.flex, "1 1 0");
    assert.equal(button["min-width"], "0", "a button's longest word would otherwise hold it wider than the card");
    assert.equal(button["overflow-wrap"], "anywhere");
    assert.equal(button["text-align"], "center");
    const reason = declared(".msg.perm .acts input");
    assert.equal(reason.flex, "1 1 100%");
    assert.equal(reason["min-width"], "0");
    assert.equal(declared(".msg.perm .raw")["overflow-wrap"], "anywhere");
    assert.equal(declared(".msg.perm .raw.rules")["max-height"], "6em");
    // The Leader's panel is wide: there the buttons are as wide as their labels and the reason
    // takes the rest of their line, wrapping to its own only where the middle column is narrow.
    const leads = declared(".panel.leads .msg.perm .acts button");
    assert.equal(leads.flex, "0 0 auto");
    assert.equal(declared(".panel.leads .msg.perm .acts input").flex, "1 1 160px");
    assert.match(script, /const leads = name === state\.leader;\s*if \(leads\) section\.classList\.add\("leads"\);/, "the Leader's panel is marked, and only it");
    assert.match(script, /acts\.append\(button\);\s*\}\s*if \(reason !== null\) \{\s*acts\.append\(reason\);\s*\}\s*return card;/, "the reason is appended after every button, never between two");
    assert.match(script, /else if \(kind === "saves"\) shown\.className = "saves";\s*else if \(kind === "rules"\) shown\.className = "raw rules";/);
  });

  it("let the composer grow with what is typed and never by a drag", () => {
    const box = rules.find((rule) => rule.selector === "textarea");
    assert.equal(box.declarations.resize, "none");
  });

  it("draw the pill for rows that arrived below the reader as a pill", () => {
    const pill = rules.find((rule) => rule.selector === ".jump");
    assert.equal(pill.declarations["border-radius"], "999px");
  });

  it("draw a message the Leader sent on the ground of what goes to the session", () => {
    const bubble = rules.find((rule) => rule.selector === ".msg.peer-out .bubble");
    assert.equal(bubble.declarations.background, "var(--to)");
  });

  // What the User typed to a Worker is the User's own prompt, so the Leader's panel draws it on
  // the User's ground under its `<User> → <Worker>` label; what one Worker said to another is
  // neither a prompt to the Leader nor the User's words, and has a ground of its own.
  it("draw what the User typed to a Worker on the User's ground on the Leader's panel, and a Worker's words to a Worker on a ground of their own", () => {
    const bubble = rules.find((rule) => rule.selector === ".msg.typed .bubble");
    assert.equal(bubble.declarations.background, "var(--me)", "the User's own ground, as under the User's row");
    assert.equal(bubble.declarations["border-color"], "var(--me-line)");
    assert.equal(bubble.declarations["white-space"], "pre-wrap", "typed words keep their lines, as on the User's own ground");
    const heard = rules.find((rule) => rule.selector === ".msg.overheard .bubble");
    assert.equal(heard.declarations.background, "var(--typed)");
    assert.equal(heard.declarations["border-color"], "var(--typed-line)");
    assert.equal(heard.declarations["white-space"], undefined, "a Worker's words to a Worker are markdown, like a message to a session or from one: pre-wrap on the bubble would draw the markup's own newlines as blank lines");
    assert.equal(heard.declarations["overflow-wrap"], "anywhere");
  });

  // On the dark theme the ground of a message from a Worker used to sit one step off the Leader's
  // reply ground beside it — #1a2a3d against #1c232d, a contrast of 1.09 — and the two rows read
  // as one. The ground is held a visible step lighter: a contrast of 1.2 or more against the
  // reply ground, the WCAG ratio of the two relative luminances, read off the page's own dark
  // block. The light pair (#e3f0fc on #ffffff, 1.16) is a blue tint on white and reads apart;
  // it is not held here.
  it("keep the dark ground of a message from a Worker a visible step off the Leader's reply ground", () => {
    const channel = (hex) => { const c = parseInt(hex, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const luminance = (hex) => 0.2126 * channel(hex.slice(1, 3)) + 0.7152 * channel(hex.slice(3, 5)) + 0.0722 * channel(hex.slice(5, 7));
    const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const dark = tokenBlocks[1].declarations;
    const ratio = contrast(dark["--from"], dark["--reply"]);
    assert.ok(ratio >= 1.2, `dark: --from ${dark["--from"]} against --reply ${dark["--reply"]} is a contrast of ${ratio.toFixed(2)}, under 1.2`);
  });

  // A quoted status bullet is text to read, on the ground of the User's row: WCAG AA, 4.5:1, in
  // both themes, from the token values.
  it("keep a quoted status bullet's text readable on the User's row, in both themes", () => {
    const channel = (hex) => { const c = parseInt(hex, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const luminance = (hex) => 0.2126 * channel(hex.slice(1, 3)) + 0.7152 * channel(hex.slice(3, 5)) + 0.0722 * channel(hex.slice(5, 7));
    const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const color = /^var\((--[a-z-]+)\)$/.exec(rules.find((rule) => rule.selector === ".msg .text .quote").declarations.color)[1];
    for (const [theme, tokens] of [["light", tokenBlocks[0].declarations], ["dark", tokenBlocks[1].declarations]]) {
      const ratio = contrast(tokens[color], tokens["--me"]);
      assert.ok(ratio >= 4.5, `${theme}: ${color} ${tokens[color]} on --me ${tokens["--me"]} is a contrast of ${ratio.toFixed(2)}, under 4.5`);
    }
  });

  it("mark the line of a message as a click, and light the message a click found", () => {
    const line = rules.find((rule) => rule.selector === ".rows .line.peer");
    assert.equal(line.declarations.cursor, "pointer");
    assert.equal(line.declarations["border-left"], "3px solid var(--accent)");
    const lit = rules.find((rule) => rule.selector === ".msg.focus .bubble");
    assert.equal(lit.declarations.outline, "2px solid var(--accent)");
  });

  // A folded message is one line of its body, cut with an ellipsis: the line clamp, which cuts
  // across the blocks of the markdown where a nowrap would only cut the first, and it needs the
  // box display and the vertical orient to take. A row that folds — to a session, from one,
  // between two Workers, or the server's own — has a markdown body or a plain-text one, and the
  // one rule on the two of them is the whole clamp.
  it("clip a folded message to one line of its body, cut with an ellipsis", () => {
    const folded = rules.find((rule) => rule.selector.split(",").map((one) => one.trim()).join(", ") === ".msg.collapsed .md, .msg.collapsed .text");
    assert.ok(folded !== undefined, "the clamp is under the fold class, on the markdown or plain-text body, and on nothing else");
    assert.equal(folded.declarations["-webkit-line-clamp"], "1", "one line, and an ellipsis where it is cut");
    assert.equal(folded.declarations.display, "-webkit-box");
    assert.equal(folded.declarations["-webkit-box-orient"], "vertical");
    assert.equal(folded.declarations.overflow, "hidden");
  });

  // The pointer is over a row with something under its fold — the mark the page sets once the
  // row is measured — folded or open, so the mouse says the row answers a click. A row of a fold
  // kind whose body fits its one line carries none: a double click would change nothing there.
  it("carry the pointer over the rows marked as having something to fold, and over no other row", () => {
    const pointing = (selector) => rules.some((rule) => rule.selector.split(",").map((part) => part.trim()).includes(selector) && rule.declarations.cursor === "pointer");
    assert.ok(pointing(".msg.foldable"), "a row with something under its fold carries the pointer");
    for (const other of [".msg", ".msg.user", ".msg.typed", ".msg.peer-in", ".msg.peer-out", ".msg.overheard", ".msg.perm", ".msg.collapsed"]) assert.ok(!pointing(other), `${other} carries no pointer of itself`);
  });

  it("make the stamp a click, and say so under the pointer", () => {
    const stamp = rules.find((rule) => rule.selector === ".meta .t");
    assert.equal(stamp.declarations.cursor, "pointer");
    const under = rules.find((rule) => rule.selector === ".meta .t:hover");
    assert.equal(under.declarations["text-decoration"], "underline dotted");
    assert.equal(under.declarations.color, "var(--fg)");
  });

  it("draw the User's row on the waiting ground, dashed and dimmed, until it is delivered, and its waiting words small and faint beside the label", () => {
    const bubble = rules.find((rule) => rule.selector === ".msg.pending .bubble");
    assert.equal(bubble.declarations.background, "var(--pending)");
    assert.equal(bubble.declarations["border-style"], "dashed");
    assert.equal(bubble.declarations.color, "var(--fg-dim)");
    assert.ok(rules.indexOf(bubble) > rules.indexOf(rules.find((rule) => rule.selector === ".msg.user .bubble")), "the waiting ground is declared after the User's, or it never shows on the User's row");
    const tag = rules.find((rule) => rule.selector === ".who .tag");
    assert.equal(tag.declarations.color, "var(--fg-faint)");
    assert.equal(tag.declarations["font-family"], "var(--mono)");
    assert.equal(tag.declarations["font-size"], ".72rem");
    assert.equal(tag.declarations["font-weight"], "400");
  });

  // A code block is set at .85rem on the block itself, 1.4 lines high, and the code inside it
  // inherits the size: a size on the inner element compounds with the block's and the block
  // reads bigger than the text around it.
  it("set a code block at .85rem, 1.4 lines high, on the block itself, the code inside inheriting", () => {
    const block = rules.find((rule) => rule.selector === ".md pre");
    assert.equal(block.declarations["font-size"], ".85rem");
    assert.equal(block.declarations["line-height"], "1.4");
    assert.equal(rules.find((rule) => rule.selector === ".md pre code").declarations["font-size"], "inherit");
  });

  // The stage is three grid columns: the Leader's in the middle, capped at 1092px, the Workers'
  // either side sharing what is left. A side column with a minimum of 0 is the first to go when
  // the window narrows — DevTools docked right is enough — while the middle keeps its 1092px. So
  // the side columns hold 406px each and it is the middle that gives way.
  it("hold the side columns at 406px and let the Leader's column give way", () => {
    const stage = rules.find((rule) => rule.selector === "#stage");
    assert.equal(stage.declarations["grid-template-columns"], "minmax(406px, 1fr) minmax(0, 1092px) minmax(406px, 1fr)");
  });

  // From 1800px the stage has its three columns. Below it the Workers are one column, the left,
  // and the right is taken out of the grid with the panels the script moved out of it; below 1091px
  // the page is one column, the Leader first, because the Leader's head (about 683px with its short
  // quota at three digits a figure) is not whole in the column one Workers column leaves it below
  // a window of about 1090px. The script's ONE_SIDE is the same number as the stylesheet's, and the
  // script draws again when a window crosses it, since it is the script that says where each
  // panel stands (place).
  it("takes the right column out below 1800px and draws the Workers in the left", () => {
    const stage = rules.find((rule) => rule.selector === "#stage" && rule.media === "(max-width: 1799px)");
    assert.equal(stage.declarations["grid-template-columns"], "minmax(406px, 1fr) minmax(0, 1092px)");
    assert.equal(rules.find((rule) => rule.selector === "#right" && rule.media === "(max-width: 1799px)").declarations.display, "none");
    assert.equal(rules.find((rule) => rule.selector === "#stage" && rule.media === "(max-width: 1090px)").declarations["grid-template-columns"], "minmax(0, 1fr)");
    assert.equal(rules.find((rule) => rule.media === "(max-width: 1090px)" && rule.selector === "#left").declarations.order, "1");
    assert.equal(rules.find((rule) => rule.media === "(max-width: 1090px)" && rule.selector === "#mid").declarations.order, "0");
    assert.equal(rules.some((rule) => rule.media === "(max-width: 900px)"), false, "the one-column step is not at 900px any more");
    assert.match(script, /const ONE_SIDE = 1800;\s*const oneSide = window\.matchMedia\(`\(max-width: \$\{ONE_SIDE - 1\}px\)`\);\s*oneSide\.addEventListener\("change", \(\) => draw\(\)\);/);
    assert.match(script, /place\(\[\.\.\.sections\.keys\(\)\], state\.leader, state\.order, oneSide\.matches\)/);
  });

  // Below 1240px the Leader's head says its quota short, `5% / 7% / 0%`; the stylesheet has no rule
  // for it (the line is text, not layout), the script draws again when a window crosses the
  // width, and the panels' quotaLine says which line it is.
  it("says the quota short on the Leader's head below 1240px and draws again when a window crosses it", () => {
    assert.match(script, /const LITE = 1240;\s*const lite = window\.matchMedia\(`\(max-width: \$\{LITE - 1\}px\)`\);\s*lite\.addEventListener\("change", \(\) => draw\(\)\);/);
  });

  // The copy button sits in the top-right corner of a code block's frame, so the frame is what it
  // is placed against; it is invisible until the frame is hovered, or it has the focus, or it has
  // just copied — that state is the icon's own colour, and the tick in place of the clipboard.
  it("keep the copy button in a code block's corner, shown on hover and while it says copied", () => {
    assert.equal(rules.find((rule) => rule.selector === ".md .code").declarations.position, "relative");
    const copy = rules.find((rule) => rule.selector === ".md .code .copy");
    assert.equal(copy.declarations.position, "absolute");
    assert.equal(copy.declarations.top, "4px");
    assert.equal(copy.declarations.right, "4px");
    assert.equal(copy.declarations.opacity, "0");
    assert.deepEqual(rules.find((rule) => rule.selector === ".md .code:hover .copy, .md .code .copy:focus-visible, .md .code .copy.copied").declarations, { opacity: "1" });
    assert.equal(rules.find((rule) => rule.selector === ".md .code .copy.copied").declarations.color, "var(--ok)");
    assert.deepEqual(rules.find((rule) => rule.selector === ".md .code .copy .tick, .md .code .copy.copied .clip").declarations, { display: "none" });
    assert.deepEqual(rules.find((rule) => rule.selector === ".md .code .copy.copied .tick").declarations, { display: "inline" });
  });

  // A code block is a frame that does not scroll around a <pre> that does: the border is the
  // frame's and the button is placed against it, so a long line scrolled right leaves the button
  // in the corner. The <pre> is the one element on the page with a scrollbar — every other is
  // hidden — shown only when the code is wider than the block, thin, in the theme's faint colour.
  it("frames a code block that scrolls, with a thin themed scrollbar, the frame holding the border", () => {
    const frame = rules.find((rule) => rule.selector === ".md .code");
    assert.equal(frame.declarations.border, "1px solid var(--line)");
    assert.equal(frame.declarations.overflow, "hidden", "the scroller's bar is kept inside the rounded frame");
    const scroller = rules.find((rule) => rule.selector === ".md pre");
    assert.equal(scroller.declarations["overflow-x"], "auto", "a bar only when the code overflows");
    assert.equal(scroller.declarations["scrollbar-width"], "thin");
    assert.equal(scroller.declarations["scrollbar-color"], "var(--fg-faint) transparent");
    assert.equal(scroller.declarations.border, undefined, "the border is the frame's, not the scroller's");
    assert.equal(scroller.declarations.position, undefined, "the button is not placed against the scroller");
    assert.equal(rules.find((rule) => rule.selector === ".md pre::-webkit-scrollbar")?.declarations.display, "block");
    assert.equal(rules.find((rule) => rule.selector === ".md pre::-webkit-scrollbar-thumb")?.declarations.background, "var(--fg-faint)");
    assert.match(script, /for \(const pre of body\.querySelectorAll\("pre"\)\) \{\s*const block = document\.createElement\("div"\);\s*block\.className = "code";\s*pre\.replaceWith\(block\);\s*block\.append\(pre, copyButton\(\)\);\s*\}/, "the button goes on the frame, beside the <pre>");
  });

  it("draw a tool line in the dim mono of a machine word", () => {
    const line = rules.find((rule) => rule.selector === ".rows .line");
    assert.equal(line.declarations.color, "var(--fg-dim)");
  });

  // What the Leader is at is the same pill a stamp row is drawn with — the same component, the
  // same look — held to exactly one line whatever it says: a path that would wrap is cut with an
  // ellipsis, so the row never changes height as its words change. Nothing else is laid on it: it
  // stands in the pill row's flow under the rows, the middle of three columns, not stuck to an edge
  // and not floating over them; the middle column may shrink to nothing, so the ellipsis cuts it.
  it("hold the Leader's pill to exactly one line, cut with an ellipsis, and add nothing else to the pill", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.deepEqual(declared(".divider.doing span"), { "max-width": "100%", "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis", "vertical-align": "top" });
    assert.deepEqual(rules.filter((rule) => /\.doing\b/.test(rule.selector)).map((rule) => rule.selector), [".pills .doing", ".divider.doing span", ".divider.doing.off", ".divider.doing.stopping"]);
    assert.deepEqual(declared(".pills .doing"), { "grid-column": "2", margin: "0", "min-width": "0" });
    assert.equal(declared(".pills").position, "relative", "the pill row is in the panel's column, not over the rows");
    assert.equal(declared(".pills")["grid-template-columns"], "1fr minmax(0, auto) 1fr", "the pill centred, the jump pill's column as wide as the empty one across from it");
    assert.equal(declared(".divider.doing.off").color, "var(--bad)", "the word of a lost stream is red");
    assert.equal(rules.filter((rule) => /\.dock\b/.test(rule.selector)).length, 0, "no dock: the pill is in the rows' flow");
  });

  // Nothing on the page casts a shadow, not the pill, but the settings sheet, a layer over the rows
  // that floats on a soft one under its bottom edge. The stop glyph's ring is the box's own ground
  // drawn round it, not a shadow.
  it("cast no shadow anywhere on the page but the settings sheet's", () => {
    const shadows = rules.filter((rule) => rule.declarations["box-shadow"] !== undefined).map((rule) => `${rule.selector} { box-shadow: ${rule.declarations["box-shadow"]} }`);
    assert.deepEqual(shadows, [".sheet { box-shadow: 0 10px 16px -8px var(--shadow) }", ".composer .stop { box-shadow: 0 0 0 2px var(--bg) }"]);
  });

  // A Worker's jump pill sticks to the bottom edge of the rows it belongs to, at their right, not to
  // the viewport: a pill fixed to the viewport sits over whatever is open below the rows — the
  // reason input of a permission card, first of all — while a sticky last child of the rows sits
  // above it. The Leader's stands at the right of the pill row and only turns visible, so the
  // Leader's pill beside it never moves. Both wear the Leader's pill's look.
  it("keep a Worker's jump pill inside the rows at their bottom right edge, and the Leader's in the pill row", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    const pill = declared(".jump");
    assert.equal(pill.position, "sticky");
    assert.equal(pill.bottom, "0");
    assert.equal(pill.margin, "0 0 0 auto", "at the right edge");
    for (const key of ["background", "border", "border-radius", "padding", "font-size", "font-family"]) {
      assert.equal(pill[key], declared(key.startsWith("font") ? ".divider" : ".divider span")[key], `the jump pill's ${key} is the Leader's pill's`);
    }
    assert.deepEqual(declared(".jump.show"), { display: "block" }, "showing the pill changes its display only, never its position");
    assert.deepEqual(declared(".pills .jump"), { "grid-column": "3", "justify-self": "end", position: "static", margin: "0", display: "block", visibility: "hidden" });
    assert.deepEqual(declared(".pills .jump.show"), { visibility: "visible" }, "on the Leader's panel showing it takes no room it did not have");
  });

  // Every pin above reads the FIRST rule under a selector while the cascade takes the LAST, so a
  // second rule under the same selector would change the page behind a green pin.
  it("declare no selector twice", () => {
    const seen = new Set();
    for (const rule of rules) {
      const key = `${rule.media ?? ""}|${rule.keyframes ?? ""}|${rule.selector}`;
      assert.ok(!seen.has(key), `${rule.selector} is declared twice${rule.media === null ? "" : ` under @media ${rule.media}`}`);
      seen.add(key);
    }
    assert.ok(seen.size >= 50, `the stylesheet has only ${seen.size} rules, so this check read almost nothing`);
  });

  it("carry no raw colour outside the token blocks", () => {
    for (const rule of rules) {
      if (tokenBlocks.includes(rule)) continue;
      for (const [property, value] of Object.entries(rule.declarations)) {
        const where = `${rule.media === null ? "" : `${rule.media} `}${rule.selector} { ${property}: ${value} }`;
        assert.doesNotMatch(value, /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/i, where);
        for (const word of value.toLowerCase().match(/[a-z]+/g) ?? []) assert.ok(!NAMED.has(word), where);
      }
    }
  });

  // A var() naming a token the table does not declare renders as nothing: the browser drops the
  // declaration, and the page looks wrong without a word.
  it("name no token the table does not declare", () => {
    const declared = new Set(Object.keys(tokens.light));
    let used = 0;
    for (const rule of rules) {
      for (const [property, value] of Object.entries(rule.declarations)) {
        for (const [, name] of value.matchAll(/var\((--[\w-]+)/g)) {
          used += 1;
          assert.ok(declared.has(name), `${rule.selector} { ${property}: ${value} } names ${name}, which the table does not declare`);
        }
      }
    }
    assert.ok(used >= 20, `the stylesheet uses a token only ${used} times, so this check read almost nothing`);
  });

  it("give every class the page emits at least one rule", () => {
    const { emitted, selectors } = classes();
    for (const name of emitted) {
      if (UNSTYLED.has(name)) assert.doesNotMatch(selectors, named(name), `.${name} is styled now: take it out of UNSTYLED`);
      else assert.match(selectors, named(name), `no rule names .${name}`);
    }
  });

  it("name no class the page never emits", () => {
    const { emitted, selectors } = classes();
    for (const [, name] of selectors.matchAll(/\.([a-z][\w-]*)/gi)) {
      assert.ok(emitted.has(name), `.${name} matches nothing the page emits`);
    }
  });

  // The same for an attribute: `[data-x=…]` matches only an element the script stamps with
  // `dataset.x = …`, and the stamp is also what a click reads back — so a selector on an
  // attribute the script never sets parses, matches nothing, and says nothing.
  it("select no attribute the script never sets", () => {
    let seen = 0;
    for (const rule of rules) {
      for (const [, name] of rule.selector.matchAll(/\[data-([\w-]+)/g)) {
        seen += 1;
        const property = name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        assert.match(script, new RegExp(`dataset\\.${property} = `), `[data-${name}] matches nothing the script sets`);
      }
    }
    assert.ok(seen >= 1, "the stylesheet selects on no attribute, so this check read nothing");
  });
});

describe("the script", () => {
  // The format itself is clock.mjs's, checked in the log suite with the server's stamp rows.
  it("stamps a row with the server's own format, in the reader's zone", () => {
    assert.match(script, /import \{ stampOf \} from "\.\/clock\.mjs";/);
    assert.doesNotMatch(script, /new Intl\.DateTimeFormat/, "a formatter of the page's own is a second format");
    assert.match(script, /function stamp\(at\) \{\s*if \(at === undefined\) return \{ whole: "", clock: "" \};\s*return stampOf\(new Date\(at\)\);\s*\}/, "no zone: the reader's own");
  });

  // A page left open across an update takes the new page itself: the stream's snapshot names the
  // version the server runs, panels.mjs says whether it is not the one the page holds, and the page
  // reloads — with what was typed and not sent put in sessionStorage per panel and back into the
  // box when the panel is built.
  it("reloads when a snapshot names another version, keeping each unsent draft and the version it went for", () => {
    assert.match(script, /const data = JSON\.parse\(event\.data\);\s*if \(replaced\(state, \{ name, data \}, kept\(RELOADED_FOR\)\)\) \{\s*reloadFor\(data\.version\);\s*return;\s*\}/);
    assert.match(script, /for \(const \[name, panel\] of sections\) \{\s*panel\.leave\(\);\s*if \(panel\.box\.value !== ""\) unsent\[name\] = panel\.box\.value;\s*\}\s*try \{\s*sessionStorage\.setItem\(RELOADED_FOR, version\);\s*sessionStorage\.setItem\(DRAFTS, JSON\.stringify\(unsent\)\);\s*\} catch \(error\) \{\}\s*location\.reload\(\);/);
    assert.match(script, /if \(typeof drafts\[name\] === "string"\) \{\s*box\.value = drafts\[name\];\s*delete drafts\[name\];/, "a panel built after the reload gets its draft back");
  });

  // The page draws a pill only for a row the server stored as one (a stamp or a divider): it
  // names no day of its own, so every row drawn is the row of the conversation and nothing else.
  it("draws no pill of its own between two days, only the rows it is given", () => {
    assert.match(script, /import \{ html as markdownOf, row as rowOf, talks, unseen \} from "\.\/render\.mjs";/);
    assert.match(script, /const index = from \+ offset;\s*if \(unseen\(about\.rows, index\)\) continue;\s*const shown = rowOf\(/, "a row left out of the drawing is skipped, and counted all the same; the next row drawn is the one given");
    assert.doesNotMatch(script, /dayPill|panel\.day|dataset\.day/, "no pill is built for a day, none is told from a row, and the panel keeps no day");
    assert.match(script, /while \(panel\.rows\.firstElementChild !== stop\) panel\.rows\.firstElementChild\.remove\(\);\s*for \(const kept of/, "the trim takes the rows before the window and nothing else");
  });

  // The User's own row says what became of it, from the words panels.mjs picks: waiting — the
  // words beside the label, on the dashed ground — until the server writes the row again as
  // delivered, when the row it has changes ground, the words leave the label and the glyph goes in
  // beside the stamp, fitted with it; the panel's state at the draw says whether the wait is a
  // queue behind the turn under way.
  it("draws the User's row waiting on the dashed ground until the server says delivered, then changes the row it has", () => {
    assert.match(script, /if \(shown\.kind === "user"\) \{\s*const said = delivery\(shown\.delivered, panel\.section\.classList\.contains\("busy"\), panel\.name, waitedOf\(entry\)\);\s*if \(said\.wait\) \{\s*const tag = document\.createElement\("span"\);\s*tag\.className = "tag";\s*tag\.textContent = said\.text;\s*who\.append\(tag\);\s*line\.classList\.add\("pending"\);\s*\} else \{\s*meta\.append\(deliveredElement\(said\)\);\s*\}\s*\}/);
    assert.match(script, /function deliveredElement\(said\) \{\s*const st = document\.createElement\("span"\);\s*st\.className = "st";\s*st\.dataset\.whole = said\.text;\s*st\.dataset\.glyph = said\.glyph;\s*st\.textContent = said\.text;\s*return st;\s*\}/);
    assert.match(script, /if \(shown\.kind === "user" && !shown\.delivered\) panel\.waiting\.set\(index, line\);/);
    assert.match(script, /function deliveredRow\(panel, index, entry\) \{\s*const element = panel\.waiting\.get\(index\);\s*if \(element === undefined\) return;\s*panel\.waiting\.delete\(index\);\s*element\.classList\.remove\("pending"\);\s*element\.querySelector\("\.tag"\)\.remove\(\);\s*const time = element\.querySelector\("\.t"\);\s*time\.parentElement\.append\(deliveredElement\(delivery\(true, false, panel\.name, waitedOf\(entry\)\)\)\);\s*fitStamps\(\[time\]\);\s*\}/);
    assert.match(script, /for \(const index of about\.amended\.splice\(0\)\) \{[^}]*?\s*if \(about\.rows\[index\]\.delivered === true\) deliveredRow\(panel, index, about\.rows\[index\]\);\s*\}/);
    assert.match(script, /panel\.lines\.clear\(\);\s*panel\.waiting\.clear\(\);/, "a panel drawn afresh forgets whom it was waiting on");
    assert.match(script, /for \(const kept of \[panel\.bubbles, panel\.lines, panel\.waiting\]\) \{\s*for \(const \[index, element\] of kept\) \{\s*if \(!element\.isConnected\) kept\.delete\(index\);/, "the trim lets go of a waiting row it no longer holds");
  });

  // Every stamp is a click that points at its row from the panel's composer: the token from
  // panels.mjs, built from the whole stamp — never from what is on screen, which may be the clock
  // alone — goes into the box after a space, the box is told and takes the next keystroke; what is
  // sent is the box with every token spelled out.
  it("makes every stamp a click that puts a reference to its row into the composer at the cursor, sent as typed", () => {
    assert.match(script, /if \(entry\.at !== undefined\) \{\s*time\.title = REFERENCE;\s*time\.addEventListener\("click", \(\) => pointAt\(panel, refTo\(entry\.at\)\)\);\s*\}/);
    assert.match(script, /const REFERENCE = "click to reference this message in your reply";/);
    assert.match(script, /function pointAt\(panel, ref\) \{\s*\/\/ Nothing goes into the Leader's box while it records or transcribes\.\s*if \(panel\.voicePill !== null && dictation\.phase !== "idle"\) return;\s*panel\.leave\(\);\s*const box = panel\.box;\s*const put = insertRef\(box\.value, box\.selectionStart, box\.selectionEnd, ref\);\s*box\.value = put\.value;\s*box\.setSelectionRange\(put\.caret, put\.caret\);\s*box\.dispatchEvent\(new Event\("input"\)\);\s*if \(!box\.disabled\) box\.focus\(\);\s*\}/);
    assert.match(script, /composer\.addEventListener\("submit", \(event\) => \{\s*event\.preventDefault\(\);\s*if \(box\.value\.trim\(\) === ""\) \{\s*return;\s*\}\s*const text = withQuotes\(box\.value, quoted\);\s*box\.value = "";/, "a row's reference goes as typed; a status bullet's is spelled out");
    assert.doesNotMatch(script, /new Map\(\);\s*box\.addEventListener/, "no table is kept between the click and the send");
  });

  // A bullet of the Leader's status is a click too: its token, from panels.mjs, from the clock the
  // status is drawn with and its number, goes in as a row's does; the line that quotes the bullet
  // as drawn is kept by the page, in memory only, for the send. A link in the bullet stays a link,
  // a selection stays a selection, and a nested bullet quotes itself without the list in it.
  it("makes every bullet of the Leader's status a click that puts its token into the composer and keeps its quote for the send", () => {
    assert.match(script, /const quoted = new Map\(\);/);
    assert.doesNotMatch(script, /localStorage\.setItem\([^)]*quoted/, "nothing of it outlives the page");
    assert.match(script, /pointBullets\(panel, body, when\.clock\);/, "the clock the status is drawn with");
    assert.match(script, /body\.querySelectorAll\("li"\)\.forEach\(\(item, at\) => \{\s*item\.title = BULLET;/);
    assert.match(script, /if \(event\.target\.closest\("a, button"\) !== null \|\| String\(getSelection\(\)\) !== ""\) return;\s*event\.stopPropagation\(\);/);
    assert.match(script, /const own = item\.cloneNode\(true\);\s*for \(const list of own\.querySelectorAll\("ul, ol"\)\) list\.remove\(\);\s*const ref = statusRef\(clock, at \+ 1\);\s*quoted\.set\(ref, statusQuote\(clock, own\.textContent\)\);\s*pointAt\(panel, ref\);/, "the text as drawn, numbered from 1");
    assert.equal(rules.find((rule) => rule.selector === ".standing li").declarations.cursor, "pointer");
    assert.match(script, /quote\.className = "quote";\s*quote\.textContent = part\.text\.slice\(2\);/, "a quoting line in a User's row is drawn as a quote, its text as text");
    assert.deepEqual(rules.find((rule) => rule.selector === ".msg .text .quote").declarations, { "border-left": "3px solid var(--me-line)", "padding-left": "10px", color: "var(--me-dim)" }, "one line's height: no margin or padding above or below it");
  });

  // A reference in the User's row that names a drawn row is a link to it, focused the way a
  // message's other end is; one that names nothing drawn stays as typed. Every stamped row drawn
  // is kept by its index for it, and forgotten when the rows are drawn afresh.
  it("draws each reference in the User's row that names a drawn row as a link that focuses it", () => {
    assert.match(script, /\} else if \(shown\.kind === "user"\) \{\s*body\.className = "text";\s*quotedText\(body, shown\.text, rows, index, panel\);/);
    assert.match(script, /if \(!part\.quote\) \{\s*linkedText\(body, part\.text, rows, index, panel\);\s*continue;\s*\}/, "the lines that quote nothing are linked as before");
    assert.match(script, /for \(const ref of references\(rows, index, text\)\) \{\s*if \(ref\.index === null \|\| unseen\(rows, ref\.index\)\) continue;\s*body\.append\(text\.slice\(from, ref\.start\)\);/, "every panel links every row it holds, drawn or not");
    assert.doesNotMatch(script, /!panel\.bubbles\.has\(ref\.index\)/, "a Worker's panel links the rows it has drawn only");
    assert.match(script, /link\.addEventListener\("click", \(\) => focusIndex\(panel, ref\.index\)\);/, "the row is found when the link is clicked, never when it was made: the window moves");
    assert.match(script, /function focusIndex\(panel, index\) \{\s*let found = panel\.bubbles\.get\(index\);\s*if \(found === undefined && index < panel\.from\) \{\s*drawOlder\(panel, state\.panels\[panel\.name\], index\);\s*found = panel\.bubbles\.get\(index\);\s*\}\s*if \(found !== undefined\) focusRow\(panel, found\);\s*\}/, "a row the window let go is drawn back first");
    assert.match(script, /panel\.waiting\.set\(index, line\);\s*panel\.bubbles\.set\(index, line\);/);
    assert.match(script, /panel\.waiting\.clear\(\);\s*panel\.bubbles\.clear\(\);/);
    assert.match(script, /const line = rowElement\(entry, shown, panel, about\.rows, index\);/);
    assert.match(script, /if \(found !== null\) \{\s*focusRow\(leader, found\);\s*return;\s*\}/, "a message's other end goes through the same focus");
    assert.match(script, /function focusRow\(panel, found\) \{\s*if \(!found\.isConnected\) return;\s*if \(hiddenTalk\(found\)\) \{\s*found\.classList\.add\("revealed"\);\s*fitFolds\(\[found\]\);\s*\}\s*found\.classList\.remove\("collapsed"\);\s*panel\.view\.away = true;\s*found\.scrollIntoView\(\{ block: "start" \}\);/);
  });

  // The typing hold: a key that leaves text in the box tells the server, at most once a beat; one
  // that empties the box tells nothing.
  it("tells the server a key went into the box, at most once a beat", () => {
    assert.match(script, /box\.addEventListener\("input", \(\) => \{\s*if \(box\.value !== ""\) typed\(\);\s*\}\);/);
    assert.match(script, /const typed = \(\) => \{\s*const now = Date\.now\(\);\s*if \(typingBeat\(beat, now\)\) \{\s*beat = now;\s*call\(`\/sessions\/\$\{encodeURIComponent\(name\)\}\/typing`, \{ method: "POST" \}\)/);
  });

  // Speaking holds a turn as typing does: every draw of the voice parts while a dictation goes
  // tells the same beat, so a turn about to begin waits for the User's words.
  it("tells the typing hold the User is speaking while a dictation goes", () => {
    assert.match(script, /drawVoice\(panel\);\s*if \(dictation\.phase !== "idle"\) panel\.typed\(\);/);
  });

  // Several summaries in one turn, a row each: each waits its place in the queue and is said after
  // the one before has ended, and each that lands while the User speaks is one more unheard.
  it("says the summaries of several rows one after the other, in the order they came", () => {
    assert.match(script, /function saySpoken\(seat, index\) \{\s*playback\.queue\.push\(\{ seat, index \}\);\s*if \(playback\.current !== null\) return;[^]*?\s*playNext\(\);\s*\}/);
    assert.match(script, /const next = playback\.queue\.shift\(\);/, "the oldest goes first");
    assert.match(script, /if \(playback\.current\?\.abort === abort\) playNext\(\);/, "the next starts when this one has ended");
    assert.match(script, /function unheard\(more, replaced = playback\.unheard\) \{\s*playback\.unheard = new Set\(\[\.\.\.replaced, \.\.\.more\]\);/, "each unheard row adds to those already unheard");
  });

  // Voice mode never talks over the User: a summary that lands while the User speaks is left
  // unheard and lit, one cut off by the microphone is too, and the next line says how many.
  it("leaves a spoken summary unheard while the User speaks, and says how many with the next line", () => {
    assert.match(script, /if \(listening\(\{ phase: dictation\.phase \}\)\) unheard\(\[index\]\);\s*else saySpoken\(seat, index\);/);
    assert.match(script, /\/\/ mode is saying stops[^\n]*\n\s*stopForDictation\(\);/, "the microphone's press marks what it cuts off");
    assert.match(script, /const cut = \[playback\.current, \.\.\.playback\.queue\]\.filter\(\(one\) => one !== null && one\.seat === state\.leader\)\.map\(\(one\) => one\.index\);\s*clearSpeech\(\);\s*if \(cut\.length > 0\) unheard\(cut\);/);
    assert.match(script, /const missed = leads && state\.speech\?\.on === true \? playback\.unheard\.size : 0;\s*if \(missed > 0\) unheard\(\[\], \[\]\);/);
    assert.match(script, /body: JSON\.stringify\(\{ text, \.\.\.\(dictated \? \{ voice: true \} : \{\}\), \.\.\.\(missed > 0 \? \{ unheard: missed \} : \{\}\) \}\)/);
    assert.match(script, /if \(playback\.unheard\.size > 0\) unheard\(\[\], heardOf\(playback\.unheard, index\)\);\s*saySpoken\(panel\.name, index\);/, "a replay hears it");
    assert.match(script, /if \(!on && playback\.unheard\.size > 0\) unheard\(\[\], \[\]\);/, "Speech off forgets them");
    assert.match(source, /\.msg \.replay\.unheard \{ color: var\(--accent\); \}/);
  });

  // The User, 2026-12-07: a row's speaker glyph plays whatever the switch says; the switch stops
  // only what plays by itself. A speech event that changes nothing of Speech being on, or of this
  // tab being the one that plays, never cuts off a replay the User asked for.
  it("stops what is said only when Speech turns off or this tab stops playing, so a glyph plays with Speech off", () => {
    assert.match(script, /if \(\(speechWas\.on && !on\) \|\| \(speechWas\.mine && !mine\)\) clearSpeech\(\);\s*Object\.assign\(speechWas, \{ on, mine \}\);/);
    assert.match(script, /if \(panel\.leads && typeof entry\.spoken === "string"\) \{/, "every Leader row with a spoken part has its glyph");
    assert.match(script, /function rowArrived\(\{ seat, index, row \}\) \{\s*if \(seat !== state\.leader \|\| typeof row\?\.spoken !== "string" \|\| !plays\(\)\) return;/, "what lands plays by itself only with Speech on");
  });

  // A row's speaker glyph is a toggle: a click stops what is said and drops those waiting, then
  // plays the row unless it was the one being said; the row being said shows a stop square.
  it("stops the summary being said with its own glyph, and cuts in with another row's", () => {
    assert.match(script, /const playing = playback\.current\?\.seat === panel\.name \? playback\.current\.index : null;\s*clearSpeech\(\);\s*if \(replayAction\(\{ playing, index \}\) === "stop"\) return;/);
    assert.match(script, /replay\.dataset\.seat = panel\.name;/);
  });

  it("shows on the glyph of the row being said that a click stops it", () => {
    assert.match(script, /const said = playback\.current !== null && playback\.current\.seat === glyph\.dataset\.seat && playback\.current\.index === row;[^\n]*\n[^\n]*\n\s*const playing = said && sounding\(\);/);
    assert.match(script, /glyph\.classList\.toggle\("playing", playing\);\s*glyph\.setAttribute\("aria-pressed", String\(playing\)\);\s*glyph\.title = replayTitle\(\{ playing, unheard: lit \}\);/);
    assert.match(script, /playback\.current = null;\s*voicePanels\(\);\s*drawReplays\(\);\s*return;/, "the glyph goes back once nothing is said");
    assert.match(script, /playback\.current = current;\s*voicePanels\(\);\s*drawReplays\(\);/, "and is drawn again as its summary starts");
    assert.match(source, /\.msg \.replay\.playing \{ color: var\(--fg\); background: var\(--line\); \}/);
    assert.match(source, /\.msg \.replay\.playing \.stop \{ display: block; \}/);
  });

  // The glyph is a button in the look of the head's: the same rounded ground and white hover.
  it("draws a row's speaker glyph as a button in the look of the head's, centred in its row", () => {
    const rule = source.match(/\.msg \.replay \{([^}]*)\}/)[1];
    assert.match(rule, /align-self: center;/);
    assert.match(rule, /border-radius: 6px;/);
    assert.match(source, /\.msg \.replay:hover \{ color: var\(--fg\); background: var\(--line\); \}/);
    assert.match(source, /\.phead \.notify:hover \{ color: var\(--fg\); background: var\(--line\); \}/, "the head's hover it matches");
  });

  // Enter sends and the box grows: the page is never run here, so the wiring is read as text —
  // the key handler hands a send to the form, and every input resets the height to auto and
  // then sets it from the scroll height under the 40vh cap — without the reset the box never
  // shrinks back after a send or a deleted line.
  it("sends on Enter through the form, and grows the box with what is typed, capped at 40vh", () => {
    assert.match(script, /\} else if \(browsing === null && keyAction\(event\) === "send"\) \{\s*event\.preventDefault\(\);\s*composer\.requestSubmit\(\);/);
    assert.match(script, /box\.addEventListener\("input", autosize\)/);
    assert.match(script, /box\.style\.height = "auto";\s*const max = window\.innerHeight \* 0\.4;\s*box\.style\.height = `\$\{Math\.min\(box\.scrollHeight, max\)\}px`;/);
  });

  // Up at the start of a box: the panel's own prompts, from its rows; the draft set aside and put
  // back by Down past the newest, by Escape, and before a stamp is pointed at or the page reloads;
  // the prompt shown is read-only, greyed and has no caret; Enter or a click takes it, unsent.
  it("browses the prompts typed on the panel, the draft set aside, a prompt taken into the box and never sent", () => {
    assert.match(script, /const step = historyKey\(event, browsing !== null, box\.selectionStart === 0 && box\.selectionEnd === 0\);/);
    assert.match(script, /const list = prompts\(state\.panels\[name\]\?\.rows\);\s*if \(list\.length === 0\) return;\s*event\.preventDefault\(\);\s*browsing = \{ list, at: 0, draft: box\.value \};\s*box\.readOnly = true;/);
    assert.match(script, /if \(browsing\.at === 0\) stopBrowsing\(browsing\.draft\);/, "Down past the newest brings the draft back");
    assert.match(script, /\} else if \(step === "take"\) \{\s*event\.preventDefault\(\);\s*stopBrowsing\(browsing\.list\[browsing\.at\]\);/, "Enter takes the prompt and does not send");
    assert.match(script, /box\.addEventListener\("click", \(\) => \{\s*if \(browsing !== null\) stopBrowsing\(browsing\.list\[browsing\.at\]\);/);
    const browsing = rules.find((rule) => rule.selector === ".composer textarea.browsing")?.declarations;
    assert.equal(browsing["caret-color"], "transparent");
    assert.equal(browsing.color, "var(--fg-dim)");
  });

  // The placeholder is a property of the box, not a word of the page's own, so it is read here and
  // not in the literal list chat.test.mjs pins. The whole sentence when it fits the box on one line,
  // its head when the box is too narrow — measured in the box's own font, and again whenever the
  // box changes width; while a turn runs the sentence says so, and that Enter still sends.
  it("says in the empty box whom a message reaches and which key sends it, the whole sentence only where it fits", () => {
    assert.match(script, /const whole = busy \? `\$\{name\} is working — Enter still sends` : `Message \$\{name\} — Enter sends, Shift\+Enter for a new line`;/);
    assert.match(script, /box\.placeholder = textWidth\(whole, box\) <= room \? whole : busy \? `\$\{name\} is working` : `Message \$\{name\}`;/);
    assert.match(script, /const busy = section\.classList\.contains\("busy"\);/, "the sentence follows the panel's own busy mark");
    assert.match(script, /new ResizeObserver\(fitPlaceholder\)\.observe\(box\);/);
    assert.match(script, /gauge\.measureText\(text\)\.width/);
    assert.match(script, /gauge\.font = `\$\{style\.fontStyle\} \$\{style\.fontWeight\} \$\{style\.fontSize\} \$\{style\.fontFamily\}`;/, "the gauge measures in the box own font");
    assert.match(script, /const room = box\.clientWidth - parseFloat\(style\.paddingLeft\) - parseFloat\(style\.paddingRight\);/, "the room is the box inner width");
  });

  // The theme is the page's own choice: set before the first paint by a script that must sit above
  // the stylesheet (below it, a page kept dark paints light first), flipped by the toggle, kept
  // under one key, and carried to the theme-color meta so an installed app's title bar follows.
  it("links the shared tokens and markdown rules before its own stylesheet", () => {
    const linked = source.indexOf('<link rel="stylesheet" href="/md.css">');
    assert.ok(linked !== -1 && linked < source.indexOf("<style>"), "the page does not link /md.css before its own styles");
  });

  it("sets the stored theme above the stylesheet, flips it on the toggle, keeps it and repaints the title bar", () => {
    const head = source.indexOf("<script>");
    assert.ok(head !== -1, "no head script");
    assert.ok(head < source.indexOf("<style>"), "the head script sits below the stylesheet");
    const headScript = source.slice(head, source.indexOf("</script>", head));
    assert.match(headScript, /document\.documentElement\.dataset\.theme = localStorage\.getItem\("openovai-theme"\) === "dark" \? "dark" : "light";/);
    assert.match(headScript, /catch \(error\) \{ document\.documentElement\.dataset\.theme = "light"; \}/);
    assert.match(script, /function applyTheme\(theme\) \{\s*document\.documentElement\.dataset\.theme = theme;\s*try \{ localStorage\.setItem\("openovai-theme", theme\); \} catch \(error\) \{\}\s*document\.cookie = `openovai-theme-\$\{location\.port\}=\$\{theme\}; SameSite=Strict; Path=\/; Max-Age=31536000`;/);
    assert.match(script, /themeMeta\.content = getComputedStyle\(document\.documentElement\)\.getPropertyValue\("--panel-2"\)\.trim\(\)/);
    assert.match(script, /themeToggle\.addEventListener\("click", \(\) => applyTheme\(document\.documentElement\.dataset\.theme === "dark" \? "light" : "dark"\)\);/);
  });

  // Reaching a reader who is not at the page: a browser notification, through the browser's own
  // system, for a card appearing on any panel and for the Leader's turn ending — read off the event
  // against the state before it is applied, and told after the draw. Never while the page is
  // visible, never with the switch off, never without the browser's permission; one per panel at
  // a time, since the tag is the seat; a click brings the page and the panel back. No sound of
  // the page's own.
  it("notifies through the browser on a card and on the Leader's reply, only while the page is not visible and the switch is on", () => {
    assert.match(script, /import \{[^}]*\bCARD\b[^}]*\bREPLY\b[^}]*\bnoticed\b[^}]*\} from "\.\/panels\.mjs"/);
    assert.match(script, /const data = JSON\.parse\(event\.data\);\s*if \(replaced\([^\n]*\n[^\n]*\n\s*return;\s*\}\s*(?:\/\/[^\n]*\n\s*)*const notice = noticed\(state, \{ name, data \}\);\s*applyEvent\(state, \{ name, data \}\);\s*keepLines\(\);\s*draw\(\);\s*if \(notice !== null\) notified\(notice\);/, "read against the state before the event is applied, told after the draw");
    assert.match(script, /function notified\(\{ seat, kind \}\) \{\s*if \(document\.visibilityState === "visible" \|\| !notifyOn\(kind\)\) return;\s*if \(!\("Notification" in window\) \|\| Notification\.permission !== "granted"\) return;/);
    assert.match(script, /const body = kind === CARD \? `\$\{seat\} requires your action` : `\$\{seat\} finished their turn`;/, "the body names the seat and says which of the two it is");
    assert.match(script, /new Notification\(title\(state\), \{ body, tag: seat \}\)/, "one per panel at a time: the tag is the seat");
    assert.match(script, /shown\.addEventListener\("click", \(\) => \{\s*window\.focus\(\);\s*sections\.get\(seat\)\?\.section\.scrollIntoView\(\{ block: "nearest" \}\);\s*shown\.close\(\);/);
    assert.doesNotMatch(script, /new Audio\(|<audio|\.play\(\)/, "a sound of the page's own");
  });

  // The two switches, on the Leader's head after the theme toggle: the action-needed notification
  // and the end-of-turn notification, each off until the browser's storage says on — off on any
  // other value, and off when there is no storage to ask. The browser's own permission is asked
  // from the click that turns a switch on, as browsers require, and from nowhere else: a page that
  // asked at load would be a page that asks on every visit. And the switch lights only once the
  // browser has granted: the click waits for the prompt, and a refusal, a dismissal, an earlier
  // refusal or a browser without notifications leaves the switch off, in storage too.
  it("keeps the two switches in the settings sheet, off by default, in storage, asks the browser only from a switch turned on, and lights only once granted", () => {
    assert.match(script, /\["Notifications", notifySwitch\(CARD\), notifySwitch\(REPLY\)\],/);
    assert.match(script, /\[CARD\]: \{ key: "openovai-notify-action", label: "Action-needed notifications", icon: ALERT, name: "Action needed", what: "[^"]+", on: "Notifying when someone requires your action while this page is not visible — click to stop", off: "Not notifying when someone requires your action — click to start" \},/);
    assert.match(script, /\[REPLY\]: \{ key: "openovai-notify-turn", label: "End-of-turn notifications", icon: BELL, name: "End of turn", what: "[^"]+", on: "Notifying when the Leader finishes a turn while this page is not visible — click to stop", off: "Not notifying when the Leader finishes a turn — click to start" \},/);
    assert.match(script, /function notifyOn\(kind\) \{\s*try \{ return localStorage\.getItem\(NOTIFY\[kind\]\.key\) === "on"; \} catch \(error\) \{ return false; \}/, "off until the store says on, and off when there is no store");
    assert.match(script, /button\.addEventListener\("click", async \(\) => \{\s*let on = !notifyOn\(kind\);\s*if \(on && "Notification" in window && Notification\.permission === "default"\) await Notification\.requestPermission\(\);\s*if \(on && \(!\("Notification" in window\) \|\| Notification\.permission !== "granted"\)\) on = false;\s*try \{ localStorage\.setItem\(NOTIFY\[kind\]\.key, on \? "on" : "off"\); \} catch \(error\) \{\}\s*show\(\);/, "the click waits for the prompt and stays off unless the browser granted");
    assert.equal(script.match(/requestPermission/g).length, 1, "the browser is asked from the switch and nowhere else");
    assert.match(script, /switched\(button, on\);\s*button\.title = on \? NOTIFY\[kind\]\.on : NOTIFY\[kind\]\.off;/, "the tooltip says which way the switch is");
  });

  // The Leader's head keeps four buttons: the messages, the status, the speaker and the gear, last.
  // The gear drops the settings sheet with everything else, grouped: a row each, its icon, its name
  // over one plain line of what it does, and its switch or what its press does.
  it("keeps four buttons on the Leader's head, the gear last, and puts the rest in the gear's sheet, grouped", () => {
    assert.match(script, /tools\.append\(commsSwitch\(rows\), statusSwitch\(standing\), gear\);/);
    assert.match(script, /gear\.before\(speaker\);/, "the speaker before the gear, out of the composer");
    assert.doesNotMatch(script, /controls\.append\(speaker\)/);
    assert.match(script, /settingsSheet\(section, headLine, gear, \[\s*\["Look", themeToggle\],\s*\["Notifications", notifySwitch\(CARD\), notifySwitch\(REPLY\)\],\s*\["Voice", facts\.dictation, facts\.speech, facts\.voices\],\s*\["Sessions", facts\.auto\.leader, facts\.auto\.workers\],\s*\["Server", facts\.reload, facts\.restart\],\s*\]\);/);
    assert.match(script, /button\.innerHTML = `<span class="ico">\$\{icon\}<\/span><span class="what"><b>\$\{name\}<\/b><span>\$\{what\}<\/span><\/span>\$\{control\}`;/, "icon, name, what it does, the control");
    assert.match(script, /function switched\(button, on\) \{\s*button\.classList\.toggle\("on", on\);\s*button\.setAttribute\("aria-checked", String\(on\)\);/, "a switch says its state to a screen reader too");
    assert.match(script, /const ALERT = '<svg[^']*<circle cx="12" cy="12" r="9\.5"\/><path d="M12 7\.5v5\.5M12 16\.5h\.01"\/>/, "an exclamation mark in a circle");
    assert.equal(rules.find((rule) => rule.selector === ".sheet .opt.on .switch")?.declarations.background, "var(--accent)", "a switch on is lit");
    assert.equal(rules.find((rule) => rule.selector === ".sheet .group:not(:has(> .opt:not([hidden])))")?.declarations.display, "none", "a group with nothing shown is not drawn");
  });

  // While Speech is on, the Voice group picks the voice: US or UK and female or male, then the
  // voice's name between a step back and a step on through that pair. A toggle goes to its pair's
  // first voice, a step to the next or the one before; each sets it for every tab and, once Speech
  // is ready, says the sample here at once. A press on the name says it again.
  it("picks the voice Speech speaks in from two toggles and a stepper, and plays its sample at once", () => {
    assert.match(script, /pickVoice\(voicesOf\(toggle\.dataset\.accent \?\? accent, toggle\.dataset\.sex \?\? sex\)\[0\]\);/, "a toggle goes to its pair's first voice");
    assert.match(script, /by\.addEventListener\("click", \(\) => pickVoice\(stepVoice\(voiceNow\(\), Number\(by\.dataset\.by\)\)\)\)/);
    assert.match(script, /querySelector\("\.named"\)\.addEventListener\("click", \(\) => sayVoice\(\+\+voicePick\.ticket\)\);/, "the name says it again");
    assert.match(script, /panel\.facts\.voices\.hidden = !speaks\.on;/, "only while Speech is on");
    assert.match(script, /panel\.facts\.voices\.querySelector\("\.named"\)\.textContent = now\.name;/);
    assert.match(script, /call\("\/speech\/voice", \{ method: "POST", headers: \{ "content-type": "application\/json" \}, body: JSON\.stringify\(\{ voice: id \}\) \}\)/);
    assert.match(script, /\(await answered\.json\(\)\)\.state !== "ready"\) return;\s*await sayVoice\(ticket\);/, "the sample only once Speech is ready");
    assert.match(script, /if \(ticket !== voicePick\.ticket\) return;/, "only the newest press plays");
    assert.doesNotMatch(source, /<select/, "no dropdown");
    assert.equal(rules.find((rule) => rule.selector === ".sheet .voices .seg button.on")?.declarations.color, "var(--accent)");
    const declared = (selector) => rules.find((rule) => rule.selector === selector && rule.media === null)?.declarations;
    assert.equal(declared(".sheet .voices")["grid-template-columns"], "1fr 1fr", "the two toggles side by side on one line");
    assert.equal(declared(".sheet .voices .stepper")["grid-column"], "1 / -1", "the name and its steps the picker's width, on a second");
    assert.equal(declared(".sheet .voices[hidden]").display, "none");
  });

  // Dictation is a switch of the sheet's own, before Speech: its line says what turning it on
  // means and, once on, the language. Speech is independent of it (the User, 2026-12-07): its
  // switch says what turning it on means (speechSwitch), and it and the head's speaker are there
  // and work whatever Dictation is. The head's speaker is a toggle in the look of the others there:
  // crossed out while off, plain and lit while on, no colour of its own.
  it("switches dictation from the sheet, keeps Speech's switch and the head's speaker whatever Dictation is, and draws the speaker as the other toggles", () => {
    assert.match(script, /facts\.dictation = sheetRow\(MICROPHONE, "Dictation", "", SWITCH\);/);
    assert.match(script, /facts\.dictation\.addEventListener\("click", \(\) => switchVoice\(state\.voice\?\.on !== true\)\);/);
    assert.match(script, /call\("\/voice\/switch", \{ method: "POST", headers: \{ "content-type": "application\/json" \}, body: JSON\.stringify\(\{ on \}\) \}\)/);
    assert.match(script, /panel\.facts\.dictation\.querySelector\("\.what span"\)\.textContent = listens\?\.what \?\? "";\s*switched\(panel\.facts\.dictation, listens\?\.on === true\);/);
    assert.doesNotMatch(script, /facts\.listens|dictationLine/, "no separate language line");
    assert.match(script, /speaker\.innerHTML = SPEAKER_LIT \+ SPEAKER_SLASHED;/);
    assert.match(script, /const SPEAKER_SLASHED = '<svg class="slashed"[^']*<path d="M1 1l22 22"\/><\/svg>';/, "crossed out as the other toggles are");
    assert.match(script, /speaker\.className = "notify";/, "no look of its own: the toggles' .on");
    assert.match(script, /facts\.speech = sheetRow\(SPEAKER, "Speech", "", SWITCH\);/);
    assert.match(script, /const speaking = speechSwitch\(state\.speech\);\s*panel\.facts\.speech\.hidden = speaking === null;/);
    assert.match(script, /panel\.facts\.speech\.querySelector\("\.what span"\)\.textContent = speaking\?\.what \?\? "";\s*switched\(panel\.facts\.speech, speaking\?\.on === true\);/);
    assert.match(script, /const speaks = speakerButton\(state\.speech\);\s*panel\.speaker\.hidden = !speaks\.shown;/, "the head's speaker whatever Dictation is");
    assert.doesNotMatch(script, /Needs dictation|speaks\.disabled|speakerButton\(state\.voice/, "nothing of Speech waits for Dictation");
    assert.doesNotMatch(source, /Voice mode|voice mode/, "the feature is Speech wherever a person reads it");
  });

  // The sheet slides down from under the head over the rows, never pushing them: out of the flow,
  // the panel's full width, as tall as what it holds and scrolling inside past about half the
  // panel; fast, and with less motion asked for it just appears. The gear, Esc, or a press outside
  // it and the gear slides it up; hidden once up, so Tab never lands in it.
  it("slides the settings sheet over the rows from under the head, and up again on the gear, Esc or a press outside", () => {
    const declared = (selector, media = null) => rules.find((rule) => rule.selector === selector && rule.media === media)?.declarations;
    assert.equal(declared(".sheet-clip").position, "absolute");
    assert.equal(declared(".sheet-clip").left, "0");
    assert.equal(declared(".sheet-clip").right, "0");
    assert.equal(declared(".sheet-clip")["max-height"], "55%");
    assert.equal(declared(".sheet-clip").visibility, "hidden");
    assert.equal(declared(".sheet-clip.open").visibility, "visible");
    assert.equal(declared(".sheet")["overflow-y"], "auto");
    assert.equal(declared(".sheet").background, "var(--raised)", "its own raised ground, a layer over the rows in both themes");
    assert.equal(declared(".sheet").border, "1px solid var(--raised-line)");
    assert.equal(declared(".sheet-clip")["padding-bottom"], "18px", "room for the shadow under its bottom edge");
    assert.equal(declared(".sheet-clip.open .sheet")["pointer-events"], "auto", "and a press in that room reaches the rows");
    assert.equal(declared(".sheet").transform, "translateY(-100%)");
    assert.equal(declared(".sheet").transition, "transform .15s ease-out");
    assert.equal(declared(".sheet")["flex-wrap"], "wrap", "columns while wide, one while narrow");
    assert.equal(declared(".sheet .group").flex, "1 1 160px");
    assert.equal(declared('.sheet .group[data-group="voice"]').flex, "2 1 260px", "the Voice column wider, for the picker");
    assert.equal(declared(".sheet-clip.open .sheet").transform, "none");
    assert.equal(declared(".sheet, .sheet-clip", "(prefers-reduced-motion: reduce)")?.transition, "none");
    assert.match(script, /gear\.addEventListener\("click", \(\) => settings\.slide\(!settings\.open\)\);/);
    assert.match(script, /if \(settings\.open && !sheet\.contains\(event\.target\) && !gear\.contains\(event\.target\)\) settings\.slide\(false\);/);
    assert.match(script, /sheet: settings\.open,/, "Esc reads whether it is down");
    assert.match(script, /if \(does === "sheet"\) settings\.slide\(false\);/);
    const notify = rules.find((rule) => rule.selector === ".phead .notify");
    assert.ok(notify !== undefined, "no rule for the switch");
    assert.equal(notify.declarations.cursor, "pointer");
    assert.equal(notify.declarations.border, "0");
    assert.equal(notify.declarations.width, "22px");
    assert.equal(notify.declarations.color, "var(--fg-faint)");
    assert.equal(rules.find((rule) => rule.selector === ".phead .notify.on")?.declarations.color, "var(--fg)", "lit while on");
    assert.equal(rules.find((rule) => rule.selector === ".phead .notify svg")?.declarations.width, "15px");
    assert.equal(rules.find((rule) => rule.selector === ".phead .notify .lit")?.declarations.display, "none", "the lit icon is not drawn while off");
    assert.equal(rules.find((rule) => rule.selector === ".phead .notify.on .lit")?.declarations.display, "block", "and is while on");
    assert.equal(rules.find((rule) => rule.selector === ".phead .notify.on .slashed")?.declarations.display, "none", "the slashed icon is not drawn while on");
  });

  // The first switch on the Leader's head: the messages between the Leader and the
  // Workers, and one Worker's to another, shown until the browser's storage says hidden — shown on
  // any other value and when there is no storage. The switch keeps a class on the Leader's rows and
  // the stylesheet hides by it, so a click redraws nothing; what the User typed to a Worker is
  // never among what it hides.
  it("hides the messages between sessions on the Leader's panel from a switch on its head, shown by default, in storage", () => {
    assert.match(script, /rows\.className = "rows";\s*(?:\/\/[^\n]*\n\s*)*const standing = leads \? document\.createElement\("div"\) : null;[\s\S]{0,1200}tools\.append\(commsSwitch\(rows\), /, "on the Leader's head only, first of its buttons");
    assert.match(script, /const COMMS = \{ key: "openovai-comms", label: "Messages between the Leader and Workers", on: "Showing messages between the Leader and Workers — click to hide them", off: "Hiding messages between the Leader and Workers — click to show them" \};/);
    assert.match(script, /function commsShown\(\) \{\s*try \{ return localStorage\.getItem\(COMMS\.key\) !== "hidden"; \} catch \(error\) \{ return true; \}/, "shown until the store says hidden, and shown when there is no store");
    assert.match(script, /button\.addEventListener\("click", \(\) => \{\s*try \{ localStorage\.setItem\(COMMS\.key, commsShown\(\) \? "hidden" : "shown"\); \} catch \(error\) \{\}\s*show\(\);/);
    assert.match(script, /button\.classList\.toggle\("on", on\);\s*button\.title = on \? COMMS\.on : COMMS\.off;\s*rows\.classList\.toggle\("comms-hidden", !on\);/, "the switch's state is the class on the rows");
    assert.match(script, /button\.className = "notify";\s*button\.setAttribute\("aria-label", COMMS\.label\);\s*button\.innerHTML = TALK \+ TALK_SLASHED;/, "an icon button in the notify switches' style");
    assert.match(script, /const TALK_SLASHED = '<svg class="slashed"[^']*M1 1l22 22"\/>/, "the same icon, with a slash across it");
    const hide = rules.find((rule) => rule.selector === ".rows.comms-hidden .msg:is(.peer-in, .peer-out, .overheard):not(.revealed)");
    assert.equal(hide?.declarations.display, "none", "sent, received and overheard rows are off the panel while hidden, save a revealed one");
    assert.match(script, /const TALKING = "\.msg:is\(\.peer-in, \.peer-out, \.overheard\)";/, "the script names the rows as the stylesheet does");
  });

  // The Leader's status is drawn as a message row is — who, the stamp, the label beside it, the
  // markdown — between the rows and the bottom area, so below the Leader's pill and above the
  // composer; as tall as its text, the rows taking what is left, and a heading in it is a plain
  // line as a paragraph is. Its stamp asks the Leader for a check and is no reference: nothing
  // goes into the box.
  it("draws the Leader's status as a message row whose stamp asks the Leader for a check, never a reference", () => {
    const drawn = script.slice(script.indexOf("function drawStanding(panel)"), script.indexOf("function deliveredElement(said)"));
    assert.ok(drawn.length > 500, "drawStanding was not found");
    assert.match(drawn, /line\.className = "msg status";/);
    assert.match(drawn, /label\.textContent = STATUS_WHO;/);
    assert.match(drawn, /meta\.append\(who, time, st\);/, "who, then the stamp, then the label, as a row's meta");
    assert.match(drawn, /body\.className = "md";\s*body\.innerHTML = markdownOf\(status\.text, status\.viewable, status\.root\);/, "markdown, as a reply");
    assert.match(drawn, /time\.title = STATUS_TITLE\(state\.leader\);\s*time\.addEventListener\("click", async \(\) => \{\s*const answered = await call\("\/status\/check", \{ method: "POST" \}\)\.catch\(\(\) => null\);\s*if \(!answered\?\.ok\) await failedBeside\(time, answered, "Not asked"\);\s*\}\);/, "a check that was not asked is said beside the stamp");
    assert.doesNotMatch(drawn, /pointAt|insertRef|REFERENCE/, "the stamp puts nothing in the box");
    assert.match(drawn, /if \(status === null\) \{\s*panel\.standing\.replaceChildren\(\);/, "nothing before the first confirmation");
    const standing = rules.find((rule) => rule.selector === ".standing").declarations;
    assert.equal(standing["max-height"], undefined, "as tall as its text: no cap, so nothing in it waits below a scroll");
    assert.deepEqual([standing.flex, standing["min-height"], standing["overflow-y"]], ["0 1 auto", "0", "auto"], "it gives way, scrolling inside, only when the bottom area it is in reaches its cap");
    assert.match(script, /\[standing, cards, composer\]/, "in the bottom area, which never shrinks, so long rows never squeeze it");
    assert.match(drawn, /for \(const heading of body\.querySelectorAll\("h1, h2, h3, h4, h5, h6"\)\) \{\s*const plain = document\.createElement\("p"\);\s*plain\.append\(\.\.\.heading\.childNodes\);\s*heading\.replaceWith\(plain\);\s*\}/, "a heading in the status is a paragraph, at body size");
    assert.equal(rules.find((rule) => rule.selector === ".msg.status .bubble").declarations.background, "var(--reply)", "the ground of a reply");
  });

  it("shows the Leader's status from a switch on its head, shown by default, in storage", () => {
    assert.match(script, /function statusShown\(\) \{\s*try \{ return localStorage\.getItem\(SHOW_STATUS\.key\) !== "hidden"; \} catch \(error\) \{ return true; \}/, "shown until the store says hidden, and shown when there is no store");
    assert.match(script, /button\.title = on \? SHOW_STATUS\.on : SHOW_STATUS\.off;\s*standing\.classList\.toggle\("off", !on\);/, "the switch's state is the class on the status");
    assert.equal(rules.find((rule) => rule.selector === ".standing:empty, .standing.off").declarations.display, "none");
  });

  // A row the switch hides is still reached from a click elsewhere: focusRow reveals it and
  // measures its fold, since it measured nothing hidden. Folded again, or double-clicked with no
  // fold, it hides again; turning the switch off hides every revealed row, turning it on measures
  // the folds of the rows drawn hidden. A hidden row landing is no row for the pill.
  it("reveals a hidden message reached from a click, hides it again on its fold, and never counts it as landed", () => {
    assert.match(script, /if \(hiddenTalk\(found\)\) \{\s*found\.classList\.add\("revealed"\);\s*fitFolds\(\[found\]\);\s*\}\s*found\.classList\.remove\("collapsed"\);/, "revealed and measured while still folded, then opened");
    assert.match(script, /function hiddenTalk\(row\) \{\s*return row\.matches\(`\.rows\.comms-hidden \$\{TALKING\}:not\(\.revealed\)`\);/);
    assert.match(script, /if \(line\.classList\.contains\("collapsed"\) \|\| !line\.classList\.contains\("foldable"\)\) line\.classList\.remove\("revealed"\);/, "the fold hides it again");
    assert.match(script, /if \(on\) fitFolds\(rows\.querySelectorAll\(TALKING\)\);\s*else for \(const revealed of rows\.querySelectorAll\("\.revealed"\)\) revealed\.classList\.remove\("revealed"\);/, "off hides every revealed row; on measures the folds drawn hidden");
    assert.match(script, /if \(!hiddenTalk\(line\)\) \{\s*landed = true;\s*if \(line\.classList\.contains\("msg"\)\) messages \+= 1;\s*\}/, "a hidden row does not land, nor count as a message landed");
  });

  // The pill: one control on every panel that takes the reader to the newest row. A scroll that
  // leaves the reader more than 80px above the newest shows it saying "↓ Latest"; on the Leader's
  // panel, a draw that appended messages while they were there says "↓ N new" on it, N the
  // messages that landed below since they left (tool lines are not counted), and a scroll never
  // turns that back. It goes, and the count with it, once a scroll brings them near the newest or
  // a click takes them there. On a Worker's panel it is a child of the rows (sticky needs a
  // scrolling ancestor) and their LAST child after every draw, or the rows appended after it
  // would carry it up into the middle of the panel; on the Leader's it is in the pill row.
  it("shows the pill when the reader is not near the newest, counts the messages that land below them, and takes them there on a click", () => {
    assert.match(script, /const nearTheNewest = \(rows\) => rows\.scrollHeight - rows\.scrollTop - rows\.clientHeight < 80;/);
    assert.match(script, /const LATEST = "↓ Latest";\s*const NEW_ROWS = \(count\) => `↓ \$\{count\} new`;/);
    assert.match(script, /\n    const jump = document\.createElement\("button"\);\s*jump\.type = "button";\s*jump\.className = "jump";/, "every panel has its pill, a class since an id is one to a page");
    assert.match(script, /return \{ name, leads, /, "whether a panel is the Leader's is a word of its own, never read off the pill");
    assert.match(script, /\n      rows\.append\(jump\);\n/, "a Worker's pill is a child of the rows");
    assert.match(script, /const tail = leads \? null : jump;/, "every row lands before a Worker's pill, so it stays the last child and sticks to the bottom edge");
    assert.match(script, /if \(landed && !panel\.view\.follow && panel\.leads && !near\) \{\s*panel\.unread\.count \+= messages;\s*panel\.jump\.classList\.add\("show"\);\s*panel\.jump\.textContent = panel\.unread\.count > 0 \? NEW_ROWS\(panel\.unread\.count\) : LATEST;\s*\}/);
    assert.match(script, /rows\.addEventListener\("scroll", \(\) => \{\s*if \(nearTheNewest\(rows\)\) \{\s*jump\.classList\.remove\("show"\);\s*unread\.count = 0;\s*\} else if \(!jump\.classList\.contains\("show"\)\) \{\s*jump\.textContent = LATEST;\s*jump\.classList\.add\("show"\);\s*\}\s*\}\);/, "away from the newest the pill is there, and a pill already there keeps its words; near it, the count starts again");
    assert.match(script, /jump\.addEventListener\("click", \(\) => \{\s*rows\.scrollTop = rows\.scrollHeight;\s*jump\.classList\.remove\("show"\);\s*unread\.count = 0;/);
    assert.match(script, /return \{ landed, messages, added, folded \};/, "drawRange answers how many messages landed");
  });

  // What the Leader is at: the same pill a stamp row is drawn with, made once with the panel and
  // never taken out — "Waiting for instructions" off a turn, the server's word on one — its words
  // changed in place, in the pill row under the rows, so it stays in sight whatever they are
  // scrolled to. It never comes and never goes, so it moves no row and never counts as one
  // landing. A Worker's panel has none, and no pill row.
  it("draws what the Leader is at as the same pill a stamp row is drawn with, made with the panel, in the pill row under the rows, changed in place", () => {
    const draw = script.slice(script.indexOf("function drawPanel(panel)"), script.indexOf("// ------------------------------------------------------------------------------- the page"));
    assert.match(script, /let doing = null;\s*let tip = null;\s*let pills = null;\s*let voicePill = null;\s*let voiceBar = null;\s*if \(leads\) \{\s*doing = pill\(LINE_WAITING\);\s*doing\.classList\.add\("doing"\);[^]*?pills = document\.createElement\("div"\);\s*pills\.className = "pills";\s*pills\.append\(side, doing, jump, tip\);\s*\}/, "the Leader's panel has its pill from the start, the same pill a stamp row is drawn with, and a Worker's none");
    assert.match(draw, /if \(panel\.doing !== null\) \{\s*panel\.doing\.firstElementChild\.textContent = pillLine\(state, panel\.name\);\s*if \(!panel\.tip\.hidden\) \{\s*panel\.tip\.textContent = pillTitle\(state, panel\.name\);\s*panel\.tip\.hidden = panel\.tip\.textContent === "";\s*\}\s*const tone = pillTone\(state, Date\.now\(\)\);\s*panel\.doing\.classList\.toggle\("off", tone === "off"\);\s*panel\.doing\.classList\.toggle\("stopping", tone === "stopping"\);\s*\}\n/, "a hover that shows is said again at every draw, and goes with nothing left to say");
    assert.doesNotMatch(draw, /panel\.doing\.remove\(\)|panel\.doing = /, "the pill is never taken out nor made again");
    assert.doesNotMatch(draw.slice(draw.indexOf("if (panel.doing !== null) {"), draw.indexOf("if (landed && panel.view.follow")), /landed =/, "its words changing is not a row landing: it moves no row");
    assert.match(script, /jump, unread, tail, doing, tip, standing, stood: null, box,/, "the panel keeps the pill it was made with");
  });

  // The pill's hover is the page's own, not the browser's title: the native tooltip was seen cut
  // and drawn past the window's bottom edge on the User's desktop. It shows HOVER_DELAY after the
  // pointer came, says what is true then (a run's time is the time now), goes when the pointer
  // leaves or a key is pressed, opens upward from the pill within the pill row's width, one line
  // per item, and takes no pointer.
  it("says what dictation is doing in a voice pill at the left of the pill row, never in the box, and holds the box read-only meanwhile", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.equal(declared(".pills .dictation")["grid-column"], "1");
    assert.equal(declared(".pills .dictation")["justify-self"], "start");
    assert.match(script, /side\.className = "dictation";\s*side\.append\(voicePill, voiceBar\);/, "the pill, and its controls at its right");
    assert.equal(rules.some((rule) => rule.selector.includes("voice-line")), false, "nothing is drawn over the box");
    assert.match(script, /panel\.voicePill\.textContent = line\?\.text \?\? "";/);
    assert.match(script, /panel\.box\.classList\.toggle\("dictating", busy\);\s*panel\.box\.readOnly = busy;/, "read-only, not disabled: focus stays");
    assert.doesNotMatch(script, /box\.disabled = busy/);
    assert.match(script, /composer\.addEventListener\(\s*"keydown",\s*\(event\) => \{\s*if \(event\.target !== box \|\| event\.isComposing\) return;[^]*?voiceKey\(event, [^]*?dictationDoes\(name, does\);\s*\},\s*true,\s*\);/, "Tab is read in the Leader's box, before the box's own keys");
  });

  // The User, 2026-12-03: the microphone leaves the composer, and the voice pill is always there at
  // the left of the pill row: "Dictate" at rest, greyed and never red, its click starting a
  // dictation; with voice input off it is there, greyed, and its hover says how to turn it on.
  it("takes the microphone out of the composer and keeps the voice pill there, saying Dictate at rest", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.equal(rules.some((rule) => /\.composer \.voice/.test(rule.selector)), false, "no microphone in the composer");
    assert.match(script, /controls\.className = "controls";\s*controls\.append\(stop\);\s*composer\.append\(box, controls\);/, "the composer keeps only the turn's stop");
    assert.doesNotMatch(script, /controls\.append\(voice\)|voice\.innerHTML = MICROPHONE/);
    assert.match(script, /const ofVoice = voiceLine\(\{ voice: state\.voice, [^)]*\}\);\s*const ofSpeech = ofVoice === null \? speechLine\(\{ [^\n]*\}\) : null;\s*const line = ofVoice \?\? ofSpeech \?\? dictateLine\(state\.voice, \{ microphone: microphone\(\) \}\);\s*panel\.voicePill\.hidden = line === null;/, "at rest the pill says Dictate");
    assert.match(script, /dictate: dictation\.phase === "idle" && dictateLine\(state\.voice, \{ microphone: microphone\(\) \}\)\?\.disabled === false \}\);[\s\S]*?else if \(does === "dictate"\) dictate\(name\);/, "a click on Dictate starts a dictation");
    assert.equal(declared(".pills .voice-pill.idle").cursor, "pointer");
    assert.equal(declared(".pills .voice-pill").color, "var(--fg-faint)", "greyed at rest");
    assert.equal(declared(".pills .voice-pill").visibility, undefined, "never hidden for want of words");
    assert.equal(declared(".pills .voice-pill.off").opacity, ".55");
  });

  // The User, 2026-12-03: the blinking microphone confused; nothing of dictation blinks.
  // The User, 2026-12-03 (lab feedback 5): the page never shows the ellipsis character, only three
  // full stops, for consistency, in the monospace font above all. Every text the page can show is
  // made in lib/chat, so its code, comments aside, holds none; the one left reads the models' text
  // (the sentences a spoken summary is cut into), and shows nothing.
  it("shows three full stops, never the ellipsis character", () => {
    const dir = path.join(repo, "lib", "chat");
    const found = [];
    for (const file of fs.readdirSync(dir).filter((name) => /\.(mjs|js|html)$/.test(name))) {
      const code = fs.readFileSync(path.join(dir, file), "utf8").replace(/\/\*[^]*?\*\//g, "").replace(/<!--[^]*?-->/g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
      for (const line of code.split("\n").filter((one) => one.includes("…"))) found.push(`${file}: ${line.trim()}`);
    }
    assert.deepEqual(found, ["speech.mjs: return plain === \"\" ? [] : plain.split(/(?<=[.!?…])\\s+/).filter((one) => /[\\p{L}\\p{N}]/u.test(one));"]);
  });

  // The User, 2026-12-03 (lab feedback 5): every pill is in the monospace font: the voice pill (what
  // dictation and voice mode say, one element), the activity pill and the dividers, and Latest.
  it("draws every pill in the monospace font", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    for (const selector of [".pills .voice-pill", ".divider", ".jump"]) assert.equal(declared(selector)["font-family"], "var(--mono)", selector);
    assert.equal(rules.some((rule) => /voice-pill|\.divider|\.jump/.test(rule.selector) && (rule.declarations["font-family"] ?? "var(--mono)") !== "var(--mono)"), false, "no state of a pill sets another");
    assert.equal(rules.some((rule) => /voice-pill|\.divider|\.jump/.test(rule.selector) && /^(?!inherit$)/.test(rule.declarations.font ?? "inherit")), false, "nor a font shorthand");
  });

  it("blinks nothing of dictation", () => {
    assert.equal(rules.some((rule) => /voice/.test(rule.selector) && rule.declarations.animation !== undefined), false);
    assert.doesNotMatch(source, /@keyframes voice/);
  });

  // The controls right of the pill: Abort, Pause or Resume, Stop and Send, drawn from voiceControls
  // with every block the microphone hands over, so a glyph is written only when it changes; a
  // press on one leaves the focus where it was, and each does what its key does.
  it("draws the dictation's controls right of the pill, each doing what its key does, and keeps a press on one its own", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.match(script, /for \(const does of \["abort", "pause", "stop", "send"\]\) \{[^]*?button\.addEventListener\("mousedown", \(event\) => event\.preventDefault\(\)\);\s*button\.addEventListener\("click", \(\) => \{\s*typeHere\(\);\s*dictationDoes\(name, does\);\s*\}\);/);
    assert.match(script, /const controls = voiceControls\(\{ phase: dictation\.phase, sends: dictation\.sends \}\);\s*panel\.voiceBar\.hidden = controls === null;/);
    assert.match(script, /const glyph = control\.glyph;\s*if \(button\.dataset\.glyph !== glyph\) \{\s*button\.dataset\.glyph = glyph;\s*button\.innerHTML = DICTATION_GLYPHS\[glyph\];\s*\}/, "the glyph is written only when it changes");
    assert.match(script, /button\.title = control\.title;\s*button\.setAttribute\("aria-label", `\$\{control\.label\} \(\$\{control\.key\}\)`\);/, "the hover names what it does and its key");
    assert.equal(declared(".pills .voice-controls svg")["pointer-events"], "none", "the press and the release land on the button, which stays");
    assert.equal(declared(".pills .voice-controls[hidden]").display, "none");
    assert.match(script, /else if \(does === "abort" && dictation\.phase !== "idle" && dictation\.phase !== "starting"\) abortDictation\(panel\);/);
    assert.match(script, /else if \(does === "pause" && dictation\.phase === "recording"\) pauseDictation\(\);\s*else if \(does === "pause" && dictation\.phase === "paused"\) unpauseDictation\(\);/);
    assert.match(script, /else if \(\(does === "stop" \|\| does === "send"\) && \(dictation\.phase === "recording" \|\| dictation\.phase === "paused"\)\) finishDictation\(panel, does === "send"\);/);
  });

  // The User, 2026-12-03 (lab feedback 1): the pill is never Tab-selected. The Dictate pill and its
  // four controls are out of the Tab order and never show a focus ring; a press on them takes no
  // focus, and a click puts the focus back in the Leader's box, where the typing goes. The keys
  // are the keyboard's way to them.
  it("keeps the Dictate pill and its controls out of the Tab order, ringless, and the focus in the Leader's box", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.match(script, /voicePill\.className = "voice-pill";\s*voicePill\.tabIndex = -1;/);
    assert.match(script, /button\.dataset\.does = does;\s*button\.tabIndex = -1;/);
    assert.match(script, /voicePill\.addEventListener\("mousedown", \(event\) => \{\s*event\.preventDefault\(\);\s*pressed = shown\(\);\s*\}\);/, "a press takes no focus");
    assert.match(script, /voicePill\.addEventListener\("click", \(\) => \{\s*const was = pressed \?\? shown\(\);\s*pressed = null;\s*typeHere\(\);/);
    assert.match(script, /const typeHere = \(\) => \{\s*if \(!box\.disabled\) box\.focus\(\);\s*\};/);
    assert.deepEqual(declared(".pills .voice-pill:focus, .pills .voice-controls button:focus"), { outline: "none" });
  });

  // The User, 2026-12-03 (lab feedback 2, 4): the pill has one width while its controls show, so they
  // never move under the mouse: as wide as the longest it says then (in the pill's monospace font,
  // a ch a character), the text centred in it (the User, 14:28, to look at), with the pill's own padding
  // and border and nothing added. With no controls (at rest, voice off, an install, the microphone
  // being asked for, voice mode's lines, a notice after a dictation) it is as wide as its text.
  it("holds the pill at one width only while its controls show, wide enough for all it says then", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    const voice = { on: true, state: "ready", detail: "", language: "en" };
    const states = [{ phase: "recording", elapsed: 600_000 }, { phase: "paused", elapsed: 600_000 }, { phase: "working" }, { phase: "working", sends: true }].map((at) => voiceLine({ voice, ...at }).text);
    const widest = Math.max(...states.map((text) => text.length));
    assert.equal(widest, "Listening... 10:00".length);
    assert.equal(declared(".pills .voice-pill").padding, "2px 12px");
    assert.equal(declared(".pills .voice-pill").border, "1px solid var(--line)");
    assert.equal(declared(".pills .voice-pill").font.includes("inherit") && declared(".pills .voice-pill")["font-family"], "var(--mono)", "a ch is a character");
    assert.deepEqual(declared(".pills .voice-pill.fixed"), { width: `calc(${widest}ch + 26px)`, "text-align": "center" });
    assert.match(script, /const controls = voiceControls\(\{ phase: dictation\.phase, sends: dictation\.sends \}\);\s*panel\.voiceBar\.hidden = controls === null;\s*panel\.voicePill\.classList\.toggle\("fixed", controls !== null\);/);
    assert.equal(script.match(/classList\.toggle\("fixed"/g).length, 1);
  });

  // The User, 2026-12-03 (lab feedback 3): a notice is one or two words, read in its second; the text
  // in the box says the rest.
  it("says what came of a dictation in one or two words", () => {
    const notices = [...script.matchAll(/voiceSaid\("([^"]+)"/g)].map((match) => match[1]);
    const taken = script.match(/const VOICE_TAKEN = "([^"]+)";/)[1];
    assert.equal(script.match(/voiceSaid\(/g).length - 1, notices.length + script.match(/voiceSaid\(VOICE_TAKEN,/g).length, "every notice is a literal the check can read");
    for (const notice of [...notices, taken]) assert.ok(notice.split(" ").length <= 2, `"${notice}" is one or two words`);
  });

  // The User, 2026-12-03 (lab feedback 1): a notice such as "No speech" stays a second at most,
  // then the pill says Dictate again.
  it("keeps what came of a dictation in the pill for a second at most", () => {
    assert.match(script, /const VOICE_SAID_FOR = 1000;/);
    assert.match(script, /dictation\.saidTimer = setTimeout\(\(\) => \{\s*dictation\.said = null;\s*voicePanels\(\);\s*\}, VOICE_SAID_FOR\);/);
  });

  // While a dictation goes its keys are the whole page's, read before anything else, so a focused
  // button never takes Space or Enter as its own click; Space up too, since a button clicks then.
  it("reads the dictation's keys on the whole page while one goes, before a focused button can", () => {
    assert.match(script, /document\.addEventListener\(\s*"keydown",\s*\(event\) => \{\s*if \(dictation\.phase === "idle" \|\| event\.isComposing\) return;[^]*?event\.target === panel\.box\) return;\s*const does = voiceKey\(event, \{ usable: true, phase: dictation\.phase, inBox: false \}\);\s*if \(does === null\) return;\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);\s*dictationDoes\(name, does\);\s*\},\s*true,\s*\);/);
    assert.match(script, /document\.addEventListener\(\s*"keyup",\s*\(event\) => \{\s*if \(dictation\.phase === "idle" \|\| event\.key !== " "\) return;\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);\s*\},\s*true,\s*\);/);
    assert.match(script, /dictating: dictation\.phase === "recording" \|\| dictation\.phase === "paused" \|\| dictation\.phase === "working",/, "Esc aborts a paused one too");
    assert.match(script, /else if \(does === "abort"\) abortDictation\(/);
  });

  // Enter or Send while the text is still made marks it, and it is sent as it lands, whatever
  // voice mode is; Tab and Stop never send, and voice mode no longer sends by itself.
  it("sends a dictation as its text lands when Send or Enter asked for it, and only then", () => {
    assert.match(script, /else if \(does === "send" && dictation\.phase === "working"\) \{\s*dictation\.sends = true;\s*voicePanels\(\);\s*\}/);
    assert.match(script, /putDictated\(panel, said\.text, dictation\.sends\);/);
    assert.match(script, /if \(!send\) return;\s*if \(box\.disabled\) voiceSaid\("Kept", [^)]*\);\s*else panel\.composer\.requestSubmit\(\);/);
    assert.match(script, /putDictated\(panel, kept\.text\);/, "what an abort keeps is never sent");
    assert.doesNotMatch(script, /SEND_AFTER|Sending\.\.\.|keepUnsent/, "voice mode only reads replies aloud");
  });

  // Pause cuts the stretch there and sends it, drops what the microphone hears, and holds the
  // clock; Resume starts a new stretch and moves the clock on by the pause.
  it("pauses a dictation between two stretches, its clock held, and resumes with a new stretch", () => {
    assert.match(script, /function heard\(capture, block\) \{\s*if \(dictation\.phase === "paused"\) return;/);
    assert.match(script, /dictation\.phase = "paused";\s*dictation\.pausedAt = Date\.now\(\);\s*dictation\.meter = 0;\s*if \(capture\.length > 0\) sendStretch\(samplesOf\(joined\(capture\.blocks, capture\.length\), capture\.context\.sampleRate\), false\);\s*Object\.assign\(capture, \{ blocks: \[\], length: 0, levels: \[\], sum: 0, count: 0 \}\);/);
    assert.match(script, /function unpauseDictation\(\) \{\s*dictation\.started \+= Date\.now\(\) - dictation\.pausedAt;\s*dictation\.phase = "recording";/);
    assert.match(script, /const elapsed = \(dictation\.phase === "paused" \? dictation\.pausedAt : Date\.now\(\)\) - dictation\.started;/);
  });

  // The User, 2026-12-01: voice mode silent after an update, the pill saying "Speaking…". A page that
  // reloaded by itself may not make a sound before a press on it: the first press lets it, and a
  // summary waits for that, the pill saying so, never "Speaking…".
  it("lets the page make a sound at the first press on it, and never says Speaking while nothing can be heard", () => {
    assert.match(script, /for \(const type of \["mousedown", "keydown", "touchend"\]\) document\.addEventListener\(type, unlockAudio, true\);/);
    assert.match(script, /if \(!\(await audible\(abort\.signal\)\)\) break;\s*await new Promise\(\(resolve\) => \{\s*const source = audio\(\)\.createBufferSource\(\);/, "every sentence waits until it can be heard");
    assert.match(script, /const sounding = \(\) => playback\.current !== null && playback\.current\.sounded && playback\.context\?\.state === "running";/);
    assert.match(script, /speechLine\(\{ speech: state\.speech, playing: sounding\(\), blocked: playback\.blocked \}\)/);
    assert.match(script, /playback\.context\.addEventListener\("statechange", \(\) => \{\s*voicePanels\(\);\s*drawReplays\(\);\s*\}\);/);
    assert.match(script, /else if \(does === "hear"\) audio\(\);\s*else if \(does === "clear"\) clearSpeech\(\);/, "a click on Click to hear plays, never stops");
  });

  // Review of r29: "Speaking..." showed through the first fetch and the model's load after the idle
  // stop, before anything sounded. A summary is drawn as said only once its first sentence plays.
  it("says Speaking only once the summary's first sentence has started to play", () => {
    assert.match(script, /const current = \{ \.\.\.next, abort, sounded: false \};\s*playback\.current = current;/);
    assert.match(script, /source\.start\(\);\s*if \(!current\.sounded\) \{\s*current\.sounded = true;\s*voicePanels\(\);\s*drawReplays\(\);\s*\}/);
  });

  // Review of r29: the voice picker kept naming a voice the server refused.
  it("goes back to the server's voice when the server refuses the one picked", () => {
    assert.match(script, /if \(answered === null \|\| !answered\.ok\) \{\s*if \(ticket === voicePick\.ticket\) \{\s*voicePick\.picked = null;\s*voicePanels\(\);\s*\}\s*return;\s*\}/);
  });

  // The User, 2026-12-04: silent after a night's sleep and another VT, the pill saying "Speaking...",
  // until a reload. A context that sat idle may play to nobody and still be "running": a summary
  // said from rest gets a fresh one, and one said while another is current waits in the queue.
  it("says a summary from rest on a fresh AudioContext, never cutting one being said", () => {
    assert.match(script, /function saySpoken\(seat, index\) \{\s*playback\.queue\.push\(\{ seat, index \}\);\s*if \(playback\.current !== null\) return;\s*playback\.context\?\.close\(\)\.catch\(\(\) => \{\}\);\s*playback\.context = null;\s*playNext\(\);\s*\}/);
    assert.match(script, /function audio\(\) \{\s*if \(playback\.context === null\) \{\s*playback\.context = new AudioContext\(\);/, "the next sound makes the context again");
  });

  // The User, 2026-12-14: back from another VT, the first click started the waiting
  // summaries, "Speaking..." on the pill, and nothing was heard; a click on a glyph, which says it on
  // a fresh context, was. A context the browser held back is marked held and never resumed: the
  // press, or the page coming into view or focus, closes it and says the summary being said again
  // from its start on a fresh one, the rest waiting in the order they came.
  it("never resumes a context the browser held back: a press, the view or the focus restarts the summary on a fresh one", () => {
    assert.match(script, /if \(context\.state === "running" \|\| signal\.aborted\) return !signal\.aborted;\s*context\.held = true;\s*playback\.blocked = true;/, "a context found not running is held");
    assert.match(script, /if \(playback\.context\.state === "suspended" && playback\.context\.held !== true\) playback\.context\.resume\(\)\.catch\(\(\) => \{\}\);/, "audio() never resumes a held context");
    assert.match(script, /function unlockAudio\(\) \{\s*const does = unlockAction\(\{ held: playback\.context\?\.held === true, context: playback\.context !== null, speech: state\.speech\?\.on === true \}\);\s*if \(does === "renew"\) renewHeld\(\);\s*else if \(does === "wake"\) audio\(\);\s*\}/);
    assert.match(script, /function renewHeld\(\) \{\s*const current = playback\.current;\s*playback\.context\.close\(\)\.catch\(\(\) => \{\}\);\s*playback\.context = null;\s*if \(current === null\) return;\s*playback\.current = null;\s*playback\.queue\.unshift\(\{ seat: current\.seat, index: current\.index \}\);\s*current\.abort\.abort\(\);/, "the summary goes back to the head of the queue, its context closed");
    assert.match(script, /current\.abort\.abort\(\);\s*try \{\s*playback\.source\?\.stop\(\);\s*\} catch \(error\) \{\}\s*playback\.source = null;\s*playNext\(\);\s*\}/, "and is said again from its first sentence");
    assert.match(script, /document\.addEventListener\("visibilitychange", \(\) => \{\s*if \(document\.visibilityState === "visible"\) unlockAudio\(\);\s*\}\);\s*window\.addEventListener\("focus", unlockAudio\);/);
    assert.equal(script.match(/playback\.context\.resume\(\)/g).length, 1, "the one resume() of what is said is audio()'s");
  });

  // The install starts on the User's click or Tab, its progress and its failure are the pill's.
  it("asks for the install from the pill, Tab and a failed install's pill", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.match(script, /function installVoice\(\) \{\s*call\("\/voice\/install", \{ method: "POST" \}\)/);
    assert.match(script, /if \(state\.voice\?\.state === "uninstalled" \|\| state\.voice\?\.state === "failed"\) \{\s*installVoice\(\);\s*return;\s*\}/, "the pill's click and Tab install");
    assert.match(script, /voicePill\.addEventListener\("click", \(\) => \{\s*const was = pressed \?\? shown\(\);\s*pressed = null;\s*typeHere\(\);\s*const does = pillPress\(\{ \.\.\.was, /, "a click acts on what the pill showed when it was pressed");
    assert.match(script, /pressed = shown\(\);/);
    assert.match(script, /if \(does === "install"\) installVoice\(\);\s*else if \(does === "retry"\) call\("\/speech\/retry", \{ method: "POST" \}\)/, "a click on a failed install's pill tries that install again");
    assert.match(script, /panel\.voicePill\.dataset\.from = ofVoice !== null \? "voice" : ofSpeech !== null \? "speech" : line !== null \? "dictate" : "";/, "the pill keeps which line drew it");
    assert.match(script, /voiceKey\(event, \{ usable: dictateLine\(state\.voice, \{ microphone: microphone\(\) \}\)\?\.disabled === false, /, "Tab tries again after a failed install");
    assert.equal(declared(".pills .voice-pill.failed").cursor, "pointer");
  });

  it("sweeps the voice pill full when the text comes, with the work's last step, and lands the text as the sweep ends", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.match(script, /const VOICE_SWEEP_FOR = 120;/);
    assert.equal(declared(".pills .voice-pill.working").transition, "background-size .12s linear", "the sweep is the fill's own move, and the text lands as it ends");
    assert.match(script, /else \{\s*\/\/[^\n]*\n\s*dictation\.progress = \{ done: 1, upto: 1, pace: 0 \};\s*dictation\.progressAt = Date\.now\(\);\s*voicePanels\(\);\s*await new Promise\(\(resolve\) => setTimeout\(resolve, VOICE_SWEEP_FOR\)\);\s*if \(abort\.signal\.aborted\) return;\s*\/\/[^\n]*\n\s*putDictated\(panel, said\.text, dictation\.sends\);\s*\}/);
  });

  it("fills the voice pill while listening as far as each block of the microphone is loud, in the sweep's look, and steps without a move when less motion is asked for", () => {
    const declared = (selector, media = null) => rules.find((rule) => rule.selector === selector && rule.media === media)?.declarations;
    const recording = declared(".pills .voice-pill.recording");
    const working = declared(".pills .voice-pill.working");
    for (const property of ["background-image", "background-repeat"]) assert.equal(recording[property], working[property], `${property}: the fill looks like the sweep's`);
    assert.equal(recording.color, "var(--bad)");
    assert.equal(recording.transition, "background-size .1s linear");
    assert.equal(declared(".pills .voice-pill.recording", "(prefers-reduced-motion: reduce)").transition, "none");
    assert.match(script, /let loud = 0;\s*for \(const sample of block\) \{\s*loud \+= sample \* sample;/);
    assert.match(script, /dictation\.meter = meterOf\(10 \* Math\.log10\(loud \/ block\.length\), dictation\.meter\);\s*voicePanels\(\);\s*const cut = pauseCut/, "every block redraws the pill");
    assert.match(script, /\} else if \(line\?\.look === "recording"\) \{\s*panel\.voicePill\.style\.backgroundSize = `\$\{\(dictation\.meter \* 100\)\.toFixed\(1\)\}% 100%`;/);
    assert.match(script, /dictation\.meter = 0;\s*dictation\.clock = setInterval\(voicePanels, 1000\);/, "a new recording starts empty");
  });

  // A second press on Stop, voice turned off while recording or paused, the worklet's wiring
  // throwing, and a second tab: none of them drops a dictation or leaves the microphone open.
  it("never aborts on a second press of Stop, releases the microphone whatever ends the recording, and says when another tab took the voice", () => {
    assert.match(script, /if \(does === "start" && dictation\.phase === "idle"\) dictate\(name\);/, "only Abort aborts: Stop again while the text is made does nothing");
    assert.match(script, /async function dictate\(name\) \{[^]*?if \(dictation\.phase !== "idle"\) return;/);
    assert.match(
      script,
      /try \{\s*context = new AudioContext\(\);(?:(?!\} catch)[^])*new AudioWorkletNode(?:(?!\} catch)[^])*node\.connect\(context\.destination\);(?:(?!\} catch)[^])*\} catch \(error\) \{\s*for \(const track of stream\.getTracks\(\)\) track\.stop\(\);\s*context\?\.close\(\)/,
      "the wiring sits inside the try whose catch stops the tracks",
    );
    assert.match(script, /function voiceChanged\(\) \{\s*if \(\(dictation\.phase === "recording" \|\| dictation\.phase === "paused"\) && state\.voice\?\.state !== "ready"\) \{\s*abortDictation\(/);
    assert.match(script, /draw\(\);\s*if \(notice !== null\) notified\(notice\);\s*if \(name === "voice"\) voiceChanged\(\);/);
    // Another tab took the voice: told at this one's next stretch, or in its last one's answer.
    assert.match(script, /const VOICE_TAKEN = "Other tab";/);
    assert.match(script, /function dictationTaken\(\) \{\s*if \(dictation\.capture !== null\) endCapture\(dictation\.capture\);\s*dictation\.abort\?\.abort\(\);[^]*?dictation\.phase = "idle";[^]*?voiceSaid\(VOICE_TAKEN, "[^"]*What is in the box stays\."\);/);
    assert.match(script, /if \(said\.replaced === true\) \{\s*if \(dictation\.id === id\) dictationTaken\(\);\s*return null;\s*\}\s*if \(!answered\.ok\)/);
    assert.doesNotMatch(script, /said\.taken/, "`taken` is the word of a stretch accepted (202), never of one refused");
    assert.match(script, /if \(abort\.signal\.aborted\) return;\s*if \(said\.replaced === true\) \{\s*dictationTaken\(\);\s*return;\s*\}\s*if \(said\.cancelled === true\) return;/);
  });

  it("gives the Leader's pill a hover of the page's own, opening upward, and no title", () => {
    const declared = (selector) => rules.find((rule) => rule.selector === selector)?.declarations;
    assert.doesNotMatch(script, /doing\.title|\.doing\.title/, "no browser title on the pill: its tooltip can be cut by the window's edge");
    assert.match(script, /const HOVER_DELAY = 500;/);
    assert.match(script, /tip\.className = "tip";\s*tip\.id = `tip-\$\{name\}`;\s*tip\.setAttribute\("role", "tooltip"\);\s*tip\.hidden = true;\s*doing\.setAttribute\("aria-describedby", tip\.id\);/, "a tooltip to assistive technology, hidden until it shows");
    assert.match(script, /doing\.addEventListener\("pointerenter", \(\) => \{\s*clearTimeout\(coming\);\s*coming = setTimeout\(\(\) => \{\s*tip\.textContent = pillTitle\(state, name\);\s*tip\.hidden = tip\.textContent === "";\s*\}, HOVER_DELAY\);\s*\}\);/, "said again as it shows, and only with something to say");
    assert.match(script, /doing\.addEventListener\("pointerleave", hideTip\);\s*document\.addEventListener\("keydown", hideTip\);/);
    assert.match(script, /const hideTip = \(\) => \{\s*clearTimeout\(coming\);\s*tip\.hidden = true;\s*\};/, "a pointer that left before it showed never shows it");
    assert.equal(declared(".pills").position, "relative", "the hover is placed against the pill row");
    const tip = declared(".pills .tip");
    assert.equal(tip.position, "absolute");
    assert.equal(tip.bottom, "calc(100% + 4px)", "it opens upward from the pill, over the rows, never past the window's bottom");
    assert.equal(tip["max-width"], "100%", "never wider than the pill row, so the panel never cuts it at a side");
    assert.equal(tip["white-space"], "pre-line", "one line per item");
    assert.equal(tip["pointer-events"], "none", "the pointer stays on the pill");
    assert.equal(tip.display, undefined, "a display of its own would beat the hidden attribute");
  });

  // A pill never leaves its place and never moves, not even within one task: every row lands
  // BEFORE the tail (a Worker's jump pill; the end of the Leader's rows, whose pills are under
  // them), and rows drawn afresh take out every child but the tail. The User saw a pill taken out
  // and put back as a flicker.
  it("never removes or moves the pill when a row lands: rows go in before it", () => {
    const draw = script.slice(script.indexOf("function drawPanel(panel)"), script.indexOf("// ------------------------------------------------------------------------------- the page"));
    assert.match(draw, /const land = \(element\) => panel\.rows\.insertBefore\(element, panel\.tail\);/);
    assert.doesNotMatch(draw, /panel\.rows\.append\(|panel\.rows\.prepend\(|replaceChildren\(|insertBefore\(panel\.(?:doing|jump)\b|panel\.(?:doing|jump)\.remove\(\)/, "a row appended after the pill, or the pill put back, moves it");
    assert.match(draw, /for \(const child of \[\.\.\.panel\.rows\.children\]\) if \(child !== panel\.tail\) child\.remove\(\);/, "rows drawn afresh keep the pill where it is");
    assert.doesNotMatch(script, /rows\.append\(doing\)|rows\.insertBefore\(doing\b/, "the Leader's pill among the rows scrolls away with them");
  });

  // The words on that line move at panels.mjs's pace, not the server's: after every event the
  // page asks `advance` when the next word is due and keeps one timer for that moment — cleared
  // and set again on every event and every firing, none while nothing waits — and draws when it
  // fires. No polling: nothing runs while no word waits.
  it("keeps one timer for the next word due on any tool line, set from advance after every event and every firing", () => {
    assert.match(script, /import \{[^}]*\badvance\b[^}]*\} from "\.\/panels\.mjs"/);
    assert.match(script, /let lineTimer = null;\s*function keepLines\(\) \{\s*clearTimeout\(lineTimer\);\s*const due = advance\(state, Date\.now\(\)\);\s*if \(due !== null\) \{\s*lineTimer = setTimeout\(\(\) => \{\s*keepLines\(\);\s*draw\(\);\s*\}, Math\.max\(0, due - Date\.now\(\)\)\);\s*\}\s*\}/);
    assert.equal(script.match(/keepLines\(\);/g).length, 2, "called from the stream's handler and from its own firing, nowhere else");
  });

  // Every panel follows its newest row or not, on its own: a word of the panel's, decided by
  // `following` at every tick of the page's timer and nowhere else, true from the start. The
  // draw writes one scroll: a panel that follows is pinned to its newest in the task its rows
  // landed in, before the next paint, since left to the timer the bottom shows pushed off the
  // edge for a few frames. One that does not follow is left exactly where the reader has it,
  // whatever lands — the jump pill says so.
  it("leaves a panel that does not follow exactly where the reader has it when rows land, and pins one that follows before the next paint", () => {
    const draw = script.slice(script.indexOf("function drawPanel(panel)"), script.indexOf("// ------------------------------------------------------------------------------- the page"));
    assert.doesNotMatch(draw, /scrollIntoView/);
    assert.equal(draw.match(/scrollTop =/g).length, 1, "the draw writes one scroll position");
    assert.match(draw, /if \(landed && panel\.view\.follow && !atTheNewest\(panel\.rows\)\) panel\.rows\.scrollTop = panel\.rows\.scrollHeight;/, "only when rows landed on a panel that follows, and only down to the newest");
    assert.match(draw, /if \(landed && !panel\.view\.follow && panel\.leads && !near\) \{\s*panel\.unread\.count \+= messages;\s*panel\.jump\.classList\.add\("show"\);/, "the pill hangs on the panel's word");
    assert.doesNotMatch(draw, /panel\.rows\.scrollHeight - panel\.rows\.scrollTop - panel\.rows\.clientHeight < \d/, "the draw measures nothing itself: a box that grew hides the last lines, and a measure here would call a following panel gone");
  });

  // Only a hand that moved the rows away from the newest lets a panel go: a wheel up, an up key
  // on the rows (which hold the focus for it), a finger moving down the screen, and a scroll that
  // took the rows up with their height unchanged — the bar dragged up, the browser's find — each
  // noted as `away` until the next tick. A scroll of the page's own — a row landing, a taller
  // box, a resize, a fold, rows drawn or taken off above — is no word from the reader, and a panel
  // that follows is pinned back at the next tick; at the newest again, however the rows got
  // there, a panel follows.
  it("follows its newest row until a hand moves the rows away, and again once they are back at it", () => {
    assert.match(script, /const atTheNewest = \(rows\) => rows\.scrollHeight - rows\.scrollTop - rows\.clientHeight < 4;/);
    assert.match(script, /const view = \{ follow: true, away: false \};/, "a panel follows from the start, no hand on it yet");
    assert.match(script, /rows\.addEventListener\("wheel", \(event\) => \{\s*if \(event\.deltaY < 0\) movedAway\(\);\s*\}, \{ passive: true \}\);/, "a wheel up is a hand, a wheel down is not: at the newest it moves nothing, and a row landing then must not let go");
    assert.match(script, /rows\.tabIndex = -1;\s*rows\.addEventListener\("keydown", \(event\) => \{\s*if \(\["ArrowUp", "PageUp", "Home"\]\.includes\(event\.key\)\) movedAway\(\);/, "the up keys, on the rows that hold the focus");
    assert.match(script, /rows\.addEventListener\("touchmove", \(event\) => \{\s*const at = event\.touches\[0\]\.clientY;\s*if \(at > finger\) movedAway\(\);\s*finger = at;/, "a finger moving down the screen");
    assert.match(script, /rows\.addEventListener\("scroll", \(\) => \{\s*if \(rows\.scrollTop < top && rows\.scrollHeight === height && !atTheNewest\(rows\)\) movedAway\(\);\s*measure\(\);\s*\}\);/, "a scroll up off the newest with the height as it was is a hand; any other scroll of the rows says nothing");
    assert.match(script, /const measure = \(\) => \{\s*top = rows\.scrollTop;\s*height = rows\.scrollHeight;\s*\};/);
    assert.doesNotMatch(script, /view\.held|"pointerdown"/, "the bar needs no press of its own: its scroll is read like the find's");
    assert.doesNotMatch(script, /view\.follow = (?!following\()/, "the word is decided by `following` and nowhere else");
    assert.match(script, /return \{ name, leads, section, [^}]*\bview\b[^}]*\bkeep\b[^}]*\};/, "the draw reads the same word the tick sets");
  });

  // A click that brings a row into view — a reference, a message's other end — is the reader
  // moving away as a wheel up is: without the word, the next tick pins a panel that follows back
  // to its newest, and the row the reader asked for is gone again within 100 ms.
  it("lets a panel that follows go when a click brings one of its rows into view", () => {
    const focus = script.slice(script.indexOf("function focusRow(panel, found) {"), script.indexOf("function focusRow(panel, found) {") + 600);
    assert.match(focus, /panel\.view\.away = true;\s*found\.scrollIntoView\(/, "the word is given before the scroll, the way a hand gives it");
  });

  // The tick: every panel, ten times a second, decides its word from where its rows stand and
  // whether a hand moved them away since the last tick, shows it on the head, and pins a panel
  // that follows to its newest — only when it is not there already, so a panel at rest writes
  // nothing, and a panel that does not follow is never touched.
  it("keeps every panel ten times a second: the word decided, a panel that follows pinned, one at rest untouched", () => {
    assert.match(script, /const KEEP_EVERY = 100;/);
    assert.match(script, /const keep = \(\) => \{\s*view\.follow = following\(view\.follow, atTheNewest\(rows\), view\.away\);\s*showFollow\(\);\s*view\.away = false;\s*if \(view\.follow && !atTheNewest\(rows\)\) rows\.scrollTop = rows\.scrollHeight;\s*measure\(\);\s*\};/);
    assert.match(script, /setInterval\(\(\) => \{\s*for \(const panel of sections\.values\(\)\) \{\s*panel\.keep\(\);\s*windowPanel\(panel\);\s*\}\s*\}, KEEP_EVERY\);/, "the Leader's window is settled after the word is decided");
    assert.match(script, /import \{[^}]*\bfollowing\b[^}]*\} from "\.\/panels\.mjs"/);
  });

  // Typing never scrolls a panel that does not follow, and never engages it: nothing in the
  // composer — the box's key, input and submit handlers, the autosize — touches the rows' scroll
  // position, and nothing but the timer answers the rows changing size: the observer measures
  // the stamps and the folds for the width, and writes no scroll position. The scroll writes of
  // the whole script are counted, so a new one is a new sentence here.
  it("never scrolls a panel that does not follow on a key, a typed line, a send or a taller box", () => {
    const composer = script.slice(script.indexOf("const composer = document.createElement(\"form\");"), script.indexOf("const bottom = document.createElement(\"div\");"));
    assert.ok(composer.length > 500, "the composer was not found");
    assert.doesNotMatch(composer, /scrollTop|scrollIntoView|view\.follow =|movedAway/, "the composer neither scrolls the rows nor sets the word");
    assert.match(script, /new ResizeObserver\(\(entries\) => \{\s*const width = entries\[0\]\.contentRect\.width;\s*if \(width === measuredAt\) return;\s*measuredAt = width;\s*fitStamps\(rows\.querySelectorAll\("\.t"\)\);\s*fitFolds\(rows\.querySelectorAll\("\.msg\.collapsed"\)\);\s*(?:\/\/[^\n]*\n\s*)*if \(standing !== null\) fitStamps\(standing\.querySelectorAll\("\.t"\)\);\s*\}\)\.observe\(rows\);/, "rows that changed width are measured, never scrolled, and a change of height alone measures nothing");
    assert.equal(script.match(/\.scrollTop = /g).length, 4, "four scroll writes: the pill's click, the tick on a following panel, the draw on a following panel that rows landed on, the window's pin of a following panel it changed");
    assert.equal(script.match(/\.scrollTop \+= /g).length, 1, "and one that keeps the first row where it was while older rows are drawn above it (drawOlder)");
  });

  // While a panel follows, its head carries the follow class and one rule gives it a mark of
  // its own; the class is set from the word whenever the word is, and once at the start.
  it("marks the head of a panel that follows, and only then", () => {
    assert.match(script, /const showFollow = \(\) => headLine\.classList\.toggle\("follow", view\.follow\);/, "the class is the word, set or cleared with it");
    assert.match(script, /view\.follow = [^\n]*;\s*showFollow\(\);/, "set right after every scroll sets the word");
    assert.match(script, /\n    showFollow\(\);\n/, "and once at the start, when the panel follows before its first scroll");
    const following = rules.find((rule) => rule.selector === ".phead.follow").declarations;
    assert.ok(Object.keys(following).length > 0, "a following head has a mark of its own");
  });

  // The mark of a following head is the left border a clickable tool line carries — the same
  // width and the same colour token, on either theme, taken from that line's own rule; the head
  // keeps no ground of its own. The border is 1px wider than the head's, so the padding gives that
  // px back and the head's words stay where they are when the panel starts or stops following.
  it("mark the head of a following panel with the clickable line's left border", () => {
    const line = rules.find((rule) => rule.selector === ".rows .line.peer").declarations;
    const head = rules.find((rule) => rule.selector === ".phead").declarations;
    const following = rules.find((rule) => rule.selector === ".phead.follow").declarations;
    assert.equal(following["border-left"], line["border-left"], "the border is the clickable line's, as that rule has it");
    assert.equal(following["border-left"], "3px solid var(--accent)");
    assert.equal(following.background, undefined, "no ground of its own");
    assert.equal(head.border, "2px solid var(--line)");
    assert.equal(head.padding, "4px 10px 3px");
    assert.equal(following["padding-left"], "9px", "the head's 10px less the border's extra px");
  });

  // The stop glyph: in the composer, after the box; there while the turn can be stopped; a click
  // hides it and asks the server to stop the turn.
  it("puts the stop glyph in the box, shows it while the turn can be stopped, and stops the turn on a click", () => {
    assert.match(script, /stop\.className = "stop";[\s\S]{0,400}const controls = document\.createElement\("div"\);\s*controls\.className = "controls";\s*controls\.append\(stop\);\s*composer\.append\(box, controls\);/);
    assert.match(script, /panel\.stop\.hidden = !stopEnabled\(state, panel\.name\);/);
    assert.match(script, /stop\.addEventListener\("click", \(\) => \{\s*stop\.hidden = true;\s*call\(`\/sessions\/\$\{encodeURIComponent\(name\)\}\/stop`, \{ method: "POST" \}\)/);
    assert.doesNotMatch(script, /headLine\.append\([^)]*stop/, "the glyph is in the box, not on the head");
  });

  // On a desktop the glyph is faded while the mouse stands still: any mouse move in the window
  // marks the body for 2 s, and the glyph shows while the body is marked or the mouse or the
  // keyboard is on it. Faded rather than hidden, so the mouse over it still finds it; a touch
  // screen, with no hovering mouse, is outside the rule and shows the glyph as before.
  // The composer's buttons are one group, faded and shown by the one rule.
  it("fades the composer's buttons together on a desktop until the mouse moves, for 2 s after it stops, and never while it is on one of them", () => {
    const faded = rules.filter((rule) => rule.media !== undefined && /pointing/.test(rule.selector));
    assert.deepEqual(faded.map((rule) => [rule.media, rule.selector, rule.declarations.opacity]), [["(hover: hover) and (pointer: fine)", "body:not(.pointing) .composer .controls:not(:hover):not(:has(:focus-visible))", "0"]]);
    assert.equal(rules.some((rule) => /voiced/.test(rule.selector)), false, "no second placement for the stop glyph");
    assert.match(script, /const STILL = 2000;\s*let still = 0;\s*document\.addEventListener\("mousemove", \(\) => \{\s*document\.body\.classList\.add\("pointing"\);\s*clearTimeout\(still\);\s*still = setTimeout\(\(\) => document\.body\.classList\.remove\("pointing"\), STILL\);\s*\}\);/);
  });

  // The dot and the placeholder follow what the server says of the panel's turn: the page reads
  // `busy` from the panel and marks the panel with it on every draw, then refits the placeholder —
  // a ResizeObserver alone would say the idle sentence on a busy box that never changed width.
  it("marks a panel idle, busy or gone from its dot on every draw, and refits the empty box then", () => {
    assert.match(script, /const colour = dot\(state, panel\.name\);\s*panel\.section\.classList\.toggle\("idle", colour === GREEN\);\s*panel\.section\.classList\.toggle\("busy", colour === AMBER\);\s*panel\.section\.classList\.toggle\("gone", colour === RED\);/);
    assert.match(script, /panel\.box\.disabled = !composersEnabled\(state, panel\.name\);\s*panel\.fitPlaceholder\(\);/, "the refit comes after the marks, in the draw");
  });

  // A row's stamp: the whole day and time, or the time alone where the whole would cut the label —
  // the label is the one part of the line that trims, so it is the label that says — and a status
  // beside it that has a glyph goes with it, the glyph alone where the stamp is the clock alone.
  // All stamps are set whole first and measured after, so a change of width costs one layout, not
  // one per row; measured for the rows a draw appends and for every row when the rows change width.
  it("gives a row's stamp up to the time alone where the whole day would cut the label, on append and on every change of width, and the status beside it up to its glyph", () => {
    assert.match(script, /time\.dataset\.whole = when\.whole;\s*time\.dataset\.clock = when\.clock;\s*time\.textContent = when\.whole;/);
    assert.match(script, /function fitStamps\(stamps\) \{\s*for \(const time of stamps\) setStamp\(time, false\);\s*const cut = \[\.\.\.stamps\]\.filter\(\(time\) => \{ const label = time\.parentElement\.querySelector\("\.lbl"\); return label\.scrollWidth > label\.clientWidth; \}\);\s*for \(const time of cut\) setStamp\(time, true\);\s*\}/);
    assert.match(script, /function setStamp\(time, short\) \{\s*time\.textContent = short \? time\.dataset\.clock : time\.dataset\.whole;\s*const st = time\.parentElement\.querySelector\("\.st"\);\s*if \(st !== null && st\.dataset\.glyph !== undefined\) st\.textContent = short \? st\.dataset\.glyph : st\.dataset\.whole;\s*\}/);
    assert.match(script, /new ResizeObserver\(\(entries\) => \{[^}]*\n\s*fitStamps\(rows\.querySelectorAll\("\.t"\)\);/);
    assert.match(script, /if \(time !== null\) added\.push\(time\);\s*(?:[^\n]*\n)?\s*\}\s*return \{ landed, messages, added, folded \};/, "the rows a range appended are handed back to be fitted once, after the loop");
    assert.match(script, /fitStamps\(drew\.added\);\s*fitFolds\(drew\.folded\);\s*panel\.shown = about\.rows\.length;/, "and fitted once, after the loop, when they are the newest");
    assert.match(script, /fitStamps\(drew\.added\);\s*fitFolds\(drew\.folded\);\s*rows\.scrollTop \+= /, "and when they are older ones drawn above, before the first row's place is put back");
  });

  // A tool line has no stamp: what the loop pushes to the fitter is the stamp it found, never a
  // null the fitter would read textContent on.
  it("pushes only a stamp it found to the fitter", () => {
    assert.match(script, /const time = line\.querySelector\("\.t"\);\s*if \(time !== null\) added\.push\(time\);/);
  });

  // A tool call is a line, built by one function that always appends the counter span: the err
  // class from the shown row, never a ternary in the class name (the classes check reads
  // literals), and the text as text.
  it("builds a tool line as a div with its summary as text, the err class and the reason from the row, and a counter span after it", () => {
    assert.match(script, /function lineElement\(shown\) \{\s*const line = document\.createElement\("div"\);\s*line\.className = "line";\s*if \(shown\.err === true\) line\.classList\.add\("err"\);\s*line\.title = shown\.why;\s*line\.textContent = shown\.text;\s*const count = document\.createElement\("span"\);\s*count\.className = "n";\s*line\.append\(count\);/);
    assert.match(script, /if \(shown\.kind === "line"\) return lineElement\(shown\);/);
  });

  // A divider row — the Leader's process gone — and a stamp row are the same pill as what the
  // Leader is at: one function builds them, a div of the divider class with the word in a span.
  it("draws a divider row as the pill between two sessions, built by the one pill function", () => {
    assert.match(script, /function pill\(word\) \{\s*const element = document\.createElement\("div"\);\s*element\.className = "divider";\s*const text = document\.createElement\("span"\);\s*text\.textContent = word;\s*element\.append\(text\);\s*return element;/);
    assert.match(script, /if \(shown\.kind === "divider"\) return pill\(shown\.text\);/);
  });

  // A line that is one end of a message between two sessions carries the message's id and is a
  // click: the message is found on the Leader's panel by that id, opened, brought into view with
  // its label at the top — a message opened whole can be taller than the rows, and centred it
  // would start off-screen — and lit for a moment. A line that is nothing of the kind gets none of
  // it.
  it("marks the line of a message with its id and takes a click on it to the message on the Leader's panel, opened", () => {
    assert.match(script, /if \(shown\.msg !== undefined\) \{\s*line\.classList\.add\("peer"\);\s*line\.dataset\.msg = shown\.msg;\s*line\.onclick = \(\) => focusMessage\(shown\.msg\);\s*\}\s*return line;/);
    assert.match(script, /if \(shown\.msg !== undefined\) line\.dataset\.msg = shown\.msg;/, "a bubble carries the id too, for the click to find");
    assert.match(script, /function focusMessage\(id\) \{\s*const leader = sections\.get\(state\.leader\);\s*if \(leader === undefined\) return;\s*const found = leader\.rows\.querySelector\(`\.msg\[data-msg="\$\{id\}"\]`\);\s*if \(found !== null\) \{\s*focusRow\(leader, found\);\s*return;\s*\}\s*const rows = state\.panels\[state\.leader\]\.rows \?\? \[\];\s*const index = rows\.findIndex\(\(entry\) => entry\.msg === id && typeof entry\.to === "string"\);\s*if \(index >= 0\) focusIndex\(leader, index\);\s*\}(?:[^\n]*\n)+?\s*function focusRow\(panel, found\) \{\s*if \(!found\.isConnected\) return;\s*if \(hiddenTalk\(found\)\) \{[^}]*\}\s*found\.classList\.remove\("collapsed"\);\s*panel\.view\.away = true;\s*found\.scrollIntoView\(\{ block: "start" \}\);/, "opened before it is brought into view, so the scroll is to the row as it will stand");
    assert.match(script, /found\.classList\.add\("focus"\);\s*setTimeout\(\(\) => found\.classList\.remove\("focus"\), FOCUS_FOR\);/);
    assert.match(script, /const FOCUS_FOR = 1500;/);
  });

  // A message on the Leader's panel, to a session or from one, is folded as its row is built —
  // a class on the row, nothing measured, nothing stored, so a fresh page folds every one.
  it("folds a message to a session or from one as its row is built", () => {
    assert.match(script, /\n      line\.classList\.add\("collapsed"\);\n/, "the fold is a class on the row");
    assert.match(script, /line\.classList\.add\("collapsed"\);(?:[^\n]*\n)+?\s*return line;\s*\}\s*\n\s*\/\/ The copy button/, "set in rowElement, on the row before it is returned");
    assert.doesNotMatch(script, /localStorage[^\n]*collapsed|collapsed[^\n]*localStorage/, "nothing about the fold is stored");
  });

  // The server's own rows fold the same way: a wait row names the whole call it waited on, and a
  // long command would otherwise fill a narrow panel. Its body is plain text, clamped with the rest
  // (the rule is pinned under "clip a folded message").
  it("folds the server's own rows to one line, the whole row a double click away", () => {
    assert.match(script, /if \(shown\.kind === "peer-in" \|\| shown\.kind === "peer-out" \|\| shown\.kind === "overheard" \|\| shown\.kind === "chat"\) \{\n\s*line\.classList\.add\("collapsed"\);/, "a chat row is folded as its row is built");
  });

  // A double click on a row with something under its fold opens it, and the next folds it again;
  // a row whose body fits answers no double click, since there is nothing to open. A single click
  // does nothing to a row — it is what selects a word, and the stamp's click points at the row —
  // and there is no word under the row that opens it.
  it("opens a folded message on a double click, folds it again on the next, and on nothing else", () => {
    assert.match(script, /line\.addEventListener\("dblclick", \(\) => \{\n\s*if \(line\.classList\.contains\("foldable"\)\) line\.classList\.toggle\("collapsed"\);\n\s*if \(line\.classList\.contains\("collapsed"\) \|\| !line\.classList\.contains\("foldable"\)\) line\.classList\.remove\("revealed"\);\n\s*\}\);/, "the toggle, under the mark of something to fold");
    assert.doesNotMatch(script, /(?:addEventListener\("click"|onclick)[^\n]*collapsed/, "a single click never folds or opens a row");
    assert.doesNotMatch(script, /show all|collapsible\(|"more"/, "no word under the row opens it");
  });

  // Whether a folded row has anything under its fold is measured once the row is on the page —
  // its body taller than the one line it is clamped to, or not — for the rows a draw appended,
  // and again for every folded row at each change of the rows' size, as the stamps are: a body
  // that fit one width may not fit another. The mark is a class on the row, the one the pointer
  // rule is under; a row already open keeps the mark it was opened with. A row folded behind a
  // placeholder has the whole message under its fold by construction: its body is not drawn, so
  // it measures nothing, and the mark is by the class.
  it("marks a folded row as having something to fold by its clamped body's overflow, once it is on the page and at every change of the rows' size", () => {
    assert.match(script, /function fitFolds\(folded\) \{\n\s*for \(const row of folded\) \{\n\s*if \(!row\.classList\.contains\("collapsed"\)\) continue;\n\s*const body = row\.querySelector\("\.md, \.text"\);\n\s*row\.classList\.toggle\("foldable", row\.classList\.contains\("placeholder"\) \|\| body\.scrollHeight > body\.clientHeight\);/, "the clamped body's scroll height against its client height, on the folded rows alone — and a row behind a placeholder by its class");
    assert.match(script, /if \(line\.classList\.contains\("collapsed"\)\) folded\.push\(line\);\n(?:[^\n]*\n)*?\s*return \{ landed, messages, added, folded \};/, "the rows a draw appended are handed back, to be measured after they are on the page, once, after the loop");
    assert.match(script, /fitFolds\(drew\.folded\);\n\s*panel\.shown = about\.rows\.length;/, "and measured there");
    assert.match(script, /new ResizeObserver\(\(entries\) => \{\n(?:[^\n]*\n)*?\s*fitFolds\(rows\.querySelectorAll\("\.msg\.collapsed"\)\);/, "and every folded row again when the rows change width");
  });

  // A message between sessions is folded — to the Leader, from the Leader, or between two Workers
  // and overheard. What the User typed on a panel and what the User typed to a Worker are shown
  // whole: the renderer gives them other kinds, and the fold is under the three kinds alone.
  it("folds what one Worker said to another like a message to a session or from one, and shows the User's words whole", () => {
    assert.match(script, /line\.append\(bubble\);\n(?:    \/\/[^\n]*\n)?    if \(shown\.kind === "peer-in" \|\| shown\.kind === "peer-out" \|\| shown\.kind === "overheard" \|\| shown\.kind === "chat"\) \{\n/, "the fold is under the three kinds of a message between sessions and the server's own rows, and nothing else");
    const names = { chat: "Server", seat: "Bobby", leader: "Bobby", user: "User" };
    const folded = new Set(["peer-in", "peer-out", "overheard"]);
    assert.equal(row({ from: "Bobby", to: "Tom", msg: "m1", text: "go" }, names).kind, "peer-out");
    assert.equal(row({ from: "Tom", to: "Bobby", msg: "m2", text: "done" }, names).kind, "peer-in");
    assert.equal(row({ from: "Eva", to: "Sam", overheard: true, msg: "m3", text: "hi" }, names).kind, "overheard");
    for (const entry of [{ from: "user", text: "hi" }, { from: "user", typedTo: "Tom", text: "hi" }]) {
      const shown = row(entry, names);
      assert.ok(!folded.has(shown.kind), `${shown.who} is drawn as ${shown.kind}, a kind the page folds`);
    }
  });

  // A message whose markdown opens with something other than a paragraph — a table, a list, a
  // code block, a heading, a quote, a rule — has no first line the clamp could show: a table
  // clamped to one line drew whole and would not fold. The renderer decides it on the markdown
  // source, by the first non-blank line, and the page folds such a row behind a placeholder in the
  // meta's style in place of the body; the row is foldable by construction, and a double click
  // opens the whole rendered markdown as on any other row. Nothing is stripped, nothing cut.
  it("folds a message that opens with a table, a list, a code block, a heading, a quote or a rule behind a placeholder, and keeps it foldable", () => {
    const names = { chat: "Server", seat: "Bobby", leader: "Bobby", user: "User" };
    const table = "| a | b |\n|---|---|\n| 1 | 2 |";
    for (const text of [table, "- one\n- two", "* one", "+ one", "1. one", "12) twelve", "# Title", "###### Small", "> quoted", "```js\nx\n```", "~~~\nx\n~~~", "---", "***", "___", `\n\n  ${table}`]) {
      assert.equal(row({ from: "Tom", to: "Bobby", msg: "m2", text }, names).placeholder, true, `${JSON.stringify(text)} opens with a block, not a paragraph`);
    }
    for (const text of ["go", "**bold** first", "*em* first", "#tag", "-dash", "2024 was the year", "hi\n\n| a |\n|---|", "", "\n\n"]) {
      assert.equal(row({ from: "Tom", to: "Bobby", msg: "m2", text }, names).placeholder, false, `${JSON.stringify(text)} opens with a paragraph, or nothing`);
    }
    assert.equal(row({ from: "Bobby", to: "Tom", msg: "m1", text: table }, names).placeholder, true, "a message the Leader sent");
    assert.equal(row({ from: "Eva", to: "Sam", overheard: true, msg: "m3", text: table }, names).placeholder, true, "one overheard");
    assert.equal(row({ from: "Bobby", text: table }, names).placeholder, undefined, "a reply is never folded, so it carries no placeholder");
    assert.equal(row({ from: "user", text: table }, names).placeholder, undefined);
    assert.match(script, /line\.addEventListener\("dblclick", \(\) => \{\n(?:[^\n]*\n)*?\s*\}\);\n\s*(?:\/\/[^\n]*\n\s*)*if \(shown\.placeholder === true\) \{\n\s*line\.classList\.add\("placeholder"\);\n\s*const fold = document\.createElement\("div"\);\n\s*fold\.className = "fold";\n\s*fold\.textContent = "\(double-click to see the whole message\)";\n\s*bubble\.append\(fold\);\n\s*\}\n\s*\}/, "under the fold of a message between sessions: the mark on the row, the placeholder after the body");
    assert.deepEqual(rules.find((rule) => rule.selector === ".msg .fold")?.declarations, { display: "none", "font-size": ".72rem", color: "var(--fg-faint)", "font-family": "var(--mono)" }, "the meta's style, and not drawn on a row that shows its first line");
    assert.deepEqual(rules.find((rule) => rule.selector === ".msg.collapsed.placeholder .md")?.declarations, { display: "none" }, "the body is not drawn while the row is folded");
    assert.deepEqual(rules.find((rule) => rule.selector === ".msg.collapsed.placeholder .fold")?.declarations, { display: "block" }, "the placeholder is, and only then");
  });

  // A call that failed after its line was drawn: the server writes the row again with err and
  // the reason, the page lists its index under amended, and the draw marks the element of that
  // index and gives it the reason.
  it("marks the line of a call that failed red, by its index, with the reason for a tooltip", () => {
    assert.match(script, /for \(const index of about\.amended\.splice\(0\)\) \{\s*const element = panel\.lines\.get\(index\);\s*if \(element !== undefined && about\.rows\[index\]\.err === true\) failedLine\(panel, index, element, about\.rows\[index\]\);/);
    assert.match(script, /if \(counted\.length === 1 \|\| \(element\.classList\.contains\("err"\) && element\.title === \(row\.why \?\? ""\)\)\) \{\s*element\.classList\.add\("err"\);\s*element\.title = row\.why \?\? "";\s*return;\s*\}/, "a line of one call turns red itself");
    assert.match(script, /panel\.lines\.set\(index, line\);/, "a drawn line is kept by its index");
  });

  // A call counted into a line of calls that had not failed, which then fails, leaves that line:
  // one fewer on it, and a red line of its own after it, so a failure and a success are never one
  // line; the run ends there, and the next call draws a line after the red one.
  it("takes a call that failed out of a line it was counted into, onto a red line of its own", () => {
    assert.match(script, /const counted = \[\.\.\.panel\.lines\]\.filter\(\(\[, drawn\]\) => drawn === element\)\.map\(\(\[at\]\) => at\);/);
    assert.match(script, /const left = counted\.length - 1;\s*element\.lastElementChild\.textContent = left > 1 \? ` ×\$\{left\}` : "";\s*const line = lineElement\(rowOf\(row, \{ chat: state\.chat, seat: panel\.name, leader: state\.leader, user: state\.user \}\)\);\s*element\.after\(line\);\s*panel\.lines\.set\(index, line\);\s*if \(panel\.last !== null && panel\.last\.el === element\) panel\.last = null;/);
  });

  // Identical neighbouring calls are one line with a counter: the repeated call writes ×N into
  // the counter span of the line appended last and draws nothing; any other row ends the run —
  // and so does a line that is one end of a message, which is never merged and never merged into.
  // Whether it folds is foldsInto's (panels.mjs): the same words and the same end.
  it("merges a repeated call into one line with a counter, never a message's line", () => {
    assert.match(script, /if \(panel\.last !== null && foldsInto\(\{ text: panel\.last\.text, err: panel\.last\.el\.classList\.contains\("err"\), why: panel\.last\.el\.title \}, shown\)\) \{\s*panel\.last\.count \+= 1;\s*panel\.last\.n\.textContent = ` ×\$\{panel\.last\.count\}`;\s*landed = true;\s*panel\.lines\.set\(index, panel\.last\.el\);\s*continue;/);
    assert.match(script, /panel\.last = shown\.msg === undefined \? \{ text: shown\.text, el: line, count: 1, n: line\.lastElementChild \} : null;/, "a message's line ends the run");
    assert.match(script, /\} else \{\s*panel\.last = null;\s*if \(shown\.kind === "user" && !shown\.delivered\) panel\.waiting\.set\(index, line\);\s*panel\.bubbles\.set\(index, line\);\s*\}/, "a bubble ends the run");
  });

  // Every panel, the Leader's and a Worker's alike, draws the newest WINDOW rows a reader can see
  // (counted after the comms switch, which only the Leader's has), the older ones in windows of
  // the same size as the reader scrolls up, and trims back to the newest once the reader is at the
  // bottom again (panels.mjs windowStart, loadsOlder). The first draw starts at the window rather
  // than building every row and trimming.
  it("keeps the newest fifty rows a reader sees on every panel, and draws older ones as they scroll up", () => {
    assert.match(script, /const from = panel\.shown === 0 \? windowStart\(about\.rows\.length, WINDOW, seenBy\(panel, about\)\) : panel\.shown;\s*if \(about\.rows\.length > panel\.shown && looked\(panel, about, from, about\.rows\.length\)\) \{\s*if \(panel\.shown === 0\) \{\s*panel\.from = from;/, "the first draw of any panel starts at its window, once the paths of its rows are in");
    assert.match(script, /panel\.shown = about\.rows\.length;\s*(?:\/\/[^\n]*\n\s*)*panel\.crowded = true;/, "every panel settles its window at the next tick");
    assert.doesNotMatch(script, /drawn\.shift\(\)/, "a Worker's panel has no trim of its own");
    assert.match(script, /function windowPanel\(panel\) \{\s*const about = state\.panels\[panel\.name\];\s*if \(about\.rows === null \|\| about\.rows\.length === 0\) return;/, "every panel has its window settled at the tick, a Worker's too");
    assert.match(script, /const stop = keptFirst\(\[panel\.bubbles, panel\.lines\], start\) \?\? panel\.tail;/, "the trim stops at the tail when no row is left to keep — a Worker's jump pill, or the end of the Leader's rows — and keeps from the first row of the window (panels.mjs keptFirst)");
    assert.match(script, /function seenBy\(panel, about\) \{\s*const quiet = panel\.rows\.classList\.contains\("comms-hidden"\);\s*const names = \{[^}]*\};\s*return \(index\) => !unseen\(about\.rows, index\) && !\(quiet && talks\(about\.rows\[index\], names\)\);\s*\}/, "a row not drawn, and a message the switch hides, are not counted");
    assert.match(script, /if \(panel\.view\.follow\) \{\s*if \(!panel\.crowded\) return;\s*panel\.crowded = false;\s*const start = windowStart\(about\.rows\.length, WINDOW, seenBy\(panel, about\)\);\s*if \(start > panel\.from\) trimTo\(panel, start\);\s*else if \(start < panel\.from\) \{\s*(?:\/\/[^\n]*\n\s*)*if \(!looked\(panel, about, start, panel\.from\)\) \{\s*panel\.crowded = true;\s*return;\s*\}\s*drawOlder\(panel, about, start\);/, "a panel that follows is brought to its newest window, and only when something changed, once the paths of the older rows are in");
    assert.match(script, /\} else if \(loadsOlder\(false, panel\.rows\.scrollTop, panel\.rows\.clientHeight, panel\.from\)\) \{\s*const start = windowStart\(panel\.from, WINDOW, seenBy\(panel, about\)\);\s*if \(looked\(panel, about, start, panel\.from\)\) drawOlder\(panel, about, start\);/, "a reader who let go, near the top, gets the next window once its paths are in");
    assert.match(script, /function looked\(panel, about, from, to\) \{\s*if \(!unlooked\(about\.rows, from, to\)\) return true;\s*if \(panel\.looking\) return false;\s*panel\.looking = true;\s*call\(`\/sessions\/\$\{encodeURIComponent\(panel\.name\)\}\/paths\?from=\$\{from\}&to=\$\{to\}`\)/, "the paths of rows about to be drawn are asked for once, by range");
    assert.match(script, /withPaths\(now\.rows, paths, from, to\);\s*panel\.looking = false;\s*draw\(\);/, "the panel is drawn again once they are in");
    assert.match(script, /if \(quiet !== panel\.quiet\) \{\s*panel\.quiet = quiet;\s*panel\.crowded = true;\s*\}/, "the switch changing what is seen is a change to settle");
  });

  // The Leader's pill says something landed on any row that landed — a bubble, a pill, a tool
  // line, a repeated call that only grew a counter — and the stamps list is for the fitter alone:
  // a tool line has no stamp, and a draw that brings tool lines only would leave the reader
  // unaware of them.
  it("counts any row that landed for the pill, a tool line and a counter too, never the stamps alone", () => {
    const draw = script.slice(script.indexOf("function drawRange("), script.indexOf("// ------------------------------------------------------------------------------- the page"));
    assert.match(draw, /let landed = false;\s*let messages = 0;\s*const added = \[\];\s*const folded = \[\];\s*for \(const \[offset, entry\] of about\.rows\.slice\(from, to\)\.entries\(\)\) \{/, "the word is set before any row is drawn, beside the stamps list and the folded list");
    assert.match(draw, /panel\.last\.n\.textContent = ` ×\$\{panel\.last\.count\}`;\s*landed = true;/, "a counter that grew is a row that landed");
    assert.match(draw, /land\(line\);\s*(?:\/\/[^\n]*\n\s*)*if \(!hiddenTalk\(line\)\) \{\s*landed = true;/, "an element appended is a row that landed, unless the comms switch hides it");
    assert.match(draw, /if \(landed && !panel\.view\.follow && panel\.leads && !near\) \{\s*panel\.unread\.count \+= messages;\s*panel\.jump\.classList\.add\("show"\);/, "the pill hangs on the word");
    assert.doesNotMatch(draw, /if \(added\.length > 0\)/, "the stamps list decides the pill");
  });

  // A question is a card in the panel's bottom area, right above the composer — always in sight,
  // on the Leader's panel and a Worker's alike — and never among the rows: its coming is no
  // reason to scroll them, on a panel that follows or one that does not. The draw decides the
  // pill on the rows it appended and on nothing else; what a taller bottom area does to a
  // following panel is the timer's business. A card stands while its question does: rows drawn
  // again from nothing leave it where it is, since it was never one of them.
  it("draws a question as a card in the bottom area above the composer, and never scrolls the rows for it", () => {
    assert.match(script, /const card = question\(panel\.name, request\);\s*panel\.drawn\.set\(request\.id, card\);\s*panel\.cards\.append\(card\);/);
    assert.doesNotMatch(script, /panel\.rows\.append\(card\)/, "a card among the rows");
    const draw = script.slice(script.indexOf("function drawPanel(panel)"), script.indexOf("// ------------------------------------------------------------------------------- the page"));
    assert.match(draw, /if \(landed && !panel\.view\.follow && panel\.leads && !near\) \{\s*panel\.unread\.count \+= messages;\s*panel\.jump\.classList\.add\("show"\);/, "the pill is decided on what landed in the rows, and on nothing else");
    assert.doesNotMatch(draw, /asked/, "a card is counted as something that landed in the rows");
    assert.doesNotMatch(script, /panel\.drawn\.clear\(\)/, "rows drawn again from nothing forget their cards, which stand in the bottom area and would be drawn twice");
    assert.equal(rules.find((rule) => rule.selector === ".cards").declarations["overflow-y"], "auto", "a stack of cards scrolls inside the bottom area");
  });

  // The Leader's head, after the model: the version and the quota line with its tooltip — drawn
  // from the words panels.mjs makes, on every draw; the theme toggle after them. It has no state
  // word and no connection word: a Worker's head has the state word, and a lost stream is the
  // Leader's bottom pill, red.
  it("draws the version and the quota line on the Leader's head, no state or connection word, and marks a lost stream on the pill", () => {
    assert.match(script, /headLine\.append\(facts\.version, facts\.quota\);[\s\S]{0,1600}headLine\.append\(tools\);/);
    assert.match(script, /headLine\.append\(nameLine, info\);[\s\S]{0,400}else headLine\.append\(word\);/, "only a Worker's head has the state word");
    assert.doesNotMatch(script, /facts\.conn/);
    assert.match(script, /panel\.doing\.firstElementChild\.textContent = pillLine\(state, panel\.name\);[\s\S]{0,260}?panel\.doing\.classList\.toggle\("off", tone === "off"\);/);
    assert.match(script, /panel\.facts\.quota\.textContent = quotaLine\(state\.quota, lite\.matches\);\s*panel\.facts\.quota\.classList\.toggle\("old", state\.quota !== null && state\.quota\.old === true\);\s*panel\.facts\.quota\.title = quotaTitle\(state\.quota, new Date\(\)\);/);
    assert.match(script, /document\.title = title\(state\);/);
  });

  // Two switches in the sheet's Sessions group: auto mode for the Leader and for the Workers. A
  // click only asks the server; the switch is drawn from what the server said, on every draw, with
  // a tooltip that says what it is in — nothing is stored in the browser and no panel shows a mode.
  it("draws two auto-mode switches in the settings sheet from the server's state, a click asking the server and nothing more", () => {
    assert.match(script, /\["Sessions", facts\.auto\.leader, facts\.auto\.workers\],/);
    assert.match(script, /auto: \{ leader: autoSwitch\("leader"\), workers: autoSwitch\("workers"\) \},/);
    assert.match(script, /call\("\/auto", \{ method: "POST", headers: \{ "content-type": "application\/json" \}, body: JSON\.stringify\(\{ who, on: !state\.auto\[who\] \}\) \}\)/);
    assert.match(script, /for \(const \[who, button\] of Object\.entries\(panel\.facts\.auto\)\) \{\s*switched\(button, state\.auto\[who\]\);\s*button\.title = autoTitle\(who, state\.auto\[who\]\);\s*\}/);
    const made = script.slice(script.indexOf("function autoSwitch(who)"), script.indexOf("function commsSwitch(rows)"));
    assert.doesNotMatch(made, /localStorage|sessionStorage/, "the switches are the server's, kept in no browser");
    assert.match(made, /const button = sheetRow\([^\n]*, name, what, SWITCH\);/, "drawn as the sheet's other switches are, lit when on");
    assert.doesNotMatch(script, /facts\.auto\.(leader|workers)\.(title|textContent)\b/, "no word on the button but the tooltip drawn from the state");
  });

  // The Leader's switch is one bolt at stroke 2; the Workers' is three half-size bolts, one above
  // two, at stroke 1.25.
  it("draws the Leader's auto switch as one bolt and the Workers' as three lighter ones", () => {
    assert.match(script, /const BOLT = '<path d="M13 2 4 14h7l-1 8 9-12h-7z"\/>';/);
    assert.match(script, /const BOLTS = '<path d="M12\.75 1\.5 8\.25 7\.5h3\.5l-\.5 4 4\.5-6h-3\.5zM6\.5 12 2 18h3\.5l-\.5 4 4\.5-6H6zM19 12l-4\.5 6H18l-\.5 4 4\.5-6h-3\.5z"\/>';/, "three bolts, one above two");
    assert.match(script, /leader: \{ icon: BOLT, weight: 2, name: "Leader's auto mode", what: "[^"]+" \},\s*workers: \{ icon: BOLTS, weight: 1\.25, name: "Workers' auto mode", what: "[^"]+" \},/);
    assert.match(script, /sheetRow\(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="\$\{weight\}" stroke-linecap="round" stroke-linejoin="round">\$\{icon\}<\/svg>`, name, what, SWITCH\);/, "the icon at its own weight");
  });

  // Before the quota line, behind a dot, the version the server runs: a release, or the commit
  // of a build — red while a newer release is out, with how to take it on hover, and taking a
  // click where the page may update. The dot stays dim.
  it("draws the version the server runs before the quota line, red while a newer release is out", () => {
    assert.match(script, /panel\.fitPlaceholder\(\);\s*if \(panel\.facts !== null\) \{\s*panel\.facts\.version\.textContent = state\.version;\s*panel\.facts\.version\.title = versionTitle\(state\.release, state\.restartable\);\s*panel\.facts\.version\.classList\.toggle\("newer", state\.release !== null\);\s*panel\.facts\.version\.classList\.toggle\("takes", state\.release !== null && state\.restartable\);\s*panel\.facts\.restart\.hidden = !state\.restartable;\s*panel\.facts\.quota\.textContent/);
    const dotted = rules.find((rule) => rule.selector.includes(".phead .version:not(:empty)::before"));
    assert.equal(dotted?.declarations.content, '"\\00a0·\\00a0"');
    assert.equal(rules.find((rule) => rule.selector === ".phead .version.newer")?.declarations.color, "var(--bad)");
    assert.equal(rules.find((rule) => rule.selector === ".phead .version.newer::before")?.declarations.color, "var(--fg-dim)");
    assert.equal(rules.find((rule) => rule.selector === ".phead .version.takes")?.declarations.cursor, "pointer");
  });

  // The server's own controls: the red version, and the reload and the restart in the settings
  // sheet's Server group. The update and the restart act only where the server may be restarted
  // from the page (not on port 0), and both ask first, since both park the room; a press asks the
  // server once and nothing more. A restart hidden is not drawn: a row is displayed by the
  // class, so the hidden attribute needs a rule of its own.
  it("updates on a click on the red version, and draws a reload and a restart in the settings sheet; the two that park the room ask first", () => {
    assert.match(script, /restart: serverButton\(POWER, RESTART_TITLE, "\/restart", \(\) => RESTART_ASK, "Restart", "[^"]+"\),\s*reload: serverButton\(RELOAD, RELOAD_TITLE, "\/reload", null, "Reload", "[^"]+"\),/);
    assert.match(script, /const button = sheetRow\(icon, name, what, ""\);/, "no pill: the whole row is the button");
    assert.equal(rules.find((rule) => rule.selector === ".sheet .opt")?.declarations.cursor, "pointer");
    assert.equal(rules.find((rule) => rule.selector === ".sheet .opt:hover")?.declarations.background, "color-mix(in srgb, var(--fg) 8%, var(--raised))", "its ground lights under the pointer");
    const made = script.slice(script.indexOf("function serverButton("), script.indexOf("function commsSwitch(rows)"));
    assert.match(made, /button\.addEventListener\("click", async \(\) => \{\s*if \(ask !== null && !confirm\(ask\(\)\)\) return;\s*await call\(route, \{ method: "POST" \}\)\.catch\(\(\) => null\);\s*\}\);/);
    assert.match(script, /facts\.version\.addEventListener\("click", async \(\) => \{\s*if \(state\.release === null \|\| !state\.restartable \|\| !confirm\(updateAsk\(state\.release\)\)\) return;\s*await call\("\/update", \{ method: "POST" \}\)\.catch\(\(\) => null\);\s*\}\);/);
    assert.equal(rules.find((rule) => rule.selector === ".sheet .opt[hidden]")?.declarations.display, "none");
    assert.equal(rules.find((rule) => rule.selector === ".phead .notify[hidden]")?.declarations.display, "none", "the speaker, before voice is known");
  });

  // A restart's patience out: the line is drawn again with nothing arriving, and a server still
  // there then never went.
  it("draws the Leader's line again once a restart's patience is out", () => {
    assert.match(script, /if \(name === "going"\) \{\s*setTimeout\(\(\) => \{\s*if \(state\.connection === CONNECTED\) state\.going = null;\s*draw\(\);\s*\}, data\.patience \* 1000\);\s*\}/);
  });

  // The tab's icon carries the asking state, the title never: on every draw the icon link points
  // at the amber-ringed mark while any panel asks and at the plain one otherwise, set only when it
  // changes so a draw that changes nothing does not fetch the icon again. The manifest's icons
  // stay the plain ones: an installed app's icon does not blink.
  it("swaps the tab's icon for the asking one while any panel asks, and back, on every draw", () => {
    assert.match(script, /import \{[^}]*\banyAsking\b[^}]*\} from "\.\/panels\.mjs"/);
    assert.match(script, /const favicon = document\.querySelector\('link\[rel="icon"\]'\);/);
    assert.match(script, /document\.title = title\(state\);\s*(?:\/\/[^\n]*\n\s*)*const icon = anyAsking\(state\) \? "\/icons\/192-asking\.png" : "\/icons\/192\.png";\s*if \(favicon\.getAttribute\("href"\) !== icon\) favicon\.setAttribute\("href", icon\);\s*\}/, "the icon follows the title on every draw, set only when it changes");
    assert.match(source, /<link rel="icon" href="\/icons\/192\.png">/, "the page starts on the plain icon");
    const manifest = JSON.parse(fs.readFileSync(path.join(repo, "lib", "chat", "manifest.webmanifest"), "utf8"));
    assert.deepEqual(manifest.icons.map((icon) => icon.src), ["/icons/192.png", "/icons/512.png", "/icons/512-maskable.png"], "the manifest lists the plain icons only");
  });

  // Without a stream the page says so and asks the server about it once a second: a 503 is the
  // instance still stopping (call() marks that), no answer is the server gone, anything else opens
  // the stream again; a 401 reloads, in call(). What a dropped stream means is streamLost's
  // (panels.mjs): the end of a stop the server said it was making, or a server lost. The server's
  // word that it is stopping, then that it stopped, come as events; only an open stream says
  // connected.
  it("says what a dropped stream means, keeps asking, and connects again", () => {
    assert.match(script, /stream\.addEventListener\("error", \(\) => \{\s*stream\.close\(\);\s*lost\(\);\s*setTimeout\(probe, 1000\);/);
    assert.match(script, /function lost\(\) \{\s*if \(streamLost\(state, Date\.now\(\)\)\) draw\(\);\s*\}/);
    assert.match(script, /call\("\/sessions"\)\.then\(\s*\(answered\) => \(answered\.status === 503 \? setTimeout\(probe, 1000\) : connect\(\)\),\s*\(\) => \{\s*lost\(\);\s*setTimeout\(probe, 1000\);/);
    assert.match(script, /if \(answered\.status === 503\) \{\s*applyEvent\(state, \{ name: "stopping", data: \{\} \}\);\s*draw\(\);/);
    assert.match(script, /stream\.addEventListener\("open", \(\) => \{\s*state\.connection = CONNECTED;\s*draw\(\);/);
    assert.match(script, /const EVENTS = \["snapshot", "rows", "row", "asking", "seat", "quota", "auto", "status", "wake", "release", "voice", "speech", "going", "stopping", "stopped"\];/);
  });

  // The Leader's bottom line is red only for a fault, amber while a stop, a restart or an update
  // is on its way (pillTone, panels.mjs).
  it("draws the Leader's bottom line red, amber or plain as pillTone says", () => {
    assert.match(script, /const tone = pillTone\(state, Date\.now\(\)\);\s*panel\.doing\.classList\.toggle\("off", tone === "off"\);\s*panel\.doing\.classList\.toggle\("stopping", tone === "stopping"\);/);
    assert.match(source, /\.divider\.doing\.off \{ color: var\(--bad\); \}/);
    assert.match(source, /\.divider\.doing\.stopping \{ color: var\(--warn\); \}/);
  });

  // The page is never run here, so the proof is in two halves: the renderer turns a reply into
  // markup that carries elements, and the page hands that markup to the body as markup — the one
  // place a reply's HTML is parsed. Pasted as text, a link would read as its brackets.
  // A message between two sessions: the outcome glyph, the compact markdown class and a line's
  // red are each set after the fact from the shown row, under a guard — never a ternary in a
  // class name (the classes check reads literals) and never a word of the page's own (the words
  // come from the renderer).
  it("draws the glyph and a line with the renderer's words, and the compact markdown under its own class", () => {
    assert.match(script, /if \(shown\.status !== undefined\) \{\s*const st = document\.createElement\("span"\);\s*st\.className = "st";\s*if \(shown\.status\.bad === true\) st\.classList\.add\("bad"\);\s*st\.textContent = shown\.status\.text;\s*st\.title = shown\.status\.title;\s*meta\.append\(st\);/);
    assert.match(script, /body\.innerHTML = shown\.html;\s*if \(shown\.tight === true\) body\.classList\.add\("tight"\);/);
    assert.match(script, /if \(shown\.err === true\) line\.classList\.add\("err"\);/);
    assert.match(script, /rowOf\(entry, \{ chat: state\.chat, seat: panel\.name, leader: state\.leader, user: state\.user \}\)/, "the renderer is told whose panel the row is on, and who the User is");
  });

  // The desk title reaches the page in the seat's `about`, and the page used to hang it on the
  // panel as a tooltip. Nothing on the page shows it now: no title on the panel's section.
  it("hangs no tooltip on a panel", () => {
    assert.doesNotMatch(script, /section\.title = /, "a panel carries a tooltip");
  });

  // The head's state word is panels.mjs's, and so is its hover: the whole sentence of a try.
  it("draws the head's state word with the hover panels.mjs gives it", () => {
    assert.match(script, /panel\.word\.textContent = parts\.state;\s*panel\.word\.title = parts\.stateTitle;/);
  });

  // A copy button on every fenced code block a reply draws, and one click handler on the rows
  // for all of them: the click finds the button, copies the code inside its block — the code
  // element, never the button's own markup — and says copied on the button for a moment.
  it("puts a copy button on every code block and copies the block's code on one delegated click", () => {
    assert.match(script, /body\.innerHTML = shown\.html;\s*if \(shown\.tight === true\) body\.classList\.add\("tight"\);\s*(?:\/\/[^\n]*\n\s*)*for \(const pre of body\.querySelectorAll\("pre"\)\) \{/);
    assert.match(script, /for \(const holder of standing === null \? \[rows\] : \[rows, standing\]\) \{\s*(?:\/\/[^\n]*\n\s*)*holder\.addEventListener\("click", \(event\) => \{\s*const copy = event\.target\.closest\(".copy"\);\s*if \(copy === null\) return;\s*const block = copy\.parentElement;\s*navigator\.clipboard\.writeText\(\(block\.querySelector\("code"\) \?\? block\.querySelector\("pre"\)\)\.textContent\)\.then\(\(\) => \{\s*copy\.classList\.add\("copied"\);\s*setTimeout\(\(\) => copy\.classList\.remove\("copied"\), COPIED_FOR\);/);
    assert.match(script, /function copyButton\(\) \{\s*const button = document\.createElement\("button"\);\s*button\.type = "button";\s*button\.className = "copy";/);
  });

  it("draws a reply's markdown as elements — a link, a code span — never as the words of the markup", () => {
    const shown = row({ from: "Ray", text: "see [it](https://x.y/z) in `code`" }, { chat: "Server" });
    assert.match(shown.html, /<a href="https:\/\/x\.y\/z"[^>]*>it<\/a>/);
    assert.match(shown.html, /<code>code<\/code>/);
    assert.match(script, /body\.className = "md";\s*body\.innerHTML = shown\.html;/, "the reply body is not filled with its markup under .md");
    assert.doesNotMatch(script, /textContent = shown\.html/, "a reply's markup pasted as text");
  });
});
