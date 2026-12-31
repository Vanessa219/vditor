const {newEditor, openEditorPage} = require("./util/editorHarness");
const modifier = process.platform === "darwin" ? "Meta" : "Control";

describe("whole document Markdown paste", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    const shortcut = async key => {
        await page.keyboard.down(modifier);
        await page.keyboard.press(key);
        await page.keyboard.up(modifier);
    };
    const prepare = async (mode, markdown, undoDelay = 0) => {
        await newEditor(page, {mode, undoDelay, toolbar: ["undo", "redo"]});
        await page.evaluate(markdown => {
            const instance = window.testEditor;
            instance.setValue(markdown, true);
            const root = instance.vditor[instance.getCurrentMode()].element;
            root.focus();
            getSelection().collapse(root, 0);
        }, markdown);
    };
    const selectAll = async () => {
        await shortcut("a");
        expect(await page.evaluate(() => {
            const state = window.testEditor.vditor;
            const root = state[state.currentMode].element;
            const range = getSelection().getRangeAt(0);
            return range.startContainer === root && range.startOffset === 0 &&
                range.endContainer === root && range.endOffset === root.childNodes.length;
        })).toBe(true);
    };
    const paste = (text, html) => page.evaluate(({text, html, modifier}) => {
        const state = window.testEditor.vditor;
        const root = state[state.currentMode].element;
        root.dispatchEvent(new KeyboardEvent("keydown", {
            key: "v", code: "KeyV", ctrlKey: modifier === "Control", metaKey: modifier === "Meta", bubbles: true,
        }));
        const data = new DataTransfer();
        data.setData("text/plain", text);
        if (html) {
            data.setData("text/html", html);
        }
        root.dispatchEvent(new ClipboardEvent("paste", {
            clipboardData: data, bubbles: true, cancelable: true,
        }));
    }, {text, html, modifier});
    const value = () => page.evaluate(() => window.testEditor.getValue());

    for (const mode of ["ir", "wysiwyg"]) {
        it(`${mode}: replaces a list with a paragraph and keeps typing, undo and redo in the document`, async () => {
            const original = "- one\n- two\n";
            await prepare(mode, original);
            await selectAll();
            await paste("new");
            expect(await value()).toBe("new\n");
            await page.keyboard.type("!");
            expect(await value()).toBe("new!\n");
            for (const [key, expected] of [["z", "new\n"], ["z", original], ["y", "new\n"], ["y", "new!\n"]]) {
                await shortcut(key);
                expect(await value()).toBe(expected);
            }
        });

        it(`${mode}: does not leave an empty paragraph before a pasted list`, async () => {
            await prepare(mode, "before\n");
            await selectAll();
            await paste("- first\n- last\n");
            expect(await value()).toBe("- first\n- last\n");
            await page.keyboard.type("!");
            expect(await value()).toBe("- first\n- last!\n");
        });

        it(`${mode}: keeps the list when selecting all text inside its only item`, async () => {
            await prepare(mode, "- one\n");
            await page.evaluate(() => {
                const state = window.testEditor.vditor;
                getSelection().selectAllChildren(state[state.currentMode].element.querySelector("li"));
            });
            await paste("new");
            expect(await value()).toBe("- new\n");
        });

        it(`${mode}: replaces a loose list with a fenced block supplied as plain Markdown`, async () => {
            await prepare(mode, "- a\n\n- b\n");
            await selectAll();
            await paste("~~~txt\none\ntwo\n~~~\n");
            const fence = mode === "ir" ? "~~~" : "```";
            expect(await value()).toBe(fence + "txt\none\ntwo\n" + fence + "\n");
        });

        it(`${mode}: replaces a paragraph with a task table and undoes pending input`, async () => {
            await prepare(mode, "before\n", 60000);
            await selectAll();
            await paste("- [ ] \n  |a|\n  |-|\n  |b|\n\nafter\n");
            const inserted = await value();
            expect(inserted).toMatch(/^- \[ \]/);
            expect(inserted).toContain("| b |");
            expect(inserted).toMatch(/\n\nafter\n$/);
            await shortcut("z");
            expect(await value()).toBe("before\n");
            await shortcut("y");
            expect(await value()).toBe(inserted);
        });

        it(`${mode}: keeps the selected link label and rich clipboard formatting`, async () => {
            await prepare(mode, "label\n");
            await selectAll();
            await paste("https://example.org");
            expect(await value()).toContain("[label](https://example.org)");
            await prepare(mode, "before\n");
            await selectAll();
            await paste("ignored", "<strong>bold</strong>");
            expect((await value()).trim()).toBe("**bold**");
        });

        it.each([
            ["- a\n- b\n", "https://example.org", "[ab](https://example.org)\n"],
            ["- [ ] ![icon](icon.png)\n", "new", "new\n"],
            ["![](icon.png)\n", "new", "new\n"],
            ["***\n", "new", "new\n"],
            ["---\n", "new", "new\n"],
        ])(`${mode}: replaces all of %j in a single undo step`, async (source, text, expected) => {
            await prepare(mode, source);
            const original = await value();
            await selectAll();
            await paste(text);
            expect(await value()).toBe(expected);
            await shortcut("z");
            expect(await value()).toBe(original);
            await shortcut("y");
            expect(await value()).toBe(expected);
        });

        it(`${mode}: keeps the current document selected if conversion produces no content`, async () => {
            await prepare(mode, "original\n");
            await selectAll();
            await page.evaluate(() => {
                const state = window.testEditor.vditor;
                state.lute[state.currentMode === "ir" ? "Md2VditorIRDOM" : "Md2VditorDOM"] = () => "";
            });
            await paste("empty result");
            expect(await value()).toBe("original\n");
            expect(await page.evaluate(() => getSelection().toString())).toBe("original");
        });
    }
});
