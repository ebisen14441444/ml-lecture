const dynamicSupplementList = document.querySelector("#dynamic-supplements");
const dynamicCourseList = document.querySelector("#dynamic-courses");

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

  const response = await fetch("/api/public/supplements");
  if (!response.ok) {
    return;
  }

  const materials = await response.json();
  for (const material of materials) {
    dynamicSupplementList.append(createSupplementCard(material));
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
  for (const label of [
    course.year,
    course.startDate && course.endDate ? `${course.startDate} - ${course.endDate}` : "",
    course.totalLectures ? `全${course.totalLectures}回` : "",
    `${course.lectureCount} lectures`,
    `${course.materialCount} materials`,
  ]) {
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

  const response = await fetch("/api/public/courses");
  if (!response.ok) {
    return;
  }

  const courses = await response.json();
  if (courses.length === 0) {
    return;
  }

  dynamicCourseList.replaceChildren();
  for (const course of courses) {
    dynamicCourseList.append(createCourseCard(course));
  }
}

loadPublicSupplements();
loadPublicCourses();
