const {openEditorPage, newEditor} = require("./util/editorHarness");

describe("localized preview and toolbar dialogs", () => {
    let browser;
    let page;
    beforeAll(async () => { ({browser, page} = await openEditorPage()); });
    afterAll(async () => { await browser?.close(); });

    it.each(["en_US", "zh_CN", "zh_TW", "ar_SA", "de_DE", "es_ES", "fr_FR", "ja_JP", "ko_KR",
        "pt_BR", "ru_RU", "sv_SE", "vi_VN"])("uses %s for labels, copy messages and dialogs", async lang => {
        await page.addScriptTag({url: `/js/i18n/${lang}.js`});
        await newEditor(page, {lang, mode: "sv", toolbar: ["info", "help"], value: "hello"});
        const result = await page.evaluate(() => {
            const {element, tip, preview} = window.testEditor.vditor;
            const labels = window.VditorI18n;
            const read = key => {
                element.querySelector(`[data-type="${key}"]`).click();
                return tip.element.textContent;
            };
            const info = read("info");
            const help = read("help");
            const command = document.execCommand;
            document.execCommand = () => true;
            try {
                return {
                    info, help, labels,
                    wechat: read("mp-wechat"),
                    zhihu: read("zhihu"),
                    titles: ["mp-wechat", "zhihu"].map(key => preview.element
                        .querySelector(`[data-type="${key}"]`).getAttribute("aria-label")),
                };
            } finally {
                document.execCommand = command;
            }
        });
        const {labels} = result;
        expect(result.titles).toEqual([labels.copyWeChat, labels.copyZhihu]);
        expect(result.wechat).toBe(labels.copiedWeChat);
        expect(result.zhihu).toBe(labels.copiedZhihu);
        for (const key of ["infoSlogan", "infoDescription", "homepage", "license", "versions", "sponsor"]) {
            expect(result.info).toContain(labels[key]);
        }
        for (const key of ["markdownGuide", "cheatSheet", "basicSyntax", "extendedSyntax", "shortcuts",
            "support", "issues", "forum", "developerGuide", "demo"]) {
            expect(result.help).toContain(labels[key]);
        }
        if (lang === "en_US") {
            expect(result.info).toContain("Website");
            expect(result.help).toContain("Keyboard shortcuts");
            expect(result.titles).toEqual(["Copy to WeChat Official Accounts", "Copy to Zhihu"]);
        }
    });
});
