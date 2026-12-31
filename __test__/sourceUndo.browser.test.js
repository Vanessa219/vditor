const {newEditor, openEditorPage} = require("./util/editorHarness");

describe("source undo snapshots", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    const start = async (value, from, to = from, undoDelay = 0) => {
        await newEditor(page, {mode: "sv", undoDelay, toolbar: ["undo", "redo"]});
        await page.evaluate(({value, from, to}) => {
            window.testEditor.setValue(value, true);
            const input = window.testEditor.vditor.sv.element;
            input.focus();
            input.setSelectionRange(from, to, "backward");
        }, {value, from, to});
    };

    const snapshot = action => page.evaluate(action => {
        const state = window.testEditor.vditor;
        if (action) {
            state.undo[action](state);
        }
        const {value, selectionStart, selectionEnd, selectionDirection} = state.sv.element;
        return {value, selectionStart, selectionEnd, selectionDirection};
    }, action);

    it("keeps a literal <wbr> in place across consecutive edits and cursor moves", async () => {
        const value = "A<wbr>B\n";
        await start(value, value.length - 1);
        const initial = await snapshot();
        await page.keyboard.type("x");
        const first = await snapshot();
        await page.keyboard.type("y");
        const second = await snapshot();
        expect(second.value).toBe("A<wbr>Bxy\n");
        await page.evaluate(() => {
            const state = window.testEditor.vditor;
            state.sv.element.setSelectionRange(0, 0);
            state.undo.addToUndoStack(state);
        });
        expect(await snapshot("undo")).toEqual(first);
        expect(await snapshot("undo")).toEqual(initial);
        expect(await snapshot("redo")).toEqual(first);
        expect(await snapshot("redo")).toEqual(second);
    });

    it.each([0, 60000])("restores the first selection among literal markers with undoDelay %i", async undoDelay => {
        const value = "前<wbr>two<wbr><wbr>后";
        const from = value.indexOf("two");
        await start(value, from, from + 3, undoDelay);
        const initial = await snapshot();
        expect(initial.selectionDirection).toBe("backward");
        await page.keyboard.type("z");
        const edited = await snapshot();
        expect(edited.value).toBe("前<wbr>z<wbr><wbr>后");
        expect(await snapshot("undo")).toEqual(initial);
        expect(await snapshot("redo")).toEqual(edited);
    });
});
