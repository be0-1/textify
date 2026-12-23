import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  nativeTheme,
} from "electron";
import {
  readFile,
  writeFile,
  rename,
  unlink,
  copyFile,
  constants,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import iconv from "iconv-lite";
import { configureUpdates } from "./updates";
import { suggestedName } from "./filename-template";
import { imageStorage } from "./image-storage";
import { clipboardImageId, referencedClipboardImages, type ImageAction } from "./image-reference";
import { minimumSize, preferencesBounds, restoreBounds, type WindowPlacement } from "./window-placement";
import {
  defaultSettings,
  type Command,
  type Desktop,
  type Encoding,
  type OpenDocument,
  type Session,
  type Settings,
} from "./shared";

let win: BrowserWindow;
let ready = false;
let zoom = 100;
let preferencesWindow: BrowserWindow | null = null;
let preferenceDraft: Settings;
let preferenceSection: "general" | "css";
let protectedImages = new Set<string>();
let savedSession: Session | null = null;
let exiting = false;
const pending = process.argv
  .slice(app.isPackaged ? 1 : 2)
  .filter((arg) => !arg.startsWith("-") && /\.(txt|md|markdown)$/i.test(arg))
  .map((arg) => resolve(arg));
const statePath = join(app.getPath("userData"), "workspace.json");
const cssPath = join(app.getPath("userData"), "custom.css");
const defaultCssPath = join(__dirname, "custom.css");
const images = imageStorage(app.getPath("userData"));
const filters = [
  { name: "텍스트 문서", extensions: ["txt"] },
  { name: "Markdown", extensions: ["md", "markdown"] },
];
const revision = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

async function atomicWrite(path: string, data: Buffer | string) {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, data, { flag: "wx", flush: true });
    await rename(temp, path);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function readDocument(path: string): Promise<OpenDocument> {
  const bytes = await readFile(path);
  let encoding: Encoding = "utf8";
  const prefix = bytes.subarray(0, 3).toString("hex");
  if (prefix.startsWith("fffe")) encoding = "utf16le";
  else if (prefix.startsWith("feff")) encoding = "utf16be";
  else if (prefix === "efbbbf") encoding = "utf8-bom";
  else {
    try {
      new TextDecoder("utf8", { fatal: true }).decode(bytes);
    } catch {
      encoding = "cp949";
    }
  }
  const text = iconv.decode(bytes, encoding === "utf8-bom" ? "utf8" : encoding);
  if (
    text.includes("\0") ||
    (encoding === "cp949" && !iconv.encode(text, encoding).equals(bytes))
  ) {
    throw Error("지원하지 않는 파일 형식입니다.");
  }
  const newline = text.match(/\r\n?|\n/)?.[0] as
    OpenDocument["file"]["newline"] | undefined;
  return {
    file: {
      path,
      name: basename(path),
      encoding,
      newline: newline ?? "\n",
      revision: revision(bytes),
    },
    text: text.replace(/\r\n?/g, "\n"),
  };
}

async function readAll(paths: string[]) {
  const files: OpenDocument[] = [];
  for (const path of paths) {
    try {
      files.push(await readDocument(path));
    } catch (error) {
      dialog.showErrorBox("열기 실패", path + "\n" + String(error));
    }
  }
  return files;
}

async function save({
  file,
  text,
  newline,
  saveAs,
  openPaths,
  settings,
}: Parameters<Desktop["save"]>[0]) {
  let path = file?.path;
  if (!path || saveAs) {
    const result = await dialog.showSaveDialog(win, {
      defaultPath:
        path ??
        join(
          settings.defaultFolder || app.getPath("documents"),
          suggestedName(settings.filenameTemplate),
        ),
      filters,
      title: "다른 이름으로 저장",
    });
    if (result.canceled || !result.filePath) return null;
    path = result.filePath;
  }
  const key = path.toLowerCase();
  if (openPaths.some((other) => other.toLowerCase() === key))
    throw Error("이미 다른 탭에서 열린 파일입니다.");
  if (file && key === file.path.toLowerCase() && !saveAs) {
    const current = await readFile(path).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (!current || revision(current) !== file.revision) {
      const result = await dialog.showMessageBox(win, {
        message: basename(path) + " 파일이 외부에서 변경되거나 삭제되었습니다.",
        buttons: ["취소", "덮어쓰기"],
        cancelId: 0,
        defaultId: 0,
      });
      if (!result.response) return null;
    }
  }
  let encoding = file?.encoding ?? "utf8";
  const content = text.replace(/\n/g, newline);
  if (
    encoding === "cp949" &&
    iconv.decode(iconv.encode(content, encoding), encoding) !== content
  ) {
    const result = await dialog.showMessageBox(win, {
      message: "CP949로 표현할 수 없는 문자가 있습니다. UTF-8로 저장할까요?",
      buttons: ["UTF-8로 저장", "취소"],
      cancelId: 1,
    });
    if (result.response) return null;
    encoding = "utf8";
  }
  const bytes = iconv.encode(
    content,
    encoding === "utf8-bom" ? "utf8" : encoding,
    {
      addBOM: ["utf8-bom", "utf16le", "utf16be"].includes(encoding),
    },
  );
  await images.retain(text);
  await atomicWrite(path, bytes);
  return {
    path,
    name: basename(path),
    newline,
    encoding,
    revision: revision(bytes),
  };
}

async function css() {
  await copyFile(defaultCssPath, cssPath, constants.COPYFILE_EXCL).catch(
    (error) => {
      if (error.code !== "EEXIST") throw error;
    },
  );
  const source = await readFile(cssPath, "utf8");
  // Show the annotated template only for an untouched 0.2.20 stylesheet.
  const hash = createHash("sha256").update(source.replace(/\r\n/g, "\n")).digest("hex");
  return hash === "f981dec82a4679d28dc16ec1436e1476a1261189ae27b1cec1f7ea36074e84a3"
    ? readFile(defaultCssPath, "utf8")
    : source;
}

function command(id: Command) {
  if (ready) win.webContents.send("textify:command", id);
}
function item(label: string, accelerator: string, id: Command) {
  return { label, accelerator, click: () => command(id) };
}
function setZoom(percent: number) {
  zoom = Math.max(50, Math.min(150, percent));
  win.webContents.setZoomFactor(zoom / 100);
  if (ready) win.webContents.send("textify:zoom", zoom);
}

function themeOption(theme: Settings["theme"], label: string): MenuItemConstructorOptions {
    return {
        id: `theme:${theme}`,
        label,
        type: "radio",
        checked: nativeTheme.themeSource === theme,
        click: () => command(`theme:${theme}`),
    };
}

function installMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "파일(&F)",
        submenu: [
          item("새 탭", "Ctrl+N", "new"),
          item("열기…", "Ctrl+O", "open"),
          item("저장", "Ctrl+S", "save"),
          item("다른 이름으로 저장…", "Ctrl+Shift+S", "saveAs"),
          { type: "separator" },
          item("탭 닫기", "Ctrl+W", "closeTab"),
          { label: "종료", click: () => win.close() },
        ],
      },
      {
        label: "편집(&E)",
        submenu: [
          item("실행 취소", "Ctrl+Z", "undo"),
          item("다시 실행", "Ctrl+Y", "redo"),
          { type: "separator" },
          { role: "cut", label: "잘라내기" },
          { role: "copy", label: "복사" },
          { role: "paste", label: "붙여넣기" },
          { role: "selectAll", label: "모두 선택" },
          item("찾기 및 바꾸기", "Ctrl+F", "find"),
        ],
      },
      {
        label: "보기(&V)",
        submenu: [
          { ...item("마크다운 미리보기 전환", "Ctrl+Shift+M", "preview"), id: "preview" },
          {
              label: "테마 변경",
              submenu: [
                  themeOption("light", "라이트"),
                  themeOption("dark", "다크"),
                  themeOption("system", "시스템 설정 따르기"),
              ],
          },
          {
            label: "확대",
            accelerator: "Ctrl+Plus",
            registerAccelerator: false,
            click: () => setZoom(zoom + 10),
          },
          {
            label: "축소",
            accelerator: "Ctrl+-",
            registerAccelerator: false,
            click: () => setZoom(zoom - 10),
          },
          {
            label: "기본 크기",
            accelerator: "Ctrl+0",
            registerAccelerator: false,
            click: () => setZoom(100),
          },
        ],
      },
      {
        label: "설정(&S)",
        submenu: [
          item("환경 설정…", "Ctrl+,", "settings"),
          item("사용자 CSS 편집…", "Ctrl+Shift+E", "editCss"),
          item("CSS 다시 적용", "F5", "reloadCss"),
        ],
      },
      {
        label: "도움말",
        submenu: [
          {
            label: "업데이트 확인…",
            click: () => command("checkUpdate"),
          },
        ],
      },
    ]),
  );
}

