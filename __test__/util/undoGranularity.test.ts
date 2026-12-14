/** @jest-environment jsdom */

(global as any).VDITOR_VERSION = "test";
(global as any).TextDecoder = require("util").TextDecoder;
(global as any).TextEncoder = require("util").TextEncoder;

jest.mock("../../src/ts/toolbar/setToolbar", () => ({
    enableToolbar: jest.fn(), disableToolbar: jest.fn(), hidePanel: jest.fn(), removeCurrentToolbar: jest.fn(),
}));
jest.mock("../../src/ts/util/editorCommonEvent", () => ({scrollCenter: jest.fn()}));
jest.mock("../../src/ts/util/highlightToolbar", () => ({highlightToolbar: jest.fn()}));
jest.mock("../../src/ts/util/toc", () => ({renderToc: jest.fn()}));
jest.mock("../../src/ts/util/processCode", () => ({
    highlightEditableCode: jest.fn(), processCodeRender: jest.fn(),
}));
jest.mock("diff-match-patch", () => {
    const implementation = jest.requireActual("diff-match-patch");
    implementation.__esModule = true;
    return implementation;
});

import {Undo} from "../../src/ts/undo";
import {getMarkdown} from "../../src/ts/markdown/getMarkdown";
import {processAfterRender as renderIR} from "../../src/ts/ir/process";
import {processAfterRender as renderSV} from "../../src/ts/sv/process";
import {afterRenderEvent as renderWysiwyg} from "../../src/ts/wysiwyg/afterRenderEvent";

require("../../src/js/lute/lute.min.js");

