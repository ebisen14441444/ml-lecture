import { formatLectureTitle } from "../assets/public-ui.js?v=20261023-home-v1";

const REGISTER_PATH = "register-6f2a9c";
const SUPPLEMENT_LECTURE_ID = "supplement-materials";

const adminAuthForm = document.querySelector("#admin-auth-form");
const adminAuthMessage = document.querySelector("#admin-auth-message");
const adminLogoutButton = document.querySelector("#admin-logout-button");
const adminPanel = document.querySelector("#admin-panel");
const registeredPanel = document.querySelector("#registered-panel");
const courseForm = document.querySelector("#course-form");
const lectureForm = document.querySelector("#lecture-form");
const materialForm = document.querySelector("#material-form");
const courseMessage = document.querySelector("#course-message");
const lectureMessage = document.querySelector("#lecture-message");
const materialMessage = document.querySelector("#material-message");
const courseSelect = document.querySelector("#course-select");
const materialCourseSelect = document.querySelector("#material-course-select");
const materialCourseField = document.querySelector("#material-course-field");
const lectureSelect = document.querySelector("#lecture-select");
const materialLectureField = document.querySelector("#material-lecture-field");
const targetTypeSelect = document.querySelector("#target-type-select");
const courseList = document.querySelector("#registered-courses");
const lectureList = document.querySelector("#registered-lectures");
const supplementList = document.querySelector("#registered-supplements");
const courseCount = document.querySelector("#course-count");
const lectureCount = document.querySelector("#lecture-count");
const supplementCount = document.querySelector("#supplement-count");
const sourceTypeSelect = materialForm.elements.sourceType;
const materialFileField = document.querySelector("#material-file-field");
const materialFileInput = materialForm.elements.file;
const materialUrlField = document.querySelector("#material-url-field");
const materialUrlInput = materialForm.elements.url;
const courseFormTitle = document.querySelector("#course-form-title");
const lectureFormTitle = document.querySelector("#lecture-form-title");
const materialFormTitle = document.querySelector("#material-form-title");
const courseSubmitButton = document.querySelector("#course-submit-button");
const lectureSubmitButton = document.querySelector("#lecture-submit-button");
const materialSubmitButton = document.querySelector("#material-submit-button");
const courseResetButton = document.querySelector("#course-reset-button");
const courseDeleteButton = document.querySelector("#course-delete-button");
const lectureResetButton = document.querySelector("#lecture-reset-button");
const materialResetButton = document.querySelector("#material-reset-button");
const materialDeleteButton = document.querySelector("#material-delete-button");

let courses = [];
let lectures = [];
let supplementalMaterials = [];
let adminToken = "";
let adminAccessVersion = 0;
let operationInProgress = false;

// Older versions persisted a shared token across traQ logouts in the same tab.
try {
  sessionStorage.removeItem("mlLectureAdminToken");
} catch {
  // The current login does not depend on browser storage being available.
}

function beginOperation() {
  if (operationInProgress) return false;
  operationInProgress = true;
  for (const panel of [adminPanel, registeredPanel, adminAuthForm]) {
    panel.inert = true;
    panel.setAttribute("aria-busy", "true");
  }
  return true;
}

function finishOperation(version = adminAccessVersion) {
  if (version !== adminAccessVersion) return;
  operationInProgress = false;
  for (const panel of [adminPanel, registeredPanel, adminAuthForm]) {
    panel.inert = false;
    panel.removeAttribute("aria-busy");
  }
}

function adminHeaders(extra = {}) {
  return {
    "X-Register-Path": REGISTER_PATH,
    ...(adminToken ? { "X-Admin-Token": adminToken } : {}),
    ...extra,
  };
}

function localArchiveUrl(url) {
  const knownOrigins = [window.location.origin, "https://ml-lecture.com", "https://ml-lecture-site.pages.dev"];
  if (!knownOrigins.includes(url.origin) || !url.pathname.startsWith("/years/")) return null;
  // Pages redirects HTML filenames to clean URLs; avoid redirecting authenticated fetches.
  let pathname = url.pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, "");
  if (/^\/years\/\d{4}$/.test(pathname)) pathname += "/";
  return new URL(`${pathname}${url.search}`, window.location.origin).href;
}

