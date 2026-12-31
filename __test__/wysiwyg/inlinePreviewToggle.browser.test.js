const {openEditorPage, newEditor} = require("../util/editorHarness");

describe("WYSIWYG render sources after another element is clicked", () => {
    let browser;
    let page;
    beforeAll(async () => ({browser, page} = await openEditorPage()));
    afterAll(async () => { await browser?.close(); });

    const prepare = async markdown => {
        await newEditor(page);
        await page.evaluate(markdown => {
            window.testEditor.vditor.element.id = "inlinePreviewEditor";
            window.testEditor.setValue(markdown);
        }, markdown);
        await page.waitForFunction(() => document.querySelectorAll(
            "#inlinePreviewEditor .vditor-wysiwyg__preview[data-render='2']").length === 0);
    };

    const shown = () => page.evaluate(() => Array.from(
        document.querySelectorAll("#inlinePreviewEditor .vditor-wysiwyg__block"),
        block => getComputedStyle(block.firstElementChild).display !== "none"));

    const clickAndWait = async (index, expected) => {
        const previews = await page.$$("#inlinePreviewEditor .vditor-wysiwyg__preview");
        await previews[index].click();
        await page.waitForFunction(expected => {
            const blocks = document.querySelectorAll("#inlinePreviewEditor .vditor-wysiwyg__block");
            return Array.from(blocks, block => getComputedStyle(block.firstElementChild).display !== "none")
                .join() === expected.join();
        }, {timeout: 3000}, expected).catch(() => undefined);
        return shown();
    };

    it("hides the previous inline formula source", async () => {
        await prepare("A formula $a^2$ and another one $b^2$.");
        expect(await clickAndWait(0, [true, false])).toEqual([true, false]);
        expect(await clickAndWait(1, [false, true])).toEqual([false, true]);
        expect(await clickAndWait(0, [true, false])).toEqual([true, false]);
        expect(await page.evaluate(() => window.testEditor.getValue())).toBe("A formula $a^2$ and another one $b^2$.\n");
    });

    it("hides a previous html entity source", async () => {
        await prepare("An entity &copy; and a formula $b^2$.");
        expect(await clickAndWait(0, [true, false])).toEqual([true, false]);
        expect(await clickAndWait(1, [false, true])).toEqual([false, true]);
    });

    it("hides a code block source when an inline formula is clicked", async () => {
        await prepare("```js\nconst a = 1;\n```\n\nA formula $b^2$.");
        expect(await clickAndWait(0, [true, false])).toEqual([true, false]);
        expect(await clickAndWait(1, [false, true])).toEqual([false, true]);
    });

    it("keeps hiding the previous code block source when another code block is clicked", async () => {
        await prepare("```js\nconst a = 1;\n```\n\n```js\nconst b = 2;\n```");
        expect(await clickAndWait(0, [true, false])).toEqual([true, false]);
        expect(await clickAndWait(1, [false, true])).toEqual([false, true]);
    });

    it("keeps the source open while it is clicked and edited", async () => {
        await prepare("A formula $a^2$ and another one $b^2$.");
        await clickAndWait(1, [false, true]);
        await page.click("#inlinePreviewEditor .vditor-wysiwyg__block:last-of-type > code");
        await new Promise(resolve => setTimeout(resolve, 300));
        expect(await shown()).toEqual([false, true]);
        await page.keyboard.type("x");
        await page.waitForFunction(() => window.testEditor.getValue().includes("x"));
        expect(await shown()).toEqual([false, true]);
    });
});
