import {splitEdgeSpace} from "../../src/ts/util/splitEdgeSpace";

describe("splitEdgeSpace", () => {
    it.each([
        ["word", "", "word", ""],
        ["word ", "", "word", " "],
        [" word", " ", "word", ""],
        ["\t two words\u00a0\n", "\t ", "two words", "\u00a0\n"],
        ["one \n two ", "", "one \n two", " "],
        ["", "", "", ""],
    ])("splits %j", (text, leading, content, trailing) => {
        expect(splitEdgeSpace(text)).toEqual({leading, content, trailing});
    });

    it("has no content when the text is only whitespace", () => {
        expect(splitEdgeSpace(" \n ").content).toBe("");
    });
});