function setMessage(element, text, tone = "normal") {
  element.textContent = text;
  element.dataset.tone = tone;
}

function setAdminUnlocked(isUnlocked) {
  adminPanel.hidden = !isUnlocked;
  registeredPanel.hidden = !isUnlocked;
  adminLogoutButton.hidden = !isUnlocked;
}

function formatCourseLabel(course) {
  return `${course.year} ${course.title}`;
}

function formatCoursePeriod(course) {
  return course.startDate || "";
}

function isArchiveLecture(lecture) {
  return lecture.id !== SUPPLEMENT_LECTURE_ID && lecture.lectureNo === 0 && Boolean(lecture.courseId);
}

function formatLectureLabel(lecture) {
  if (isArchiveLecture(lecture)) return `${lecture.year}年度 アーカイブ資料`;
  const course = courses.find((item) => item.id === lecture.courseId);
  return `${lecture.year}年度 ${formatLectureTitle(lecture, course)}`;
}

function formatMaterialLectureOption(lecture) {
  const course = courses.find((item) => item.id === lecture.courseId);
  if (isArchiveLecture(lecture)) return "アーカイブ資料";
  return formatLectureTitle(lecture, course);
}

function formatFileSize(bytes) {
  if (bytes === 0 || !Number.isFinite(bytes)) {
    return "";
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function selectedCourseYear(courseId) {
  return courses.find((course) => course.id === courseId)?.year || "";
}

function suggestNextLectureNo() {
  if (lectureForm.elements.id.value || !courseSelect.value) return;
  const lectureNumbers = lectures
    .filter((lecture) => lecture.courseId === courseSelect.value && lecture.lectureNo > 0)
    .map((lecture) => lecture.lectureNo);
  lectureForm.elements.lectureNo.value = String(Math.max(0, ...lectureNumbers) + 1);
}

function scrollToForm(form) {
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderCourseOptions() {
  for (const select of [courseSelect, materialCourseSelect]) {
    const selected = select.value;
    select.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "イベントを選択";
    select.append(placeholder);

    for (const course of courses) {
      const option = document.createElement("option");
      option.value = course.id;
      option.textContent = formatCourseLabel(course);
      select.append(option);
    }

    if (courses.some((course) => course.id === selected)) {
      select.value = selected;
    }
  }
}

function renderLectureOptions() {
  const selected = lectureSelect.value;
  lectureSelect.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "講義・アーカイブを選択";
  lectureSelect.append(placeholder);

  const courseLectures = lectures.filter((lecture) => lecture.courseId === materialCourseSelect.value);
  for (const lecture of courseLectures) {
    const option = document.createElement("option");
    option.value = lecture.id;
    option.textContent = formatMaterialLectureOption(lecture);
    lectureSelect.append(option);
  }

  if (courseLectures.some((lecture) => lecture.id === selected)) {
    lectureSelect.value = selected;
  }
  lectureSelect.disabled = targetTypeSelect.value === "supplement" || !materialCourseSelect.value;
}

function updateCourseFormMode() {
  const isEditing = Boolean(courseForm.elements.id.value);
  courseFormTitle.textContent = isEditing ? "イベント編集" : "イベント登録";
  courseSubmitButton.textContent = isEditing ? "イベントを更新" : "イベントを作成";
  courseResetButton.hidden = !isEditing;
  courseDeleteButton.hidden = !isEditing;
}

function updateLectureFormMode() {
  const isEditing = Boolean(lectureForm.elements.id.value);
  lectureFormTitle.textContent = isEditing ? "講義編集" : "講義登録";
  lectureSubmitButton.textContent = isEditing ? "講義を更新" : "講義を作成";
  lectureResetButton.hidden = !isEditing;
}

function updateMaterialFormMode() {
  const isEditing = Boolean(materialForm.elements.id.value);
  materialFormTitle.textContent = isEditing ? "資料編集" : "資料登録";
  materialSubmitButton.textContent = isEditing ? "資料を更新" : "資料を登録";
  materialResetButton.hidden = !isEditing;
  materialDeleteButton.hidden = !isEditing;
  sourceTypeSelect.disabled = isEditing;
  updateMaterialInputMode();
}

function resetCourseForm() {
  courseForm.reset();
  courseForm.elements.id.value = "";
  courseForm.elements.year.value = new Intl.DateTimeFormat("en", { timeZone: "Asia/Tokyo", year: "numeric" }).format(new Date());
  setMessage(courseMessage, "");
  updateCourseFormMode();
}

function resetLectureForm() {
  const selectedCourseId = courseSelect.value;
  lectureForm.reset();
  lectureForm.elements.id.value = "";
  lectureForm.elements.year.value = "";
  if (courses.some((course) => course.id === selectedCourseId)) {
    courseSelect.value = selectedCourseId;
    lectureForm.elements.year.value = selectedCourseYear(selectedCourseId);
    suggestNextLectureNo();
  }
  setMessage(lectureMessage, "");
  updateLectureFormMode();
}

function resetMaterialForm() {
  materialForm.reset();
  materialForm.elements.id.value = "";
  setMessage(materialMessage, "");
  updateTargetTypeMode();
  updateMaterialFormMode();
}

function editCourse(course) {
  courseForm.elements.id.value = course.id;
  courseForm.elements.year.value = course.year || "";
  courseForm.elements.visibility.value = course.visibility || "public";
  courseForm.elements.homeSection.value = course.homeSection || "archive";
  courseForm.elements.startDate.value = course.startDate || "";
  courseForm.elements.lectureNumberFormat.value = course.lectureNumberFormat ?? "";
  courseForm.elements.title.value = course.title || "";
  courseForm.elements.description.value = course.description || "";
  setMessage(courseMessage, "編集中です。");
  updateCourseFormMode();
  scrollToForm(courseForm);
}

function editLecture(lecture) {
  lectureForm.elements.id.value = lecture.id;
  lectureForm.elements.courseId.value = lecture.courseId || "";
  lectureForm.elements.year.value = lecture.year || "";
  lectureForm.elements.lectureDate.value = lecture.lectureDate || "";
  lectureForm.elements.lectureNo.value = lecture.lectureNo || "";
  lectureForm.elements.title.value = lecture.title || "";
  lectureForm.elements.note.value = lecture.note || "";
  setMessage(lectureMessage, "編集中です。");
  updateLectureFormMode();
  scrollToForm(lectureForm);
}

function editMaterial(material, targetType) {
  materialForm.elements.id.value = material.id;
  sourceTypeSelect.value = material.externalUrl ? "url" : "file";
  targetTypeSelect.value = targetType;
  const lecture = lectures.find((item) => item.id === material.lectureId);
  materialCourseSelect.value = targetType === "lecture" ? lecture?.courseId || "" : "";
  renderLectureOptions();
  lectureSelect.value = targetType === "lecture" ? material.lectureId : "";
  materialForm.elements.title.value = material.title || "";
  materialForm.elements.visibility.value = material.visibility || "unlisted";
  materialUrlInput.value = material.externalUrl || "";
  materialForm.elements.note.value = material.note || "";
  setMessage(materialMessage, "編集中です。");
  updateTargetTypeMode();
  updateMaterialFormMode();
  scrollToForm(materialForm);
}

function createEditButton(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function createMaterialList(materialItems, targetType = "lecture") {
  const materials = document.createElement("ul");
  materials.className = "resource-list";

  if (materialItems.length === 0) {
    const empty = document.createElement("li");
    empty.className = "resource-row";
    empty.textContent = "資料はまだ登録されていません。";
    materials.append(empty);
    return materials;
  }

  for (const material of materialItems) {
    const item = document.createElement("li");
    item.className = "resource-row";

    const body = document.createElement("div");
    const materialTitle = document.createElement("div");
    materialTitle.className = "resource-title";
    materialTitle.textContent = material.title;
    body.append(materialTitle);

    const meta = document.createElement("div");
    meta.className = "resource-meta";
    meta.textContent = [
      material.materialType.toUpperCase(),
      material.visibility,
      material.externalUrl ? new URL(material.externalUrl).hostname : material.fileName,
      formatFileSize(material.fileSize),
    ]
      .filter(Boolean)
      .join(" / ");
    body.append(meta);

    if (material.note) {
      const note = document.createElement("p");
      note.className = "resource-note";
      note.textContent = material.note;
      body.append(note);
    }

    const actions = document.createElement("div");
    actions.className = "resource-actions";
    const parentLecture = lectures.find((lecture) => lecture.id === material.lectureId);
    const parentCourse = courses.find((course) => course.id === parentLecture?.courseId);
    const needsAdminAccess = material.visibility === "private" || parentCourse?.visibility === "private";
    if (!needsAdminAccess) {
      const link = document.createElement("a");
      link.href = material.downloadUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open";
      actions.append(link);
    } else {
      const actionLabel = material.externalUrl ? "開く" : "ダウンロード";
      const download = createEditButton(actionLabel, async () => {
        if (download.disabled) return;
        const version = adminAccessVersion;
        download.disabled = true;
        download.textContent = "取得しています...";
        downloadMessage.textContent = "";
        try {
          const suffix = material.externalUrl ? "?resolve=1" : "";
          let response = await fetch(`/api/files/${encodeURIComponent(material.id)}${suffix}`, {
            headers: adminHeaders(),
            redirect: "error",
          });
          if (!response.ok) throw new Error("資料を取得できませんでした。再度お試しください。");
          let fileName = material.fileName || "material";
          if (material.externalUrl) {
            const result = await response.json();
            if (version !== adminAccessVersion) return;
            const externalUrl = new URL(result.externalUrl);
            if (!["http:", "https:"].includes(externalUrl.protocol)) {
              throw new Error("資料のURLが正しくありません。");
            }
            const archiveUrl = localArchiveUrl(externalUrl);
            if (!archiveUrl) {
              window.location.assign(externalUrl.href);
              return;
            }
            response = await fetch(archiveUrl, { headers: adminHeaders(), redirect: "error" });
            if (!response.ok) throw new Error("資料を取得できませんでした。");
            fileName = externalUrl.pathname.split("/").pop() || "material.html";
            try { fileName = decodeURIComponent(fileName); } catch { /* Keep the encoded filename. */ }
          }
          const blob = await response.blob();
          if (version !== adminAccessVersion) return;
          const blobUrl = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = blobUrl;
          link.download = fileName;
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
        } catch {
          downloadMessage.textContent = "資料を取得できませんでした。管理画面にログインし直してお試しください。";
        } finally {
          download.disabled = false;
          download.textContent = actionLabel;
        }
      });
      const downloadMessage = document.createElement("span");
      downloadMessage.setAttribute("role", "status");
      actions.append(download, downloadMessage);
    }
    actions.append(createEditButton("編集", () => editMaterial(material, targetType)));

    item.append(body, actions);
    materials.append(item);
  }

  return materials;
}

function createLectureCard(lecture) {
  const section = document.createElement("section");
  section.className = "lecture-card";

  const header = document.createElement("div");
  header.className = "lecture-card-header";

  const title = document.createElement("h3");
  title.textContent = formatLectureLabel(lecture);
  header.append(title);

  const actions = document.createElement("div");
  actions.className = "resource-actions";
  if (lecture.lectureDate) {
    const date = document.createElement("span");
    date.className = "pill";
    date.textContent = lecture.lectureDate;
    actions.append(date);
  }
  if (isArchiveLecture(lecture)) {
    actions.append(createEditButton("資料を追加", () => {
      resetMaterialForm();
      targetTypeSelect.value = "lecture";
      materialCourseSelect.value = lecture.courseId;
      renderLectureOptions();
      lectureSelect.value = lecture.id;
      updateTargetTypeMode();
      scrollToForm(materialForm);
    }));
  } else {
    actions.append(createEditButton("編集", () => editLecture(lecture)));
  }
  header.append(actions);

  section.append(header);

  const course = courses.find((item) => item.id === lecture.courseId);
  if (course) {
    const courseMeta = document.createElement("p");
    courseMeta.className = "resource-meta";
    courseMeta.textContent = formatCourseLabel(course);
    section.append(courseMeta);
  }

  if (lecture.note) {
    const note = document.createElement("p");
    note.className = "resource-note";
    note.textContent = lecture.note;
    section.append(note);
  }

  section.append(createMaterialList(lecture.materials, "lecture"));
  return section;
}

function renderSupplements() {
  supplementList.replaceChildren();
  supplementCount.textContent = `${supplementalMaterials.length}件`;

  const section = document.createElement("section");
  section.className = "lecture-card";
  section.append(createMaterialList(supplementalMaterials, "supplement"));
  supplementList.append(section);
}

function renderCourses() {
  courseList.replaceChildren();
  courseCount.textContent = `${courses.length}件`;

  if (courses.length === 0) {
    const notice = document.createElement("div");
    notice.className = "notice";
    notice.textContent = "まだイベントが登録されていません。";
    courseList.append(notice);
    return;
  }

  for (const course of courses) {
    const section = document.createElement("section");
    section.className = "lecture-card";

    const header = document.createElement("div");
    header.className = "lecture-card-header";

    const title = document.createElement("h3");
    title.textContent = formatCourseLabel(course);
    header.append(title);

    const actions = document.createElement("div");
    actions.className = "resource-actions";
    const visibility = document.createElement("span");
    visibility.className = "pill";
    visibility.textContent = course.visibility;
    actions.append(visibility);
    const homeSection = document.createElement("span");
    homeSection.className = "pill";
    homeSection.textContent = course.homeSection === "event" ? "Event" : "Archive";
    actions.append(homeSection);
    actions.append(createEditButton("編集", () => editCourse(course)));
    header.append(actions);
    section.append(header);

    if (course.description) {
      const description = document.createElement("p");
      description.className = "resource-note";
      description.textContent = course.description;
      section.append(description);
    }

    const meta = document.createElement("p");
    meta.className = "resource-meta";
    const registeredLectureCount = lectures.filter((lecture) => lecture.courseId === course.id && lecture.lectureNo > 0).length;
    meta.textContent = [
      formatCoursePeriod(course),
      `講義 ${registeredLectureCount}件`,
      `${course.materialCount} materials`,
    ]
      .filter(Boolean)
      .join(" / ");
    section.append(meta);

    courseList.append(section);
  }
}

function renderLectures() {
  lectureList.replaceChildren();
  lectureCount.textContent = `${lectures.length}件`;

  if (courses.length === 0) {
    const notice = document.createElement("div");
    notice.className = "notice";
    notice.textContent = "イベントを登録すると、ここに講義をまとめて表示します。";
    lectureList.append(notice);
    return;
  }

  const lecturesByCourse = new Map();
  for (const lecture of lectures) {
    const list = lecturesByCourse.get(lecture.courseId) || [];
    list.push(lecture);
    lecturesByCourse.set(lecture.courseId, list);
  }

  for (const course of courses) {
    const group = document.createElement("section");
    group.className = "course-lecture-group";

    const header = document.createElement("div");
    header.className = "course-lecture-group-header";

    const title = document.createElement("h3");
    title.textContent = formatCourseLabel(course);
    header.append(title);

    const meta = document.createElement("span");
    meta.className = "pill";
    const courseLectures = lecturesByCourse.get(course.id) || [];
    const regularLectureCount = courseLectures.filter((lecture) => !isArchiveLecture(lecture)).length;
    meta.textContent = `${regularLectureCount}講義${courseLectures.some(isArchiveLecture) ? " / アーカイブ資料" : ""}`;
    header.append(meta);
    group.append(header);

    const courseMeta = document.createElement("p");
    courseMeta.className = "resource-meta";
    courseMeta.textContent = [
      formatCoursePeriod(course),
      `${course.materialCount}資料`,
    ]
      .filter(Boolean)
      .join(" / ");
    group.append(courseMeta);

    if (courseLectures.length === 0) {
      const notice = document.createElement("div");
      notice.className = "notice";
      notice.textContent = "このイベントにはまだ講義が登録されていません。";
      group.append(notice);
    } else {
      for (const lecture of courseLectures) {
        group.append(createLectureCard(lecture));
      }
    }

    lectureList.append(group);
  }
}

function render() {
  renderCourseOptions();
  renderLectureOptions();
  renderCourses();
  renderSupplements();
  renderLectures();
}

function updateTargetTypeMode() {
  const isSupplement = targetTypeSelect.value === "supplement";

  materialCourseSelect.required = !isSupplement;
  materialCourseSelect.disabled = isSupplement;
  materialCourseField.hidden = isSupplement;
  lectureSelect.required = !isSupplement;
  materialLectureField.hidden = isSupplement;
  renderLectureOptions();
}

function updateMaterialInputMode() {
  const isUrl = sourceTypeSelect.value === "url";
  const isEditing = Boolean(materialForm.elements.id.value);

  materialFileField.hidden = isUrl || isEditing;
  materialFileInput.required = !isUrl && !isEditing;
  materialFileInput.disabled = isUrl || isEditing;

  materialUrlField.hidden = !isUrl;
  materialUrlInput.required = isUrl;
  materialUrlInput.disabled = !isUrl;
}

async function loadData() {
  const version = adminAccessVersion;
  const [coursesResponse, lecturesResponse] = await Promise.all([
    fetch("/api/courses", { headers: adminHeaders() }),
    fetch("/api/lectures", { headers: adminHeaders() }),
  ]);

  if (coursesResponse.status === 401 || lecturesResponse.status === 401) {
    throw new Error("ログインの有効期限が切れました。ページを再読み込みしてログインしてください。");
  }
  if (coursesResponse.status === 404 || lecturesResponse.status === 404) {
    throw new Error("管理トークンが違うか、管理画面URLが違います。");
  }
  if (!coursesResponse.ok) {
    throw new Error("登録済みイベントを読み込めませんでした。");
  }
  if (!lecturesResponse.ok) {
    throw new Error("登録済み講義を読み込めませんでした。");
  }

  const coursesResult = await coursesResponse.json();
  const lecturesResult = await lecturesResponse.json();
  if (version !== adminAccessVersion) throw new Error("管理画面を閉じました。");
  courses = coursesResult.courses || [];
  lectures = lecturesResult.lectures || [];
  supplementalMaterials = lecturesResult.supplementalMaterials || [];
  render();
}

async function sendJson(url, method, payload) {
  const version = adminAccessVersion;
  const response = await fetch(url, {
    method,
    headers: adminHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  return readApiResponse(response, version);
}

async function readApiResponse(response, version = adminAccessVersion) {
  const result = await response.json().catch(() => null);
  if (version !== adminAccessVersion) throw new Error("管理画面を閉じました。");
  if (!response.ok) {
    throw new Error(response.status === 401
      ? "ログインの有効期限が切れました。ページを再読み込みしてログインしてください。"
      : result?.error || "保存できませんでした。時間をおいて再度お試しください。");
  }
  if (!result) throw new Error("保存結果を確認できませんでした。登録済み一覧を確認してください。");
  return result;
}

async function refreshAfterSave(element, message) {
  const version = adminAccessVersion;
  try {
    await loadData();
    setMessage(element, message, "success");
  } catch {
    if (version !== adminAccessVersion) return;
    setMessage(element, `${message} 一覧の再取得に失敗しました。再送信せず、ページを再読み込みしてください。`, "error");
  }
}

courseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!beginOperation()) return;
  const version = adminAccessVersion;
  const isEditing = Boolean(courseForm.elements.id.value);
  setMessage(courseMessage, isEditing ? "更新しています..." : "作成しています...");

  const payload = Object.fromEntries(new FormData(courseForm).entries());

  try {
    const result = await sendJson("/api/courses", isEditing ? "PUT" : "POST", payload);
    courses = [...courses.filter((course) => course.id !== result.course.id), result.course];
    resetCourseForm();
    render();
    if (!courseSelect.value && !lectureForm.elements.id.value) {
      courseSelect.value = result.course.id;
      lectureForm.elements.year.value = selectedCourseYear(result.course.id);
      suggestNextLectureNo();
    }
    await refreshAfterSave(courseMessage, isEditing ? "イベントを更新しました。" : "イベントを作成しました。");
  } catch (error) {
    if (version !== adminAccessVersion) return;
    setMessage(courseMessage, error.message, "error");
  } finally {
    finishOperation(version);
  }
});

lectureForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!beginOperation()) return;
  const version = adminAccessVersion;
  const isEditing = Boolean(lectureForm.elements.id.value);
  setMessage(lectureMessage, isEditing ? "更新しています..." : "作成しています...");

  lectureForm.elements.year.value = selectedCourseYear(courseSelect.value);
  const payload = Object.fromEntries(new FormData(lectureForm).entries());

  try {
    const result = await sendJson("/api/lectures", isEditing ? "PUT" : "POST", payload);
    const previous = lectures.find((lecture) => lecture.id === result.lecture.id);
    lectures = [...lectures.filter((lecture) => lecture.id !== result.lecture.id), {
      ...result.lecture, materials: previous?.materials || result.lecture.materials || [],
    }];
    resetLectureForm();
    render();
    if (!lectureSelect.value && !materialForm.elements.id.value &&
        (!materialCourseSelect.value || materialCourseSelect.value === result.lecture.courseId)) {
      materialCourseSelect.value = result.lecture.courseId;
      renderLectureOptions();
      lectureSelect.value = result.lecture.id;
    }
    await refreshAfterSave(lectureMessage, isEditing ? "講義を更新しました。" : "講義を作成しました。");
  } catch (error) {
    if (version !== adminAccessVersion) return;
    setMessage(lectureMessage, error.message, "error");
  } finally {
    finishOperation(version);
  }
});

materialForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!beginOperation()) return;
  const version = adminAccessVersion;
  const isEditing = Boolean(materialForm.elements.id.value);
  setMessage(
    materialMessage,
    isEditing
      ? "更新しています..."
      : sourceTypeSelect.value === "url"
        ? "登録しています..."
        : "アップロードしています..."
  );

  try {
    if (isEditing) {
      const payload = Object.fromEntries(new FormData(materialForm).entries());
      payload.sourceType = sourceTypeSelect.value;
      const result = await sendJson("/api/materials", "PUT", payload);
      resetMaterialForm();
      lectures = result.lectures || [];
      supplementalMaterials = result.supplementalMaterials || [];
      render();
      await refreshAfterSave(materialMessage, "資料を更新しました。");
      return;
    }

    const response = await fetch("/api/materials", {
      method: "POST",
      headers: adminHeaders(),
      body: new FormData(materialForm),
    });
    const result = await readApiResponse(response, version);

    const selectedCourseId = materialCourseSelect.value;
    const selectedLectureId = materialForm.elements.lectureId.value;
    const selectedTargetType = materialForm.elements.targetType.value;
    resetMaterialForm();
    targetTypeSelect.value = selectedTargetType;
    materialCourseSelect.value = selectedCourseId;
    lectures = result.lectures || [];
    renderLectureOptions();
    lectureSelect.value = selectedLectureId;
    updateTargetTypeMode();
    supplementalMaterials = result.supplementalMaterials || [];
    render();
    await refreshAfterSave(materialMessage, "資料を登録しました。");
  } catch (error) {
    if (version !== adminAccessVersion) return;
    setMessage(materialMessage, error.message, "error");
  } finally {
    finishOperation(version);
  }
});

