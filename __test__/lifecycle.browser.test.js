const {openEditorPage} = require("./util/editorHarness");

describe("editor lifetime", () => {
    let browser;
    let page;
    beforeAll(async () => {
        ({browser, page} = await openEditorPage());
        await page.waitForSelector("#vditorIconScript");
        await page.evaluate(() => {
            window.createEditor = (options = {}) => new Promise(resolve => {
                const root = document.body.appendChild(document.createElement("div"));
                const editor = new window.vditorTest.constructor(root, {
                    i18n: window.VditorI18n, icon: "", cache: {enable: false},
                    ...options, after: () => resolve(editor),
                });
            });
        });
    });
    afterAll(async () => { await browser?.close(); });

    it("preserves the shared icon script when closing and reopening an editor", async () => {
        expect(await page.evaluate(async () => {
            const script = document.getElementById("vditorIconScript");
            const first = await window.createEditor();
            first.destroy();
            const second = await window.createEditor({icon: "ant"});
            second.destroy();
            return script === document.getElementById("vditorIconScript");
        })).toBe(true);
    });

    it.each([0, 1])("resizes both editors and stops updating only editor %i after closing it", async index => {
        const result = await page.evaluate(async index => {
            const editors = await Promise.all(["ir", "wysiwyg"].map(mode => window.createEditor({
                mode, height: 240, width: 600, typewriterMode: true,
            })));
            const resize = () => {
                const surfaces = editors.map(({vditor}) => vditor[vditor.currentMode].element);
                for (const surface of surfaces) {
                    surface.style.removeProperty("padding");
                    surface.style.removeProperty("--editor-bottom");
                }
                window.dispatchEvent(new Event("resize"));
                return surfaces.map(({style}) => [!!style.paddingLeft, !!style.getPropertyValue("--editor-bottom")]);
            };
            editors[index].vditor.element.hidden = true;
            const hidden = resize();
            editors[index].vditor.element.hidden = false;
            const both = resize();
            editors[index].destroy();
            const one = resize();
            editors[1 - index].destroy();
            return {hidden, both, one, none: resize()};
        }, index);
        expect(result.hidden[index]).toEqual([false, false]);
        expect(result.hidden[1 - index]).toEqual([true, true]);
        expect(result.both).toEqual([[true, true], [true, true]]);
        expect(result.one[index]).toEqual([false, false]);
        expect(result.one[1 - index]).toEqual([true, true]);
        expect(result.none).toEqual([[false, false], [false, false]]);
    });

    it("measures a restored editor at its new width without another window resize", async () => {
        const result = await page.evaluate(async () => {
            const editor = await window.createEditor({mode: "ir", width: 520, preview: {maxWidth: 400}});
            const {element, ir} = editor.vditor;
            const padding = () => parseFloat(ir.element.style.paddingLeft);
            const initial = padding();
            element.hidden = true;
            element.style.width = "820px";
            window.dispatchEvent(new Event("resize"));
            const hidden = padding();
            element.hidden = false;
            await new Promise(requestAnimationFrame);
            const restored = padding();
            const expected = (ir.element.parentElement.clientWidth - 400) / 2;
            editor.destroy();
            ir.element.style.removeProperty("padding");
            element.hidden = true;
            element.hidden = false;
            await new Promise(requestAnimationFrame);
            return {initial, hidden, restored, expected, destroyed: ir.element.style.paddingLeft};
        });
        expect(result.hidden).toBe(result.initial);
        expect(result.restored).toBe(result.expected);
        expect(result.restored).toBeGreaterThan(result.initial);
        expect(result.destroyed).toBe("");
    });

    it("does not intercept wheel events on host tables after destroy", async () => {
        expect(await page.evaluate(async () => {
            const editor = await window.createEditor();
            const host = editor.vditor.element;
            editor.destroy();
            host.innerHTML = '<table style="display:block;width:100px;overflow:auto"><tr><td style="min-width:500px">host</td></tr></table>';
            const event = new WheelEvent("wheel", {bubbles: true, cancelable: true, deltaY: 40});
            host.querySelector("td").dispatchEvent(event);
            return event.defaultPrevented;
        })).toBe(false);
    });

    it("cancels pending iPhone toolbar frames and unbinds both viewport events", async () => {
        const result = await page.evaluate(async () => {
            Object.defineProperty(navigator, "userAgent", {value: "iPhone", configurable: true});
            const first = await window.createEditor();
            const second = await window.createEditor();
            delete navigator.userAgent;
            const toolbars = [first, second].map(({vditor}) => vditor.toolbar.element);
            const reads = [0, 0];
            toolbars.forEach((toolbar, i) => {
                toolbar.getBoundingClientRect = () => { reads[i]++; return {top: -30}; };
            });
            const update = async () => {
                visualViewport.dispatchEvent(new Event("scroll"));
                visualViewport.dispatchEvent(new Event("resize"));
                await new Promise(requestAnimationFrame);
            };
            const frame = update();
            first.destroy();
            await frame;
            const transforms = toolbars.map(toolbar => toolbar.style.transform);
            second.destroy();
            await update();
            return {transforms, reads};
        });
        expect(result.transforms).toEqual(["", "translate(0px, 30px)"]);
        expect(result.reads).toEqual([0, 1]);
    });

    it.each(["translations", "Lute"])("allows destroy while waiting for %s", async stage => {
        const result = await page.evaluate(async stage => {
            const root = document.body.appendChild(document.createElement("div"));
            let initialized = false;
            const editor = new window.vditorTest.constructor(root, {
                lang: "en_US", icon: "", cache: {enable: false},
                i18n: stage === "Lute" ? window.VditorI18n : undefined,
                after: () => { initialized = true; },
            });
            editor.destroy();
            root.textContent = "replacement";
            await new Promise(resolve => setTimeout(resolve, 0));
            const afterLoad = root.textContent;
            editor.destroy();
            return {initialized, afterLoad, text: root.textContent};
        }, stage);
        expect(result).toEqual({initialized: false, afterLoad: "replacement", text: "replacement"});
    });

    it("aborts an in-flight preview without falling back to local rendering", async () => {
        const result = await page.evaluate(async () => {
            const original = window.XMLHttpRequest;
            const events = [];
            let sent;
            const started = new Promise(resolve => { sent = resolve; });
            window.XMLHttpRequest = class {
                static DONE = 4;
                open() {}
                setRequestHeader() {}
                send() { sent(); }
                abort() {
                    events.push("aborted");
                    this.readyState = 4;
                    this.onreadystatechange?.();
                }
            };
            try {
                const editor = await window.createEditor({
                    mode: "sv", value: "old",
                    preview: {delay: 0, url: "/preview", parse: () => events.push("rendered")},
                });
                await started;
                editor.destroy();
                return events;
            } finally {
                window.XMLHttpRequest = original;
            }
        });
        expect(result).toEqual(["aborted"]);
    });

    it.each(["sv", "ir", "wysiwyg"])("drops delayed %s callbacks before the host reuses the cache", async mode => {
        const result = await page.evaluate(async mode => {
            const id = "lifetime-" + mode;
            const callbacks = [];
            const editor = await window.createEditor({
                mode, undoDelay: 20, cache: {enable: true, id},
                preview: {delay: 20, parse: () => callbacks.push("preview")},
            });
            editor.vditor.undo.addToUndoStack = () => callbacks.push("undo");
            editor.setValue("old");
            editor.destroy();
            localStorage.setItem(id, "replacement");
            await new Promise(resolve => setTimeout(resolve, 50));
            const cached = localStorage.getItem(id);
            localStorage.removeItem(id);
            return {cached, callbacks};
        }, mode);
        expect(result).toEqual({cached: "replacement", callbacks: []});
    });
});
