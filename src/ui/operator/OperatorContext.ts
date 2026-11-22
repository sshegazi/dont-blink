import { createContext, useContext } from 'react';

/**
 * True when the Control Center is drawn in the second-screen window. The player's screens stay in the
 * main window and keep the camera element, so views must not claim it a second time.
 */
export const MirroredContext = createContext(false);
export const useMirrored = (): boolean => useContext(MirroredContext);
