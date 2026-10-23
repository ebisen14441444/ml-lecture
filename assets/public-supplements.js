import { fetchPublicJson, showNotice, showLoadError } from "./public-ui.js?v=20261023-home-v1";
import { getArchiveYears, selectHomeCourses } from "./home-library.js?v=20261023-home-v1";

const supplementList = document.querySelector("#dynamic-supplements");
const supplementStatus = document.querySelector("#supplement-status");
const eventList = document.querySelector("#dynamic-events");
const archiveList = document.querySelector("#dynamic-courses");
const libraryStatus = document.querySelector("#library-status");
const search = document.querySelector("#event-search");
const yearPicker = document.querySelector("#archive-years");
const sortPicker = document.querySelector("#archive-sort");
const eventCount = document.querySelector("#event-count");
const archiveCount = document.querySelector("#archive-count");
let courses = [];
let selectedYear = "";
let libraryLoaded = false;

function createIcon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.classList.add("ml-icon");
  for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(key, value);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", name === "book"
    ? "M12 6v15M3 4h5a4 4 0 0 1 4 2 4 4 0 0 1 4-2h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3Z"
    : name === "open" ? "M6 18 18 6M6 6h12v12" : "M4 12h16m-6-6 6 6-6 6");
  svg.append(path);
  return svg;
}

function createMeta(course) {
  const meta = document.createElement("span");
  if (course.href && !(course.lectureCount ?? course.totalLectures ?? 0) && !course.materialCount) {
    meta.className = "ml-archive-note";
    meta.textContent = "Archive";
    return meta;
  }
  meta.className = "ml-counts";
  const lectures = document.createElement("span");
  lectures.textContent = `${course.lectureCount ?? course.totalLectures ?? 0} 講義`;
  const separator = document.createElement("span");
  separator.className = "ml-meta-separator";
  separator.setAttribute("aria-hidden", "true");
  const materials = document.createElement("span");
  materials.textContent = `${course.materialCount ?? 0} 資料`;
  meta.append(lectures, separator, materials);
  return meta;
}

function createCourseCard(course, isEvent) {
  const card = document.createElement("a");
  card.className = isEvent ? "ml-ongoing-card" : "ml-event-card";
  card.href = course.href || `/course?id=${encodeURIComponent(course.id)}`;
  if (isEvent) {
    const symbol = document.createElement("span");
    symbol.className = "ml-card-symbol";
    symbol.append(createIcon("book"));
    const open = document.createElement("span");
    open.className = "ml-open";
    open.append(createIcon("open"));
    card.append(symbol, open);
  } else {
    const date = document.createElement("span");
    date.className = "ml-card-date";
    const year = document.createElement("span");
    year.className = "ml-year";
    year.textContent = course.year;
    date.append(year);
    if (course.startDate) {
      const startDate = document.createElement("time");
      startDate.dateTime = course.startDate;
      startDate.textContent = course.startDate.replaceAll("-", ".");
      date.append(startDate);
    }
    card.append(date);
  }
  const title = document.createElement("h3");
  title.textContent = course.title;
  card.append(title);
  if (isEvent) {
    card.append(createMeta(course));
  } else {
    const footer = document.createElement("span");
    footer.className = "ml-event-card-footer";
    footer.append(createMeta(course), createIcon("arrow"));
    card.append(footer);
  }
  return card;
}

function renderCourses() {
  const { events, archives } = selectHomeCourses(courses, { query: search.value, year: selectedYear, sort: sortPicker.value });
  eventList.replaceChildren(...events.map((course) => createCourseCard(course, true)));
  archiveList.replaceChildren(...archives.map((course) => createCourseCard(course, false)));
  if (!events.length) showNotice(eventList, search.value.trim() ? "該当するイベントはありません。" : "Eventはまだ登録されていません。");
  if (!archives.length) showNotice(archiveList, search.value.trim() || selectedYear ? "該当するイベントはありません。" : "Archiveはまだ登録されていません。");
  eventCount.textContent = `${events.length}件`;
  archiveCount.textContent = `${archives.length}件`;
  libraryStatus.textContent = search.value.trim() || selectedYear ? `Event ${events.length}件・Archive ${archives.length}件` : "";
  libraryStatus.classList.toggle("ml-result-status", Boolean(libraryStatus.textContent));
}

function renderYears() {
  yearPicker.replaceChildren();
  for (const year of ["", ...getArchiveYears(courses)]) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.year = year;
    button.textContent = year || "すべて";
    button.setAttribute("aria-pressed", String(selectedYear === year));
    button.addEventListener("click", () => {
      selectedYear = year;
      yearPicker.querySelectorAll("button").forEach((choice) => choice.setAttribute("aria-pressed", String(choice.dataset.year === year)));
      renderCourses();
    });
    yearPicker.append(button);
  }
}

async function loadPublicCourses() {
  libraryLoaded = false;
  search.disabled = true;
  sortPicker.disabled = true;
  yearPicker.querySelectorAll("button").forEach((button) => { button.disabled = true; });
  eventList.setAttribute("aria-busy", "true");
  archiveList.setAttribute("aria-busy", "true");
  libraryStatus.classList.remove("ml-result-status");
  libraryStatus.replaceChildren();
  showNotice(eventList, "イベントを読み込んでいます。");
  archiveList.replaceChildren();
  try {
    const result = await fetchPublicJson("/api/public/courses");
    if (!Array.isArray(result)) throw new Error("Invalid courses");
    courses = result;
    if (!getArchiveYears(courses).includes(selectedYear)) selectedYear = "";
    renderYears();
    renderCourses();
    search.disabled = false;
    sortPicker.disabled = false;
    libraryLoaded = true;
  } catch (error) {
    eventList.replaceChildren();
    eventCount.textContent = "";
    archiveCount.textContent = "";
    showLoadError(libraryStatus, error, loadPublicCourses);
  } finally {
    eventList.setAttribute("aria-busy", "false");
    archiveList.setAttribute("aria-busy", "false");
  }
}

function createSupplementCard(material) {
  const card = document.createElement("a");
  card.className = "ml-resource";
  card.href = material.downloadUrl;
  card.target = "_blank";
  card.rel = "noopener noreferrer";
  card.dataset.dynamic = "true";
  const type = document.createElement("span");
  type.className = "ml-resource-kind";
  type.textContent = material.materialType.toUpperCase();
  const title = document.createElement("strong");
  title.textContent = material.title;
  const meta = document.createElement("span");
  meta.className = "ml-resource-bottom";
  const source = document.createElement("span");
  source.textContent = material.externalUrl ? "URL" : material.fileName;
  meta.append(source, createIcon("open"));
  card.append(type, title, meta);
  return card;
}

async function loadPublicSupplements() {
  supplementList.querySelectorAll("[data-dynamic]").forEach((card) => card.remove());
  supplementStatus.setAttribute("aria-busy", "true");
  try {
    const materials = await fetchPublicJson("/api/public/supplements");
    if (!Array.isArray(materials)) throw new Error("Invalid materials");
    supplementList.append(...materials.map(createSupplementCard));
    supplementStatus.replaceChildren();
  } catch (error) {
    showLoadError(supplementStatus, error, loadPublicSupplements);
  } finally {
    supplementStatus.setAttribute("aria-busy", "false");
  }
}

search.addEventListener("input", renderCourses);
sortPicker.addEventListener("change", renderCourses);
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && libraryLoaded && !event.ctrlKey && !event.metaKey && !event.altKey &&
      !event.target.closest("input, textarea, select, [contenteditable]")) {
    event.preventDefault();
    search.focus();
  }
});

loadPublicCourses();
loadPublicSupplements();
