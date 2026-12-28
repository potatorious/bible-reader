const bible = window.BIBLE_DATA;

if (!bible) {
  throw new Error("BIBLE_DATA is not loaded. Check bible-data.js script order.");
}

const STORAGE_KEY = "bible-reader";
const RECORDS_KEY = "bible-reader-records";
const SCALES = [0.8, 1, 1.2, 1.45, 1.75];
const DEFAULT_SCALE_INDEX = 1;
const THEMES = { light: "밝게", dark: "어둡게", auto: "기기대로" };
const SPEEDS = { slow: 0.65, normal: 0.75, fast: 0.9 };
const SPEED_NAMES = { slow: "천천히", normal: "보통", fast: "빠르게" };
const PAUSE_AFTER_TITLE = 700; // 제목과 말씀 사이의 쉼(ms)
const PAUSE_BETWEEN_VERSES = 600; // 절과 절 사이의 쉼(ms)
const READING_TOP = 12; // 지금 절이 놓이는 높이(px). 절이 바뀌어도 눈은 같은 자리를 본다.
const OLD_TESTAMENT_BOOKS = 39;
// 성경책 차례의 갈래. 각 갈래가 시작하는 책을 적는다.
const BOOK_GROUPS = {
  GEN: "율법서",
  JOS: "역사서",
  JOB: "시가서",
  ISA: "대선지서",
  HOS: "소선지서",
  MAT: "복음서",
  ACT: "역사서",
  ROM: "바울서신",
  HEB: "일반서신",
  REV: "예언서"
};

const state = {
  version: "kor",
  bookId: "GEN",
  chapter: "1",
  verse: "1",
  scaleIndex: DEFAULT_SCALE_INDEX,
  theme: "auto",
  speed: "normal"
};

const elements = {
  whereButton: document.querySelector("#where-button"),
  bookmarkButton: document.querySelector("#bookmark-button"),
  settingsButton: document.querySelector("#settings-button"),
  reader: document.querySelector("#reader"),
  page: document.querySelector("#page"),
  prevButton: document.querySelector("#prev-button"),
  listenButton: document.querySelector("#listen-button"),
  nextButton: document.querySelector("#next-button"),
  announcer: document.querySelector("#announcer"),
  picker: document.querySelector("#picker"),
  pickerTitle: document.querySelector("#picker-title"),
  pickerBack: document.querySelector("#picker-back"),
  pickerClose: document.querySelector("#picker-close"),
  pickerBody: document.querySelector("#picker-body"),
  settings: document.querySelector("#settings"),
  settingsClose: document.querySelector("#settings-close"),
  settingsBody: document.querySelector("#settings-body")
};

Object.entries(elements).forEach(([name, element]) => {
  if (!element) {
    throw new Error(`Missing element: ${name}`);
  }
});

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

/* ---------- 본문 찾기 ---------- */

function isKorean() {
  return bible.versions[state.version].language === "ko";
}

function getBook(bookId = state.bookId) {
  return bible.books.find((book) => book.id === bookId);
}

function bookName(bookId = state.bookId) {
  const book = getBook(bookId);
  return isKorean() ? book.koName : book.enName;
}

function chapterNumbers(bookId = state.bookId, version = state.version) {
  return Object.keys(bible.text[version][bookId]);
}

function versesOf(bookId = state.bookId, chapter = state.chapter, version = state.version) {
  return bible.text[version][bookId][chapter] || [];
}

function verseIndex() {
  return versesOf().findIndex((entry) => entry.number === state.verse);
}

function chapterUnit(bookId = state.bookId) {
  return bookId === "PSA" ? "편" : "장";
}

function chapterLabel(bookId = state.bookId, chapter = state.chapter) {
  return isKorean()
    ? `${bookName(bookId)} ${chapter}${chapterUnit(bookId)}`
    : `${bookName(bookId)} ${chapter}`;
}

// 묶어서 번역한 절은 "8–9"처럼 적는다.
function verseLabel(entry) {
  return entry.endNumber ? `${entry.number}–${entry.endNumber}` : entry.number;
}

// 고른 번역에 그 절이 없으면 가장 가까운 앞쪽 절을 찾는다.
function findVerse({ bookId, chapter, verse }) {
  const verses = versesOf(bookId, chapter);
  return verses.filter((entry) => Number(entry.number) <= Number(verse)).at(-1) || verses[0];
}

function referenceLabel(reference = state) {
  const chapter = chapterLabel(reference.bookId, reference.chapter);
  const verse = verseLabel(findVerse(reference));
  return isKorean() ? `${chapter} ${verse}절` : `${chapter}:${verse}`;
}