async function deliverFiles() {
  if (!ready || !pending.length) return;
  const files = await readAll(pending.splice(0));
  if (!win.isDestroyed()) win.webContents.send("textify:files", files);
}

function windowControls() {
  return nativeTheme.shouldUseDarkColors
    ? { color: "#191b1f", symbolColor: "#e2e5ea", height: 36 }
    : { color: "#f1f3f7", symbolColor: "#202630", height: 36 };
}

function windowBackground() {
  return nativeTheme.shouldUseDarkColors ? "#202327" : "#fbfcfe";
}

async function showPreferences(
  settings: Settings,
  section: "general" | "css" = "general",
) {
  if (preferencesWindow) {
    preferencesWindow.focus();
    return;
  }
  preferenceDraft = settings;
  preferenceSection = section;
  const child = new BrowserWindow({
    parent: win,
    modal: true,
    ...preferencesBounds(win.getBounds()),
    minWidth: 510,
    minHeight: 380,
    icon: join(__dirname, "icon.png"),
    title: "환경 설정 — Textify",
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
    },
  });
  preferencesWindow = child;
  child.setMenu(null);
  child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  child.webContents.on("will-navigate", (event) => event.preventDefault());
  child.on("closed", () => {
    preferencesWindow = null;
  });
  try {
    await child.loadFile(join(__dirname, "settings.html"));
  } catch (error) {
    child.close();
    throw error;
  }
}
function currentWindowPlacement(): WindowPlacement {
    return { bounds: win.getNormalBounds(), maximized: win.isMaximized() };
}

