'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Maximize, X } from 'lucide-react';

import {
  GRAPHICS_GALLERY_ITEMS,
  optimizedSrc,
  variantWidths,
  type GraphicDesignGalleryProps,
} from '@/lib/graphics-gallery';

/**
 * A gallery thumbnail.
 *
 * A plain <img> is deliberate. The files are already WebP at fixed widths with
 * real intrinsic dimensions, so there is nothing left for the Next image loader
 * to do — routing them through it only re-encodes them and, with `unoptimized`,
 * forbids the `srcSet` that lets the browser pick a 320px file for a 240px slot.
 * Using <img> keeps the responsive selection and avoids the multi-megabyte
 * originals. Candidates use the 320/640/960/1440 breakpoints plus each smaller
 * source's largest pre-generated variant, so lightboxes stay sharp without
 * sending the original multi-megabyte PNG/JPEG.
 */
function GalleryThumb({
  item,
  priority,
  sizes,
}: {
  item: (typeof GRAPHICS_GALLERY_ITEMS)[number];
  priority: boolean;
  sizes: string;
}) {
  const widths = variantWidths(item);
  if (widths.length === 0) {
    return (
      <Image
        src={item.image}
        alt={item.alt}
        sizes={sizes}
        className="graphics-image"
        style={{ aspectRatio: item.aspectRatio, objectFit: 'cover' }}
        fill
        priority={priority}
        loading={priority ? undefined : 'lazy'}
      />
    );
  }
  const srcSet = widths.map((w) => `${optimizedSrc(item.image, w)} ${w}w`).join(', ');
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={optimizedSrc(item.image, widths[Math.min(1, widths.length - 1)])}
      srcSet={srcSet}
      sizes={sizes}
      alt={item.alt}
      className="graphics-image"
      style={{ aspectRatio: item.aspectRatio, objectFit: 'cover' }}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      width={item.width}
      height={item.height}
    />
  );
}

/**
 * Horizontal, automatically scrolling graphics-design showcase.
 *
 * Interaction model:
 *   • Auto-scrolls continuously at a gentle, natural pace.
 *   • Pauses on hover / focus of the track or any control.
 *   • Prev / Next arrows scroll by one item without jumping.
 *   • Click any design → opens a lightbox (enlarged view) with prev / next,
 *     close (X), Escape-to-close, and click-outside-to-close.
 *   • Supports touch drag / swipe and keyboard navigation.
 *   • Honors prefers-reduced-motion (auto-scroll disabled, static gallery).
 *   • Fixed aspect-ratio frames prevent layout shift while images load.
 *
 * No external animation dependencies — pure React + CSS. Framer-motion is
 * deliberately avoided to keep the bundle small; the existing marquee
 * keyframe in tailwind.config.ts is reused where appropriate.
 */
