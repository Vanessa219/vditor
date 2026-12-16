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
});
