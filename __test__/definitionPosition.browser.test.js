const {openEditorPage, newEditor} = require("./util/editorHarness");

describe("definition positions after input", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    for (const mode of ["ir", "wysiwyg"]) {
        it.each([
            ["mixed", "text[^1] and a [link][r]\n\n[^1]: note\n\n[r]: http://example.com\n\nend", "text"],
            ["quote", "> [link][r]\n>\n> [r]: http://example.com\n\nend", "link"],
            ["list", "* [link][r]\n\n  [r]: http://example.com\n\nend", "link"],
            ["quoted footnote", "> text[^1]\n>\n> [^1]: note\n\nend", "text"],
            ["separate definitions", "[a]: /one\n\ntext [a] [b]\n\n[b]: /two\n\nend", "text"],
            ["outside a quote", "text [link][r]\n\n> [r]: /url\n\nend", "text"],
            ["footnote body", "text[^1]\n\n[^1]: note\n\nend", "note"],
            ["link destination", "[link][r]\n\n[r]: https://example.com\n\nend", "example.com"],
            ["unrelated paragraph", "text\n\n> [link][r]\n>\n> [r]: /url\n\nend", "text"],
        ])(`${mode} keeps %s in place`, async (_name, value, target) => {
            await newEditor(page, {mode, value});
            const read = () => page.evaluate(mode => {
                const editor = window.testEditor;
                const element = editor.vditor[mode].element;
                return {
                    markdown: editor.getValue(),
                    links: element.querySelectorAll("[data-type='link-ref']").length,
                    notes: element.querySelectorAll("[data-type='footnotes-ref']").length,
                };
            }, mode);
            const before = await read();
            await page.evaluate((mode, target) => {
                const root = window.testEditor.vditor[mode].element;
                root.focus();
                const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
                while (nodes.nextNode()) {
                    const node = nodes.currentNode;
                    if (node.data.includes(target)) {
                        getSelection().collapse(node, node.data.indexOf(target) + target.length);
                        return;
                    }
                }
                throw new Error("Text not found");
            }, mode, target);
            await page.keyboard.type("XY");
            expect(await read()).toEqual({...before, markdown: before.markdown.replace(target, target + "XY")});
        });
    }
});
