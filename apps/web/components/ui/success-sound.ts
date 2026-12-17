"use client";

import { useEffect } from "react";

// the sound a success card plays as it opens (a save went through). One audio element for the whole app: a form
// starts loading it as it opens, so the card plays it at once. Once per opening: React's dev double mount and a quick
// re-render don't play it twice. A browser that blocks it (no tap on the page yet) stays silent
const SOUND = "/sounds/success.mp3";
let audio: HTMLAudioElement | null = null;
let lastPlayed = 0;

// the shared audio element, made (and its file loaded) the first time it's asked for
function sound() {
  if (!audio) {
    audio = new Audio(SOUND);
    audio.preload = "auto";
    audio.load();
  }
  return audio;
}

// a form opening: the sound loads now, ready for its success card
export function usePreloadSuccessSound() {
  useEffect(() => {
    sound();
  }, []);
}

// the same, for a server page or layout to drop in
export function PreloadSuccessSound() {
  usePreloadSuccessSound();
  return null;
}

// a success card opening: the sound plays from the start
export function useSuccessSound() {
  useEffect(() => {
    const now = Date.now();
    if (now - lastPlayed < 1500) return;
    lastPlayed = now;
    const a = sound();
    a.currentTime = 0;
    void a.play().catch(() => {});
  }, []);
}
