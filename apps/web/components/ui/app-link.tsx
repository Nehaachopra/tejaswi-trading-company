"use client";

import NextLink, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";

import { Spinner } from "./icons/spinner";

// every link in the app (in place of next/link): while its page is on its way, the spinner takes the place of its
// icon (or sits before its words, which stay) and it can't be tapped again (globals.css)
export default function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink {...props}>
      <LinkPending />
      {children}
    </NextLink>
  );
}

// the spinner, only while the link's page is on its way
function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <Spinner className="link-spinner" /> : null;
}