courseResetButton.addEventListener("click", resetCourseForm);
courseDeleteButton.addEventListener("click", async () => {
  if (operationInProgress) return;
  const id = courseForm.elements.id.value;
  const title = courseForm.elements.title.value || "このイベント";
  if (!id || !confirm(`イベントとその講義・資料を削除します。\n対象: ${title}\n元に戻せません。`)) return;
  if (!beginOperation()) return;
  const version = adminAccessVersion;
  const affectedLectures = lectures.filter((lecture) => lecture.courseId === id);
  const remainingCourses = courses.filter((course) => course.id !== id);
  const remainingLectures = lectures.filter((lecture) => lecture.courseId !== id);
  const remainingSupplements = supplementalMaterials;
  const affectedLectureIds = new Set(affectedLectures.map((lecture) => lecture.id));
  const affectedMaterialIds = new Set(affectedLectures.flatMap((lecture) => (lecture.materials || []).map((material) => material.id)));
  const resetLecture = courseSelect.value === id || affectedLectureIds.has(lectureForm.elements.id.value);
  const resetMaterial = (targetTypeSelect.value === "lecture" && materialCourseSelect.value === id) ||
    affectedLectureIds.has(lectureSelect.value) || affectedMaterialIds.has(materialForm.elements.id.value);
  setMessage(courseMessage, "削除しています...");

  try {
    const result = await sendJson("/api/courses", "DELETE", { id });
    if (version !== adminAccessVersion) return;
    courses = Array.isArray(result.courses) ? result.courses : remainingCourses;
    lectures = Array.isArray(result.lectures) ? result.lectures : remainingLectures;
    supplementalMaterials = Array.isArray(result.supplementalMaterials) ? result.supplementalMaterials : remainingSupplements;
    resetCourseForm();
    if (resetLecture) {
      courseSelect.value = "";
      resetLectureForm();
    }
    if (resetMaterial) resetMaterialForm();
    render();
    const message = [
      "イベントを削除しました。",
      result.fileCleanupPending ? "一部のファイルの削除は保留中です。" : "",
      result.refreshRequired ? "一覧を更新するにはページを再読み込みしてください。" : "",
    ].join("");
    setMessage(courseMessage, message, "success");
  } catch (error) {
    if (version !== adminAccessVersion) return;
    setMessage(courseMessage, error.message, "error");
  } finally {
    finishOperation(version);
  }
});
lectureResetButton.addEventListener("click", resetLectureForm);
materialResetButton.addEventListener("click", resetMaterialForm);
materialDeleteButton.addEventListener("click", async () => {
  if (operationInProgress) return;
  const id = materialForm.elements.id.value;
  const title = materialForm.elements.title.value || "この資料";
  if (!id) {
    return;
  }
  if (!confirm(`${title} を削除します。元に戻せません。`)) {
    return;
  }
  if (!beginOperation()) return;
  const version = adminAccessVersion;

  setMessage(materialMessage, "削除しています...");

  try {
    const result = await sendJson("/api/materials", "DELETE", { id });
    resetMaterialForm();
    lectures = result.lectures || [];
    supplementalMaterials = result.supplementalMaterials || [];
    render();
    await refreshAfterSave(materialMessage, "資料を削除しました。");
  } catch (error) {
    if (version !== adminAccessVersion) return;
    setMessage(materialMessage, error.message, "error");
  } finally {
    finishOperation(version);
  }
});
sourceTypeSelect.addEventListener("change", updateMaterialInputMode);
targetTypeSelect.addEventListener("change", updateTargetTypeMode);
materialCourseSelect.addEventListener("change", renderLectureOptions);

