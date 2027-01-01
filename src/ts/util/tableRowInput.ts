import {spinWithDefinitions} from "./spinWithDefinitions";

// 仅在顶层表格的正文行输入文字时局部重绘。表头决定列对齐，脚注编号则可能跨行变化。
export const getTableRowInput = (editor: HTMLElement, block: HTMLElement, event?: InputEvent) => {
    if (block.tagName !== "TABLE" || block.parentElement !== editor ||
        event?.inputType !== "insertText" || event.isComposing) {
        return;
    }
    const table = block as HTMLTableElement;
    const row = table.querySelector("wbr")?.closest("tr");
    if (!row || row.parentElement !== table.tBodies[0] || !table.tHead ||
        table.tBodies.length !== 1 || table.tBodies[0].rows.length < 2 ||
        table.querySelector("table, [rowspan], [colspan], [data-type='footnotes-ref']") ||
        editor.querySelector("[data-type='footnotes-block']")) {
        return;
    }

    const fragment = table.cloneNode(false) as HTMLTableElement;
    fragment.appendChild(table.tHead.cloneNode(true));
    fragment.createTBody().appendChild(row.cloneNode(true));
    return {
        html: fragment.outerHTML,
        replace: (html: string, spin: (value: string) => string) => {
            const result = document.createElement("template");
            result.innerHTML = html;
            const converted = result.content.querySelector("tbody > tr");
            // 表格结构或光标位置发生变化时，回退到整表转换。
            if (result.content.childElementCount !== 1 || result.content.querySelectorAll("tr").length !== 2 ||
                !converted?.querySelector("wbr") || converted.children.length !== row.cells.length) {
                table.outerHTML = spinWithDefinitions(editor, table, table.outerHTML, spin);
                return;
            }
            row.replaceWith(converted);
        },
    };
};
