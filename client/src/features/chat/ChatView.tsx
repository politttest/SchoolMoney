import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus, Search, SendHorizontal } from 'lucide-react';
import { messageSchema, type ConversationSummary, type MessageInput } from '@schoolmoney/shared';
import { errorMessage } from '../../api/client';
import { endpoints } from '../../api/endpoints';
import { CHAT_KEYS, qk, useApiMutation, useContacts, useConversations, useMessages } from '../../api/hooks';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/Card';
import { Avatar, EmptyState, ErrorState, Spinner } from '../../components/ui/feedback';
import { Input } from '../../components/ui/form';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { cn } from '../../lib/cn';
import { formatRelativeTime } from '../../lib/format';

const avatarText = (c: ConversationSummary) =>
  c.type === 'CLASS_GROUP'
    ? c.title.replace('Klasa ', '')
    : c.title === 'Administrator'
      ? 'AD'
      : c.title
          .split(' ')
          .map((w) => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();

function NewConversationModal({ open, onClose, basePath }: { open: boolean; onClose: () => void; basePath: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState('');
  const { data, isLoading } = useContacts(open);
  const start = useApiMutation(endpoints.startConversation, CHAT_KEYS);
  const list = (data ?? []).filter((c) => `${c.firstName} ${c.lastName}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={open} onClose={onClose} title="Nowa rozmowa" subtitle="Napisz do Skarbnika lub innego rodzica z klasy">
      <Input aria-label="Szukaj osoby" placeholder="Szukaj osoby" value={q} onChange={(e) => setQ(e.target.value)} className="mb-3" />
      {isLoading ? (
        <Spinner />
      ) : (
        <ul className="flex max-h-[360px] flex-col gap-1 overflow-y-auto">
          {list.map((c) => (
            <li key={c.userId}>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-[10px] px-2 py-2 text-left hover:bg-raised"
                onClick={async () => {
                  try {
                    const conv = await start.mutateAsync(c.userId);
                    onClose();
                    navigate(`${basePath}/${conv.id}`);
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
              >
                <Avatar text={`${c.firstName[0]}${c.lastName[0]}`} />
                <span>
                  <span className="block text-sm font-semibold">
                    {c.firstName} {c.lastName}
                  </span>
                  <span className="block text-[13px] text-muted">{c.subtitle}</span>
                </span>
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="py-4 text-center text-sm text-muted">Brak osób</li>}
        </ul>
      )}
    </Modal>
  );
}

function Composer({ conversationId }: { conversationId: string }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<MessageInput>({ resolver: zodResolver(messageSchema), defaultValues: { content: '' } });
  const send = useApiMutation((v: MessageInput) => endpoints.sendMessage(conversationId, v), [qk.messages(conversationId), qk.conversations]);
  return (
    <form
      noValidate
      className="flex flex-col gap-1 border-t border-line p-4"
      onSubmit={handleSubmit(async (v) => {
        try {
          await send.mutateAsync(v);
          reset({ content: '' });
        } catch (e) {
          toast.error(errorMessage(e));
        }
      })}
    >
      <div className="flex gap-3">
        <Input
          aria-label="Treść wiadomości"
          placeholder="Napisz wiadomość…"
          autoComplete="off"
          aria-invalid={errors.content ? true : undefined}
          {...register('content')}
        />
        <Button type="submit" aria-label="Wyślij" loading={isSubmitting} className="px-3" icon={!isSubmitting && <SendHorizontal className="size-5" />} />
      </div>
      {errors.content && errors.content.message !== 'Napisz wiadomość' && (
        <p role="alert" className="text-[12px] text-danger">
          {errors.content.message}
        </p>
      )}
    </form>
  );
}

function Messages({ conversation }: { conversation: ConversationSummary }) {
  const { data, isLoading, isError, refetch } = useMessages(conversation.id);
  const bottom = useRef<HTMLDivElement>(null);
  const markRead = useApiMutation(() => endpoints.markRead(conversation.id), CHAT_KEYS);
  const count = data?.length ?? 0;

  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: 'end' });
    if (conversation.unreadCount > 0) markRead.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, conversation.id]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-line px-5 py-3">
        <Avatar text={avatarText(conversation)} />
        <div>
          <p className="font-semibold">{conversation.title}</p>
          <p className="text-[13px] text-muted">{conversation.subtitle}</p>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-sunken px-5 py-4" aria-live="polite">
        {isLoading && <Spinner />}
        {isError && <ErrorState onRetry={refetch} />}
        {data && data.length === 0 && <p className="m-auto text-sm text-muted">Napisz pierwszą wiadomość</p>}
        <div className="mt-auto" />
        {data?.map((m) => (
          <div key={m.id} className={cn('flex max-w-[75%] items-end gap-2', m.isMine && 'self-end')}>
            {!m.isMine && <Avatar text={`${m.sender.firstName[0]}${m.sender.lastName[0]}`} />}
            <div className={cn('rounded-[12px] px-4 py-2.5', m.isMine ? 'bg-accent text-on-accent' : 'border border-line bg-card')}>
              <p className={cn('text-xs font-semibold', !m.isMine && 'text-muted')}>
                {m.isMine ? 'Ty' : `${m.sender.firstName} ${m.sender.lastName}`} ·{' '}
                {new Date(m.createdAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}
              </p>
              <p className="text-sm whitespace-pre-wrap">{m.content}</p>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <Composer conversationId={conversation.id} />
    </div>
  );
}

/** Two-pane chat. `basePath` = "/chat" for parents, "/admin/contact" for the admin. */
export function ChatView({ basePath, title, subtitle }: { basePath: string; title: string; subtitle: string }) {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const { data, isLoading, isError, refetch } = useConversations();

  const list = useMemo(() => (data ?? []).filter((c) => c.title.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const active = data?.find((c) => c.id === conversationId) ?? (conversationId ? undefined : data?.[0]);

  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setNewOpen(true)}>
            Nowa rozmowa
          </Button>
        }
      />
      {isLoading ? (
        <Spinner />
      ) : isError ? (
        <ErrorState onRetry={refetch} />
      ) : (
        <div className="flex h-[calc(100vh-260px)] min-h-[480px] overflow-hidden rounded-[14px] border border-line bg-card">
          <aside className={cn('flex w-full flex-col gap-2 border-r border-line p-3 md:w-[320px]', active && 'hidden md:flex')}>
            <div className="relative">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
              <Input aria-label="Szukaj rozmowy" placeholder="Szukaj rozmowy" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
            </div>
            <ul className="flex flex-col gap-1 overflow-y-auto" aria-label="Rozmowy">
              {list.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`${basePath}/${c.id}`)}
                    aria-current={active?.id === c.id}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2.5 text-left transition',
                      active?.id === c.id ? 'bg-accent-soft' : 'hover:bg-raised',
                    )}
                  >
                    <Avatar text={avatarText(c)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{c.title}</span>
                      <span className="block truncate text-[13px] text-muted">
                        {c.lastMessage ? `${c.type === 'CLASS_GROUP' ? `${c.lastMessage.senderName}: ` : ''}${c.lastMessage.content}` : 'Brak wiadomości'}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      {c.lastMessage && <span className="text-[11px] text-muted">{formatRelativeTime(c.lastMessage.createdAt)}</span>}
                      {c.unreadCount > 0 && (
                        <span
                          className="flex size-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-on-accent"
                          aria-label={`${c.unreadCount} nieprzeczytane`}
                        >
                          {c.unreadCount}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
              {list.length === 0 && <li className="py-4 text-center text-sm text-muted">Brak rozmów</li>}
            </ul>
          </aside>
          {active ? (
            <div className="flex min-w-0 flex-1 flex-col">
              <button
                type="button"
                className="border-b border-line px-4 py-2 text-left text-sm font-semibold text-fg-accent md:hidden"
                onClick={() => navigate(basePath)}
              >
                ← Wszystkie rozmowy
              </button>
              <Messages key={active.id} conversation={active} />
            </div>
          ) : (
            <div className="hidden flex-1 items-center justify-center md:flex">
              <EmptyState title="Wybierz rozmowę" description="Albo zacznij nową przyciskiem „Nowa rozmowa”." />
            </div>
          )}
        </div>
      )}
      <NewConversationModal open={newOpen} onClose={() => setNewOpen(false)} basePath={basePath} />
    </>
  );
}
