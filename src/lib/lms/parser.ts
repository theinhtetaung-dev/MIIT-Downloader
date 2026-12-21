import * as cheerio from "cheerio";
import type { Course, DiscoveredSection } from "@/types/models";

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

export function parseCourseResources(html: string, baseUrl: string): DiscoveredSection[] {
  const $ = cheerio.load(html);
  const sections: DiscoveredSection[] = [];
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
      const title = $(anchor).find(".instancename").clone().children().remove().end().text().trim()
        || $(anchor).text().replace(/\s+/g, " ").trim();
      resources.push({ id, title: title || `Resource ${id}`, resourceUrl: url.pathname + url.search });
    });
    if (resources.length) sections.push({ name, resources });
  });
  return sections;
}
