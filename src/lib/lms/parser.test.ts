import { describe, expect, it } from "vitest";
import { parseCourseResources, parseCourses } from "./parser";

describe("Moodle parser", () => {
  it("deduplicates dashboard course links", () => {
    const html = '<a href="/course/view.php?id=12">CSE 3012 Database</a><a href="/course/view.php?id=12">Database</a>';
    expect(parseCourses(html, "https://lms.example.edu")).toEqual([{ id: "12", code: "CSE 3012", name: "CSE 3012 Database", remoteUrl: "/course/view.php?id=12" }]);
  });
  it("returns only courses rendered as current dashboard cards", () => {
    const html = '<div class="dashboard-card" data-course-id="12"><a href="/course/view.php?id=12"><span data-region="course-name">CSE 3012 Database</span></a></div><div class="past-courses"><a href="/course/view.php?id=5">CSE 1011 Old Course</a></div>';
    expect(parseCourses(html, "https://lms.example.edu")).toEqual([{ id: "12", code: "CSE 3012", name: "CSE 3012 Database", remoteUrl: "/course/view.php?id=12" }]);
  });
  it("extracts resource links from every course section", () => {
    const html = '<li class="section"><h3>Lecture Slides</h3><a href="/mod/resource/view.php?id=7"><span class="instancename">Lecture 1<span> File</span></span></a></li><li class="section"><h3>Assignments</h3><a href="/mod/resource/view.php?id=8">Task</a></li>';
    expect(parseCourseResources(html, "https://lms.example.edu").flatMap((section) => section.resources).map((resource) => resource.id)).toEqual(["7", "8"]);
  });
  it("includes reference books in course discovery", () => {
    const html = '<li class="section"><h3>Reference Books</h3><a href="/mod/resource/view.php?id=21"><span class="instancename">Database Systems Reference</span></a></li>';
    expect(parseCourseResources(html, "https://lms.example.edu")[0].resources[0].title).toBe("Database Systems Reference");
  });
});
