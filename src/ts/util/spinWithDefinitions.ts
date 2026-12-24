// 局部重绘也需要其他块的定义来解析引用。用独立的引用块隔开上下文，避免相邻定义合并，
// 只替换正在编辑的内容，保留原定义的位置和嵌套层级。
export const spinWithDefinitions = (editor: HTMLElement, block: HTMLElement, html: string,
                                    spin: (input: string) => string) => {
    if (editor === block || block.innerText.startsWith("```")) {
        return spin(html);
    }
    let context = "";
    const selector = "[data-type='link-ref-defs-block'], [data-type='footnotes-block']";
    editor.querySelectorAll(selector).forEach((item) => {
        if (!block.contains(item) && !item.contains(block) && !item.parentElement.closest(selector)) {
            context += item.outerHTML;
        }
    });
    if (!context) {
        return spin(html);
    }
    const result = document.createElement("template");
    result.innerHTML = spin(`<blockquote data-block="0">${context}</blockquote>${html}`);
    if (result.content.firstElementChild?.tagName !== "BLOCKQUOTE") {
        return spin(html);
    }
    result.content.firstElementChild.remove();
    return result.innerHTML;
};