async function persistSettings(settings: Settings) {
    await atomicWrite(
        statePath,
        JSON.stringify({ settings, session: savedSession, windowPlacement: currentWindowPlacement() }),
    );
    nativeTheme.themeSource = settings.theme;
    const preview = Menu.getApplicationMenu()?.getMenuItemById("preview");
    if (preview) preview.enabled = !settings.plainText;
    const themeItem = Menu.getApplicationMenu()?.getMenuItemById(`theme:${settings.theme}`);
    if (themeItem) themeItem.checked = true;
}

async function launch() {
  const raw = await readFile(statePath, "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return "{}";
  });
  const state = JSON.parse(raw);
  const settings = { ...defaultSettings, ...state.settings } as Settings;
  nativeTheme.themeSource = settings.theme;
  const placement: WindowPlacement | undefined = state.windowPlacement;

  win = new BrowserWindow({
    icon: join(__dirname, "icon.png"),
    titleBarStyle: "hidden",
    titleBarOverlay: windowControls(),
    width: 980,
    height: 700,
    ...minimumSize,
    ...restoreBounds(placement),
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  if (placement?.maximized === true) win.maximize();
  installMenu();
  Menu.getApplicationMenu()!.getMenuItemById("preview")!.enabled = !settings.plainText;
  win.setMenuBarVisibility(false);
  const updates = configureUpdates(win);
  ipcMain.handle("textify:check-update", () => updates.checkVersion());
  ipcMain.handle("textify:download-update", () => updates.download());
  const updateWindowTheme = () => {
    win.setTitleBarOverlay(windowControls());
    win.setBackgroundColor(windowBackground());
  };
  nativeTheme.on("updated", updateWindowTheme);
  win.once("closed", () => nativeTheme.off("updated", updateWindowTheme));
  win.webContents.on("before-input-event", (event, input) => {
    if (input.key === "Alt" && !input.control && !input.meta) {
      event.preventDefault();
      if (input.type === "keyDown" && ready && !input.isAutoRepeat) {
          win.webContents.send("textify:intercepted-key", "Alt");
      }
      return;
    }
    if (input.type !== "keyDown" || !input.control || input.alt || input.meta)
      return;
    const step = ["+", "="].includes(input.key)
      ? 10
      : input.key === "-"
        ? -10
        : null;
    if (step === null && input.key !== "0") return;
    event.preventDefault();
    if (ready && !input.isAutoRepeat) win.webContents.send("textify:intercepted-key", "zoom");
    setZoom(step === null ? 100 : zoom + step);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.on("close", (event) => {
    if (preferencesWindow && !exiting) {
      event.preventDefault();
      preferencesWindow.focus();
      return;
    }
    if (ready && !exiting) {
      event.preventDefault();
      command("quit");
    }
  });
  ipcMain.handle("textify:start", async () => {
    const session: Session | undefined = state.session;
    // Older workspaces also included clean tabs.
    const pending = session?.tabs.filter(tab =>
        tab.text !== tab.savedText ||
        (tab.newline ?? tab.file?.newline ?? "\n") !== (tab.file?.newline ?? "\n")
    ) ?? [];
    savedSession = pending.length ? {
        tabs: pending,
        active: pending.find(tab => tab.id === session?.active)?.id ?? pending[0].id,
    } : null;
    ready = true;
    updates.start();
    void deliverFiles();
    return { settings, session: savedSession, css: await css() };
  });
  ipcMain.handle("textify:menu", (event, bottom: number) => {
    if (event.sender !== win.webContents || !Number.isFinite(bottom)) return;
    const y = Math.max(0, Math.round(bottom * win.webContents.getZoomFactor()));
    Menu.getApplicationMenu()?.popup({ window: win, x: 0, y });
  });
  ipcMain.handle("textify:preferences", (event, settings, section, openImages: string[] = []) => {
    if (event.sender !== win.webContents || preferencesWindow) return;
    const sessionImages = (savedSession?.tabs ?? []).flatMap(tab => [
      ...referencedClipboardImages(tab.text),
      ...referencedClipboardImages(tab.savedText),
    ]);
    protectedImages = new Set([...openImages.filter(id => clipboardImageId.test(id)), ...sessionImages]);
    return showPreferences(settings, section);
  });
  ipcMain.handle("textify:image-thumbnail", (event, type, value, previous) => {
    if (event.sender === win.webContents) return images.thumbnail(type, value, previous);
  });
  ipcMain.handle("textify:image-capture", (event, source: Uint8Array) => {
    if (event.sender === win.webContents) return images.captureClipboard(source);
  });
  ipcMain.handle("textify:image-action", (event, type, value, action) => {
    if (event.sender === win.webContents && ["open", "paint", "copy"].includes(action)) {
      return images.action(type, value, action);
    }
  });
  ipcMain.handle("textify:image-menu", event => {
    if (event.sender !== win.webContents) return;
    return new Promise<ImageAction | undefined>(done => {
      let selected: ImageAction | undefined;
      const item = (label: string, action: ImageAction) => ({ label, click: () => { selected = action; } });
      Menu.buildFromTemplate([
        item("열기", "open"),
        item("그림판으로 열기", "paint"),
        { type: "separator" },
        item("복사", "copy"),
        item("잘라내기", "cut"),
        item("삭제", "delete"),
      ]).popup({ window: win, callback: () => done(selected) });
    });
  });
  ipcMain.handle("preferences:image-storage", async (event, clean) => {
    const child = preferencesWindow;
    if (!child || event.sender !== child.webContents) return;
    const storage = await images.status(protectedImages);
    if (clean !== true || storage.cleanableBytes === 0) return storage;
    const response = await dialog.showMessageBox(child, {
      message: "사용하지 않는 임시 이미지를 삭제할까요?",
      detail: "이 작업은 되돌릴 수 없습니다.",
      buttons: ["취소", "삭제"],
      cancelId: 0,
      defaultId: 0,
    });
    return response.response === 1 ? images.status(protectedImages, true) : storage;
  });
  ipcMain.handle("preferences:get", async () => ({
    settings: preferenceDraft,
    section: preferenceSection,
    css: await css(),
  }));
  ipcMain.handle("preferences:default-css", (event) => {
    if (event.sender !== preferencesWindow?.webContents)
      throw Error("환경 설정 창에서만 사용할 수 있습니다.");
    return readFile(defaultCssPath, "utf8");
  });
  ipcMain.handle("preferences:folder", async (_, current: string) => {
    if (!preferencesWindow) return undefined;
    const result = await dialog.showOpenDialog(preferencesWindow, {
      defaultPath: current || app.getPath("documents"),
      properties: ["openDirectory"],
    });
    return result.filePaths[0];
  });
  ipcMain.handle(
    "preferences:save",
    async (event, settings: Settings, updatedCss?: string) => {
      const child = preferencesWindow;
      if (!child || event.sender !== child.webContents) return;
      if (typeof updatedCss === "string")
        await atomicWrite(cssPath, updatedCss);
      await persistSettings(settings);
      win.webContents.send("textify:preferences-saved", settings);
      if (!child.isDestroyed()) child.close();
    },
  );
  ipcMain.handle("textify:open", async () => {
    const result = await dialog.showOpenDialog(win, {
      filters: [
        {
          name: "텍스트 및 마크다운",
          extensions: ["txt", "md", "markdown"],
        },
        ...filters,
      ],
      properties: ["openFile", "multiSelections"],
    });
    return readAll(result.filePaths);
  });
  ipcMain.handle("textify:save", (_, request) => save(request));
  ipcMain.handle("textify:save-settings", (event, settings: Settings) => {
      if (event.sender === win.webContents) return persistSettings(settings);
  });
  ipcMain.handle("textify:store", (_, settings, session) =>
    atomicWrite(statePath, JSON.stringify({ settings, session, windowPlacement: currentWindowPlacement() })),
  );
  ipcMain.handle("textify:css", () => css());
  ipcMain.handle("textify:finish", () => {
    exiting = true;
    win.close();
  });
  await win.loadFile(join(__dirname, "index.html"));
}

if (!app.requestSingleInstanceLock({ paths: pending })) app.quit();
else {
  app.on("second-instance", (_, _argv, _cwd, data) => {
    const paths = (data as { paths?: string[] }).paths ?? [];
    pending.push(...paths);
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    void deliverFiles();
  });
  app.setAppUserModelId("local.textify.editor");
  app
    .whenReady()
    .then(launch)
    .catch((error) => {
      dialog.showErrorBox("Textify", String(error));
      app.quit();
    });
}
