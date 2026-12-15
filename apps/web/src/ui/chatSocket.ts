import { io, type Socket } from 'socket.io-client';
import { API } from '../api';

/**
 * In-app chat realtime (feature.messaging). One shared socket per tab, opened only when chat is
 * on and someone signed in is on a chat screen. The session cookie signs it in. If the socket is
 * down, the screens still refresh on a timer and on focus, so no message is lost.
 */
let socket: Socket | null = null;
let users = 0;

export function subscribeChat(onEvent: (event: 'message' | 'changed', conversationId: string) => void): () => void {
  if (!socket) {
    const url = new URL(API, window.location.origin);
    socket = io(url.origin, { path: `${url.pathname.replace(/\/$/, '')}/realtime`, withCredentials: true, transports: ['websocket', 'polling'], reconnectionDelayMax: 30_000 });
  }
  users += 1;
  const onMessage = (payload: { conversationId: string }) => onEvent('message', payload.conversationId);
  const onChanged = (payload: { conversationId: string }) => onEvent('changed', payload.conversationId);
  socket.on('chat:message', onMessage);
  socket.on('chat:changed', onChanged);
  return () => {
    socket?.off('chat:message', onMessage);
    socket?.off('chat:changed', onChanged);
    users -= 1;
    if (users <= 0 && socket) {
      socket.close();
      socket = null;
      users = 0;
    }
  };
}
