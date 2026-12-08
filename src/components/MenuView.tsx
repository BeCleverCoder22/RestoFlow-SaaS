import React, { useEffect, useState } from 'react';
import { FolderPlus, Plus, Trash2, UtensilsCrossed } from 'lucide-react';
import { api } from '../api';
import type { Category, Product } from '../types';
import { formatMoney } from '../utils/format';

interface MenuViewProps {
  currency: string;
}

export const MenuView: React.FC<MenuViewProps> = ({ currency }) => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [catFilter, setCatFilter] = useState('all');

  // Form catégorie
  const [showCatForm, setShowCatForm] = useState(false);
  const [catName, setCatName] = useState('');
  const [catColor, setCatColor] = useState('#ea580c');

  // Form produit
  const [showProdForm, setShowProdForm] = useState(false);
  const [pName, setPName] = useState('');
  const [pCat, setPCat] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pPrice, setPPrice] = useState(14);
  const [pCost, setPCost] = useState(3.5);
  const [pTax, setPTax] = useState(10);
  const [pPrep, setPPrep] = useState(10);
  const [pStation, setPStation] = useState<'cuisine' | 'bar' | 'froid' | 'comptoir'>('cuisine');
  const [pAllergens, setPAllergens] = useState('');

  const loadMenu = async () => {
    const res = await api<{ categories: Category[]; products: Product[] }>('/menu');
    setCategories(res.categories);
    setProducts(res.products);
    if (!pCat && res.categories.length > 0) setPCat(res.categories[0].id);
  };

  useEffect(() => {
    loadMenu().catch(() => {});
  }, []);

  const createCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    await api('/categories', {
      method: 'POST',
      body: JSON.stringify({ name: catName, color: catColor, sort_order: categories.length + 1 }),
    });
    setCatName('');
    setShowCatForm(false);
    await loadMenu();
  };

  const createProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await api('/products', {
      method: 'POST',
      body: JSON.stringify({
        category_id: pCat,
        name: pName,
        description: pDesc,
        price: pPrice,
        cost_price: pCost,
        tax_rate: pTax,
        prep_time_min: pPrep,
        station: pStation,
        allergens: pAllergens,
        available: true,
      }),
    });
    setPName('');
    setPDesc('');
    setPAllergens('');
    setShowProdForm(false);
    await loadMenu();
  };

  const toggleAvailability = async (p: Product) => {
    await api(`/products/${p.id}`, {
      method: 'PUT',
      body: JSON.stringify({ available: p.available === 0 }),
    });
    await loadMenu();
  };

  const deleteProduct = async (id: string) => {
    await api(`/products/${id}`, { method: 'DELETE' });
    await loadMenu();
  };

  const catMap = Object.fromEntries(categories.map((c) => [c.id, c]));
  const visibleProducts = catFilter === 'all' ? products : products.filter((p) => p.category_id === catFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Menus, Catégories & Produits</h2>
          <p className="text-sm text-slate-500">
            Gérez votre carte, vos marges matière et activez/désactivez un plat en 1 clic pendant le service
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowCatForm((v) => !v)}
            className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-bold flex items-center gap-2 hover:bg-slate-50"
          >
            <FolderPlus className="w-4 h-4" /> Nouvelle catégorie
          </button>
          <button
            type="button"
            onClick={() => setShowProdForm((v) => !v)}
            className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold flex items-center gap-2"
          >
            <Plus className="w-4 h-4" /> Nouveau produit
          </button>
        </div>
      </div>

      {showCatForm && (
        <form
          onSubmit={createCategory}
          className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap gap-3 items-end"
        >
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-bold text-slate-600 mb-1">Nom de la catégorie</label>
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Ex: Pizzas, Cocktails..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Couleur</label>
            <input
              type="color"
              value={catColor}
              onChange={(e) => setCatColor(e.target.value)}
              className="w-12 h-10 rounded-xl border border-slate-300 cursor-pointer"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold"
          >
            Créer
          </button>
        </form>
      )}

      {showProdForm && (
        <form
          onSubmit={createProduct}
          className="bg-white p-5 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Nom du produit *</label>
            <input
              type="text"
              required
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              placeholder="Ex: Burger Classique"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Catégorie *</label>
            <select
              value={pCat}
              onChange={(e) => setPCat(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Prix de vente TTC (€)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              required
              value={pPrice}
              onChange={(e) => setPPrice(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Coût matière HT (€)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={pCost}
              onChange={(e) => setPCost(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Poste de préparation</label>
            <select
              value={pStation}
              onChange={(e) => setPStation(e.target.value as typeof pStation)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="cuisine">Cuisine chaude</option>
              <option value="froid">Froid / Entrées</option>
              <option value="bar">Bar / Boissons</option>
              <option value="comptoir">Comptoir</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">TVA (%)</label>
            <select
              value={pTax}
              onChange={(e) => setPTax(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value={10}>10% (Restauration)</option>
              <option value={5.5}>5,5% (Emporté / Eau)</option>
              <option value={20}>20% (Alcools)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Temps prépa (min)</label>
            <input
              type="number"
              min="1"
              value={pPrep}
              onChange={(e) => setPPrep(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Allergènes</label>
            <input
              type="text"
              value={pAllergens}
              onChange={(e) => setPAllergens(e.target.value)}
              placeholder="Gluten, Lait..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-bold text-slate-600 mb-1">Description</label>
            <input
              type="text"
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
              placeholder="Ingrédients clés, accompagnement..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800"
            >
              Ajouter à la carte
            </button>
          </div>
        </form>
      )}

      {/* Filtre catégories */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setCatFilter('all')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
            catFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          Tous ({products.length})
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCatFilter(c.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 ${
              catFilter === c.id ? 'text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
            style={catFilter === c.id ? { backgroundColor: c.color } : undefined}
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: catFilter === c.id ? '#fff' : c.color }}
            />
            {c.name}
          </button>
        ))}
      </div>

      {/* Tableau des produits */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-3 px-4">Produit</th>
                <th className="py-3 px-4">Catégorie</th>
                <th className="py-3 px-4">Poste</th>
                <th className="py-3 px-4 text-right">Prix TTC</th>
                <th className="py-3 px-4 text-right">Coût / Marge</th>
                <th className="py-3 px-4 text-center">Disponibilité</th>
                <th className="py-3 px-4 text-right">Supprimer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleProducts.map((p) => {
                const cat = catMap[p.category_id];
                const ht = p.price / (1 + p.tax_rate / 100);
                const margin = ht > 0 ? Math.round(((ht - p.cost_price) / ht) * 100) : 0;
                return (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <UtensilsCrossed className="w-3.5 h-3.5 text-slate-400" />
                        {p.name}
                      </div>
                      {p.description && <div className="text-xs text-slate-500">{p.description}</div>}
                    </td>
                    <td className="py-3 px-4">
                      {cat && (
                        <span
                          className="text-xs font-bold px-2.5 py-1 rounded-full text-white"
                          style={{ backgroundColor: cat.color }}
                        >
                          {cat.name}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs uppercase font-semibold text-slate-600">{p.station}</td>
                    <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                      {formatMoney(p.price, currency)}
                    </td>
                    <td className="py-3 px-4 text-right text-xs">
                      <span className="text-slate-500">{formatMoney(p.cost_price, currency)}</span>
                      <span className="ml-1.5 font-bold text-emerald-700">({margin}%)</span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => toggleAvailability(p)}
                        className={`px-3 py-1 rounded-full text-xs font-bold transition ${
                          p.available
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-rose-100 text-rose-800 hover:bg-rose-200'
                        }`}
                      >
                        {p.available ? 'Disponible' : 'Rupture (86)'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => deleteProduct(p.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
