import {renderImageCaptions} from "../markdown/imageCaptionRender";
import {notifyAfterRender} from "../util/notifyAfterRender";

export const afterRenderEvent = (vditor: IVditor, options = {
    enableAddUndoStack: true,
    enableHint: false,
    enableInput: true,
}) => {
    vditor.wysiwyg.pendingUndoStack = options.enableAddUndoStack && vditor.options.undoDelay !== 0;
    renderImageCaptions(vditor.wysiwyg.element, "wysiwyg", vditor.options.preview.markdown.imageCaption);
    if (options.enableAddUndoStack && vditor.options.undoDelay === 0) {
        vditor.undo.addToUndoStack(vditor);
    }
    if (options.enableHint) {
        vditor.hint.render(vditor);
    }
    clearTimeout(vditor.wysiwyg.afterRenderTimeoutId);
    vditor.wysiwyg.afterRenderTimeoutId = window.setTimeout(() => {
        vditor.wysiwyg.afterRenderTimeoutId = 0;
        vditor.wysiwyg.pendingUndoStack = false;
        if (vditor.wysiwyg.composingLock) {
            return;
        }
        notifyAfterRender(vditor, options.enableInput);

        if (vditor.devtools) {
            vditor.devtools.renderEchart(vditor);
        }

        if (options.enableAddUndoStack && vditor.options.undoDelay !== 0) {
            vditor.undo.addToUndoStack(vditor);
        }
    }, vditor.options.undoDelay);
};
