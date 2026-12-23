import type { ImageAction, ImageStorage, ImageThumbnail } from "./image-reference";

export type Encoding = "utf8" | "utf8-bom" | "utf16le" | "utf16be" | "cp949";
export type Newline = "\n" | "\r\n" | "\r";
export interface DocumentFile {
  path: string;
  name: string;
  encoding: Encoding;
  newline: Newline;
  revision: string;
}
export interface OpenDocument {
  file: DocumentFile;
  text: string;
}
export interface Settings {
  theme: "light" | "dark" | "system";
  uiFont: string;
  editorFont: string;
  exitMode: "ask" | "restore";
  typingSound: boolean;
  typingVolume: number;
  spellcheck: boolean;
  plainText: boolean;
  preview: boolean;
  excludeWhitespace: boolean;
  lineNumbers: boolean;
  markdownGutter: boolean;
  indent: "spaces" | "tab";
  indentWidth: number;
  defaultFolder: string;
  filenameTemplate: string;
}
export const defaultSettings: Settings = {
  theme: "dark",
  uiFont: "",
  editorFont: "",
  exitMode: "ask",
  typingSound: false,
  typingVolume: 120,
  spellcheck: false,
  plainText: false,
  preview: false,
  excludeWhitespace: false,
  lineNumbers: true,
  markdownGutter: true,
  indent: "spaces",
  indentWidth: 4,
  defaultFolder: "",
  filenameTemplate: "Untitled",
};
export interface TabSnapshot {
  id: string;
  file: DocumentFile | null;
  newline?: Newline;
  savedText: string;
  text: string;
  anchor: number;
  head: number;
  scrollTop: number;
  scrollLeft: number;
}
export interface Session {
  active: string;
  tabs: TabSnapshot[];
}
export type Command =
  | "new"
  | "open"
  | "save"
  | "saveAs"
  | "closeTab"
  | "quit"
  | "find"
  | "undo"
  | "redo"
  | "preview"
  | `theme:${Settings["theme"]}`
  | "settings"
  | "reloadCss"
  | "editCss"
  | "checkUpdate";
export interface Preferences {
  get(): Promise<{
    settings: Settings;
    section: "general" | "css";
    css: string;
  }>;
  defaultCss(): Promise<string>;
  imageStorage(clean?: boolean): Promise<ImageStorage>;
  save(settings: Settings, css?: string): Promise<void>;
  folder(current: string): Promise<string | undefined>;
}
export interface UpdateStatus {
    current: string;
    latest: string;
    comparison: number;
    canDownload: boolean;
}
export interface Desktop {
  checkUpdate(): Promise<UpdateStatus>;
  downloadUpdate(): Promise<void>;
  onUpdate(handler: (version: string | null) => void): void;
  menu(bottom: number): Promise<void>;
  preferences(settings: Settings, section?: "general" | "css", protectedImages?: string[]): Promise<void>;
  imageFilePath(file: File): string;
  imageThumbnail(type: string, value: string, previous?: string): Promise<ImageThumbnail | null>;
  captureImage(source: Uint8Array): Promise<string | null>;
  imageAction(type: string, value: string, action: "open" | "paint" | "copy"): Promise<boolean>;
  imageMenu(): Promise<ImageAction | undefined>;
  onInterceptedKey(handler: (key: "Alt" | "zoom") => void): void;
  onZoom(handler: (percent: number) => void): void;
  onPreferences(handler: (settings: Settings) => void): void;
  start(): Promise<{
    settings: Settings;
    session: Session | null;
    css: string;
  }>;
  open(): Promise<OpenDocument[]>;
  save(request: {
    file: DocumentFile | null;
    newline: Newline;
    text: string;
    saveAs: boolean;
    openPaths: string[];
    settings: Settings;
  }): Promise<DocumentFile | null>;
  store(settings: Settings, session: Session | null): Promise<void>;
  saveSettings(settings: Settings): Promise<void>;
  css(): Promise<string>;
  finish(): Promise<void>;
  onFiles(handler: (files: OpenDocument[]) => void): void;
  onCommand(handler: (command: Command) => void): void;
}
declare global {
  interface Window {
    textify: Desktop;
    preferences: Preferences;
  }
}
