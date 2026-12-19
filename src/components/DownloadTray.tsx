import { cancelTask, dismiss, useDownloads, type DlTask } from '../lib/downloads';
import { fmtBytes } from '../lib/media';

/** v24: download ki line — kitne MB mein se kitne ho gaye, raftar, aur kitna waqt baqi */
function eta(t: DlTask): string {
  if (!t.total || t.speed < 1) return '';
  const s = Math.max(0, Math.round((t.total - t.loaded) / t.speed));
  if (s < 60) return s + ' sec baqi';
  return Math.floor(s / 60) + ' min ' + (s % 60) + ' sec baqi';
}

function Row({ t }: { t: DlTask }) {
  const pct = t.total ? Math.min(100, Math.round((t.loaded / t.total) * 100)) : 0;
  const run = t.state === 'run';
  let line = '';
  if (t.state === 'save') line = 'Save ho raha hai…';
  else if (t.state === 'done') line = t.fromCache ? 'Device se save ho gaya' : 'Download mukammal · ' + fmtBytes(t.loaded);
  else if (t.state === 'err') line = t.msg || 'Download nahi hua';
  else if (t.state === 'cancel') line = 'Cancel ho gaya';
  else {
    const speed = t.speed > 0 ? ' · ' + fmtBytes(t.speed) + '/s' : '';
    line = (t.total ? fmtBytes(t.loaded) + ' / ' + fmtBytes(t.total) + ' (' + pct + '%)' : fmtBytes(t.loaded)) + speed + (eta(t) ? ' · ' + eta(t) : '');
  }
  return (
    <div className={'dl-row ' + t.state} role="status">
      <div className="dl-top">
        <b className="dl-name" data-notr title={t.name}>{t.name}</b>
        {run ? (
          <button type="button" className="dl-x" onClick={() => cancelTask(t.id)} aria-label="Download rokein" title="Rokein">✕</button>
        ) : (
          <button type="button" className="dl-x" onClick={() => dismiss(t.id)} aria-label="Band" title="Band">✕</button>
        )}
      </div>
      <div className={'dl-bar' + (run && !t.total ? ' ind' : '')}><i style={{ width: (t.state === 'done' || t.state === 'save' ? 100 : pct) + '%' }} /></div>
      <small className="dl-line" data-notr>{line}</small>
    </div>
  );
}

export function DownloadTray() {
  const list = useDownloads();
  if (!list.length) return null;
  return (
    <div className="dl-tray" aria-live="polite">
      {list.map((t) => <Row key={t.id} t={t} />)}
    </div>
  );
}
