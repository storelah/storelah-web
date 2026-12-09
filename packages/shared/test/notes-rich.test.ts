/**
 * A note's text (src/notes/rich.ts, the Templates board's round 97): the board's noteHtml, notePlain, noteLen and rtMd,
 * and the phone editor's HTML both ways, which must give back the same note for every mark, bullet and number.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  enrichedToNote,
  htmlBlocks,
  noteBlocks,
  noteHtml,
  noteLen,
  notePlain,
  noteToEnriched,
  rtMd,
} from "../src/notes/rich";

/** The board's voice sample (poc.html VOICE, "Plan the team offsite"). */
const SAMPLE = "- Book the venue\n- Lunch for **12 people**\n- Share the *Offsite plan* by **Thursday**";

describe("the board's helpers", () => {
  test("noteHtml draws paragraphs, marks and lists as the board does", () => {
    assert.equal(
      noteHtml(SAMPLE),
      "<ul><li><p>Book the venue</p></li><li><p>Lunch for <strong>12 people</strong></p></li><li><p>Share the <em>Offsite plan</em> by <strong>Thursday</strong></p></li></ul>",
    );
    assert.equal(
      noteHtml("Call <u>Farid</u> & Wei\n1. one\n2. two"),
      "<p>Call <u>Farid</u> &amp; Wei</p><ol><li><p>one</p></li><li><p>two</p></li></ol>",
    );
    assert.equal(noteHtml(""), "<p></p>");
    assert.equal(noteHtml(null), "<p></p>");
  });

  test("notePlain gives the words alone, one line joined with a dot, or line by line", () => {
    assert.equal(notePlain(SAMPLE), "Book the venue · Lunch for 12 people · Share the Offsite plan by Thursday");
    assert.equal(notePlain(SAMPLE, true), "Book the venue\nLunch for 12 people\nShare the Offsite plan by Thursday");
    assert.equal(
      notePlain("Use the <u>November</u> prices, and copy ***Farid***"),
      "Use the November prices, and copy Farid",
    );
    assert.equal(notePlain("A plain note"), "A plain note");
    assert.equal(notePlain("5 * 3 = 15"), "5 * 3 = 15");
    assert.equal(notePlain(null), "");
    assert.equal(notePlain("\n\n- \n"), "");
  });

  test("noteLen counts the words, not the marks", () => {
    assert.equal(noteLen("**bold**"), 4);
    assert.equal(noteLen("- a\n- b"), 3);
    assert.equal(noteLen(SAMPLE), notePlain(SAMPLE, true).length);
    assert.ok(SAMPLE.length > noteLen(SAMPLE));
  });

  test("rtMd turns the board editor's document back into the note", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Plan " },
            { type: "text", text: "this", marks: [{ type: "bold" }] },
          ],
        },
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Book the venue" }] }] },
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [
                    { type: "text", text: "Share the " },
                    { type: "text", text: "Offsite plan ", marks: [{ type: "italic" }] },
                    { type: "text", text: "now", marks: [{ type: "underline" }] },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "orderedList",
          content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] }],
        },
        { type: "paragraph" },
      ],
    };
    assert.equal(rtMd(doc), "Plan **this**\n- Book the venue\n- Share the *Offsite plan* <u>now</u>\n1. one");
  });
});

