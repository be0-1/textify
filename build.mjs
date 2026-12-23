import { build } from "esbuild";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

await mkdir("dist", { recursive: true });
const [desktop, renderer] = await Promise.all([
  build({
    entryPoints: ["src/main.ts", "src/preload.ts"],
    outdir: "dist",
    outExtension: { ".js": ".cjs" },
    bundle: true,
    platform: "node",
    target: "node22",
    external: ["electron"],
    metafile: true,
  }),
  build({
    entryPoints: ["src/renderer.ts", "src/settings.ts"],
    outdir: "dist",
    bundle: true,
    platform: "browser",
    target: "chrome130",
    loader: { ".ogg": "binary" },
    minify: true,
    metafile: true,
  }),
  copyFile("icon/Textify_Icon_02_320x320_round.png", "dist/icon.png"),
  ...["index.html", "settings.html", "style.css", "custom.css"].map((file) =>
    copyFile("src/" + file, "dist/" + file),
  ),
]);

const packageFolders = new Set();
for (const result of [desktop, renderer]) {
  for (const input of Object.keys(result.metafile.inputs)) {
    const parts = input.split("/");
    const index = parts.lastIndexOf("node_modules");
    if (index < 0) continue;
    const scoped = parts[index + 1].startsWith("@");
    packageFolders.add(parts.slice(0, index + (scoped ? 3 : 2)).join("/"));
  }
}
const notices = await Promise.all(
  [...packageFolders].sort().map(async (folder) => {
    const metadata = JSON.parse(
      await readFile(join(folder, "package.json"), "utf8"),
    );
    const licenseFiles = (await readdir(folder)).filter((name) =>
      /^(licen[cs]e|notice|copying)(\..+)?$/i.test(name),
    );
    if (!licenseFiles.length)
      throw Error("License notice missing for " + metadata.name);
    const texts = await Promise.all(
      licenseFiles.sort().map((name) => readFile(join(folder, name), "utf8")),
    );
    return (
      metadata.name +
      " " +
      metadata.version +
      " (" +
      metadata.license +
      ")\n\n" +
      texts.map((text) => text.trim()).join("\n\n")
    );
  }),
);
await writeFile(
  "dist/THIRD-PARTY-NOTICES.txt",
  [await readFile("src/typing-sound-NOTICE.txt", "utf8").then(text => text.trim()), ...notices]
    .join("\n\n" + "=".repeat(68) + "\n\n") + "\n",
);