// "(없음)"만 있는 절은 안내를 대신 읽어 준다.
function spokenText() {
  const { text, note } = versesOf()[verseIndex()];
  return note && text === "(없음)" ? note : text;
}

// 고른 번역에 없는 절이면 가장 가까운 앞쪽 절로 맞춘다.
function normalizeReference() {
  if (!getBook()) {
    state.bookId = "GEN";
  }

  const chapters = chapterNumbers();
  if (!chapters.includes(state.chapter)) {
    state.chapter = chapters.filter((chapter) => Number(chapter) <= Number(state.chapter)).at(-1) || chapters[0];
  }

  if (verseIndex() < 0) {
    const numbers = versesOf().map((entry) => entry.number);
    state.verse = numbers.filter((number) => Number(number) <= Number(state.verse)).at(-1) || numbers[0];
  }
}

function neighborReference(delta) {
  const nextVerse = versesOf()[verseIndex() + delta];
  if (nextVerse) {
    return { bookId: state.bookId, chapter: state.chapter, verse: nextVerse.number };
  }

  const chapters = chapterNumbers();
  let bookId = state.bookId;
  let chapter = chapters[chapters.indexOf(state.chapter) + delta];

  if (!chapter) {
    const book = bible.books[bible.books.indexOf(getBook()) + delta];
    if (!book) {
      return null;
    }
    bookId = book.id;
    chapter = chapterNumbers(bookId).at(delta > 0 ? 0 : -1);
  }

  return { bookId, chapter, verse: versesOf(bookId, chapter).at(delta > 0 ? 0 : -1).number };
}

/* ---------- 읽던 자리 저장 ---------- */

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 저장이 막힌 브라우저에서도 읽기는 그대로 된다.
  }
}

function restoreState() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    // 저장된 값을 읽을 수 없으면 처음 상태로 시작한다.
  }

  if (!saved || typeof saved !== "object") {
    return;
  }

  if (Object.hasOwn(bible.versions, saved.version)) {
    state.version = saved.version;
  }
  if (getBook(saved.bookId)) {
    state.bookId = saved.bookId;
    state.chapter = String(saved.chapter);
    state.verse = String(saved.verse);
  }
  if (SCALES[saved.scaleIndex]) {
    state.scaleIndex = saved.scaleIndex;
  }
  if (Object.hasOwn(THEMES, saved.theme)) {
    state.theme = saved.theme;
  }
  if (Object.hasOwn(SPEEDS, saved.speed)) {
    state.speed = saved.speed;
  }
}

/* ---------- 책갈피와 읽은 장 ---------- */

// 이 기기의 브라우저에만 저장한다. 읽던 자리와 달리 바뀔 때만 쓴다.
let records = { bookmarks: [], readChapters: [] };

// 다른 탭에서 바꾼 것을 덮어쓰지 않도록 고치기 전에 다시 읽는다.
function loadRecords() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(RECORDS_KEY));
  } catch {
    // 읽을 수 없으면 지금 화면에 있는 기록을 그대로 쓴다.
  }
  if (!saved || !Array.isArray(saved.bookmarks) || !Array.isArray(saved.readChapters)) {
    return;
  }

  const exists = (bookId, chapter) => Boolean(getBook(bookId)) && Object.hasOwn(bible.text.kor[bookId], chapter);
  records = {
    bookmarks: saved.bookmarks.filter((mark) => mark && exists(mark.bookId, mark.chapter) && Number(mark.verse) > 0),
    readChapters: saved.readChapters.filter((key) => typeof key === "string" && exists(...key.split("/")))
  };
}

function changeRecords(change) {
  loadRecords();
  change();
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch {
    // 저장이 막힌 브라우저에서는 창을 닫을 때까지만 기억한다.
  }
}

function isSameVerse(a, b) {
  return a.bookId === b.bookId && a.chapter === b.chapter && findVerse(a) === findVerse(b);
}

function isBookmarked(reference) {
  return records.bookmarks.some((mark) => isSameVerse(mark, reference));
}

function toggleBookmark({ bookId, chapter, verse }) {
  const reference = { bookId, chapter, verse };
  changeRecords(() => {
    if (isBookmarked(reference)) {
      records.bookmarks = records.bookmarks.filter((mark) => !isSameVerse(mark, reference));
    } else {
      records.bookmarks.unshift(reference);
    }
  });
}

function isRead(bookId, chapter) {
  return records.readChapters.includes(`${bookId}/${chapter}`);
}

