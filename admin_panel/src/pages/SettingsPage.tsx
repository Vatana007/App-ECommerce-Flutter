import { useEffect, useState, type FormEvent } from 'react';
import { Activity, Save } from 'lucide-react';
import { TableSkeleton } from '../components/ui/StateViews';
import { useToast } from '../context/ToastContext';
import {
  fetchAdminSettings,
  fetchAuditLogs,
  updateAdminSettings,
} from '../services/api';
import type { AuditLogEntry } from '../types';

export function SettingsPage() {
  const { pushToast } = useToast();
  const [storeName, setStoreName] = useState('ភោជនីយដ្ឋាន ភូមិយើង (Phum Yeung)');
  const [exchangeRate, setExchangeRate] = useState('4100');
  const [khqrAccount, setKhqrAccount] = useState('phum_yeung@aclb');
  const [merchantName, setMerchantName] = useState('Phum Yeung Restaurant');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [s, logs] = await Promise.all([
          fetchAdminSettings(),
          fetchAuditLogs(),
        ]);
        setStoreName(s.storeName);
        setExchangeRate(String(s.exchangeRateKhr));
        setKhqrAccount(s.khqrAccount);
        setMerchantName(s.merchantName);
        setAuditLogs(logs);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateAdminSettings({
        storeName,
        exchangeRateKhr: Number(exchangeRate) || 4100,
        khqrAccount,
        merchantName,
      });
      const logs = await fetchAuditLogs();
      setAuditLogs(logs);
      pushToast({
        variant: 'success',
        title: 'Settings saved to Firestore',
        description: 'Store preferences & KHQR config updated.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save settings',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <TableSkeleton rows={4} />;

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <h1 className="page-title">System Settings &amp; Security Audit</h1>
        <p className="page-subtitle">
          Super Admin exclusive route — persisted in Firestore settings/store &amp; admin_audit_logs
        </p>
      </div>

      <form className="card" onSubmit={(e) => void handleSave(e)} style={{ display: 'grid', gap: 16 }}>
        <h2 className="section-heading">Restaurant &amp; Currency</h2>

        <div className="field">
          <label className="field-label">Restaurant Display Name</label>
          <input
            className="input"
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className="field">
            <label className="field-label">USD → KHR Rate</label>
            <input
              type="number"
              className="input tabular-nums"
              value={exchangeRate}
              onChange={(e) => setExchangeRate(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label">Bakong Merchant ID</label>
            <input
              className="input"
              value={khqrAccount}
              onChange={(e) => setKhqrAccount(e.target.value)}
            />
          </div>
        </div>

        <div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={16} />
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </form>

      {/* Security Audit Log Table */}
      <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <Activity size={17} style={{ color: 'var(--accent-primary)' }} />
          <div>
            <h2 className="section-heading">Security Audit Logs</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Latest admin logins, role updates, payment confirmations, and catalog mutations
            </p>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                    No audit events recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.slice(0, 15).map((log) => (
                  <tr key={log.id}>
                    <td className="tabular-nums" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{log.actorEmail}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{log.actorRole}</div>
                    </td>
                    <td>
                      <span className="badge badge-neutral">{log.action}</span>
                    </td>
                    <td className="tabular-nums" style={{ fontSize: '0.84rem' }}>
                      {log.targetId || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
