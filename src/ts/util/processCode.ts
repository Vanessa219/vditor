import {abcRender} from "../markdown/abcRender";
import {chartRender} from "../markdown/chartRender";
import {codeRender} from "../markdown/codeRender";
import {flowchartRender} from "../markdown/flowchartRender";
import {graphvizRender} from "../markdown/graphvizRender";
import {highlightRender} from "../markdown/highlightRender";
import {mathRender} from "../markdown/mathRender";
import {mermaidRender} from "../markdown/mermaidRender";
import {markmapRender} from "../markdown/markmapRender";
import {mindmapRender} from "../markdown/mindmapRender";
import {plantumlRender} from "../markdown/plantumlRender";
import {SMILESRender} from "../markdown/SMILESRender";
import {wavedromRender} from "../markdown/wavedromRender";

export const isPlainTextPaste = (html: string, editorData: string) => {
    if (editorData) {
        try {
            if (JSON.parse(editorData).mode === "markdown") {
                return true;
            }
        } catch {
            // 剪贴板中的第三方元数据可能损坏，仍按 HTML 结构处理。
        }
    }
    const tempElement = document.createElement("div");
    tempElement.innerHTML = html;
    const pre = tempElement.firstElementChild as HTMLElement;
    // 浏览器为纯文本生成的 pre-wrap 包装不表示代码语义。
    return tempElement.childNodes.length === 1 && pre?.tagName === "PRE" &&
        pre.style.whiteSpace === "pre-wrap" && pre.childElementCount === 0;
};

export const processPasteCode = (html: string, text: string, type = "sv") => {
    const tempElement = document.createElement("div");
    tempElement.innerHTML = html;
    const preElement = tempElement.querySelector("pre");
    if (preElement) {
        let element: Element = preElement;
        while (element !== tempElement) {
            const parent = element.parentElement;
            // 混合内容需要交给 HTML 转换，以保留段落、表格和独立代码块。
            if (Array.from(parent.childNodes).some(node => node !== element &&
                (node.nodeType === Node.ELEMENT_NODE ||
                    node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== ""))) {
                return false;
            }
            element = parent;
        }
    }
    let isCode = false;
    if (tempElement.childElementCount === 1 &&
        (tempElement.lastElementChild as HTMLElement).style.fontFamily.indexOf("monospace") > -1) {
        isCode = true;
    }
    const pres = tempElement.querySelectorAll("pre");
    if (tempElement.childElementCount === 1 && pres.length === 1
        && pres[0].className !== "vditor-wysiwyg"
        && pres[0].className !== "vditor-sv") {
        isCode = true;
    }
    if (tempElement.childElementCount === 1 && tempElement.firstElementChild.tagName === "TABLE" &&
        tempElement.querySelector(".line-number") && tempElement.querySelector(".line-content")) {
        isCode = true;
    }

    if (isCode) {
        const code = text || html;
        const codeHTML = code.replace(/&/g, "&amp;").replace(/</g, "&lt;");
        // 标记不能与代码中连续的反引号等长，否则行级代码会提前结束。
        // Lute 只保留一个或两个反引号的标记，且仅为后者补充首尾反引号所需的空格，没有可用的标记时使用代码块。
        const space = /^`|`$/.test(code) ? " " : "";
        const backticks = code.split(/[^`]+/);
        const marker = (space ? ["``"] : ["`", "``"]).find(item => !backticks.includes(item));
        if (/\n/.test(code) || pres.length === 1 || !marker) {
            // 围栏需要长于代码中的反引号，否则代码块会提前结束。
            let fence = "```";
            while (code.includes(fence)) {
                fence += "`";
            }
            if (type === "wysiwyg") {
                return `<div class="vditor-wysiwyg__block" data-block="0" data-type="code-block" data-marker="${
                    fence}"><pre><code>${codeHTML}<wbr></code></pre></div>`;
            }
            return `\n${fence}\n${codeHTML}\n${fence}`;
        } else {
            if (type === "wysiwyg") {
                return `<code data-marker="${marker}">${space}${codeHTML}${space}</code><wbr>`;
            }
            return `${marker}${space}${codeHTML}${space}${marker}`;
        }
    }
    return false;
};

export const highlightEditableCode = (previewPanel: HTMLElement, vditor: IVditor) => {
    const source = previewPanel.previousElementSibling as HTMLElement;
    const mode = vditor.currentMode;
    if (source?.tagName === "PRE" && mode !== "sv") {
        highlightRender(vditor.options.preview.hljs, source, vditor.options.cdn, () =>
            vditor.currentMode === mode && !vditor[mode].composingLock &&
            vditor[mode].element.contains(source));
    }
};

export const processCodeRender = (previewPanel: HTMLElement, vditor: IVditor) => {
    if (!previewPanel) {
        return;
    }
    previewPanel.classList.remove("vditor-code__preview");
    if (previewPanel.parentElement.getAttribute("data-type") === "html-block") {
        previewPanel.setAttribute("data-render", "1");
        return;
    }
    const language = previewPanel.firstElementChild.className.split(/\s+/)
        .find(name => name.startsWith("language-"))?.slice(9) || "";
    const diagram = vditor.options.preview.render?.diagram?.enable === false ? "" : language;
    if (diagram === "abc") {
        abcRender(previewPanel, vditor.options.cdn);
    } else if (diagram === "mermaid") {
        mermaidRender(previewPanel, vditor.options.cdn, vditor.options.theme);
    } else if (diagram === "smiles") {
        SMILESRender(previewPanel, vditor.options.cdn, vditor.options.theme);
    } else if (diagram === "markmap") {
        markmapRender(previewPanel, vditor.options.cdn);
    } else if (diagram === "flowchart") {
        flowchartRender(previewPanel, vditor.options.cdn);
    } else if (diagram === "echarts") {
        chartRender(previewPanel, vditor.options.cdn, vditor.options.theme);
    } else if (diagram === "mindmap") {
        mindmapRender(previewPanel, vditor.options.cdn, vditor.options.theme);
    } else if (diagram === "plantuml") {
        plantumlRender(previewPanel, vditor.options.cdn, vditor.options.plantuml);
    } else if (diagram === "graphviz") {
        graphvizRender(previewPanel, vditor.options.cdn);
    } else if (diagram === "wavedrom") {
        wavedromRender(previewPanel, vditor.options.cdn);
    } else if (language === "math") {
        mathRender(previewPanel, {cdn: vditor.options.cdn, math: vditor.options.preview.math});
    } else {
        const cRender = vditor.options.customRenders.find((item) => {
            if (item.language === language) {
                item.render(previewPanel, vditor);
                return true
            }
        })
        if (!cRender) {
            previewPanel.classList.add("vditor-code__preview");
            highlightEditableCode(previewPanel, vditor);
            highlightRender(Object.assign({}, vditor.options.preview.hljs), previewPanel, vditor.options.cdn);
            codeRender(previewPanel, vditor.options.preview.hljs);
        }
    }

    previewPanel.setAttribute("data-render", "1");
};
