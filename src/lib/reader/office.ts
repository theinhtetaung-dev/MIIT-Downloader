import * as cheerio from "cheerio";
import { mimeFromFilename } from "../lms/file";
import { openZip, type ZipArchive } from "./zip";

export interface PptxParagraph {
  text: string;
  level: number;
  isTitle?: boolean;
}

export type PptxBlock =
  | { kind: "paragraphs"; items: PptxParagraph[] }
  | { kind: "table"; rows: string[][] }
  | { kind: "image"; src: string; alt: string };

export interface PptxSlide {
  number: number;
  blocks: PptxBlock[];
  notes?: string;
}

export interface PptxDocument {
  slides: PptxSlide[];
  cleanup: () => void;
}

export interface DocxRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

export type DocxBlock =
  | { kind: "heading"; level: number; runs: DocxRun[] }
  | { kind: "paragraph"; runs: DocxRun[]; isList?: boolean }
  | { kind: "table"; rows: DocxRun[][][] }
  | { kind: "image"; src: string; alt: string };

export interface DocxDocument {
  blocks: DocxBlock[];
  cleanup: () => void;
}

export function isLegacyOleBinary(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer, 0, Math.min(8, buffer.byteLength));
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

function resolveRelPath(baseDir: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = `${baseDir}/${target}`.split("/");
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") resolved.pop();
    else resolved.push(part);
  }
  return resolved.join("/");
}

async function readRels(zip: ZipArchive, relsPath: string, baseDir: string) {
  const xml = await zip.getText(relsPath);
  const map = new Map<string, { target: string; type: string }>();
  if (!xml) return map;
  const $ = cheerio.load(xml, { xml: true });
  $("Relationship").each((_, el) => {
    const id = $(el).attr("Id");
    const target = $(el).attr("Target");
    const type = $(el).attr("Type") ?? "";
    if (id && target) {
      map.set(id, { target: resolveRelPath(baseDir, target), type });
    }
  });
  return map;
}

async function createZipImageUrl(
  zip: ZipArchive,
  path: string,
  urls: string[]
): Promise<string | undefined> {
  const bytes = await zip.getBytes(path);
  if (!bytes) return undefined;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const mime = mimeFromFilename(path) ?? "application/octet-stream";
  const url = URL.createObjectURL(new Blob([copy], { type: mime }));
  urls.push(url);
  return url;
}

function extractParagraphText($: cheerio.CheerioAPI, p: cheerio.Cheerio<any>): string {
  let out = "";
  p.children().each((_, child) => {
    const tag = child.tagName;
    if (tag === "a:r") {
      out += $(child).find("a\\:t").text();
    } else if (tag === "a:fld") {
      out += $(child).find("a\\:t").text();
    } else if (tag === "a:br") {
      out += "\n";
    }
  });
  return out;
}

export async function parsePptx(buffer: ArrayBuffer): Promise<PptxDocument> {
  if (isLegacyOleBinary(buffer)) {
    throw new Error("Legacy binary .ppt files are not supported in the app viewer. Use Browser / system viewer or Save.");
  }
  const zip = openZip(buffer);
  const slideFiles = zip.names
    .map((name) => {
      const match = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return match ? { name, number: Number(match[1]) } : null;
    })
    .filter((item): item is { name: string; number: number } => item !== null)
    .sort((a, b) => a.number - b.number);

  if (!slideFiles.length) {
    throw new Error("No slides were found in this PowerPoint file.");
  }

  const urls: string[] = [];
  const slides: PptxSlide[] = [];

  for (const slideFile of slideFiles) {
    const xml = await zip.getText(slideFile.name);
    if (!xml) continue;
    const relsPath = slideFile.name.replace(
      /^ppt\/slides\/(slide\d+\.xml)$/i,
      "ppt/slides/_rels/$1.rels"
    );
    const rels = await readRels(zip, relsPath, "ppt/slides");
    const $ = cheerio.load(xml, { xml: true });
    const blocks: PptxBlock[] = [];

    const shapes = $("p\\:spTree").children();
    for (const element of shapes.toArray()) {
      const tag = element.tagName;
      if (tag === "p:sp") {
        const sp = $(element);
        const phType = sp.find("p\\:ph").attr("type") ?? "";
        const isTitle = phType === "title" || phType === "ctrTitle";
        const items: PptxParagraph[] = [];
        sp.find("a\\:p").each((_, pEl) => {
          const p = $(pEl);
          const text = extractParagraphText($, p).trim();
          if (!text) return;
          const level = Number(p.find("a\\:pPr").attr("lvl") ?? 0) || 0;
          items.push({ text, level, isTitle });
        });
        if (items.length) blocks.push({ kind: "paragraphs", items });
      } else if (tag === "p:graphicFrame") {
        const tbl = $(element).find("a\\:tbl").first();
        if (tbl.length) {
          const rows: string[][] = [];
          tbl.find("a\\:tr").each((_, trEl) => {
            const row: string[] = [];
            $(trEl)
              .find("a\\:tc")
              .each((_, tcEl) => {
                const cellLines: string[] = [];
                $(tcEl)
                  .find("a\\:p")
                  .each((_, pEl) => {
                    const line = extractParagraphText($, $(pEl)).trim();
                    if (line) cellLines.push(line);
                  });
                row.push(cellLines.join("\n"));
              });
            if (row.length) rows.push(row);
          });
          if (rows.length) blocks.push({ kind: "table", rows });
        }
      } else if (tag === "p:pic") {
        const pic = $(element);
        const rId = pic.find("a\\:blip").attr("r:embed");
        const alt = pic.find("p\\:cNvPr").attr("descr") || pic.find("p\\:cNvPr").attr("name") || "Slide image";
        if (rId && rels.has(rId)) {
          const src = await createZipImageUrl(zip, rels.get(rId)!.target, urls);
          if (src) blocks.push({ kind: "image", src, alt });
        }
      }
    }

    let notes: string | undefined;
    for (const rel of rels.values()) {
      if (rel.type.endsWith("/notesSlide")) {
        const notesXml = await zip.getText(rel.target);
        if (notesXml) {
          const $n = cheerio.load(notesXml, { xml: true });
          const noteLines: string[] = [];
          $n("p\\:sp").each((_, spEl) => {
            if ($n(spEl).find("p\\:ph").attr("type") === "sldNum") return;
            $n(spEl)
              .find("a\\:p")
              .each((_, pEl) => {
                const text = extractParagraphText($n, $n(pEl)).trim();
                if (text) noteLines.push(text);
              });
          });
          if (noteLines.length) notes = noteLines.join("\n");
        }
        break;
      }
    }

    slides.push({ number: slideFile.number, blocks, notes });
  }

  return {
    slides,
    cleanup: () => {
      for (const url of urls) URL.revokeObjectURL(url);
    },
  };
}

