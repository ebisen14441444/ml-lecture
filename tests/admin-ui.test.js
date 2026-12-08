import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { listLecturesWithMaterials } from "../functions/api/shared.js";
import { formatLectureTitle } from "../assets/public-ui.js";

const source = readFileSync(new URL("../register-6f2a9c/register.js", import.meta.url), "utf8")
  .replace(/^import \{ formatLectureTitle \} from "\.\.\/assets\/public-ui\.js(?:\?[^\"]*)?";\n/, "");

class Element {
  constructor(tag = "div") {
    this.tagName = tag;
    this.value = "";
    this.dataset = {};
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.disabled = false;
  }
  get options() { return this.children; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; if (this.tagName === "select") this.value = ""; }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  reset() { for (const field of Object.values(this.elements)) field.value = field.defaultValue || ""; }
  scrollIntoView() {}
  click() { this.clicked = true; }
  remove() {}
}

function setup(fetch, storedToken = "", now = "2026-10-23T00:00:00.000Z") {
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, new Element());
    return nodes.get(id);
  };
  for (const [id, fields] of Object.entries({
    "course-form": "id year visibility homeSection startDate lectureNumberFormat title description",
    "lecture-form": "id year courseId lectureDate lectureNo title note",
    "material-form": "id targetType courseId lectureId title sourceType visibility file url note",
    "admin-auth-form": "adminToken",
  })) {
    get(id).elements = Object.fromEntries(fields.split(" ").map((name) => [name, new Element("input")]));
  }
  const courseForm = get("course-form");
  const lectureForm = get("lecture-form");
  const materialForm = get("material-form");
  courseForm.elements.lectureNumberFormat.value = courseForm.elements.lectureNumberFormat.defaultValue = "";
  courseForm.elements.homeSection.tagName = "select";
  courseForm.elements.homeSection.value = courseForm.elements.homeSection.defaultValue = "archive";
  for (const [id, name, form, initial] of [
    ["course-select", "courseId", lectureForm, ""],
    ["material-course-select", "courseId", materialForm, ""],
    ["lecture-select", "lectureId", materialForm, ""],
    ["target-type-select", "targetType", materialForm, "lecture"],
  ]) {
    const field = get(id);
    field.tagName = "select";
    field.value = field.defaultValue = initial;
    form.elements[name] = field;
  }
  materialForm.elements.sourceType.tagName = "select";
  materialForm.elements.sourceType.value = materialForm.elements.sourceType.defaultValue = "file";
  materialForm.elements.sourceType.append(...["file", "url"].map((value) => Object.assign(new Element("option"), { value })));
  const body = new Element("body");
  const objectUrls = [];
  const navigations = [];
  const windowEvents = {};
  const confirmations = [];
  let confirmResult = true;
  const storage = new Map(storedToken ? [["mlLectureAdminToken", storedToken]] : []);
  class TestURL extends URL {
    static createObjectURL(blob) { objectUrls.push(blob); return "blob:test"; }
    static revokeObjectURL() {}
  }
  class TestDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Date(now).getTime(); }
  }
  const document = {
    querySelector: (selector) => get(selector.slice(1)), createElement: (tag) => new Element(tag), body,
  };
  const context = vm.createContext({
    document,
    formatLectureTitle,
    sessionStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    FormData: class {
      constructor(form) { this.form = form; }
      entries() { return Object.entries(this.form.elements).filter(([, field]) => !field.disabled).map(([key, field]) => [key, field.value])[Symbol.iterator](); }
    },
    fetch, URL: TestURL, Date: TestDate, setTimeout: (callback) => callback(),
    confirm: (message) => { confirmations.push(message); return confirmResult; },
    window: { location: { origin: "https://ml-lecture.com", assign: (url) => navigations.push(url) }, addEventListener: (type, callback) => { windowEvents[type] = callback; } },
  });
  vm.runInContext(source, context);
  return { get, context, courseForm, lectureForm, materialForm, body, objectUrls, navigations, windowEvents, document, storage,
    confirmations, setConfirmResult: (value) => { confirmResult = value; } };
}

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const course = { id: "course-new", year: "2026", title: "New course", visibility: "public" };
const submit = (form) => form.listeners.submit({ preventDefault() {} });
const descendants = (element) => [element, ...element.children.flatMap(descendants)];

