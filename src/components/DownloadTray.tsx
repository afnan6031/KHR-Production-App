import { cancelDownload, dismissDownload, fmtBytes, fmtEta, fmtSpeed, useDownloads } from '../lib/downloads';

/** v24: neeche (screen ke kinare) chalte hue downloads: naam, % bar, kitne MB / kul MB, speed, baqi waqt, cancel */
export function DownloadTray() {
  const list = useDownloads();
  if (!list.length) return null;
  return (
    <div className="dl-tray" role="region" aria-label="Downloads" aria-live="polite">
      {list.map((it) => {
        const pct = it.total ? Math.min(100, Math.round((it.loaded / it.total) * 100)) : 0;
        const eta = fmtEta(it);
        return (
          <div key={it.id} className={'dl-card ' + it.status}>
            <div className="row between">
              <span className="dl-name one-line" data-notr>{it.status === 'done' ? '✅' : it.status === 'err' ? '⚠' : '⬇'} {it.name}</span>
              {it.status === 'run' ? (
                <button type="button" className="x" onClick={() => cancelDownload(it.id)} aria-label="Download cancel">×</button>
              ) : (
                <button type="button" className="x" onClick={() => dismissDownload(it.id)} aria-label="Band">×</button>
              )}
            </div>
            {it.status === 'run' && (
              <>
                <div className="dl-track" aria-hidden="true"><i className={it.total ? '' : 'indet'} style={it.total ? { width: pct + '%' } : undefined} /></div>
                <div className="row between dl-meta num">
                  <b>{it.total ? pct + '%' : '…'}</b>
                  <span>{fmtBytes(it.loaded)}{it.total ? ' / ' + fmtBytes(it.total) : ''}</span>
                </div>
                <div className="row between dl-meta2 num">
                  <span>{it.from === 'cache' ? '📦 Phone ki storage se' : it.speed ? fmtSpeed(it.speed) : 'Shuru ho raha hai…'}</span>
                  <span>{eta ? eta + ' baqi' : ''}</span>
                </div>
              </>
            )}
            {it.status !== 'run' && <div className="dl-meta2">{it.msg}</div>}
          </div>
        );
      })}
    </div>
  );
}
