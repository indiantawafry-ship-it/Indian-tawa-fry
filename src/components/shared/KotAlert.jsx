'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useSocket } from '../../context/SocketContext';

// Admin / manager: a banner when KOTs have not printed for over a minute
// (kitchen printer off / out of paper, or the manager PC is off).
export default function KotAlert() {
  const socket = useSocket();
  const [st, setSt] = useState(null);

  const check = async () => {
    try {
      const res = await axios.get('/api/kitchen-printer');
      setSt(res.data);
    } catch {
      setSt(null); // not set up yet (or no access): no banner
    }
  };

  useEffect(() => {
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!socket) return;
    socket.on('kot-updated', check);
    return () => socket.off('kot-updated', check);
  }, [socket]);

  if (!st?.keySet || st.mode === 'tablet' || !st.waiting || !st.oldestWaitingAt) return null;
  const waitingSecs = (new Date(st.now) - new Date(st.oldestWaitingAt)) / 1000;
  if (waitingSecs < 60) return null;
  const agentDown = !st.agentSeenAt || (new Date(st.now) - new Date(st.agentSeenAt)) / 1000 > 60;
  const mins = Math.max(1, Math.round(waitingSecs / 60));

  return (
    <div role="alert" style={{
      background: '#FFF5F5', borderBottom: '2px solid #FC8181', color: '#9B2C2C',
      padding: '10px 20px', fontSize: 14, fontWeight: 600, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center',
    }}>
      <span>⚠ {st.waiting} KOT{st.waiting > 1 ? 's' : ''} not printed for {mins} min.</span>
      <span style={{ fontWeight: 500 }}>
        {agentDown
          ? 'The print program on the manager PC is not running. Switch the PC on.'
          : `Check the kitchen printer (power, paper, cable).${st.lastError ? ` ${st.lastError}` : ''}`}
        {' '}They print automatically once fixed.
      </span>
    </div>
  );
}