export function GraphicsGallery({
  items: itemsProp,
  label = 'Graphics design showcase',
  scrollSpeed = 0.25,
}: GraphicDesignGalleryProps) {
  const items = useMemo(() => itemsProp ?? GRAPHICS_GALLERY_ITEMS, [itemsProp]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  // WCAG 2.2.2: auto-moving content must be pausable by the user, not only by
  // hovering. Explicit control state, and it outranks every implicit pause:
  //   'auto'    — follow hover/drag/lightbox
  //   'paused'  — user asked for stillness; nothing resumes it but the user
  //   'playing' — user asked for motion; hover must not immediately undo it
  // 'playing' exists because the Pause/Play button lives inside the hover
  // region: clicking it necessarily puts the pointer over the gallery, so
  // hover-pausing alone made "Play" look broken. It lapses back to 'auto' once
  // the pointer leaves, so ordinary hover-to-pause still works afterwards.
  const [explicit, setExplicit] = useState<'auto' | 'paused' | 'playing'>('auto');
  const paused = explicit === 'paused';
  const [startX, setStartX] = useState(0);
  const [startScrollLeft, setStartScrollLeft] = useState(0);

  const rafRef = useRef<number | null>(null);
  // Start consistently on the server and client, then follow preference changes.
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  // --- Auto-scroll ---------------------------------------------------------
  // Seamless loop technique: items are duplicated (rendered twice), the track
  // animates from scrollLeft 0 to halfway, then snaps back to 0. Because the
  // second half is an identical copy of the first, the snap is invisible.
  useEffect(() => {
    if (reducedMotion || items.length === 0) return;

    const track = viewportRef.current;
    if (!track) return;

    let running = true;
    let remainder = 0;

    const step = () => {
      // Focus is deliberately NOT part of this gate. Pausing while any child has
      // focus made the explicit "Play" button look broken: clicking Play leaves
      // the button focused, so the gallery stayed frozen. Explicit user intent
      // (the Pause/Play control) and pointer hover are the supported mechanisms;
      // the control is what satisfies WCAG 2.2.2 and it must be authoritative.
      const implicitPause = hovered || isDragging || lightboxIndex !== null;
      const shouldPause = paused || (explicit === 'auto' && implicitPause);
      if (!running || shouldPause) {
        rafRef.current = requestAnimationFrame(step);
        return;
      }
      if (!track) return;
      const half = track.scrollWidth / 2;
      // scrollLeft may round fractional assignments; accumulate until a full pixel.
      remainder += scrollSpeed;
      const pixels = Math.floor(remainder);
      remainder -= pixels;
      track.scrollLeft += pixels;
      if (track.scrollLeft >= half) {
        // Snap back to the start — visually seamless due to duplication.
        track.scrollLeft = 0;
      }
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      running = false;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
    // `explicit` is read indirectly through `paused`; it is in the list so a
    // change from 'auto' to 'playing' restarts the loop deterministically.
  }, [
    items.length,
    scrollSpeed,
    hovered,
    isDragging,
    reducedMotion,
    lightboxIndex,
    paused,
    explicit,
  ]);

  // --- Manual navigation ---------------------------------------------------
  const scrollByItems = useCallback(
    (offset: number) => {
      const track = viewportRef.current;
      if (!track) return;
      const trackWidth = track.clientWidth;
      const itemCount = items.length;
      if (itemCount === 0 || trackWidth === 0) return;
      const scrollAmount = Math.max(80, trackWidth * 0.34);
      track.scrollBy({
        left: offset * scrollAmount,
        behavior: reducedMotion ? 'instant' : 'smooth',
      });
    },
    [items.length, reducedMotion],
  );

  const previous = useCallback(() => scrollByItems(-1), [scrollByItems]);
  const next = useCallback(() => scrollByItems(1), [scrollByItems]);

  // --- Drag / swipe --------------------------------------------------------
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    const track = viewportRef.current;
    if (!track) return;
    setIsDragging(true);
    setStartX(e.clientX);
    setStartScrollLeft(track.scrollLeft);
  }, []);

  const onMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDragging) return;
      const track = viewportRef.current;
      if (!track) return;
      const dx = e.clientX - startX;
      track.scrollLeft = startScrollLeft - dx;
    },
    [isDragging, startX, startScrollLeft],
  );

  const onMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Attach drag listeners to window so dragging outside the track still works.
  useEffect(() => {
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [onMouseMove, onMouseUp]);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    const track = viewportRef.current;
    if (!track) return;
    setIsDragging(true);
    setStartX(e.touches[0].clientX);
    setStartScrollLeft(track.scrollLeft);
  }, []);

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!isDragging) return;
      const track = viewportRef.current;
      if (!track) return;
      const dx = e.touches[0].clientX - startX;
      track.scrollLeft = startScrollLeft - dx;
    },
    [isDragging, startX, startScrollLeft],
  );

  const onTouchEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  // --- Lightbox ------------------------------------------------------------
  const openLightbox = useCallback((index: number) => {
    setLightboxIndex(index);
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxIndex(null);
  }, []);

  const goLightbox = useCallback(
    (offset: number) => {
      if (lightboxIndex === null) return;
      const nextIndex = (lightboxIndex + offset + items.length) % items.length;
      setLightboxIndex(nextIndex);
    },
    [lightboxIndex, items.length],
  );

  // Keyboard navigation.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (lightboxIndex !== null) {
        if (e.key === 'Escape') closeLightbox();
        if (e.key === 'ArrowLeft') goLightbox(-1);
        if (e.key === 'ArrowRight') goLightbox(1);
        return;
      }
      if (!viewportRef.current?.closest('.graphics-gallery-wrap')?.contains(document.activeElement))
        return;
      if (e.key === 'ArrowLeft') previous();
      if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, previous, next, goLightbox, closeLightbox]);

  // --- Rendering -----------------------------------------------------------
  const isLightboxOpen = lightboxIndex !== null;

  useEffect(() => {
    if (!isLightboxOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isLightboxOpen]);
  const currentItem = isLightboxOpen ? items[lightboxIndex] : null;

  // Duplicate items for seamless auto-scroll loop (only when motion allowed).
  const scrollItems = useMemo(
    () => (reducedMotion || items.length === 0 ? items : [...items, ...items]),
    [items, reducedMotion],
  );

  return (
    <>
      {/* Gallery region */}
      <section aria-label={label} className="kv-section" id="graphics-gallery">
        <div className="kv-section-title">
          <div>
            <p className="kv-label">GRAPHICS DESIGN</p>
            <h2>Featured visual work</h2>
          </div>
        </div>

        <div
          className="graphics-gallery-wrap"
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => {
            setHovered(false);
            setExplicit((e) => (e === 'playing' ? 'auto' : e));
          }}
        >
          <button
            aria-label="Previous design"
            className="graphics-nav graphics-prev"
            disabled={items.length === 0}
            onClick={previous}
          >
            <ChevronLeft size={22} aria-hidden="true" />
            <span className="sr-only">Previous design</span>
          </button>

          <div
            className="graphics-viewport"
            ref={viewportRef}
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={() => setHovered(false)}
          >
            <ul
              className="graphics-track"
              onMouseDown={onMouseDown}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
              role="list"
            >
              {scrollItems.map((item: (typeof items)[number], index: number) => {
                const isDuplicate = index >= items.length;
                const resolvedItem = isDuplicate ? items[index - items.length] : item;
                const resolvedIndex = isDuplicate ? index - items.length : index;
                return (
                  <li
                    key={`${resolvedItem.id}-${index}`}
                    className="graphics-item"
                    // Width follows the real aspect ratio at a fixed frame height,
                    // so differing poster shapes never stretch or letterbox.
                    style={{ width: `${Math.round(210 * resolvedItem.aspectRatio)}px` }}
                  >
                    <button
                      aria-label={`View ${resolvedItem.title}`}
                      aria-pressed={isLightboxOpen && lightboxIndex === resolvedIndex}
                      className="graphics-card"
                      onClick={() => openLightbox(resolvedIndex)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openLightbox(resolvedIndex);
                        }
                      }}
                    >
                      <div className="graphics-frame">
                        <GalleryThumb
                          item={resolvedItem}
                          priority={!isDuplicate && index < 6}
                          sizes="(max-width: 760px) 160px, 240px"
                        />
                      </div>
                      {/* Caption sits below the artwork: titles never obscure the
                          design and never truncate mid-word over it. */}
                      <p className="graphics-title" title={resolvedItem.title}>
                        {resolvedItem.title}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <button
            aria-label="Next design"
            className="graphics-nav graphics-next"
            disabled={items.length === 0}
            onClick={next}
          >
            <ChevronRight size={22} aria-hidden="true" />
            <span className="sr-only">Next design</span>
          </button>

          {items.length > 0 && (
            <button
              type="button"
              className="graphics-toggle"
              aria-pressed={paused}
              onClick={() => setExplicit(paused ? 'playing' : 'paused')}
            >
              {paused ? 'Play' : 'Pause'}
              <span className="sr-only"> automatic movement of the graphics gallery</span>
            </button>
          )}

          {reducedMotion && items.length > 0 && (
            <p className="graphics-reduced-motion">
              Auto-scroll paused — swipe or use the arrows to browse.
            </p>
          )}
        </div>
      </section>

      {/* Lightbox */}
      {isLightboxOpen && currentItem && (
        <div
          className="graphics-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={currentItem.title}
          onClick={closeLightbox}
          onKeyDown={(e) => {
            if (e.key === 'Escape') closeLightbox();
          }}
        >
          <div className="graphics-lightbox-backdrop" />
          <div className="graphics-lightbox-panel" onClick={(e) => e.stopPropagation()}>
            <button
              aria-label="Close lightbox"
              className="graphics-lightbox-close"
              onClick={closeLightbox}
            >
              <X size={24} aria-hidden="true" />
              <span className="sr-only">Close lightbox</span>
            </button>

            <button
              aria-label="Previous image"
              className="graphics-lightbox-nav graphics-lightbox-prev"
              disabled={items.length <= 1}
              onClick={(e) => {
                e.stopPropagation();
                goLightbox(-1);
              }}
            >
              <ArrowLeft size={26} aria-hidden="true" />
              <span className="sr-only">Previous image</span>
            </button>

            <div className="graphics-lightbox-image-wrap">
              <Image
                src={optimizedSrc(
                  currentItem.image,
                  variantWidths(currentItem).at(-1) ?? currentItem.width ?? 1440,
                )}
                alt={currentItem.alt}
                sizes="(max-width: 760px) 92vw, 90vw"
                className="graphics-lightbox-image"
                style={{
                  aspectRatio: currentItem.aspectRatio,
                  objectFit: 'contain',
                }}
                fill
                unoptimized
              />
              {currentItem.link && (
                <a
                  href={currentItem.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="graphics-lightbox-link"
                >
                  <Maximize size={18} aria-hidden="true" />
                  <span>View source</span>
                </a>
              )}
            </div>

            <button
              aria-label="Next image"
              className="graphics-lightbox-nav graphics-lightbox-next"
              disabled={items.length <= 1}
              onClick={(e) => {
                e.stopPropagation();
                goLightbox(1);
              }}
            >
              <ArrowRight size={26} aria-hidden="true" />
              <span className="sr-only">Next image</span>
            </button>

            <p className="graphics-lightbox-caption">
              {currentItem.title}
              {' · '}
              {currentItem.category.charAt(0).toUpperCase() + currentItem.category.slice(1)}
            </p>
            <p className="graphics-lightbox-counter">
              {lightboxIndex + 1} of {items.length}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
