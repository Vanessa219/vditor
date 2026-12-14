const {openEditorPage, newEditor} = require("./util/editorHarness");

describe("outline work during editing", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    it.each(["ir", "wysiwyg"])("defers a hidden outline and refreshes it when opened in %s", async mode => {
        await newEditor(page, {mode, value: "# First\n\n## Second\n\nbody\n", outline: {enable: false}});
        await page.evaluate(mode => {
            const state = window.testEditor.vditor;
            const render = state.outline.render.bind(state.outline);
            window.outlineRenders = 0;
            state.outline.render = (...args) => {window.outlineRenders++; return render(...args);};
            const range = document.createRange();
            range.selectNodeContents(state[mode].element.lastElementChild);
            range.collapse(false);
            state[mode].element.focus();
            getSelection().removeAllRanges();
            getSelection().addRange(range);
        }, mode);
        await page.keyboard.type("x");
        const edited = await page.evaluate(mode => {
            const editor = window.testEditor;
            const source = editor.vditor[mode].element;
            return {renders: window.outlineRenders, value: editor.getValue(),
                headings: Array.from(source.children).filter(item => /^H[1-6]$/.test(item.tagName)).map(item =>
                    ({id: item.id, index: Array.from(source.children).indexOf(item)}))};
        }, mode);
        expect(edited.renders).toBe(0);
        expect(edited.value).toContain("bodyx");
        expect(edited.headings).toHaveLength(2);
        edited.headings.forEach(({id, index}) => expect(id.endsWith("_" + index)).toBe(true));

        const opened = await page.evaluate(() => {
            const editor = window.testEditor;
            editor.setValue("paragraph\n\n# Renamed\n\n## Added\n\nbody\n");
            const metadata = editor.getOutline();
            const beforeOpen = window.outlineRenders;
            editor.vditor.outline.toggle(editor.vditor, true, false);
            return {beforeOpen, metadata, targets: Array.from(editor.vditor.outline.element.querySelectorAll("[data-target-id]"),
                item => ({id: item.getAttribute("data-target-id"), text: item.textContent}))};
        });
        expect(opened.beforeOpen).toBe(0);
        expect(opened.targets.map(item => item.id)).toEqual(opened.metadata.map(item => item.id));
        expect(opened.targets.map(item => item.text)).toEqual(["Renamed", "Added"]);
    });

    it.each(["ir", "wysiwyg"])("updates inline TOCs while the outline is hidden in %s", async mode => {
        await newEditor(page, {mode, value: "[toc]\n\n# First\n\nbody\n", outline: {enable: false},
            preview: {markdown: {toc: true}}});
        const result = await page.evaluate(mode => {
            const editor = window.testEditor;
            editor.setValue("[toc]\n\n# Renamed\n\n## Added\n\nbody\n");
            const source = editor.vditor[mode].element;
            return {display: editor.vditor.outline.element.style.display,
                targets: Array.from(source.querySelectorAll('.vditor-toc [data-target-id]'), item => ({
                    text: item.textContent, exists: Array.from(source.children).some(heading =>
                        heading.id === item.getAttribute("data-target-id")),
                }))};
        }, mode);
        expect(result.display).toBe("none");
        expect(result.targets).toEqual([{text: "Renamed", exists: true}, {text: "Added", exists: true}]);
    });

    it.each(["ir", "wysiwyg"])("refreshes a visible outline after changing the document in %s", async mode => {
        await newEditor(page, {mode, value: "# First\n\nbody\n", outline: {enable: true}});
        const result = await page.evaluate(() => {
            const editor = window.testEditor;
            editor.setValue("# Renamed\n\n## Added\n\nbody\n");
            return Array.from(editor.vditor.outline.element.querySelectorAll("[data-target-id]"), item => item.textContent);
        });
        expect(result).toEqual(["Renamed", "Added"]);
    });

    it.each(["ir", "wysiwyg"])("keeps the preview outline tied to preview headings in %s", async mode => {
        await newEditor(page, {mode, value: "# Preview heading\n\nbody\n", outline: {enable: false}, toolbar: ["preview"]});
        await page.evaluate(() => window.testEditor.vditor.toolbar.elements.preview.firstElementChild.click());
        await page.waitForFunction(() => window.testEditor.vditor.preview.previewElement.querySelector("h1"));
        const result = await page.evaluate(mode => {
            const editor = window.testEditor;
            editor.setValue("# Editor heading\n\nbody\n");
            const state = editor.vditor;
            return {previewVisible: state.preview.element.style.display,
                previewID: state.preview.previewElement.querySelector("h1").id,
                editorText: state[mode].element.querySelector("h1").textContent,
                target: state.outline.element.querySelector("[data-target-id]").getAttribute("data-target-id"),
                outlineText: state.outline.element.querySelector("[data-target-id]").textContent};
        }, mode);
        expect(result.previewVisible).toBe("block");
        expect(result.editorText).toContain("Editor heading");
        expect(result.target).toBe(result.previewID);
        expect(result.outlineText).toBe("Preview heading");
    });
});