describe.each(["wysiwyg", "ir", "sv"] as const)("undo granularity in %s", (mode) => {
    let vditor: IVditor;
    let element: HTMLElement | HTMLTextAreaElement;
    let render: typeof renderIR;

    const setValue = (value: string, offset?: number) => {
        if (mode === "sv") {
            const textarea = element as HTMLTextAreaElement;
            textarea.value = value;
            textarea.setSelectionRange(offset ?? value.length, offset ?? value.length);
        } else {
            element.innerHTML = mode === "ir" ? vditor.lute.Md2VditorIRDOM(value) : vditor.lute.Md2VditorDOM(value);
            const range = document.createRange();
            range.selectNodeContents(element.lastElementChild || element);
            range.collapse(false);
            getSelection().removeAllRanges();
            getSelection().addRange(range);
        }
    };
    const edit = (value: string) => {setValue(value); render(vditor);};
    const value = () => getMarkdown(vditor).trimEnd();

    beforeEach(() => {
        jest.useFakeTimers();
        element = document.createElement(mode === "sv" ? "textarea" : "div");
        element.setAttribute("contenteditable", "true");
        document.body.replaceChildren(element);
        render = mode === "ir" ? renderIR : mode === "sv" ? renderSV : renderWysiwyg;
        vditor = {
            currentMode: mode, [mode]: {element, composingLock: false}, lute: (global as any).Lute.New(),
            undo: new Undo(), toolbar: {elements: {}}, preview: {render: jest.fn()},
            options: {input: jest.fn(), undoDelay: 0, counter: {enable: false}, cache: {enable: false},
                preview: {markdown: {imageCaption: false}}},
        } as unknown as IVditor;
        setValue("start");
        vditor.undo.addToUndoStack(vditor);
    });
    afterEach(() => {
        jest.clearAllTimers();
        jest.useRealTimers();
        jest.restoreAllMocks();
        document.body.replaceChildren();
    });

    if (mode !== "sv") {
        it("records prose without cloning and restores text and caret on undo and redo", () => {
            setValue("before\n\nsecond");
            vditor.undo.clearStack(vditor);
            const clone = jest.spyOn(element, "cloneNode");
            const place = (offset: number) => {
                const range = document.createRange();
                range.setStart(element.firstElementChild.firstChild, offset);
                range.collapse(true);
                getSelection().removeAllRanges();
                getSelection().addRange(range);
            };
            const caretPrefix = () => {
                const prefix = document.createRange();
                prefix.selectNodeContents(element.firstElementChild);
                prefix.setEnd(getSelection().anchorNode, getSelection().anchorOffset);
                return prefix.toString();
            };
            place(2);
            vditor.undo.addToUndoStack(vditor);
            element.firstElementChild.textContent = "beXfore";
            place(3);
            vditor.undo.addToUndoStack(vditor);
            expect(clone).not.toHaveBeenCalled();
            expect(element.querySelector(".vditor-wbr, wbr")).toBeNull();
            expect(caretPrefix()).toBe("beX");
            vditor.undo.undo(vditor);
            expect(value()).toBe("before\n\nsecond");
            expect(caretPrefix()).toBe("be");
            vditor.undo.redo(vditor);
            expect(value()).toBe("beXfore\n\nsecond");
            expect(caretPrefix()).toBe("beX");
        });

        it("normalizes highlighted code in snapshots without changing the live code", () => {
            setValue("```js\nconst value = 1;\n```\n\noutside");
            vditor.undo.clearStack(vditor);
            const markdown = value();
            const code = element.querySelector("pre > code");
            code.setAttribute("data-code-highlight", "true");
            code.classList.add("hljs");
            code.innerHTML = '<span class="hljs-keyword">const</span> value = 1;\n';
            const html = element.innerHTML;
            const clone = jest.spyOn(element, "cloneNode");
            vditor.undo.addToUndoStack(vditor);
            expect(clone).toHaveBeenCalledWith(true);
            expect(element.innerHTML).toBe(html);
            edit("changed");
            vditor.undo.undo(vditor);
            expect(value()).toBe(markdown);
            const restored = element.querySelector("pre > code");
            expect(restored.textContent).toBe("const value = 1;\n");
            expect(restored.hasAttribute("data-code-highlight")).toBe(false);
            expect(restored.classList.contains("hljs")).toBe(false);
            expect(restored.querySelector(".hljs-keyword")).toBeNull();
            vditor.undo.redo(vditor);
            expect(value()).toBe("changed");
        });

        it.each(["math", "plantuml"])("normalizes rendered %s previews without changing the live preview", language => {
            setValue(language === "math" ? "$$\nx + y\n$$\n\noutside" :
                "```plantuml\nAlice -> Bob: hello\n```\n\noutside");
            vditor.undo.clearStack(vditor);
            const preview = element.querySelector(`.vditor-${mode}__preview`);
            const rendered = preview.firstElementChild;
            const source = rendered.textContent;
            rendered.setAttribute("data-math", source);
            rendered.setAttribute("_echarts_instance_", "renderer");
            rendered.setAttribute("data-processed", "true");
            rendered.innerHTML = "<span>rendered content</span>";
            preview.setAttribute("data-render", "1");
            const markdown = value();
            const html = element.innerHTML;
            const clone = jest.spyOn(element, "cloneNode");
            vditor.undo.addToUndoStack(vditor);
            expect(clone).toHaveBeenCalledWith(true);
            expect(element.innerHTML).toBe(html);
            edit("changed");
            vditor.undo.undo(vditor);
            expect(value()).toBe(markdown);
            const restored = element.querySelector(`.vditor-${mode}__preview`);
            expect(restored.getAttribute("data-render")).toBe("2");
            expect(restored.firstElementChild.textContent).toBe(source);
            expect(restored.firstElementChild.childElementCount).toBe(0);
            if (language === "math") {
                expect(restored.firstElementChild.hasAttribute("data-math")).toBe(false);
            } else {
                expect(restored.firstElementChild.hasAttribute("_echarts_instance_")).toBe(false);
                expect(restored.firstElementChild.hasAttribute("data-processed")).toBe(false);
            }
            vditor.undo.redo(vditor);
            expect(value()).toBe("changed");
        });
    }

    it("records rapid edits synchronously and supports immediate undo and redo", () => {
        edit("starta");
        edit("startab");
        edit("startabc");
        for (const expected of ["startab", "starta", "start"]) {
            vditor.undo.undo(vditor);
            expect(value()).toBe(expected);
        }
        for (const expected of ["starta", "startab", "startabc"]) {
            vditor.undo.redo(vditor);
            expect(value()).toBe(expected);
        }
        jest.runOnlyPendingTimers();
        vditor.undo.undo(vditor);
        expect(value()).toBe("startab");
    });

    it("keeps deletion, paste and formatting as separate completed edits", () => {
        edit("star");
        edit("star pasted text");
        edit("**star pasted text**");
        for (const expected of ["star pasted text", "star", "start"]) {
            vditor.undo.undo(vditor);
            expect(value()).toBe(expected);
        }
    });

    it("ignores composition candidates and records one completed composition", () => {
        vditor[mode].composingLock = true;
        edit("startn");
        edit("startni");
        vditor[mode].composingLock = false;
        edit("start你");
        render(vditor);
        vditor.undo.undo(vditor);
        expect(value()).toBe("start");
        vditor.undo.redo(vditor);
        expect(value()).toBe("start你");
    });

    it("does not create history for caret movement or discard redo without content changes", () => {
        edit("starta");
        vditor.undo.undo(vditor);
        if (mode === "sv") {
            (element as HTMLTextAreaElement).setSelectionRange(0, 0);
        } else {
            const range = document.createRange();
            range.selectNodeContents(element.firstElementChild);
            range.collapse(true);
            getSelection().removeAllRanges();
            getSelection().addRange(range);
        }
        render(vditor);
        vditor.undo.redo(vditor);
        expect(value()).toBe("starta");
        vditor.undo.undo(vditor);
        edit("replacement");
        vditor.undo.redo(vditor);
        expect(value()).toBe("replacement");
    });

    it.each([0, 800])("preserves redo while only notifications are pending with undoDelay=%s", delay => {
        vditor.options.undoDelay = delay;
        edit("starta");
        jest.runOnlyPendingTimers();
        vditor.undo.undo(vditor);
        if (mode !== "sv") {
            element.firstElementChild.setAttribute("data-rendered", "true");
        }
        const addToUndoStack = jest.spyOn(vditor.undo, "addToUndoStack");
        vditor.undo.redo(vditor);
        expect(value()).toBe("starta");
        expect(addToUndoStack).not.toHaveBeenCalled();
        jest.runOnlyPendingTimers();
        expect(vditor.options.input).toHaveBeenLastCalledWith(getMarkdown(vditor));
    });

    it("preserves positive undoDelay batching", () => {
        vditor.options.undoDelay = 800;
        edit("starta");
        edit("startab");
        jest.advanceTimersByTime(800);
        vditor.undo.undo(vditor);
        expect(value()).toBe("start");
    });

    it("captures delayed edits before immediate undo and redo", () => {
        vditor.options.undoDelay = 800;
        edit("starta");
        edit("startab");
        vditor.undo.undo(vditor);
        expect(value()).toBe("start");
        vditor.undo.redo(vditor);
        expect(value()).toBe("startab");
        jest.advanceTimersByTime(800);
        vditor.undo.undo(vditor);
        expect(value()).toBe("start");
    });

    it("discards stale redo when a new delayed edit branches history", () => {
        vditor.options.undoDelay = 800;
        edit("starta");
        jest.advanceTimersByTime(800);
        vditor.undo.undo(vditor);
        edit("replacement");
        vditor.undo.redo(vditor);
        expect(value()).toBe("replacement");
        vditor.undo.undo(vditor);
        expect(value()).toBe("start");
        vditor.undo.redo(vditor);
        expect(value()).toBe("replacement");
    });

    it("preserves input, counter and cache callbacks after redo without redo history", () => {
        vditor.options.undoDelay = 800;
        vditor.options.counter.enable = true;
        vditor.counter = {render: jest.fn()} as unknown as IVditor["counter"];
        vditor.options.cache = {enable: true, id: "undo-regression", after: jest.fn()};
        edit("starta");
        vditor.undo.redo(vditor);
        expect(value()).toBe("starta");
        jest.advanceTimersByTime(800);
        expect(vditor.options.input).toHaveBeenLastCalledWith(getMarkdown(vditor));
        expect(vditor.counter.render).toHaveBeenLastCalledWith(vditor, getMarkdown(vditor));
        expect(localStorage.getItem("undo-regression")).toBe(getMarkdown(vditor));
        expect(vditor.options.cache.after).toHaveBeenLastCalledWith(getMarkdown(vditor));
        vditor.undo.undo(vditor);
        expect(value()).toBe("start");
        localStorage.clear();
    });

    it("leaves composition candidates intact when history is requested", () => {
        vditor.options.undoDelay = 800;
        edit("starta");
        jest.advanceTimersByTime(800);
        vditor[mode].composingLock = true;
        edit("startani");
        vditor.undo.undo(vditor);
        vditor.undo.redo(vditor);
        expect(value()).toBe("startani");
        vditor[mode].composingLock = false;
        edit("starta你");
        vditor.undo.undo(vditor);
        expect(value()).toBe("starta");
    });

    it("does not snapshot edits in a read-only editor", () => {
        vditor.options.undoDelay = 800;
        edit("starta");
        if (mode === "sv") {
            (element as HTMLTextAreaElement).disabled = true;
        } else {
            element.setAttribute("contenteditable", "false");
        }
        const addToUndoStack = jest.spyOn(vditor.undo, "addToUndoStack");
        vditor.undo.undo(vditor);
        vditor.undo.redo(vditor);
        expect(addToUndoStack).not.toHaveBeenCalled();
        expect(value()).toBe("starta");
    });
});
