const codeEndpoints = (code: Element) => {
    const selection = getSelection();
    return [selection.anchorNode, selection.focusNode].map((node, index) => {
        const offset = index === 0 ? selection.anchorOffset : selection.focusOffset;
        if (!node || !code.contains(node)) {
            return {node, offset, inside: false};
        }
        const range = document.createRange();
        range.selectNodeContents(code);
        range.setEnd(node, offset);
        return {node, offset: range.toString().length, inside: true};
    });
};

const restoreCodeSelection = (code: Element, endpoints: ReturnType<typeof codeEndpoints>) => {
    if (!endpoints.some(endpoint => endpoint.inside)) {
        return;
    }

    // 高亮会重建嵌套文本节点，按正文偏移恢复正向、反向及跨代码块选区。
    endpoints.forEach(endpoint => {
        if (!endpoint.inside) {
            return;
        }
        const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
            if (endpoint.offset <= node.textContent.length) {
                endpoint.node = node;
                return;
            }
            endpoint.offset -= node.textContent.length;
            node = walker.nextNode();
        }
        endpoint.node = code;
        endpoint.offset = code.childNodes.length;
    });
    getSelection().setBaseAndExtent(endpoints[0].node, endpoints[0].offset, endpoints[1].node, endpoints[1].offset);
};

export const setCodeHighlight = (code: Element, html: string) => {
    const endpoints = codeEndpoints(code);
    code.innerHTML = html;
    restoreCodeSelection(code, endpoints);
};

export const activateCodePreview = (preview: HTMLElement, reveal: (pre: HTMLElement) => void) => {
    if (!preview.classList.contains("vditor-code__preview")) return false;
    const code = preview.querySelector(":scope > code");
    const pre = preview.previousElementSibling;
    const source = pre?.firstElementChild;
    if (!code || !(pre instanceof HTMLPreElement) || source?.tagName !== "CODE") return false;

    // 浏览器已在预览中完成点击或拖选。展开前记录两端的正文偏移，避免高亮标签和行号影响定位。
    const endpoints = codeEndpoints(code);
    if (!endpoints.every(endpoint => endpoint.inside)) return false;
    reveal(pre);
    restoreCodeSelection(source, endpoints);
    return true;
};