function setRead(bookId, chapter, read) {
  if (isRead(bookId, chapter) === read) {
    return;
  }
  const key = `${bookId}/${chapter}`;
  changeRecords(() => {
    records.readChapters = records.readChapters.filter((saved) => saved !== key);
    if (read) {
      records.readChapters.push(key);
    }
  });
}

/* ---------- 화면 그리기 ---------- */

let renderedChapter = "";

function renderChapter() {
  const key = `${state.version}/${state.bookId}/${state.chapter}`;
  if (key === renderedChapter) {
    return;
  }
  renderedChapter = key;

  const { page } = elements;
  page.lang = bible.versions[state.version].language;
  page.replaceChildren(createElement("h1", "", chapterLabel()));

  versesOf().forEach((entry) => {
    if (entry.title) {
      page.append(createElement("p", "psalm-title", entry.title));
    }

    const verse = createElement("p", "verse");
    verse.dataset.verse = entry.number;
    verse.append(createElement("span", "verse-number", verseLabel(entry)), createElement("span", "", entry.text));
    if (entry.note) {
      verse.append(createElement("span", "verse-note", entry.note));
    }
    page.append(verse);
  });

  page.append(chapterEnd());
}

// 장 끝: 다 읽었다는 표시는 말없이 하지 않고 읽는 사람이 직접 누른다.
function chapterEnd() {
  const end = createElement("div", "chapter-end");
  end.lang = "ko";
  const button = createElement("button", "key read-button");
  button.type = "button";
  button.addEventListener("click", () => {
    setRead(state.bookId, state.chapter, !isRead(state.bookId, state.chapter));
    renderMarks();
  });
  end.append(createElement("p", "", `${chapterLabel()} 끝`), button);
  return end;
}

// 책갈피와 읽은 표시만 다시 그린다. 보던 자리는 움직이지 않는다.
function renderMarks() {
  const { page, bookmarkButton } = elements;
  page.querySelectorAll(".verse").forEach((verse) => {
    verse.classList.toggle(
      "is-bookmarked",
      isBookmarked({ bookId: state.bookId, chapter: state.chapter, verse: verse.dataset.verse })
    );
  });

  const marked = isBookmarked(state);
  bookmarkButton.textContent = marked ? "꽂음" : "책갈피";
  bookmarkButton.classList.toggle("is-marked", marked);
  bookmarkButton.setAttribute("aria-label", `${referenceLabel()}에 책갈피 ${marked ? "빼기" : "꽂기"}`);

  const read = isRead(state.bookId, state.chapter);
  const readButton = page.querySelector(".read-button");
  readButton.textContent = read ? "✓ 다 읽음" : "다 읽었어요";
  readButton.setAttribute("aria-pressed", String(read));
}

function currentVerseElement() {
  return elements.page.querySelector(".is-current");
}

// 장 끝쪽 절도 맨 위까지 올라올 수 있게, 모자란 만큼만 아래 여백을 더한다.
// 글자가 화면에 비해 크면 절 번호를 옆이 아니라 위에 둔다. 한 줄에 열한 글자가 못 들어갈 때다.
function fitNumbers() {
  const { reader, page } = elements;
  const { fontSize, paddingLeft, paddingRight } = getComputedStyle(page);
  const width = reader.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
  page.classList.toggle("is-roomy", width < parseFloat(fontSize) * 10.7);
}

function fitBottomSpace() {
  const { reader, page } = elements;
  fitNumbers();
  page.style.paddingBottom = "";
  if (verseIndex() === 0) {
    return;
  }
  const verseTop = currentVerseElement().getBoundingClientRect().top;
  const contentBottom = page.lastElementChild.getBoundingClientRect().bottom;
  const needed = Math.ceil(reader.clientHeight - READING_TOP - (contentBottom - verseTop));
  if (needed > parseFloat(getComputedStyle(page).paddingBottom)) {
    page.style.paddingBottom = `${needed}px`;
  }
}

// 지금 절을 자리에 맞춘 때의 모습. 본문 높이는 그대로인데 위치만 달라지면 읽는 분이 움직인 것이다.
let placed = { top: 0, height: 0 };
let hasMoved = false;

function rememberPlace() {
  const { scrollTop, scrollHeight } = elements.reader;
  placed = { top: scrollTop, height: scrollHeight };
  hasMoved = false;
}

function noticeMove() {
  const { scrollTop, scrollHeight } = elements.reader;
  if (scrollHeight === placed.height && Math.abs(scrollTop - placed.top) > 2) {
    hasMoved = true;
  }
}

