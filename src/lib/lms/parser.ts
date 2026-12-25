import * as cheerio from "cheerio";
import type { Course, DiscoveredSection } from "@/types/models";

export interface DiscoveredFolder {
  id: string;
  title: string;
  folderUrl: string;
  sectionName: string;
  sectionOrder: number;
}

export interface CourseDiscovery {
  sections: (DiscoveredSection & { order: number })[];
  folders: DiscoveredFolder[];
}

function stableIdHash(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function canonicalPluginFileUrl(rawHref: string, baseUrl: string): { id: string; resourceUrl: string; filename?: string } | null {
  const url = new URL(rawHref, baseUrl);
  if (!url.pathname.includes("/pluginfile.php/")) return null;
  url.searchParams.delete("forcedownload");
  const resourceUrl = url.pathname + url.search;
  const rawName = url.pathname.split("/").pop();
  let filename: string | undefined;
  if (rawName) {
    try { filename = decodeURIComponent(rawName); } catch { filename = rawName; }
  }
  return {
    id: `folder-${stableIdHash(resourceUrl)}`,
    resourceUrl,
    filename: filename || undefined,
  };
}

function cleanAnchorTitle($: cheerio.CheerioAPI, anchor: cheerio.Cheerio<any>): string {
  return (
    anchor.find(".instancename, .fp-filename").clone().children().remove().end().text().replace(/\s+/g, " ").trim() ||
    anchor.find(".fp-filename").text().replace(/\s+/g, " ").trim() ||
    anchor.text().replace(/\s+/g, " ").trim()
  );
}

function joinLabel(base: string, child: string): string {
  const a = base.trim();
  const b = child.trim();
  if (!a) return b;
  if (!b || a.toLowerCase() === b.toLowerCase()) return a;
  return `${a} › ${b}`;
}

export function parseSesskey(html: string) {
  return html.match(/["']sesskey["']\s*:\s*["']([^"']+)["']/)?.[1];
}

export function parseTimelineCourses(payload: unknown, baseUrl: string): Course[] | null {
  if (!Array.isArray(payload) || !payload.length) return null;
  const response = payload[0] as { error?: boolean; data?: { courses?: unknown[] } };
  if (response.error || !Array.isArray(response.data?.courses)) return null;
  return response.data.courses.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const course = item as { id?: number | string; fullname?: string; shortname?: string; viewurl?: string };
    const id = String(course.id ?? "").trim();
    const name = course.fullname?.trim();
    if (!id || !name) return [];
    const url = new URL(course.viewurl || `/course/view.php?id=${encodeURIComponent(id)}`, baseUrl);
    const code = course.shortname?.trim() || name.match(/^[A-Z]{2,}\s*\d{3,}/)?.[0] || "COURSE";
    return [{ id, code, name, remoteUrl: url.pathname + url.search }];
  });
}

export function parseCourses(html: string, baseUrl: string): Course[] {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const courses: Course[] = [];
  const currentCards = $(
    "#courses-view-in-progress .courses-view-course-item, " +
    ".dashboard-card, [data-region='course-content'][data-course-id], " +
    "[data-region='courses-view'] .coursebox, .block_myoverview .coursebox"
  );
  const courseLinks = currentCards.find('a[href*="/course/view.php?id="]');

  courseLinks.each((_, element) => {
    const href = $(element).attr("href");
    if (!href) return;
    const url = new URL(href, baseUrl);
    const id = url.searchParams.get("id");
    if (!id || seen.has(id)) return;
    const card = $(element).closest(".courses-view-course-item, .dashboard-card, [data-region='course-content'][data-course-id], .coursebox");
    const name = card.find("[data-region='course-name'], .coursename, .multiline, h5").first().text().replace(/\s+/g, " ").trim()
      || $(element).text().replace(/\s+/g, " ").trim();
    if (!name) return;
    const code = $(element).attr("data-course-code")?.trim() || name.match(/^[A-Z]{2,}\s*\d{3,}/)?.[0] || "COURSE";
    seen.add(id);
    courses.push({ id, code, name, remoteUrl: url.pathname + url.search });
  });
  return courses;
}

function collectFolderTreeSections(
  $: cheerio.CheerioAPI,
  container: cheerio.Cheerio<any>,
  baseUrl: string,
  baseLabel: string,
  seenResourceUrls: Set<string>
): DiscoveredSection[] {
  const byLabel = new Map<string, DiscoveredSection["resources"]>();

  function addFile(label: string, anchor: cheerio.Cheerio<any>) {
    const href = anchor.attr("href");
    if (!href) return;
    const parsed = canonicalPluginFileUrl(href, baseUrl);
    if (!parsed || seenResourceUrls.has(parsed.resourceUrl)) return;
    seenResourceUrls.add(parsed.resourceUrl);
    const title = cleanAnchorTitle($, anchor) || parsed.filename || "File";
    const list = byLabel.get(label) ?? [];
    list.push({
      id: parsed.id,
      title,
      filename: parsed.filename,
      resourceUrl: parsed.resourceUrl,
      directFileUrl: new URL(parsed.resourceUrl, baseUrl).href,
    });
    byLabel.set(label, list);
  }

  function walkList(ul: cheerio.Cheerio<any>, currentLabel: string) {
    ul.children("li").each((_, liEl) => {
      const li = $(liEl);
      const nestedUls = li.children("ul");
      if (nestedUls.length) {
        const folderLabel =
          li
            .clone()
            .children("ul")
            .remove()
            .end()
            .find(".fp-filename")
            .first()
            .text()
            .replace(/\s+/g, " ")
            .trim() ||
          li
            .clone()
            .children("ul")
            .remove()
            .end()
            .text()
            .replace(/\s+/g, " ")
            .trim();
        const nextLabel = folderLabel ? joinLabel(currentLabel, folderLabel) : currentLabel;
        li.children("span, div, a[href*='/pluginfile.php/']")
          .find('a[href*="/pluginfile.php/"]')
          .addBack('a[href*="/pluginfile.php/"]')
          .each((__, anchorEl) => addFile(currentLabel, $(anchorEl)));
        nestedUls.each((__, childUl) => walkList($(childUl), nextLabel));
      } else {
        li.find('a[href*="/pluginfile.php/"]').each((__, anchorEl) => addFile(currentLabel, $(anchorEl)));
      }
    });
  }

  const topLists = container.find("ul").filter((_, ulEl) => $(ulEl).parents("ul").length === 0);
  if (topLists.length) {
    topLists.each((_, ulEl) => walkList($(ulEl), baseLabel));
  }
  container.find('a[href*="/pluginfile.php/"]').each((_, anchorEl) => addFile(baseLabel, $(anchorEl)));

  return [...byLabel.entries()].map(([name, resources]) => ({ name, resources }));
}

export function parseFolderResources(html: string, baseUrl: string, parentLabel = "Folder"): DiscoveredSection[] {
  const $ = cheerio.load(html);
  const tree = $(".foldertree").first();
  const root = tree.length ? tree : $("#region-main, [role='main']").first();
  const container = root.length ? root : $.root();
  const heading =
    $("#region-main h2, [role='main'] h2, .page-header-headings h1").first().text().replace(/\s+/g, " ").trim();
  const effectiveLabel = parentLabel || heading || "Folder";
  return collectFolderTreeSections($, container, baseUrl, effectiveLabel, new Set());
}

export function parseCourseDiscovery(html: string, baseUrl: string): CourseDiscovery {
  const $ = cheerio.load(html);
  const sections: (DiscoveredSection & { order: number })[] = [];
  const folders: DiscoveredFolder[] = [];
  const seenFolderIds = new Set<string>();
  const seenPluginUrls = new Set<string>();

  $("li.section, section, [data-sectionid]").each((index, element) => {
    const root = $(element);
    const name = root.find(".sectionname, h2, h3, h4").first().text().replace(/\s+/g, " ").trim() || `Section ${index + 1}`;
    const resources: DiscoveredSection["resources"] = [];

    root.find('a[href*="/mod/resource/view.php"]').each((_, anchor) => {
      const href = $(anchor).attr("href");
      if (!href) return;
      const url = new URL(href, baseUrl);
      const id = url.searchParams.get("id");
      if (!id || resources.some((item) => item.id === id)) return;
      const title = cleanAnchorTitle($, $(anchor));
      resources.push({ id, title: title || `Resource ${id}`, resourceUrl: url.pathname + url.search });
    });

    const inlineFolderSections: DiscoveredSection[] = [];
    root.find(".modtype_folder, li.activity.folder").each((_, folderActivity) => {
      const activity = $(folderActivity);
      const inlineLinks = activity.find('a[href*="/pluginfile.php/"]');
      if (!inlineLinks.length) return;
      const folderTitle =
        activity.find(".instancename").first().clone().children().remove().end().text().replace(/\s+/g, " ").trim() ||
        activity.find('a[href*="/mod/folder/view.php"]').first().text().replace(/\s+/g, " ").trim() ||
        "Folder";
      inlineFolderSections.push(
        ...collectFolderTreeSections($, activity, baseUrl, joinLabel(name, folderTitle), seenPluginUrls)
      );
    });

    root.find('a[href*="/pluginfile.php/"]').each((_, anchor) => {
      const parsed = canonicalPluginFileUrl($(anchor).attr("href") ?? "", baseUrl);
      if (!parsed || seenPluginUrls.has(parsed.resourceUrl)) return;
      seenPluginUrls.add(parsed.resourceUrl);
      const title = cleanAnchorTitle($, $(anchor)) || parsed.filename || "File";
      resources.push({
        id: parsed.id,
        title,
        filename: parsed.filename,
        resourceUrl: parsed.resourceUrl,
        directFileUrl: new URL(parsed.resourceUrl, baseUrl).href,
      });
    });

    root.find('a[href*="/mod/folder/view.php"]').each((_, anchor) => {
      const activity = $(anchor).closest(".modtype_folder, li.activity.folder");
      if (activity.length && activity.find('a[href*="/pluginfile.php/"]').length) return;
      const href = $(anchor).attr("href");
      if (!href) return;
      const url = new URL(href, baseUrl);
      const id = url.searchParams.get("id");
      if (!id || seenFolderIds.has(id)) return;
      seenFolderIds.add(id);
      const title = cleanAnchorTitle($, $(anchor)) || `Folder ${id}`;
      folders.push({
        id,
        title,
        folderUrl: url.pathname + url.search,
        sectionName: joinLabel(name, title),
        sectionOrder: index,
      });
    });

    if (resources.length) sections.push({ name, resources, order: index });
    for (const inlineSection of inlineFolderSections) {
      if (inlineSection.resources.length) {
        sections.push({ ...inlineSection, order: index });
      }
    }
  });

  return { sections, folders };
}

export function parseCourseResources(html: string, baseUrl: string): DiscoveredSection[] {
  return parseCourseDiscovery(html, baseUrl).sections.map(({ name, resources }) => ({ name, resources }));
}
