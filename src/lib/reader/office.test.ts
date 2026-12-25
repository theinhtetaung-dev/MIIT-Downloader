import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseDocx, parsePptx } from "./office";

function buildZip(entries: { name: string; content: string; deflate?: boolean }[]): ArrayBuffer {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const raw = encoder.encode(entry.content);
    const data = entry.deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const method = entry.deflate ? 8 : 0;

    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);

    offset += local.length;
  }

  const cdSize = centrals.reduce((sum, item) => sum + item.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + eocd.length);
  let cursor = 0;
  for (const item of locals) {
    out.set(item, cursor);
    cursor += item.length;
  }
  for (const item of centrals) {
    out.set(item, cursor);
    cursor += item.length;
  }
  out.set(eocd, cursor);
  return out.buffer;
}

describe("Office document parsers", () => {
  it("parses deflated pptx slides, tables, and speaker notes in slide order", async () => {
    const buffer = buildZip([
      {
        name: "ppt/slides/slide2.xml",
        deflate: true,
        content:
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
          "<p:cSld><p:spTree>" +
          '<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Slide Two</a:t></a:r></a:p></p:txBody></p:sp>' +
          "</p:spTree></p:cSld></p:sld>",
      },
      {
        name: "ppt/slides/slide1.xml",
        deflate: true,
        content:
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
          "<p:cSld><p:spTree>" +
          '<p:sp><p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Intro</a:t></a:r></a:p></p:txBody></p:sp>' +
          '<p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:pPr lvl="1"/><a:r><a:t>Bullet item</a:t></a:r></a:p></p:txBody></p:sp>' +
          "<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>Cell A</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>" +
          "</p:spTree></p:cSld></p:sld>",
      },
      {
        name: "ppt/slides/_rels/slide1.xml.rels",
        content:
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>' +
          "</Relationships>",
      },
      {
        name: "ppt/notesSlides/notesSlide1.xml",
        deflate: true,
        content:
          '<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
          "<p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type=\"body\"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Remember this point</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>",
      },
    ]);

    const doc = await parsePptx(buffer);
    expect(doc.slides).toHaveLength(2);
    expect(doc.slides[0]?.number).toBe(1);
    expect(doc.slides[0]?.blocks).toEqual([
      { kind: "paragraphs", items: [{ text: "Intro", level: 0, isTitle: true }] },
      { kind: "paragraphs", items: [{ text: "Bullet item", level: 1, isTitle: false }] },
      { kind: "table", rows: [["Cell A"]] },
    ]);
    expect(doc.slides[0]?.notes).toBe("Remember this point");
    expect(doc.slides[1]?.number).toBe(2);
    doc.cleanup();
  });

  it("parses docx headings, formatting, lists, and tables", async () => {
    const buffer = buildZip([
      {
        name: "word/document.xml",
        deflate: true,
        content:
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
          '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Syllabus</w:t></w:r></w:p>' +
          '<w:p><w:pPr><w:numPr/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Week 1</w:t></w:r><w:r><w:t> Overview</w:t></w:r></w:p>' +
          '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Topic</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
          "</w:body></w:document>",
      },
    ]);

    const doc = await parseDocx(buffer);
    expect(doc.blocks).toEqual([
      { kind: "heading", level: 1, runs: [{ text: "Syllabus", bold: false, italic: false }] },
      {
        kind: "paragraph",
        isList: true,
        runs: [
          { text: "Week 1", bold: true, italic: false },
          { text: " Overview", bold: false, italic: false },
        ],
      },
      { kind: "table", rows: [[[{ text: "Topic", bold: false, italic: false }]]] },
    ]);
    doc.cleanup();
  });

  it("rejects legacy binary OLE2 .ppt/.doc files with a clear message", async () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]).buffer;
    await expect(parsePptx(ole)).rejects.toThrow(/Legacy binary \.ppt/);
    await expect(parseDocx(ole)).rejects.toThrow(/Legacy binary \.doc/);
  });
});
