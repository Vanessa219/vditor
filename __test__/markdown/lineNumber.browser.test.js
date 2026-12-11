const fs = require("fs");
const path = require("path");
const ts = require("typescript");
const {launchBrowser} = require("../util/launchBrowser");

describe("code line number rendering", () => {
    let browser;
    let page;
    beforeAll(async () => {
        browser = await launchBrowser();
        page = await browser.newPage();
        await page.setContent('<style>code {display:block;width:160px;white-space:pre-wrap;font:16px/24px monospace}</style><pre><code></code></pre>');
        await page.addScriptTag({path: path.resolve(__dirname, "../../src/js/highlight.js/highlight.min.js")});
        const source = ts.transpileModule(fs.readFileSync(path.resolve(__dirname,
            "../../src/ts/markdown/highlightRender.ts"), "utf8"), {
            compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019},
        }).outputText;
        await page.addScriptTag({content: `(() => {
            const api = {};
            const deps = {"../constants": {Constants: {CODE_THEME: ["github"]}},
                "../util/addScript": {addScript: () => Promise.resolve()}, "../util/addStyle": {addStyle() {}}};
            new Function("exports", "require", ${JSON.stringify(source)})(api, name => deps[name] || {});
            window.renderLines = api.highlightRender;
        })();`});
    });
    afterAll(async () => { await browser?.close(); });

    it.each(["first\nsecond", "first\nsecond\n", "first\n\nsecond\n", "long ".repeat(30) + "\nsecond\n",
        "<div>& text</div>\n\tindented\n"])(
        "keeps every source line across repeated highlighting: %j", async (text) => {
            const result = await page.evaluate(async text => {
                const code = document.querySelector("code");
                code.style.whiteSpace = "pre-wrap";
                code.textContent = text;
                const values = [];
                for (let i = 0; i < 2; i++) {
                    window.renderLines({style: "github", enable: true, lineNumber: true, defaultLang: ""}, document);
                    await new Promise(resolve => setTimeout(resolve, 0));
                    values.push({text: code.textContent, rows: code.querySelectorAll(".vditor-linenumber__rows > span").length,
                        heights: Array.from(code.querySelectorAll(".vditor-linenumber__rows > span"), row => row.style.height)});
                    if (code.querySelector(".vditor-linenumber__temp")) {
                        throw new Error("Temporary measurement nodes were not removed");
                    }
                }
                return values;
            }, text);
            const count = text.replace(/\n$/, "").split("\n").length;
            for (const value of result) {
                expect(value.text).toBe(text);
                expect(value.rows).toBe(count);
                expect(value.heights.every(height => parseFloat(height) >= 24)).toBe(true);
            }
        });

    it("batches layout when measuring a long wrapped code block", async () => {
        await page.evaluate(() => {
            const code = document.querySelector("code");
            code.style.whiteSpace = "pre-wrap";
            code.textContent = Array.from({length: 200}, (_, index) =>
                index % 2 ? "short" : "0123456789 ".repeat(5).trim()).join("\n");
            code.getBoundingClientRect();
        });
        const before = await page.metrics();
        const result = await page.evaluate(async () => {
            window.renderLines({style: "github", enable: true, lineNumber: true, defaultLang: ""}, document);
            await new Promise(resolve => setTimeout(resolve, 0));
            return Array.from(document.querySelectorAll(".vditor-linenumber__rows > span"), row => row.style.height);
        });
        const after = await page.metrics();
        expect(result).toEqual(Array.from({length: 200}, (_, index) => index % 2 ? "24px" : "120px"));
        expect(after.LayoutCount - before.LayoutCount).toBeLessThan(10);
    });

    it.each(["pre-wrap", "pre-line", "pre"])("keeps line heights when using %s", async whiteSpace => {
        const heights = await page.evaluate(async whiteSpace => {
            const code = document.querySelector("code");
            code.style.whiteSpace = whiteSpace;
            code.textContent = "short\n" + "0123456789 ".repeat(5).trim();
            window.renderLines({style: "github", enable: true, lineNumber: true, defaultLang: ""}, document);
            await new Promise(resolve => setTimeout(resolve, 0));
            return Array.from(code.querySelectorAll(".vditor-linenumber__rows > span"), row => row.style.height);
        }, whiteSpace);
        expect(heights).toEqual(whiteSpace === "pre" ? ["", ""] : ["24px", "120px"]);
    });

    it("preserves row heights in a height-limited code block", async () => {
        const result = await page.evaluate(async () => {
            const style = document.createElement("style");
            style.textContent = "code::-webkit-scrollbar {width:20px}";
            document.head.appendChild(style);
            const code = document.querySelector("code");
            code.style.cssText = "white-space:pre-wrap;max-height:144px;overflow:auto";
            code.textContent = Array(4).fill("short line here").join("\n");
            window.renderLines({style: "github", enable: true, lineNumber: true, defaultLang: ""}, document);
            await new Promise(resolve => setTimeout(resolve, 0));
            const heights = Array.from(code.querySelectorAll(".vditor-linenumber__rows > span"), row => row.style.height);
            style.remove();
            code.style.cssText = "";
            return heights;
        });
        expect(result).toEqual(["24px", "24px", "24px", "24px"]);
    });
});
