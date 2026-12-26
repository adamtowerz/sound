import type { TLComponents } from 'tldraw';
import { ClipShapeUtil } from './ClipShapeUtil';
import { ClipBindingUtil } from './clips';
import { ContextMenu } from './ContextMenu';
import { GroupLabels } from './GroupLabels';
import { ModuleShapeUtil } from './ModuleShapeUtil';
import { overrides } from './restrictTldraw';
import { WireBindingUtil } from './WireBindingUtil';
import { WireShapeUtil } from './WireShapeUtil';

// Only modules, wires and clips live on a canvas, so there's no tool toolbar, no
// style panel, and no page menu (see restrictTldraw.ts).
export const components: TLComponents = {
  ContextMenu,
  InFrontOfTheCanvas: GroupLabels,
  Toolbar: null,
  StylePanel: null,
  PageMenu: null,
};

/** What the document's canvas and macros' canvases have in common. */
export const canvasProps = {
  shapeUtils: [ModuleShapeUtil, WireShapeUtil, ClipShapeUtil],
  bindingUtils: [WireBindingUtil, ClipBindingUtil],
  components,
  overrides,
  options: { maxPages: 1, createTextOnCanvasDoubleClick: false },
};