function scrollToCurrentVerse() {
  const { reader } = elements;
  fitBottomSpace();
  if (verseIndex() === 0) {
    reader.scrollTop = 0; // 첫 절은 장 제목과 함께 보여 준다.
    rememberPlace();
    return;
  }
  const offset = currentVerseElement().getBoundingClientRect().top - reader.getBoundingClientRect().top;
  reader.scrollTop += offset - READING_TOP;
  rememberPlace();
}

// 손으로 내려 읽어서 지금 절이 화면 밖으로 나가면, 보고 있는 절을 지금 절로 삼는다.
// 그 절은 보이던 자리에 그대로 둔다.
function followReading() {
  if (isListening) {
    return;
  }
  const { reader, page } = elements;
  const view = reader.getBoundingClientRect();
  const current = currentVerseElement().getBoundingClientRect();
  if (current.bottom > view.top + READING_TOP && current.top < view.bottom - READING_TOP) {
    return;
  }

  const verses = [...page.querySelectorAll(".verse")];
  const seen = verses.filter((verse) => {
    const box = verse.getBoundingClientRect();
    return box.bottom > view.top + READING_TOP && box.top < view.bottom - READING_TOP;
  });
  const target = seen.find((verse) => verse.getBoundingClientRect().top >= view.top) || seen[0];
  if (!target) {
    return;
  }

  // 장 끝까지 내렸으면 "다 읽었어요" 버튼이 밀려나지 않게 장 끝을 붙잡아 둔다.
  const end = page.querySelector(".chapter-end");
  const anchor = end.getBoundingClientRect().bottom <= view.bottom ? end : target;
  const before = anchor.getBoundingClientRect().top;
  state.verse = target.dataset.verse;
  renderReference();
  fitBottomSpace();
  reader.scrollTop += anchor.getBoundingClientRect().top - before;
  updateMoreLine();
  saveState();
}

function updateMoreLine() {
  const { reader, page } = elements;
  const contentBottom = page.lastElementChild.getBoundingClientRect().bottom;
  reader.classList.toggle("has-more", contentBottom > reader.getBoundingClientRect().bottom + 4);
}

// 지금 절이 바뀔 때 달라지는 표시. 화면을 움직이지는 않는다.
function renderReference() {
  elements.page.querySelectorAll(".verse").forEach((verse) => {
    const isCurrent = verse.dataset.verse === state.verse;
    verse.classList.toggle("is-current", isCurrent);
    if (isCurrent) {
      verse.setAttribute("aria-current", "true");
    } else {
      verse.removeAttribute("aria-current");
    }
  });

  elements.whereButton.textContent = referenceLabel();
  elements.whereButton.setAttribute("aria-label", `${referenceLabel()}, 다른 곳 고르기`);
  elements.prevButton.disabled = !neighborReference(-1);
  elements.nextButton.disabled = !neighborReference(1);
  elements.nextButton.textContent = nextLabel();
  renderMarks();
}

function nextLabel() {
  const next = neighborReference(1);
  if (!next || (next.bookId === state.bookId && next.chapter === state.chapter)) {
    return "다음 절";
  }
  return next.bookId === state.bookId ? `다음 ${chapterUnit()}` : "다음 책";
}

function render() {
  normalizeReference();
  renderChapter();
  renderReference();

  document.documentElement.style.setProperty("--scale", SCALES[state.scaleIndex]);
  elements.page.classList.toggle("is-listening", isListening);
  elements.listenButton.textContent = isListening ? "멈춤" : "듣기";
  elements.listenButton.classList.toggle("is-on", isListening);

  scrollToCurrentVerse();
  updateMoreLine();
  saveState();
}

function goTo(reference) {
  stopListening();
  Object.assign(state, reference);
  render();
  elements.announcer.textContent = `${referenceLabel()}. ${spokenText()}`;
}

// 손으로 내린 직후에 누르면 아직 지금 절이 옮겨지지 않았을 수 있어, 버튼마다 먼저 맞춘다.
function move(delta) {
  followReading();
  const reference = neighborReference(delta);
  if (reference) {
    goTo(reference);
  }
}

function markHere() {
  followReading();
  toggleBookmark(state);
  renderMarks();
  elements.announcer.textContent = `${referenceLabel()} 책갈피를 ${isBookmarked(state) ? "꽂았습니다" : "뺐습니다"}.`;
}

/* ---------- 듣기 ---------- */

const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
let isListening = false;
let wakeLock = null;

