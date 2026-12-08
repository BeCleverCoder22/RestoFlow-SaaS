import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CheckCircle2, Lock, Package, Plus, Truck } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Ingredient, PurchaseOrder, StockMovement, Supplier } from '../types';
import { formatDateTime, formatMoney } from '../utils/format';

interface InventorySuppliersViewProps {
  currency: string;
  canViewSuppliers: boolean;
  onRequireUpgrade: (msg: string) => void;
}

export const InventorySuppliersView: React.FC<InventorySuppliersViewProps> = ({
  currency,
  canViewSuppliers,
  onRequireUpgrade,
}) => {
  const [subTab, setSubTab] = useState<'stock' | 'suppliers'>('stock');
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [alerts, setAlerts] = useState<Ingredient[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [upgradePrompt, setUpgradePrompt] = useState<string | null>(null);

  // Form nouvel ingrédient
  const [showNewIng, setShowNewIng] = useState(false);
  const [ingName, setIngName] = useState('');
  const [ingCat, setIngCat] = useState('Légumes');
  const [ingUnit, setIngUnit] = useState('kg');
  const [ingStock, setIngStock] = useState(10);
  const [ingMin, setIngMin] = useState(3);
  const [ingCost, setIngCost] = useState(4.5);

  // Form nouveau fournisseur
  const [showNewSup, setShowNewSup] = useState(false);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supCat, setSupCat] = useState('Frais & Primeurs');

  // Form nouveau bon d'approvisionnement
  const [showNewPo, setShowNewPo] = useState(false);
  const [poSupId, setPoSupId] = useState('');
  const [poIngId, setPoIngId] = useState('');
  const [poQty, setPoQty] = useState(10);

  const loadAll = async () => {
    const stockRes = await api<{ ingredients: Ingredient[]; alerts: Ingredient[]; movements: StockMovement[] }>(
      '/ingredients'
    );
    setIngredients(stockRes.ingredients);
    setAlerts(stockRes.alerts);
    setMovements(stockRes.movements);
    if (!poIngId && stockRes.ingredients.length > 0) setPoIngId(stockRes.ingredients[0].id);

    if (canViewSuppliers) {
      try {
        const supRes = await api<{ suppliers: Supplier[]; purchaseOrders: PurchaseOrder[] }>('/suppliers');
        setSuppliers(supRes.suppliers);
        setPurchaseOrders(supRes.purchaseOrders);
        if (!poSupId && supRes.suppliers.length > 0) setPoSupId(supRes.suppliers[0].id);
        setUpgradePrompt(null);
      } catch (err) {
        if (err instanceof ApiError && err.status === 402) {
          setUpgradePrompt(err.message);
        }
      }
    }
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, [canViewSuppliers]);

  const adjustStock = async (ingId: string, type: 'in' | 'out' | 'waste', quantity: number, reason: string) => {
    await api(`/ingredients/${ingId}/adjust`, {
      method: 'POST',
      body: JSON.stringify({ type, quantity, reason }),
    });
    await loadAll();
  };

  const createIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/ingredients', {
        method: 'POST',
        body: JSON.stringify({
          name: ingName,
          category: ingCat,
          unit: ingUnit,
          current_stock: ingStock,
          min_stock: ingMin,
          unit_cost: ingCost,
        }),
      });
      setIngName('');
      setShowNewIng(false);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) onRequireUpgrade(err.message);
    }
  };

  const createSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: supName,
          contact_name: supContact,
          phone: supPhone,
          email: supEmail,
          category: supCat,
        }),
      });
      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupEmail('');
      setShowNewSup(false);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) onRequireUpgrade(err.message);
    }
  };

  const createPo = async (e: React.FormEvent) => {
    e.preventDefault();
    const ing = ingredients.find((i) => i.id === poIngId);
    if (!ing || !poSupId) return;
    await api('/purchase-orders', {
      method: 'POST',
      body: JSON.stringify({
        supplier_id: poSupId,
        expected_date: new Date().toISOString().slice(0, 10),
        notes: 'Réapprovisionnement rapide',
        items: [{ ingredient_id: ing.id, quantity: poQty, unit_cost: ing.unit_cost }],
      }),
    });
    setShowNewPo(false);
    await loadAll();
  };

  const receivePo = async (id: string) => {
    await api(`/purchase-orders/${id}/receive`, { method: 'PATCH' });
    await loadAll();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Stocks, Alertes & Fournisseurs</h2>
          <p className="text-sm text-slate-500">
            Contrôle des ingrédients en temps réel, alertes de rupture et réceptions fournisseurs
          </p>
        </div>

        <div className="inline-flex bg-slate-200/80 p-1 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setSubTab('stock')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
              subTab === 'stock' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Package className="w-4 h-4" />
            Stocks ({ingredients.length})
          </button>
          {canViewSuppliers && (
            <button
              type="button"
              onClick={() => setSubTab('suppliers')}
              className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${
                subTab === 'suppliers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Truck className="w-4 h-4" />
              Fournisseurs & Appros
            </button>
          )}
        </div>
      </div>

      {/* Bannière Alertes de Rupture */}
      {alerts.length > 0 && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-rose-950 text-sm">
                {alerts.length} alerte(s) de rupture ou stock critique
              </h3>
              <p className="text-xs text-rose-800 mt-0.5">
                {alerts.map((a) => `${a.name} (${a.current_stock} ${a.unit} / min ${a.min_stock})`).join(' • ')}
              </p>
            </div>
          </div>
          {canViewSuppliers && !upgradePrompt && (
            <button
              type="button"
              onClick={() => {
                setSubTab('suppliers');
                setShowNewPo(true);
              }}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shrink-0"
            >
              Commander réassort
            </button>
          )}
        </div>
      )}

      {subTab === 'stock' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowNewIng((v) => !v)}
              className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Nouvel ingrédient
            </button>
          </div>

          {showNewIng && (
            <form
              onSubmit={createIngredient}
              className="bg-white p-4 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Ingrédient *</label>
                <input
                  type="text"
                  required
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Catégorie</label>
                <input
                  type="text"
                  value={ingCat}
                  onChange={(e) => setIngCat(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Unité</label>
                <select
                  value={ingUnit}
                  onChange={(e) => setIngUnit(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="kg">kg</option>
                  <option value="L">L</option>
                  <option value="unité">unité</option>
                  <option value="g">g</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Stock actuel</label>
                <input
                  type="number"
                  step="0.1"
                  value={ingStock}
                  onChange={(e) => setIngStock(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Seuil alerte</label>
                <input
                  type="number"
                  step="0.1"
                  value={ingMin}
                  onChange={(e) => setIngMin(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <button type="submit" className="py-2.5 px-4 rounded-xl bg-slate-900 text-white text-sm font-bold">
                Ajouter
              </button>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Ingrédient</th>
                    <th className="py-3 px-4">Catégorie</th>
                    <th className="py-3 px-4">Stock actuel</th>
                    <th className="py-3 px-4">Seuil min</th>
                    <th className="py-3 px-4 text-right">Coût unit.</th>
                    <th className="py-3 px-4 text-right">Ajustement rapide</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ingredients.map((ing) => {
                    const out = ing.current_stock <= 0;
                    const low = ing.current_stock <= ing.min_stock;
                    return (
                      <tr key={ing.id} className={out ? 'bg-rose-50/50' : low ? 'bg-amber-50/40' : ''}>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{ing.name}</div>
                          {ing.supplier_name && <div className="text-xs text-slate-500">{ing.supplier_name}</div>}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold text-slate-600">{ing.category}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-sm font-extrabold ${
                              out ? 'text-rose-700' : low ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {ing.current_stock} {ing.unit}
                          </span>
                          {out ? (
                            <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white">
                              RUPTURE
                            </span>
                          ) : low ? (
                            <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-900">
                              BAS
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {ing.min_stock} {ing.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold">
                          {formatMoney(ing.unit_cost, currency)}
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => adjustStock(ing.id, 'in', 5, 'Entrée rapide +5')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold hover:bg-emerald-200"
                          >
                            +5
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustStock(ing.id, 'out', 1, 'Sortie cuisine -1')}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustStock(ing.id, 'waste', 1, 'Perte / Casse')}
                            className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 text-xs font-bold hover:bg-rose-200"
                          >
                            Perte -1
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Derniers mouvements */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <h3 className="font-bold text-slate-900 text-sm mb-3">Derniers mouvements de stock</h3>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {movements.slice(0, 12).map((m) => (
                <div key={m.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    {m.type === 'in' ? (
                      <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4 text-rose-600" />
                    )}
                    <span className="font-bold text-slate-800">{m.ingredient_name}</span>
                    <span className="text-slate-500">• {m.reason}</span>
                  </div>
                  <div className="text-right">
                    <span className={`font-bold ${m.type === 'in' ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {m.type === 'in' ? '+' : '-'}
                      {m.quantity}
                    </span>
                    <span className="text-slate-400 ml-2">{formatDateTime(m.created_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'suppliers' && (
        <div className="space-y-5">
          {upgradePrompt ? (
            <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Lock className="w-5 h-5 text-amber-700" />
                <p className="text-sm font-semibold text-amber-900">{upgradePrompt}</p>
              </div>
              <button
                type="button"
                onClick={() => onRequireUpgrade(upgradePrompt)}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-sm font-bold shrink-0"
              >
                Passer à Pro
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewSup((v) => !v)}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-bold flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" /> Nouveau fournisseur
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewPo((v) => !v)}
                  className="px-4 py-2 rounded-xl bg-orange-600 text-white text-sm font-bold flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" /> Bon d’approvisionnement
                </button>
              </div>

              {showNewSup && (
                <form
                  onSubmit={createSupplier}
                  className="bg-white p-4 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end"
                >
                  <input
                    type="text"
                    required
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder="Nom fournisseur *"
                    className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                  <input
                    type="text"
                    value={supContact}
                    onChange={(e) => setSupContact(e.target.value)}
                    placeholder="Contact"
                    className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                  <input
                    type="text"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="Téléphone"
                    className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                  <input
                    type="email"
                    value={supEmail}
                    onChange={(e) => setSupEmail(e.target.value)}
                    placeholder="Email"
                    className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                  <input
                    type="text"
                    value={supCat}
                    onChange={(e) => setSupCat(e.target.value)}
                    placeholder="Spécialité"
                    className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                  <button type="submit" className="py-2.5 px-4 rounded-xl bg-slate-900 text-white text-sm font-bold">
                    Ajouter
                  </button>
                </form>
              )}

              {showNewPo && (
                <form
                  onSubmit={createPo}
                  className="bg-white p-4 rounded-2xl border border-orange-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Fournisseur</label>
                    <select
                      value={poSupId}
                      onChange={(e) => setPoSupId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Ingrédient à commander</label>
                    <select
                      value={poIngId}
                      onChange={(e) => setPoIngId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {ingredients.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name} (Stock: {i.current_stock} {i.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Quantité</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={poQty}
                      onChange={(e) => setPoQty(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <button type="submit" className="py-2.5 px-4 rounded-xl bg-orange-600 text-white text-sm font-bold">
                    Passer commande
                  </button>
                </form>
              )}

              {/* Annuaire fournisseurs */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {suppliers.map((s) => (
                  <div key={s.id} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-900">{s.name}</span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        Délai {s.lead_time_days}j
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-orange-600">{s.category}</div>
                    <div className="text-xs text-slate-600">
                      {s.contact_name} • {s.phone}
                    </div>
                    <div className="text-xs text-slate-500">{s.email}</div>
                  </div>
                ))}
              </div>

              {/* Bons d'approvisionnement */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-sm text-slate-900">
                  Commandes fournisseurs & Réceptions
                </div>
                <div className="divide-y divide-slate-100">
                  {purchaseOrders.map((po) => (
                    <div key={po.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900">{po.po_number}</span>
                          <span className="text-xs font-semibold text-slate-600">• {po.supplier_name}</span>
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                              po.status === 'received'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {po.status === 'received' ? 'Réceptionnée' : 'En attente de livraison'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                          {po.items.map((it) => `${it.quantity} ${it.unit} ${it.ingredient_name}`).join(' • ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-extrabold text-slate-900">{formatMoney(po.total_amount, currency)}</span>
                        {po.status !== 'received' && (
                          <button
                            type="button"
                            onClick={() => receivePo(po.id)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-4 h-4" /> Réceptionner & Mettre en stock
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
