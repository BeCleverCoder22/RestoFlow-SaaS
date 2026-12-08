import React, { useEffect, useState } from 'react';
import { History, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { AuditLog } from '../types';
import { formatDateTime } from '../utils/format';

export const AuditLogsView: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    api<{ logs: AuditLog[] }>('/audit-logs')
      .then((r) => setLogs(r.logs))
      .catch(() => {});
  }, []);

  const visible = filter.trim()
    ? logs.filter(
        (l) =>
          l.action.toLowerCase().includes(filter.toLowerCase()) ||
          l.user_name.toLowerCase().includes(filter.toLowerCase()) ||
          l.entity_type.toLowerCase().includes(filter.toLowerCase())
      )
    : logs;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-orange-600" /> Journal d’audit & Traçabilité
          </h2>
          <p className="text-sm text-slate-500">
            Historique sécurisé des connexions, paiements, remboursements, stocks, devises et livraisons
          </p>
        </div>
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filtrer action ou utilisateur..."
          className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm w-full sm:w-64"
        />
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-3 px-4">Date & Heure</th>
                <th className="py-3 px-4">Utilisateur</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Entité</th>
                <th className="py-3 px-4">Détails</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 text-xs">
                    <History className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    Aucun événement enregistré.
                  </td>
                </tr>
              ) : (
                visible.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(l.created_at)}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{l.user_name || 'Système'}</td>
                    <td className="py-2.5 px-4">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                        {l.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {l.entity_type} {l.entity_id ? `(${l.entity_id})` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-mono text-slate-500 max-w-xs truncate">{l.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
