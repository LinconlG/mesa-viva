import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { ChatHistory, ChatMessage, ChatRequest, ParticipantSummary } from '@mesa-viva/protocol';
import { ApiError, api, errorMessage } from './api';
import './chat.css';
import { useChatNotification } from './useChatNotification';

const order = (a: ChatMessage, b: ChatMessage) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

export function ChatPanel({ campaignId, admin = false, participants = [] }: { campaignId: string; admin?: boolean; participants?: ParticipantSummary[] }) {
  const notification = useChatNotification(campaignId);
  const notify = useRef(notification.play); notify.current = notification.play;
  const seen = useRef(new Set<string>());
  const author = useRef<string | null | undefined>(undefined);
  const connectedAt = useRef(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [visibility, setVisibility] = useState<ChatMessage['visibility']>('public');
  const [recipientId, setRecipientId] = useState('');
  const [filter, setFilter] = useState<'all' | 'public' | 'private'>('all');
  const [hasMore, setHasMore] = useState(false);
  const [before, setBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [notice, setNotice] = useState('');
  const [newCount, setNewCount] = useState(0);
  const sessionRef = useRef<string | null>(null);
  const pending = useRef<ChatRequest | null>(null);
  const sending = useRef(false);
  const historyRef = useRef<HTMLOListElement>(null);
  const stickToBottom = useRef(true);
  const generation = useRef(0);
  const mounted = useRef(false);
  const invalidRecipient = admin && visibility === 'private' && !participants.some(participant => participant.id === recipientId);

  function merge(incoming: ChatMessage[], prepend = false) {
    setMessages(current => [...new Map((prepend ? [...incoming, ...current] : [...current, ...incoming]).map(message => [message.id, message])).values()].sort(order));
  }
  function reset() {
    sessionRef.current = null; setSessionId(null); setMessages([]); setHasMore(false); setBefore(null);
    pending.current = null; setRetry(false); setText(''); setNewCount(0);
  }
  async function load(cursor?: string) {
    const epoch = generation.current;
    const initialSession = sessionRef.current;
    setLoading(true);
    try {
      const result = await api<ChatHistory>(`/api/campaigns/${campaignId}/chat${cursor ? `?before=${encodeURIComponent(cursor)}` : ''}`);
      if (!mounted.current || generation.current !== epoch) return;
      if (sessionRef.current !== initialSession && sessionRef.current !== result.sessionId) return;
      if (sessionRef.current !== result.sessionId) {
        setMessages([]); pending.current = null; setRetry(false); setNewCount(0);
      }
      sessionRef.current = result.sessionId; setSessionId(result.sessionId);
      merge(result.messages, Boolean(cursor));
      setHasMore(result.hasMore); setBefore(result.nextBefore);
      setNotice(result.sessionId ? '' : 'Sala fechada. Abra a sala para iniciar o chat.');
    } catch (error) {
      if (mounted.current && generation.current === epoch) setNotice(errorMessage(error));
    } finally { if (mounted.current && generation.current === epoch) setLoading(false); }
  }
  useEffect(() => {
    mounted.current = true;
    const socket = io({ transports: ['websocket', 'polling'] });
    socket.on('session:ready', role => {
      author.current = role.role === 'admin' ? null : role.participantId; connectedAt.current = Date.now();
      if (role.role === 'admin') socket.emit('admin:watch', campaignId, () => { void load(); });
      else void load();
    });
    socket.on('disconnect', () => { generation.current++; setLoading(false); setNotice('Sem conexão em tempo real. Reconectando…'); });
    socket.on('campaign:access', snapshot => { if (snapshot.campaignId === campaignId) void load(); });
    socket.on('chat:reset', payload => {
      if (payload.campaignId !== campaignId) return;
      generation.current++; reset(); setLoading(false); setNotice('Sessão encerrada. Histórico apagado.'); void load();
    });
    socket.on('chat:message', message => {
      if (message.campaignId !== campaignId) return;
      if (!seen.current.has(message.id) && author.current !== undefined && message.authorId !== author.current && Date.parse(message.createdAt) >= connectedAt.current - 1000) notify.current();
      seen.current.add(message.id); if (seen.current.size > 5000) seen.current.delete(seen.current.values().next().value!);
      if (sessionRef.current !== message.sessionId) { reset(); sessionRef.current = message.sessionId; setSessionId(message.sessionId); }
      merge([message]);
      if (!stickToBottom.current) setNewCount(count => count + 1);
    });
    return () => { mounted.current = false; generation.current++; socket.disconnect(); };
  }, [campaignId]);
  useEffect(() => {
    if (stickToBottom.current && historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight;
  }, [messages, filter]);

  async function send() {
    if (sending.current || !sessionId || (!pending.current && (!text.trim() || invalidRecipient))) return;
    if (!pending.current) pending.current = { commandId: crypto.randomUUID(), sessionId, text: text.trim(), visibility, ...(admin && visibility === 'private' ? { recipientId } : {}) };
    const request = pending.current;
    sending.current = true; setBusy(true); setNotice('');
    try {
      const result = await api<{ message: ChatMessage }>(`/api/campaigns/${campaignId}/chat`, { method: 'POST', body: JSON.stringify(request) });
      if (!mounted.current || sessionRef.current !== request.sessionId) return;
      stickToBottom.current = true; merge([result.message]);
      pending.current = null; setRetry(false); setText(''); setNewCount(0);
    } catch (error) {
      if (!mounted.current || sessionRef.current !== request.sessionId) return;
      setNotice(errorMessage(error));
      if (error instanceof ApiError && error.status < 500) {
        pending.current = null; setRetry(false);
        if (error.code === 'chat_session_changed' || error.code === 'room_closed') { generation.current++; reset(); void load(); }
      } else setRetry(true);
    } finally { sending.current = false; if (mounted.current) setBusy(false); }
  }
  return <section className={'chat-panel' + (admin ? '' : ' chat-panel-player')} aria-label="Chat da sessão">
    <div className="chat-notification"><button type="button" aria-pressed={notification.ready} onClick={() => void notification.toggle()}>{notification.ready ? '🔔 Avisos do chat ativados · silenciar' : notification.preferred ? '🔕 Liberar avisos do chat neste navegador' : '🔕 Ativar som de novas mensagens'}</button><small>Notifica apenas mensagens recebidas, não o histórico nem as suas mensagens.</small>{notification.notice && <p role="status">{notification.notice}</p>}</div>
    <p className="chat-help">Histórico temporário: fechar a sala ou reiniciar o servidor apaga as mensagens. Não entra no backup.</p>
    <section className="chat-history-panel" aria-label="Histórico de mensagens">
    <div className="chat-history-controls"><label>Exibir<select value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">Todas</option><option value="public">Públicas</option><option value="private">Privadas com o mestre</option></select></label><button type="button" disabled={loading || busy} onClick={() => void load()}>Atualizar</button>{hasMore && <button type="button" disabled={loading || !before} onClick={() => { stickToBottom.current = false; void load(before!); }}>Mensagens anteriores</button>}</div>
    <ol ref={historyRef} className="chat-history" aria-label="Mensagens permitidas para você" onScroll={event => { const box = event.currentTarget; stickToBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48; if (stickToBottom.current) setNewCount(0); }}>
      {messages.filter(message => filter === 'all' || message.visibility === filter).map(message => <li key={message.id} className={message.visibility === 'private' ? 'private' : ''}><div className="chat-message-heading"><strong>{message.authorName}</strong><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time></div><small>{message.visibility === 'public' ? 'Pública · toda a sala' : `Privada · mestre e ${admin ? message.recipientName ?? 'jogador' : 'você'}`}</small><p>{message.text}</p></li>)}
    </ol>
    {!messages.length && <p className="chat-help">{loading ? 'Carregando…' : 'Nenhuma mensagem nesta sessão.'}</p>}
    {newCount > 0 && <button type="button" onClick={() => { stickToBottom.current = true; if (historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight; setNewCount(0); }}>{newCount} nova(s) mensagem(ns) · ir ao fim</button>}
    </section>
    <form onSubmit={event => { event.preventDefault(); void send(); }}>
      <fieldset disabled={busy || retry || !sessionId}>
        <label>Destino<select value={visibility} onChange={event => setVisibility(event.target.value as ChatMessage['visibility'])}><option value="public">Toda a sala</option><option value="private">{admin ? 'Um jogador + mestre' : 'Somente o mestre e você'}</option></select></label>
        {admin && visibility === 'private' && <label>Jogador<select value={recipientId} onChange={event => setRecipientId(event.target.value)}><option value="">Selecione um jogador</option>{participants.map(participant => <option key={participant.id} value={participant.id}>{participant.displayName}</option>)}</select></label>}
        <label>Mensagem<textarea maxLength={4000} rows={3} value={text} onChange={event => setText(event.target.value)} placeholder="Escreva sua mensagem…"/></label><small>{text.length}/4000 · texto simples</small>
      </fieldset>
      {notice && <p className="chat-notice" role="status">{notice}</p>}
      <button type="submit" disabled={busy || !sessionId || (!retry && (!text.trim() || invalidRecipient))}>{busy ? 'Enviando…' : retry ? 'Confirmar envio (sem duplicar)' : 'Enviar mensagem'}</button>
      {retry && <p className="chat-help">A confirmação falhou. O botão repete a mesma mensagem sem duplicá-la nesta sessão.</p>}
    </form>
  </section>;
}
