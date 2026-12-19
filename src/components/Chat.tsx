import { useEffect, useMemo, useState } from 'react';
import { Composer, ImageViewer, MessageFeed, dispatchChatDrop, type FeedItem } from './Messaging';
import { useData } from '../lib/data';
import type { Message } from '../lib/types';
import { errorText } from '../lib/utils';

import { Sheet, useToast } from './ui';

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

/** v24: channel ki chat mein image / video / audio / file — Supabase par sirf text (link), file Pixeldrain / ImgBB par */
const IMG_LINE = /^https?:\/\/(?:i\.)?ibb\.co\/\S+$/i;
/** body ke andar ki ImgBB link ko image bana do (baqi text waisa hi) */
function withImage(m: Message): FeedItem {
  const lines = (m.body || '').split('\n');
  const at = lines.findIndex((l) => IMG_LINE.test(l.trim()));
  if (at < 0) return m;
  const url = lines[at].trim();
  lines.splice(at, 1);
  return { ...m, body: lines.join('\n').trim(), image_url: url };
}

/** Channel ki baat-cheet: message, reply, links, image, video, audio, file */
export function ChatSheet({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const d = useData();
  const toast = useToast();
  const [replyTo, setReplyTo] = useState<FeedItem | null>(null);
  const [img, setImg] = useState<string | null>(null);
  const ch = d.channels.find((c) => c.id === channelId);
  const canWrite = d.isOwner || d.rolesOf(channelId).length > 0;

  const items = useMemo(
    () => d.messages.filter((m) => m.channel_id === channelId).sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-300).map(withImage),
    [d.messages, channelId]
  );
  const byId = useMemo(() => new Map(d.messages.map((m) => [m.id, withImage(m)])), [d.messages]);
  const team = d.channel_members.filter((m) => m.channel_id === channelId && m.roles.length);
  const mentions = useMemo(
    () => team.filter((m) => m.user_id !== d.uid).map((m) => ({ id: m.user_id, name: d.nameOf(m.user_id) })).filter((x) => x.name),
    [team, d]
  );

  // naya message aaye to "dekh liya" mark karo
  useEffect(() => { markSeen(channelId); }, [items.length, channelId]);

  return (
    <Sheet title={(ch?.name || 'Channel') + ' · Messages'} onClose={onClose}>
      <div className="chat-team muted tiny">
        {team.length ? team.map((m) => d.nameOf(m.user_id)).join(', ') : 'Abhi team add nahi'}
        {' · '}sirf is channel ki team aur owner ye messages dekh sakte hain
      </div>
      <div
        className="chat chat-feedwrap"
        onDragOver={(e) => { if (canWrite && e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => { const f = canWrite ? e.dataTransfer.files?.[0] : undefined; if (f) { e.preventDefault(); dispatchChatDrop('card-' + channelId, f); } }}
      >
        <MessageFeed
          items={items}
          byId={byId}
          onReply={canWrite ? setReplyTo : undefined}
          canDelete={(m) => d.isOwner || m.user_id === d.uid}
          onDelete={(m) => d.deleteMessage(m.id)}
          onImage={setImg}
          composeKey={canWrite ? 'card-' + channelId : undefined}
          empty={<><b>Abhi koi message nahi</b>Pehla message likhein: kaam ki update, sawal, link, image ya video.</>}
        />
      </div>
      {canWrite ? (
        <Composer
          mentions={mentions}
          placeholder="Message, link, image ya video…"
          draftKey={'card-' + channelId}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSend={async (body, imageUrl) => {
            const full = [body, imageUrl].filter(Boolean).join('\n').slice(0, 4000);
            if (!full) return;
            try {
              await d.sendMessage(channelId, full, replyTo?.id || null);
              setReplyTo(null);
            } catch (e) {
              toast(errorText(e));
              throw e;
            }
          }}
        />
      ) : (
        <p className="note">Sirf is channel ki team message bhej sakti hai.</p>
      )}
      {img && <ImageViewer url={img} onClose={() => setImg(null)} />}
    </Sheet>
  );
}