test("admin forms use event terminology and make numbering optional without redundant explanations", () => {
  const html = readFileSync(new URL("../register-6f2a9c/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /name="totalLectures"/);
  assert.doesNotMatch(html, /name="endDate"|name="href"|name="materialType"/);
  assert.match(html, /name="sourceType"/);
  assert.match(html, /id="material-course-select"/);
  assert.doesNotMatch(html, /講習会/);
  assert.match(html, /イベント登録/);
  assert.match(html, /イベント名/);
  assert.match(html, /<title>資料登録 \| ML Archive in traP<\/title>/);
  assert.match(html, /aria-label="ML Archive in traP ホーム"/);
  assert.match(html, /name="homeSection"/);
  assert.match(html, /<option value="event">Event<\/option>/);
  assert.match(html, /<option value="archive" selected>Archive<\/option>/);
  assert.match(html, /イベントを選択/);
  assert.match(html, /name="lectureNumberFormat"[^>]*value=""/);
  assert.doesNotMatch(html.match(/<input name="lectureNumberFormat"[^>]*>/)[0], /required/);
  assert.doesNotMatch(html.match(/<input name="lectureNo"[^>]*>/)[0], /required/);
  assert.match(html, /placeholder="例: 第\{n\}回、epoch\{n\}"/);
  assert.match(html, /<span>並び順<\/span>/);
  assert.doesNotMatch(html, /name="displayLabel"|個別の表示名/);
  assert.doesNotMatch(html, /lecture-number-format-help|lecture-display-label-help/);
  assert.match(html, /<script type="module" src="\.\/register\.js/);
});

test("new courses default to the current JST year and editing preserves the stored year", () => {
  const beforeNewYear = setup(async () => json({}), "", "2026-12-31T14:59:59.000Z");
  assert.equal(beforeNewYear.courseForm.elements.year.value, "2026");
  const ui = setup(async () => json({}), "", "2026-12-31T15:00:00.000Z");
  assert.equal(ui.courseForm.elements.year.value, "2027");
  vm.runInContext('editCourse({ id: "old-course", year: "2024", startDate: "2024-06-01", endDate: "2024-07-01", href: "/years/2024/" })', ui.context);
  assert.equal(ui.courseForm.elements.year.value, "2024");
  assert.equal(ui.courseForm.elements.startDate.value, "2024-06-01");
  assert.equal(vm.runInContext('formatCoursePeriod({ startDate: "2024-06-01", endDate: "2024-07-01" })', ui.context), "2024-06-01");
  vm.runInContext("resetCourseForm()", ui.context);
  assert.equal(ui.courseForm.elements.year.value, "2027");
});

test("event home section defaults and resets to Archive while editing restores its saved section", () => {
  const ui = setup(async () => json({}));
  assert.equal(ui.courseForm.elements.homeSection.value, "archive");
  vm.runInContext('editCourse({ id: "existing", title: "Original event title", homeSection: "event" })', ui.context);
  assert.equal(ui.courseForm.elements.homeSection.value, "event");
  assert.equal(ui.courseForm.elements.title.value, "Original event title");
  vm.runInContext("resetCourseForm()", ui.context);
  assert.equal(ui.courseForm.elements.homeSection.value, "archive");
  vm.runInContext('editCourse({ id: "existing", title: "Original event title" })', ui.context);
  assert.equal(ui.courseForm.elements.homeSection.value, "archive");
});

test("event creation and editing preserve the chosen home section in the request and registered card", async (t) => {
  for (const method of ["POST", "PUT"]) {
    for (const homeSection of ["event", "archive"]) {
      await t.test(`${method} ${homeSection}`, async () => {
        let payload;
        let savedCourse = { ...course, homeSection: "archive" };
        const ui = setup(async (url, options = {}) => {
          if (options.method) {
            assert.equal(options.method, method);
            payload = JSON.parse(options.body);
            savedCourse = { ...savedCourse, title: payload.title, homeSection: payload.homeSection };
            return json({ course: savedCourse });
          }
          return json(url === "/api/courses" ? { courses: [savedCourse] } : { lectures: [], supplementalMaterials: [] });
        });
        if (method === "PUT") {
          ui.context.fixtureCourse = savedCourse;
          vm.runInContext("editCourse(fixtureCourse)", ui.context);
        }
        ui.courseForm.elements.homeSection.value = homeSection;
        ui.courseForm.elements.title.value = "Unchanged event title";
        await submit(ui.courseForm);
        assert.equal(payload.homeSection, homeSection);
        assert.equal(payload.title, "Unchanged event title");
        assert.equal(vm.runInContext("courses[0].homeSection", ui.context), homeSection);
        assert.equal(ui.courseForm.elements.homeSection.value, "archive");
        assert.ok(descendants(ui.get("registered-courses")).some((node) => node.className === "pill" && node.textContent === (homeSection === "event" ? "Event" : "Archive")));
      });
    }
  }
});

test("event deletion is available only while editing and leaves existing event titles untouched", () => {
  const ui = setup(async () => json({}));
  assert.equal(ui.get("course-delete-button").hidden, true);
  assert.equal(ui.get("course-form-title").textContent, "イベント登録");
  vm.runInContext('editCourse({ id: "existing", title: "2024機械学習講習会", lectureNumberFormat: "" })', ui.context);
  assert.equal(ui.get("course-delete-button").hidden, false);
  assert.equal(ui.get("course-form-title").textContent, "イベント編集");
  assert.equal(ui.get("course-submit-button").textContent, "イベントを更新");
  assert.equal(ui.courseForm.elements.title.value, "2024機械学習講習会");
  assert.equal(ui.courseForm.elements.lectureNumberFormat.value, "");
  vm.runInContext("resetCourseForm()", ui.context);
  assert.equal(ui.get("course-delete-button").hidden, true);
  assert.equal(ui.get("course-submit-button").textContent, "イベントを作成");
});

test("event deletion serializes writes, updates lists and clears affected lecture and material editors", async () => {
  const otherCourse = { ...course, id: "other-course", title: "Other event" };
  const removedMaterial = { id: "removed-file", lectureId: "removed-lecture", title: "Removed file", materialType: "pdf", fileName: "slides.pdf" };
  const removedLecture = { id: "removed-lecture", courseId: course.id, year: "2026", lectureNo: 1, title: "Removed lecture", materials: [removedMaterial] };
  const remainingLecture = { id: "remaining-lecture", courseId: otherCourse.id, year: "2026", lectureNo: 1, materials: [] };
  const supplement = { id: "supplement", title: "Supplement", materialType: "url", externalUrl: "https://example.com" };
  const writes = [];
  let resolveDelete;
  const ui = setup(async (url, options = {}) => {
    if (options.method) {
      writes.push({ url, method: options.method, payload: JSON.parse(options.body) });
      return new Promise((resolve) => { resolveDelete = resolve; });
    }
    return json(url === "/api/courses" ? { courses: [course, otherCourse] }
      : { lectures: [removedLecture, remainingLecture], supplementalMaterials: [supplement] });
  });
  await vm.runInContext("loadData()", ui.context);
  ui.context.fixtureCourse = course;
  ui.context.fixtureLecture = removedLecture;
  ui.context.fixtureMaterial = removedMaterial;
  vm.runInContext('editCourse(fixtureCourse); editLecture(fixtureLecture); editMaterial(fixtureMaterial, "lecture")', ui.context);
  // Unsaved reassignment does not keep an editor whose underlying record is deleted.
  ui.get("course-select").value = otherCourse.id;
  ui.get("material-course-select").value = otherCourse.id;
  ui.get("material-course-select").listeners.change();
  ui.get("lecture-select").value = remainingLecture.id;
  const pending = ui.get("course-delete-button").listeners.click();
  assert.equal(ui.get("admin-panel").inert, true);
  assert.match(ui.confirmations[0], /イベントとその講義・資料を削除/);
  assert.match(ui.confirmations[0], /New course/);
  await ui.get("course-delete-button").listeners.click();
  await submit(ui.lectureForm);
  assert.deepEqual(writes, [{ url: "/api/courses", method: "DELETE", payload: { id: course.id } }]);
  assert.equal(ui.confirmations.length, 1);
  resolveDelete(json({ deletedId: course.id, courses: [otherCourse], lectures: [remainingLecture], supplementalMaterials: [supplement] }));
  await pending;
  assert.equal(ui.get("admin-panel").inert, false);
  assert.equal(ui.courseForm.elements.id.value, "");
  assert.equal(ui.get("course-delete-button").hidden, true);
  assert.equal(ui.lectureForm.elements.id.value, "");
  assert.equal(ui.lectureForm.elements.title.value, "");
  assert.equal(ui.get("course-select").value, "");
  assert.equal(ui.materialForm.elements.id.value, "");
  assert.equal(ui.materialForm.elements.title.value, "");
  assert.equal(ui.get("material-course-select").value, "");
  assert.equal(ui.get("lecture-select").value, "");
  assert.deepEqual(ui.get("course-select").options.map((option) => option.value), ["", otherCourse.id]);
  assert.deepEqual(ui.get("material-course-select").options.map((option) => option.value), ["", otherCourse.id]);
  assert.equal(vm.runInContext("lectures[0].id", ui.context), remainingLecture.id);
  assert.equal(vm.runInContext("supplementalMaterials[0].id", ui.context), supplement.id);
  assert.equal(ui.get("course-message").textContent, "イベントを削除しました。");
  assert.equal(ui.get("course-message").dataset.tone, "success");
});

test("deleting an event preserves drafts and selections belonging to another event", async () => {
  const otherCourse = { ...course, id: "other-course", title: "Other event" };
  const retainedMaterial = { id: "kept-file", lectureId: "kept-lecture", title: "Original file", materialType: "pdf" };
  const retainedLecture = { id: "kept-lecture", courseId: otherCourse.id, year: "2026", lectureNo: 3, title: "Original lecture", materials: [retainedMaterial] };
  const ui = setup(async (url, options = {}) => options.method
    ? json({ deletedId: course.id, courses: [otherCourse], lectures: [retainedLecture], supplementalMaterials: [] })
    : json(url === "/api/courses" ? { courses: [course, otherCourse] } : { lectures: [retainedLecture], supplementalMaterials: [] }));
  await vm.runInContext("loadData()", ui.context);
  ui.context.fixtureCourse = course;
  ui.context.fixtureLecture = retainedLecture;
  ui.context.fixtureMaterial = retainedMaterial;
  vm.runInContext('editCourse(fixtureCourse); editLecture(fixtureLecture); editMaterial(fixtureMaterial, "lecture")', ui.context);
  ui.lectureForm.elements.title.value = "Unsaved lecture title";
  ui.lectureForm.elements.lectureNo.value = "8";
  ui.materialForm.elements.title.value = "Unsaved material title";
  ui.materialForm.elements.note.value = "Unsaved note";
  await ui.get("course-delete-button").listeners.click();
  assert.equal(ui.lectureForm.elements.id.value, retainedLecture.id);
  assert.equal(ui.lectureForm.elements.title.value, "Unsaved lecture title");
  assert.equal(ui.lectureForm.elements.lectureNo.value, "8");
  assert.equal(ui.get("course-select").value, otherCourse.id);
  assert.equal(ui.materialForm.elements.id.value, retainedMaterial.id);
  assert.equal(ui.materialForm.elements.title.value, "Unsaved material title");
  assert.equal(ui.materialForm.elements.note.value, "Unsaved note");
  assert.equal(ui.get("material-course-select").value, otherCourse.id);
  assert.equal(ui.get("lecture-select").value, retainedLecture.id);
  assert.equal(ui.materialForm.elements.sourceType.disabled, true);
});

test("event deletion cancellation sends nothing and failed deletion preserves editing inputs", async () => {
  let writes = 0;
  const ui = setup(async (url, options = {}) => {
    if (options.method) { writes++; return json({ error: "イベントを削除できませんでした。" }, 500); }
    return json(url === "/api/courses" ? { courses: [course] } : { lectures: [], supplementalMaterials: [] });
  });
  await vm.runInContext("loadData()", ui.context);
  ui.context.fixtureCourse = { ...course, lectureNumberFormat: "epoch{n}" };
  vm.runInContext("editCourse(fixtureCourse)", ui.context);
  ui.courseForm.elements.description.value = "Unsaved description";
  ui.setConfirmResult(false);
  await ui.get("course-delete-button").listeners.click();
  assert.equal(writes, 0);
  assert.equal(ui.courseForm.elements.id.value, course.id);
  assert.equal(ui.courseForm.elements.description.value, "Unsaved description");
  ui.setConfirmResult(true);
  await ui.get("course-delete-button").listeners.click();
  assert.equal(writes, 1);
  assert.equal(ui.get("admin-panel").inert, false);
  assert.equal(ui.courseForm.elements.id.value, course.id);
  assert.equal(ui.courseForm.elements.title.value, course.title);
  assert.equal(ui.courseForm.elements.lectureNumberFormat.value, "epoch{n}");
  assert.equal(ui.courseForm.elements.description.value, "Unsaved description");
  assert.equal(vm.runInContext("courses[0].id", ui.context), course.id);
  assert.equal(ui.get("course-delete-button").hidden, false);
  assert.equal(ui.get("course-message").dataset.tone, "error");
});

test("pending file cleanup remains a successful event deletion with a short warning", async () => {
  const ui = setup(async () => json({ deletedId: course.id, courses: [], lectures: [], supplementalMaterials: [], fileCleanupPending: true }));
  ui.context.fixtureCourse = course;
  vm.runInContext("editCourse(fixtureCourse)", ui.context);
  await ui.get("course-delete-button").listeners.click();
  assert.match(ui.get("course-message").textContent, /イベントを削除しました。.*保留中/);
  assert.doesNotMatch(ui.get("course-message").textContent, /失敗|できません/);
  assert.equal(ui.get("course-message").dataset.tone, "success");
  assert.equal(ui.courseForm.elements.id.value, "");
  assert.equal(ui.get("course-delete-button").hidden, true);
});

test("event deletion without refreshed lists keeps unrelated events, lectures and supplements locally", async () => {
  const otherCourse = { ...course, id: "other-course", title: "Other event" };
  const removedMaterial = { id: "removed-file", lectureId: "removed-lecture", title: "Removed file", materialType: "pdf" };
  const removedLecture = { id: "removed-lecture", courseId: course.id, year: "2026", lectureNo: 1, materials: [removedMaterial] };
  const remainingLecture = { id: "kept-lecture", courseId: otherCourse.id, year: "2026", lectureNo: 1, title: "Kept lecture", materials: [] };
  const supplement = { id: "supplement", title: "Kept supplement", materialType: "pdf" };
  const ui = setup(async (url, options = {}) => options.method
    ? json({ deletedId: course.id, refreshRequired: true, fileCleanupPending: true })
    : json(url === "/api/courses" ? { courses: [course, otherCourse] }
      : { lectures: [removedLecture, remainingLecture], supplementalMaterials: [supplement] }));
  await vm.runInContext("loadData()", ui.context);
  ui.context.fixtureCourse = course;
  ui.context.fixtureLecture = remainingLecture;
  ui.context.fixtureMaterial = removedMaterial;
  vm.runInContext('editCourse(fixtureCourse); editLecture(fixtureLecture); editMaterial(fixtureMaterial, "lecture")', ui.context);
  ui.lectureForm.elements.title.value = "Unsaved other event lecture";
  await ui.get("course-delete-button").listeners.click();
  assert.equal(vm.runInContext("courses.length", ui.context), 1);
  assert.equal(vm.runInContext("courses[0].id", ui.context), otherCourse.id);
  assert.equal(vm.runInContext("lectures.length", ui.context), 1);
  assert.equal(vm.runInContext("lectures[0].id", ui.context), remainingLecture.id);
  assert.equal(vm.runInContext("supplementalMaterials[0].id", ui.context), supplement.id);
  assert.equal(ui.courseForm.elements.id.value, "");
  assert.equal(ui.materialForm.elements.id.value, "");
  assert.equal(ui.lectureForm.elements.id.value, remainingLecture.id);
  assert.equal(ui.lectureForm.elements.title.value, "Unsaved other event lecture");
  assert.equal(ui.get("course-select").value, otherCourse.id);
  assert.deepEqual(ui.get("material-course-select").options.map((option) => option.value), ["", otherCourse.id]);
  assert.match(ui.get("course-message").textContent, /イベントを削除しました。/);
  assert.match(ui.get("course-message").textContent, /保留中/);
  assert.match(ui.get("course-message").textContent, /一覧.*再読み込み/);
  assert.equal(ui.get("course-message").dataset.tone, "success");
});

test("a deletion response after leaving the page cannot restore local fallback data or editor state", async () => {
  let resolveDelete;
  const ui = setup(async (url, options = {}) => options.method
    ? new Promise((resolve) => { resolveDelete = resolve; })
    : json(url === "/api/courses" ? { courses: [course] } : { lectures: [], supplementalMaterials: [] }));
  await vm.runInContext("loadData()", ui.context);
  ui.context.fixtureCourse = course;
  vm.runInContext("editCourse(fixtureCourse)", ui.context);
  const pending = ui.get("course-delete-button").listeners.click();
  ui.windowEvents.pagehide();
  resolveDelete(json({ deletedId: course.id, refreshRequired: true }));
  await pending;
  assert.equal(vm.runInContext("courses.length", ui.context), 0);
  assert.equal(vm.runInContext("lectures.length", ui.context), 0);
  assert.equal(vm.runInContext("supplementalMaterials.length", ui.context), 0);
  assert.equal(ui.get("admin-panel").hidden, true);
  assert.equal(ui.get("admin-panel").inert, false);
  assert.equal(ui.get("course-message").textContent, "");
  assert.equal(ui.courseForm.elements.id.value, "");
});

test("empty event numbering is saved unchanged for both creation and editing", async (t) => {
  for (const method of ["POST", "PUT"]) {
    await t.test(method, async () => {
      let payload;
      const ui = setup(async (url, options = {}) => {
        if (options.method) {
          assert.equal(options.method, method);
          payload = JSON.parse(options.body);
          return json({ course: { ...course, lectureNumberFormat: payload.lectureNumberFormat } });
        }
        return json(url === "/api/courses" ? { courses: [{ ...course, lectureNumberFormat: "" }] } : { lectures: [], supplementalMaterials: [] });
      });
      if (method === "PUT") vm.runInContext('editCourse({ id: "course-new", title: "Existing", lectureNumberFormat: "" })', ui.context);
      ui.courseForm.elements.title.value = "Event without numbering";
      await submit(ui.courseForm);
      assert.equal(payload.lectureNumberFormat, "");
      assert.equal(ui.courseForm.elements.lectureNumberFormat.value, "");
    });
  }
});

test("a cleared lecture order is submitted for automatic numbering and the next suggestion uses the assigned order", async () => {
  const event = { ...course, lectureNumberFormat: "" };
  const firstLecture = { id: "first", courseId: course.id, year: "2026", lectureNo: 1, title: "Introduction", materials: [] };
  const assignedLecture = { id: "second", courseId: course.id, year: "2026", lectureNo: 2, title: "Hands-on", materials: [] };
  let payload;
  let saved = false;
  const ui = setup(async (url, options = {}) => {
    if (options.method) {
      payload = JSON.parse(options.body);
      saved = true;
      return json({ lecture: assignedLecture }, 201);
    }
    return json(url === "/api/courses" ? { courses: [event] }
      : { lectures: saved ? [firstLecture, assignedLecture] : [firstLecture], supplementalMaterials: [] });
  });
  await vm.runInContext("loadData()", ui.context);
  ui.get("course-select").value = course.id;
  ui.get("course-select").listeners.change();
  assert.equal(ui.lectureForm.elements.lectureNo.value, "2");
  ui.lectureForm.elements.lectureNo.value = "";
  ui.lectureForm.elements.title.value = assignedLecture.title;
  await submit(ui.lectureForm);
  assert.equal(payload.lectureNo, "");
  assert.equal(ui.lectureForm.elements.lectureNo.value, "3");
  assert.equal(ui.get("course-select").value, course.id);
  assert.equal(ui.get("lecture-select").options.find((option) => option.value === assignedLecture.id).textContent, assignedLecture.title);
});

test("material course selection filters lectures, clears a different course selection and restores editing targets", async () => {
  const secondCourse = { ...course, id: "second-course" };
  const lectureRows = [
    { id: "first-lecture", courseId: course.id, year: "2026", lectureNo: 1, materials: [] },
    { id: "archive", courseId: course.id, year: "2026", lectureNo: 0, materials: [] },
    { id: "second-lecture", courseId: secondCourse.id, year: "2026", lectureNo: 1, materials: [] },
  ];
  const ui = setup(async (url) => json(url === "/api/courses"
    ? { courses: [course, secondCourse] }
    : { lectures: lectureRows, supplementalMaterials: [] }));
  await vm.runInContext("loadData()", ui.context);
  const courseSelect = ui.get("material-course-select");
  const lectureSelect = ui.get("lecture-select");
  assert.equal(lectureSelect.disabled, true);
  assert.deepEqual(lectureSelect.options.map((option) => option.value), [""]);
  courseSelect.value = course.id;
  courseSelect.listeners.change();
  assert.equal(lectureSelect.disabled, false);
  assert.deepEqual(lectureSelect.options.map((option) => option.value), ["", "first-lecture", "archive"]);
  lectureSelect.value = "first-lecture";
  courseSelect.value = secondCourse.id;
  courseSelect.listeners.change();
  assert.equal(lectureSelect.value, "");
  assert.deepEqual(lectureSelect.options.map((option) => option.value), ["", "second-lecture"]);
  vm.runInContext('editMaterial({ id: "file-1", lectureId: "first-lecture", materialType: "pdf" }, "lecture")', ui.context);
  assert.equal(courseSelect.value, course.id);
  assert.equal(lectureSelect.value, "first-lecture");

  ui.get("target-type-select").value = "supplement";
  ui.get("target-type-select").listeners.change();
  for (const [select, fieldId] of [[courseSelect, "material-course-field"], [lectureSelect, "material-lecture-field"]]) {
    assert.equal(select.disabled, true);
    assert.equal(select.required, false);
    assert.equal(ui.get(fieldId).hidden, true);
  }
  const payload = vm.runInContext("Object.fromEntries(new FormData(materialForm).entries())", ui.context);
  assert.equal(Object.hasOwn(payload, "courseId"), false);
  assert.equal(Object.hasOwn(payload, "lectureId"), false);
});

test("file and URL registration send their source without a manual material type", async (t) => {
  for (const sourceType of ["file", "url"]) {
    await t.test(sourceType, async () => {
      let payload;
      const ui = setup(async (url, options = {}) => {
        if (options.method) payload = Object.fromEntries(options.body.entries());
        return json(url === "/api/courses" ? { courses: [] } : { lectures: [], supplementalMaterials: [] });
      });
      ui.get("target-type-select").value = "supplement";
      ui.get("target-type-select").listeners.change();
      ui.materialForm.elements.sourceType.value = sourceType;
      ui.materialForm.elements.sourceType.listeners.change();
      ui.materialForm.elements.title.value = "Sample material";
      ui.materialForm.elements.file.value = "slides.pptx";
      ui.materialForm.elements.url.value = "https://example.com/slides";
      await submit(ui.materialForm);
      assert.equal(payload.sourceType, sourceType);
      assert.equal(Object.hasOwn(payload, "materialType"), false);
      assert.equal(Object.hasOwn(payload, "courseId"), false);
      assert.equal(Object.hasOwn(payload, "lectureId"), false);
      assert.equal(Object.hasOwn(payload, "file"), sourceType === "file");
      assert.equal(Object.hasOwn(payload, "url"), sourceType === "url");
    });
  }
});

test("course numbering consistently overrides legacy individual labels in cards and material choices", async () => {
  const customCourse = { ...course, title: "Epoch course", lectureNumberFormat: "epoch{n}", totalLectures: 99, lectureCount: 99 };
  const legacyCourse = { ...course, id: "legacy", title: "Legacy" };
  const lectureRows = [
    { id: "epoch", courseId: course.id, year: "2026", lectureNo: 1, title: "Basics", materials: [] },
    { id: "override", courseId: course.id, year: "2026", lectureNo: 2, displayLabel: "特別講義", title: "Notes", materials: [] },
    { id: "archive", courseId: course.id, year: "2026", lectureNo: 0, materials: [] },
    { id: "legacy-lecture", courseId: "legacy", year: "2026", lectureNo: 3, title: "Intro", materials: [] },
  ];
  const ui = setup(async (url) => json(url === "/api/courses"
    ? { courses: [customCourse, legacyCourse] }
    : { lectures: lectureRows, supplementalMaterials: [] }));
  await vm.runInContext("loadData()", ui.context);
  const lectureTitles = () => descendants(ui.get("registered-lectures")).filter((node) => node.tagName === "h3").map((node) => node.textContent);
  const titles = lectureTitles();
  assert.ok(titles.includes("epoch1 Basics"));
  assert.ok(titles.includes("epoch2 Notes"));
  assert.ok(titles.every((title) => !title.includes("特別講義")));
  assert.ok(!titles.includes("第3回 Intro"));
  vm.runInContext('selectView("legacy")', ui.context);
  assert.deepEqual(lectureTitles(), ["第3回 Intro"]);
  ui.get("material-course-select").value = course.id;
  ui.get("material-course-select").listeners.change();
  const choices = ui.get("lecture-select").options.map((node) => node.textContent);
  assert.ok(choices.includes("epoch1 Basics"));
  assert.ok(choices.includes("epoch2 Notes"));
  assert.ok(choices.every((choice) => !choice.includes("特別講義")));
  assert.ok(choices.includes("アーカイブ資料"));
  assert.ok(!choices.includes("第3回 Intro"));
  ui.get("material-course-select").value = legacyCourse.id;
  ui.get("material-course-select").listeners.change();
  assert.ok(ui.get("lecture-select").options.some((node) => node.textContent === "第3回 Intro"));
  const courseMetadata = descendants(ui.get("registered-courses")).map((node) => node.textContent || "").join("\n");
  assert.match(courseMetadata, /講義 2件/);
  assert.doesNotMatch(courseMetadata, /99/);
});

test("course format editing saves the format without a manual total and reset restores the default", async () => {
  const savedCourse = { ...course, lectureNumberFormat: "epoch{n}" };
  const writes = [];
  const ui = setup(async (url, options = {}) => {
    if (options.method) {
      const payload = JSON.parse(options.body);
      writes.push({ url, method: options.method, payload });
      savedCourse.lectureNumberFormat = payload.lectureNumberFormat;
      return json({ course: savedCourse });
    }
    return json(url === "/api/courses" ? { courses: [savedCourse] } : { lectures: [], supplementalMaterials: [] });
  });
  await vm.runInContext("loadData()", ui.context);
  ui.context.fixtureCourse = savedCourse;
  vm.runInContext("editCourse(fixtureCourse)", ui.context);
  assert.equal(ui.courseForm.elements.lectureNumberFormat.value, "epoch{n}");
  ui.courseForm.elements.lectureNumberFormat.value = "layer{n}";
  await submit(ui.courseForm);
  assert.equal(writes[0].method, "PUT");
  assert.equal(writes[0].payload.lectureNumberFormat, "layer{n}");
  assert.equal(Object.hasOwn(writes[0].payload, "totalLectures"), false);
  assert.equal(Object.hasOwn(writes[0].payload, "endDate"), false);
  assert.equal(Object.hasOwn(writes[0].payload, "href"), false);
  assert.equal(ui.courseForm.elements.lectureNumberFormat.value, "");
  assert.equal(ui.get("course-select").value, course.id);
  assert.equal(ui.lectureForm.elements.lectureNo.value, "1");
  vm.runInContext('editCourse({ id: "old", year: "2024" })', ui.context);
  assert.equal(ui.courseForm.elements.lectureNumberFormat.value, "");
});

test("lecture creation retains its course, suggests the next order and counts saved lectures after a refresh failure", async () => {
  const lectureRows = [
    { id: "first", courseId: course.id, year: "2026", lectureNo: 1, materials: [] },
    { id: "fifth", courseId: course.id, year: "2026", lectureNo: 5, materials: [] },
    { id: "archive", courseId: course.id, year: "2026", lectureNo: 0, materials: [] },
  ];
  const writes = [];
  let saved = false;
  const ui = setup(async (url, options = {}) => {
    if (options.method) {
      const payload = JSON.parse(options.body);
      writes.push({ url, method: options.method, payload });
      saved = true;
      return json({ lecture: { ...payload, id: "sixth", lectureNo: Number(payload.lectureNo), materials: [] } }, 201);
    }
    if (saved) return new Response("Unavailable", { status: 503 });
    return json(url === "/api/courses" ? { courses: [course] } : { lectures: lectureRows, supplementalMaterials: [] });
  });
  await vm.runInContext("loadData()", ui.context);
  ui.get("course-select").value = course.id;
  ui.get("course-select").listeners.change();
  assert.equal(ui.lectureForm.elements.lectureNo.value, "6");
  ui.lectureForm.elements.title.value = "Extra";
  await submit(ui.lectureForm);
  assert.equal(writes[0].url, "/api/lectures");
  assert.equal(writes[0].payload.lectureNo, "6");
  assert.equal(Object.hasOwn(writes[0].payload, "displayLabel"), false);
  assert.equal(ui.get("course-select").value, course.id);
  assert.equal(ui.lectureForm.elements.lectureNo.value, "7");
  assert.equal(ui.lectureForm.elements.title.value, "");
  const labels = descendants(ui.get("registered-courses")).map((node) => node.textContent || "").join("\n");
  assert.match(labels, /講義 3件/);
  assert.match(ui.get("lecture-message").textContent, /講義を作成しました.*一覧の再取得に失敗/);
});

test("lecture edits and failed saves preserve order while a new lecture starts with its course next order", async () => {
  const secondCourse = { ...course, id: "second-course" };
  const existing = { id: "existing", courseId: course.id, year: "2026", lectureNo: 2, displayLabel: "個別名", materials: [] };
  const ui = setup(async (url, options = {}) => options.method
    ? json({ error: "保存失敗" }, 400)
    : json(url === "/api/courses" ? { courses: [course, secondCourse] } : { lectures: [existing], supplementalMaterials: [] }));
  await vm.runInContext("loadData()", ui.context);
  ui.context.fixtureLecture = existing;
  vm.runInContext("editLecture(fixtureLecture)", ui.context);
  assert.equal(Object.hasOwn(ui.lectureForm.elements, "displayLabel"), false);
  ui.lectureForm.elements.lectureNo.value = "9";
  ui.get("course-select").value = secondCourse.id;
  ui.get("course-select").listeners.change();
  assert.equal(ui.lectureForm.elements.lectureNo.value, "9");
  await submit(ui.lectureForm);
  assert.equal(ui.lectureForm.elements.id.value, existing.id);
  assert.equal(ui.lectureForm.elements.lectureNo.value, "9");
  vm.runInContext("resetLectureForm()", ui.context);
  assert.equal(ui.get("course-select").value, secondCourse.id);
  assert.equal(ui.lectureForm.elements.lectureNo.value, "1");
});

test("admin lecture listing includes course archives with their PDFs and keeps supplements separate", async () => {
  const lectureRows = [
    { id: "normal", course_id: course.id, year: "2026", lecture_no: 1 },
    { id: "archive", course_id: course.id, year: "2026", lecture_no: 0 },
    { id: "unassigned-zero", course_id: null, year: "2026", lecture_no: 0 },
    { id: "invalid-negative", course_id: course.id, year: "2026", lecture_no: -1 },
    { id: "supplement-materials", course_id: course.id, year: "2026", lecture_no: 0 },
  ];
  const materialRows = lectureRows.map((lecture) => ({
    id: `${lecture.id}-pdf`, lecture_id: lecture.id, material_type: "pdf", visibility: "private",
  }));
  const DB = {
    prepare(sql) {
      assert.match(sql, /^SELECT \* FROM (lectures|materials) ORDER BY /);
      return { async all() { return { results: sql.includes("FROM lectures") ? lectureRows : materialRows }; } };
    },
  };
  const result = await listLecturesWithMaterials(DB);
  assert.deepEqual(result.lectures.map((lecture) => lecture.id), ["normal", "archive"]);
  assert.deepEqual(result.lectures[1].materials.map((material) => [material.id, material.visibility]), [["archive-pdf", "private"]]);
  assert.deepEqual(result.supplementalMaterials.map((material) => material.id), ["supplement-materials-pdf"]);
});

test("archive cards offer material registration without editing a lecture numbered zero", async () => {
  const archive = { id: "archive", courseId: course.id, year: "2026", lectureNo: 0, materials: [] };
  const normal = { id: "normal", courseId: course.id, year: "2026", lectureNo: 1, materials: [] };
  const ui = setup(async (url) => json(url === "/api/courses"
    ? { courses: [course] }
    : { lectures: [archive, normal], supplementalMaterials: [] }));
  await vm.runInContext("loadData()", ui.context);
  const nodes = descendants(ui.get("registered-lectures"));
  assert.ok(nodes.some((node) => node.textContent === "アーカイブ資料"));
  assert.ok(descendants(ui.get("selected-course")).some((node) => node.textContent === "1講義 / アーカイブ資料"));
  assert.ok(nodes.every((node) => !/第0回/.test(node.textContent || "")));
  const cards = nodes.filter((node) => node.className === "lecture-card");
  assert.deepEqual(descendants(cards[0]).filter((node) => node.tagName === "button").map((node) => node.textContent), ["資料を追加"]);
  assert.deepEqual(descendants(cards[1]).filter((node) => node.tagName === "button").map((node) => node.textContent), ["資料を追加", "編集"]);
  vm.runInContext('editMaterial({ id: "old-file", materialType: "pdf" }, "supplement")', ui.context);
  nodes.find((node) => node.textContent === "資料を追加").listeners.click();
  assert.equal(ui.materialForm.elements.id.value, "");
  assert.equal(ui.get("target-type-select").value, "lecture");
  assert.equal(ui.get("material-course-select").value, course.id);
  assert.equal(ui.get("lecture-select").value, archive.id);
  const option = ui.get("lecture-select").options.find((item) => item.value === archive.id);
  assert.equal(option.textContent, "アーカイブ資料");
  assert.equal(ui.get("lecture-select").disabled, false);
  assert.equal(ui.get("material-lecture-field").hidden, false);
  assert.equal(ui.get("material-delete-button").hidden, true);
  assert.equal(ui.lectureForm.elements.id.value, "");
});

test("archive PDF visibility edits and deletion retain the existing material API contract", async () => {
  const material = { id: "archive-pdf", lectureId: "archive", title: "Past PDF", materialType: "pdf", visibility: "private", fileName: "slides.pdf", fileSize: 20 };
  const archive = { id: "archive", courseId: course.id, year: "2026", lectureNo: 0, materials: [material] };
  const writes = [];
  const ui = setup(async (url, options = {}) => {
    if (options.method) {
      const payload = JSON.parse(options.body);
      writes.push({ url, method: options.method, payload });
      if (options.method === "PUT") material.visibility = payload.visibility;
      if (options.method === "DELETE") archive.materials = [];
    }
    return json(url === "/api/courses"
      ? { courses: [course] }
      : { lectures: [archive], supplementalMaterials: [] });
  });
  await vm.runInContext("loadData()", ui.context);
  const edit = () => descendants(ui.get("registered-lectures"))
    .find((node) => node.tagName === "button" && node.textContent === "編集").listeners.click();
  edit();
  assert.equal(ui.get("lecture-select").value, archive.id);
  assert.equal(ui.materialForm.elements.visibility.value, "private");
  assert.equal(ui.get("material-delete-button").hidden, false);
  ui.materialForm.elements.visibility.value = "unlisted";
  await submit(ui.materialForm);
  assert.equal(writes[0].url, "/api/materials");
  assert.equal(writes[0].method, "PUT");
  assert.equal(writes[0].payload.id, material.id);
  assert.equal(writes[0].payload.lectureId, archive.id);
  assert.equal(writes[0].payload.courseId, course.id);
  assert.equal(writes[0].payload.sourceType, "file");
  assert.equal(Object.hasOwn(writes[0].payload, "materialType"), false);
  assert.equal(writes[0].payload.targetType, "lecture");
  assert.equal(writes[0].payload.visibility, "unlisted");

  edit();
  await ui.get("material-delete-button").listeners.click();
  assert.deepEqual(writes[1], { url: "/api/materials", method: "DELETE", payload: { id: material.id } });
  assert.ok(descendants(ui.get("registered-lectures")).some((node) => node.textContent === "資料はまだ登録されていません。"));
  assert.ok(descendants(ui.get("registered-lectures")).some((node) => node.textContent === "資料を追加"));
});

test("admin serializes writes and keeps an existing lecture course selection", async () => {
  let resolveSave;
  let writes = 0;
  const ui = setup((url, options = {}) => {
    if (options.method === "POST") {
      writes++;
      return new Promise((resolve) => { resolveSave = resolve; });
    }
    return Promise.resolve(json(url === "/api/courses"
      ? { courses: [{ ...course, id: "course-existing" }, course] }
      : { lectures: [], supplementalMaterials: [] }));
  });
  vm.runInContext('courses = [{ id: "course-existing", year: "2025", title: "Existing" }]', ui.context);
  ui.get("course-select").value = "course-existing";
  ui.courseForm.elements.title.value = "New course";
  const pending = submit(ui.courseForm);
  assert.equal(ui.get("admin-panel").inert, true);
  await submit(ui.courseForm);
  await submit(ui.lectureForm);
  assert.equal(writes, 1);
  resolveSave(json({ course }, 201));
  await pending;
  assert.equal(ui.get("admin-panel").inert, false);
  assert.equal(ui.get("course-select").value, "course-existing");
});

test("a successful write followed by a failed refresh remains visibly saved", async () => {
  const ui = setup(async (url, options = {}) => options.method
    ? json({ course }, 201)
    : new Response("Unavailable", { status: 503 }));
  await submit(ui.courseForm);
  assert.match(ui.get("course-message").textContent, /イベントを作成しました/);
  assert.match(ui.get("course-message").textContent, /再送信せず/);
  assert.equal(vm.runInContext("courses[0].id", ui.context), course.id);
  assert.equal(ui.get("admin-panel").inert, false);
});

test("failed writes retain form inputs and release the busy state", async () => {
  const ui = setup(async () => new Response("Unavailable", { status: 503 }));
  ui.courseForm.elements.title.value = "Keep this draft";
  await submit(ui.courseForm);
  assert.equal(ui.courseForm.elements.title.value, "Keep this draft");
  assert.match(ui.get("course-message").textContent, /保存できませんでした/);
  assert.equal(ui.get("admin-panel").inert, false);
});

test("material editing locks the source and file replacement while reset restores file and URL registration", () => {
  const ui = setup(async () => json({}));
  vm.runInContext('editMaterial({ id: "file-1", title: "File", materialType: "pdf" }, "supplement")', ui.context);
  const sourceType = ui.materialForm.elements.sourceType;
  assert.equal(sourceType.value, "file");
  assert.equal(sourceType.disabled, true);
  assert.equal(ui.materialForm.elements.file.disabled, true);
  assert.equal(ui.get("material-file-field").hidden, true);
  vm.runInContext("resetMaterialForm()", ui.context);
  assert.equal(sourceType.disabled, false);
  assert.equal(sourceType.value, "file");
  assert.equal(ui.materialForm.elements.file.disabled, false);
  assert.equal(ui.materialForm.elements.file.required, true);
  sourceType.value = "url";
  sourceType.listeners.change();
  assert.equal(ui.materialForm.elements.file.disabled, true);
  assert.equal(ui.materialForm.elements.url.disabled, false);
  assert.equal(ui.materialForm.elements.url.required, true);
  vm.runInContext('editMaterial({ id: "url-1", title: "URL", externalUrl: "https://example.com" }, "supplement")', ui.context);
  assert.equal(sourceType.value, "url");
  assert.equal(sourceType.disabled, true);
  assert.equal(ui.materialForm.elements.url.value, "https://example.com");
});

test("private file download sends admin headers without following redirects", async () => {
  const calls = [];
  const ui = setup(async (url, options) => {
    calls.push({ url, options });
    return new Response("file contents");
  });
  vm.runInContext('adminToken = "test-only-token"', ui.context);
  const list = vm.runInContext('createMaterialList([{ id: "private-file", title: "Private", materialType: "pdf", visibility: "private", fileName: "日本語.pdf", fileSize: 10 }])', ui.context);
  const actions = list.children[0].children[1];
  await actions.children[0].listeners.click();
  assert.equal(calls[0].url, "/api/files/private-file");
  assert.equal(calls[0].options.headers["X-Admin-Token"], "test-only-token");
  assert.equal(calls[0].options.redirect, "error");
  assert.equal(ui.body.children[0].download, "日本語.pdf");
  assert.equal(ui.body.children[0].clicked, true);
  assert.equal(ui.objectUrls.length, 1);
});

test("private parent course URL resolves through the authenticated endpoint before navigation", async () => {
  const calls = [];
  const ui = setup(async (url, options) => {
    calls.push({ url, options });
    return json({ externalUrl: "https://example.com/material" });
  });
  vm.runInContext('adminToken = "test-only-token"; courses = [{ id: "private-course", visibility: "private" }]; lectures = [{ id: "lecture-1", courseId: "private-course" }]', ui.context);
  const list = vm.runInContext('createMaterialList([{ id: "external-1", lectureId: "lecture-1", title: "URL", materialType: "url", visibility: "public", externalUrl: "https://example.com/material", fileSize: 0 }])', ui.context);
  await list.children[0].children[1].children[0].listeners.click();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/files/external-1?resolve=1");
  assert.equal(calls[0].options.headers["X-Admin-Token"], "test-only-token");
  assert.equal(calls[0].options.redirect, "error");
  assert.deepEqual(ui.navigations, ["https://example.com/material"]);
});

test("public external URLs preserve the logged download endpoint", () => {
  const ui = setup(async () => { throw new Error("must not fetch while rendering"); });
  const list = vm.runInContext('createMaterialList([{ id: "external-1", title: "URL", materialType: "url", visibility: "unlisted", externalUrl: "https://example.com/material", downloadUrl: "/api/files/external-1", fileSize: 0 }])', ui.context);
  const link = list.children[0].children[1].children[0];
  assert.equal(link.tagName, "a");
  assert.equal(link.href, "/api/files/external-1");
});

test("material save refreshes course material counts while retaining its selected lecture", async () => {
  const requests = [];
  const lecture = { id: "lecture-1", courseId: course.id, year: "2026", lectureNo: 1, materials: [] };
  const ui = setup(async (url, options = {}) => {
    requests.push(url);
    if (options.method) return json({ lectures: [lecture], supplementalMaterials: [] });
    return json(url === "/api/courses" ? { courses: [{ ...course, materialCount: 1 }] } : { lectures: [lecture], supplementalMaterials: [] });
  });
  await vm.runInContext("loadData()", ui.context);
  requests.length = 0;
  ui.get("material-course-select").value = course.id;
  ui.get("material-course-select").listeners.change();
  ui.get("lecture-select").value = "lecture-1";
  await submit(ui.materialForm);
  assert.deepEqual(requests, ["/api/materials", "/api/courses", "/api/lectures"]);
  assert.equal(vm.runInContext("courses[0].materialCount", ui.context), 1);
  assert.equal(ui.get("material-course-select").value, course.id);
  assert.equal(ui.get("lecture-select").value, "lecture-1");
});

test("authentication errors use an actionable localized message", async () => {
  const ui = setup(async () => json({ error: "Authentication required" }, 401));
  await submit(ui.courseForm);
  assert.match(ui.get("course-message").textContent, /ページを再読み込みしてログイン/);
  assert.doesNotMatch(ui.get("course-message").textContent, /Authentication required/);
});

test("legacy stored admin tokens are discarded without authenticating", () => {
  let calls = 0;
  const ui = setup(async () => { calls++; return json({}); }, "old-test-token");
  assert.equal(calls, 0);
  assert.equal(ui.storage.has("mlLectureAdminToken"), false);
  assert.equal(ui.get("admin-panel").hidden, true);
  assert.equal(vm.runInContext("adminHeaders()['X-Admin-Token']", ui.context), undefined);
});

test("admin login remains in memory and leaving the page clears it", async () => {
  const ui = setup(async (url) => json(url === "/api/courses" ? { courses: [course] } : { lectures: [] }));
  ui.get("admin-auth-form").elements.adminToken.value = "test-only-token";
  await submit(ui.get("admin-auth-form"));
  assert.equal(ui.get("admin-panel").hidden, false);
  assert.equal(ui.storage.size, 0);
  ui.windowEvents.pagehide();
  assert.equal(ui.get("admin-panel").hidden, true);
  assert.equal(ui.get("registered-courses").children.some((child) => child.textContent?.includes(course.title)), false);
  assert.equal(vm.runInContext("adminHeaders()['X-Admin-Token']", ui.context), undefined);
  ui.windowEvents.pageshow({ persisted: true });
  assert.equal(ui.get("admin-panel").hidden, true);
});

test("a login response arriving after navigation cannot restore admin access or data", async () => {
  const pendingResponses = [];
  const ui = setup((url) => new Promise((resolve) => pendingResponses.push({ url, resolve })));
  ui.get("admin-auth-form").elements.adminToken.value = "test-only-token";
  const pendingLogin = submit(ui.get("admin-auth-form"));
  ui.windowEvents.pagehide();
  for (const { url, resolve } of pendingResponses) resolve(json(url === "/api/courses" ? { courses: [course] } : { lectures: [] }));
  await pendingLogin;
  assert.equal(ui.get("admin-panel").hidden, true);
  assert.equal(vm.runInContext("courses.length", ui.context), 0);
  assert.equal(vm.runInContext("adminHeaders()['X-Admin-Token']", ui.context), undefined);
});

test("private archive URLs use the current origin with admin headers instead of unauthenticated navigation", async () => {
  const calls = [];
  const ui = setup(async (url, options) => {
    calls.push({ url, options });
    return url.endsWith("?resolve=1")
      ? json({ externalUrl: "https://ml-lecture-site.pages.dev/years/2024/ch01/lecture.pdf" })
      : new Response("private archive");
  });
  vm.runInContext('adminToken = "test-only-token"', ui.context);
  const list = vm.runInContext('createMaterialList([{ id: "archive-1", title: "Archive", materialType: "url", visibility: "private", externalUrl: "https://ml-lecture-site.pages.dev/years/2024/ch01/lecture.pdf", fileSize: 0 }])', ui.context);
  await list.children[0].children[1].children[0].listeners.click();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "https://ml-lecture.com/years/2024/ch01/lecture.pdf");
  assert.equal(calls[1].options.headers["X-Admin-Token"], "test-only-token");
  assert.equal(calls[1].options.redirect, "error");
  assert.equal(ui.body.children[0].download, "lecture.pdf");
  assert.deepEqual(ui.navigations, []);
});

test("third-party URLs containing an archive path are never fetched with admin headers", async () => {
  const calls = [];
  const ui = setup(async (url) => {
    calls.push(url);
    return json({ externalUrl: "https://example.com/years/private.pdf" });
  });
  const list = vm.runInContext('createMaterialList([{ id: "external-1", title: "External", materialType: "url", visibility: "private", externalUrl: "https://example.com/years/private.pdf", fileSize: 0 }])', ui.context);
  await list.children[0].children[1].children[0].listeners.click();
  assert.deepEqual(calls, ["/api/files/external-1?resolve=1"]);
  assert.deepEqual(ui.navigations, ["https://example.com/years/private.pdf"]);
});

test("private HTML downloads request canonical Pages URLs while preserving original filenames", async (t) => {
  for (const [path, canonicalPath, fileName] of [
    ["/years/2024/ch01/lecture.html?view=1", "/years/2024/ch01/lecture?view=1", "lecture.html"],
    ["/years/2024/index.html", "/years/2024/", "index.html"],
    ["/years/2024", "/years/2024/", "2024"],
  ]) {
    await t.test(path, async () => {
      const calls = [];
      const externalUrl = `https://ml-lecture-site.pages.dev${path}`;
      const ui = setup(async (url, options) => {
        calls.push({ url, options });
        if (url.endsWith("?resolve=1")) return json({ externalUrl });
        if (url !== `https://ml-lecture.com${canonicalPath}`) throw new Error("Unexpected redirect");
        return new Response("<html>private archive</html>", { headers: { "Content-Type": "text/html" } });
      });
      vm.runInContext('adminToken = "test-only-token"', ui.context);
      ui.context.fixtureMaterial = { id: "archive-1", title: "Archive", materialType: "url", visibility: "private", externalUrl, fileSize: 0 };
      const list = vm.runInContext("createMaterialList([fixtureMaterial])", ui.context);
      await list.children[0].children[1].children[0].listeners.click();
      assert.equal(calls[1].url, `https://ml-lecture.com${canonicalPath}`);
      assert.equal(calls[1].options.headers["X-Admin-Token"], "test-only-token");
      assert.equal(calls[1].options.redirect, "error");
      assert.equal(ui.body.children[0].download, fileName);
      assert.deepEqual(ui.navigations, []);
    });
  }
});

test("lecture deletion is offered while editing, confirms material loss and refreshes the event view", async () => {
  const material = { id: "m1", lectureId: "wrong", title: "Slides", materialType: "pdf", visibility: "public", fileName: "a.pdf", fileSize: 1 };
  const wrong = { id: "wrong", courseId: course.id, year: "2026", lectureNo: 1, title: "Mistake", materials: [material] };
  const writes = [];
  const ui = setup(async (url, options = {}) => {
    if (options.method) {
      writes.push({ url, method: options.method, payload: JSON.parse(options.body) });
      return json({ deletedId: "wrong", courses: [course], lectures: [], supplementalMaterials: [] });
    }
    return json(url === "/api/courses" ? { courses: [course] } : { lectures: [wrong], supplementalMaterials: [] });
  });
  await vm.runInContext("loadData()", ui.context);
  assert.equal(ui.get("lecture-delete-button").hidden, true);
  descendants(ui.get("registered-lectures")).find((node) => node.tagName === "button" && node.textContent === "編集").listeners.click();
  assert.equal(ui.lectureForm.elements.id.value, "wrong");
  assert.equal(ui.get("lecture-delete-button").hidden, false);
  await ui.get("lecture-delete-button").listeners.click();
  assert.match(ui.confirmations[0], /資料 1件/);
  assert.deepEqual(writes, [{ url: "/api/lectures", method: "DELETE", payload: { id: "wrong" } }]);
  assert.equal(ui.lectureForm.elements.id.value, "");
  assert.equal(ui.get("lecture-delete-button").hidden, true);
  assert.equal(ui.get("admin-status").textContent, "講義を削除しました。");
  assert.ok(descendants(ui.get("registered-lectures")).some((node) => node.textContent === "講義はまだ登録されていません。"));
});
