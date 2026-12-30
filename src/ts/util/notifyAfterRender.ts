import {getMarkdown} from "../markdown/getMarkdown";
import {accessLocalStorage} from "./compatibility";

export const notifyAfterRender = (vditor: IVditor, enableInput: boolean) => {
    let text: string;
    // 首次消费时生成快照，后续回调沿用同一份 Markdown。
    const getText = () => {
        if (text === undefined) {
            text = getMarkdown(vditor);
        }
        return text;
    };
    if (typeof vditor.options.input === "function" && enableInput) {
        vditor.options.input(getText());
    }

    if (vditor.options.counter.enable) {
        vditor.counter.render(vditor, getText());
    }

    if (vditor.options.cache.enable && accessLocalStorage()) {
        const markdown = getText();
        localStorage.setItem(vditor.options.cache.id, markdown);
        if (vditor.options.cache.after) {
            vditor.options.cache.after(markdown);
        }
    }
};
