import {VDITOR_VERSION} from "../constants";
import {getEventName} from "../util/compatibility";
import {MenuItem} from "./MenuItem";

export class Info extends MenuItem {
    constructor(vditor: IVditor, menuItem: IMenuItem) {
        super(vditor, menuItem);
        const i18n = window.VditorI18n;
        this.element.children[0].addEventListener(getEventName(), (event) => {
            event.preventDefault();
            vditor.tip.show(`<div class="vditor-tip__info" dir="auto">
    <div style="text-align: center"><em>${Lute.EscapeHTMLStr(i18n.infoSlogan || "A next-generation Markdown editor built for the future")}</em></div>
    <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 12px 0">
        <img src="${vditor.options.cdn}/dist/images/logo.png" alt="" width="68" height="68" style="margin: auto">
        <div style="flex: 1 1 240px">${Lute.EscapeHTMLStr(i18n.infoDescription || "Vditor is a browser-based Markdown editor with WYSIWYG, instant rendering and split preview modes. Written in TypeScript, it works with plain JavaScript, Vue, React, Angular and Svelte.")}</div>
    </div>
    <dl>
        <dt>${Lute.EscapeHTMLStr(i18n.homepage || "Website")}</dt><dd><a href="https://b3log.org/vditor" target="_blank">b3log.org/vditor</a></dd>
        <dt>${Lute.EscapeHTMLStr(i18n.license || "License")}</dt><dd>MIT</dd>
        <dt>${Lute.EscapeHTMLStr(i18n.versions || "Versions")}</dt><dd>Vditor v${VDITOR_VERSION} / Lute v${Lute.Version}</dd>
        <dt>${Lute.EscapeHTMLStr(i18n.sponsor || "Sponsor")}</dt><dd><a href="https://ld246.com/sponsor" target="_blank">ld246.com/sponsor</a></dd>
    </dl>
</div>`, 0);
        });
    }
}