// 듣는 동안 화면이 저절로 꺼지면 소리도 끊길 수 있어 켜 둔다. 지원하지 않는 브라우저에서는 그냥 듣는다.
async function keepScreenOn() {
  try {
    const lock = await navigator.wakeLock?.request("screen");
    wakeLock?.release();
    wakeLock = lock;
    if (!isListening) {
      letScreenSleep();
    }
  } catch {
    // 배터리 절약 중처럼 브라우저가 거절할 때가 있다.
  }
}

function letScreenSleep() {
  wakeLock?.release();
  wakeLock = null;
}

let speechRunId = 0;
let currentUtterance = null; // 읽는 도중 사라지지 않도록 붙잡아 둔다.

const sinoKoreanDigits = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];

function numberToSinoKorean(value) {
  let remaining = Number(value);
  let spoken = "";
  [
    [100, "백"],
    [10, "십"]
  ].forEach(([unit, label]) => {
    const digit = Math.floor(remaining / unit);
    if (digit > 0) {
      spoken += `${digit > 1 ? sinoKoreanDigits[digit] : ""}${label}`;
      remaining %= unit;
    }
  });
  return `${spoken}${sinoKoreanDigits[remaining]}`;
}

// 장 처음부터 들을 때는 "시편 이십삼 편"까지만 읽는다.
function spokenReference() {
  const isStart = verseIndex() === 0;
  if (isKorean()) {
    const chapter = `${bookName()} ${numberToSinoKorean(state.chapter)} ${chapterUnit()}`;
    return isStart ? `${chapter}.` : `${chapter} ${numberToSinoKorean(state.verse)} 절.`;
  }
  const chapter = `${bookName()} chapter ${state.chapter}`;
  return isStart ? `${chapter}.` : `${chapter} verse ${state.verse}.`;
}

function preferredVoice(language) {
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((voice) => voice.lang.replace("_", "-") === language) ||
    voices.find((voice) => voice.lang.toLowerCase().startsWith(language.slice(0, 2))) ||
    null
  );
}

// 화면보다 긴 절은 읽는 곳을 따라 내려간다. 위치를 알려 주지 않는 음성에서는 움직이지 않는다.
function followSpeech(ratio) {
  const { reader } = elements;
  const verse = currentVerseElement();
  if (verse.offsetHeight <= reader.clientHeight - READING_TOP * 2) {
    return;
  }

  const view = reader.getBoundingClientRect();
  const box = verse.getBoundingClientRect();
  const spokenAt = box.top + box.height * ratio - view.top;
  if (spokenAt > reader.clientHeight * 0.6) {
    const toSpoken = spokenAt - reader.clientHeight * 0.35;
    const toVerseEnd = box.bottom - view.bottom + READING_TOP;
    reader.scrollTop += Math.max(0, Math.min(toSpoken, toVerseEnd));
  }
}

// 한 덩어리를 읽는다. 그사이 멈추거나 다른 것을 읽기 시작했으면 이어지는 일은 하지 않는다.
function speak(text, { onEnd, onError = onEnd, onProgress }) {
  const runId = speechRunId;
  const language = isKorean() ? "ko-KR" : "en-US";
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language;
  utterance.voice = preferredVoice(language);
  utterance.rate = SPEEDS[state.speed];

  const ifCurrent = (action) => (event) => {
    if (runId === speechRunId) {
      action?.(event);
    }
  };
  utterance.onboundary = ifCurrent((event) => onProgress?.(event.charIndex / text.length));
  utterance.onend = ifCurrent(onEnd);
  utterance.onerror = ifCurrent(onError);

  currentUtterance = utterance;
  window.speechSynthesis.speak(utterance);
}

function afterPause(milliseconds, action) {
  const runId = speechRunId;
  window.setTimeout(() => {
    if (runId === speechRunId) {
      action();
    }
  }, milliseconds);
}

function finishListening() {
  stopListening();
  render();
}

function speakCurrentVerse() {
  speak(spokenText(), {
    onProgress: followSpeech,
    onError: finishListening,
    onEnd: () => {
      const nextVerse = versesOf()[verseIndex() + 1];
      if (nextVerse) {
        // 눈이 먼저 옮겨 가도록 다음 절을 보여 주고 나서 쉰다.
        state.verse = nextVerse.number;
        render();
        afterPause(PAUSE_BETWEEN_VERSES, speakCurrentVerse);
      } else {
        finishListening();
        elements.page.querySelector(".chapter-end").scrollIntoView({ block: "nearest" });
      }
    }
  });
}

function stopListening() {
  if (!isListening) {
    return;
  }
  isListening = false;
  letScreenSleep();
  speechRunId += 1;
  currentUtterance = null;
  window.speechSynthesis.cancel();
}

