import { z } from "zod";

// the browser tab a dispatch is open in
const tabIdModel = z.string().max(64);

// a dispatch open in a tab, and the sale order it's on
export const dispatchOpenInputModel = z.object({ tabId: tabIdModel, orderId: z.uuid() });

export type DispatchOpenInputModel = z.infer<typeof dispatchOpenInputModel>;

// it was saved, left or closed
export const dispatchLeftInputModel = z.object({ tabId: tabIdModel });

export type DispatchLeftInputModel = z.infer<typeof dispatchLeftInputModel>;