function isFlagEnabled($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>): boolean {
  if (!el.length) return false;
  const val = el.attr("w:val");
  return val !== "0" && val !== "false";
}

function extractDocxRuns($: cheerio.CheerioAPI, p: cheerio.Cheerio<any>): DocxRun[] {
  const runs: DocxRun[] = [];
  p.children().each((_, child) => {
    const tag = child.tagName;
    if (tag === "w:r") {
      const r = $(child);
      const rPr = r.children("w\\:rPr");
      const bold = isFlagEnabled($, rPr.children("w\\:b"));
      const italic = isFlagEnabled($, rPr.children("w\\:i"));
      let text = "";
      r.children().each((_, part) => {
        if (part.tagName === "w:t") text += $(part).text();
        else if (part.tagName === "w:tab") text += "  ";
        else if (part.tagName === "w:br") text += "\n";
      });
      if (text) runs.push({ text, bold, italic });
    } else if (tag === "w:hyperlink") {
      runs.push(...extractDocxRuns($, $(child)));
    }
  });
  return runs;
}

function headingLevelFromStyle(style: string | undefined): number | undefined {
  if (!style) return undefined;
  if (/^Title$/i.test(style)) return 1;
  if (/^Subtitle$/i.test(style)) return 2;
  const match = style.match(/^Heading(\d)$/i);
  if (match) return Math.min(4, Math.max(1, Number(match[1])));
  return undefined;
}

export async function parseDocx(buffer: ArrayBuffer): Promise<DocxDocument> {
  if (isLegacyOleBinary(buffer)) {
    throw new Error("Legacy binary .doc files are not supported in the app viewer. Use Browser / system viewer or Save.");
  }
  const zip = openZip(buffer);
  const xml = await zip.getText("word/document.xml");
  if (!xml) {
    throw new Error("Could not read document content from this DOCX file.");
  }
  const rels = await readRels(zip, "word/_rels/document.xml.rels", "word");
  const $ = cheerio.load(xml, { xml: true });
  const urls: string[] = [];
  const blocks: DocxBlock[] = [];

  for (const element of $("w\\:body").children().toArray()) {
    const tag = element.tagName;
    if (tag === "w:p") {
      const p = $(element);
      const pPr = p.children("w\\:pPr");
      const style = pPr.children("w\\:pStyle").attr("w:val");
      const level = headingLevelFromStyle(style);
      const isList = pPr.children("w\\:numPr").length > 0;

      for (const blip of p.find("a\\:blip").toArray()) {
        const rId = $(blip).attr("r:embed");
        if (rId && rels.has(rId)) {
          const src = await createZipImageUrl(zip, rels.get(rId)!.target, urls);
          if (src) blocks.push({ kind: "image", src, alt: "Document image" });
        }
      }

      const runs = extractDocxRuns($, p);
      if (runs.some((run) => run.text.trim())) {
        if (level) blocks.push({ kind: "heading", level, runs });
        else blocks.push({ kind: "paragraph", runs, isList });
      }
    } else if (tag === "w:tbl") {
      const rows: DocxRun[][][] = [];
      $(element)
        .children("w\\:tr")
        .each((_, trEl) => {
          const row: DocxRun[][] = [];
          $(trEl)
            .children("w\\:tc")
            .each((_, tcEl) => {
              const cellRuns: DocxRun[] = [];
              $(tcEl)
                .children("w\\:p")
                .each((idx, pEl) => {
                  if (idx > 0 && cellRuns.length) cellRuns.push({ text: "\n" });
                  cellRuns.push(...extractDocxRuns($, $(pEl)));
                });
              row.push(cellRuns);
            });
          if (row.length) rows.push(row);
        });
      if (rows.length) blocks.push({ kind: "table", rows });
    }
  }

  return {
    blocks,
    cleanup: () => {
      for (const url of urls) URL.revokeObjectURL(url);
    },
  };
}