function toggleListening() {
  if (isListening) {
    stopListening();
    render();
    return;
  }

  followReading();
  isListening = true;
  keepScreenOn();
  render();
  window.speechSynthesis.cancel();
  speechRunId += 1;
  // 멈춘 직후 바로 말하면 무시하는 브라우저가 있어 한 박자 쉰다.
  afterPause(0, () => {
    speak(spokenReference(), {
      onEnd: () => afterPause(PAUSE_AFTER_TITLE, speakCurrentVerse),
      onError: finishListening
    });
  });
}

/* ---------- 읽을 곳 고르기 ---------- */

const picker = { step: "book", bookId: "", chapter: "", section: "old", bookmarks: [] };

function choiceButton(label, isCurrent, onClick) {
  const button = createElement("button", "key", label);
  button.type = "button";
  if (isCurrent) {
    button.setAttribute("aria-current", "true");
  }
  button.addEventListener("click", onClick);
  return button;
}

function toggleButton(label, isPressed, onClick) {
  const button = choiceButton(label, false, onClick);
  button.setAttribute("aria-pressed", String(isPressed));
  return button;
}

function choices(buttons, isNumbers = false) {
  const list = createElement("div", isNumbers ? "choices is-numbers" : "choices");
  list.append(...buttons);
  return list;
}

function showPickerStep(step, changes = {}) {
  Object.assign(picker, changes, { step, bookmarks: [...records.bookmarks] });
  renderPicker();
}

function finishPicking(verse) {
  elements.picker.close();
  goTo({ bookId: picker.bookId, chapter: picker.chapter, verse });
}

function bookButton(book) {
  const button = choiceButton(bookName(book.id), book.id === state.bookId, () => {
    const chapters = chapterNumbers(book.id);
    if (chapters.length === 1) {
      showPickerStep("verse", { bookId: book.id, chapter: chapters[0] });
    } else {
      showPickerStep("chapter", { bookId: book.id });
    }
  });

  const chapters = chapterNumbers(book.id);
  const readCount = chapters.filter((chapter) => isRead(book.id, chapter)).length;
  const unit = chapterUnit(book.id);
  const total = `${chapters.length}${unit}`;
  let progress = total;
  if (readCount > 0) {
    progress = readCount === chapters.length ? "✓ 다 읽음" : `${total} 중 ${readCount}${unit} 읽음`;
  }
  const label = createElement("span", readCount > 0 ? "progress is-started" : "progress", progress);
  label.lang = "ko";
  button.append(label);
  return button;
}

// 목록에서 뺀 책갈피는 창을 닫거나 다른 목록을 볼 때까지 남겨 두어 다시 꽂을 수 있게 한다.
function renderBookmarks() {
  if (picker.bookmarks.length === 0) {
    elements.pickerBody.append(
      createElement("p", "hint", "아직 꽂아 둔 책갈피가 없습니다. 말씀을 읽다가 화면 위의 ‘책갈피’를 누르면 여기에 모입니다.")
    );
    return;
  }

  const list = createElement("ul", "bookmarks");
  picker.bookmarks.forEach((mark) => {
    const label = referenceLabel(mark);
    const open = choiceButton(label, false, () => {
      elements.picker.close();
      goTo({ ...mark });
    });
    open.append(createElement("span", "preview", findVerse(mark).text));

    const toggle = choiceButton("", false, () => {
      toggleBookmark(mark);
      renderMarks();
      showToggle();
    });
    const showToggle = () => {
      const marked = isBookmarked(mark);
      toggle.textContent = marked ? "빼기" : "다시 꽂기";
      toggle.setAttribute("aria-label", `${label} 책갈피 ${toggle.textContent}`);
      open.classList.toggle("is-removed", !marked);
    };
    showToggle();

    const item = createElement("li");
    item.append(open, toggle);
    list.append(item);
  });
  elements.pickerBody.append(list);
}

function changeVersion(version) {
  state.version = version;
  render();
  showPickerStep("book");
}

