import { useEffect, useState, type ImgHTMLAttributes, type ReactNode } from 'react';
import { blobUrlFor, cacheGet, memUrl, warmImage } from '../lib/mediaCache';

/**
 * v24: <img> jo ek dafa dekhne ke baad app ki storage mein save ho jati hai.
 * Internet na ho to bhi wahi image dikhti hai (live internet par nirbhar nahi).
 */
export function CachedImg({ src, onError, onLoad, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const [cur, setCur] = useState<string>(() => memUrl(src) || src);

  useEffect(() => {
    let alive = true;
    const m = memUrl(src);
    if (m) { setCur(m); return; }
    setCur(src);
    cacheGet(src).then((b) => {
      if (alive && b) setCur(blobUrlFor(src, b));
    });
    return () => { alive = false; };
  }, [src]);

  return (
    <img
      {...rest}
      src={cur}
      onLoad={(e) => {
        if (cur === src) void warmImage(src); // network se aayi to save kar lo
        onLoad?.(e);
      }}
      onError={(e) => {
        // network fail: pehle cache dekho; wahan bhi na ho tabhi "toota hua" maano
        if (cur === src) {
          cacheGet(src).then((b) => (b ? setCur(blobUrlFor(src, b)) : onError?.(e)));
          return;
        }
        onError?.(e);
      }}
    />
  );
}

/** URL ki jagah cache wala (blob) address — background-image ke liye */
export function useCachedSrc(src?: string): string | undefined {
  const [cur, setCur] = useState<string | undefined>(() => (src ? memUrl(src) || src : undefined));
  useEffect(() => {
    if (!src) { setCur(undefined); return; }
    const m = memUrl(src);
    if (m) { setCur(m); return; }
    setCur(src);
    let alive = true;
    cacheGet(src).then((b) => {
      if (!alive) return;
      if (b) setCur(blobUrlFor(src, b));
      else void warmImage(src); // pehli dafa: save kar lo
    });
    return () => { alive = false; };
  }, [src]);
  return cur;
}

/** Banner jaisa background image jo offline bhi dikhe */
export function CachedBg({ url, className, children }: { url?: string; className?: string; children?: ReactNode }) {
  const u = useCachedSrc(url || undefined);
  return <div className={className} style={u ? { backgroundImage: `url("${u}")` } : undefined}>{children}</div>;
}
