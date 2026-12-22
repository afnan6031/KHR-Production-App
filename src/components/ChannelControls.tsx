import { useState } from 'react';
import { useData } from '../lib/data';
import type { Channel } from '../lib/types';
import { addDays, dayLabel, errorText, todayKey } from '../lib/utils';
import { ConfirmButton, Sheet, Stop, useToast } from './ui';

/** v24: card par chhota nishan — Pause ya Aaj chutti (dono hon to Pause) */
export function ChannelBadges({ ch, today = true }: { ch: Channel; today?: boolean }) {
  const d = useData();
  if (ch.paused) return <span className="live hol paused" title="Channel pause hai — koi task nahi">⏸ Pause</span>;
  if (d.isHoliday(ch.id)) return <span className="live hol" title="Aaj chutti hai — koi task nahi">🏖 Aaj chutti</span>;
  return today ? <span className="live">Aaj kaam</span> : null;
}

/** Aaj ki chutti lagao / hatao (sirf Manager / owner) */
export function HolidayToggle({ channelId, day = todayKey(), className = 'btn sm' }: { channelId: string; day?: string; className?: string }) {
  const d = useData();
  const toast = useToast();
  if (!d.canMarkHoliday(channelId)) return null;
  const on = d.isHoliday(channelId, day);
  const isToday = day === todayKey();
  const lbl = isToday ? 'Aaj' : dayLabel(day);
  return (
    <ConfirmButton
      className={className + (on ? ' hol-on' : '')}
      label={on ? '✅ Chutti hatayein' : '🏖 ' + lbl + ' chutti'}
      confirmLabel={on ? 'Pakka hatayein?' : `Pakka? ${lbl} ka koi task nahi rahega`}
      onConfirm={() =>
        d.setHoliday(channelId, day, !on).then(
          () => toast(on ? 'Chutti hata di gayi' : '🏖 ' + lbl + ' ki chutti mark ho gayi — koi task nahi, score par asar nahi'),
          (e) => toast(errorText(e))
        )
      }
    />
  );
}

/** Pause / chalu (sirf owner) */
export function PauseToggle({ ch, className = 'btn sm' }: { ch: Channel; className?: string }) {
  const d = useData();
  const toast = useToast();
  if (!d.realOwner || !d.isOwner) return null;
  const on = !!ch.paused;
  return (
    <ConfirmButton
      className={className + (on ? ' hol-on' : '')}
      label={on ? '▶ Channel chalu karein' : '⏸ Channel pause'}
      confirmLabel={on ? 'Pakka chalu karein?' : 'Pakka? Team ko koi task nahi milega'}
      onConfirm={() =>
        d.setPaused(ch.id, !on).then(
          () => toast(on ? '▶ Channel chalu ho gaya' : '⏸ Channel pause ho gaya'),
          (e) => toast(errorText(e))
        )
      }
    />
  );
}

/** Aane wale dino ki chutti (date chun kar) + list */
function HolidaySheet({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const d = useData();
  const toast = useToast();
  const today = todayKey();
  const [day, setDay] = useState(addDays(today, 1));
  const list = d.channel_holidays.filter((h) => h.channel_id === channelId && h.day >= addDays(today, -7)).sort((a, b) => a.day.localeCompare(b.day));
  return (
    <Sheet title="🏖 Chutti" onClose={onClose}>
      <p className="muted small">Chutti wale din is channel ka koi task nahi banta; na complete karna parta hai, na expire hota hai, na score kam hota hai.</p>
      <div className="row">
        <input className="grow" type="date" value={day} min={addDays(today, -30)} max={addDays(today, 60)} onChange={(e) => setDay(e.target.value)} aria-label="Chutti ki date" />
        <button
          type="button"
          className="btn primary sm"
          disabled={!day || d.isHoliday(channelId, day)}
          onClick={() => d.setHoliday(channelId, day, true).then(() => toast('🏖 Chutti mark ho gayi'), (e) => toast(errorText(e)))}
        >
          Chutti lagayein
        </button>
      </div>
      {list.length ? (
        <div className="hol-list">
          {list.map((h) => (
            <div key={h.day} className="row between hol-row">
              <b>{dayLabel(h.day)}</b>
              {h.day >= today ? <HolidayToggle channelId={channelId} day={h.day} /> : <span className="muted tiny">guzar gayi</span>}
            </div>
          ))}
        </div>
      ) : (
        <p className="muted small">Abhi koi chutti mark nahi.</p>
      )}
    </Sheet>
  );
}

/** Card / channel screen ke neeche: chutti + pause ke buttons (card ka click nahi chalta) */
export function ChannelControls({ ch, compact }: { ch: Channel; compact?: boolean }) {
  const d = useData();
  const [open, setOpen] = useState(false);
  const canHol = d.canMarkHoliday(ch.id);
  const canPause = d.realOwner && d.isOwner;
  if (!canHol && !canPause) return null;
  return (
    <Stop className={'ch-ctl' + (compact ? ' compact' : '')}>
      {canHol && !ch.paused && <HolidayToggle channelId={ch.id} />}
      {canHol && !ch.paused && (
        <button type="button" className="btn sm" onClick={() => setOpen(true)} title="Kisi aur din ki chutti" aria-label="Aane wale dino ki chutti">📅</button>
      )}
      {canPause && <PauseToggle ch={ch} />}
      {open && <HolidaySheet channelId={ch.id} onClose={() => setOpen(false)} />}
    </Stop>
  );
}

/** Pending board mein: aaj jin channels ka kaam chal raha hai un ki chutti ek click mein */
export function HolidayStrip({ channelIds }: { channelIds: string[] }) {
  const d = useData();
  const ids = [...new Set(channelIds)].filter((id) => d.canMarkHoliday(id) && !d.channels.find((c) => c.id === id)?.paused);
  if (!ids.length) return null;
  return (
    <div className="hol-strip">
      <span className="muted tiny">Aaj kaam nahi karna?</span>
      {ids.map((id) => (
        <span key={id} className="hol-item">
          <b className="tiny" data-notr>{d.channels.find((c) => c.id === id)?.name}</b>
          <HolidayToggle channelId={id} />
        </span>
      ))}
    </div>
  );
}
