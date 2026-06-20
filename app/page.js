'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

export default function Home() {
  const router = useRouter();
  const [error, setError] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem('trip_id');
    if (saved) {
      router.replace(`/trip/${saved}`);
      return;
    }
    supabase
      .from('projects')
      .insert({ title: 'My Trip' })
      .select()
      .single()
      .then(({ data }) => {
        if (!data) { setError(true); return; }
        localStorage.setItem('trip_id', data.id);
        localStorage.setItem(`token_${data.id}`, data.edit_token);
        localStorage.setItem(`proj_${data.id}`, JSON.stringify(data));
        router.replace(`/trip/${data.id}`);
      })
      .catch(() => setError(true));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(145deg,#0f1d4e 0%,#1e3a8a 45%,#4F6EF7 100%)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      color: '#fff', flexDirection: 'column', gap: 16,
    }}>
      <div style={{ fontSize: 48 }}>🗺️</div>
      <div style={{ fontSize: 20, fontWeight: 800 }}>TripMate</div>
      {error
        ? <div style={{ fontSize: 14, opacity: 0.8 }}>연결 실패 — 새로고침 해주세요</div>
        : <div style={{ fontSize: 14, opacity: 0.7 }}>불러오는 중...</div>
      }
    </div>
  );
}
