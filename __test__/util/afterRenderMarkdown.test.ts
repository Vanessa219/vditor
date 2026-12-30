/** @jest-environment jsdom */

(global as any).VDITOR_VERSION = "test";
(global as any).TextDecoder = require("util").TextDecoder;
(global as any).TextEncoder = require("util").TextEncoder;

jest.mock("diff-match-patch", () => {
    const implementation = jest.requireActual("diff-match-patch");
    implementation.__esModule = true;
    return implementation;
});

import {processAfterRender as renderIR} from "../../src/ts/ir/process";
import {afterRenderEvent as renderWysiwyg} from "../../src/ts/wysiwyg/afterRenderEvent";
import {Counter} from "../../src/ts/toolbar/Counter";
import {Undo} from "../../src/ts/undo";

require("../../src/js/lute/lute.min.js");

describe.each(["ir", "wysiwyg"] as const)("deferred Markdown consumers in %s", mode => {
    let vditor: IVditor;
    let element: HTMLElement;
    let serialize: jest.SpyInstance;
    let undo: jest.SpyInstance;
    const render = mode === "ir" ? renderIR : renderWysiwyg;
    const markdown = "# Heading\n\nA **bold** paragraph.\n";
    const setValue = (text: string) => {
        element.innerHTML = mode === "ir" ? vditor.lute.Md2VditorIRDOM(text) : vditor.lute.Md2VditorDOM(text);
    };

    beforeEach(() => {
        jest.useFakeTimers();
        localStorage.clear();
        getSelection().removeAllRanges();
        element = document.createElement("div");
        element.className = "vditor-reset";
        document.body.replaceChildren(element);
        vditor = {
            currentMode: mode, [mode]: {element, composingLock: false}, lute: (global as any).Lute.New(),
            undo: new Undo(), toolbar: {elements: {}},
            options: {undoDelay: 20, counter: {enable: false, type: "markdown"},
                cache: {enable: false, id: "after-render-test"}, preview: {markdown: {imageCaption: false}}},
        } as unknown as IVditor;
        vditor.counter = new Counter(vditor);
        setValue(markdown);
        serialize = jest.spyOn(vditor.lute, mode === "ir" ? "VditorIRDOM2Md" : "VditorDOM2Md");
        undo = jest.spyOn(vditor.undo, "addToUndoStack");
    });

    afterEach(() => {
        jest.clearAllTimers();
        jest.useRealTimers();
        jest.restoreAllMocks();
        document.body.replaceChildren();
    });

    it.each([
        {name: "none", consumers: []},
        {name: "input", consumers: ["input"]},
        {name: "counter", consumers: ["counter"]},
        {name: "cache", consumers: ["cache"]},
        {name: "all consumers", consumers: ["input", "counter", "cache"]},
    ])("serializes only when needed for $name", ({consumers}) => {
        const calls: string[] = [];
        if (consumers.includes("input")) {
            vditor.options.input = text => {expect(text).toBe(markdown); calls.push("input");};
        }
        vditor.options.counter.enable = consumers.includes("counter");
        vditor.options.counter.after = length => {expect(length).toBe(markdown.length - 1); calls.push("counter");};
        vditor.options.cache.enable = consumers.includes("cache");
        vditor.options.cache.after = text => {expect(text).toBe(markdown); calls.push("cache");};
        vditor.devtools = {renderEchart: () => calls.push("devtools")} as unknown as IVditor["devtools"];
        render(vditor);
        expect(serialize).not.toHaveBeenCalled();
        jest.runOnlyPendingTimers();
        expect(serialize).toHaveBeenCalledTimes(consumers.length ? 1 : 0);
        expect(calls).toEqual([...consumers, "devtools"]);
        expect(localStorage.getItem("after-render-test")).toBe(consumers.includes("cache") ? markdown : null);
        expect(undo).toHaveBeenCalledTimes(1);
    });

    it.each([false, true])("ignores disabled input notifications with cache=%s", cache => {
        vditor.options.input = jest.fn();
        vditor.options.cache.enable = cache;
        render(vditor, {enableInput: false, enableAddUndoStack: true, enableHint: false});
        jest.runOnlyPendingTimers();
        expect(vditor.options.input).not.toHaveBeenCalled();
        expect(serialize).toHaveBeenCalledTimes(cache ? 1 : 0);
        expect(localStorage.getItem("after-render-test")).toBe(cache ? markdown : null);
        expect(undo).toHaveBeenCalledTimes(1);
    });

    it("shares the original snapshot when callbacks change content and enable later consumers", () => {
        const calls: string[] = [];
        vditor.options.input = text => {
            expect(text).toBe(markdown);
            calls.push("input");
            setValue("changed by input");
            vditor.options.counter.enable = true;
        };
        vditor.options.counter.after = length => {
            expect(length).toBe(markdown.length - 1);
            calls.push("counter");
            vditor.options.cache.enable = true;
        };
        vditor.options.cache.after = text => {expect(text).toBe(markdown); calls.push("cache");};
        render(vditor);
        jest.runOnlyPendingTimers();
        expect(calls).toEqual(["input", "counter", "cache"]);
        expect(localStorage.getItem("after-render-test")).toBe(markdown);
        expect(serialize).toHaveBeenCalledTimes(1);
    });

    it("lets input disable later consumers", () => {
        vditor.options.counter.enable = true;
        vditor.options.cache.enable = true;
        vditor.options.counter.after = jest.fn();
        vditor.options.cache.after = jest.fn();
        vditor.options.input = () => {
            vditor.options.counter.enable = false;
            vditor.options.cache.enable = false;
        };
        render(vditor);
        jest.runOnlyPendingTimers();
        expect(vditor.options.counter.after).not.toHaveBeenCalled();
        expect(vditor.options.cache.after).not.toHaveBeenCalled();
        expect(localStorage.getItem("after-render-test")).toBeNull();
        expect(serialize).toHaveBeenCalledTimes(1);
    });

    it.each([false, true])("uses consumer configuration at timer execution: enabled=%s", enabled => {
        vditor.options.cache.enable = !enabled;
        render(vditor);
        vditor.options.cache.enable = enabled;
        jest.runOnlyPendingTimers();
        expect(serialize).toHaveBeenCalledTimes(enabled ? 1 : 0);
        expect(localStorage.getItem("after-render-test")).toBe(enabled ? markdown : null);
    });

    it("skips Markdown conversion when localStorage is unavailable", () => {
        vditor.options.cache.enable = true;
        jest.spyOn(window, "localStorage", "get").mockImplementation(() => {throw new Error("blocked storage");});
        render(vditor);
        jest.runOnlyPendingTimers();
        expect(serialize).not.toHaveBeenCalled();
        expect(undo).toHaveBeenCalledTimes(1);
    });

});