function renderBookStep() {
  const versions = createElement("div", "segments");
  versions.append(
    ...Object.entries(bible.versions).map(([version, { language }]) =>
      toggleButton(language === "ko" ? "한국어 성경" : "영어 성경", version === state.version, () =>
        changeVersion(version)
      )
    )
  );

  const halves = createElement("div", "sections");
  halves.append(
    ...Object.entries({ old: "구약", new: "신약", bookmarks: "책갈피" }).map(([section, label]) =>
      toggleButton(label, picker.section === section, () => showPickerStep("book", { section }))
    )
  );

  // 목록을 내려도 언어와 구약, 신약, 책갈피는 늘 보인다.
  const tabs = createElement("div", "tabs");
  tabs.append(versions, halves);

  elements.pickerTitle.textContent = "어디를 읽을까요?";
  if (picker.section === "bookmarks") {
    elements.pickerBody.append(tabs);
    renderBookmarks();
    return;
  }

  const books = picker.section === "new"
    ? bible.books.slice(OLD_TESTAMENT_BOOKS)
    : bible.books.slice(0, OLD_TESTAMENT_BOOKS);

  const contents = createElement("div", "contents");
  books.forEach((book) => {
    if (BOOK_GROUPS[book.id]) {
      const list = createElement("div", "books");
      list.lang = bible.versions[state.version].language;
      contents.append(createElement("h3", "", BOOK_GROUPS[book.id]), list);
    }
    contents.lastElementChild.append(bookButton(book));
  });

  const { label, source } = bible.versions[state.version];
  elements.pickerBody.append(tabs, contents, createElement("p", "source", `${label} (${source})`));
}

function renderChapterStep() {
  elements.pickerTitle.textContent = `${bookName(picker.bookId)} 몇 ${chapterUnit(picker.bookId)}?`;
  const unit = chapterUnit(picker.bookId);
  elements.pickerBody.append(
    createElement("p", "hint", `‘다 읽었어요’를 누른 ${unit}에는 ✓가 붙습니다.`),
    choices(
      chapterNumbers(picker.bookId).map((chapter) => {
        const button = choiceButton(chapter, picker.bookId === state.bookId && chapter === state.chapter, () =>
          showPickerStep("verse", { chapter })
        );
        if (isRead(picker.bookId, chapter)) {
          button.append(createElement("span", "check", "✓"));
          button.setAttribute("aria-label", `${chapter}${unit}, 읽음`);
        }
        return button;
      }),
      true
    )
  );
}

function renderVerseStep() {
  const verses = versesOf(picker.bookId, picker.chapter);
  const isCurrentChapter = picker.bookId === state.bookId && picker.chapter === state.chapter;
  const fromStart = choiceButton("처음부터 읽기", false, () => finishPicking(verses[0].number));
  fromStart.classList.add("key-main", "from-start");

  elements.pickerTitle.textContent = `${chapterLabel(picker.bookId, picker.chapter)} 몇 절?`;
  elements.pickerBody.append(
    fromStart,
    choices(
      verses.map((entry) =>
        choiceButton(verseLabel(entry), isCurrentChapter && entry.number === state.verse, () =>
          finishPicking(entry.number)
        )
      ),
      true
    )
  );
}

function renderPicker() {
  elements.pickerBody.replaceChildren();
  elements.pickerBack.hidden = picker.step === "book";
  ({ book: renderBookStep, chapter: renderChapterStep, verse: renderVerseStep })[picker.step]();

  elements.pickerBody.scrollTop = 0;
  elements.pickerBody.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
}

function goBackInPicker() {
  const hasChapterStep = chapterNumbers(picker.bookId).length > 1;
  showPickerStep(picker.step === "verse" && hasChapterStep ? "chapter" : "book");
}

function openPicker() {
  stopListening();
  followReading();
  render();
  elements.picker.showModal();
  showPickerStep("book", {
    section: bible.books.indexOf(getBook()) >= OLD_TESTAMENT_BOOKS ? "new" : "old"
  });
}

/* ---------- 설정 ---------- */

function settingsGroup(title, ...content) {
  const group = createElement("section", "settings-group");
  group.append(createElement("h3", "", title), ...content);
  return group;
}

function optionButtons(names, selected, onSelect) {
  const options = createElement("div", "segments");
  Object.entries(names).forEach(([value, label]) => {
    const button = toggleButton(label, value === selected, () => {
      options.querySelectorAll(".key").forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
      onSelect(value);
    });
    options.append(button);
  });
  return options;
}

function sampleText() {
  return versesOf("GEN", "1")[0].text;
}

