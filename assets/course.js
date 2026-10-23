import { PublicRequestError, fetchPublicJson, courseLabels, formatLectureTitle, formatFileSize, showNotice, showLoadError } from "./public-ui.js?v=20261023-home-v1";

const titleElement = document.querySelector("#course-title");
const yearElement = document.querySelector("#course-year");
const descriptionElement = document.querySelector("#course-description");
const metaElement = document.querySelector("#course-meta");
const lectureList = document.querySelector("#lecture-list");

function createMaterialList(materials) {
  const list = document.createElement("ul");
  list.className = "resource-list";

  if (materials.length === 0) {
    const empty = document.createElement("li");
    empty.className = "resource-row";
    empty.textContent = "現在閲覧できる資料はありません。";
    list.append(empty);
    return list;
  }

  for (const material of materials) {
    const item = document.createElement("li");
    item.className = "resource-row";

    const body = document.createElement("div");
    const title = document.createElement("div");
    title.className = "resource-title";
    title.textContent = material.title;
    body.append(title);

    const meta = document.createElement("div");
    meta.className = "resource-meta";
    meta.textContent = [
      material.materialType.toUpperCase(),
      material.externalUrl ? "URL" : material.fileName,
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
    const link = document.createElement("a");
    link.href = material.downloadUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = material.materialType === "notebook" || ["ppt", "pptx", "other"].includes(material.materialType) ? "ダウンロード" : "開く";
    link.setAttribute("aria-label", `${material.title}を${link.textContent}（新しいタブ）`);
    actions.append(link);

    item.append(body, actions);
    list.append(item);
  }

  return list;
}

function createLectureCard(lecture, course) {
  const section = document.createElement("section");
  section.className = "lecture-card";

  const header = document.createElement("div");
  header.className = "lecture-card-header";

  const title = document.createElement("h3");
  title.textContent = formatLectureTitle(lecture, course);
  header.append(title);

  if (lecture.lectureDate) {
    const date = document.createElement("span");
    date.className = "pill";
    date.textContent = lecture.lectureDate;
    header.append(date);
  }

  section.append(header);

  if (lecture.note) {
    const note = document.createElement("p");
    note.className = "resource-note";
    note.textContent = lecture.note;
    section.append(note);
  }

  section.append(createMaterialList(lecture.materials));
  return section;
}

async function loadCourse() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");

  titleElement.textContent = "イベント資料";
  document.title = "イベント資料 | ML Archive in traP";
  yearElement.textContent = "";
  descriptionElement.textContent = "";
  metaElement.textContent = "";
  if (!id) {
    showLoadError(lectureList, new PublicRequestError("イベントが指定されていません。一覧からイベントを選択してください。", 404), loadCourse);
    return;
  }

  showNotice(lectureList, "講義と資料を読み込んでいます。");
  lectureList.setAttribute("aria-busy", "true");
  try {
    const { course, lectures } = await fetchPublicJson(`/api/public/course?id=${encodeURIComponent(id)}`);
    if (!course || !Array.isArray(lectures)) throw new Error("Invalid course");
    const cards = lectures.map((lecture) => createLectureCard(lecture, course));
    document.title = `${course.title} | ML Archive in traP`;
    titleElement.textContent = course.title;
    yearElement.textContent = course.year;
    descriptionElement.textContent = course.description || "";
    metaElement.textContent = courseLabels(course).join(" / ");
    if (cards.length === 0) {
      showNotice(lectureList, "講義はまだ登録されていません。");
    } else {
      lectureList.replaceChildren(...cards);
    }
  } catch (error) {
    showLoadError(lectureList, error, loadCourse);
  } finally {
    lectureList.setAttribute("aria-busy", "false");
  }
}

loadCourse();
