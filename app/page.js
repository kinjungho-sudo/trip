'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

const EMOJIS = ['🏖️','🏔️','🏕️','🌏','✈️','🚢','🎿','🌴','🗺️','🎪'];

export default function Home() {
  const router = useRouter();
  const [trips, setTrips] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const ids = JSON.parse(localStorage.getItem('my_trips') || '[]');
    if (!ids.length) return;
    supabase
      .from('projects')
      .select('id, title, trip_date, created_at')
      .in('id', ids)
      .order('created_at', { ascending: false })
      .then(({ data }) => { if (data) setTrips(data); });
  }, []);

  async function createTrip() {
    if (!title.trim()) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('projects')
      .insert({ title: title.trim(), trip_date: date || null })
      .select()
      .single();
    if (error || !data) { setLoading(false); alert('생성 실패: ' + (error?.message || '')); return; }

    const ids = JSON.parse(localStorage.getItem('my_trips') || '[]');
    localStorage.setItem('my_trips', JSON.stringify([data.id, ...ids]));
    localStorage.setItem(`token_${data.id}`, data.edit_token);

    router.push(`/trip/${data.id}`);
  }

  return (
    <div className="home-wrap">
      <div className="home-hdr">
        <div className="home-hdr-inner">
          <h1>🗺️ TripMate</h1>
          <p>여행 준비물을 친구들과 함께 관리하세요</p>
        </div>
      </div>

      <div className="home-body">
        <button className="new-trip-btn" onClick={() => setShowModal(true)}>
          <span style={{fontSize:20,lineHeight:1}}>+</span>
          새 여행 만들기
        </button>

        <div className="section-title">내 여행</div>

        {trips.length === 0 ? (
          <div className="trip-empty">
            <div className="ei">✈️</div>
            <p>아직 여행이 없어요.<br />새 여행을 만들어보세요!</p>
          </div>
        ) : (
          trips.map((t, i) => (
            <div key={t.id} className="trip-card" onClick={() => router.push(`/trip/${t.id}`)}>
              <div className="trip-card-icon">{EMOJIS[i % EMOJIS.length]}</div>
              <div className="trip-card-body">
                <div className="trip-card-title">{t.title}</div>
                <div className="trip-card-meta">{t.trip_date || '날짜 미정'}</div>
              </div>
              <div className="trip-card-arrow">›</div>
            </div>
          ))
        )}
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <div className="modal-handle" />
            <div className="modal-title">새 여행 만들기</div>
            <div className="modal-field">
              <label className="modal-label">여행 이름 *</label>
              <input
                className="modal-input"
                placeholder="예: 제주도 여름 여행"
                value={title}
                onChange={e => setTitle(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && createTrip()}
                autoFocus
              />
            </div>
            <div className="modal-field">
              <label className="modal-label">여행 날짜 (선택)</label>
              <input
                className="modal-input"
                placeholder="예: 2025.08.10~13"
                value={date}
                onChange={e => setDate(e.target.value)}
              />
            </div>
            <div className="modal-actions">
              <button className="modal-cancel" onClick={() => setShowModal(false)}>취소</button>
              <button className="modal-confirm" onClick={createTrip} disabled={!title.trim() || loading}>
                {loading ? '생성 중...' : '만들기'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
