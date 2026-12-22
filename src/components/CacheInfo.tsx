import { useEffect, useState } from 'react';
import { cacheClear, cacheSize } from '../lib/mediaCache';
import { fmtBytes } from '../lib/downloads';
import { ConfirmButton, useToast } from './ui';

/** Offline storage: kitni images / files app ne save kar li, kahan, aur saaf karne ka button */
export function CacheInfo() {
  const toast = useToast();
  const [info, setInfo] = useState<{ bytes: number; count: number; dir?: string } | null>(null);
  const load = () => { void cacheSize().then(setInfo); };
  useEffect(load, []);
  return (
    <div className="f">
      Offline storage
      <span className="h">
        Jo image / video / file ek dafa khul chuki wo app ki storage mein save rehti hai — restart aur internet ke baghair bhi dikhti hai.
        {info ? ` Abhi: ${info.count} files · ${fmtBytes(info.bytes)}.` : ''}
        {info?.dir ? ` Folder: ${info.dir}` : ''}
      </span>
      <ConfirmButton
        className="btn sm"
        label="Saved media saaf karein"
        confirmLabel="Pakka? Dobara internet se aayengi"
        onConfirm={() => cacheClear().then(() => { toast('Saaf ho gaya'); load(); })}
      />
    </div>
  );
}
