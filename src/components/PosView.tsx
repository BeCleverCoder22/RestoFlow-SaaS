import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Truck,
  User,
  Utensils,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { Category, DeliveryZone, Order, Product, ProductOption, TableItem } from '../types';
import { formatMoney } from '../utils/format';

interface CartLine {
  product: Product;
  quantity: number;
  notes: string;
  variant_name: string;
  addons: ProductOption[];
  unitPrice: number;
}

interface PosViewProps {
  currency: string;
  canPay: boolean;
  preselectedTableId?: string | null;
  onOrderCreatedOrUpdated: (order?: Order, openPaymentModal?: boolean) => void;
  onRequireUpgrade: (message: string) => void;
}

export const PosView: React.FC<PosViewProps> = ({
  currency,
  canPay,
  preselectedTableId,
  onOrderCreatedOrUpdated,
  onRequireUpgrade,
}) => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tables, setTables] = useState<TableItem[]>([]);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [orderType, setOrderType] = useState<'dine_in' | 'takeaway' | 'delivery'>('dine_in');
  const [tableId, setTableId] = useState<string>(preselectedTableId || '');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryZoneId, setDeliveryZoneId] = useState('');
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [orderNotes, setOrderNotes] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [editingNoteIdx, setEditingNoteIdx] = useState<number | null>(null);

  // Modale variantes/suppléments
  const [optionModalProduct, setOptionModalProduct] = useState<Product | null>(null);
  const [chosenVariant, setChosenVariant] = useState<string>('');
  const [chosenAddons, setChosenAddons] = useState<ProductOption[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const loadPosData = async () => {
    const [menuRes, tabRes, zoneRes] = await Promise.all([
      api<{ categories: Category[]; products: Product[] }>('/menu'),
      api<{ tables: TableItem[] }>('/tables'),
      api<{ zones: DeliveryZone[] }>('/deliveries/zones').catch(() => ({ zones: [] })),
    ]);
    setCategories(menuRes.categories.filter((c) => c.active === 1));
    setProducts(menuRes.products);
    setTables(tabRes.tables);
    setZones(zoneRes.zones.filter((z) => z.active === 1));
    if (preselectedTableId) {
      setOrderType('dine_in');
      setTableId(preselectedTableId);
    } else if (!tableId && tabRes.tables.length > 0) {
      const firstFree = tabRes.tables.find((t) => t.status === 'free') || tabRes.tables[0];
      setTableId(firstFree.id);
    }
  };

  useEffect(() => {
    loadPosData().catch(() => {});
  }, [preselectedTableId]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (selectedCat !== 'all' && p.category_id !== selectedCat) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
      }
      return true;
    });
  }, [products, selectedCat, search]);

  const selectedTable = tables.find((t) => t.id === tableId);
  const appendToExistingOrderId =
    orderType === 'dine_in' && selectedTable?.status === 'occupied' && selectedTable.current_order_id
      ? selectedTable.current_order_id
      : null;

  const parseOptions = (jsonStr?: string): ProductOption[] => {
    if (!jsonStr) return [];
    try {
      const arr = JSON.parse(jsonStr);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  };

  const pushCartLine = (product: Product, variantName: string, addons: ProductOption[]) => {
    const variants = parseOptions(product.variants_json);
    const varDelta = variants.find((v) => v.name === variantName)?.price_delta ?? 0;
    const addonsDelta = addons.reduce((acc, a) => acc + Number(a.price_delta || 0), 0);
    const unitPrice = product.price + varDelta + addonsDelta;

    setCart((prev) => {
      const addonKey = addons.map((a) => a.name).sort().join(',');
      const idx = prev.findIndex(
        (l) =>
          l.product.id === product.id &&
          l.notes === '' &&
          l.variant_name === variantName &&
          l.addons.map((a) => a.name).sort().join(',') === addonKey
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { product, quantity: 1, notes: '', variant_name: variantName, addons, unitPrice }];
    });
  };

  const handleProductTap = (product: Product) => {
    if (!product.available) return;
    const variants = parseOptions(product.variants_json);
    const addons = parseOptions(product.addons_json);
    if (variants.length > 0 || addons.length > 0) {
      setOptionModalProduct(product);
      setChosenVariant(variants[0]?.name ?? '');
      setChosenAddons([]);
      return;
    }
    pushCartLine(product, '', []);
  };

  const updateQty = (index: number, delta: number) => {
    setCart((prev) => {
      const next = [...prev];
      const qty = next[index].quantity + delta;
      if (qty <= 0) next.splice(index, 1);
      else next[index] = { ...next[index], quantity: qty };
      return next;
    });
  };

  const selectedZone = zones.find((z) => z.id === deliveryZoneId);
  const effectiveDeliveryFee = orderType === 'delivery' ? (selectedZone ? selectedZone.base_fee : deliveryFee) : 0;
  const cartTotal = cart.reduce((acc, l) => acc + l.unitPrice * l.quantity, 0);
  const finalTotal = cartTotal + effectiveDeliveryFee;
  const itemCount = cart.reduce((acc, l) => acc + l.quantity, 0);

  const handleSubmit = async (andPay = false) => {
    if (cart.length === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      let order: Order;
      if (appendToExistingOrderId) {
        order = await api<Order>(`/orders/${appendToExistingOrderId}/items`, {
          method: 'POST',
          body: JSON.stringify({
            items: cart.map((l) => ({
              product_id: l.product.id,
              quantity: l.quantity,
              notes: l.notes,
            })),
          }),
        });
      } else {
        order = await api<Order>('/orders', {
          method: 'POST',
          body: JSON.stringify({
            type: orderType,
            table_id: orderType === 'dine_in' ? tableId || null : null,
            customer_name: customerName,
            customer_phone: customerPhone,
            delivery_address: deliveryAddress,
            delivery_zone_id: deliveryZoneId || null,
            delivery_fee: effectiveDeliveryFee,
            notes: orderNotes,
            items: cart.map((l) => ({
              product_id: l.product.id,
              quantity: l.quantity,
              notes: l.notes,
              variant_name: l.variant_name,
              addons: l.addons,
            })),
          }),
        });
      }

      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setDeliveryAddress('');
      setOrderNotes('');
      setMobileCartOpen(false);
      setFeedback({
        type: 'ok',
        text: appendToExistingOrderId
          ? `Ajouté à ${order.order_number} et envoyé en cuisine !`
          : `Commande ${order.order_number} envoyée en cuisine !`,
      });
      await loadPosData();
      onOrderCreatedOrUpdated(order, andPay);
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        onRequireUpgrade(err.message);
      } else {
        setFeedback({ type: 'err', text: (err as Error).message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const catColorMap = Object.fromEntries(categories.map((c) => [c.id, c.color]));

  return (
    <div className="flex flex-col lg:flex-row gap-4 h-full min-h-[calc(100vh-8.5rem)]">
      {/* COLONNE GAUCHE : CATALOGUE PRODUITS TACTILE */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="bg-white rounded-2xl border border-slate-200 p-3 mb-3 space-y-3 shadow-xs">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher un plat, une boisson..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-100 border border-transparent focus:bg-white focus:border-orange-500 outline-none text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="lg:hidden px-4 py-2.5 rounded-xl bg-orange-600 text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              <ShoppingCart className="w-4 h-4" />
              Ticket ({itemCount}) • {formatMoney(finalTotal, currency)}
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCat('all')}
              className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition ${
                selectedCat === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Tout le menu
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCat(c.id)}
                className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition flex items-center gap-2 ${
                  selectedCat === c.id
                    ? 'text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                style={selectedCat === c.id ? { backgroundColor: c.color } : undefined}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: selectedCat === c.id ? '#fff' : c.color }}
                />
                {c.name}
              </button>
            ))}
          </div>
        </div>

        {feedback && (
          <div
            className={`mb-3 px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-between ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              {feedback.text}
            </span>
            <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
              Fermer
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 overflow-y-auto pr-0.5 pb-4">
          {filteredProducts.map((p) => {
            const avail = p.available === 1;
            const catColor = catColorMap[p.category_id] || '#ea580c';
            const hasOpts = parseOptions(p.variants_json).length > 0 || parseOptions(p.addons_json).length > 0;
            return (
              <button
                key={p.id}
                type="button"
                disabled={!avail}
                onClick={() => handleProductTap(p)}
                className={`relative p-3.5 rounded-2xl border text-left transition active:scale-[0.98] flex flex-col justify-between min-h-[120px] ${
                  avail
                    ? 'bg-white border-slate-200 hover:border-orange-400 hover:shadow-md'
                    : 'bg-slate-100 border-slate-200 opacity-55 cursor-not-allowed'
                }`}
              >
                <div
                  className="w-full h-1.5 rounded-full mb-2"
                  style={{ backgroundColor: avail ? catColor : '#94a3b8' }}
                />
                <div>
                  <div className="font-bold text-slate-900 text-sm leading-snug line-clamp-2">{p.name}</div>
                  {p.description && (
                    <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{p.description}</p>
                  )}
                  {hasOpts && (
                    <span className="inline-block mt-1 text-[10px] font-bold text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded">
                      Options / Suppléments
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between mt-3 pt-2 border-t border-slate-100">
                  <span className="text-base font-extrabold text-orange-600">
                    {formatMoney(p.price, currency)}
                  </span>
                  <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                    {avail ? p.station : 'Rupture'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* COLONNE DROITE : TICKET / COMMANDE */}
      <div
        className={`${
          mobileCartOpen ? 'fixed inset-0 z-50 bg-slate-900/50 flex justify-end' : 'hidden lg:flex'
        } lg:w-[390px] xl:w-[420px] shrink-0`}
      >
        <div className="w-full max-w-md lg:max-w-none bg-white lg:rounded-2xl border border-slate-200 shadow-lg flex flex-col h-full lg:h-auto lg:max-h-[calc(100vh-8.5rem)]">
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-orange-600" />
                Commande en cours
              </h3>
              <div className="flex items-center gap-2">
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="text-xs text-rose-600 hover:underline font-semibold"
                  >
                    Vider
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMobileCartOpen(false)}
                  className="lg:hidden px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold"
                >
                  Fermer
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
              {[
                { id: 'dine_in', label: 'Sur place', icon: Utensils },
                { id: 'takeaway', label: 'Emporter', icon: ShoppingCart },
                { id: 'delivery', label: 'Livraison', icon: Truck },
              ].map((t) => {
                const Icon = t.icon;
                const active = orderType === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setOrderType(t.id as 'dine_in' | 'takeaway' | 'delivery')}
                    className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                      active ? 'bg-white text-orange-600 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {orderType === 'dine_in' ? (
              <div>
                <select
                  value={tableId}
                  onChange={(e) => setTableId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold bg-white outline-none focus:border-orange-500"
                >
                  <option value="">Comptoir (sans table)</option>
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.zone}) —{' '}
                      {t.status === 'occupied'
                        ? `Occupée (${t.order_number || 'Ajouter suite'})`
                        : t.status === 'reserved'
                        ? 'Réservée'
                        : 'Libre'}
                    </option>
                  ))}
                </select>
                {appendToExistingOrderId && (
                  <p className="text-[11px] text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg mt-1.5 font-medium">
                    Table déjà ouverte : ajout à la commande {selectedTable?.order_number}.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Nom client"
                      className="w-full pl-8 pr-2 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:border-orange-500"
                    />
                  </div>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Téléphone"
                      className="w-full pl-8 pr-2 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
                {orderType === 'delivery' && (
                  <div className="space-y-2">
                    <div className="relative">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="Adresse & repères de livraison..."
                        className="w-full pl-8 pr-2 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:border-orange-500"
                      />
                    </div>
                    <div className="flex gap-2">
                      {zones.length > 0 && (
                        <select
                          value={deliveryZoneId}
                          onChange={(e) => setDeliveryZoneId(e.target.value)}
                          className="flex-1 px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                        >
                          <option value="">Frais manuels</option>
                          {zones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.name} ({formatMoney(z.base_fee, currency)})
                            </option>
                          ))}
                        </select>
                      )}
                      {!selectedZone && (
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={deliveryFee}
                          onChange={(e) => setDeliveryFee(Number(e.target.value))}
                          placeholder={`Frais (${currency})`}
                          className="w-28 px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            {cart.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center text-slate-400 text-sm text-center">
                <ShoppingCart className="w-10 h-10 mb-2 opacity-30" />
                Touchez les plats à gauche pour composer la commande.
              </div>
            ) : (
              cart.map((line, idx) => (
                <div key={`${line.product.id}-${idx}`} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-sm leading-tight">
                        {line.product.name}
                        {line.variant_name ? ` (${line.variant_name})` : ''}
                      </div>
                      {line.addons.length > 0 && (
                        <div className="text-[11px] text-orange-700">
                          + {line.addons.map((a) => a.name).join(', ')}
                        </div>
                      )}
                      <div className="text-xs text-slate-500 mt-0.5">
                        {formatMoney(line.unitPrice, currency)} × {line.quantity} ={' '}
                        <strong className="text-slate-800">
                          {formatMoney(line.unitPrice * line.quantity, currency)}
                        </strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQty(idx, -1)}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 flex items-center justify-center hover:bg-slate-100"
                      >
                        {line.quantity === 1 ? <Trash2 className="w-3.5 h-3.5 text-rose-600" /> : <Minus className="w-3.5 h-3.5" />}
                      </button>
                      <span className="w-7 text-center font-extrabold text-sm">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(idx, 1)}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 flex items-center justify-center hover:bg-slate-100"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-2">
                    {editingNoteIdx === idx ? (
                      <input
                        type="text"
                        autoFocus
                        value={line.notes}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCart((prev) => prev.map((l, i) => (i === idx ? { ...l, notes: val } : l)));
                        }}
                        onBlur={() => setEditingNoteIdx(null)}
                        onKeyDown={(e) => e.key === 'Enter' && setEditingNoteIdx(null)}
                        placeholder="Ex: Saignant, sans oignons..."
                        className="w-full px-2.5 py-1 rounded-lg border border-orange-400 text-xs bg-white outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingNoteIdx(idx)}
                        className="text-[11px] text-slate-500 hover:text-orange-600 font-medium"
                      >
                        {line.notes ? `Note : "${line.notes}" (modifier)` : '+ Ajouter une note cuisine'}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-4 border-t border-slate-200 bg-slate-50/80 space-y-3 rounded-b-2xl">
            <input
              type="text"
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Note générale commande (ex: allergie, couverts...)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs outline-none focus:border-orange-500"
            />
            <div className="space-y-1 text-sm">
              {orderType === 'delivery' && (
                <div className="flex justify-between text-slate-500 text-xs">
                  <span>Frais de livraison</span>
                  <span>{formatMoney(effectiveDeliveryFee, currency)}</span>
                </div>
              )}
              <div className="flex justify-between items-center text-lg font-extrabold text-slate-900">
                <span>Total TTC</span>
                <span>{formatMoney(finalTotal, currency)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cart.length === 0 || submitting}
                onClick={() => handleSubmit(false)}
                className="py-3.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40 transition"
              >
                <Send className="w-4 h-4" />
                Envoyer cuisine
              </button>
              {canPay && (
                <button
                  type="button"
                  disabled={cart.length === 0 || submitting}
                  onClick={() => handleSubmit(true)}
                  className="py-3.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40 shadow-md shadow-orange-600/20 transition"
                >
                  <CreditCard className="w-4 h-4" />
                  Envoyer & Encaisser
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* MODALE CHOIX VARIANTES & SUPPLÉMENTS */}
      {optionModalProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-lg text-slate-900">{optionModalProduct.name}</h3>
              <button
                type="button"
                onClick={() => setOptionModalProduct(null)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {parseOptions(optionModalProduct.variants_json).length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-slate-500">Variante</div>
                <div className="grid grid-cols-2 gap-2">
                  {parseOptions(optionModalProduct.variants_json).map((v) => (
                    <button
                      key={v.name}
                      type="button"
                      onClick={() => setChosenVariant(v.name)}
                      className={`p-3 rounded-xl border-2 text-xs font-bold text-left ${
                        chosenVariant === v.name
                          ? 'border-orange-600 bg-orange-50 text-orange-800'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <div>{v.name}</div>
                      <div className="text-[11px] opacity-75">
                        {v.price_delta >= 0 ? '+' : ''}
                        {formatMoney(v.price_delta, currency)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {parseOptions(optionModalProduct.addons_json).length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-slate-500">Suppléments</div>
                <div className="space-y-1.5">
                  {parseOptions(optionModalProduct.addons_json).map((a) => {
                    const checked = chosenAddons.some((x) => x.name === a.name);
                    return (
                      <button
                        key={a.name}
                        type="button"
                        onClick={() =>
                          setChosenAddons((prev) =>
                            checked ? prev.filter((x) => x.name !== a.name) : [...prev, a]
                          )
                        }
                        className={`w-full p-2.5 rounded-xl border text-xs font-bold flex justify-between ${
                          checked
                            ? 'border-orange-600 bg-orange-50 text-orange-800'
                            : 'border-slate-200 text-slate-700'
                        }`}
                      >
                        <span>{a.name}</span>
                        <span>+{formatMoney(a.price_delta, currency)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                pushCartLine(optionModalProduct, chosenVariant, chosenAddons);
                setOptionModalProduct(null);
              }}
              className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold text-sm"
            >
              Ajouter au ticket
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
