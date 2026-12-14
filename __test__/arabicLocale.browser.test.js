const {openEditorPage, newEditor} = require("./util/editorHarness");

it("loads the Arabic locale for preview and editing with the English keys and placeholders", async () => {
    const {browser, page} = await openEditorPage();
    try {
        const english = await page.evaluate(() => window.VditorI18n);
        const preview = await page.evaluate(async () => {
            const element = document.createElement("div");
            await window.vditorTest.constructor.preview(element, "test", {lang: "ar_SA", icon: ""});
            return window.VditorI18n;
        });
        expect(Object.keys(preview).sort()).toEqual(Object.keys(english).sort());
        for (const key of Object.keys(english)) {
            expect(preview[key].match(/\$\{[^}]+\}/g)).toEqual(english[key].match(/\$\{[^}]+\}/g));
        }
        expect(preview.bold).toBe("عريض");
        await newEditor(page, {lang: "en_US", i18n: null});
        expect(await page.evaluate(() => window.VditorI18n.bold)).toBe(english.bold);
        await newEditor(page, {lang: "ar_SA", i18n: null});
        expect(await page.evaluate(() => window.VditorI18n)).toEqual(preview);
    } finally {
        await browser.close();
    }
});