function renderSettings() {
  const sample = createElement("p", "sample", sampleText());
  sample.lang = bible.versions[state.version].language;
  const sizes = createElement("div", "sizes");
  const changeScale = (delta) => {
    state.scaleIndex = Math.min(Math.max(state.scaleIndex + delta, 0), SCALES.length - 1);
    render();
    showLimits();
  };
  const smaller = choiceButton("작게", false, () => changeScale(-1));
  const larger = choiceButton("크게", false, () => changeScale(1));
  const showLimits = () => {
    smaller.disabled = state.scaleIndex === 0;
    larger.disabled = state.scaleIndex === SCALES.length - 1;
  };
  showLimits();
  sizes.append(smaller, larger);

  const speeds = optionButtons(SPEED_NAMES, state.speed, (speed) => {
    state.speed = speed;
    saveState();
    window.speechSynthesis.cancel();
    speechRunId += 1;
    afterPause(0, () => speak(sampleText(), {}));
  });

  const themes = optionButtons(THEMES, state.theme, (theme) => {
    state.theme = theme;
    applyTheme(theme);
    saveState();
  });

  elements.settingsBody.replaceChildren(
    settingsGroup("글자 크기", sizes, sample),
    ...(canSpeak
      ? [settingsGroup("듣기 빠르기", createElement("p", "hint", "누르면 그 빠르기로 들려 드립니다."), speeds)]
      : []),
    settingsGroup("화면 밝기", themes)
  );
}

function openSettings() {
  stopListening();
  followReading();
  render();
  renderSettings();
  elements.settings.showModal();
  elements.settingsBody.scrollTop = 0;
}

// 빠르기를 들려 주던 소리도 창과 함께 멈춘다. 그사이 본문 듣기를 시작했으면 건드리지 않는다.
function stopSample() {
  if (canSpeak && !isListening) {
    speechRunId += 1;
    window.speechSynthesis.cancel();
  }
}

/* ---------- 시작 ---------- */

// 손을 떼고 화면이 멈춘 뒤에만 지금 절을 옮긴다.
function watchReading() {
  const { reader } = elements;
  let timer = 0;
  let isTouching = false;
  const wait = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!isTouching) {
        followReading();
      }
    }, 250);
  };
  reader.addEventListener("scroll", noticeMove, { passive: true });
  reader.addEventListener("scroll", wait, { passive: true });
  reader.addEventListener("touchstart", () => (isTouching = true), { passive: true });
  ["touchend", "touchcancel"].forEach((name) =>
    reader.addEventListener(
      name,
      (event) => {
        isTouching = event.touches.length > 0;
        wait();
      },
      { passive: true }
    )
  );
}

function bindEvents() {
  elements.prevButton.addEventListener("click", () => move(-1));
  elements.nextButton.addEventListener("click", () => move(1));
  elements.bookmarkButton.addEventListener("click", markHere);
  elements.settingsButton.addEventListener("click", openSettings);
  elements.settingsClose.addEventListener("click", () => {
    stopSample();
    elements.settings.close();
  });
  elements.settings.addEventListener("close", stopSample);
  elements.listenButton.addEventListener("click", toggleListening);
  elements.whereButton.addEventListener("click", openPicker);
  elements.pickerClose.addEventListener("click", () => elements.picker.close());
  elements.pickerBack.addEventListener("click", goBackInPicker);
  elements.reader.addEventListener("scroll", updateMoreLine, { passive: true });
  watchReading();

  elements.page.addEventListener("click", (event) => {
    const verse = event.target.closest(".verse");
    if (verse && verse.dataset.verse !== state.verse) {
      goTo({ verse: verse.dataset.verse });
    }
  });

  window.addEventListener("resize", () => {
    scrollToCurrentVerse();
    updateMoreLine();
  });

  window.addEventListener("pagehide", stopListening);
  // 다른 앱에 다녀오면 브라우저가 화면 켜 두기를 풀어 버린다.
  document.addEventListener("visibilitychange", () => {
    if (isListening && document.visibilityState === "visible") {
      keepScreenOn();
    }
  });
  deviceDark.addEventListener("change", () => applyTheme(state.theme));

  // 다른 탭에서 책갈피나 읽은 장이 바뀌면 따라 바꾼다.
  window.addEventListener("storage", (event) => {
    if (event.key === RECORDS_KEY) {
      loadRecords();
      renderMarks();
      if (elements.picker.open) {
        const { scrollTop } = elements.pickerBody;
        showPickerStep(picker.step);
        elements.pickerBody.scrollTop = scrollTop;
      }
    }
  });

  window.addEventListener("keydown", (event) => {
    if (elements.picker.open || elements.settings.open || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1);
    }
  });
}

function init() {
  elements.listenButton.disabled = !canSpeak;
  restoreState();
  applyTheme(state.theme);
  loadRecords();
  bindEvents();
  render();
  document.querySelector("#opening").classList.add("is-done");

  // 글꼴이 늦게 도착하면 줄 수가 달라지므로 자리를 다시 맞춘다. 이미 내려 읽고 있으면 화면을 되돌리지 않는다.
  document.fonts?.addEventListener("loadingdone", () => {
    if (!hasMoved) {
      scrollToCurrentVerse();
    }
    updateMoreLine();
  });
}

init();
