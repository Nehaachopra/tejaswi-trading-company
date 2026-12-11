"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

// going to another page from code (a button, or after a save): `navigating` stays true from the call until the new
// page is on screen, so the button that went can stay disabled with its spinner meanwhile
export function useNavigate() {
  const router = useRouter();
  const [navigating, start] = useTransition();
  return {
    navigating,
    push: (href: string, options?: Parameters<typeof router.push>[1]) => start(() => router.push(href, options)),
    replace: (href: string, options?: Parameters<typeof router.replace>[1]) => start(() => router.replace(href, options)),
  };
}
