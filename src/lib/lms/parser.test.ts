import { describe, expect, it } from "vitest";
import { parseCourseDiscovery, parseCourseResources, parseCourses, parseFolderResources, parseSesskey, parseTimelineCourses } from "./parser";

describe("Moodle parser", () => {
  it("deduplicates dashboard course links", () => {
    const html = '<div class="dashboard-card" data-course-id="12"><a href="/course/view.php?id=12">CSE 3012 Database</a><a href="/course/view.php?id=12">Database</a></div>';
    expect(parseCourses(html, "https://lms.example.edu")).toEqual([{ id: "12", code: "CSE 3012", name: "CSE 3012 Database", remoteUrl: "/course/view.php?id=12" }]);
  });
  it("returns only courses rendered as current dashboard cards", () => {
    const html = '<div class="dashboard-card" data-course-id="12"><a href="/course/view.php?id=12"><span data-region="course-name">CSE 3012 Database</span></a></div><div class="past-courses"><a href="/course/view.php?id=5">CSE 1011 Old Course</a></div>';
    expect(parseCourses(html, "https://lms.example.edu")).toEqual([{ id: "12", code: "CSE 3012", name: "CSE 3012 Database", remoteUrl: "/course/view.php?id=12" }]);
  });
  it("excludes sidebar, future, and past course links from the dashboard fallback", () => {
    const html = '<aside class="block_course_list"><a href="/course/view.php?id=1">CSE 1001 Sidebar</a></aside><div class="dashboard-card" data-course-id="12"><a href="/course/view.php?id=12"><span data-region="course-name">CSE 3012 Current</span></a></div><div class="future-courses"><a href="/course/view.php?id=20">CSE 4020 Future</a></div><div class="past-courses"><a href="/course/view.php?id=5">CSE 1011 Past</a></div>';
    expect(parseCourses(html, "https://lms.example.edu").map((course) => course.id)).toEqual(["12"]);
  });
  it("returns no fallback courses when the dashboard has only unscoped course links", () => {
    const html = '<aside><a href="/course/view.php?id=1">CSE 1001 My courses</a></aside><div class="past-courses"><a href="/course/view.php?id=5">CSE 1011 Past</a></div>';
    expect(parseCourses(html, "https://lms.example.edu")).toEqual([]);
  });
  it("reads only MIIT in-progress cards and excludes its past tab", () => {
    const html = '<div id="myoverview_courses_view_in_progress"><div id="courses-view-in-progress"><div class="courses-view-course-item"><a href="/course/view.php?id=1536"></a><h5><a href="/course/view.php?id=1536">CSE 3011 - Database Systems II Lab</a></h5></div></div></div><div id="myoverview_courses_view_past"><div id="courses-view-past"><div class="courses-view-course-item"><h5><a href="/course/view.php?id=1283">ECE 2031 Old Course</a></h5></div></div></div>';
    expect(parseCourses(html, "https://lms.example.edu")).toEqual([{ id: "1536", code: "CSE 3011", name: "CSE 3011 - Database Systems II Lab", remoteUrl: "/course/view.php?id=1536" }]);
  });
  it("extracts the Moodle session key used by timeline requests", () => {
    expect(parseSesskey('<script>M.cfg = {"sesskey":"current-key","theme":"boost"};</script>')).toBe("current-key");
  });
  it("maps only courses returned by the in-progress timeline response", () => {
    const payload = [{ error: false, data: { courses: [{ id: 12, fullname: "Database Systems II", shortname: "CSE 3011", viewurl: "https://lms.example.edu/course/view.php?id=12" }] } }];
    expect(parseTimelineCourses(payload, "https://lms.example.edu")).toEqual([{ id: "12", code: "CSE 3011", name: "Database Systems II", remoteUrl: "/course/view.php?id=12" }]);
  });
  it("keeps an empty in-progress course list instead of falling back to all courses", () => {
    expect(parseTimelineCourses([{ error: false, data: { courses: [] } }], "https://lms.example.edu")).toEqual([]);
  });
  it("extracts resource links from every course section", () => {
    const html = '<li class="section"><h3>Lecture Slides</h3><a href="/mod/resource/view.php?id=7"><span class="instancename">Lecture 1<span> File</span></span></a></li><li class="section"><h3>Assignments</h3><a href="/mod/resource/view.php?id=8">Task</a></li>';
    expect(parseCourseResources(html, "https://lms.example.edu").flatMap((section) => section.resources).map((resource) => resource.id)).toEqual(["7", "8"]);
  });
  it("includes reference books in course discovery", () => {
    const html = '<li class="section"><h3>Reference Books</h3><a href="/mod/resource/view.php?id=21"><span class="instancename">Database Systems Reference</span></a></li>';
    expect(parseCourseResources(html, "https://lms.example.edu")[0].resources[0].title).toBe("Database Systems Reference");
  });

  it("discovers separate Moodle folder links and inline folder files", () => {
    const html = `
      <li class="section">
        <h3>Week 1</h3>
        <a href="/mod/resource/view.php?id=7"><span class="instancename">Syllabus</span></a>
        <div class="modtype_folder">
          <a href="/mod/folder/view.php?id=55"><span class="instancename">Lecture Slides<span> Folder</span></span></a>
        </div>
        <div class="modtype_folder">
          <span class="instancename">Lab Files<span> Folder</span></span>
          <div class="foldertree">
            <ul>
              <li><a href="/pluginfile.php/10/mod_folder/content/0/lab1.c?forcedownload=1"><span class="fp-filename">lab1.c</span></a></li>
            </ul>
          </div>
        </div>
      </li>
    `;
    const discovery = parseCourseDiscovery(html, "https://lms.example.edu");
    expect(discovery.folders).toEqual([
      {
        id: "55",
        title: "Lecture Slides",
        folderUrl: "/mod/folder/view.php?id=55",
        sectionName: "Week 1 › Lecture Slides",
        sectionOrder: 0,
      },
    ]);
    expect(discovery.sections).toHaveLength(2);
    expect(discovery.sections[0]?.name).toBe("Week 1");
    expect(discovery.sections[0]?.resources.map((r) => r.id)).toEqual(["7"]);
    expect(discovery.sections[1]?.name).toBe("Week 1 › Lab Files");
    expect(discovery.sections[1]?.resources[0]).toMatchObject({
      title: "lab1.c",
      filename: "lab1.c",
      resourceUrl: "/pluginfile.php/10/mod_folder/content/0/lab1.c",
    });
  });

  it("parses files and nested subfolders inside a Moodle folder page", () => {
    const html = `
      <div id="region-main">
        <div class="foldertree">
          <ul>
            <li>
              <a href="/pluginfile.php/99/mod_folder/content/0/lecture1.pptx?forcedownload=1"><span class="fp-filename">lecture1.pptx</span></a>
            </li>
            <li>
              <span><span class="fp-filename">Extras</span></span>
              <ul>
                <li><a href="/pluginfile.php/99/mod_folder/content/0/Extras/notes.pdf?forcedownload=1"><span class="fp-filename">notes.pdf</span></a></li>
              </ul>
            </li>
          </ul>
        </div>
        <a href="/mod/folder/download_folder.php?id=55">Download folder</a>
      </div>
    `;
    const sections = parseFolderResources(html, "https://lms.example.edu", "Computer Organization › Lecture Slides");
    expect(sections).toHaveLength(2);
    expect(sections[0]?.name).toBe("Computer Organization › Lecture Slides");
    expect(sections[0]?.resources.map((r) => r.filename)).toEqual(["lecture1.pptx"]);
    expect(sections[1]?.name).toBe("Computer Organization › Lecture Slides › Extras");
    expect(sections[1]?.resources.map((r) => r.filename)).toEqual(["notes.pdf"]);
    expect(sections[0]?.resources[0]?.id).toMatch(/^folder-[0-9a-f]{16}$/);
  });
});
