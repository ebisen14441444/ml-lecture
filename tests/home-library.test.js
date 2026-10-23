import assert from "node:assert/strict";
import test from "node:test";
import { getArchiveYears, selectHomeCourses } from "../assets/home-library.js";

const ids = (courses) => courses.map((course) => course.id);

test("only the explicit event section creates Event entries and legacy data stays in Archive", () => {
  const courses = [
    { id: "event", title: "Event", homeSection: "event", year: "2026" },
    { id: "archive", title: "Archive", homeSection: "archive", year: "2025" },
    { id: "legacy", title: "Legacy", year: "2024" },
    { id: "unknown", title: "Unknown", homeSection: "other", year: "2023" },
  ];
  const result = selectHomeCourses(courses);
  assert.deepEqual(ids(result.events), ["event"]);
  assert.deepEqual(ids(result.archives), ["archive", "legacy", "unknown"]);
});

test("search normalizes width and case and requires every term across title, description and year", () => {
  const courses = [
    { id: "event", homeSection: "event", title: "Ｐｙｔｈｏｎ基礎", description: "PANDAS 入門", year: "2026" },
    { id: "archive", title: "Python応用", description: "ｐａｎｄａｓ 演習", year: 2026 },
    { id: "missing-description", title: "Python", year: "2026" },
    { id: "wrong-year", title: "Python", description: "Pandas", year: "2025" },
    { id: "kana", title: "パイソン", description: "Data Science", year: "2024" },
  ];
  const result = selectHomeCourses(courses, { query: "  ＰＹＴＨＯＮ　pandas\t２０２６  " });
  assert.deepEqual(ids(result.events), ["event"]);
  assert.deepEqual(ids(result.archives), ["archive"]);
  assert.deepEqual(ids(selectHomeCourses(courses, { query: "ﾊﾟｲｿﾝ SCIENCE" }).archives), ["kana"]);
  assert.deepEqual(selectHomeCourses(courses, { query: "no match" }), { events: [], archives: [] });
  assert.equal(selectHomeCourses(courses, { query: " \t　" }).archives.length, 4);
});

test("year filtering and archive sorting never filter or reorder Event entries", () => {
  const courses = [
    { id: "event-z", homeSection: "event", title: "ML Z", year: "2024", startDate: "2024-01-01" },
    { id: "archive-2026", title: "ML Archive", year: "2026" },
    { id: "event-a", homeSection: "event", title: "ML A", year: "2027", startDate: "2027-01-01" },
    { id: "archive-2025", title: "ML Old Archive", year: "2025" },
    { id: "event-other", homeSection: "event", title: "Python", year: "2023" },
  ];
  for (const sort of ["new", "old", "name"]) {
    const result = selectHomeCourses(courses, { query: "ML", year: "2025", sort });
    assert.deepEqual(ids(result.events), ["event-z", "event-a"]);
    assert.deepEqual(ids(result.archives), ["archive-2025"]);
  }
  assert.deepEqual(ids(selectHomeCourses(courses, { year: "missing" }).events), ["event-z", "event-a", "event-other"]);
  assert.deepEqual(selectHomeCourses(courses, { year: "missing" }).archives, []);
  assert.equal(selectHomeCourses(courses, { year: "" }).archives.length, 2);
});

test("archive year choices omit Event years and retain nonnumeric years in natural order", () => {
  const courses = [
    { homeSection: "event", year: "2099" },
    { year: "2025" }, { year: "2026" }, { year: "2025" },
    { year: "2" }, { year: "10" }, { year: "特別10" }, { year: "特別2" },
    { year: "" }, {}, { year: null },
  ];
  assert.deepEqual(getArchiveYears(courses), ["2026", "2025", "10", "2", "特別2", "特別10"]);
  assert.deepEqual(getArchiveYears([{ year: 0 }, { year: " 2026 " }, { year: "2026" }]), ["2026", "0"]);
  assert.deepEqual(getArchiveYears([]), []);
});

test("archive date sorting uses start dates before fallback years", () => {
  const courses = [
    { id: "start-date", year: "2028", startDate: "2025-12-31" },
    { id: "year-2027", year: "2027", createdAt: "2020-01-01" },
    { id: "year-2026", year: "2026", startDate: "" },
    { id: "summer-2026", year: "2026", startDate: "2026-07-01" },
  ];
  assert.deepEqual(ids(selectHomeCourses(courses).archives), ["year-2027", "summer-2026", "year-2026", "start-date"]);
  assert.deepEqual(ids(selectHomeCourses(courses, { sort: "old" }).archives), ["start-date", "year-2026", "summer-2026", "year-2027"]);
});

test("archive date ties use creation time and stable IDs independently of incoming order", () => {
  const courses = [
    { id: "b", year: "2026", createdAt: "2026-02-01" },
    { id: "c", year: "2026", createdAt: "2026-01-01" },
    { id: "a", year: "2026", createdAt: "2026-02-01" },
  ];
  for (const input of [courses, [...courses].reverse()]) {
    assert.deepEqual(ids(selectHomeCourses(input, { sort: "new" }).archives), ["a", "b", "c"]);
    assert.deepEqual(ids(selectHomeCourses(input, { sort: "old" }).archives), ["c", "a", "b"]);
  }
});

test("archive name sorting uses Japanese natural numeric order and stable ID ties", () => {
  const courses = [
    { id: "ten", title: "第10回", year: "2026" },
    { id: "b", title: "第2回", year: "2025" },
    { id: "first", title: "第1回", year: "2024" },
    { id: "a", title: "第2回", year: "2023" },
  ];
  assert.deepEqual(ids(selectHomeCourses(courses, { sort: "name" }).archives), ["first", "a", "b", "ten"]);
});

test("selection never mutates records or input order and preserves zero counts and supplied visibility", () => {
  const event = Object.freeze({ id: "event", homeSection: "event", year: "2026", title: "Event", lectureCount: 0, materialCount: 0 });
  const older = Object.freeze({ id: "older", year: "2024", title: "Old", lectureCount: 0, materialCount: 0, visibility: "private" });
  const newer = Object.freeze({ id: "newer", year: "2025", title: "New" });
  const courses = Object.freeze([event, older, newer]);
  const original = JSON.stringify(courses);
  const result = selectHomeCourses(courses);
  getArchiveYears(courses);
  assert.equal(JSON.stringify(courses), original);
  assert.deepEqual(ids(courses), ["event", "older", "newer"]);
  assert.deepEqual(ids(result.archives), ["newer", "older"]);
  assert.equal(result.events[0], event);
  assert.equal(result.archives[1], older);
  assert.equal(result.archives[1].lectureCount, 0);
  assert.equal(result.archives[1].materialCount, 0);
  assert.equal(result.archives[1].visibility, "private");
  assert.deepEqual(selectHomeCourses([]), { events: [], archives: [] });
});
