import { newId } from './ids';
import { defaultTextStyles } from './textStyles';
import type { Document } from './types';

/** Creates an empty Document that includes the default Text Styles (Req 25.3). */
export function createDocument(): Document {
  return { version: 1, id: newId('doc'), pages: [], layers: [], swatches: [], textStyles: defaultTextStyles(), assets: {} };
}