courseSelect.addEventListener("change", () => {
  lectureForm.elements.year.value = selectedCourseYear(courseSelect.value);
  suggestNextLectureNo();
});

adminAuthForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (operationInProgress) return;
  const token = adminAuthForm.elements.adminToken.value.trim();
  if (!token) {
    setMessage(adminAuthMessage, "管理トークンを入力してください。", "error");
    return;
  }
  if (!beginOperation()) return;
  const version = adminAccessVersion;

  adminToken = token;
  setMessage(adminAuthMessage, "確認しています...");

  try {
    await loadData();
    if (version !== adminAccessVersion) return;
    setAdminUnlocked(true);
    adminAuthForm.elements.adminToken.value = "";
    setMessage(adminAuthMessage, "管理画面を開きました。", "success");
  } catch (error) {
    if (version !== adminAccessVersion) return;
    adminToken = "";
    setAdminUnlocked(false);
    setMessage(adminAuthMessage, error.message || "管理トークンを確認してください。", "error");
  } finally {
    finishOperation(version);
  }
});

function closeAdminAccess() {
  adminAccessVersion += 1;
  adminToken = "";
  adminAuthForm.elements.adminToken.value = "";
  courses = [];
  lectures = [];
  supplementalMaterials = [];
  resetCourseForm();
  resetLectureForm();
  resetMaterialForm();
  render();
  setAdminUnlocked(false);
  finishOperation();
  setMessage(adminAuthMessage, "管理画面を閉じました。");
}

adminLogoutButton.addEventListener("click", closeAdminAccess);
window.addEventListener("pagehide", closeAdminAccess);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) closeAdminAccess();
});

resetCourseForm();
updateLectureFormMode();
updateMaterialFormMode();
updateTargetTypeMode();
setAdminUnlocked(false);

setMessage(adminAuthMessage, "管理トークンを入力してください。");
