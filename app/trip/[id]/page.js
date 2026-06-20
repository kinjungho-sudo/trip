'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';

const PURCHASE_LABELS = { mart: '🛒 마트', online: '📦 인터넷', home: '🏠 집에서' };
const PURCHASE_COLORS = { mart: '#22c55e', online: '#3b82f6', home: '#a855f7' };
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
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [priceEnabled, setPriceEnabled] = useState(false);
  const debounceRefs = useRef({});

  // ── load project + check edit permission ──
  useEffect(() => {
    if (!id) return;
    supabase.from('projects').select('*').eq('id', id).single()
      .then(({ data, error }) => {
        if (error || !data) { router.push('/'); return; }
        setProject(data);
        setPriceEnabled(!!data.price_enabled);

        const tokenParam = searchParams.get('token');
        const tokenLocal = localStorage.getItem(`token_${id}`);
        if (tokenParam === data.edit_token || tokenLocal === data.edit_token) {
          setCanEdit(true);
          if (tokenLocal !== data.edit_token)
            localStorage.setItem(`token_${id}`, data.edit_token);
        }
      });
  }, [id, searchParams, router]);

  // ── load people / categories / items ──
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

  // ── realtime subscription ──
  useEffect(() => {
    if (!id) return;
    const channel = supabase.channel(`project-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `project_id=eq.${id}` },
        () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'people', filter: `project_id=eq.${id}` },
        () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: `project_id=eq.${id}` },
        () => loadAll())
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [id, loadAll]);

  // ── helpers ──
  function personById(pid) { return people.find(p => p.id === pid); }
  function catById(cid) { return categories.find(c => c.id === cid); }

  const filteredItems = items.filter(it =>
    (!filterPerson || it.person_id === filterPerson) &&
    (!filterCat || it.category_id === filterCat)
  );

  // stats
  const total = items.length;
  const done = items.filter(i => i.is_done).length;
  const pct = total ? Math.round(done / total * 100) : 0;

  // ── item actions ──
  async function addItem() {
    if (!canEdit) return;
    const { data } = await supabase.from('items').insert({
      project_id: id,
      name: '새 항목',
      purchase_type: 'mart',
      is_done: false,
      sort_order: items.length,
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

  // ── people actions ──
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

  // ── category actions ──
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

  // ── share ──
  const viewUrl = typeof window !== 'undefined' ? `${window.location.origin}/trip/${id}` : '';
  const editUrl = project ? `${viewUrl}?token=${project.edit_token}` : '';

  function copyUrl(url, key) {
    navigator.clipboard.writeText(url);
    setCopied(key);
    setTimeout(() => setCopied(''), 2000);
  }

  // ── data reset ──
  async function resetAllData() {
    if (!canEdit) return;
    await Promise.all([
      supabase.from('items').delete().eq('project_id', id),
      supabase.from('categories').delete().eq('project_id', id),
      supabase.from('people').delete().eq('project_id', id),
    ]);
    setItems([]);
    setCategories([]);
    setPeople([]);
    setShowResetConfirm(false);
  }

  async function togglePriceEnabled() {
    if (!canEdit) return;
    const next = !priceEnabled;
    setPriceEnabled(next);
    await supabase.from('projects').update({ price_enabled: next }).eq('id', id);
  }

  // ── cart: toggle all in purchase group ──
  async function toggleAllCart(type, targetDone) {
    if (!canEdit) return;
    const group = items.filter(i => i.purchase_type === type && !i.is_done === !targetDone);
    setItems(prev => prev.map(it => it.purchase_type === type ? { ...it, is_done: targetDone } : it));
    await supabase.from('items').update({ is_done: targetDone }).eq('project_id', id).eq('purchase_type', type);
  }

  if (loading) return <div style={{ textAlign: 'center', padding: 60, color: '#a0aec0' }}>불러오는 중...</div>;
  if (!project) return null;

  return (
    <div>
      {/* header */}
      <div className="hdr">
        {!canEdit && <div className="view-only-banner">👁 보기 전용 모드 — 편집 링크가 있어야 수정할 수 있습니다</div>}
        <div className="hdr-top">
          <button className="hdr-back" onClick={() => router.push('/')}>← 홈</button>
          <h1>{project.title}</h1>
          <button className="share-btn" onClick={() => setShowShare(true)}>🔗 공유</button>
        </div>
        <p id="hs">
          {project.trip_date ? `📅 ${project.trip_date} · ` : ''}
          총 {total}개 · 완료 {done}개 ({pct}%)
        </p>
      </div>

      {/* tabs */}
      <div className="tabs">
        {[['list','📋 전체목록'],['cart','🛒 장바구니'],['personal','🎒 개인지참'],['by','👥 담당자별'],
        ...(priceEnabled ? [['price','💰 정산']] : []),
        ['settings','⚙️ 설정']].map(([key,label]) => (
          <div key={key} className={`tab${tab===key?' on':''}`} onClick={() => setTab(key)}>{label}</div>
        ))}
      </div>

      {/* ── 전체목록 ── */}
      {tab === 'list' && (
        <div className="panel on">
          <div className="sum">
            <div className="card"><div className="v">{total}</div><div className="l">전체</div></div>
            <div className="card"><div className="v">{done}</div><div className="l">완료</div></div>
            <div className="card"><div className="v">{total-done}</div><div className="l">미완료</div></div>
            <div className="card"><div className="v">{pct}%</div><div className="l">진행률</div></div>
          </div>
          <div className="ctl">
            {canEdit && <button className="addbtn" onClick={addItem}>+ 항목 추가</button>}
            <select className="fsel" value={filterPerson} onChange={e => setFilterPerson(e.target.value)}>
              <option value="">전체 담당자</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select className="fsel" value={filterCat} onChange={e => setFilterCat(e.target.value)}>
              <option value="">전체 카테고리</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th style={{width:32}}>✓</th>
                  <th>항목명</th>
                  <th style={{width:60}}>수량</th>
                  <th style={{width:90}}>담당자</th>
                  <th style={{width:100}}>구매처</th>
                  <th style={{width:80}}>카테고리</th>
                  {priceEnabled && <th style={{width:80}}>단가(₩)</th>}
                  {canEdit && <th style={{width:32}}></th>}
                </tr>
              </thead>
              <tbody>
                {filteredItems.length === 0 && (
                  <tr><td colSpan={canEdit ? (priceEnabled ? 8 : 7) : (priceEnabled ? 7 : 6)} className="emp"><div className="ei">📋</div><div>항목이 없어요</div></td></tr>
                )}
                {filteredItems.map(it => {
                  const person = personById(it.person_id);
                  const cat = catById(it.category_id);
                  return (
                    <tr key={it.id} className={it.is_done ? 'dn' : ''} style={cat ? { borderLeftColor: '#4299e1' } : {}}>
                      <td><input type="checkbox" checked={!!it.is_done} onChange={() => toggleDone(it.id, it.is_done)} disabled={!canEdit} /></td>
                      <td><input className="ni" value={it.name} disabled={!canEdit}
                        onChange={e => debounceUpdate(it.id, 'name', e.target.value)} /></td>
                      <td><input className="nu" value={it.quantity||''} disabled={!canEdit}
                        onChange={e => debounceUpdate(it.id, 'quantity', e.target.value)} placeholder="수량" /></td>
                      <td>
                        <select className="ns" value={it.person_id||''} disabled={!canEdit}
                          onChange={e => debounceUpdate(it.id, 'person_id', e.target.value || null)}
                          style={person ? { background: person.color + '22', color: person.color, fontWeight: 700 } : {}}>
                          <option value="">-</option>
                          {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      </td>
                      <td>
                        <select className="ns" value={it.purchase_type||'mart'} disabled={!canEdit}
                          onChange={e => debounceUpdate(it.id, 'purchase_type', e.target.value)}>
                          <option value="mart">🛒 마트</option>
                          <option value="online">📦 인터넷</option>
                          <option value="home">🏠 집에서</option>
                        </select>
                      </td>
                      <td>
                        <select className="ns" value={it.category_id||''} disabled={!canEdit}
                          onChange={e => debounceUpdate(it.id, 'category_id', e.target.value || null)}>
                          <option value="">-</option>
                          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </td>
                      {priceEnabled && (
                        <td><input className="nu" value={it.unit_price ?? ''} disabled={!canEdit} type="number"
                          onChange={e => debounceUpdate(it.id, 'unit_price', e.target.value === '' ? null : parseFloat(e.target.value))}
                          placeholder="단가" style={{ textAlign: 'right' }} /></td>
                      )}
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
            {['mart','online','home'].map(type => (
              <div key={type} className={`cart-card c-${type}`}>
                <div className="v">{items.filter(i => i.purchase_type === type).length}</div>
                <div className="l">{PURCHASE_LABELS[type]}</div>
              </div>
            ))}
          </div>
          {['mart','online','home'].map(type => {
            const group = items.filter(i => i.purchase_type === type);
            if (!group.length) return null;
            const allDone = group.every(i => i.is_done);
            return (
              <div key={type} className="cart-sec">
                <div className={`cart-hd h-${type}`}>
                  <span className="cart-sec-name">{PURCHASE_LABELS[type]}</span>
                  <span className="cart-sec-cnt">{group.filter(i=>i.is_done).length}/{group.length}</span>
                  {canEdit && (
                    <button className={`all-btn${allDone?' done-all':''}`} onClick={() => toggleAllCart(type, !allDone)}>
                      {allDone ? '✓ 완료' : '전체완료'}
                    </button>
                  )}
                </div>
                <div className="cart-body">
                  {group.map(it => {
                    const person = personById(it.person_id);
                    return (
                      <div key={it.id} className={`cart-row${it.is_done?' done-row':''}`} onClick={() => toggleDone(it.id, it.is_done)}>
                        <span>{it.is_done ? '☑' : '☐'}</span>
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
        <div className="panel on" style={{ padding: '12px' }}>
          {people.length === 0 && (
            <div className="emp"><div className="ei">👥</div><div>설정 탭에서 참여자를 추가하세요</div></div>
          )}
          {people.map(person => {
            const myItems = items.filter(i => i.person_id === person.id);
            return (
              <div key={person.id} style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <div className="av" style={{ background: person.color }}>{person.name[0]}</div>
                  <span style={{ fontWeight: 700, fontSize: 15 }}>{person.name}</span>
                  <span className="ac-cnt">{myItems.filter(i=>i.is_done).length}/{myItems.length}</span>
                </div>
                <div className="pgrid">
                  {myItems.length === 0 && <div style={{ color: '#a0aec0', fontSize: 13 }}>담당 항목 없음</div>}
                  {myItems.map(it => (
                    <div key={it.id} className={`pg-item${it.is_done?' dn':''}`} onClick={() => toggleDone(it.id, it.is_done)}>
                      <div className="av" style={{ background: person.color, width: 28, height: 28, fontSize: 11 }}>
                        {it.is_done ? '✓' : person.name[0]}
                      </div>
                      <div>
                        <div className="pg-name">{it.name}</div>
                        <div className="pg-sub">{PURCHASE_LABELS[it.purchase_type||'mart']}</div>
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
              <div className="emp"><div className="ei">👥</div><div>설정 탭에서 참여자를 추가하세요</div></div>
            )}
            {people.map(person => {
              const myItems = items.filter(i => i.person_id === person.id);
              const open = !!openAccordions[person.id];
              return (
                <div key={person.id} className="ac-card">
                  <div className="ac-hd" onClick={() => setOpenAccordions(prev => ({ ...prev, [person.id]: !open }))}>
                    <div className="av" style={{ background: person.color }}>{person.name[0]}</div>
                    <div className="acn">{person.name}</div>
                    <div className="ac-cnt">{myItems.filter(i=>i.is_done).length}/{myItems.length}</div>
                    <span style={{ color: '#a0aec0' }}>{open ? '▲' : '▼'}</span>
                  </div>
                  <div className={`ac-body${open?' op':''}`}>
                    {myItems.length === 0 && <div style={{ padding: '12px 16px', color: '#a0aec0', fontSize: 13 }}>담당 항목 없음</div>}
                    {myItems.map(it => (
                      <div key={it.id} className="ac-row">
                        <input type="checkbox" checked={!!it.is_done} onChange={() => toggleDone(it.id, it.is_done)} disabled={!canEdit} />
                        <span className={`ac-name${it.is_done?' dn':''}`} style={it.is_done?{textDecoration:'line-through',color:'#a0aec0'}:{}}>{it.name}</span>
                        <span className="ac-qty">{it.quantity||''}</span>
                        <span style={{ fontSize: 11, color: PURCHASE_COLORS[it.purchase_type||'mart'] }}>
                          {PURCHASE_LABELS[it.purchase_type||'mart']}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            {/* unassigned */}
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
                    <span style={{ color: '#a0aec0' }}>{open ? '▲' : '▼'}</span>
                  </div>
                  <div className={`ac-body${open?' op':''}`}>
                    {unassigned.map(it => (
                      <div key={it.id} className="ac-row">
                        <input type="checkbox" checked={!!it.is_done} onChange={() => toggleDone(it.id, it.is_done)} disabled={!canEdit} />
                        <span className="ac-name">{it.name}</span>
                        <span className="ac-qty">{it.quantity||''}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── 정산 ── */}
      {tab === 'price' && (
        <div className="panel on" style={{ padding: '12px 12px 30px' }}>
          {(() => {
            function parseQty(qty) { const n = parseFloat(qty); return isNaN(n) ? 1 : n; }
            const priced = items.filter(i => i.unit_price != null);
            const unpriced = items.filter(i => i.unit_price == null);
            const grandTotal = priced.reduce((sum, i) => sum + i.unit_price * parseQty(i.quantity), 0);
            const nBang = people.length ? Math.round(grandTotal / people.length) : 0;
            return (
              <>
                <div className="price-summary">
                  <div className="price-card">
                    <div className="price-label">총 금액</div>
                    <div className="price-value">₩{grandTotal.toLocaleString()}</div>
                  </div>
                  <div className="price-card">
                    <div className="price-label">1인당 ({people.length}명 N빵)</div>
                    <div className="price-value">₩{nBang.toLocaleString()}</div>
                  </div>
                </div>
                {people.map(person => {
                  const myItems = items.filter(i => i.person_id === person.id && i.unit_price != null);
                  if (!myItems.length) return null;
                  const total = myItems.reduce((sum, i) => sum + i.unit_price * parseQty(i.quantity), 0);
                  return (
                    <div key={person.id} className="price-person-sec">
                      <div className="price-person-hd">
                        <div className="av" style={{ background: person.color }}>{person.name[0]}</div>
                        <span style={{ flex: 1, fontWeight: 700 }}>{person.name}</span>
                        <span className="price-subtotal">₩{total.toLocaleString()}</span>
                      </div>
                      {myItems.map(it => (
                        <div key={it.id} className="price-item-row">
                          <span className="price-item-name">{it.name}</span>
                          <span className="price-item-qty">{it.quantity ? `×${it.quantity}` : ''}</span>
                          <span className="price-item-price">₩{(it.unit_price * parseQty(it.quantity)).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
                {(() => {
                  const unassigned = items.filter(i => !i.person_id && i.unit_price != null);
                  if (!unassigned.length) return null;
                  const total = unassigned.reduce((sum, i) => sum + i.unit_price * parseQty(i.quantity), 0);
                  return (
                    <div className="price-person-sec">
                      <div className="price-person-hd">
                        <div className="av" style={{ background: '#cbd5e0' }}>?</div>
                        <span style={{ flex: 1, fontWeight: 700 }}>미배정</span>
                        <span className="price-subtotal">₩{total.toLocaleString()}</span>
                      </div>
                      {unassigned.map(it => (
                        <div key={it.id} className="price-item-row">
                          <span className="price-item-name">{it.name}</span>
                          <span className="price-item-qty">{it.quantity ? `×${it.quantity}` : ''}</span>
                          <span className="price-item-price">₩{(it.unit_price * parseQty(it.quantity)).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
                {unpriced.length > 0 && (
                  <div className="price-note">💡 단가 미입력 항목 {unpriced.length}개는 계산에서 제외되었습니다. 전체목록 탭에서 단가를 입력하세요.</div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* ── 설정 ── */}
      {tab === 'settings' && (
        <div className="panel on" style={{ padding: '12px 12px 30px' }}>
          {!canEdit && <div style={{ color: '#e53e3e', fontSize: 13, marginBottom: 12 }}>⚠️ 편집 권한이 없어 설정을 변경할 수 없습니다.</div>}

          {/* 참여자 */}
          <div className="sec-title">👥 참여자</div>
          <div className="pp-grid">
            {people.map((p, i) => (
              <div key={p.id} className="pp-card">
                <div className="pp-av" style={{ background: p.color }}>{p.name[0]}</div>
                <span style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</span>
                {canEdit && <button className="pp-del" onClick={() => deletePerson(p.id)}>✕</button>}
              </div>
            ))}
          </div>
          {canEdit && (
            <form style={{ display: 'flex', gap: 6, marginTop: 10 }}
              onSubmit={e => { e.preventDefault(); const v = e.target.name.value; addPerson(v); e.target.reset(); }}>
              <input name="name" className="inp-s" placeholder="이름 입력 후 Enter" style={{ flex: 1 }} />
              <button type="submit" className="addbtn">추가</button>
            </form>
          )}

          <hr className="divider" />

          {/* 카테고리 */}
          <div className="sec-title">🏷️ 카테고리</div>
          <div style={{ marginBottom: 8 }}>
            {categories.map(c => (
              <span key={c.id} className="cat-chip" style={{ background: '#dbeafe', color: '#1e40af' }}>
                {c.name}
                {canEdit && <button className="cat-xbtn" onClick={() => deleteCategory(c.id)}>✕</button>}
              </span>
            ))}
            {categories.length === 0 && <span style={{ color: '#a0aec0', fontSize: 13 }}>카테고리 없음</span>}
          </div>
          {canEdit && (
            <form style={{ display: 'flex', gap: 6 }}
              onSubmit={e => { e.preventDefault(); const v = e.target.cat.value; addCategory(v); e.target.reset(); }}>
              <input name="cat" className="inp-s" placeholder="카테고리명 입력 후 Enter" style={{ flex: 1 }} />
              <button type="submit" className="addbtn">추가</button>
            </form>
          )}

          <hr className="divider" />

          {/* 여행 정보 */}
          <div className="sec-title">✏️ 여행 정보</div>
          <div style={{ background: '#fff', borderRadius: 10, padding: '14px 16px', boxShadow: '0 1px 4px rgba(0,0,0,.07)' }}>
            <div style={{ fontSize: 12, color: '#718096', marginBottom: 4 }}>여행 이름</div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{project.title}</div>
            {project.trip_date && (
              <>
                <div style={{ fontSize: 12, color: '#718096', marginTop: 10, marginBottom: 4 }}>날짜</div>
                <div style={{ fontSize: 14 }}>{project.trip_date}</div>
              </>
            )}
          </div>

          <hr className="divider" />

          {/* 가격 정산 기능 */}
          <div className="sec-title">💰 가격 정산</div>
          <div className="price-toggle-row">
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>가격 정산 기능</div>
              <div style={{ fontSize: 12, color: '#718096', marginTop: 2 }}>활성화하면 단가 입력 및 N빵 정산이 가능합니다</div>
            </div>
            <button className={`toggle-btn${priceEnabled ? ' on' : ''}`} onClick={togglePriceEnabled} disabled={!canEdit}>
              {priceEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {canEdit && (
            <>
              <hr className="divider" />
              <div className="sec-title">⚠️ 위험 구역</div>
              <div style={{ background: '#fff5f5', border: '1.5px solid #fed7d7', borderRadius: 10, padding: '14px 16px' }}>
                <div style={{ fontSize: 13, color: '#c53030', marginBottom: 10 }}>모든 항목, 참여자, 카테고리를 삭제합니다. 이 작업은 되돌릴 수 없습니다.</div>
                <button className="reset-btn" onClick={() => setShowResetConfirm(true)}>🗑️ 데이터 초기화</button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── 공유 모달 ── */}
      {showShare && (
        <div className="share-modal" onClick={() => setShowShare(false)}>
          <div className="share-box" onClick={e => e.stopPropagation()}>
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

      {/* ── 초기화 확인 모달 ── */}
      {showResetConfirm && (
        <div className="modal-overlay" onClick={() => setShowResetConfirm(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <div className="modal-title">⚠️ 데이터 초기화</div>
            <p style={{ fontSize: 14, color: '#4a5568', marginBottom: 6 }}>모든 항목, 참여자, 카테고리가 삭제됩니다.</p>
            <p style={{ fontSize: 13, color: '#e53e3e', fontWeight: 600 }}>이 작업은 되돌릴 수 없습니다.</p>
            <div className="modal-actions">
              <button className="modal-cancel" onClick={() => setShowResetConfirm(false)}>취소</button>
              <button className="modal-confirm" style={{ background: '#e53e3e' }} onClick={resetAllData}>초기화</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
