import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { fetchMediaBlob } from '../lib/files';
import { getCached, warmCache, cacheKey } from '../lib/media';

/**
 * v24: Image jo ek baar khul gayi wo device mein save ho jati hai.
 * Internet na ho to wahi save ki hui copy dikhti hai (live link par depend nahi).
 * Local (data:/blob:) ya app ki apni images ko ye chhoo'ta nahi.
 */
const remote = (u: string) => /^https?:\/\//i.test(u);

export function CachedImg({ src, onError, onLoad, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  // remote link ho to pehle device ki copy dekhte hain (chhota sa intezar), tab tak koi network request nahi
  const [shown, setShown] = useState<string>(() => (remote(src) ? '' : src));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let obj = '';
    setFailed(false);
    if (!remote(src)) { setShown(src); return; }
    setShown('');
    (async () => {
      const hit = await getCached(src);
      if (!alive) return;
      setFailed(false);
      if (hit) { obj = URL.createObjectURL(hit); setShown(obj); }
      else setShown(src);
    })();
    return () => { alive = false; if (obj) URL.revokeObjectURL(obj); };
  }, [src]);

  return (
    <img
      {...rest}
      src={failed || !shown ? undefined : shown}
      data-offline-key={remote(src) ? cacheKey(src) : undefined}
      onLoad={(e) => {
        // pehli baar online dikhi — ab device mein save kar lo (background)
        if (remote(src) && shown === src) void warmCache(src, fetchMediaBlob);
        onLoad?.(e);
      }}
      onError={(e) => {
        setFailed(true);
        onError?.(e);
      }}
    />
  );
}
