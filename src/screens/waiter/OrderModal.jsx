'use client';

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { VegBadge } from '../admin/Menu';
import { useAuth } from '../../context/AuthContext';
import { useMenuCategories } from '../../components/shared/useMenuCategories';
import CancelDishModal from '../../components/shared/CancelDishModal';
import { ShoppingCartIcon, XIcon } from 'lucide-react';
import { canOpenOrder, lockedMessage } from '@/lib/my-order';
import { tableLabel } from '@/lib/tables';
import { isExactCode, searchDishes, showCodeHit } from '@/lib/menu-search';
import Loader, { SkeletonCards } from '../../components/shared/Loader';

// An order can list a dish in several batches; the cart shows it as one line with the total quantity
// One key per "Send to Kitchen": a double tap or a retry of the same send is counted once
const newSendKey = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);

const cartFromOrder = (order) => {
  const merged = [];
  order.items.forEach(i => {
    const line = merged.find(m => m.name === i.name);
    if (line) line.quantity += i.quantity;
    else merged.push({ menuItemId: i.menuItemId, name: i.name, price: i.price, quantity: i.quantity, notes: i.notes || '' });
  });
  return merged;
};

// One dish card. Memo: a tap redraws only that dish, not all 196 (slow phones)
const DishCard = memo(function DishCard({ item, quantity, codeHit, color, onAdd, onQty }) {
  return (
    <div data-code-hit={codeHit || undefined} style={{
      border: `2px solid ${quantity ? '#FF6B35' : codeHit ? '#D69E2E' : '#E2E8F0'}`,
      borderRadius: 10, padding: 14, background: quantity ? '#fff3ee' : codeHit ? '#FFFBEA' : 'white',
      transition: 'all 0.2s', cursor: 'pointer'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
        <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', color: color, letterSpacing: '0.05em' }}>{item.category}</div>
        <strong style={{ color: '#FF6B35', fontSize: 14 }}>₹{item.price}</strong>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <VegBadge isVeg={item.isVeg !== false} size={13} />
        <div style={{ fontWeight: 700, fontSize: 13 }}>{item.name}</div>
        {item.code && <span style={{ marginLeft: 'auto', fontSize: 10, fontWeight: 800, color: '#475569', background: '#F1F5F9', borderRadius: 4, padding: '1px 5px' }}>#{item.code}</span>}
      </div>
      <div style={{ fontSize: 11, color: '#718096', marginBottom: 10 }}>{item.description}</div>
      {quantity ? (
        <div className="qty-control" style={{ justifyContent: 'center' }}>
          <button className="qty-btn" onClick={() => onQty(item.name, -1)}>−</button>
          <span className="qty-num">{quantity}</span>
          <button className="qty-btn" onClick={() => onQty(item.name, 1)}>+</button>
        </div>
      ) : (
        <button className="btn btn-primary w-full" style={{ fontSize: 12, padding: '6px 10px' }} onClick={() => onAdd(item)}>
          + Add
        </button>
      )}
    </div>
  );
});

export default function OrderModal({ table, onClose, onSuccess }) {
  const { restaurant, user } = useAuth();
  const isManager = user?.role === 'admin' || user?.role === 'manager'; // only they may cancel a dish already served
  const gstRate = restaurant?.gstRate ?? 5;
  const [menuItems, setMenuItems] = useState([]);
  const [cart, setCart] = useState([]);
  const [activeCategory, setActiveCategory] = useState('All');
  const [dietFilter, setDietFilter] = useState('ALL'); // 'ALL' | 'VEG' | 'NON_VEG'
  const [search, setSearch] = useState('');
  const [noteModal, setNoteModal] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [existingOrder, setExistingOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const sending = useRef(false);          // blocks a second tap before the screen updates
  const sendKey = useRef(newSendKey());
  const [menuLoading, setMenuLoading] = useState(true);
  const [orderLoading, setOrderLoading] = useState(table.status === 'occupied');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [askBill, setAskBill] = useState(false); // "Send for Bill" pop-up
  const [cancelTarget, setCancelTarget] = useState(null); // { dish } | { wholeOrder: true }
  // Categories from Admin → Menu, in menu order
  const { categoryTabs, categoryColor, sortByMenu } = useMenuCategories(menuItems);

  useEffect(() => {
    axios.get('/api/menu?available=true').then(r => setMenuItems(r.data))
      .catch(() => toast.error('Could not load the menu'))
      .finally(() => setMenuLoading(false));
    // Load existing order if table is occupied
    if (table.status === 'occupied') {
      axios.get(`/api/orders?active=true`).then(r => {
        const found = r.data.find(o => o.tableNumber === table.tableNumber);
        if (found && !canOpenOrder(found, user)) {
          toast.error(lockedMessage(found), { id: 'table-locked' });
          onClose();
        } else if (found) {
          setExistingOrder(found);
          setCart(cartFromOrder(found));
        }
      }).finally(() => setOrderLoading(false));
    }
  }, [table]);

  // Code search: "266" shows that dish with the 5 dishes before and after it
  const filtered = searchDishes(menuItems.filter(i => {
    const matchesCat = activeCategory === 'All' || i.category === activeCategory;
    const isVeg = i.isVeg !== false;
    const matchesDiet = dietFilter === 'ALL' || (dietFilter === 'VEG' && isVeg) || (dietFilter === 'NON_VEG' && !isVeg);
    return matchesCat && matchesDiet;
  }).sort(sortByMenu), search);

  // Typed a dish code: bring that dish to the middle of the screen
  const codeHits = filtered.filter(i => isExactCode(i, search)).length;
  useEffect(() => { if (codeHits) showCodeHit(); }, [search, codeHits]);

  const addToCart = useCallback((item) => {
    setCart(prev => {
      const existing = prev.find(c => c.menuItemId === item._id || c.name === item.name);
      if (existing) {
        return prev.map(c => (c.name === item.name ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { menuItemId: item._id, name: item.name, price: item.price, quantity: 1, notes: '' }];
    });
  }, []);

  // Already sent to the kitchen: how many
  // Kitchen display: how many of this dish the kitchen has ticked Ready (not served yet)
  const readyQty = (name) => (existingOrder?.items || []).filter(i => i.name === name && i.ready && !i.served).reduce((n, i) => n + i.quantity, 0);
  const sentQty = (name) => (existingOrder?.items || []).filter(i => i.name === name).reduce((n, i) => n + i.quantity, 0);

  // How many of a dish this login may cancel: a captain only what is not served yet
  const cancelQty = (name) => (existingOrder?.items || []).filter(i => i.name === name && (isManager || !i.served)).reduce((n, i) => n + i.quantity, 0);
  const canCancelAll = isManager || !(existingOrder?.items || []).some(i => i.served);

  // After a cancel: show the order as it is now, keeping dishes added but not sent yet
  const afterCancel = (updated) => {
    setCancelTarget(null);
    if (!updated || updated.status === 'cancelled') { onSuccess(); return; }
    const extras = cart.map(c => ({ ...c, quantity: c.quantity - sentQty(c.name) })).filter(c => c.quantity > 0);
    const next = cartFromOrder(updated);
    extras.forEach(x => {
      const line = next.find(n => n.name === x.name);
      if (line) line.quantity += x.quantity; else next.push(x);
    });
    setExistingOrder(updated);
    setCart(next);
  };

  const updateQty = (name, delta) => {
    // A dish already sent to the kitchen is removed with ✕ Cancel (records why, tells the kitchen)
    if (delta < 0) {
      const line = cart.find(c => c.name === name);
      if (line && line.quantity + delta < sentQty(name)) {
        toast(cancelQty(name) > 0 ? 'This dish is already with the kitchen. Use Cancel to remove it.' : 'This dish is already served. Ask the admin or manager to cancel it.');
        return;
      }
    }
    setCart(prev => {
      const updated = prev.map(c => c.name === name ? { ...c, quantity: c.quantity + delta } : c);
      return updated.filter(c => c.quantity > 0);
    });
  };

  // Guests are done: ask the manager / admin to print the bill. The table stays occupied until then.
  const openAskBill = () => {
    if (cart.some(c => c.quantity > sentQty(c.name))) { toast.error('Tap Update Order first: some dishes are not sent to the kitchen yet.'); return; }
    setAskBill(true);
  };
  const sendForBill = async () => {
    if (sending.current) return;
    sending.current = true;
    setLoading(true);
    try {
      await axios.post(`/api/orders/${existingOrder._id}/request-bill`);
      toast.success(`Table ${tableLabel(table.tableNumber)} sent for bill`);
      onSuccess();
    } catch (err) {
      toast.error(err.response?.data?.message || 'No connection. Tell the manager to print the bill.');
      setAskBill(false);
    } finally {
      sending.current = false;
      setLoading(false);
    }
  };

  // The same function on every draw (so dish cards don't redraw), always using the current cart
  const latestUpdateQty = useRef(updateQty);
  useEffect(() => { latestUpdateQty.current = updateQty; });
  const changeDishQty = useCallback((name, delta) => latestUpdateQty.current(name, delta), []);

  const openNote = (item) => {
    setNoteModal(item.name);
    setNoteText(item.notes || '');
  };

  const saveNote = () => {
    setCart(prev => prev.map(c => c.name === noteModal ? { ...c, notes: noteText } : c));
    setNoteModal(null);
  };

  const cartTotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);

  // A different cart is a different send
  useEffect(() => { sendKey.current = newSendKey(); }, [cart]);

  const handleSubmit = async () => {
    if (cart.length === 0) { toast.error('Add at least one item'); return; }
    if (sending.current) return;
    sending.current = true;
    setLoading(true);
    try {
      if (existingOrder) {
        await axios.put(`/api/orders/${existingOrder._id}`, { items: cart, ...(table.forTable ? { forTable: table.forTable } : {}) });
        toast.success('Order updated & sent to kitchen!');
      } else {
        await axios.post('/api/orders', {
          tableId: table._id,
          tableNumber: table.tableNumber,
          ...(table.forTable ? { forTable: table.forTable } : {}),
          items: cart,
          requestKey: sendKey.current,
          customerCount: table.customerCount || 1,
          ...(table.customerName ? { customerName: table.customerName } : {}),
        });
        toast.success('Order placed & sent to kitchen!');
      }
      onSuccess();
    } catch (err) {
      if (!err.response) {
        // No answer (signal dropped): the order may have reached the kitchen. Reload the table's
        // order so sending again only adds what is missing.
        toast.error('No connection. Check the network and tap Send again. Nothing will be sent twice.');
        try {
          const r = await axios.get('/api/orders?active=true');
          const found = r.data.find(o => o.tableNumber === table.tableNumber);
          if (found && canOpenOrder(found, user)) setExistingOrder(found);
        } catch { /* still offline: the request key prevents a duplicate */ }
      } else {
        toast.error(err.response?.data?.message || 'Error placing order');
      }
    } finally {
      sending.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ alignItems: 'stretch', padding: 0 }}>
      <div className="order-modal-flex" style={{ display: 'flex', width: '100%', height: '100vh', background: 'white', position: 'relative' }}>
        {/* Left: Menu */}
        <div className="order-modal-menu" style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRight: '1px solid #E2E8F0', overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E8F0', background: 'white' }}>
            <div className="flex-between">
              <h2 style={{ fontFamily: 'Inter', fontSize: '1.1rem', fontWeight: 700 }}>
                Menu — Table {[table.tableNumber, ...(table.joined || [])].map(tableLabel).join(' + ')}
                {table.joined?.length > 0 && (
                  <span className="badge badge-orange" style={{ marginLeft: 8, fontSize: 11 }}>
                    Ordering for {tableLabel(table.forTable || table.tableNumber)}
                  </span>
                )}
                {table.customerCount && <span className="text-muted text-sm" style={{ marginLeft: 8 }}>({table.customerCount} guests)</span>}
              </h2>
              <button className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
            </div>
            <div style={{ marginTop: 12 }}>
              <input className="form-input" placeholder="Search dish or code (e.g. 035)..." value={search}
                onChange={e => setSearch(e.target.value)} style={{ marginBottom: 10 }} />
              
              {/* Diet filter pills */}
              <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                <button
                  type="button"
                  onClick={() => setDietFilter(dietFilter === 'VEG' ? 'ALL' : 'VEG')}
                  className="btn btn-sm"
                  style={{
                    fontSize: 11,
                    padding: '3px 9px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    border: dietFilter === 'VEG' ? '2px solid #10B981' : '1px solid #CBD5E1',
                    background: dietFilter === 'VEG' ? '#ECFDF5' : 'white',
                    color: dietFilter === 'VEG' ? '#065F46' : '#475569',
                    fontWeight: dietFilter === 'VEG' ? 700 : 500
                  }}
                >
                  <VegBadge isVeg={true} size={13} /> Veg
                </button>
                <button
                  type="button"
                  onClick={() => setDietFilter(dietFilter === 'NON_VEG' ? 'ALL' : 'NON_VEG')}
                  className="btn btn-sm"
                  style={{
                    fontSize: 11,
                    padding: '3px 9px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    border: dietFilter === 'NON_VEG' ? '2px solid #EF4444' : '1px solid #CBD5E1',
                    background: dietFilter === 'NON_VEG' ? '#FEF2F2' : 'white',
                    color: dietFilter === 'NON_VEG' ? '#991B1B' : '#475569',
                    fontWeight: dietFilter === 'NON_VEG' ? 700 : 500
                  }}
                >
                  <VegBadge isVeg={false} size={13} /> Non-Veg
                </button>
              </div>

              <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                {categoryTabs.map(cat => (
                  <button key={cat} onClick={() => setActiveCategory(cat)}
                    className={`btn btn-sm ${activeCategory === cat ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{cat}</button>
                ))}
              </div>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
            {menuLoading ? <SkeletonCards count={9} height={132} label="Loading menu…" /> : (<>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
              {filtered.map(item => (
                <DishCard key={item._id} item={item} quantity={cart.find(c => c.name === item.name)?.quantity || 0}
                  codeHit={isExactCode(item, search)} color={categoryColor(item.category)} onAdd={addToCart} onQty={changeDishQty} />
              ))}
            </div>
            {filtered.length === 0 && <div className="empty-state"><p>No items found</p></div>}
            </>)}
          </div>
        </div>

        {/* Floating mobile cart bar — shown only on small screens via CSS */}
        {cart.length > 0 && (
          <button className="mobile-cart-bar" onClick={() => setMobileCartOpen(true)}>
            <span>{cart.length} item{cart.length > 1 ? 's' : ''}</span>
            <span>View Cart · ₹{cartTotal + Math.round(cartTotal * gstRate / 100)} ▲</span>
          </button>
        )}

        {/* Backdrop for mobile cart sheet */}
        {mobileCartOpen && <div className="sidebar-backdrop mobile-cart-backdrop" onClick={() => setMobileCartOpen(false)} />}

        {/* Right: Cart */}
        <div className={`order-modal-cart ${mobileCartOpen ? 'open' : ''}`} style={{ width: 340, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E8F0' }}>
            <div className="flex-between">
              <h3 style={{ fontFamily: 'Inter', fontWeight: 700, fontSize: '1rem' }}>
                Order Cart <span className="text-muted text-sm">({cart.length} items)</span>
              </h3>
              <button className="btn btn-ghost btn-sm mobile-cart-close" onClick={() => setMobileCartOpen(false)}><XIcon size={16} /></button>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
            {orderLoading ? (
              <Loader compact label="Loading order…" />
            ) : cart.length === 0 ? (
              <div className="empty-state" style={{ padding: '40px 20px' }}>
                <div className="icon"><ShoppingCartIcon size={40} strokeWidth={1.5} /></div>
                <p className="text-sm">No items added yet.<br />Select from menu.</p>
              </div>
            ) : (
              cart.map(item => (
                <div key={item.name} className="cart-item" style={{ padding: '10px 0' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>
                      {item.name}
                      {readyQty(item.name) > 0 && (
                        <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: '#fff', background: '#38A169', borderRadius: 4, padding: '1px 6px', verticalAlign: 'middle' }}>
                          ✅ {readyQty(item.name) < sentQty(item.name) ? `${readyQty(item.name)} of ${sentQty(item.name)} ready` : 'Ready'}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: '#718096' }}>₹{item.price} each</div>
                    {item.notes && (
                      <div style={{ fontSize: 11, color: '#FF6B35', fontStyle: 'italic', marginTop: 2 }}>
                        {item.notes}
                      </div>
                    )}
                    <button onClick={() => openNote(item)} style={{ fontSize: 11, color: '#3182ce', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 0', marginTop: 2 }}>
                      {item.notes ? 'Edit note' : '+ Add note'}
                    </button>
                    {sentQty(item.name) > 0 && (cancelQty(item.name) > 0 ? (
                      <button onClick={() => setCancelTarget({ dish: { name: item.name, maxQuantity: cancelQty(item.name) } })}
                        style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#E53E3E', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 0' }}>
                        Cancel
                      </button>
                    ) : (
                      <div style={{ fontSize: 10.5, color: '#A0AEC0', marginTop: 2 }}>Served · only admin / manager can cancel</div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                    <div className="qty-control">
                      <button className="qty-btn" style={{ width: 24, height: 24 }} onClick={() => updateQty(item.name, -1)}>−</button>
                      <span className="qty-num" style={{ fontSize: 13 }}>{item.quantity}</span>
                      <button className="qty-btn" style={{ width: 24, height: 24 }} onClick={() => updateQty(item.name, 1)}>+</button>
                    </div>
                    <strong style={{ fontSize: 13, color: '#FF6B35' }}>₹{item.price * item.quantity}</strong>
                  </div>
                </div>
              ))
            )}
          </div>

          <div style={{ padding: 16, borderTop: '1px solid #E2E8F0' }}>
            <div className="flex-between" style={{ marginBottom: 8, fontSize: 13 }}>
              <span className="text-muted">Subtotal</span><span>₹{cartTotal}</span>
            </div>
            {gstRate > 0 && (
              <div className="flex-between" style={{ marginBottom: 12, fontSize: 13 }}>
                <span className="text-muted">GST ({gstRate}%)</span><span>₹{Math.round(cartTotal * gstRate / 100)}</span>
              </div>
            )}
            <div className="flex-between font-bold" style={{ fontSize: '1rem', marginBottom: 16 }}>
              <span>Total</span><span style={{ color: '#FF6B35' }}>₹{cartTotal + Math.round(cartTotal * gstRate / 100)}</span>
            </div>
            <button className="btn btn-primary w-full btn-lg" onClick={handleSubmit} disabled={loading || orderLoading || cart.length === 0}>
              {loading ? 'Sending...' : existingOrder ? 'Update Order' : 'Send to Kitchen'}
            </button>
            {existingOrder && existingOrder.orderType !== 'takeaway' && (
              <button type="button" className="btn btn-ghost w-full" style={{ marginTop: 8, color: '#9C4221', borderColor: '#DD6B20', fontWeight: 700 }}
                onClick={openAskBill} disabled={loading || existingOrder.billRequested}>
                {existingOrder.billRequested ? 'Bill requested' : 'Send for Bill'}
              </button>
            )}
            {existingOrder && canCancelAll && (
              <button className="btn btn-ghost w-full" style={{ marginTop: 8, color: '#E53E3E' }} onClick={() => setCancelTarget({ wholeOrder: true })}>
                Cancel whole order
              </button>
            )}
          </div>
        </div>
      </div>

      {cancelTarget && existingOrder && (
        <CancelDishModal order={existingOrder} dish={cancelTarget.dish} wholeOrder={Boolean(cancelTarget.wholeOrder)}
          onClose={() => setCancelTarget(null)} onDone={afterCancel} />
      )}

      {askBill && (
        <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => !loading && setAskBill(false)}>
          <div className="modal" role="dialog" aria-label="Send for Bill" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3>Send for Bill</h3></div>
            <div className="modal-body">
              <p>Are you sure you want to bill table <strong>{[table.tableNumber, ...(table.joined || [])].map(tableLabel).join(' + ')}</strong>?</p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setAskBill(false)} disabled={loading}>No</button>
              <button className="btn btn-primary" onClick={sendForBill} disabled={loading}>{loading ? 'Sending...' : 'Yes'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Note modal */}
      {noteModal && (
        <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => setNoteModal(null)}>
          <div className="modal" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Special Instructions</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setNoteModal(null)}><XIcon size={16} /></button>
            </div>
            <div className="modal-body">
              <p className="text-sm text-muted" style={{ marginBottom: 12 }}>For: <strong>{noteModal}</strong></p>
              <textarea className="form-textarea" placeholder="e.g. Extra spicy, No onion, Less oil, Jain preparation..."
                value={noteText} onChange={e => setNoteText(e.target.value)} style={{ height: 100 }} autoFocus />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {['Extra spicy', 'Less spicy', 'No onion', 'Less oil', 'Less salt', 'Jain preparation', 'Pack separately', 'Well done'].map(s => (
                  <button key={s} className="btn btn-ghost btn-sm" style={{ fontSize: 11 }}
                    onClick={() => setNoteText(p => p ? p + ', ' + s : s)}>{s}</button>
                ))}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => { setNoteText(''); setNoteModal(null); }}>Clear</button>
              <button className="btn btn-primary" onClick={saveNote}>Save Note</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}