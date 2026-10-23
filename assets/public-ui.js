export class PublicRequestError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

export async function fetchPublicJson(url, { timeoutMs = 15000 } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (response.status === 401) {
      throw new PublicRequestError("ログインの有効期限が切れました。もう一度ログインしてください。", 401);
    }
    if (response.status === 404) {
      throw new PublicRequestError("講習会が見つからないか、公開されていません。", 404);
    }
    if (!response.ok) {
      throw new PublicRequestError("資料情報を読み込めませんでした。時間をおいて再試行してください。", response.status);
    }
    return await response.json();
  } catch (error) {
    if (error instanceof PublicRequestError) throw error;
    throw new PublicRequestError(controller.signal.aborted
      ? "読み込みに時間がかかっています。通信状況を確認して再試行してください。"
      : "資料情報を読み込めませんでした。通信状況を確認して再試行してください。");
  } finally {
    clearTimeout(timeout);
  }
}

export function courseLabels(course) {
  const period = course.startDate && course.endDate
    ? `${course.startDate} 〜 ${course.endDate}`
    : course.startDate ? `${course.startDate} 〜` : course.endDate ? `〜 ${course.endDate}` : "";
  const lectureCount = course.lectureCount ?? course.totalLectures ?? 0;
  return [
    period,
    `全${lectureCount}回`,
    `資料 ${course.materialCount ?? 0}件`,
  ].filter(Boolean);
}

export function formatLectureNumber(lecture, course = {}) {
  if (lecture.displayLabel) return lecture.displayLabel;
  const format = course.lectureNumberFormat || "第{n}回";
  return format.replaceAll("{n}", String(lecture.lectureNo));
}

export function formatLectureTitle(lecture, course = {}) {
  return [formatLectureNumber(lecture, course), lecture.title].filter(Boolean).join(" ");
}

export function formatFileSize(bytes) {
  if (bytes <= 0 || !Number.isFinite(bytes)) return "";
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function showNotice(container, message) {
  const notice = document.createElement("div");
  notice.className = "notice";
  const text = document.createElement("p");
  text.textContent = message;
  notice.append(text);
  container.replaceChildren(notice);
  return notice;
}

export function showLoadError(container, error, retry) {
  const notice = showNotice(container, error instanceof PublicRequestError
    ? error.message : "資料情報を読み込めませんでした。もう一度お試しください。");
  const actions = document.createElement("div");
  actions.className = "notice-actions";
  if (error.status === 401) {
    const link = document.createElement("a");
    link.className = "primary-button";
    link.textContent = "traQで再ログイン";
    const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    link.href = `/api/auth/login?return_to=${encodeURIComponent(returnTo)}`;
    actions.append(link);
  } else if (error.status !== 404) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary-button";
    button.textContent = "再試行";
    button.addEventListener("click", () => {
      button.disabled = true;
      retry();
    });
    actions.append(button);
  }
  if (window.location.pathname !== "/") {
    const link = document.createElement("a");
    link.href = "/#courses";
    link.textContent = "講習会一覧に戻る";
    actions.append(link);
  }
  notice.append(actions);
}
