const {openEditorPage, newEditor} = require("./util/editorHarness");

describe("preview Markdown snapshots", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    it.each(["ir", "wysiwyg"])("serializes %s once when opening a preview", async mode => {
        await newEditor(page, {mode, toolbar: ["preview"], value: "Some **text**"});
        const calls = await page.evaluate(mode => {
            const editor = window.testEditor;
            const state = editor.vditor;
            const method = mode === "ir" ? "VditorIRDOM2Md" : "VditorDOM2Md";
            const convert = state.lute[method].bind(state.lute);
            let reads = 0;
            state.lute[method] = html => {
                reads++;
                return convert(html);
            };
            editor.renderPreview();
            const hidden = reads;
            state.toolbar.elements.preview.firstElementChild.click();
            return {hidden, visible: reads};
        }, mode);
        await page.waitForFunction(() =>
            window.testEditor.vditor.preview.previewElement.querySelector("strong")?.textContent === "text");
        expect(calls).toEqual({hidden: 0, visible: 1});
    });

    it("shares the normalized SV input with the delayed preview", async () => {
        await newEditor(page, {mode: "sv", undoDelay: 800});
        const result = await page.evaluate(() => {
            const state = window.testEditor.vditor;
            const field = state.sv.element;
            const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
            let reads = 0;
            Object.defineProperty(field, "value", {
                get() { reads++; return value.get.call(this); },
                set: value.set,
            });
            let input;
            state.options.input = text => {
                input = text;
                field.value = "later";
            };
            field.value = "**one\u00a0two**";
            field.dispatchEvent(new InputEvent("input", {bubbles: true}));
            return {input, reads};
        });
        await page.waitForFunction(() =>
            window.testEditor.vditor.preview.previewElement.querySelector("strong")?.textContent === "one two");
        expect(result).toEqual({input: "**one two**\n", reads: 1});
    });

    it("cancels pending renders for blank Markdown and explicit HTML", async () => {
        await newEditor(page, {mode: "sv"});
        const result = await page.evaluate(async () => {
            const editor = window.testEditor;
            const preview = editor.vditor.preview.previewElement;
            editor.renderPreview("<b>previous</b>");
            editor.setValue("queued");
            editor.setValue(" \t\n\u00a0\ufeff");
            await new Promise(resolve => setTimeout(resolve, 0));
            const blank = preview.innerHTML;
            editor.setValue("queued again");
            editor.renderPreview("<b>custom</b>");
            await new Promise(resolve => setTimeout(resolve, 0));
            return {blank, html: preview.innerHTML};
        });
        expect(result).toEqual({blank: "", html: "<b>custom</b>"});
    });
});
