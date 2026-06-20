'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

export default function Home() {
  const router = useRouter();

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
        if (!data) return;
        localStorage.setItem('trip_id', data.id);
        localStorage.setItem(`token_${data.id}`, data.edit_token);
        router.replace(`/trip/${data.id}`);
      });
  }, [router]);

  return null;
}
