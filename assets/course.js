const titleElement = document.querySelector("#course-title");
const yearElement = document.querySelector("#course-year");
const descriptionElement = document.querySelector("#course-description");
const metaElement = document.querySelector("#course-meta");
const lectureList = document.querySelector("#lecture-list");

function formatFileSize(bytes) {
  if (bytes === 0 || !Number.isFinite(bytes)) {
    return "";
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatLectureTitle(lecture) {
  const title = lecture.title ? ` ${lecture.title}` : "";
  return `第${lecture.lectureNo}回${title}`;
}

function createMaterialList(materials) {
  const list = document.createElement("ul");
  list.className = "resource-list";

  if (materials.length === 0) {
    const empty = document.createElement("li");
    empty.className = "resource-row";
    empty.textContent = "資料はまだ登録されていません。";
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
    link.textContent = "Open";
    actions.append(link);

    item.append(body, actions);
    list.append(item);
  }

  return list;
}

function createLectureCard(lecture) {
  const section = document.createElement("section");
  section.className = "lecture-card";

  const header = document.createElement("div");
  header.className = "lecture-card-header";

  const title = document.createElement("h3");
  title.textContent = formatLectureTitle(lecture);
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

  if (!id) {
    lectureList.replaceChildren();
    const notice = document.createElement("div");
    notice.className = "notice";
    notice.textContent = "講習会が指定されていません。";
    lectureList.append(notice);
    return;
  }

  const response = await fetch(`/api/public/course?id=${encodeURIComponent(id)}`);
  if (!response.ok) {
    throw new Error("講習会を読み込めませんでした。");
  }

  const { course, lectures } = await response.json();
  document.title = `${course.title} | 機械学習講習会`;
  titleElement.textContent = course.title;
  yearElement.textContent = course.year;
  descriptionElement.textContent = course.description || "";
  metaElement.textContent = [
    course.startDate && course.endDate ? `${course.startDate} - ${course.endDate}` : "",
    course.totalLectures ? `全${course.totalLectures}回` : "",
    `${course.lectureCount} lectures`,
    `${course.materialCount} materials`,
  ]
    .filter(Boolean)
    .join(" / ");

  lectureList.replaceChildren();
  if (lectures.length === 0) {
    const notice = document.createElement("div");
    notice.className = "notice";
    notice.textContent = "講義はまだ登録されていません。";
    lectureList.append(notice);
    return;
  }

  for (const lecture of lectures) {
    lectureList.append(createLectureCard(lecture));
  }
}

loadCourse().catch((error) => {
  lectureList.replaceChildren();
  const notice = document.createElement("div");
  notice.className = "notice";
  notice.textContent = error.message;
  lectureList.append(notice);
});
