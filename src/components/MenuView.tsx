import React, { useEffect, useState } from 'react';
import { Edit3, FolderPlus, Plus, Trash2, UtensilsCrossed, X } from 'lucide-react';
import { api } from '../api';
import type { Category, Ingredient, Product, ProductOption } from '../types';
import { formatMoney } from '../utils/format';

interface MenuViewProps {
  currency: string;
}

interface RecipeRow {
  product_id: string;
  ingredient_id: string;
  ingredient_name: string;
  unit: string;
  quantity_used: number;
}

export const MenuView: React.FC<MenuViewProps> = ({ currency }) => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [catFilter, setCatFilter] = useState('all');

  // Form catégorie
  const [showCatForm, setShowCatForm] = useState(false);
  const [catName, setCatName] = useState('');
  const [catColor, setCatColor] = useState('#ea580c');

  // Form création / édition produit
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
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
  const [pVariants, setPVariants] = useState<ProductOption[]>([]);
  const [pAddons, setPAddons] = useState<ProductOption[]>([]);
  const [pRecipe, setPRecipe] = useState<Array<{ ingredient_id: string; quantity_used: number }>>([]);

  const loadMenu = async () => {
    const [res, ingRes] = await Promise.all([
      api<{ categories: Category[]; products: Product[]; recipes: RecipeRow[] }>('/menu'),
      api<{ ingredients: Ingredient[] }>('/ingredients').catch(() => ({ ingredients: [] })),
    ]);
    setCategories(res.categories);
    setProducts(res.products);
    setRecipes(res.recipes);
    setIngredients(ingRes.ingredients);
    if (!pCat && res.categories.length > 0) setPCat(res.categories[0].id);
  };

  useEffect(() => {
    loadMenu().catch(() => {});
  }, []);

  const resetProductForm = () => {
    setEditingProdId(null);
    setPName('');
    setPDesc('');
    setPPrice(14);
    setPCost(3.5);
    setPTax(10);
    setPPrep(10);
    setPStation('cuisine');
    setPAllergens('');
    setPVariants([]);
    setPAddons([]);
    setPRecipe([]);
  };

  const openEditProduct = (p: Product) => {
    setEditingProdId(p.id);
    setPName(p.name);
    setPCat(p.category_id);
    setPDesc(p.description || '');
    setPPrice(p.price);
    setPCost(p.cost_price);
    setPTax(p.tax_rate);
    setPPrep(p.prep_time_min);
    setPStation(p.station);
    setPAllergens(p.allergens || '');
    try {
      setPVariants(JSON.parse(p.variants_json || '[]'));
    } catch {
      setPVariants([]);
    }
    try {
      setPAddons(JSON.parse(p.addons_json || '[]'));
    } catch {
      setPAddons([]);
    }
    setPRecipe(
      recipes
        .filter((r) => r.product_id === p.id)
        .map((r) => ({ ingredient_id: r.ingredient_id, quantity_used: r.quantity_used }))
    );
    setShowProdForm(true);
  };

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

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      category_id: pCat,
      name: pName,
      description: pDesc,
      price: pPrice,
      cost_price: pCost,
      tax_rate: pTax,
      prep_time_min: pPrep,
      station: pStation,
      allergens: pAllergens,
      variants: pVariants.filter((v) => v.name.trim()),
      addons: pAddons.filter((a) => a.name.trim()),
      recipe: pRecipe.filter((r) => r.ingredient_id && r.quantity_used > 0),
      available: true,
    };

    if (editingProdId) {
      await api(`/products/${editingProdId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await api('/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }

    resetProductForm();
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
          <h2 className="text-2xl font-extrabold text-slate-900">Menus, Produits, Variantes & Recettes</h2>
          <p className="text-sm text-slate-500">
            Gérez votre carte ({currency}), fiches recettes, variantes/suppléments et disponibilités en service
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
            onClick={() => {
              resetProductForm();
              setShowProdForm((v) => !v);
            }}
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
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold">
            Créer
          </button>
        </form>
      )}

      {showProdForm && (
        <form onSubmit={saveProduct} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-slate-900">
              {editingProdId ? 'Modifier le produit' : 'Ajouter un produit à la carte'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowProdForm(false);
                resetProductForm();
              }}
              className="p-1.5 rounded-lg bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Nom du produit *</label>
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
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
              <label className="block text-xs font-bold text-slate-600 mb-1">Prix TTC ({currency})</label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={pPrice}
                onChange={(e) => setPPrice(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Coût matière HT ({currency})</label>
              <input
                type="number"
                step="any"
                min="0"
                value={pCost}
                onChange={(e) => setPCost(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Poste</label>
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
              <input
                type="number"
                step="0.5"
                min="0"
                value={pTax}
                onChange={(e) => setPTax(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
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
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-xs font-bold text-slate-600 mb-1">Description</label>
              <input
                type="text"
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          {/* Variantes, Suppléments & Fiche recette */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Variantes (ex: Taille M/L)</span>
                <button
                  type="button"
                  onClick={() => setPVariants((v) => [...v, { name: '', price_delta: 0 }])}
                  className="text-xs font-bold text-orange-600"
                >
                  + Variante
                </button>
              </div>
              {pVariants.map((v, idx) => (
                <div key={idx} className="flex gap-1.5">
                  <input
                    type="text"
                    value={v.name}
                    onChange={(e) =>
                      setPVariants((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                    }
                    placeholder="Nom variante"
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                  <input
                    type="number"
                    step="any"
                    value={v.price_delta}
                    onChange={(e) =>
                      setPVariants((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, price_delta: Number(e.target.value) } : x))
                      )
                    }
                    placeholder="+Prix"
                    className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setPVariants((prev) => prev.filter((_, i) => i !== idx))}
                    className="px-2 text-rose-600 text-xs"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Suppléments (ex: Extra fromage)</span>
                <button
                  type="button"
                  onClick={() => setPAddons((a) => [...a, { name: '', price_delta: 0 }])}
                  className="text-xs font-bold text-orange-600"
                >
                  + Supplément
                </button>
              </div>
              {pAddons.map((a, idx) => (
                <div key={idx} className="flex gap-1.5">
                  <input
                    type="text"
                    value={a.name}
                    onChange={(e) =>
                      setPAddons((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                    }
                    placeholder="Nom supplément"
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                  <input
                    type="number"
                    step="any"
                    value={a.price_delta}
                    onChange={(e) =>
                      setPAddons((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, price_delta: Number(e.target.value) } : x))
                      )
                    }
                    placeholder="+Prix"
                    className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setPAddons((prev) => prev.filter((_, i) => i !== idx))}
                    className="px-2 text-rose-600 text-xs"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Fiche recette (déduction stock)</span>
                <button
                  type="button"
                  onClick={() =>
                    ingredients[0] &&
                    setPRecipe((r) => [...r, { ingredient_id: ingredients[0].id, quantity_used: 0.1 }])
                  }
                  className="text-xs font-bold text-orange-600"
                >
                  + Ingrédient
                </button>
              </div>
              {pRecipe.map((r, idx) => (
                <div key={idx} className="flex gap-1.5">
                  <select
                    value={r.ingredient_id}
                    onChange={(e) =>
                      setPRecipe((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, ingredient_id: e.target.value } : x))
                      )
                    }
                    className="flex-1 px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    {ingredients.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name} ({ing.unit})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={r.quantity_used}
                    onChange={(e) =>
                      setPRecipe((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, quantity_used: Number(e.target.value) } : x))
                      )
                    }
                    className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setPRecipe((prev) => prev.filter((_, i) => i !== idx))}
                    className="px-2 text-rose-600 text-xs"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" className="px-6 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold">
              {editingProdId ? 'Enregistrer les modifications' : 'Ajouter à la carte'}
            </button>
          </div>
        </form>
      )}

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
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleProducts.map((p) => {
                const cat = catMap[p.category_id];
                const ht = p.price / (1 + p.tax_rate / 100);
                const margin = ht > 0 ? Math.round(((ht - p.cost_price) / ht) * 100) : 0;
                const prodRecipes = recipes.filter((r) => r.product_id === p.id);
                return (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <UtensilsCrossed className="w-3.5 h-3.5 text-slate-400" />
                        {p.name}
                      </div>
                      {p.description && <div className="text-xs text-slate-500">{p.description}</div>}
                      {prodRecipes.length > 0 && (
                        <div className="text-[11px] text-blue-700 mt-0.5">
                          Recette : {prodRecipes.map((r) => `${r.quantity_used}${r.unit} ${r.ingredient_name}`).join(', ')}
                        </div>
                      )}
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
                    <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditProduct(p)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-orange-600 hover:bg-orange-50"
                        title="Modifier"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteProduct(p.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Supprimer"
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
