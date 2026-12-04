"use client";

import { createContext, useContext } from "react";

// the Others entry being edited (its transaction id), none for a new one: the loan lists give back what it settled and
// leave out the loan it made, so the form opens as the entry stood before it was saved
const EditingContext = createContext<string | null>(null);
export const EditingProvider = EditingContext.Provider;
export const useEditingId = () => useContext(EditingContext);
