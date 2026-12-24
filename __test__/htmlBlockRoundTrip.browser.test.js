const {openEditorPage, newEditor} = require("./util/editorHarness");

describe("HTML block preview boundaries", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    it.each(["ir", "wysiwyg", "sv"])("%s keeps the following blocks across repeated loads", async mode => {
        await newEditor(page, {mode});
        for (const markdown of [
            "<small>\n\na\n\nb\n\n</small>\n\nc\n",
            "<table>\n\na\n\nb\n",
            "<plaintext>\n\na\n\nb\n",
            "> </blockquote>\n>\n> a\n\nb\n",
        ]) {
            const values = await page.evaluate(source => {
                const results = [];
                for (let i = 0; i < 3; i++) {
                    window.testEditor.setValue(source);
                    source = window.testEditor.getValue();
                    results.push(source);
                }
                return results;
            }, markdown);
            expect(values).toEqual([markdown, markdown, markdown]);
        }
    });
});
