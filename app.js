const bible = window.BIBLE_DATA;

if (!bible) {
  throw new Error("BIBLE_DATA is not loaded. Check bible-data.js script order.");
}

const STORAGE_KEY = "bible-reader";
const RECORDS_KEY = "bible-reader-records";
const SCALES = [0.8, 1, 1.2, 1.45, 1.75];
const DEFAULT_SCALE_INDEX = 1;
const THEMES = { light: "밝은 화면", dark: "어두운 화면", auto: "기기 설정대로" };
const READING_TOP = 12; // 지금 절이 놓이는 높이(px). 절이 바뀌어도 눈은 같은 자리를 본다.
const OLD_TESTAMENT_BOOKS = 39;

const state = {
  version: "kor",
  bookId: "GEN",
  chapter: "1",
  verse: "1",
  scaleIndex: DEFAULT_SCALE_INDEX,
  theme: "auto"
};

const elements = {
  whereButton: document.querySelector("#where-button"),
  smallerButton: document.querySelector("#smaller-button"),
  largerButton: document.querySelector("#larger-button"),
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
  pickerBody: document.querySelector("#picker-body")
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

function currentText() {
  return versesOf()[verseIndex()].text;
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
}

function currentVerseElement() {
  return elements.page.querySelector(".is-current");
}

// 장 끝쪽 절도 맨 위까지 올라올 수 있게, 모자란 만큼만 아래 여백을 더한다.
function fitBottomSpace() {
  const { reader, page } = elements;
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

function scrollToCurrentVerse() {
  const { reader } = elements;
  fitBottomSpace();
  if (verseIndex() === 0) {
    reader.scrollTop = 0; // 첫 절은 장 제목과 함께 보여 준다.
    return;
  }
  const offset = currentVerseElement().getBoundingClientRect().top - reader.getBoundingClientRect().top;
  reader.scrollTop += offset - READING_TOP;
}

function updateMoreLine() {
  const { reader, page } = elements;
  const contentBottom = page.lastElementChild.getBoundingClientRect().bottom;
  reader.classList.toggle("has-more", contentBottom > reader.getBoundingClientRect().bottom + 4);
}

function render() {
  normalizeReference();
  renderChapter();

  elements.page.querySelectorAll(".verse").forEach((verse) => {
    const isCurrent = verse.dataset.verse === state.verse;
    verse.classList.toggle("is-current", isCurrent);
    verse.classList.toggle(
      "is-bookmarked",
      isBookmarked({ bookId: state.bookId, chapter: state.chapter, verse: verse.dataset.verse })
    );
    if (isCurrent) {
      verse.setAttribute("aria-current", "true");
    } else {
      verse.removeAttribute("aria-current");
    }
  });

  document.documentElement.style.setProperty("--scale", SCALES[state.scaleIndex]);
  elements.page.classList.toggle("is-listening", isListening);
  elements.whereButton.textContent = referenceLabel();
  elements.whereButton.setAttribute("aria-label", `${referenceLabel()}, 다른 곳 고르기`);
  elements.listenButton.textContent = isListening ? "멈춤" : "듣기";
  elements.prevButton.disabled = !neighborReference(-1);
  elements.nextButton.disabled = !neighborReference(1);
  elements.smallerButton.disabled = state.scaleIndex === 0;
  elements.largerButton.disabled = state.scaleIndex === SCALES.length - 1;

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

function move(delta) {
  const reference = neighborReference(delta);
  if (!reference) {
    return;
  }

  // 마지막 절에서 다음 장으로 넘어가면 그 장을 다 읽은 것으로 본다.
  if (delta > 0 && (reference.bookId !== state.bookId || reference.chapter !== state.chapter)) {
    setRead(state.bookId, state.chapter, true);
  }
  goTo(reference);

  // 성경의 맨 끝 절은 더 넘어갈 곳이 없으므로 닿았을 때 표시한다.
  if (delta > 0 && !neighborReference(1)) {
    setRead(state.bookId, state.chapter, true);
  }
}

function changeScale(delta) {
  state.scaleIndex = Math.min(Math.max(state.scaleIndex + delta, 0), SCALES.length - 1);
  render();
}

/* ---------- 듣기 ---------- */

const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
let isListening = false;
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

function spokenReference() {
  return isKorean()
    ? `${bookName()} ${numberToSinoKorean(state.chapter)} ${chapterUnit()} ${numberToSinoKorean(state.verse)} 절. `
    : `${bookName()} chapter ${state.chapter} verse ${state.verse}. `;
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

function speakCurrentVerse({ withReference }) {
  const runId = ++speechRunId;
  const intro = withReference ? spokenReference() : "";
  const text = spokenText();
  const language = isKorean() ? "ko-KR" : "en-US";
  const utterance = new SpeechSynthesisUtterance(intro + text);
  utterance.lang = language;
  utterance.voice = preferredVoice(language);
  utterance.rate = 0.75;

  utterance.onboundary = (event) => {
    if (runId === speechRunId) {
      followSpeech(Math.max(0, event.charIndex - intro.length) / text.length);
    }
  };

  utterance.onend = () => {
    if (runId !== speechRunId) {
      return;
    }
    const nextVerse = versesOf()[verseIndex() + 1];
    if (nextVerse) {
      state.verse = nextVerse.number;
      render();
      speakCurrentVerse({ withReference: false });
    } else {
      setRead(state.bookId, state.chapter, true);
      stopListening();
      render();
    }
  };

  utterance.onerror = () => {
    if (runId === speechRunId) {
      stopListening();
      render();
    }
  };

  currentUtterance = utterance;
  window.speechSynthesis.speak(utterance);
}

function stopListening() {
  if (!isListening) {
    return;
  }
  isListening = false;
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

  isListening = true;
  render();
  window.speechSynthesis.cancel();
  const runId = ++speechRunId;
  // 멈춘 직후 바로 말하면 무시하는 브라우저가 있어 한 박자 쉰다.
  window.setTimeout(() => {
    if (runId === speechRunId) {
      speakCurrentVerse({ withReference: true });
    }
  }, 0);
}

/* ---------- 읽을 곳 고르기 ---------- */

const picker = { step: "book", bookId: "", chapter: "", section: "old" };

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
  Object.assign(picker, changes, { step });
  renderPicker();
}

// 표시만 바꿀 때는 보던 자리를 그대로 둔다.
function refreshPicker() {
  const { scrollTop } = elements.pickerBody;
  render();
  renderPicker();
  elements.pickerBody.scrollTop = scrollTop;
}

function finishPicking(verse) {
  elements.picker.close();
  goTo({ bookId: picker.bookId, chapter: picker.chapter, verse });
}

function changeVersion(version) {
  stopListening();
  state.version = version;
  render();
  renderPicker();
}

function changeTheme(theme) {
  state.theme = theme;
  applyTheme(theme);
  refreshPicker();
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
  if (readCount > 0) {
    const progress = readCount === chapters.length
      ? "✓ 다 읽음"
      : `${chapters.length}${chapterUnit(book.id)} 중 ${readCount}${chapterUnit(book.id)} 읽음`;
    const label = createElement("span", "progress", progress);
    label.lang = "ko";
    button.append(label);
  }
  return button;
}

function renderBookmarks() {
  const here = isBookmarked(state);
  const toggleHere = choiceButton(`${referenceLabel()}에 책갈피 ${here ? "빼기" : "꽂기"}`, false, () => {
    toggleBookmark(state);
    refreshPicker();
  });
  toggleHere.classList.add("from-start");
  if (!here) {
    toggleHere.classList.add("key-main");
  }
  elements.pickerBody.append(toggleHere);

  if (records.bookmarks.length === 0) {
    elements.pickerBody.append(createElement("p", "hint", "아직 꽂아 둔 책갈피가 없습니다."));
    return;
  }

  const list = createElement("ul", "bookmarks");
  records.bookmarks.forEach((mark) => {
    const label = referenceLabel(mark);
    const open = choiceButton(label, false, () => {
      elements.picker.close();
      goTo({ ...mark });
    });
    open.append(createElement("span", "preview", findVerse(mark).text));

    const remove = choiceButton("빼기", false, () => {
      toggleBookmark(mark);
      refreshPicker();
    });
    remove.setAttribute("aria-label", `${label} 책갈피 빼기`);

    const item = createElement("li");
    item.append(open, remove);
    list.append(item);
  });
  elements.pickerBody.append(list);
}

function renderBookStep() {
  const halves = createElement("div", "halves");
  halves.append(
    ...Object.entries({ old: "구약", new: "신약", bookmarks: "책갈피" }).map(([section, label]) =>
      toggleButton(label, picker.section === section, () => showPickerStep("book", { section }))
    )
  );

  elements.pickerTitle.textContent = "어디를 읽을까요?";
  if (picker.section === "bookmarks") {
    elements.pickerBody.append(halves);
    renderBookmarks();
    return;
  }

  const books = picker.section === "new"
    ? bible.books.slice(OLD_TESTAMENT_BOOKS)
    : bible.books.slice(0, OLD_TESTAMENT_BOOKS);

  const bookList = choices(books.map(bookButton));
  bookList.lang = bible.versions[state.version].language;

  const languages = createElement("div", "languages");
  languages.append(
    ...Object.entries(bible.versions).map(([version, info]) =>
      toggleButton(info.language === "ko" ? "한국어로 읽기" : "영어로 읽기", version === state.version, () =>
        changeVersion(version)
      )
    )
  );

  const themes = createElement("div", "languages");
  themes.append(
    ...Object.entries(THEMES).map(([theme, label]) =>
      toggleButton(label, theme === state.theme, () => changeTheme(theme))
    )
  );

  elements.pickerBody.append(
    halves,
    bookList,
    languages,
    themes,
    createElement("p", "source", `${bible.versions[state.version].label} (${bible.versions[state.version].source})`)
  );
}

function renderChapterStep() {
  elements.pickerTitle.textContent = `${bookName(picker.bookId)} 몇 ${chapterUnit(picker.bookId)}?`;
  const unit = chapterUnit(picker.bookId);
  elements.pickerBody.append(
    createElement("p", "hint", `끝까지 읽은 ${unit}에는 ✓가 표시됩니다.`),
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

  const read = isRead(picker.bookId, picker.chapter);
  const readToggle = choiceButton(read ? "✓ 읽은 표시 지우기" : "다 읽었다고 표시하기", false, () => {
    setRead(picker.bookId, picker.chapter, !read);
    refreshPicker();
  });
  readToggle.classList.add("read-toggle");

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
    ),
    readToggle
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
  render();
  elements.picker.showModal();
  showPickerStep("book", {
    section: bible.books.indexOf(getBook()) >= OLD_TESTAMENT_BOOKS ? "new" : "old"
  });
}

/* ---------- 시작 ---------- */

function bindEvents() {
  elements.prevButton.addEventListener("click", () => move(-1));
  elements.nextButton.addEventListener("click", () => move(1));
  elements.smallerButton.addEventListener("click", () => changeScale(-1));
  elements.largerButton.addEventListener("click", () => changeScale(1));
  elements.listenButton.addEventListener("click", toggleListening);
  elements.whereButton.addEventListener("click", openPicker);
  elements.pickerClose.addEventListener("click", () => elements.picker.close());
  elements.pickerBack.addEventListener("click", goBackInPicker);
  elements.reader.addEventListener("scroll", updateMoreLine, { passive: true });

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
  deviceDark.addEventListener("change", () => applyTheme(state.theme));

  // 다른 탭에서 책갈피나 읽은 장이 바뀌면 따라 바꾼다.
  window.addEventListener("storage", (event) => {
    if (event.key === RECORDS_KEY) {
      loadRecords();
      if (elements.picker.open) {
        refreshPicker();
      } else {
        render();
      }
    }
  });

  window.addEventListener("keydown", (event) => {
    if (elements.picker.open || event.altKey || event.ctrlKey || event.metaKey) {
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

  // 글꼴이 늦게 도착하면 줄 수가 달라지므로 자리를 다시 맞춘다.
  document.fonts?.addEventListener("loadingdone", () => {
    scrollToCurrentVerse();
    updateMoreLine();
  });
}

init();
