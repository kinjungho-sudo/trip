'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';

const PURCHASE_LABELS = { mart: '🛒 마트', online: '📦 주문', home: '🏠 개인 준비' };
const PURCHASE_COLORS = { mart: '#10b981', online: '#3b82f6', home: '#8b5cf6' };
const PERSON_COLORS = ['#4299e1','#48bb78','#ed8936','#e53e3e','#9f7aea','#38b2ac','#f6ad55','#fc8181'];

export default function TripPage() {
  const router = useRouter();
  const { id } = useParams();
  const searchParams = useSearchParams();

  const [project, setProject] = useState(null);
  const [people, setPeople] = useState([]);
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [tab, setTab] = useState('list');
  const [filterPerson, setFilterPerson] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [copied, setCopied] = useState('');
  const [openAccordions, setOpenAccordions] = useState({});
  const [loading, setLoading] = useState(true);
  const debounceRefs = useRef({});

  useEffect(() => {
    if (!id) return;
    supabase.from('projects').select('*').eq('id', id).single()
      .then(({ data, error }) => {
        if (error || !data) { router.push('/'); return; }
        setProject(data);
        const tokenParam = searchParams.get('token');
        const tokenLocal = localStorage.getItem(`token_${id}`);
        if (tokenParam === data.edit_token || tokenLocal === data.edit_token) {
          setCanEdit(true);
          if (tokenLocal !== data.edit_token)
            localStorage.setItem(`token_${id}`, data.edit_token);
        }
      });
  }, [id, searchParams, router]);

  const loadAll = useCallback(async () => {
    if (!id) return;
    const [{ data: p }, { data: c }, { data: it }] = await Promise.all([
      supabase.from('people').select('*').eq('project_id', id).order('created_at'),
      supabase.from('categories').select('*').eq('project_id', id).order('sort_order'),
      supabase.from('items').select('*').eq('project_id', id).order('sort_order'),
    ]);
    if (p) setPeople(p);
    if (c) setCategories(c);
    if (it) setItems(it);
    setLoading(false);
  }, [id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    if (!id) return;
    const channel = supabase.channel(`project-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `project_id=eq.${id}` }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'people', filter: `project_id=eq.${id}` }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: `project_id=eq.${id}` }, () => loadAll())
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [id, loadAll]);

  function personById(pid) { return people.find(p => p.id === pid); }
  function catById(cid) { return categories.find(c => c.id === cid); }

  const filteredItems = items.filter(it =>
    (!filterPerson || it.person_id === filterPerson) &&
    (!filterCat || it.category_id === filterCat)
  );

  const total = items.length;
  const done = items.filter(i => i.is_done).length;
  const pct = total ? Math.round(done / total * 100) : 0;

  async function addItem() {
    if (!canEdit) return;
    const { data } = await supabase.from('items').insert({
      project_id: id, name: '새 항목', purchase_type: 'mart', is_done: false, sort_order: items.length,
    }).select().single();
    if (data) setItems(prev => [...prev, data]);
  }

  function updateItemLocal(itemId, field, value) {
    setItems(prev => prev.map(it => it.id === itemId ? { ...it, [field]: value } : it));
  }

  function debounceUpdate(itemId, field, value) {
    updateItemLocal(itemId, field, value);
    const key = `${itemId}_${field}`;
    clearTimeout(debounceRefs.current[key]);
    debounceRefs.current[key] = setTimeout(() => {
      supabase.from('items').update({ [field]: value }).eq('id', itemId);
    }, 500);
  }

  async function toggleDone(itemId, current) {
    if (!canEdit) return;
    updateItemLocal(itemId, 'is_done', !current);
    await supabase.from('items').update({ is_done: !current }).eq('id', itemId);
  }

  async function deleteItem(itemId) {
    if (!canEdit) return;
    setItems(prev => prev.filter(it => it.id !== itemId));
    await supabase.from('items').delete().eq('id', itemId);
  }

  async function addPerson(name) {
    if (!name.trim()) return;
    const color = PERSON_COLORS[people.length % PERSON_COLORS.length];
    const { data } = await supabase.from('people').insert({ project_id: id, name: name.trim(), color }).select().single();
    if (data) setPeople(prev => [...prev, data]);
  }

  async function deletePerson(pid) {
    await supabase.from('people').delete().eq('id', pid);
    setPeople(prev => prev.filter(p => p.id !== pid));
    setItems(prev => prev.map(it => it.person_id === pid ? { ...it, person_id: null } : it));
  }

  async function addCategory(name) {
    if (!name.trim()) return;
    const { data } = await supabase.from('categories').insert({
      project_id: id, name: name.trim(), sort_order: categories.length
    }).select().single();
    if (data) setCategories(prev => [...prev, data]);
  }

  async function deleteCategory(cid) {
    await supabase.from('categories').delete().eq('id', cid);
    setCategories(prev => prev.filter(c => c.id !== cid));
    setItems(prev => prev.map(it => it.category_id === cid ? { ...it, category_id: null } : it));
  }

  const viewUrl = typeof window !== 'undefined' ? `${window.location.origin}/trip/${id}` : '';
  const editUrl = project ? `${viewUrl}?token=${project.edit_token}` : '';

  function copyUrl(url, key) {
    navigator.clipboard.writeText(url);
    setCopied(key);
    setTimeout(() => setCopied(''), 2000);
  }

  async function toggleAllCart(type, targetDone) {
    if (!canEdit) return;
    setItems(prev => prev.map(it => it.purchase_type === type ? { ...it, is_done: targetDone } : it));
    await supabase.from('items').update({ is_done: targetDone }).eq('project_id', id).eq('purchase_type', type);
  }

  if (loading) return (
    <div className="loading">
      <span className="loading-icon">✈️</span>
      <span>불러오는 중...</span>
    </div>
  );
  if (!project) return null;

  const TABS = [
    ['list',     '📋', '목록'],
    ['cart',     '🛒', '장바구니'],
    ['personal', '🎒', '개인'],
    ['by',       '👥', '담당자'],
    ['settings', '⚙️', '설정'],
  ];

  return (
    <div>
      {/* ── 헤더 ── */}
      <div className="hdr">
        {!canEdit && <div className="view-only-banner">👁 보기 전용 — 편집 링크가 있어야 수정할 수 있습니다</div>}
        <div className="hdr-inner">
          <div className="hdr-top">
            <h1>🗺️ TripMate</h1>
            <button className="share-btn" onClick={() => setShowShare(true)}>🔗 공유</button>
          </div>
          <div className="hdr-meta">
            {project.trip_date ? `📅 ${project.trip_date} · ` : ''}
            총 {total}개 · 완료 {done}개 ({pct}%)
          </div>
          <div className="hdr-prog">
            <div className="hdr-prog-bar" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      {/* ── 탭 (데스크톱) ── */}
      <div className="tabs">
        {TABS.map(([key, icon, label]) => (
          <div key={key} className={`tab${tab === key ? ' on' : ''}`} onClick={() => setTab(key)}>
            {icon} {label}
          </div>
        ))}
      </div>

      {/* ── 패널 영역 ── */}
      <div className="panel-wrap">

        {/* ── 전체목록 ── */}
        {tab === 'list' && (
          <div className="panel on">
            <div className="sum">
              <div className="card"><div className="v">{total}</div><div className="l">전체</div></div>
              <div className="card"><div className="v">{done}</div><div className="l">완료</div></div>
              <div className="card"><div className="v">{total - done}</div><div className="l">미완료</div></div>
              <div className="card"><div className="v">{pct}%</div><div className="l">진행률</div></div>
            </div>
            <div className="ctl">
              {canEdit && <button className="addbtn add-item-btn" onClick={addItem}>+ 항목 추가</button>}
              <select className="fsel" value={filterPerson} onChange={e => setFilterPerson(e.target.value)}>
                <option value="">전체 담당자</option>
                {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select className="fsel" value={filterCat} onChange={e => setFilterCat(e.target.value)}>
                <option value="">전체 카테고리</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            {/* 모바일 카드 리스트 */}
            <div className="item-cards">
              {filteredItems.length === 0 && (
                <div className="emp"><div className="ei">📋</div><p>항목이 없어요</p></div>
              )}
              {filteredItems.map(it => {
                const person = personById(it.person_id);
                const ptColor = PURCHASE_COLORS[it.purchase_type] || '#94a3b8';
                return (
                  <div key={it.id} className={`item-card${it.is_done ? ' done' : ''}`}
                    style={{ borderLeftColor: ptColor }}>
                    <input type="checkbox" className="item-card-cb"
                      checked={!!it.is_done} onChange={() => toggleDone(it.id, it.is_done)}
                      disabled={!canEdit} />
                    <div className="item-card-body">
                      <input className="item-name" value={it.name} disabled={!canEdit}
                        onChange={e => debounceUpdate(it.id, 'name', e.target.value)} />
                      <div className="item-tags">
                        <select className="item-tag-sel" value={it.person_id || ''} disabled={!canEdit}
                          onChange={e => debounceUpdate(it.id, 'person_id', e.target.value || null)}
                          style={person ? { background: person.color + '22', color: person.color, borderColor: person.color + '55' } : {}}>
                          <option value="">담당자</option>
                          {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <select className="item-tag-sel" value={it.purchase_type || 'mart'} disabled={!canEdit}
                          onChange={e => debounceUpdate(it.id, 'purchase_type', e.target.value)}>
                          <option value="mart">🛒 마트</option>
                          <option value="online">📦 주문</option>
                          <option value="home">🏠 개인 준비</option>
                        </select>
                        {categories.length > 0 && (
                          <select className="item-tag-sel" value={it.category_id || ''} disabled={!canEdit}
                            onChange={e => debounceUpdate(it.id, 'category_id', e.target.value || null)}>
                            <option value="">카테고리</option>
                            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        )}
                        <input className="item-qty-in" value={it.quantity || ''} disabled={!canEdit}
                          onChange={e => debounceUpdate(it.id, 'quantity', e.target.value)}
                          placeholder="수량" />
                      </div>
                    </div>
                    {canEdit && <button className="item-del" onClick={() => deleteItem(it.id)}>✕</button>}
                  </div>
                );
              })}
            </div>

            {/* 데스크톱 테이블 */}
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th className="col-check">✓</th>
                    <th className="col-name">항목명</th>
                    <th className="col-qty">수량</th>
                    <th className="col-person">담당자</th>
                    <th className="col-purchase">구매처</th>
                    <th className="col-cat">카테고리</th>
                    {canEdit && <th className="col-del"></th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.length === 0 && (
                    <tr><td colSpan={canEdit ? 7 : 6} className="emp"><div className="ei">📋</div><p>항목이 없어요</p></td></tr>
                  )}
                  {filteredItems.map(it => {
                    const person = personById(it.person_id);
                    return (
                      <tr key={it.id} className={it.is_done ? 'dn' : ''}
                        style={{ borderLeftColor: PURCHASE_COLORS[it.purchase_type] || 'transparent' }}>
                        <td><input type="checkbox" checked={!!it.is_done} onChange={() => toggleDone(it.id, it.is_done)} disabled={!canEdit} /></td>
                        <td><input className="ni" value={it.name} disabled={!canEdit}
                          onChange={e => debounceUpdate(it.id, 'name', e.target.value)} /></td>
                        <td><input className="nu" value={it.quantity || ''} disabled={!canEdit}
                          onChange={e => debounceUpdate(it.id, 'quantity', e.target.value)} placeholder="수량" /></td>
                        <td>
                          <select className="ns" value={it.person_id || ''} disabled={!canEdit}
                            onChange={e => debounceUpdate(it.id, 'person_id', e.target.value || null)}
                            style={person ? { background: person.color + '22', color: person.color, fontWeight: 700 } : {}}>
                            <option value="">-</option>
                            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                        </td>
                        <td>
                          <select className="ns" value={it.purchase_type || 'mart'} disabled={!canEdit}
                            onChange={e => debounceUpdate(it.id, 'purchase_type', e.target.value)}>
                            <option value="mart">🛒 마트</option>
                            <option value="online">📦 인터넷</option>
                            <option value="home">🏠 집에서</option>
                          </select>
                        </td>
                        <td>
                          <select className="ns" value={it.category_id || ''} disabled={!canEdit}
                            onChange={e => debounceUpdate(it.id, 'category_id', e.target.value || null)}>
                            <option value="">-</option>
                            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        </td>
                        {canEdit && <td><button className="delbtn" onClick={() => deleteItem(it.id)}>✕</button></td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── 장바구니 ── */}
        {tab === 'cart' && (
          <div className="panel on">
            <div className="cart-sum">
              {['mart', 'online', 'home'].map(type => (
                <div key={type} className={`cart-card c-${type}`}>
                  <div className="v">
                    {items.filter(i => i.purchase_type === type && i.is_done).length}
                    <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--t3)' }}>
                      /{items.filter(i => i.purchase_type === type).length}
                    </span>
                  </div>
                  <div className="l">{PURCHASE_LABELS[type]}</div>
                </div>
              ))}
            </div>
            {['mart', 'online', 'home'].map(type => {
              const group = items.filter(i => i.purchase_type === type);
              if (!group.length) return null;
              const allDone = group.every(i => i.is_done);
              return (
                <div key={type} className="cart-sec">
                  <div className={`cart-hd h-${type}`}>
                    <span className="cart-sec-name">{PURCHASE_LABELS[type]}</span>
                    <span className="cart-sec-cnt">{group.filter(i => i.is_done).length}/{group.length}</span>
                    {canEdit && (
                      <button className={`all-btn${allDone ? ' done-all' : ''}`} onClick={() => toggleAllCart(type, !allDone)}>
                        {allDone ? '✓ 완료' : '전체완료'}
                      </button>
                    )}
                  </div>
                  <div className="cart-body">
                    {group.map(it => {
                      const person = personById(it.person_id);
                      return (
                        <div key={it.id} className={`cart-row${it.is_done ? ' done-row' : ''}`}
                          onClick={() => toggleDone(it.id, it.is_done)}>
                          <input type="checkbox" className="cart-cb" checked={!!it.is_done} onChange={() => {}} />
                          <span className="cname">{it.name}</span>
                          {it.quantity && <span className="cqty">{it.quantity}</span>}
                          {person && (
                            <span className="per-tag" style={{ background: person.color + '22', color: person.color }}>
                              {person.name}
                            </span>
                          )}
                          {it.is_done && <span className="done-badge">완료</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── 개인지참 ── */}
        {tab === 'personal' && (
          <div className="panel on" style={{ padding: '14px' }}>
            {people.length === 0 && (
              <div className="emp"><div className="ei">👥</div><p>설정 탭에서 참여자를 추가하세요</p></div>
            )}
            {people.map(person => {
              const myItems = items.filter(i => i.person_id === person.id);
              const myDone = myItems.filter(i => i.is_done).length;
              const myPct = myItems.length ? Math.round(myDone / myItems.length * 100) : 0;
              return (
                <div key={person.id}>
                  <div className="person-hdr">
                    <div className="av" style={{ background: person.color }}>{person.name[0]}</div>
                    <div className="person-info">
                      <div className="person-name">{person.name}</div>
                      <div className="person-prog-wrap">
                        <div className="person-prog">
                          <div className="person-prog-bar" style={{ width: `${myPct}%`, background: person.color }} />
                        </div>
                        <span className="person-cnt">{myDone}/{myItems.length}</span>
                      </div>
                    </div>
                  </div>
                  <div className="pgrid">
                    {myItems.length === 0 && (
                      <div style={{ color: 'var(--t3)', fontSize: 13, padding: '4px 0 12px' }}>담당 항목 없음</div>
                    )}
                    {myItems.map(it => (
                      <div key={it.id} className={`pg-item${it.is_done ? ' dn' : ''}`}
                        onClick={() => toggleDone(it.id, it.is_done)}>
                        <div className="av" style={{ background: person.color, width: 28, height: 28, fontSize: 11, flexShrink: 0 }}>
                          {it.is_done ? '✓' : person.name[0]}
                        </div>
                        <div>
                          <div className="pg-name">{it.name}</div>
                          <div className="pg-sub">{PURCHASE_LABELS[it.purchase_type || 'mart']}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── 담당자별 ── */}
        {tab === 'by' && (
          <div className="panel on">
            <div className="sec">
              {people.length === 0 && (
                <div className="emp"><div className="ei">👥</div><p>설정 탭에서 참여자를 추가하세요</p></div>
              )}
              {people.map(person => {
                const myItems = items.filter(i => i.person_id === person.id);
                const myDone = myItems.filter(i => i.is_done).length;
                const open = !!openAccordions[person.id];
                return (
                  <div key={person.id} className="ac-card">
                    <div className="ac-hd" onClick={() => setOpenAccordions(prev => ({ ...prev, [person.id]: !open }))}>
                      <div className="av" style={{ background: person.color }}>{person.name[0]}</div>
                      <div className="acn">{person.name}</div>
                      <div className="ac-cnt">{myDone}/{myItems.length}</div>
                      <span style={{ color: 'var(--t3)', fontSize: 13 }}>{open ? '▲' : '▼'}</span>
                    </div>
                    <div className={`ac-body${open ? ' op' : ''}`}>
                      {myItems.length === 0 && (
                        <div style={{ padding: '13px 16px', color: 'var(--t3)', fontSize: 13 }}>담당 항목 없음</div>
                      )}
                      {myItems.map(it => (
                        <div key={it.id} className="ac-row">
                          <input type="checkbox" checked={!!it.is_done}
                            onChange={() => toggleDone(it.id, it.is_done)} disabled={!canEdit} />
                          <span className="ac-name"
                            style={it.is_done ? { textDecoration: 'line-through', color: 'var(--t3)' } : {}}>
                            {it.name}
                          </span>
                          <span className="ac-qty">{it.quantity || ''}</span>
                          <span style={{ fontSize: 11, color: PURCHASE_COLORS[it.purchase_type || 'mart'], fontWeight: 700 }}>
                            {PURCHASE_LABELS[it.purchase_type || 'mart']}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}

              {/* 미배정 */}
              {(() => {
                const unassigned = items.filter(i => !i.person_id);
                if (!unassigned.length) return null;
                const open = !!openAccordions['__none__'];
                return (
                  <div className="ac-card">
                    <div className="ac-hd" onClick={() => setOpenAccordions(prev => ({ ...prev, __none__: !open }))}>
                      <div className="av" style={{ background: '#cbd5e0' }}>?</div>
                      <div className="acn">미배정</div>
                      <div className="ac-cnt">{unassigned.length}</div>
                      <span style={{ color: 'var(--t3)', fontSize: 13 }}>{open ? '▲' : '▼'}</span>
                    </div>
                    <div className={`ac-body${open ? ' op' : ''}`}>
                      {unassigned.map(it => (
                        <div key={it.id} className="ac-row">
                          <input type="checkbox" checked={!!it.is_done}
                            onChange={() => toggleDone(it.id, it.is_done)} disabled={!canEdit} />
                          <span className="ac-name"
                            style={it.is_done ? { textDecoration: 'line-through', color: 'var(--t3)' } : {}}>
                            {it.name}
                          </span>
                          <span className="ac-qty">{it.quantity || ''}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* ── 설정 ── */}
        {tab === 'settings' && (
          <div className="panel on" style={{ padding: '14px 14px 30px' }}>
            {!canEdit && (
              <div style={{ background: '#fff5f5', border: '1px solid #fecaca', borderRadius: 10, padding: '12px 14px', marginBottom: 16, color: 'var(--red)', fontSize: 13, fontWeight: 600 }}>
                ⚠️ 편집 권한이 없어 설정을 변경할 수 없습니다.
              </div>
            )}

            <div className="sec-title">👥 참여자</div>
            <div className="pp-grid">
              {people.map(p => (
                <div key={p.id} className="pp-card">
                  <div className="pp-av" style={{ background: p.color }}>{p.name[0]}</div>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</span>
                  {canEdit && <button className="pp-del" onClick={() => deletePerson(p.id)}>✕</button>}
                </div>
              ))}
            </div>
            {canEdit && (
              <form style={{ display: 'flex', gap: 8, marginTop: 10 }}
                onSubmit={e => { e.preventDefault(); const v = e.target.name.value; addPerson(v); e.target.reset(); }}>
                <input name="name" className="inp-s" placeholder="이름 입력 후 Enter" style={{ flex: 1 }} />
                <button type="submit" className="addbtn">추가</button>
              </form>
            )}

            <hr className="divider" />

            <div className="sec-title">🏷️ 카테고리</div>
            <div style={{ marginBottom: 10 }}>
              {categories.map(c => (
                <span key={c.id} className="cat-chip">
                  {c.name}
                  {canEdit && <button className="cat-xbtn" onClick={() => deleteCategory(c.id)}>✕</button>}
                </span>
              ))}
              {categories.length === 0 && <span style={{ color: 'var(--t3)', fontSize: 13 }}>카테고리 없음</span>}
            </div>
            {canEdit && (
              <form style={{ display: 'flex', gap: 8 }}
                onSubmit={e => { e.preventDefault(); const v = e.target.cat.value; addCategory(v); e.target.reset(); }}>
                <input name="cat" className="inp-s" placeholder="카테고리명 입력 후 Enter" style={{ flex: 1 }} />
                <button type="submit" className="addbtn">추가</button>
              </form>
            )}

            <hr className="divider" />

            <div className="sec-title">✏️ 여행 정보</div>
            <div style={{ background: 'var(--white)', borderRadius: 'var(--r)', padding: '16px', boxShadow: 'var(--sh)', border: '1px solid var(--bd)' }}>
              <div style={{ fontSize: 12, color: 'var(--t2)', marginBottom: 4, fontWeight: 600 }}>여행 이름</div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>{project.title}</div>
              {project.trip_date && (
                <>
                  <div style={{ fontSize: 12, color: 'var(--t2)', marginTop: 12, marginBottom: 4, fontWeight: 600 }}>날짜</div>
                  <div style={{ fontSize: 14 }}>{project.trip_date}</div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── 바텀 네비 (모바일) ── */}
      <nav className="bottom-nav">
        {TABS.map(([key, icon, label]) => (
          <button key={key} className={`bn-item${tab === key ? ' on' : ''}`} onClick={() => setTab(key)}>
            <span className="bn-icon">{icon}</span>
            <span className="bn-label">{label}</span>
          </button>
        ))}
      </nav>

      {/* ── FAB (모바일, 목록 탭) ── */}
      {tab === 'list' && canEdit && (
        <button className="fab" onClick={addItem} aria-label="항목 추가">+</button>
      )}

      {/* ── 공유 모달 ── */}
      {showShare && (
        <div className="share-modal" onClick={() => setShowShare(false)}>
          <div className="share-box" onClick={e => e.stopPropagation()}>
            <div className="share-handle" />
            <div className="modal-title">🔗 공유하기</div>

            <div style={{ marginBottom: 16 }}>
              <span className="readonly-badge">👁 보기 전용</span>
              <div className="share-row">
                <input className="share-url" readOnly value={viewUrl} />
                <button className="copy-btn" onClick={() => copyUrl(viewUrl, 'view')}>
                  {copied === 'view' ? '✓ 복사됨' : '복사'}
                </button>
              </div>
              <div className="share-desc">이 링크를 받은 사람은 내용을 볼 수만 있어요.</div>
            </div>

            {canEdit && (
              <div>
                <span className="edit-badge">✏️ 편집 가능</span>
                <div className="share-row">
                  <input className="share-url" readOnly value={editUrl} />
                  <button className="copy-btn" onClick={() => copyUrl(editUrl, 'edit')}>
                    {copied === 'edit' ? '✓ 복사됨' : '복사'}
                  </button>
                </div>
                <div className="share-desc">⚠️ 이 링크를 받은 사람은 항목을 추가·수정·삭제할 수 있어요. 신뢰하는 사람에게만 공유하세요.</div>
              </div>
            )}

            <button className="modal-cancel" style={{ width: '100%', marginTop: 8 }} onClick={() => setShowShare(false)}>닫기</button>
          </div>
        </div>
      )}
    </div>
  );
}
