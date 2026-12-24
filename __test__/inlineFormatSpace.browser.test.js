const {openEditorPage, newEditor} = require("./util/editorHarness");

describe("inline formatting of a selection with edge whitespace", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    const select = (mode, start, end) => page.evaluate((mode, start, end) => {
        const element = window.testEditor.vditor[mode].element;
        element.focus();
        if (mode === "sv") {
            element.setSelectionRange(start, end);
        } else {
            const text = element.querySelector("p").firstChild;
            getSelection().setBaseAndExtent(text, start, text, end);
        }
    }, mode, start, end);
    const click = command => page.evaluate(command => {
        window.testEditor.vditor.element.querySelector(`.vditor-toolbar [data-type="${command}"]`).click();
    }, command);
    const getState = () => page.evaluate(() => ({
        value: window.testEditor.getValue(),
        selection: window.testEditor.getSelection(),
    }));

    for (const mode of ["ir", "sv"]) {
        for (const [command, mark, key] of [["bold", "**", "b"], ["italic", "*", "i"], ["strike", "~~", "d"]]) {
            it.each([
                ["trailing", "a word b", 2, 7, `a ${mark}word${mark} b\n`],
                ["leading", "a word b", 1, 6, `a ${mark}word${mark} b\n`],
                ["leading and trailing", "a  word  b", 1, 9, `a  ${mark}word${mark}  b\n`],
                ["no", "a word b", 2, 6, `a ${mark}word${mark} b\n`],
            ])(`${mode}: ${command} with %s whitespace`, async (_name, value, start, end, expected) => {
                await newEditor(page, {mode, value});
                await select(mode, start, end);
                await click(command);
                expect(await getState()).toEqual({value: expected, selection: "word"});
            });

            it(`${mode}: ${command} hotkey with trailing whitespace supports undo and redo`, async () => {
                await newEditor(page, {mode, value: "a word b"});
                await select(mode, 2, 7);
                await page.keyboard.down("Control");
                await page.keyboard.press(key);
                await page.keyboard.up("Control");
                const result = await page.evaluate(() => {
                    const instance = window.testEditor;
                    const after = instance.getValue();
                    instance.vditor.undo.undo(instance.vditor);
                    const undo = instance.getValue();
                    instance.vditor.undo.redo(instance.vditor);
                    return {after, undo, redo: instance.getValue()};
                });
                const formatted = `a ${mark}word${mark} b\n`;
                expect(result).toEqual({after: formatted, undo: "a word b\n", redo: formatted});
            });

            it(`${mode}: ${command} leaves a whitespace-only selection unchanged`, async () => {
                await newEditor(page, {mode, value: "a  b"});
                await select(mode, 1, 3);
                await click(command);
                expect(await getState()).toEqual({value: "a  b\n", selection: "  "});
            });

            it(`${mode}: ${command} across lines keeps the inner line break`, async () => {
                await newEditor(page, {mode, value: "a one\ntwo b"});
                await select(mode, 1, 10);
                await click(command);
                expect(await getState()).toEqual({value: `a ${mark}one\ntwo${mark} b\n`, selection: "one\ntwo"});
            });
        }

        it(`${mode}: inline code keeps the selected whitespace`, async () => {
            await newEditor(page, {mode, value: "a word b"});
            await select(mode, 2, 7);
            await click("inline-code");
            expect((await getState()).value).toBe("a `word `b\n");
        });
    }

    it.each(["bold", "italic", "strike"])("ir: toggles %s off after trimming the selection", async command => {
        await newEditor(page, {mode: "ir", value: "a word b"});
        await select("ir", 2, 7);
        await click(command);
        await page.waitForFunction(command => window.testEditor.vditor.element
            .querySelector(`.vditor-toolbar [data-type="${command}"]`)
            .classList.contains("vditor-menu--current"), {}, command);
        await click(command);
        expect(await getState()).toEqual({value: "a word b\n", selection: "word"});
    });

    it.each([["bold", "**"], ["italic", "*"], ["strike", "~~"]])(
        "wysiwyg: keeps %s markdown unchanged", async (command, mark) => {
            await newEditor(page, {mode: "wysiwyg", value: "a word b"});
            await select("wysiwyg", 2, 7);
            await click(command);
            expect((await getState()).value).toBe(`a ${mark}word${mark} b\n`);
        });
});
