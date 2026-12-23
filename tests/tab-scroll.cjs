// After npm run build, run electron tests/tab-scroll.cjs [--markdown]
const { app } = require("electron"), fs = require("fs"), { join } = require("path"), assert = require("assert/strict");
const profile = fs.mkdtempSync(join(app.getPath("temp"), "textify-scroll-"));
app.setPath("userData", profile);
const tabs = [0, 1].map(i => ({ id: String(i), file: null, anchor: 0, head: 0, savedText: "", scrollTop: 0, scrollLeft: 0, text: Array.from({ length: i ? 350 : 2400 }, (_, j) => j + " " + ("가나다 abc ".repeat(i ? 2 : 15 + j % 11))).join("\n") }));
fs.writeFileSync(join(profile, "workspace.json"), JSON.stringify({ settings: { plainText: !process.argv.includes('--markdown'), preview: true }, session: { active: "0", tabs } }));
const wait = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => app.exit(2), 20000);
app.once("browser-window-created", (_, win) => {
    const wc = win.webContents, js = code => wc.executeJavaScript(code);
    wc.setBackgroundThrottling(false);
    wc.once("did-finish-load", async () => {
        try {
            win.setSize(980, 650);
            await wait(600);
            await js('const sc=document.querySelector(".cm-scroller");sc.scrollTop=sc.scrollHeight*.42');
            await wait(500);
            const read = () => js('(()=>{const top=sc.getBoundingClientRect().top;const l=[...document.querySelectorAll(".cm-line")].find(l=>l.getBoundingClientRect().bottom>top+1);return [parseInt(l.textContent),Math.round(l.getBoundingClientRect().top-top),sc.scrollTop]})()');
            const start = await read();
            console.log("initial", start);
            const check = async () => { const now = await read(); console.log(now); assert.equal(now[0], start[0]); assert.ok(Math.abs(now[1] - start[1]) <= 1); };
            for (let i = 0; i < 6; i++) {
                for (const n of [1, 0]) {
                    await js('document.querySelectorAll(".tab-title")[' + n + '].click()');
                    await wait(180);
                }
                await check();
            }
            await js('document.querySelectorAll(".tab-title")[1].click()');
            await wait(250);
            win.setSize(710, 550);
            await wait(300);
            await js('document.querySelectorAll(".tab-title")[0].click()');
            await wait(300);
            await check();
            await js('for(let i=0;i<8;i++)document.querySelectorAll(".tab-title")[1-i%2].click()');
            await wait(400);
            await check();
            for (const width of [700, 980, 1200, 980]) {
                win.setSize(width, 700);
                await wait(400);
                await check();
            }
            console.log("PASS");
            app.exit(0);
        }
        catch (e) {
            console.error(e);
            app.exit(1);
        }
    });
});
require("../dist/main.cjs");
