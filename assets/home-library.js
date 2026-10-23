const naturalOrder = new Intl.Collator("ja", { numeric: true });

function text(value) {
  return String(value ?? "");
}

function searchText(value) {
  return text(value).normalize("NFKC").toLocaleLowerCase("ja");
}

function archiveYear(course) {
  return text(course.year).trim();
}

function compareStableIds(left, right) {
  const a = text(left.id);
  const b = text(right.id);
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareYears(left, right) {
  const a = left.normalize("NFKC");
  const b = right.normalize("NFKC");
  const aIsNumber = /^\d+$/.test(a);
  const bIsNumber = /^\d+$/.test(b);
  if (aIsNumber && bIsNumber) {
    const difference = Number(b) - Number(a);
    if (difference) return difference;
  } else if (aIsNumber !== bIsNumber) {
    return aIsNumber ? -1 : 1;
  }
  return naturalOrder.compare(a, b) || (left < right ? -1 : left > right ? 1 : 0);
}

function dateOrder(course) {
  return text(course.startDate).trim().normalize("NFKC") || archiveYear(course).normalize("NFKC");
}

function compareArchives(left, right, sort) {
  if (sort === "name") {
    return naturalOrder.compare(text(left.title).normalize("NFKC"), text(right.title).normalize("NFKC")) ||
      compareStableIds(left, right);
  }
  const direction = sort === "old" ? 1 : -1;
  const byDate = naturalOrder.compare(dateOrder(left), dateOrder(right));
  const byCreation = naturalOrder.compare(text(left.createdAt), text(right.createdAt));
  return direction * (byDate || byCreation) || compareStableIds(left, right);
}

export function getArchiveYears(courses) {
  return [...new Set(courses
    .filter((course) => course.homeSection !== "event")
    .map(archiveYear)
    .filter(Boolean))].sort(compareYears);
}

export function selectHomeCourses(courses, { query = "", year = "", sort = "new" } = {}) {
  const terms = searchText(query).trim().split(/\s+/u).filter(Boolean);
  const selectedYear = text(year).trim();
  const events = [];
  const archives = [];

  for (const course of courses) {
    const searchable = searchText([course.title, course.description, course.year].map(text).join(" "));
    if (!terms.every((term) => searchable.includes(term))) continue;
    if (course.homeSection === "event") {
      events.push(course);
    } else if (!selectedYear || archiveYear(course) === selectedYear) {
      archives.push(course);
    }
  }

  archives.sort((left, right) => compareArchives(left, right, sort));
  return { events, archives };
}
