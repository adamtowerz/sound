import type { Editor, TLUiOverrides } from 'tldraw';

/**
 * The canvas is for modules and wires only, so tldraw's drawing tools, shape
 * styling and media features are switched off. Keyboard shortcuts go with the
 * tools and actions removed here.
 */
const KEPT_TOOLS = new Set(['select', 'hand']);

const REMOVED_ACTIONS = [
  // Shapes, media and links
  'insert-embed', 'insert-media', 'edit-link', 'open-embed-link', 'convert-to-bookmark', 'convert-to-embed',
  'select-geo-tool', 'select-zoom-tool', 'flatten-to-image', 'crop-image', 'image-replace', 'video-replace',
  'download-original', 'paste-plain-text-at-cursor',
  // Styles and text
  'toggle-auto-size', 'toggle-wrap-mode', 'toggle-dynamic-size-mode', 'toggle-transparent', 'adjust-shape-styles',
  'select-white-color', 'select-fill-fill', 'select-fill-lined-fill', 'copy-hovered-styles',
  'enlarge-shapes', 'shrink-shapes',
  // Transforms modules don't support (their layout is fixed and upright)
  'rotate-cw', 'rotate-ccw', 'flip-horizontal', 'flip-vertical', 'stretch-horizontal', 'stretch-vertical',
  // Grouping, frames and pages
  'group', 'ungroup', 'toggle-group', 'frame-selection', 'remove-frame', 'toggle-frame', 'fit-frame-to-content',
  'move-to-new-page', 'change-page-prev', 'change-page-next',
  // Tool behaviour that no longer applies
  'toggle-tool-lock', 'exit-pen-mode',
];

export const overrides: TLUiOverrides = {
  tools(_editor, tools) {
    for (const id of Object.keys(tools)) if (!KEPT_TOOLS.has(id)) delete tools[id];
    return tools;
  },
  actions(_editor, actions) {
    for (const id of REMOVED_ACTIONS) delete actions[id];
    return actions;
  },
};

/** Pasting or dropping text, images, files, URLs or embeds would create non-module shapes. */
export function blockExternalContent(editor: Editor) {
  for (const type of ['text', 'url', 'files', 'svg-text', 'embed', 'excalidraw', 'file-replace'] as const) {
    editor.registerExternalContentHandler(type, () => {});
  }
}
