import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChatMedia, Composer, ImageViewer, SendState, UserAvatar, dispatchChatDrop, visibleChatText } from './Messaging';
import { useData } from '../lib/data';
import type { Message } from '../lib/types';
import { dayLabel, errorText, fmtClock } from '../lib/utils';

import { ConfirmButton, Sheet, useToast } from './ui';

/* ---------- "kitne naye message" (har device par alag yaad rehta hai) ---------- */
const SEEN_EVENT = 'khr-seen';
const seenKey = (ch: string) => 'khr-seen-' + ch;
function getSeen(ch: string): string {
  try {
    return localStorage.getItem(seenKey(ch)) || '';
  } catch {
    return '';
  }
}
function markSeen(ch: string) {
  try {
    localStorage.setItem(seenKey(ch), new Date().toISOString());
  } catch {
    /* storage band ho to badge bas nahi hatega */
  }
  window.dispatchEvent(new Event(SEEN_EVENT));
}

export function useUnread(channelId: string): number {
  const d = useData();
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((x) => x + 1);
    window.addEventListener(SEEN_EVENT, f);
    return () => window.removeEventListener(SEEN_EVENT, f);
  }, []);
  const seen = getSeen(channelId);
  return d.messages.filter((m) => m.channel_id === channelId && m.user_id !== d.uid && m.created_at > seen).length;
}

/* ---------- links clickable ---------- */
const URL_RE = /(https?:\/\/[^\s<>"']+)/g;
function Linkify({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="msg-link">
            {p.replace(/^https?:\/\//, '').slice(0, 60)}
            {p.replace(/^https?:\/\//, '').length > 60 ? '…' : ''}
          </a>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        )
      )}
    </>
  );
}

/** Channel ki baat-cheet: message, reply, links */
export function ChatSheet({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const d = useData();
  const toast = useToast();
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [img, setImg] = useState<{ url: string; name?: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const draftKey = 'card-' + channelId;
  const ch = d.channels.find((c) => c.id === channelId);
  const canWrite = d.isOwner || d.rolesOf(channelId).length > 0;

  const msgs = useMemo(
    () => d.messages.filter((m) => m.channel_id === channelId).sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-300),
    [d.messages, channelId]
  );
  const byId = useMemo(() => new Map(d.messages.map((m) => [m.id, m])), [d.messages]);
  const team = d.channel_members.filter((m) => m.channel_id === channelId && m.roles.length);

  // naya message aaye to neeche le jao aur "dekh liya" mark karo
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
    markSeen(channelId);
  }, [msgs.length, channelId]);

  /** v24: text + image / video / audio / file (sab Composer se). Image / media ke link message ke andar rehte hain. */
  async function send(body: string, imageUrl: string) {
    const full = [body, imageUrl ? '🖼 Image\n' + imageUrl : ''].filter(Boolean).join('\n');
    if (!full.trim()) return;
    await d.sendMessage(channelId, full, replyTo?.id || null);
    setReplyTo(null);
  }

  let lastDay = '';
  const items: ReactNode[] = [];
  msgs.forEach((m, i) => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date(m.created_at));
    if (day !== lastDay) {
      items.push(<div key={'d' + day} className="msg-day"><span>{dayLabel(day)}</span></div>);
      lastDay = day;
    }
    const mine = m.user_id === d.uid;
    const prev = msgs[i - 1];
    const grouped = prev && prev.user_id === m.user_id && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60000 && !m.reply_to;
    const parent = m.reply_to ? byId.get(m.reply_to) : null;
    const name = d.nameOf(m.user_id);
    items.push(
      <div key={m.id} className={'msg' + (mine ? ' mine' : '') + (grouped ? ' grouped' : '')}>
        {!mine && !grouped && <UserAvatar id={m.user_id} />}
        <div className="bubble">
          {!grouped && !mine && <b className="msg-name">{name}</b>}
          {parent && (
            <div className="msg-quote">
              <b>{d.nameOf(parent.user_id)}</b>
              <span>{visibleChatText(parent.body).slice(0, 120) || 'Media'}</span>
            </div>
          )}
          {visibleChatText(m.body) && <div className="msg-body"><Linkify text={visibleChatText(m.body)} /></div>}
          <ChatMedia body={m.body} onImage={(url, name) => setImg({ url, name })} />
          <div className="msg-meta">
            <span>{m.pending || m.failed ? '' : fmtClock(m.created_at)}</span>
            {(m.pending || m.failed) && <SendState pending={m.pending} failed={m.failed} />}
            {canWrite && !m.pending && !m.failed && (
              <button className="linkbtn" onClick={() => setReplyTo(m)}>Reply</button>
            )}
            {(mine || d.isOwner) && (
              <ConfirmButton className="linkbtn" label="Delete" confirmLabel="Pakka?" onConfirm={() => d.deleteMessage(m.id).catch((e) => toast(errorText(e)))} />
            )}
          </div>
        </div>
      </div>
    );
  });

  return (
    <Sheet title={(ch?.name || 'Channel') + ' · Messages'} onClose={onClose}>
      <div className="chat-team muted tiny">
        {team.length ? team.map((m) => d.nameOf(m.user_id)).join(', ') : 'Abhi team add nahi'}
        {' · '}sirf is channel ki team aur owner ye messages dekh sakte hain
      </div>
      <div className="chat" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (f && canWrite) { e.preventDefault(); dispatchChatDrop(draftKey, f); } }}>
        {msgs.length ? items : <div className="empty"><b>Abhi koi message nahi</b>Pehla message likhein: kaam ki update, sawal, ya koi link.</div>}
        <div ref={endRef} />
      </div>
      {canWrite ? (
        <Composer
          draftKey={draftKey}
          placeholder="Message, image, video ya file…"
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSend={send}
        />
      ) : (
        <p className="note">Sirf is channel ki team message bhej sakti hai.</p>
      )}
      {img && <ImageViewer url={img.url} name={img.name} onClose={() => setImg(null)} />}
    </Sheet>
  );
}
