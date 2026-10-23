import { fetchPublicJson, courseLabels, showNotice, showLoadError } from "./public-ui.js?v=20261023-registration-v2";

const dynamicSupplementList = document.querySelector("#dynamic-supplements");
const dynamicCourseList = document.querySelector("#dynamic-courses");
const supplementStatus = document.querySelector("#supplement-status");

function createSupplementCard(material) {
  const card = document.createElement("a");
  card.className = "material-card";
  card.href = material.downloadUrl;
  card.target = "_blank";
  card.rel = "noopener noreferrer";

  const kicker = document.createElement("span");
  kicker.className = "card-kicker";
  kicker.textContent = material.materialType.toUpperCase();
  card.append(kicker);

  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = material.title;
  card.append(title);

  if (material.note) {
    const note = document.createElement("p");
    note.className = "card-text";
    note.textContent = material.note;
    card.append(note);
  }

  const meta = document.createElement("span");
  meta.className = "card-meta";
  const pill = document.createElement("span");
  pill.className = "pill";
  pill.textContent = material.externalUrl ? "URL" : material.fileName;
  meta.append(pill);
  card.append(meta);

  return card;
}

async function loadPublicSupplements() {
  if (!dynamicSupplementList) {
    return;
  }

  dynamicSupplementList.querySelectorAll("[data-dynamic]").forEach((card) => card.remove());
  showNotice(supplementStatus, "追加の補足資料を読み込んでいます。");
  supplementStatus.setAttribute("aria-busy", "true");
  try {
    const materials = await fetchPublicJson("/api/public/supplements");
    if (!Array.isArray(materials)) throw new Error("Invalid materials");
    const cards = materials.map((material) => {
      const card = createSupplementCard(material);
      card.dataset.dynamic = "true";
      return card;
    });
    dynamicSupplementList.append(...cards);
    supplementStatus.replaceChildren();
  } catch (error) {
    showLoadError(supplementStatus, error, loadPublicSupplements);
  } finally {
    supplementStatus.setAttribute("aria-busy", "false");
  }
}

function createCourseCard(course) {
  const card = document.createElement("a");
  card.className = "year-card";
  card.href = course.href || `/course?id=${encodeURIComponent(course.id)}`;

  const kicker = document.createElement("span");
  kicker.className = "card-kicker";
  kicker.textContent = "Course";
  card.append(kicker);

  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = course.title;
  card.append(title);

  if (course.description) {
    const description = document.createElement("p");
    description.className = "card-text";
    description.textContent = course.description;
    card.append(description);
  }

  const meta = document.createElement("span");
  meta.className = "card-meta";
  for (const label of [course.year, ...courseLabels(course)]) {
    if (!label) {
      continue;
    }
    const pill = document.createElement("span");
    pill.className = "pill";
    pill.textContent = label;
    meta.append(pill);
  }
  card.append(meta);

  return card;
}

async function loadPublicCourses() {
  if (!dynamicCourseList) {
    return;
  }

  showNotice(dynamicCourseList, "講習会を読み込んでいます。");
  dynamicCourseList.setAttribute("aria-busy", "true");
  try {
    const courses = await fetchPublicJson("/api/public/courses");
    if (!Array.isArray(courses)) throw new Error("Invalid courses");
    if (courses.length === 0) {
      showNotice(dynamicCourseList, "現在公開されている講習会はありません。");
      return;
    }
    dynamicCourseList.replaceChildren(...courses.map(createCourseCard));
  } catch (error) {
    showLoadError(dynamicCourseList, error, loadPublicCourses);
  } finally {
    dynamicCourseList.setAttribute("aria-busy", "false");
  }
}

loadPublicSupplements();
loadPublicCourses();
