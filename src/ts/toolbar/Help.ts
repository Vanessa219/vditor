import {getEventName} from "../util/compatibility";
import {MenuItem} from "./MenuItem";

export class Help extends MenuItem {
    constructor(vditor: IVditor, menuItem: IMenuItem) {
        super(vditor, menuItem);
        const i18n = window.VditorI18n;
        this.element.children[0].addEventListener(getEventName(), (event) => {
            event.preventDefault();
            vditor.tip.show(`<div class="vditor-tip__help" dir="auto">
    <div>
        <strong>${Lute.EscapeHTMLStr(i18n.markdownGuide || "Markdown guide")}</strong>
        <ul>
            <li><a href="https://ld246.com/article/1583308420519" target="_blank">${Lute.EscapeHTMLStr(i18n.cheatSheet || "Cheat sheet")}</a></li>
            <li><a href="https://ld246.com/article/1583129520165" target="_blank">${Lute.EscapeHTMLStr(i18n.basicSyntax || "Basic syntax")}</a></li>
            <li><a href="https://ld246.com/article/1583305480675" target="_blank">${Lute.EscapeHTMLStr(i18n.extendedSyntax || "Extended syntax")}</a></li>
            <li><a href="https://ld246.com/article/1582778815353" target="_blank">${Lute.EscapeHTMLStr(i18n.shortcuts || "Keyboard shortcuts")}</a></li>
        </ul>
    </div>
    <div>
        <strong>${Lute.EscapeHTMLStr(i18n.support || "Vditor support")}</strong>
        <ul>
            <li><a href="https://github.com/Vanessa219/vditor/issues" target="_blank">${Lute.EscapeHTMLStr(i18n.issues || "Issues")}</a></li>
            <li><a href="https://ld246.com/tag/vditor" target="_blank">${Lute.EscapeHTMLStr(i18n.forum || "Community forum")}</a></li>
            <li><a href="https://ld246.com/article/1549638745630" target="_blank">${Lute.EscapeHTMLStr(i18n.developerGuide || "Developer guide")}</a></li>
            <li><a href="https://ld246.com/guide/markdown" target="_blank">${Lute.EscapeHTMLStr(i18n.demo || "Live demo")}</a></li>
        </ul>
    </div>
</div>`, 0);
        });
    }
}
