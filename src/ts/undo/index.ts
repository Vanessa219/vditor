import * as DiffMatchPatch from "diff-match-patch";
import {disableToolbar, enableToolbar, hidePanel} from "../toolbar/setToolbar";
import {isFirefox, isSafari} from "../util/compatibility";
import {scrollCenter} from "../util/editorCommonEvent";
import {execAfterRender} from "../util/fixBrowserBehavior";
import {highlightToolbar} from "../util/highlightToolbar";
import {highlightEditableCode, processCodeRender} from "../util/processCode";
import {normalizeCodeDOM} from "../util/codeDOM";
import {setRangeByWbr, setSelectionFocus} from "../util/selection";
import {renderToc} from "../util/toc";
import {codeRender} from "../markdown/codeRender";
import {highlightRender} from "../markdown/highlightRender";

const sourceSelection = (element: HTMLTextAreaElement) =>
    [element.selectionStart, element.selectionEnd, element.selectionDirection] as const;

interface IUndoStep {
    patches: DiffMatchPatch.patch_obj[];
    selection?: ReturnType<typeof sourceSelection>;
}

interface IUndo {
    hasUndo: boolean;
    lastText: string;
    redoStack: IUndoStep[];
    undoStack: IUndoStep[];
}

class Undo {
    private stackSize = 50;
    private dmp: DiffMatchPatch.diff_match_patch;
    private wysiwyg: IUndo;
    private ir: IUndo;
    private sv: IUndo;

    constructor() {
        this.resetStack();
        // @ts-expect-error CommonJS 导出在运行时是可构造函数。
        this.dmp = new DiffMatchPatch();
    }

    public clearStack(vditor: IVditor) {
        this.resetStack();
        this.resetIcon(vditor);
    }

    public resetIcon(vditor: IVditor) {
        if (!vditor.toolbar) {
            return;
        }

        if (this[vditor.currentMode].undoStack.length > 1) {
            enableToolbar(vditor.toolbar.elements, ["undo"]);
        } else {
            disableToolbar(vditor.toolbar.elements, ["undo"]);
        }

        if (this[vditor.currentMode].redoStack.length !== 0) {
            enableToolbar(vditor.toolbar.elements, ["redo"]);
        } else {
            disableToolbar(vditor.toolbar.elements, ["redo"]);
        }
    }

    public undo(vditor: IVditor) {
        if (vditor[vditor.currentMode].composingLock || (vditor.currentMode === "sv" ? vditor.sv.element.disabled :
            vditor[vditor.currentMode].element.getAttribute("contenteditable") === "false")) {
            return;
        }
        this.flushPendingUndoStack(vditor);
        if (this[vditor.currentMode].undoStack.length < 2) {
            return;
        }
        const state = this[vditor.currentMode].undoStack.pop();
        if (!state) {
            return;
        }
        this[vditor.currentMode].redoStack.push(state);
        this.renderDiff(state.patches, vditor);
        this[vditor.currentMode].hasUndo = true;
        // undo 操作后，需要关闭 hint
        hidePanel(vditor, ["hint"]);
    }

    public redo(vditor: IVditor) {
        if (vditor[vditor.currentMode].composingLock || (vditor.currentMode === "sv" ? vditor.sv.element.disabled :
            vditor[vditor.currentMode].element.getAttribute("contenteditable") === "false")) {
            return;
        }
        this.flushPendingUndoStack(vditor);
        const state = this[vditor.currentMode].redoStack.pop();
        if (!state) {
            return;
        }
        this[vditor.currentMode].undoStack.push(state);
        this.renderDiff(state.patches, vditor, true);
    }

    private flushPendingUndoStack(vditor: IVditor) {
        if (vditor[vditor.currentMode].pendingUndoStack) {
            // 输入通知、计数和缓存共用该定时器，记录快照后仍需执行回调。
            vditor[vditor.currentMode].pendingUndoStack = false;
            this.addToUndoStack(vditor);
        }
    }

