'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';

const PURCHASE_LABELS = { mart: '🛒 마트', coupang: '📦 쿠팡', mealkit: '🍱 밀키트', home: '🏠 개인' };
const PURCHASE_COLORS = { mart: '#10b981', coupang: '#3b82f6', mealkit: '#f59e0b', home: '#8b5cf6' };
const PURCHASE_TYPES = ['mart', 'coupang', 'mealkit', 'home'];
const PERSON_COLORS = ['#4299e1','#48bb78','#ed8936','#e53e3e','#9f7aea','#38b2ac','#f6ad55','#fc8181'];

export default function TripPage() {
  const { id } = useParams();

  const [project, setProject] = useState(null);
  const [people, setPeople] = useState([]);
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [personalItems, setPersonalItems] = useState([]);
  const [tab, setTab] = useState('list');
  const [filterPerson, setFilterPerson] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [filterPurchase, setFilterPurchase] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [copied, setCopied] = useState('');
  const [loading, setLoading] = useState(true);
  const [showSummary, setShowSummary] = useState(false);
  const [settlementGroup, setSettlementGroup] = useState('person');
  const [showSettlementChart, setShowSettlementChart] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [receiptScanMessage, setReceiptScanMessage] = useState('');
  const [receiptScanError, setReceiptScanError] = useState('');
  const [receiptBatches, setReceiptBatches] = useState([]);
  const [activityLogs, setActivityLogs] = useState([]);
  const [newItemError, setNewItemError] = useState('');
  const [newItemForm, setNewItemForm] = useState({
    item_type: 'prep',
    name: '',
    quantity: '',
    person_id: '',
    purchase_type: 'mart',
    category_id: '',
    unit_price: '',
  });
  const debounceRefs = useRef({});
  const pendingIds = useRef(new Set());
  const receiptInputRef = useRef(null);
  const hdrRef = useRef(null);

  useEffect(() => {
    const update = () => {
      const hdrH = hdrRef.current?.offsetHeight || 0;
      document.documentElement.style.setProperty('--hdr-h', hdrH + 'px');
      const tabsEl = document.querySelector('.tabs');
      document.documentElement.style.setProperty('--tabs-h', (tabsEl?.offsetHeight || 49) + 'px');
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [loading]);

  // 초기 로드: project + 전체 데이터 병렬로 한번에 (경쟁 조건 방지)
  useEffect(() => {
    if (!id) return;
    const tokenParam = typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('token')
      : null;
    const tokenLocal = localStorage.getItem(`token_${id}`);
    Promise.all([
      supabase.from('projects').select('*').eq('id', id).maybeSingle(),
      supabase.from('people').select('*').eq('project_id', id).order('created_at'),
      supabase.from('categories').select('*').eq('project_id', id).order('sort_order'),
      supabase.from('items').select('*').eq('project_id', id).order('sort_order'),
    ]).then(([{ data: proj }, { data: p }, { data: c }, { data: it }]) => {
      const cached = localStorage.getItem(`proj_${id}`);
      const effectiveProj = proj || (cached ? JSON.parse(cached) : null);
      if (!effectiveProj) { setLoading(false); return; }
      if (proj) localStorage.setItem(`proj_${id}`, JSON.stringify(proj));
      setProject(effectiveProj);
      if (p) setPeople(p);
      if (c) setCategories(c);
      if (it) setItems(it);
      // edit_token이 있을 때만 비교 (null === null 오탐 방지)
      if (effectiveProj.edit_token &&
          (tokenParam === effectiveProj.edit_token || tokenLocal === effectiveProj.edit_token)) {
        setCanEdit(true);
        if (tokenLocal !== effectiveProj.edit_token)
          localStorage.setItem(`token_${id}`, effectiveProj.edit_token);
      }
      setLoading(false);
    }).catch(() => setLoading(false)); // 네트워크 오류 시 무한 로딩 방지
  }, [id]);

  // people/categories 변경 시만 재조회 — items는 realtime 이벤트로 개별 처리
  const loadAll = useCallback(async () => {
    if (!id) return;
    const [{ data: p }, { data: c }] = await Promise.all([
      supabase.from('people').select('*').eq('project_id', id).order('created_at'),
      supabase.from('categories').select('*').eq('project_id', id).order('sort_order'),
    ]);
    if (p) setPeople(p);
    if (c) setCategories(c);
  }, [id]);

  // loadAll은 realtime 콜백에서만 호출 — 초기 마운트 실행 제거 (초기 로드 useEffect에서 이미 처리)

  useEffect(() => {
    if (!id) return;
    const channel = supabase.channel(`project-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `project_id=eq.${id}` }, (payload) => {
        // 내가 편집 중인 항목은 외부 이벤트로 덮어쓰지 않음
        const changedId = payload.new?.id ?? payload.old?.id;
        // DELETE는 pendingIds 무관하게 항상 처리 (편집 중 삭제 시 유령 항목 방지)
        if (pendingIds.current.has(changedId) && payload.eventType !== 'DELETE') return;
        if (payload.eventType === 'INSERT') {
          setItems(prev => prev.find(i => i.id === payload.new.id) ? prev : [...prev, payload.new]);
        } else if (payload.eventType === 'UPDATE') {
          setItems(prev => prev.map(i => i.id === payload.new.id ? payload.new : i));
        } else if (payload.eventType === 'DELETE') {
          setItems(prev => prev.filter(i => i.id !== payload.old.id));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'people', filter: `project_id=eq.${id}` }, () => loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: `project_id=eq.${id}` }, () => loadAll())
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [id, loadAll]);

  useEffect(() => {
    if (!id || typeof window === 'undefined') return;
    const saved = localStorage.getItem(`receipt_batches_${id}`);
    try {
      setReceiptBatches(saved ? JSON.parse(saved) : []);
    } catch {
      setReceiptBatches([]);
    }
  }, [id]);

  useEffect(() => {
    if (!id || typeof window === 'undefined') return;
    const saved = localStorage.getItem(`activity_logs_${id}`);
    try {
      setActivityLogs(saved ? JSON.parse(saved) : []);
    } catch {
      setActivityLogs([]);
    }
  }, [id]);

  useEffect(() => {
    if (!id || typeof window === 'undefined') return;
    const saved = localStorage.getItem(`personal_items_${id}`);
    try {
      setPersonalItems(saved ? JSON.parse(saved) : []);
    } catch {
      setPersonalItems([]);
    }
  }, [id]);

  function personById(pid) { return people.find(p => p.id === pid); }
  function catById(cid) { return categories.find(c => c.id === cid); }
  const money = new Intl.NumberFormat('ko-KR');
  const amountOf = value => Number(value) || 0;
  const isExpenseItem = it => it.item_type === 'expense' || it.is_done === null || amountOf(it.unit_price) > 0;
  const prepItems = items.filter(it => !isExpenseItem(it));
  const expenseItems = items.filter(isExpenseItem);
  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredItems = prepItems.filter(it => {
    const person = personById(it.person_id);
    const category = catById(it.category_id);
    const searchText = [
      it.name,
      it.quantity,
      person?.name,
      category?.name,
      PURCHASE_LABELS[it.purchase_type],
    ].filter(Boolean).join(' ').toLowerCase();

    return (!filterPerson || it.person_id === filterPerson) &&
      (!filterCat || it.category_id === filterCat) &&
      (!filterPurchase || it.purchase_type === filterPurchase) &&
      (!normalizedSearch || searchText.includes(normalizedSearch));
  });

  const filteredPersonalItems = personalItems.filter(it => {
    const category = catById(it.category_id);
    const searchText = [
      it.name,
      it.quantity,
      category?.name,
    ].filter(Boolean).join(' ').toLowerCase();

    return (!filterCat || it.category_id === filterCat) &&
      (!normalizedSearch || searchText.includes(normalizedSearch));
  });

  const total = prepItems.length;
  const done = prepItems.filter(i => i.is_done).length;
  const pct = total ? Math.round(done / total * 100) : 0;
  const settlementTotal = expenseItems.reduce((sum, it) => sum + amountOf(it.unit_price), 0);
  const settlementByPerson = people.map(p => ({
    ...p,
    total: expenseItems
      .filter(it => it.person_id === p.id)
      .reduce((sum, it) => sum + amountOf(it.unit_price), 0),
  })).filter(p => p.total > 0);
  const unassignedSettlementTotal = items
    .filter(isExpenseItem)
    .filter(it => !it.person_id)
    .reduce((sum, it) => sum + amountOf(it.unit_price), 0);
  const settlementByCategory = categories.map(c => ({
    ...c,
    total: expenseItems
      .filter(it => it.category_id === c.id)
      .reduce((sum, it) => sum + amountOf(it.unit_price), 0),
  })).filter(c => c.total > 0);
  const unassignedCategoryTotal = items
    .filter(isExpenseItem)
    .filter(it => !it.category_id)
    .reduce((sum, it) => sum + amountOf(it.unit_price), 0);
  const groupedSettlementTotals = settlementGroup === 'category'
    ? [
      ...settlementByCategory.map(c => ({ id: c.id, name: c.name, total: c.total })),
      ...(unassignedCategoryTotal > 0 ? [{ id: 'none', name: '카테고리 미지정', total: unassignedCategoryTotal }] : []),
    ]
    : [
      ...settlementByPerson.map(p => ({ id: p.id, name: p.name, total: p.total })),
      ...(unassignedSettlementTotal > 0 ? [{ id: 'none', name: '담당자 미지정', total: unassignedSettlementTotal }] : []),
    ];
  const sortedSettlementItems = [...expenseItems].sort((a, b) => {
    const aKey = settlementGroup === 'category'
      ? (catById(a.category_id)?.name || 'zzz')
      : (personById(a.person_id)?.name || 'zzz');
    const bKey = settlementGroup === 'category'
      ? (catById(b.category_id)?.name || 'zzz')
      : (personById(b.person_id)?.name || 'zzz');
    return aKey.localeCompare(bKey, 'ko') || (a.sort_order ?? 0) - (b.sort_order ?? 0);
  });
  const settlementChartRows = [
    ...people.map(p => ({
      id: p.id,
      name: p.name,
      total: expenseItems
        .filter(it => it.person_id === p.id)
        .reduce((sum, it) => sum + amountOf(it.unit_price), 0),
      items: expenseItems.filter(it => it.person_id === p.id && amountOf(it.unit_price) > 0),
    })),
    {
      id: 'none',
      name: '담당자 미지정',
      total: unassignedSettlementTotal,
      items: expenseItems.filter(it => !it.person_id && amountOf(it.unit_price) > 0),
    },
  ].filter(row => row.total > 0);

  function addItem(itemType = tab === 'settlement' ? 'expense' : 'prep') {
    if (itemType !== 'personal' && !canEdit) return;
    setNewItemError('');
    setNewItemForm(f => ({ ...f, item_type: itemType }));
    setShowAddModal(true);
  }

  function closeAddModal() {
    setShowAddModal(false);
    setNewItemError('');
    setNewItemForm({
      item_type: 'prep',
      name: '',
      quantity: '',
      person_id: '',
      purchase_type: 'mart',
      category_id: '',
      unit_price: '',
    });
  }

  function updateNewItemAmount(value) {
    const digits = value.replace(/[^\d]/g, '');
    setNewItemForm(f => ({ ...f, unit_price: digits }));
  }

  function addActivityLog(action, label, detail = '') {
    const entry = {
      id: crypto.randomUUID(),
      action,
      label,
      detail,
      createdAt: new Date().toISOString(),
    };
    setActivityLogs(prev => {
      const next = [entry, ...prev].slice(0, 200);
      if (typeof window !== 'undefined') {
        localStorage.setItem(`activity_logs_${id}`, JSON.stringify(next));
      }
      return next;
    });
  }

  function fieldLabel(field) {
    return {
      name: '항목명',
      quantity: '수량',
      person_id: '담당자',
      purchase_type: '구매처',
      category_id: '카테고리',
      unit_price: '금액',
    }[field] || field;
  }

  function valueLabel(field, value) {
    if (value === null || value === undefined || value === '') return '-';
    if (field === 'person_id') return personById(value)?.name || '-';
    if (field === 'category_id') return catById(value)?.name || '-';
    if (field === 'purchase_type') return PURCHASE_LABELS[value] || value;
    if (field === 'unit_price') return `${money.format(amountOf(value))}원`;
    return String(value);
  }

  function requestDeleteConfirm({ title, message, onConfirm }) {
    setDeleteConfirm({ title, message, onConfirm });
  }

  async function confirmDelete() {
    const action = deleteConfirm?.onConfirm;
    setDeleteConfirm(null);
    if (action) await action();
  }

  function saveReceiptBatches(next) {
    setReceiptBatches(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem(`receipt_batches_${id}`, JSON.stringify(next));
    }
  }

  function savePersonalItems(next) {
    setPersonalItems(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem(`personal_items_${id}`, JSON.stringify(next));
    }
  }

  async function submitNewItem() {
    const itemName = newItemForm.name.trim();
    if (!itemName) return;
    const isPersonal = newItemForm.item_type === 'personal';
    const isExpense = newItemForm.item_type === 'expense';
    if (!isPersonal && !canEdit) return;
    if (isPersonal) {
      const hasDuplicate = personalItems.some(it => it.name?.trim() === itemName);
      if (hasDuplicate) {
        setNewItemError('중복되는 항목입니다.');
        return;
      }
      const item = {
        id: crypto.randomUUID(),
        name: itemName,
        quantity: newItemForm.quantity.trim() || '',
        category_id: newItemForm.category_id || '',
        is_done: false,
        createdAt: new Date().toISOString(),
      };
      savePersonalItems([item, ...personalItems]);
      addActivityLog('추가', item.name, '개인 준비 항목을 추가했습니다.');
      closeAddModal();
      return;
    }
    const hasDuplicate = items.some(it =>
      it.name?.trim() === itemName &&
      (isExpense ? isExpenseItem(it) : !isExpenseItem(it))
    );
    if (hasDuplicate) {
      setNewItemError('중복되는 항목입니다.');
      return;
    }
      const { data } = await supabase.from('items').insert({
      project_id: id,
      name: itemName,
      quantity: newItemForm.quantity.trim() || null,
      person_id: newItemForm.person_id || null,
      purchase_type: newItemForm.purchase_type,
      category_id: newItemForm.category_id || null,
      unit_price: isExpense && newItemForm.unit_price ? Number(newItemForm.unit_price) : null,
      is_done: isExpense ? null : false,
      sort_order: isExpense ? expenseItems.length : prepItems.length,
    }).select().single();
    if (data) {
      setItems(prev => [...prev, data]);
      addActivityLog('추가', data.name, isExpense ? '정산 항목을 추가했습니다.' : '준비 항목을 추가했습니다.');
    }
    closeAddModal();
  }

  function updatePersonalItem(itemId, field, value) {
    savePersonalItems(personalItems.map(it => it.id === itemId ? { ...it, [field]: value } : it));
  }

  function togglePersonalDone(itemId, current) {
    const item = personalItems.find(it => it.id === itemId);
    updatePersonalItem(itemId, 'is_done', !current);
    addActivityLog('편집', item?.name || '개인 항목', !current ? '개인 항목을 완료로 표시했습니다.' : '개인 항목을 미완료로 되돌렸습니다.');
  }

  function deletePersonalItem(itemId) {
    const item = personalItems.find(it => it.id === itemId);
    requestDeleteConfirm({
      title: '개인 항목 삭제',
      message: `${item?.name || '이 개인 항목'}을 삭제할까요?`,
      onConfirm: async () => {
        savePersonalItems(personalItems.filter(it => it.id !== itemId));
        addActivityLog('삭제', item?.name || '개인 항목', '개인 준비 항목을 삭제했습니다.');
      },
    });
  }

  function openReceiptPicker() {
    if (!canEdit || isScanningReceipt) return;
    receiptInputRef.current?.click();
  }

  async function scanReceipt(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canEdit) return;
    const sameFileBatch = receiptBatches.find(batch =>
      batch.fileName === file.name && batch.itemIds.some(itemId => items.some(it => it.id === itemId))
    );
    if (sameFileBatch) {
      const ok = window.confirm('같은 이름의 영수증이 이미 업로드되어 있습니다. 그래도 다시 스캔할까요?');
      if (!ok) return;
    }

    setIsScanningReceipt(true);
    setReceiptScanError('');
    setReceiptScanMessage('');

    try {
      const formData = new FormData();
      formData.append('receipt', file);
      const scanRes = await fetch('/api/receipt-scan', { method: 'POST', body: formData });
      const scanData = await scanRes.json();
      if (!scanRes.ok) throw new Error(scanData.error || '영수증 스캔에 실패했습니다.');

      const scannedItems = (scanData.items || []).filter(item => item.name);
      if (scannedItems.length === 0) throw new Error('영수증에서 추가할 항목을 찾지 못했습니다.');

      const rows = scannedItems.map((item, index) => ({
        project_id: id,
        name: item.name,
        quantity: item.quantity || null,
        purchase_type: 'mart',
        unit_price: Number.isFinite(item.unit_price) ? item.unit_price : null,
        is_done: null,
        sort_order: expenseItems.length + index,
      }));

      const { data, error } = await supabase.from('items').insert(rows).select();
      if (error) throw error;
      if (data) {
        setItems(prev => [...prev, ...data.filter(row => !prev.some(it => it.id === row.id))]);
        const batch = {
          id: crypto.randomUUID(),
          fileName: file.name || '영수증',
          itemIds: data.map(row => row.id),
          count: data.length,
          total: data.reduce((sum, row) => sum + amountOf(row.unit_price), 0),
          createdAt: new Date().toISOString(),
        };
        saveReceiptBatches([batch, ...receiptBatches]);
        addActivityLog('추가', file.name || '영수증', `영수증에서 ${data.length}개 항목을 추가했습니다.`);
      }
      setReceiptScanMessage(`${data?.length || 0}개 항목을 추가했어요.`);
      setTimeout(() => setReceiptScanMessage(''), 3000);
    } catch (err) {
      setReceiptScanError(err.message || '영수증 스캔에 실패했습니다.');
    } finally {
      setIsScanningReceipt(false);
    }
  }

  async function deleteReceiptBatch(batch) {
    if (!canEdit || !batch?.itemIds?.length) return;
    const batchItems = items.filter(it => batch.itemIds.includes(it.id));
    requestDeleteConfirm({
      title: '영수증 항목 삭제',
      message: `${batch.fileName} 영수증에서 추가된 ${batch.count}개 항목을 삭제할까요?`,
      onConfirm: async () => {
        const { error } = await supabase.from('items').delete().in('id', batch.itemIds);
        if (error) {
          setReceiptScanError(error.message || '영수증 항목 삭제에 실패했습니다.');
          return;
        }
        setItems(prev => prev.filter(it => !batch.itemIds.includes(it.id)));
        saveReceiptBatches(receiptBatches.filter(row => row.id !== batch.id));
        addActivityLog('삭제', batch.fileName, `${batchItems.length || batch.count}개 영수증 항목을 삭제했습니다.`);
        setReceiptScanMessage(`${batch.fileName} 영수증 항목을 삭제했어요.`);
        setTimeout(() => setReceiptScanMessage(''), 3000);
      },
    });
  }

  function updateItemLocal(itemId, field, value) {
    setItems(prev => prev.map(it => it.id === itemId ? { ...it, [field]: value } : it));
  }

  function debounceUpdate(itemId, field, value) {
    const item = items.find(it => it.id === itemId);
    const oldValue = item?.[field] ?? null;
    updateItemLocal(itemId, field, value);
    pendingIds.current.add(itemId);
    const key = `${itemId}_${field}`;
    clearTimeout(debounceRefs.current[key]);
    debounceRefs.current[key] = setTimeout(() => {
      supabase.from('items').update({ [field]: value }).eq('id', itemId)
        .then(({ error }) => {
          if (!error && oldValue !== value) {
            addActivityLog('편집', item?.name || '항목', `${fieldLabel(field)}: ${valueLabel(field, oldValue)} → ${valueLabel(field, value)}`);
          }
          setTimeout(() => pendingIds.current.delete(itemId), 1000);
        });
    }, 500);
  }

  function updateAmount(itemId, value) {
    const digits = value.replace(/[^\d]/g, '');
    debounceUpdate(itemId, 'unit_price', digits === '' ? null : Number(digits));
  }

  async function toggleDone(itemId, current) {
    if (!canEdit) return;
    const item = items.find(it => it.id === itemId);
    updateItemLocal(itemId, 'is_done', !current);
    const { error } = await supabase.from('items').update({ is_done: !current }).eq('id', itemId);
    if (!error) addActivityLog('편집', item?.name || '항목', !current ? '완료로 표시했습니다.' : '미완료로 되돌렸습니다.');
  }

  async function deleteItem(itemId) {
    if (!canEdit) return;
    const item = items.find(it => it.id === itemId);
    requestDeleteConfirm({
      title: '항목 삭제',
      message: `${item?.name || '이 항목'}을 삭제할까요?`,
      onConfirm: async () => {
        setItems(prev => prev.filter(it => it.id !== itemId));
        const { error } = await supabase.from('items').delete().eq('id', itemId);
        if (!error) addActivityLog('삭제', item?.name || '항목', '항목을 삭제했습니다.');
      },
    });
  }

  async function addPerson(name) {
    if (!name.trim()) return;
    const color = PERSON_COLORS[people.length % PERSON_COLORS.length];
    const { data } = await supabase.from('people').insert({ project_id: id, name: name.trim(), color }).select().single();
    if (data) {
      setPeople(prev => [...prev, data]);
      addActivityLog('추가', data.name, '담당자를 추가했습니다.');
    }
  }

  async function deletePerson(pid) {
    if (!canEdit) return;
    const person = people.find(p => p.id === pid);
    const assignedCount = items.filter(it => it.person_id === pid).length;
    requestDeleteConfirm({
      title: '담당자 삭제',
      message: assignedCount
        ? `${person?.name || '이 담당자'}를 삭제할까요?\n연결된 ${assignedCount}개 항목의 담당자가 비워집니다.`
        : `${person?.name || '이 담당자'}를 삭제할까요?`,
      onConfirm: async () => {
        const { error } = await supabase.from('people').delete().eq('id', pid);
        if (error) return;
        setPeople(prev => prev.filter(p => p.id !== pid));
        setItems(prev => prev.map(it => it.person_id === pid ? { ...it, person_id: null } : it));
        addActivityLog('삭제', person?.name || '담당자', assignedCount ? `담당자를 삭제하고 ${assignedCount}개 항목 연결을 해제했습니다.` : '담당자를 삭제했습니다.');
      },
    });
  }

  async function addCategory(name) {
    if (!name.trim()) return;
    const { data } = await supabase.from('categories').insert({
      project_id: id, name: name.trim(), sort_order: categories.length
    }).select().single();
    if (data) {
      setCategories(prev => [...prev, data]);
      addActivityLog('추가', data.name, '카테고리를 추가했습니다.');
    }
  }

  async function deleteCategory(cid) {
    if (!canEdit) return;
    const category = categories.find(c => c.id === cid);
    const assignedCount = items.filter(it => it.category_id === cid).length;
    requestDeleteConfirm({
      title: '카테고리 삭제',
      message: assignedCount
        ? `${category?.name || '이 카테고리'}를 삭제할까요?\n연결된 ${assignedCount}개 항목의 카테고리가 비워집니다.`
        : `${category?.name || '이 카테고리'}를 삭제할까요?`,
      onConfirm: async () => {
        const { error } = await supabase.from('categories').delete().eq('id', cid);
        if (error) return;
        setCategories(prev => prev.filter(c => c.id !== cid));
        setItems(prev => prev.map(it => it.category_id === cid ? { ...it, category_id: null } : it));
        addActivityLog('삭제', category?.name || '카테고리', assignedCount ? `카테고리를 삭제하고 ${assignedCount}개 항목 연결을 해제했습니다.` : '카테고리를 삭제했습니다.');
      },
    });
  }

  const viewUrl = typeof window !== 'undefined' ? `${window.location.origin}/trip/${id}` : '';
  const editUrl = project?.edit_token ? `${viewUrl}?token=${project.edit_token}` : '';

  function copyUrl(url, key) {
    navigator.clipboard.writeText(url);
    setCopied(key);
    setTimeout(() => setCopied(''), 2000);
  }

  if (loading) return (
    <div className="loading">
      <span className="loading-icon">✈️</span>
      <span>불러오는 중...</span>
    </div>
  );
  if (!project) return (
    <div style={{
      minHeight:'100vh',
      background:'linear-gradient(145deg,#0f1d4e 0%,#1e3a8a 45%,#4F6EF7 100%)',
      display:'flex',alignItems:'center',justifyContent:'center',
      color:'#fff',flexDirection:'column',gap:16,
    }}>
      <div style={{fontSize:48}}>😵</div>
      <div style={{fontSize:18,fontWeight:800}}>불러오지 못했어요</div>
      <button onClick={() => { localStorage.removeItem('trip_id'); location.href = '/'; }}
        style={{background:'rgba(255,255,255,.2)',border:'1px solid rgba(255,255,255,.4)',
          color:'#fff',padding:'12px 24px',borderRadius:12,fontSize:14,fontWeight:700,cursor:'pointer'}}>
        홈으로 돌아가기
      </button>
    </div>
  );

  const TABS = [
    ['list',     '📋', '목록'],
    ['personal', '👤', '개인'],
    ['settlement', '💰', '정산'],
    ['settings', '⚙️', '설정'],
  ];

  return (
    <div>
      {/* ── 헤더 ── */}
      <div className="hdr" ref={hdrRef}>
        {!canEdit && <div className="view-only-banner">👁 보기 전용 — 편집 링크가 있어야 수정할 수 있습니다</div>}
        <div className="hdr-inner">
          <div className="hdr-top">
            <h1>🗺️ TripMate</h1>
            <button className="share-btn" onClick={() => setShowHistory(true)}>🕘 이력</button>
            <button className="share-btn" onClick={() => setShowShare(true)}>🔗 공유</button>
          </div>
          <div className="hdr-prog">
            <div className="hdr-prog-bar" style={{ width: `${pct}%` }} />
          </div>
          <div className="hdr-ctl">
            <select className="hdr-fsel" value={filterPurchase} onChange={e => setFilterPurchase(e.target.value)}>
              <option value="">전체 구매처</option>
              {PURCHASE_TYPES.map(t => <option key={t} value={t}>{PURCHASE_LABELS[t]}</option>)}
            </select>
            <select className="hdr-fsel" value={filterCat} onChange={e => setFilterCat(e.target.value)}>
              <option value="">전체 카테고리</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="hdr-fsel" value={filterPerson} onChange={e => setFilterPerson(e.target.value)}>
              <option value="">전체 담당자</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="hdr-search">
            <input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="품목 검색"
              aria-label="품목 검색"
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} aria-label="검색어 지우기">×</button>
            )}
          </div>
        </div>
      </div>

      <div className="hdr-spacer" />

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
            {canEdit && (
              <div className="panel-actionbar">
                <button className="secondary-action" onClick={openReceiptPicker} disabled={isScanningReceipt}>
                  {isScanningReceipt ? '스캔 중...' : '영수증 업로드'}
                </button>
                <button className="primary-action" onClick={() => addItem('prep')}>준비 항목 추가</button>
              </div>
            )}
            {(receiptScanMessage || receiptScanError) && (
              <div className={receiptScanError ? 'scan-status scan-error' : 'scan-status'}>
                {receiptScanError || receiptScanMessage}
              </div>
            )}
            <button className="sum-toggle" onClick={() => setShowSummary(s => !s)}>
              {showSummary ? '▲' : '▼'} 진행현황 · {done}/{total} ({pct}%)
            </button>
            {showSummary && (
              <div className="sum">
                <div className="card"><div className="v">{total}</div><div className="l">전체</div></div>
                <div className="card"><div className="v">{done}</div><div className="l">완료</div></div>
                <div className="card"><div className="v">{total - done}</div><div className="l">미완료</div></div>
                <div className="card"><div className="v">{pct}%</div><div className="l">진행률</div></div>
              </div>
            )}
            {/* 모바일 카드 리스트 (현재 숨김 — 테이블만 사용) */}
            <div className="item-cards" />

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
                        <td><input className="ni" value={it.name} title={it.name} disabled={!canEdit}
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
                            {PURCHASE_TYPES.map(t => <option key={t} value={t}>{PURCHASE_LABELS[t]}</option>)}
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

        {/* ── 개인 목록 ── */}
        {tab === 'personal' && (
          <div className="panel on">
            <div className="panel-actionbar personal-actionbar">
              <div className="personal-note">이 목록은 현재 디바이스에만 저장됩니다.</div>
              <button className="primary-action" onClick={() => addItem('personal')}>개인 항목 추가</button>
            </div>
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th className="col-check">✓</th>
                    <th className="col-personal-name">항목명</th>
                    <th className="col-personal-qty">수량</th>
                    <th className="col-personal-cat">카테고리</th>
                    <th className="col-del"></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPersonalItems.length === 0 && (
                    <tr><td colSpan={5} className="emp"><div className="ei">👤</div><p>개인 항목이 없어요</p></td></tr>
                  )}
                  {filteredPersonalItems.map(it => (
                    <tr key={it.id} className={it.is_done ? 'dn' : ''}>
                      <td><input type="checkbox" checked={!!it.is_done} onChange={() => togglePersonalDone(it.id, it.is_done)} /></td>
                      <td><input className="ni" value={it.name} title={it.name}
                        onChange={e => updatePersonalItem(it.id, 'name', e.target.value)} /></td>
                      <td><input className="nu" value={it.quantity || ''}
                        onChange={e => updatePersonalItem(it.id, 'quantity', e.target.value)} placeholder="수량" /></td>
                      <td>
                        <select className="ns" value={it.category_id || ''}
                          onChange={e => updatePersonalItem(it.id, 'category_id', e.target.value || '')}>
                          <option value="">-</option>
                          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </td>
                      <td><button className="delbtn" onClick={() => deletePersonalItem(it.id)}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── 정산 ── */}
        {tab === 'settlement' && (
          <div className="panel on">
            <div className="settle-controls">
              <div className="settle-seg">
                <button className={settlementGroup === 'person' ? 'on' : ''} onClick={() => setSettlementGroup('person')}>담당자별</button>
                <button className={settlementGroup === 'category' ? 'on' : ''} onClick={() => setSettlementGroup('category')}>카테고리별</button>
              </div>
              <div className="settle-actions">
                {canEdit && (
                  <>
                    <button className="settle-add settle-upload" onClick={openReceiptPicker} disabled={isScanningReceipt}>
                      {isScanningReceipt ? '스캔 중...' : '영수증 업로드'}
                    </button>
                    <button className="settle-add" onClick={() => addItem('expense')}>정산 항목 추가</button>
                  </>
                )}
                <button className="settle-confirm" onClick={() => setShowSettlementChart(true)}>
                  정산 확인
                </button>
              </div>
            </div>
            {(receiptScanMessage || receiptScanError) && (
              <div className={receiptScanError ? 'scan-status scan-error' : 'scan-status'}>
                {receiptScanError || receiptScanMessage}
              </div>
            )}
            {receiptBatches.length > 0 && (
              <div className="receipt-list">
                <div className="receipt-list-title">업로드한 영수증</div>
                {receiptBatches.map(batch => {
                  const activeCount = batch.itemIds.filter(itemId => items.some(it => it.id === itemId)).length;
                  return (
                    <div key={batch.id} className="receipt-row">
                      <div className="receipt-info">
                        <strong>{batch.fileName}</strong>
                        <span>{activeCount}/{batch.count}개 · {money.format(batch.total)}원</span>
                      </div>
                      {canEdit && (
                        <button onClick={() => deleteReceiptBatch(batch)} disabled={activeCount === 0}>
                          제외
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="settle-summary">
              <div className="settle-total">
                <div className="settle-label">전체 합계</div>
                <div className="settle-value">{money.format(settlementTotal)}원</div>
              </div>
              <div className="settle-people">
                {groupedSettlementTotals.map(row => (
                  <div key={row.id} className="settle-person">
                    <span>{row.name}</span>
                    <b>{money.format(row.total)}원</b>
                  </div>
                ))}
                {settlementTotal === 0 && (
                  <div className="settle-empty">입력된 금액이 없습니다.</div>
                )}
              </div>
            </div>

            <div className="tw settle-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th className="col-settle-name">항목명</th>
                    <th className="col-settle-qty">수량</th>
                    <th className="col-settle-person">담당자</th>
                    <th className="col-settle-amount">금액</th>
                    {canEdit && <th className="col-del"></th>}
                  </tr>
                </thead>
                <tbody>
                  {sortedSettlementItems.length === 0 && (
                    <tr><td colSpan={canEdit ? 5 : 4} className="emp"><div className="ei">💰</div><p>정산할 항목이 없어요</p></td></tr>
                  )}
                  {sortedSettlementItems.map(it => {
                    const person = personById(it.person_id);
                    return (
                      <tr key={it.id}>
                        <td><input className="ni" value={it.name} title={it.name} disabled={!canEdit}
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
                        <td><input className="nu money-input" type="text" inputMode="numeric"
                          value={it.unit_price ?? ''} disabled={!canEdit}
                          onChange={e => updateAmount(it.id, e.target.value)} placeholder="0" /></td>
                        {canEdit && <td><button className="delbtn" onClick={() => deleteItem(it.id)}>✕</button></td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {showSettlementChart && (
          <div className="settle-report-modal" onClick={() => setShowSettlementChart(false)}>
            <div className="settle-report" onClick={e => e.stopPropagation()}>
              <div className="settle-report-head">
                <div>
                  <div className="settle-report-kicker">TripMate 정산 확인</div>
                  <h2>종합 정산표</h2>
                </div>
                <button onClick={() => setShowSettlementChart(false)}>✕</button>
              </div>
              <div className="settle-report-total">
                <span>전체 지출 합계</span>
                <b>{money.format(settlementTotal)}원</b>
              </div>
              {settlementChartRows.length === 0 && (
                <div className="settle-empty">정산할 금액이 없습니다.</div>
              )}
              {settlementChartRows.map(row => (
                <section key={row.id} className="settle-report-section">
                  <div className="settle-report-section-head">
                    <strong>{row.name}</strong>
                    <b>{money.format(row.total)}원</b>
                  </div>
                  <div className="settle-bar">
                    <span style={{ width: `${settlementTotal ? Math.max(4, Math.round(row.total / settlementTotal * 100)) : 0}%` }} />
                  </div>
                  <div className="settle-report-items">
                    {row.items.map(it => (
                      <div key={it.id} className="settle-report-item">
                        <span>{it.name}</span>
                        <b>{money.format(amountOf(it.unit_price))}원</b>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}

        {showAddModal && (
          <div className="modal-overlay" onClick={closeAddModal}>
            <div className="modal-box item-modal" onClick={e => e.stopPropagation()}>
              <div className="modal-handle" />
              <div className="modal-title">{newItemForm.item_type === 'personal' ? '개인 항목 추가' : '항목 추가'}</div>
              {newItemForm.item_type !== 'personal' && (
                <div className="modal-seg">
                  <button className={newItemForm.item_type === 'prep' ? 'on' : ''}
                    onClick={() => {
                      setNewItemError('');
                      setNewItemForm(f => ({ ...f, item_type: 'prep' }));
                    }}>
                    준비 항목
                  </button>
                  <button className={newItemForm.item_type === 'expense' ? 'on' : ''}
                    onClick={() => {
                      setNewItemError('');
                      setNewItemForm(f => ({ ...f, item_type: 'expense' }));
                    }}>
                    정산 항목
                  </button>
                </div>
              )}
              <div className="modal-field">
                <label className="modal-label">항목명 *</label>
                <input className="modal-input" autoFocus value={newItemForm.name}
                  onChange={e => {
                    setNewItemError('');
                    setNewItemForm(f => ({ ...f, name: e.target.value }));
                  }}
                  placeholder="예: 생수" />
              </div>
              {newItemError && <div className="modal-error">{newItemError}</div>}
              <div className="modal-grid">
                <div className="modal-field">
                  <label className="modal-label">수량</label>
                  <input className="modal-input" value={newItemForm.quantity}
                    onChange={e => setNewItemForm(f => ({ ...f, quantity: e.target.value }))}
                    placeholder="예: 2개" />
                </div>
                {newItemForm.item_type === 'expense' && (
                  <div className="modal-field">
                    <label className="modal-label">금액</label>
                    <input className="modal-input" type="text" inputMode="numeric" value={newItemForm.unit_price}
                      onChange={e => updateNewItemAmount(e.target.value)}
                      placeholder="0" />
                  </div>
                )}
                {newItemForm.item_type !== 'personal' && (
                  <>
                    <div className="modal-field">
                      <label className="modal-label">담당자</label>
                      <select className="modal-input" value={newItemForm.person_id}
                        onChange={e => setNewItemForm(f => ({ ...f, person_id: e.target.value }))}>
                        <option value="">-</option>
                        {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </div>
                    <div className="modal-field">
                      <label className="modal-label">구매처</label>
                      <select className="modal-input" value={newItemForm.purchase_type}
                        onChange={e => setNewItemForm(f => ({ ...f, purchase_type: e.target.value }))}>
                        {PURCHASE_TYPES.map(t => <option key={t} value={t}>{PURCHASE_LABELS[t]}</option>)}
                      </select>
                    </div>
                  </>
                )}
                <div className="modal-field modal-wide">
                  <label className="modal-label">카테고리</label>
                  <select className="modal-input" value={newItemForm.category_id}
                    onChange={e => setNewItemForm(f => ({ ...f, category_id: e.target.value }))}>
                    <option value="">-</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="modal-actions">
                <button className="modal-cancel" onClick={closeAddModal}>취소</button>
                <button className="modal-confirm" onClick={submitNewItem} disabled={!newItemForm.name.trim()}>추가하기</button>
              </div>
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

      <input
        ref={receiptInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={scanReceipt}
        style={{ display: 'none' }}
      />

      {deleteConfirm && (
        <div className="modal-overlay" onClick={() => setDeleteConfirm(null)}>
          <div className="modal-box confirm-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-handle" />
            <div className="modal-title">{deleteConfirm.title}</div>
            <p className="confirm-message">{deleteConfirm.message}</p>
            <div className="modal-actions">
              <button className="modal-cancel" onClick={() => setDeleteConfirm(null)}>취소</button>
              <button className="modal-confirm danger" onClick={confirmDelete}>삭제</button>
            </div>
          </div>
        </div>
      )}

      {showHistory && (
        <div className="modal-overlay" onClick={() => setShowHistory(false)}>
          <div className="modal-box history-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-handle" />
            <div className="history-head">
              <div>
                <div className="modal-title">이력</div>
                <p>추가, 편집, 삭제 기록을 확인할 수 있어요.</p>
              </div>
              {activityLogs.length > 0 && (
                <button
                  className="history-clear"
                  onClick={() => {
                    setActivityLogs([]);
                    localStorage.removeItem(`activity_logs_${id}`);
                  }}
                >
                  비우기
                </button>
              )}
            </div>
            <div className="history-list">
              {activityLogs.length === 0 && (
                <div className="history-empty">아직 기록이 없습니다.</div>
              )}
              {activityLogs.map(log => (
                <div key={log.id} className="history-row">
                  <div className={`history-badge ${log.action === '삭제' ? 'danger' : log.action === '편집' ? 'edit' : ''}`}>
                    {log.action}
                  </div>
                  <div className="history-info">
                    <strong>{log.label}</strong>
                    {log.detail && <span>{log.detail}</span>}
                    <time>{new Date(log.createdAt).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })}</time>
                  </div>
                </div>
              ))}
            </div>
            <button className="modal-cancel history-close" onClick={() => setShowHistory(false)}>닫기</button>
          </div>
        </div>
      )}

      {/* ── 공유 모달 ── */}
      {showShare && (
        <div className="share-modal" onClick={() => setShowShare(false)}>
          <div className="share-box" onClick={e => e.stopPropagation()}>
            <div className="share-handle" />
            <div className="modal-title">🔗 공유하기</div>
            <div className="share-row">
              <input className="share-url" readOnly value={editUrl} />
              <button className="copy-btn" onClick={() => copyUrl(editUrl, 'edit')}>
                {copied === 'edit' ? '✓ 복사됨' : '복사'}
              </button>
            </div>
            <div className="share-desc">이 링크를 받은 사람은 항목을 추가·수정·삭제할 수 있어요.</div>
            <button className="modal-cancel" style={{ width: '100%', marginTop: 16 }} onClick={() => setShowShare(false)}>닫기</button>
          </div>
        </div>
      )}
    </div>
  );
}
