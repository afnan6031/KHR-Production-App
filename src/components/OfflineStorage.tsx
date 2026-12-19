import { useEffect, useState } from 'react';
import { cacheStats, clearMediaCache, fmtBytes, onCacheChange } from '../lib/media';
import { ConfirmButton, useToast } from './ui';

/** v24: jo images / audio / files khul chuki hain wo is device mein save rehti hain (internet ke baghair bhi dikhti hain) */
export function OfflineStorageBox() {
  const toast = useToast();
  const [st, setSt] = useState({ count: 0, bytes: 0, cap: 0 });
  useEffect(() => {
    let alive = true;
    const load = () => cacheStats().then((x) => { if (alive) setSt(x); });
    load();
    const off = onCacheChange(load);
    return () => { alive = false; off(); };
  }, []);
  const pct = st.cap ? Math.min(100, Math.round((st.bytes / st.cap) * 100)) : 0;
  return (
    <div className="sec-box">
      <h3 className="m0">Offline storage</h3>
      <p className="muted small m0">
        Jo image, audio ya file ek baar khul jaye wo is device mein save ho jati hai, taake internet ke baghair bhi dikhe. Ye data sirf is device par hai — Supabase par kuch nahi jata.
      </p>
      <div className="dl-bar"><i style={{ width: pct + '%' }} /></div>
      <small className="muted" data-notr>{st.count} items · {fmtBytes(st.bytes)} / {fmtBytes(st.cap)}</small>
      <ConfirmButton
        className="btn block"
        label="🗑 Offline copies saaf karein"
        confirmLabel="Pakka saaf karein?"
        onConfirm={() => clearMediaCache().then(() => toast('Offline copies saaf ho gayin'))}
      />
    </div>
  );
}