    public recordFirstPosition(vditor: IVditor, event: KeyboardEvent) {
        if (vditor.currentMode !== "sv" && getSelection().rangeCount === 0) {
            return;
        }
        const history = this[vditor.currentMode];
        if (history.undoStack.length !== 1 || history.redoStack.length > 0) {
            return;
        }
        if (isFirefox() && event.key === "Backspace") {
            // Firefox 第一次删除无效
            return;
        }
        if (isSafari()) {
            // Safari keydown 在 input 之后，不需要重复记录历史
            return;
        }
        const first = history.undoStack[0];
        if (vditor.currentMode === "sv") {
            // 延迟记录输入时，只能更新与当前正文相同的初始快照。
            if (history.lastText === vditor.sv.element.value) {
                first.selection = sourceSelection(vditor.sv.element);
            }
            return;
        }
        if (!first.patches.length) {
            return;
        }
        // 首次输入前仅恢复已有选区，重新定位折叠光标会影响 Windows Chrome 的输入。
        const text = this.addCaret(vditor, !getSelection().isCollapsed);
        if (text.replace("<wbr>", "").replace(" vditor-ir__node--expand", "")
            !== first.patches[0].diffs[0][1].replace("<wbr>", "")) {
            // 当还不没有存入 undo 栈时，按下 ctrl 后会覆盖 lastText
            return;
        }
        first.patches[0].diffs[0][1] = text;
        history.lastText = text;
    }

    public addToUndoStack(vditor: IVditor) {
        if (vditor[vditor.currentMode].composingLock) {
            return;
        }
        // 源码中的 <wbr> 是正文，选区随历史记录单独保存，不参与文本比较或差异计算。
        const source = vditor.currentMode === "sv" ? vditor.sv.element : undefined;
        const text = source ? source.value : this.addCaret(vditor, true);
        const history = this[vditor.currentMode];
        if (history.undoStack.length > 0 && (source ? text === history.lastText :
            text.replace("<wbr>", "") === history.lastText.replace("<wbr>", ""))) {
            return;
        }
        const diff = this.dmp.diff_main(text, history.lastText, true);
        const patches = this.dmp.patch_make(text, history.lastText, diff);
        if (patches.length === 0 && history.undoStack.length > 0) {
            return;
        }
        history.lastText = text;
        history.undoStack.push({patches, selection: source && sourceSelection(source)});
        if (history.undoStack.length > this.stackSize) {
            history.undoStack.shift();
        }
        if (history.hasUndo) {
            history.redoStack = [];
            history.hasUndo = false;
            disableToolbar(vditor.toolbar.elements, ["redo"]);
        }

        if (history.undoStack.length > 1) {
            enableToolbar(vditor.toolbar.elements, ["undo"]);
        }
    }

    private renderDiff(state: DiffMatchPatch.patch_obj[], vditor: IVditor, isRedo: boolean = false) {
        let text;
        if (isRedo) {
            const redoPatchList = this.dmp.patch_deepCopy(state).reverse();
            redoPatchList.forEach((patch) => {
                patch.diffs.forEach((diff) => {
                    diff[0] = -diff[0];
                });
            });
            text = this.dmp.patch_apply(redoPatchList, this[vditor.currentMode].lastText)[0];
        } else {
            text = this.dmp.patch_apply(state, this[vditor.currentMode].lastText)[0];
        }

        this[vditor.currentMode].lastText = text;
        if (vditor.currentMode === "sv") {
            const stack = this.sv.undoStack;
            const selection = stack[stack.length - 1].selection;
            vditor.sv.element.value = text;
            vditor.sv.element.focus();
            if (selection) {
                vditor.sv.element.setSelectionRange(...selection);
            }
        } else {
            vditor[vditor.currentMode].element.innerHTML = text;
            vditor[vditor.currentMode].element.querySelectorAll(`.vditor-${vditor.currentMode}__preview`)
                .forEach((blockElement: HTMLElement) => {
                    if (blockElement.parentElement.querySelector(".language-echarts")) {
                        if (vditor.currentMode === "ir") {
                            blockElement.parentElement.outerHTML = vditor.lute.SpinVditorIRDOM(blockElement.parentElement.outerHTML);
                        } else {
                            blockElement.parentElement.outerHTML = vditor.lute.SpinVditorDOM(blockElement.parentElement.outerHTML);
                        }
                    }
                });
            vditor[vditor.currentMode].element.querySelectorAll(`.vditor-${vditor.currentMode}__preview[data-render='2']`)
                .forEach((blockElement: HTMLElement) => {
                    processCodeRender(blockElement, vditor);
                });
            if (!vditor[vditor.currentMode].element.querySelector("wbr")) {
                // Safari 第一次输入没有光标，需手动定位到结尾
                const element = vditor[vditor.currentMode].element;
                const range = element.ownerDocument.createRange();
                range.selectNodeContents(element);
                range.collapse(false);
                element.focus();
                setSelectionFocus(range);
            } else {
                setRangeByWbr(
                    vditor[vditor.currentMode].element, vditor[vditor.currentMode].element.ownerDocument.createRange());
                scrollCenter(vditor);
            }
        }

        renderToc(vditor);

        execAfterRender(vditor, {
            enableAddUndoStack: false,
            enableHint: false,
            enableInput: true,
        });
        if (vditor.currentMode !== "sv") {
            highlightToolbar(vditor);
        }

        vditor[vditor.currentMode].element.querySelectorAll(`.vditor-${vditor.currentMode}__preview[data-render='2']`)
            .forEach((item: HTMLElement) => {
                processCodeRender(item, vditor);
            });
        vditor[vditor.currentMode].element.querySelectorAll(".vditor-code__preview")
            .forEach((item: HTMLElement) => {
                highlightEditableCode(item, vditor);
                codeRender(item, vditor.options.preview.hljs);
                // 快照可能早于异步高亮完成，普通预览需补齐其渲染结果。
                if (!item.querySelector("code.hljs")) {
                    highlightRender(vditor.options.preview.hljs, item, vditor.options.cdn);
                }
            });

        if (this[vditor.currentMode].undoStack.length > 1) {
            enableToolbar(vditor.toolbar.elements, ["undo"]);
        } else {
            disableToolbar(vditor.toolbar.elements, ["undo"]);
        }

        if (this[vditor.currentMode].redoStack.length !== 0) {
            enableToolbar(vditor.toolbar.elements, ["redo"]);
        } else {
            disableToolbar(vditor.toolbar.elements, ["redo"]);
        }
    }

