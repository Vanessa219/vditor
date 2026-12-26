const {openEditorPage, newEditor} = require("../util/editorHarness");

describe("WYSIWYG inline code", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    it("keeps horizontal padding and supports vertical caret navigation", async () => {
        await newEditor(page, {mode: "wysiwyg", value: "first paragraph\n\n`src/auth.ts`\n\nlast paragraph\n"});
        const padding = await page.evaluate(() => {
            const root = window.testEditor.vditor.wysiwyg.element;
            root.focus();
            const code = root.querySelector("code");
            getSelection().collapse(code.firstChild, 4);
            const style = getComputedStyle(code);
            return [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)];
        });
        expect(padding[0]).toBeGreaterThan(0);
        expect(padding[1]).toBe(padding[0]);
        const paragraph = () => page.evaluate(() => {
            const root = window.testEditor.vditor.wysiwyg.element;
            return [...root.children].findIndex(child => child.contains(getSelection().anchorNode));
        });
        await page.keyboard.press("ArrowUp");
        expect(await paragraph()).toBe(0);
        await page.keyboard.press("ArrowDown");
        expect(await paragraph()).toBe(1);
        await page.keyboard.press("ArrowDown");
        expect(await paragraph()).toBe(2);
    });

    it.each([
        ["td", false, "` two three`", "`a two three`"],
        ["th", true, "``two`three``", "``atwo`three``"],
    ])("keeps inline code after a line break at its start in a %s", async (tag, shift, code, typed) => {
        const cell = "one " + code + " end";
        const value = tag === "td" ? `| A |\n| - |\n| ${cell} |\n` : `| ${cell} |\n| - |\n| A |\n`;
        await newEditor(page, {value});
        const original = await page.evaluate(tag => {
            const editor = window.testEditor;
            const root = editor.vditor.wysiwyg.element;
            root.focus();
            const text = root.querySelector(tag + " code").firstChild;
            getSelection().collapse(text, text.data.startsWith("\u200b") ? 1 : 0);
            return editor.getValue();
        }, tag);
        if (shift) {
            await page.keyboard.down("Shift");
        }
        await page.keyboard.press("Enter");
        if (shift) {
            await page.keyboard.up("Shift");
        }
        const saved = await page.evaluate(() => window.testEditor.getValue());
        expect(saved).toContain("one <br />" + code + " end");
        await page.keyboard.type("a");
        expect(await page.evaluate(() => window.testEditor.getValue())).toContain("one <br />" + typed + " end");
        const history = await page.evaluate(() => {
            const editor = window.testEditor;
            const state = editor.vditor;
            return ["undo", "undo", "redo"].map(action => {
                state.undo[action](state);
                return editor.getValue();
            });
        });
        expect(history).toEqual([saved, original, saved]);
        await newEditor(page, {value: saved});
        expect(await page.evaluate(() => window.testEditor.getValue())).toBe(saved);
    });
});
