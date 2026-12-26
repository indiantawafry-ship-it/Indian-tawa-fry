'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { createRealtimeSocket } from '@/lib/realtime-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext();


// Short two-tone chime so staff notice an alert even when not looking at the screen.
export function playChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1175].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.35);
      if (i === 1) osc.onended = () => ctx.close(); // the kitchen screen rings all day
    });
  } catch {
    // Audio not available (e.g. browser blocked autoplay) — the toast still shows.
  }
}

export function SocketProvider({ children, role }) {
  const [socket, setSocket] = useState(null);
  const { user } = useAuth();

  useEffect(() => {
    // The server decides which Realtime topics this login may join (see lib/realtime-client.js).
    const s = createRealtimeSocket();
    setSocket(s);
    return () => s.disconnect();
  }, [user?.id]);

  return (
    <SocketContext.Provider value={socket}>
      {children}
    </SocketContext.Provider>
  );
}

export const useSocket = () => useContext(SocketContext);