    private resetStack() {
        this.ir = {
            hasUndo: false,
            lastText: "",
            redoStack: [],
            undoStack: [],
        };
        this.sv = {
            hasUndo: false,
            lastText: "",
            redoStack: [],
            undoStack: [],
        };
        this.wysiwyg = {
            hasUndo: false,
            lastText: "",
            redoStack: [],
            undoStack: [],
        };
    }

    private addCaret(vditor: IVditor, setFocus = false) {
        let cloneRange: Range;
        if (getSelection().rangeCount !== 0 && !vditor[vditor.currentMode].element.querySelector("wbr")) {
            const range = getSelection().getRangeAt(0);
            if (vditor[vditor.currentMode].element.contains(range.startContainer)) {
                if (setFocus) {
                    cloneRange = range.cloneRange();
                }
                const wbrElement = document.createElement("span");
                wbrElement.className = "vditor-wbr";
                // insertNode 会扩展折叠的 Range，不能让浏览器选中随后插入的换行。
                range.cloneRange().insertNode(wbrElement);
            }
        }
        let snapshotElement: HTMLElement = vditor[vditor.currentMode].element;
        const previewSelector = `.vditor-${vditor.currentMode}__preview[data-render='1']`;
        // 仅需要清理渲染内容时复制 DOM，普通文档可直接序列化。
        if (snapshotElement.querySelector(`code[data-code-highlight], ${previewSelector}`)) {
            snapshotElement = snapshotElement.cloneNode(true) as HTMLElement;
            normalizeCodeDOM(snapshotElement);
            // 移除数学公式、echart 渲染 https://github.com/Vanessa219/vditor/issues/1738
            snapshotElement.querySelectorAll(previewSelector)
                .forEach((item: HTMLElement) => {
                    if (!item.firstElementChild) {
                        return;
                    }
                    if (item.firstElementChild.classList.contains("language-echarts") ||
                        item.firstElementChild.classList.contains("language-plantuml") ||
                        item.firstElementChild.classList.contains("language-mindmap")) {
                        item.firstElementChild.removeAttribute("_echarts_instance_");
                        item.firstElementChild.removeAttribute("data-processed");
                        item.firstElementChild.innerHTML = item.previousElementSibling.firstElementChild.innerHTML;
                        item.setAttribute("data-render", "2");
                    } else if (item.firstElementChild.classList.contains("language-math")) {
                        item.setAttribute("data-render", "2");
                        item.firstElementChild.textContent = item.firstElementChild.getAttribute("data-math");
                        item.firstElementChild.removeAttribute("data-math");
                    }
                });
        }
        const text = snapshotElement.innerHTML;
        vditor[vditor.currentMode].element.querySelectorAll(".vditor-wbr").forEach((item) => {
            item.remove();
            // 使用 item.outerHTML = "" 会产生 https://github.com/Vanessa219/vditor/pull/686;
        });
        if (setFocus && cloneRange) {
            setSelectionFocus(cloneRange);
        }
        return text.replace('<span class="vditor-wbr"></span>', "<wbr>");
    }
}

export {Undo};
