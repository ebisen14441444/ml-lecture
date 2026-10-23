import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { listLecturesWithMaterials } from "../functions/api/shared.js";
import { formatLectureTitle } from "../assets/public-ui.js";

const source = readFileSync(new URL("../register-6f2a9c/register.js", import.meta.url), "utf8")
  .replace(/^import \{ formatLectureTitle \} from "\.\.\/assets\/public-ui\.js";\n/, "");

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

function setup(fetch, storedToken = "") {
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, new Element());
    return nodes.get(id);
  };
  for (const [id, fields] of Object.entries({
    "course-form": "id year visibility startDate endDate lectureNumberFormat title description href",
    "lecture-form": "id year courseId lectureDate lectureNo displayLabel title note",
    "material-form": "id targetType lectureId title materialType visibility file url note",
    "admin-auth-form": "adminToken",
  })) {
    get(id).elements = Object.fromEntries(fields.split(" ").map((name) => [name, new Element("input")]));
  }
  const courseForm = get("course-form");
  const lectureForm = get("lecture-form");
  const materialForm = get("material-form");
  courseForm.elements.lectureNumberFormat.value = courseForm.elements.lectureNumberFormat.defaultValue = "第{n}回";
  for (const [id, name, form, initial] of [
    ["course-select", "courseId", lectureForm, ""],
    ["lecture-select", "lectureId", materialForm, ""],
    ["target-type-select", "targetType", materialForm, "lecture"],
  ]) {
    const field = get(id);
    field.tagName = "select";
    field.value = field.defaultValue = initial;
    form.elements[name] = field;
  }
  materialForm.elements.materialType.value = materialForm.elements.materialType.defaultValue = "pdf";
  materialForm.elements.materialType.append(...["pdf", "url", "notebook"].map((value) => Object.assign(new Element("option"), { value })));
  const body = new Element("body");
  const objectUrls = [];
  const navigations = [];
  const windowEvents = {};
  const storage = new Map(storedToken ? [["mlLectureAdminToken", storedToken]] : []);
  class TestURL extends URL {
    static createObjectURL(blob) { objectUrls.push(blob); return "blob:test"; }
    static revokeObjectURL() {}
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
    fetch, URL: TestURL, setTimeout: (callback) => callback(), confirm: () => true,
    window: { location: { origin: "https://ml-lecture.com", assign: (url) => navigations.push(url) }, addEventListener: (type, callback) => { windowEvents[type] = callback; } },
  });
  vm.runInContext(source, context);
  return { get, context, courseForm, lectureForm, materialForm, body, objectUrls, navigations, windowEvents, document, storage };
}

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const course = { id: "course-new", year: "2026", title: "New course", visibility: "public" };
const submit = (form) => form.listeners.submit({ preventDefault() {} });
const descendants = (element) => [element, ...element.children.flatMap(descendants)];

