import * as cheerio from "cheerio";
import type { Course, DiscoveredSection } from "@/types/models";

const lectureNames = /lecture slides?|lectures?|course materials?|learning materials?|presentations?|notes?/i;

export function parseCourses(html: string, baseUrl: string): Course[] {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const courses: Course[] = [];
  const currentCards = $(".dashboard-card, [data-region='course-content'][data-course-id]");
  const courseLinks = currentCards.length
    ? currentCards.find('a[href*="/course/view.php?id="]')
    : $('a[href*="/course/view.php?id="]');

  courseLinks.each((_, element) => {
    const href = $(element).attr("href");
    if (!href) return;
    const url = new URL(href, baseUrl);
    const id = url.searchParams.get("id");
    if (!id || seen.has(id)) return;
    const card = $(element).closest(".dashboard-card, [data-region='course-content'][data-course-id]");
    const name = card.find("[data-region='course-name'], .coursename, .multiline").first().text().replace(/\s+/g, " ").trim()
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
    if (!lectureNames.test(name)) return;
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
