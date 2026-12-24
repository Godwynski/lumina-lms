"use client";

import dynamic from "next/dynamic";

/** The library card, loaded after the page. The placeholder is as tall as the card, so nothing below it moves. */
export const LazyMyCard = dynamic(() => import("./MyCardContainer"), {
  ssr: false,
  loading: () => <div className="h-[388px] w-full animate-pulse rounded-xl bg-muted sm:h-[348px] lg:h-[451px]" />,
});
