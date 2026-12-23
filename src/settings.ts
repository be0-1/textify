import { applyFonts } from "./appearance";
import { defaultSettings, type Settings } from "./shared";
import { createCssEditor } from "./css-editor";
import { suggestedName } from "./filename-template";

const form = document.querySelector("form")!;
const input = (id: string) =>
  document.querySelector<HTMLInputElement>("#" + id)!;
const button = (id: string) =>
  document.querySelector<HTMLButtonElement>("#" + id)!;
const exit = document.querySelector<HTMLSelectElement>("#exit")!;
const theme = document.querySelector<HTMLSelectElement>("#theme")!;
const uiFont = input("ui-font");
const editorFont = input("editor-font");
const folder = input("folder");
const template = input("template");
const save = button("save");
const resetAll = button("reset-all");
const resetDialog = document.querySelector<HTMLDialogElement>("#reset-settings-dialog")!;
let baseSettings: Settings;
const typingSound = input("typing-sound");
const typingVolume = input("typing-volume");
const typingVolumeValue = document.querySelector<HTMLOutputElement>("#typing-volume-value")!;
const cssSource = document.getElementById("css-source")!;
const filenameExample = document.getElementById("filename-example")!;
let cssEditor: ReturnType<typeof createCssEditor> | undefined;
let initialCss = "";
const error = document.getElementById("error")!;
const categories =
  document.querySelectorAll<HTMLButtonElement>("[data-section]");

const showError = (caught: unknown) => {
  error.textContent = String(caught);
};
const initial = window.preferences.get();
save.disabled = true;
initial
  .then(({ settings, section, css }) => {
    cssEditor = createCssEditor(cssSource, css);
    initialCss = cssEditor.state.doc.toString();
    selectSection(section);
    applyFonts(settings);
    fillSettings(settings);
    save.disabled = false;
    resetAll.disabled = false;
  })
  .catch(showError);

function updateMarkdownOptions() {
    input("markdown-gutter").disabled = input("plain-text").checked;
    input("preview").disabled = input("plain-text").checked;
}
input("plain-text").addEventListener("change", updateMarkdownOptions);

function fillSettings(settings: Settings) {
    baseSettings = settings;
    theme.value = settings.theme;
    uiFont.value = settings.uiFont;
    editorFont.value = settings.editorFont;
    exit.value = settings.exitMode;
    typingSound.checked = settings.typingSound;
    typingVolume.valueAsNumber = settings.typingVolume;
    updateTypingVolume();
    input("line-numbers").checked = settings.lineNumbers;
    input("markdown-gutter").checked = settings.markdownGutter;
    input("plain-text").checked = settings.plainText;
    updateMarkdownOptions();
    input("preview").checked = settings.preview;
    input("spellcheck").checked = settings.spellcheck;
    folder.value = settings.defaultFolder;
    template.value = settings.filenameTemplate;
    updateFilenameExample();
}
function updateFilenameExample() {
    filenameExample.textContent = suggestedName(template.value.trim());
}
template.addEventListener("input", updateFilenameExample);

function updateTypingVolume() {
    typingVolume.disabled = !typingSound.checked;
    typingVolumeValue.value = typingVolume.value + "%";
}
typingSound.addEventListener("change", updateTypingVolume);
typingVolume.addEventListener("input", updateTypingVolume);

function selectSection(section: string) {
  for (const item of categories) {
    const selected = item.dataset.section === section;
    if (selected) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
    document.getElementById(item.dataset.section!)!.hidden = !selected;
  }
  if (section === "css") cssEditor?.requestMeasure();
  if (section === "images") void showImageStorage();
}
const clearImages = button("clear-temporary-images");
const imageSize = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
function formatBytes(size: number) {
    if (size < 1024) return imageSize.format(size) + " B";
    if (size < 1024 ** 2) return imageSize.format(size / 1024) + " KB";
    return imageSize.format(size / 1024 ** 2) + " MB";
}
async function showImageStorage(clean = false) {
    clearImages.disabled = true;
    try {
        const storage = await window.preferences.imageStorage(clean);
        document.getElementById("image-temporary-size")!.textContent =
            formatBytes(storage.temporaryBytes) + " · 삭제 가능 " + formatBytes(storage.cleanableBytes);
        document.getElementById("image-saved-size")!.textContent = formatBytes(storage.savedBytes);
        clearImages.disabled = storage.cleanableBytes === 0;
    } catch (caught) {
        showError(caught);
    }
}
clearImages.onclick = () => void showImageStorage(true);

for (const category of categories) {
  category.onclick = () => selectSection(category.dataset.section!);
}
async function restoreDefaultCss() {
    const source = await window.preferences.defaultCss();
    if (cssEditor) {
        cssEditor.dispatch({ changes: { from: 0, to: cssEditor.state.doc.length, insert: source } });
    }
}

button("reset-css").onclick = async () => {
    try {
        await restoreDefaultCss();
        cssEditor?.focus();
    } catch (caught) {
        showError(caught);
    }
};
resetAll.onclick = () => resetDialog.showModal();
resetDialog.querySelector("form")!.onsubmit = async (event) => {
    if (event.submitter?.getAttribute("value") !== "reset") return;
    event.preventDefault();
    resetDialog.close();
    save.disabled = resetAll.disabled = true;
    try {
        await restoreDefaultCss();
        fillSettings(defaultSettings);
    } catch (caught) {
        showError(caught);
    } finally {
        save.disabled = resetAll.disabled = false;
    }
};
cssSource.addEventListener("keydown", (event) => {
  if (event.ctrlKey && event.code === "KeyS") {
    event.preventDefault();
    form.requestSubmit(save);
  }
});
button("browse").onclick = async () => {
  try {
    const selected = await window.preferences.folder(folder.value);
    if (selected) folder.value = selected;
  } catch (caught) {
    showError(caught);
  }
};
button("reset").onclick = () => {
  folder.value = "";
};
button("cancel").onclick = () => window.close();
form.onsubmit = async (event) => {
  event.preventDefault();
  save.disabled = true;
  try {
    const source = cssEditor?.state.doc.toString() ?? initialCss;
    await window.preferences.save(
      {
        ...baseSettings,
        theme: theme.value as Settings["theme"],
        uiFont: uiFont.value.trim(),
        editorFont: editorFont.value.trim(),
        exitMode: exit.value === "restore" ? "restore" : "ask",
        typingSound: typingSound.checked,
        typingVolume: typingVolume.valueAsNumber,
        plainText: input("plain-text").checked,
        preview: input("preview").checked,
        spellcheck: input("spellcheck").checked,
        lineNumbers: input("line-numbers").checked,
        markdownGutter: input("markdown-gutter").checked,
        defaultFolder: folder.value,
        filenameTemplate: template.value.trim() || "Untitled",
      },
      source === initialCss ? undefined : source,
    );
  } catch (caught) {
    showError(caught);
    save.disabled = false;
  }
};
