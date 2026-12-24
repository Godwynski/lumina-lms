'use client';

import { useState } from 'react';
import Image from 'next/image';
import { cn } from '@/lib/utils';

export const DEFAULT_BOOK_COVER = '/images/default-book-cover.webp';

interface BookCoverProps {
  src?: string | null;
  alt?: string;
  className?: string;
  sizes?: string;
  priority?: boolean;
}

/**
 * Fills its `relative` parent. A cover that fails to load, or is a 1x1 "no cover" image,
 * is replaced by the default one; if that fails too, whatever is behind it shows.
 */
export function BookCover({ src, alt = '', className, ...image }: BookCoverProps) {
  const [failed, setFailed] = useState<string[]>([]);
  const cover = [src?.trim(), DEFAULT_BOOK_COVER].find((url) => url && !failed.includes(url));
  if (!cover) return null;
  const markFailed = () => setFailed((urls) => [...urls, cover]);

  return (
    <Image
      {...image}
      // A new element per cover, so a late load event of the previous one is ignored.
      key={cover}
      src={cover}
      alt={alt}
      fill
      // Covers come from many hosts, so only our own default goes through the optimizer.
      unoptimized={cover !== DEFAULT_BOOK_COVER}
      className={cn('object-cover', className)}
      onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
        if (naturalWidth <= 1 || naturalHeight <= 1) markFailed();
      }}
      onError={markFailed}
    />
  );
}
