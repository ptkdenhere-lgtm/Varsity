import React, {useEffect, useRef, useState} from 'react';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {Megaphone, Send} from 'lucide-react';
import {db, handleFirestoreError, OperationType} from '../lib/firebase';
import {HouseMessage, MessageKind} from '../types';

interface HouseChatPanelProps {
  listingId: string;
  listingTitle: string;
  currentUserId: string;
  currentUserName: string;
  senderRole: 'landlord' | 'student' | 'admin';
  isLocalPreview?: boolean;
}

const LOCAL_CHAT_PREFIX = 'varsitynest_chat_';

function formatTime(msg: HouseMessage): string {
  if (msg.createdAt instanceof Timestamp) {
    return msg.createdAt.toDate().toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (msg.createdAtMs) {
    return new Date(msg.createdAtMs).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Just now';
}

export const HouseChatPanel: React.FC<HouseChatPanelProps> = ({
  listingId,
  listingTitle,
  currentUserId,
  currentUserName,
  senderRole,
  isLocalPreview = false,
}) => {
  const [messages, setMessages] = useState<HouseMessage[]>([]);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<MessageKind>('chat');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const canBroadcast = senderRole === 'landlord' || senderRole === 'admin';

  useEffect(() => {
    setError('');
    if (isLocalPreview) {
      try {
        const raw = localStorage.getItem(`${LOCAL_CHAT_PREFIX}${listingId}`);
        const parsed = raw ? (JSON.parse(raw) as HouseMessage[]) : [];
        if (parsed.length === 0) {
          setMessages([
            {
              id: 'welcome-seed',
              listingId,
              senderId: 'host',
              senderName: 'House Caretaker',
              senderRole: 'landlord',
              kind: 'announcement',
              text: `Welcome to ${listingTitle} resident board. Water, solar, and gate notices appear here.`,
              createdAtMs: Date.now() - 3600_000,
            },
          ]);
        } else {
          setMessages(parsed);
        }
      } catch {
        setMessages([]);
      }
      return;
    }

    const msgPath = `listings/${listingId}/messages`;
    const q = query(collection(db, msgPath), orderBy('createdAt', 'asc'), limit(80));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next: HouseMessage[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<HouseMessage, 'id'>),
        }));
        setMessages(next);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, msgPath);
        } catch {
          setError('Unable to load house chat. Confirm your active residency or sign-in status.');
        }
      },
    );
    return unsub;
  }, [listingId, listingTitle, isLocalPreview]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || clean.length > 800) return;
    const messageKind: MessageKind = canBroadcast ? kind : 'chat';
    setBusy(true);
    setError('');

    try {
      if (isLocalPreview) {
        const nextMsg: HouseMessage = {
          id: `local-${Date.now()}`,
          listingId,
          senderId: currentUserId,
          senderName: currentUserName,
          senderRole,
          kind: messageKind,
          text: clean,
          createdAtMs: Date.now(),
        };
        const updated = [...messages, nextMsg];
        setMessages(updated);
        localStorage.setItem(`${LOCAL_CHAT_PREFIX}${listingId}`, JSON.stringify(updated));
        setText('');
        return;
      }

      const msgPath = `listings/${listingId}/messages`;
      await addDoc(collection(db, msgPath), {
        listingId,
        senderId: currentUserId,
        senderName: currentUserName.slice(0, 80),
        senderRole,
        kind: messageKind,
        text: clean,
        createdAt: serverTimestamp(),
      });
      setText('');
      if (messageKind === 'announcement') setKind('chat');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `listings/${listingId}/messages`);
      } catch {
        setError('Message could not be sent. Verify you are an active resident or the landlord.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col h-[420px]">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
        <div className="min-w-0">
          <h4 className="text-sm font-bold text-slate-900 truncate">{listingTitle}</h4>
          <p className="text-xs text-slate-500">
            Same-house resident chat &amp; landlord updates
            {isLocalPreview ? ' · Preview cache (publish in Admin for live sync)' : ''}
          </p>
        </div>
        {canBroadcast && (
          <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-md shrink-0">
            <button
              type="button"
              onClick={() => setKind('chat')}
              className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors ${
                kind === 'chat' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setKind('announcement')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-sm transition-colors ${
                kind === 'announcement'
                  ? 'bg-[#0F5132] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Megaphone className="w-3 h-3" />
              Update
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC]">
        {error && (
          <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-500">
            No house updates or messages yet. Start the conversation below.
          </div>
        ) : (
          messages.map((m) => {
            const isMine = m.senderId === currentUserId;
            const isAnnouncement = m.kind === 'announcement';
            if (isAnnouncement) {
              return (
                <div
                  key={m.id}
                  className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-slate-900"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[#0F5132] font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <Megaphone className="w-3.5 h-3.5" />
                      House Update · {m.senderName}
                    </span>
                    <span className="font-mono font-normal text-[11px] text-emerald-800/80 tabular-nums">
                      {formatTime(m)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                    {m.text}
                  </p>
                </div>
              );
            }
            return (
              <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                <div className="text-[11px] text-slate-500 mb-0.5 px-1">
                  <span className="font-medium text-slate-700">{m.senderName}</span>
                  {m.senderRole === 'landlord' ? ' · Landlord' : ''}
                  <span> · </span>
                  <span className="font-mono tabular-nums">{formatTime(m)}</span>
                </div>
                <div
                  className={`max-w-[82%] px-3.5 py-2 rounded-xl text-sm leading-relaxed whitespace-pre-wrap ${
                    isMine
                      ? 'bg-[#0F5132] text-white'
                      : 'bg-white border border-slate-200 text-slate-800'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => void handleSend(e)}
        className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
      >
        <input
          type="text"
          maxLength={800}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            canBroadcast && kind === 'announcement'
              ? 'Send an official house update (water, ZESA, WiFi, rent)...'
              : 'Write a message to housemates and landlord...'
          }
          className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#0F5132] rounded-lg hover:bg-[#0B3D26] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          {canBroadcast && kind === 'announcement' ? 'Broadcast' : 'Send'}
        </button>
      </form>
    </div>
  );
};
