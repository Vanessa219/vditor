const fs = require("fs");
const http = require("http");
const path = require("path");
const ts = require("typescript");
const {launchBrowser} = require("../util/launchBrowser");

const compile = file => ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "../../src/ts", file), "utf8"), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019},
}).outputText;

describe("SMILES and ABC in one document", () => {
    let server;
    let browser;
    let page;
    let origin;

    beforeAll(async () => {
        server = http.createServer((request, response) => {
            const url = request.url.split("?")[0];
            if (url.startsWith("/dist/js/")) {
                response.writeHead(200, {"Content-Type": "application/javascript"});
                response.end(fs.readFileSync(path.resolve(__dirname, "../../src/js", url.replace("/dist/js/", ""))));
            } else {
                response.writeHead(200, {"Content-Type": "text/html"});
                response.end("<div id='preview'></div>");
            }
        });
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        origin = `http://127.0.0.1:${server.address().port}`;
        browser = await launchBrowser();
    });

    beforeEach(async () => {
        page = await browser.newPage();
        await page.goto(origin);
        await page.addScriptTag({content: `(() => {
            const load = (code, modules = {}) => {
                const exports = {};
                new Function("exports", "require", code)(exports, name => modules[name]);
                return exports;
            };
            const modules = {
                "../constants": {Constants: {CDN: ${JSON.stringify(origin)}}},
                "../util/addScript": load(${JSON.stringify(compile("util/addScript.ts"))}),
                "../util/function": load(${JSON.stringify(compile("util/function.ts"))}),
                "./adapterRender": load(${JSON.stringify(compile("markdown/adapterRender.ts"))}),
            };
            window.renderers = {
                abc: load(${JSON.stringify(compile("markdown/abcRender.ts"))}, modules).abcRender,
                smiles: load(${JSON.stringify(compile("markdown/SMILESRender.ts"))}, modules).SMILESRender,
            };
        })();`});
    });

    afterEach(async () => {
        await page?.close();
    });

    afterAll(async () => {
        await browser?.close();
        await new Promise(resolve => server?.close(resolve));
    });

    it.each([["abc", "smiles"], ["smiles", "abc"]])("draws both when %s is rendered before %s", async (...order) => {
        await page.evaluate(order => {
            document.querySelector("#preview").innerHTML = "<div class='language-abc'>X:1\nK:C\nCDEF|</div>" +
                "<div class='language-smiles'>CCO</div>";
            order.forEach(name => window.renderers[name](document.querySelector("#preview")));
        }, order);
        await page.waitForSelector(".language-abc svg path", {timeout: 5000});
        await page.waitForSelector(".language-smiles svg *", {timeout: 5000});
    });
});
