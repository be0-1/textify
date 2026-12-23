import { Compartment, EditorState, Prec, Text } from "@codemirror/state";
import {
  EditorView,
  gutter,
  GutterMarker,
  lineNumbers,
  keymap,
  highlightActiveLine,
  highlightActiveLineGutter,
} from "@codemirror/view";
import {
  indentWithTab,
  defaultKeymap,
  history,
  historyKeymap,
  undo,
  redo,
} from "@codemirror/commands";
import { scrollMarkers } from "./scroll-markers";
import { searchKeymap, openSearchPanel } from "@codemirror/search";
import {
  indentUnit,
  syntaxTree,
  syntaxHighlighting,
} from "@codemirror/language";
import { classHighlighter } from "@lezer/highlight";
import { markdown } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { inlineMarkdown, listMarker } from "./inline-markdown";
import { bindPictureInteractions, editorImages } from "./editor-images";
import { referencedClipboardImages } from "./image-reference";
import {
  defaultSettings,
  type Command,
  type OpenDocument,
  type Session,
  type TabSnapshot,
  type Newline,
  type Settings,
} from "./shared";

import { applyFonts } from "./appearance";
import { editorCss } from "./scoped-css";
import { bindTypingSounds, playTypingSound } from "./typing-sound";

const api = window.textify;
const element = (id: string) => document.getElementById(id)!;
const editorOptions = new Compartment();
const closeDialog = document.querySelector<HTMLDialogElement>("#close-dialog")!;
const indentPanel = element("indent-panel");
const indentWidth = element("indent-width") as HTMLSelectElement;
const indentMode = element("indent-mode") as HTMLSelectElement;
let settings = defaultSettings;
let serial = 0;
let view: EditorView;
let active: Tab;
const tabs: Tab[] = [];
interface Tab extends Omit<
  TabSnapshot,
  "text" | "savedText" | "anchor" | "head"
> {
  scrollSnapshot?: ReturnType<EditorView["scrollSnapshot"]>;
  state: EditorState;
  newline: Newline;
  saved: Text;
  title: string;
  count: number;
  nonWhitespaceCount: number;
}

class Marker extends GutterMarker {
  constructor(readonly label: string) {
    super();
  }
  eq(other: Marker) {
    return this.label === other.label;
  }
  toDOM() {
    return document.createTextNode(this.label);
  }
}

