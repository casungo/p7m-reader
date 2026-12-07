import assert from "node:assert/strict";
import test from "node:test";
import { formatXml } from "../src/client/xml-preview.ts";

test("formats compact XML with nested and empty elements", () => {
  const raw = '<?xml version="1.0"?><root><items><item id="a>b"/><empty></empty></items></root>';
  assert.equal(
    formatXml(raw),
    [
      '<?xml version="1.0"?>',
      "<root>",
      "  <items>",
      '    <item id="a>b"/>',
      "    <empty></empty>",
      "  </items>",
      "</root>",
    ].join("\n"),
  );
});

test("preserves text, mixed content, CDATA and xml:space", () => {
  const children = [
    "<name>  Rossi &amp; Figli\n </name>",
    "<note>See <em><strong>terms</strong></em> first.</note>",
    "<data><![CDATA[<literal>\n   ]]></data>",
    '<space xml:space="preserve"><a/> <b/></space>',
  ];
  assert.equal(
    formatXml(`<root>${children.join("")}</root>`),
    ["<root>", ...children.map((child) => `  ${child}`), "</root>"].join("\n"),
  );
  const significantSpace = "<root><a/> <b/></root>";
  assert.equal(formatXml(significantSpace), significantSpace);
});

test("preserves comments and processing instructions when adding indentation", () => {
  assert.equal(
    formatXml("<root><!-- <fake/> --><?app value?><a/></root>"),
    "<root>\n  <!-- <fake/> -->\n  <?app value?>\n  <a/>\n</root>",
  );
});

test("leaves unbalanced XML and declarations with a DTD untouched", () => {
  for (const raw of ["<root><a></root>", "<root><!-- truncated", '<!DOCTYPE root [<!ENTITY x "x">]><root>&x;</root>']) {
    assert.equal(formatXml(raw), raw);
  }
});