describe("the phone editor's HTML", () => {
  test("a note goes to the editor's tags", () => {
    assert.equal(
      noteToEnriched(SAMPLE),
      "<html>\n<ul>\n<li>Book the venue</li>\n<li>Lunch for <b>12 people</b></li>\n<li>Share the <i>Offsite plan</i> by <b>Thursday</b></li>\n</ul>\n</html>",
    );
    assert.equal(noteToEnriched("a\n\nb < c"), "<html>\n<p>a</p>\n<br>\n<p>b &lt; c</p>\n</html>");
    assert.equal(noteToEnriched(""), "<html>\n<br>\n</html>");
  });

  test("the editor's HTML comes back as the note", () => {
    // As the iOS editor writes it (HtmlParser.mm parseToHtmlFromRange).
    const html =
      "<html>\n<p>Plan <b>this</b> &amp; <i>that</i></p>\n<br>\n<ul>\n<li>Book the venue</li>\n<li></li>\n<li>Lunch for <b>12 people</b></li>\n</ul>\n<ol>\n<li>one</li>\n<li>two</li>\n</ol>\n<p><u>end</u></p>\n</html>";
    assert.equal(
      enrichedToNote(html),
      "Plan **this** & *that*\n\n- Book the venue\n- \n- Lunch for **12 people**\n1. one\n2. two\n<u>end</u>",
    );
    assert.equal(enrichedToNote("<html>\n<p></p>\n</html>"), "");
    assert.equal(enrichedToNote(""), "");
  });

  test("marks open and close around the words, spaces outside them", () => {
    assert.equal(enrichedToNote("<p><b>bold </b>then</p>"), "**bold** then");
    assert.equal(enrichedToNote("<p><b>a <i>b</i> c</b></p>"), "**a *b* c**");
    assert.equal(enrichedToNote("<p><b><i>both</i></b></p>"), "***both***");
    assert.equal(enrichedToNote("<p><u><b>x</b></u></p>"), "**<u>x</u>**");
    assert.equal(enrichedToNote("<p><strong>s</strong> <em>e</em></p>"), "**s** *e*");
  });

  const STABLE = [
    SAMPLE,
    "A plain note",
    "**bold** *italic* <u>underline</u>",
    "***both*** and **a *b* c**",
    "**<u>x</u>**",
    "Intro line\n- one\n- **two**\n\n1. first\n2. *second*\n3. third\nAfter",
    "1. a\n2. b\n- c\n1. d",
    "Use the November prices, and copy Farid",
    "a < b & c > d",
    "Line one\n\n\nLine four",
    "- \n- b",
    "5 * 3 = 15",
  ];
  for (const md of STABLE)
    test(`stays the same through the editor: ${JSON.stringify(md)}`, () => {
      assert.equal(enrichedToNote(noteToEnriched(md)), md);
      // And through the board's own HTML.
      assert.equal(enrichedToNote(noteHtml(md)), md);
    });

  test("other bullets and number marks come back as the note's own", () => {
    assert.equal(enrichedToNote(noteToEnriched("* a\n• b")), "- a\n- b");
    assert.equal(enrichedToNote(noteToEnriched("1) a\n2) b")), "1. a\n2. b");
  });

  test("numbers that don't count from 1 stay words", () => {
    assert.deepEqual(
      noteBlocks("5. Five\n6. Six").map((b) => b.kind),
      ["p", "p"],
    );
    assert.equal(enrichedToNote(noteToEnriched("5. Five\n6. Six")), "5. Five\n6. Six");
    assert.equal(enrichedToNote(noteToEnriched("1. a\n3. c")), "1. a\n3. c");
  });

  test("anything without a mark comes back as its plain words, never lost", () => {
    const html =
      '<html>\n<h1>Title</h1>\n<blockquote>\n<p>quoted</p>\n</blockquote>\n<codeblock>\n<p>code</p>\n</codeblock>\n<p>a <s>struck</s> <code>x</code> <a href="https://e.com">link</a> <mention indicator="@" text="Wei">@Wei</mention><img src="a.png" width="1" height="1"/></p>\n<ul data-type="checkbox">\n<li checked>done</li>\n</ul>\n<p>next<br>line</p>\n</html>';
    assert.equal(enrichedToNote(html), "Title\nquoted\ncode\na struck x link @Wei\n- done\nnext\nline");
    assert.equal(enrichedToNote("<p>caf&eacute; &#169; &#x1F600; &nbsp;x</p>"), "caf&eacute; © 😀  x");
    assert.equal(enrichedToNote("loose words"), "loose words");
  });

  test("nested lists are flattened, each item a line", () => {
    assert.equal(enrichedToNote("<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>"), "- a\n- b\n- c");
  });

  test("a line's runs carry their marks", () => {
    assert.deepEqual(htmlBlocks("<p>a <b>b</b></p>")[0]!.runs, [
      { text: "a ", bold: false, italic: false, underline: false },
      { text: "b", bold: true, italic: false, underline: false },
    ]);
    assert.deepEqual(
      noteBlocks("1. one\n2. two\nx").map((b) => [b.kind, b.n]),
      [
        ["ol", 1],
        ["ol", 2],
        ["p", 0],
      ],
    );
  });
});
