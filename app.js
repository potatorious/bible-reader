const bible = window.BIBLE_DATA;

if (!bible) {
  throw new Error("BIBLE_DATA is not loaded. Check bible-data.js script order.");
}

const STORAGE_KEY = "bible-reader";
const SCALES = [0.8, 1, 1.2, 1.45, 1.75];
const DEFAULT_SCALE_INDEX = 1;
const READING_TOP = 12; // 지금 절이 놓이는 높이(px). 절이 바뀌어도 눈은 같은 자리를 본다.
const OLD_TESTAMENT_BOOKS = 39;

const state = {
  version: "kor",
  bookId: "GEN",
  chapter: "1",
  verse: "1",
  scaleIndex: DEFAULT_SCALE_INDEX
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

function referenceLabel() {
  const verse = verseLabel(versesOf()[verseIndex()]);
  return isKorean() ? `${chapterLabel()} ${verse}절` : `${chapterLabel()}:${verse}`;
}

function currentText() {
  return versesOf()[verseIndex()].text;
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
  elements.announcer.textContent = `${referenceLabel()}. ${currentText()}`;
}

function move(delta) {
  const reference = neighborReference(delta);
  if (reference) {
    goTo(reference);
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
  const text = currentText();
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

const picker = { step: "book", bookId: "", chapter: "", isNewTestament: false };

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

function renderBookStep() {
  const halves = createElement("div", "halves");
  halves.append(
    toggleButton("구약", !picker.isNewTestament, () => showPickerStep("book", { isNewTestament: false })),
    toggleButton("신약", picker.isNewTestament, () => showPickerStep("book", { isNewTestament: true }))
  );

  const books = picker.isNewTestament
    ? bible.books.slice(OLD_TESTAMENT_BOOKS)
    : bible.books.slice(0, OLD_TESTAMENT_BOOKS);

  const bookList = choices(
    books.map((book) =>
      choiceButton(bookName(book.id), book.id === state.bookId, () => {
        const chapters = chapterNumbers(book.id);
        if (chapters.length === 1) {
          showPickerStep("verse", { bookId: book.id, chapter: chapters[0] });
        } else {
          showPickerStep("chapter", { bookId: book.id });
        }
      })
    )
  );
  bookList.lang = bible.versions[state.version].language;

  const languages = createElement("div", "languages");
  languages.append(
    ...Object.entries(bible.versions).map(([version, info]) =>
      toggleButton(info.language === "ko" ? "한국어로 읽기" : "영어로 읽기", version === state.version, () =>
        changeVersion(version)
      )
    )
  );

  elements.pickerTitle.textContent = "어디를 읽을까요?";
  elements.pickerBody.append(
    halves,
    bookList,
    languages,
    createElement("p", "source", `${bible.versions[state.version].label} (${bible.versions[state.version].source})`)
  );
}

function renderChapterStep() {
  elements.pickerTitle.textContent = `${bookName(picker.bookId)} 몇 ${chapterUnit(picker.bookId)}?`;
  elements.pickerBody.append(
    choices(
      chapterNumbers(picker.bookId).map((chapter) =>
        choiceButton(chapter, picker.bookId === state.bookId && chapter === state.chapter, () =>
          showPickerStep("verse", { chapter })
        )
      ),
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
  render();
  elements.picker.showModal();
  showPickerStep("book", {
    isNewTestament: bible.books.indexOf(getBook()) >= OLD_TESTAMENT_BOOKS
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
  bindEvents();
  render();

  // 글꼴이 늦게 도착하면 줄 수가 달라지므로 자리를 다시 맞춘다.
  document.fonts?.addEventListener("loadingdone", () => {
    scrollToCurrentVerse();
    updateMoreLine();
  });
}

init();