test("admin forms expose lecture labels and explain automatic lecture counts", () => {
  const html = readFileSync(new URL("../register-6f2a9c/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /name="totalLectures"/);
  assert.match(html, /講義数は、この講習会に登録した講義から自動で集計/);
  assert.match(html, /name="lectureNumberFormat"[^>]*value="第\{n\}回"/);
  assert.match(html, /epoch\{n\}、layer\{n\}/);
  assert.match(html, /<span>並び順<\/span>/);
  assert.match(html, /name="displayLabel"/);
  assert.match(html, /空欄の場合は講習会の表示形式に従います/);
  assert.match(html, /<script type="module" src="\.\/register\.js/);
});

test("course formats and individual labels agree in lecture cards and material choices", async () => {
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
  const titles = descendants(ui.get("registered-lectures")).filter((node) => node.tagName === "h3").map((node) => node.textContent);
  assert.ok(titles.includes("2026年度 epoch1 Basics"));
  assert.ok(titles.includes("2026年度 特別講義 Notes"));
  assert.ok(titles.includes("2026年度 第3回 Intro"));
  const choices = ui.get("lecture-select").options.map((node) => node.textContent);
  assert.ok(choices.includes("Epoch course epoch1 Basics"));
  assert.ok(choices.includes("Epoch course 特別講義 Notes"));
  assert.ok(choices.includes("Epoch course アーカイブ資料"));
  assert.ok(choices.includes("Legacy 第3回 Intro"));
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
  assert.equal(ui.courseForm.elements.lectureNumberFormat.value, "第{n}回");
  assert.equal(ui.get("course-select").value, course.id);
  assert.equal(ui.lectureForm.elements.lectureNo.value, "1");
  vm.runInContext('editCourse({ id: "old", year: "2024" })', ui.context);
  assert.equal(ui.courseForm.elements.lectureNumberFormat.value, "第{n}回");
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
  ui.lectureForm.elements.displayLabel.value = "特別講義";
  ui.lectureForm.elements.title.value = "Extra";
  await submit(ui.lectureForm);
  assert.equal(writes[0].url, "/api/lectures");
  assert.equal(writes[0].payload.lectureNo, "6");
  assert.equal(writes[0].payload.displayLabel, "特別講義");
  assert.equal(ui.get("course-select").value, course.id);
  assert.equal(ui.lectureForm.elements.lectureNo.value, "7");
  assert.equal(ui.lectureForm.elements.displayLabel.value, "");
  assert.equal(ui.lectureForm.elements.title.value, "");
  const labels = descendants(ui.get("registered-courses")).map((node) => node.textContent || "").join("\n");
  assert.match(labels, /講義 3件/);
  assert.match(ui.get("lecture-message").textContent, /講義を作成しました.*一覧の再取得に失敗/);
});

test("lecture edits and failed saves preserve order and labels while a new lecture starts with its course next order", async () => {
  const secondCourse = { ...course, id: "second-course" };
  const existing = { id: "existing", courseId: course.id, year: "2026", lectureNo: 2, displayLabel: "個別名", materials: [] };
  const ui = setup(async (url, options = {}) => options.method
    ? json({ error: "保存失敗" }, 400)
    : json(url === "/api/courses" ? { courses: [course, secondCourse] } : { lectures: [existing], supplementalMaterials: [] }));
  await vm.runInContext("loadData()", ui.context);
  ui.context.fixtureLecture = existing;
  vm.runInContext("editLecture(fixtureLecture)", ui.context);
  assert.equal(ui.lectureForm.elements.displayLabel.value, "個別名");
  ui.lectureForm.elements.lectureNo.value = "9";
  ui.lectureForm.elements.displayLabel.value = "変更した個別名";
  ui.get("course-select").value = secondCourse.id;
  ui.get("course-select").listeners.change();
  assert.equal(ui.lectureForm.elements.lectureNo.value, "9");
  await submit(ui.lectureForm);
  assert.equal(ui.lectureForm.elements.id.value, existing.id);
  assert.equal(ui.lectureForm.elements.lectureNo.value, "9");
  assert.equal(ui.lectureForm.elements.displayLabel.value, "変更した個別名");
  vm.runInContext("resetLectureForm()", ui.context);
  assert.equal(ui.get("course-select").value, secondCourse.id);
  assert.equal(ui.lectureForm.elements.lectureNo.value, "1");
  assert.equal(ui.lectureForm.elements.displayLabel.value, "");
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
  assert.ok(nodes.some((node) => node.textContent === "2026年度 アーカイブ資料"));
  assert.ok(nodes.some((node) => node.textContent === "1講義 / アーカイブ資料"));
  assert.ok(nodes.every((node) => !/第0回/.test(node.textContent || "")));
  const cards = nodes.filter((node) => node.className === "lecture-card");
  assert.deepEqual(descendants(cards[0]).filter((node) => node.tagName === "button").map((node) => node.textContent), ["資料を追加"]);
  assert.deepEqual(descendants(cards[1]).filter((node) => node.tagName === "button").map((node) => node.textContent), ["編集"]);
  const option = ui.get("lecture-select").options.find((item) => item.value === archive.id);
  assert.equal(option.textContent, "New course アーカイブ資料");

  vm.runInContext('editMaterial({ id: "old-file", materialType: "pdf" }, "supplement")', ui.context);
  nodes.find((node) => node.textContent === "資料を追加").listeners.click();
  assert.equal(ui.materialForm.elements.id.value, "");
  assert.equal(ui.get("target-type-select").value, "lecture");
  assert.equal(ui.get("lecture-select").value, archive.id);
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
  assert.match(ui.get("course-message").textContent, /講習会を作成しました/);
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

test("material editing prevents unsupported URL/file conversion and reset restores choices", () => {
  const ui = setup(async () => json({}));
  vm.runInContext('editMaterial({ id: "file-1", title: "File", materialType: "pdf" }, "supplement")', ui.context);
  const options = ui.materialForm.elements.materialType.options;
  assert.equal(options.find((option) => option.value === "url").disabled, true);
  assert.equal(options.find((option) => option.value === "pdf").disabled, false);
  vm.runInContext("resetMaterialForm()", ui.context);
  assert.ok(options.every((option) => !option.disabled));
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
  ui.get("lecture-select").value = "lecture-1";
  await submit(ui.materialForm);
  assert.deepEqual(requests, ["/api/materials", "/api/courses", "/api/lectures"]);
  assert.equal(vm.runInContext("courses[0].materialCount", ui.context), 1);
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
