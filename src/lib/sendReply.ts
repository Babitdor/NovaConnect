import { createContext } from 'react';

/** Sends a message in the open task. Null outside a reply: a layout's buttons are then off. */
export const SendReply = createContext<((text: string) => void | Promise<boolean>) | null>(null);
