"use client";

import { useEffect } from "react";

// the sound a success card plays as it opens (a save went through). Once per opening: React's dev double mount and a
// quick re-render don't play it twice. A browser that blocks it (no tap on the page yet) stays silent
const SOUND = "/sounds/success.mp3";
let lastPlayed = 0;

export function useSuccessSound() {
  useEffect(() => {
    const now = Date.now();
    if (now - lastPlayed < 1500) return;
    lastPlayed = now;
    const audio = new Audio(SOUND);
    void audio.play().catch(() => {});
  }, []);
}
