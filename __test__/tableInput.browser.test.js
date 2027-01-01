const {openEditorPage, newEditor} = require("./util/editorHarness");

describe("typing in tables", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    it.each(["ir", "wysiwyg"])("only converts the header and edited body row in %s", async mode => {
        await newEditor(page, {mode, value: "| H | B |\n| :--- | ---: |\n| A | **bold** |\n| B | text |\n| C | end |\n"});
        await page.evaluate(mode => {
            const state = window.testEditor.vditor;
            const root = state[mode].element;
            root.focus();
            const table = root.querySelector("table");
            window.unchangedRows = [table.rows[0], table.rows[1], table.rows[3]];
            const method = mode === "ir" ? "SpinVditorIRDOM" : "SpinVditorDOM";
            const spin = state.lute[method].bind(state.lute);
            window.rowCounts = [];
            state.lute[method] = html => {
                window.rowCounts.push(html.match(/<tr\b/g).length);
                return spin(html);
            };
            const text = table.rows[2].cells[1].firstChild;
            getSelection().collapse(text, text.length);
        }, mode);
        await page.keyboard.type("xy");
        const result = await page.evaluate(mode => {
            const table = window.testEditor.vditor[mode].element.querySelector("table");
            return {
                rowCounts: window.rowCounts,
                retained: window.unchangedRows.every(row => row.isConnected),
                text: table.rows[2].cells[1].textContent,
                markdown: window.testEditor.getValue(),
            };
        }, mode);
        expect(result.rowCounts).toEqual([2, 2]);
        expect(result.retained).toBe(true);
        expect(result.text).toBe("textxy");
        expect(result.markdown).toContain("**bold**");
        expect(result.markdown).toContain("textxy");
    });
});