const labels: Record<string, string> = {
  Blockquote: "❯",
  FencedCode: "</>",
  HorizontalRule: "―",
  StrongEmphasis: "B",
  Emphasis: "I",
  Link: "↗",
  Image: "▧",
  InlineCode: "<>",
  Table: "▦",
  Strikethrough: "S̶",
  Task: "☑",
};
const syntax = gutter({
  class: "syntax",
  initialSpacer: () => new Marker(""),
  lineMarkerChange: (update) =>
    syntaxTree(update.startState) !== syntaxTree(update.state),
  lineMarker(editor, line) {
    let label = "";
    const tree = syntaxTree(editor.state);
    tree.iterate({
      from: line.from,
      to: line.to,
      enter(node) {
        if (label || node.to <= line.from || node.from >= line.to) return false;
        if (node.name === "ListMark") {
          label = listMarker(
            tree,
            node.node,
            editor.state.sliceDoc(node.from, node.to),
            (from, to) => editor.state.sliceDoc(from, to),
          );
          return false;
        }
        const level = node.name.match(/Heading([1-6])$/);
        label = level ? "H" + level[1] : (labels[node.name] ?? "");
      },
    });
    return label ? new Marker(label) : null;
  },
});
const preferenceExtensions = () => [
  EditorView.contentAttributes.of({
    spellcheck: String(settings.spellcheck),
    "aria-label": "텍스트 편집기",
  }),
  settings.plainText ? [] : [
    markdown({ extensions: [...GFM, { remove: ["IndentedCode"] }] }),
    syntaxHighlighting(classHighlighter),
    Prec.highest(keymap.of([{ key: "Enter", run: exitEmptyQuote }])),
    settings.markdownGutter ? syntax : [],
    settings.preview ? inlineMarkdown : [],
  ],
  settings.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
  EditorState.tabSize.of(settings.indentWidth),
  indentUnit.of(
    settings.indent === "tab" ? "\t" : " ".repeat(settings.indentWidth),
  ),
];
function exitEmptyQuote(view: EditorView) {
  const { doc, selection } = view.state;
  if (view.composing || selection.ranges.length !== 1 || !selection.main.empty)
    return false;
  const line = doc.lineAt(selection.main.head);
  if (!/^ {0,3}(?:>[ \t]*)+$/.test(line.text)) return false;
  const lastMarker = line.from + line.text.lastIndexOf(">");
  if (syntaxTree(view.state).resolveInner(lastMarker, 1).name !== "QuoteMark")
    return false;
  view.dispatch({
    changes: { from: line.from, to: line.to, insert: "\n" },
    selection: { anchor: line.from + 1 },
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

const extensions = [
  scrollMarkers,
  EditorState.allowMultipleSelections.of(true),
  editorImages,
  history(),
  highlightActiveLine(),
  EditorView.lineWrapping,
  EditorState.phrases.of({
    Find: "찾기",
    Replace: "바꾸기",
    next: "다음",
    previous: "이전",
    all: "모두",
    "match case": "대소문자 구분",
    regexp: "정규식",
    "by word": "단어 단위",
    replace: "바꾸기",
    "replace all": "모두 바꾸기",
    close: "닫기",
  }),
  keymap.of([
    indentWithTab,
    ...historyKeymap,
    ...searchKeymap,
    ...defaultKeymap,
  ]),
  EditorView.updateListener.of((update) => {
    active.state = update.state;
    if (update.docChanged) {
      cancelAnimationFrame(restoreFrame);
      restoreFrame = 0;
      update.changes.iterChanges((from, to, _a, _b, inserted) => {
        const added = characters(inserted.toString());
        const removed = characters(update.startState.sliceDoc(from, to));
        active.count += added.total - removed.total;
        active.nonWhitespaceCount += added.nonWhitespace - removed.nonWhitespace;
      });
      updateTitle();
    }
    if (update.docChanged || update.selectionSet) status();
  }),
];

function characters(text: string) {
  let total = 0;
  let nonWhitespace = 0;
  for (const char of text) {
    total++;
    if (!/\s/u.test(char)) nonWhitespace++;
  }
  return { total, nonWhitespace };
}
function dirty(tab: Tab) {
  return !tab.saved.eq(tab.state.doc) || tab.newline !== (tab.file?.newline ?? "\n");
}
function name(tab: Tab) {
  return tab.file?.name ?? tab.title;
}
function makeTab(open?: OpenDocument, snapshot?: TabSnapshot): Tab {
  const text = snapshot?.text ?? open?.text ?? "";
  const state = EditorState.create({
    doc: text,
    extensions: [extensions, editorOptions.of(preferenceExtensions())],
    selection: snapshot && { anchor: snapshot.anchor, head: snapshot.head },
  });
  const file = snapshot?.file ?? open?.file ?? null;
  const count = characters(text);
  const tab: Tab = {
    id: snapshot?.id ?? crypto.randomUUID(),
    title: file?.name ?? "제목 없음 " + ++serial,
    state,
    file,
    newline: snapshot?.newline ?? file?.newline ?? "\n",
    count: count.total,
    nonWhitespaceCount: count.nonWhitespace,
    saved: snapshot ? Text.of(snapshot.savedText.split("\n")) : state.doc,
    scrollTop: snapshot?.scrollTop ?? 0,
    scrollLeft: snapshot?.scrollLeft ?? 0,
  };
  tabs.push(tab);
  return tab;
}
const statusStrip = element("status-items");
const statusViewport = element("status-overflow");
const statusBar = statusViewport.parentElement!;
const statusItems = Array.from(statusStrip.children);
const statusResize = new ResizeObserver(() => {
  const style = getComputedStyle(statusBar);
  const available =
    statusBar.clientWidth -
    parseFloat(style.paddingLeft) -
    parseFloat(style.paddingRight) -
    (parseFloat(style.columnGap) || 0);
  const right = statusStrip.getBoundingClientRect().right;
  const widths = statusItems.map((item) =>
    item.hasAttribute("hidden")
      ? Infinity
      : Math.ceil(right - item.getBoundingClientRect().left),
  );
  const firstVisible = widths.findIndex((width) => width <= available);
  statusViewport.style.width = (widths[firstVisible] ?? 0) + "px";
  statusItems.forEach((item, index) => {
    item.toggleAttribute(
      "data-overflow",
      firstVisible < 0 || index < firstVisible,
    );
  });
});
for (const item of [statusBar, statusStrip, ...statusItems])
  statusResize.observe(item);

function status() {
  const { doc, selection } = active.state;
  const head = selection.main.head;
  const line = doc.lineAt(head);
  const count = element("count");
  const excluding = settings.excludeWhitespace;
  count.textContent = (excluding ? "(공백제외) " : "") +
    (excluding ? active.nonWhitespaceCount : active.count).toLocaleString() + "자";
  count.setAttribute("aria-pressed", String(excluding));
  element("lines").textContent = "총 " + doc.lines + "줄";
  element("position").textContent =
    "Ln " + line.number + ", Col " + (head - line.from + 1);
  const path = element("document-path");
  path.textContent = path.title = active.file?.path ?? "저장되지 않은 문서";
  const newlineButton = element("newline");
  newlineButton.textContent = newlineLabels[active.newline];
  newlineButton.title = "줄바꿈 형식 전환 → " + newlineLabels[nextNewline(active.newline)];
  element("encoding").textContent =
    encodingLabels[active.file?.encoding ?? "utf8"];
}
function nextNewline(newline: Newline): Newline {
    return newline === "\n" ? "\r\n" : "\n";
}
const newlineLabels = {
  "\r\n": "Windows (CRLF)",
  "\n": "Unix (LF)",
  "\r": "Mac (CR)",
};
const encodingLabels = {
  utf8: "UTF-8",
  "utf8-bom": "UTF-8 BOM",
  utf16le: "UTF-16 LE",
  utf16be: "UTF-16 BE",
  cp949: "CP949",
};
function updateControls() {
  const toggle = element("toggle") as HTMLButtonElement;
  toggle.disabled = settings.plainText;
  toggle.setAttribute("aria-pressed", String(!settings.plainText && settings.preview));
  toggle.textContent = settings.plainText ? "메모장 모드" : settings.preview
    ? "렌더링: 미리보기"
    : "렌더링: 원문";
  element("indent-button").textContent =
    settings.indent === "spaces"
      ? "공백 " + settings.indentWidth
      : "탭 문자 · 너비 " + settings.indentWidth;
  indentWidth.value = String(settings.indentWidth);
  indentMode.value = settings.indent;
}
function applySettings(next: Settings) {
  settings = next;
  applyFonts(settings);
  for (const tab of tabs) {
    const effects = editorOptions.reconfigure(preferenceExtensions());
    if (tab === active) view.dispatch({ effects });
    else tab.state = tab.state.update({ effects }).state;
  }
  updateControls();
}
function updateTitle() {
  const title = name(active) + (dirty(active) ? " *" : "");
  document.title = title + " — Textify";
  const mark = document.querySelector(".current .tab-dirty");
  if (mark) mark.textContent = dirty(active) ? " *" : "";
}
function drawTabs() {
  const nav = element("tabs");
  nav.replaceChildren();
  for (const tab of tabs) {
    const container = document.createElement("div");
    container.className = "tab" + (tab === active ? " current" : "");
    const button = document.createElement("button");
    button.className = "tab-title";
    const label = document.createElement("span");
    label.className = "tab-label";
    label.textContent = name(tab);
    const mark = document.createElement("span");
    mark.className = "tab-dirty";
    mark.textContent = dirty(tab) ? " *" : "";
    button.append(label, mark);
    button.title = tab.file?.path ?? name(tab);
    button.onclick = () => enqueue(() => activate(tab));
    const close = document.createElement("button");
    close.textContent = "×";
    close.title = name(tab) + " 닫기";
    close.onclick = () => enqueue(() => closeTab(tab));
    container.append(button, close);
    nav.append(container);
  }
  nav.querySelector(".current")?.scrollIntoView({
    block: "nearest",
    inline: "nearest",
  });
  updateTitle();
}
let restoreFrame = 0;
function captureScroll() {
  // A second tab switch can arrive before CodeMirror measures the new viewport.
  if (restoreFrame) return;
  active.scrollSnapshot = view.scrollSnapshot();
  active.scrollTop = view.scrollDOM.scrollTop;
  active.scrollLeft = view.scrollDOM.scrollLeft;
}
function activate(tab: Tab) {
  if (!tabs.includes(tab)) return;
  if (view) captureScroll();
  active = tab;
  if (!view) {
    view = new EditorView({ parent: element("editor"), state: tab.state });
    bindTypingSounds(view, () => settings.typingSound ? settings.typingVolume : 0);
    bindPictureInteractions(view);
  } else view.setState(tab.state);
  cancelAnimationFrame(restoreFrame);
  restoreFrame = 0;
  if (tab.scrollSnapshot) {
    view.dispatch({ effects: tab.scrollSnapshot });
    restoreFrame = requestAnimationFrame(() => { restoreFrame = 0; });
  } else view.scrollDOM.scrollTo(tab.scrollLeft, tab.scrollTop);
  drawTabs();
  status();
  view.focus();
}
function openFiles(files: OpenDocument[]) {
  if (!files.length) return;
  if (
    tabs.length === 1 &&
    !active.file &&
    !active.state.doc.length &&
    !dirty(active)
  )
    tabs.pop();
  let last = active;
  for (const open of files) {
    last =
      tabs.find(
        (tab) => tab.file?.path.toLowerCase() === open.file.path.toLowerCase(),
      ) ?? makeTab(open);
  }
  activate(last);
}
async function save(tab: Tab, saveAs = false) {
  const doc = tab.state.doc;
  const file = await api.save({
    file: tab.file,
    newline: tab.newline,
    text: doc.toString(),
    saveAs,
    settings,
    openPaths: tabs.flatMap((other) =>
      other !== tab && other.file ? [other.file.path] : [],
    ),
  });
  if (!file) return false;
  tab.saved = doc;
  tab.file = file;
  drawTabs();
  status();
  return !dirty(tab);
}
function confirmClose(filename: string) {
  element("close-message").textContent =
    "“" + filename + "”에 저장하지 않은 변경 사항이 있습니다.";
  closeDialog.returnValue = "cancel";
  return new Promise<string>((resolve) => {
    closeDialog.addEventListener(
      "close",
      () => resolve(closeDialog.returnValue),
      { once: true },
    );
    closeDialog.showModal();
  });
}
async function canClose(tab: Tab) {
  if (!dirty(tab)) return true;
  const choice = await confirmClose(name(tab));
  return choice === "discard" || (choice === "save" && (await save(tab)));
}
async function closeTab(tab: Tab) {
  const index = tabs.indexOf(tab);
  if (index < 0 || !(await canClose(tab))) return;
  tabs.splice(index, 1);
  if (tab === active) activate(tabs[index] ?? tabs.at(-1) ?? makeTab());
  else drawTabs();
}
function snapshot(): Session | null {
  captureScroll();
  const pending = tabs.filter(dirty);
  if (!pending.length) return null;
  return {
    active: pending.includes(active) ? active.id : pending[0].id,
    tabs: pending.map((tab) => ({
      id: tab.id,
      file: tab.file,
      newline: tab.newline,
      text: tab.state.doc.toString(),
      savedText: tab.saved.toString(),
      anchor: tab.state.selection.main.anchor,
      head: tab.state.selection.main.head,
      scrollTop: tab.scrollTop,
      scrollLeft: tab.scrollLeft,
    })),
  };
}
async function quit() {
  document.body.inert = true;
  try {
    if (settings.exitMode === "ask") {
      for (const tab of tabs) if (!(await canClose(tab))) return;
    }
    await api.store(
      settings,
      settings.exitMode === "restore" ? snapshot() : null,
    );
    await api.finish();
  } finally {
    document.body.inert = false;
    view.focus();
  }
}
async function run(id: Command) {
  switch (id) {
    case "new":
      activate(makeTab());
      break;
    case "open":
      openFiles(await api.open());
      break;
    case "save":
    case "saveAs":
      await save(active, id === "saveAs");
      break;
    case "closeTab":
      await closeTab(active);
      break;
    case "quit":
      await quit();
      break;
    case "undo":
      undo(view);
      view.focus();
      break;
    case "redo":
      redo(view);
      view.focus();
      break;
    case "find":
      openSearchPanel(view);
      break;
    case "preview":
      if (settings.plainText) break;
      applySettings({ ...settings, preview: !settings.preview });
      view.focus();
      break;
    case "theme:light":
    case "theme:dark":
    case "theme:system": {
      const next = { ...settings, theme: id.slice(6) as Settings["theme"] };
      await api.saveSettings(next);
      applySettings(next);
      view.focus();
      break;
    }
    case "settings":
      await showPreferences();
      break;
    case "checkUpdate": {
      const { current, latest, comparison, canDownload } = await api.checkUpdate();
      const versions = "현재 버전 " + current + "\n최신 버전 " + latest + "\n\n";
      if (canDownload) {
        if (confirm(versions + "새 버전의 설치 파일을 다운로드할까요?")) {
          await api.downloadUpdate();
        }
      } else {
        const message = comparison > 0 ? "새 버전의 설치 파일이 아직 없습니다."
          : comparison < 0 ? "현재 버전이 공개된 최신 버전보다 높습니다."
          : "현재 최신 버전을 사용 중입니다.";
        alert(versions + message);
      }
      break;
    }
    case "editCss":
      await showPreferences("css");
      break;
    case "reloadCss":
      element("custom").textContent = editorCss(await api.css());
      view.requestMeasure();
      break;
  }
}

function showPreferences(section?: "css") {
  const protectedImages = new Set(tabs.flatMap(tab => [
    ...referencedClipboardImages(tab.state.doc.toString()),
    ...referencedClipboardImages(tab.saved.toString()),
  ]));
  return api.preferences(settings, section, [...protectedImages]);
}

async function start() {
  const data = await api.start();
  settings = data.settings;
  applyFonts(settings);
  element("custom").textContent = editorCss(data.css);
  for (const tab of data.session?.tabs ?? []) makeTab(undefined, tab);
  activate(
    tabs.find((tab) => tab.id === data.session?.active) ?? tabs[0] ?? makeTab(),
  );
  updateControls();
}
let queue = start().catch((error) => {
  alert(String(error));
  throw error;
});
function enqueue(action: () => void | Promise<void>) {
  queue = queue.then(action).catch((error) => alert(String(error)));
}
api.onFiles((files) => enqueue(() => openFiles(files)));
api.onCommand((id) => {
  if (!closeDialog.open) enqueue(() => run(id));
});
element("menu-button").onclick = () =>
  enqueue(() =>
    api.menu(element("menu-button").getBoundingClientRect().bottom),
  );
const updateButton = element("get-update");
api.onUpdate((version) => {
  updateButton.hidden = !version;
  updateButton.textContent = version ? "업데이트 " + version : "";
});
updateButton.onclick = () => enqueue(() => api.downloadUpdate());
api.onInterceptedKey((key) => {
    if (settings.typingSound && view?.hasFocus) {
        playTypingSound(key === "Alt" ? "special" : "key", settings.typingVolume);
    }
});
api.onZoom((percent) => {
  element("zoom").textContent = percent + "%";
});
api.onPreferences((next) =>
  enqueue(async () => {
    applySettings(next);
    element("custom").textContent = editorCss(await api.css());
    view.focus();
  }),
);
for (const [button, id] of Object.entries({
  add: "new",
  toggle: "preview",
  options: "settings",
} as const))
  element(button).onclick = () => enqueue(() => run(id));
for (let width = 1; width <= 16; width++)
  indentWidth.add(new Option(String(width), String(width)));
element("count").onclick = () => enqueue(async () => {
  const next = { ...settings, excludeWhitespace: !settings.excludeWhitespace };
  await api.saveSettings(next);
  settings = next;
  status();
  view.focus();
});
element("newline").onclick = () => enqueue(() => {
    active.newline = nextNewline(active.newline);
    updateTitle();
    status();
    view.focus();
});
element("indent-apply").onclick = () => {
  indentPanel.hidePopover();
  applySettings({
    ...settings,
    indent: indentMode.value === "tab" ? "tab" : "spaces",
    indentWidth: Number(indentWidth.value),
  });
  view.focus();
};
document.addEventListener("keydown", (event) => {
  if (closeDialog.open || !event.ctrlKey) return;
  if (event.key === "Tab") {
    event.preventDefault();
    const index = tabs.indexOf(active) + (event.shiftKey ? -1 : 1);
    activate(tabs[(index + tabs.length) % tabs.length]);
  } else if (event.code === "KeyT") {
    event.preventDefault();
    enqueue(() => run("new"));
  }
});
