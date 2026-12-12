import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, MapPin, Phone, RefreshCw, Search, Shield, UserCheck, UserPlus, Users } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/StateViews';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  createAdminUser,
  fetchAdminCustomers,
  fetchAdminUsers,
  updateAdminUserRole,
} from '../services/api';
import type { AdminUser, CustomerAccount, UserRole } from '../types';

type UsersTab = 'customers' | 'team';
type VerificationFilter = 'all' | 'verified' | 'unverified';

function formatJoinedDate(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString();
}

export function UsersPage({ defaultTab = 'customers' }: { defaultTab?: UsersTab }) {
  const { user: currentUser } = useAuth();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState<UsersTab>(defaultTab);
  const [customers, setCustomers] = useState<CustomerAccount[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [verifiedFilter, setVerifiedFilter] = useState<VerificationFilter>('all');

  const [inviteOpen, setInviteOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [customerItems, teamItems] = await Promise.all([
        fetchAdminCustomers(),
        fetchAdminUsers(),
      ]);
      setCustomers(customerItems);
      setUsers(teamItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load user accounts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (verifiedFilter === 'verified' && !c.isVerified) return false;
      if (verifiedFilter === 'unverified' && c.isVerified) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
      );
    });
  }, [customers, search, verifiedFilter]);

  const verifiedCount = useMemo(
    () => customers.filter((c) => c.isVerified).length,
    [customers],
  );

  const changeRole = async (userId: string, nextRole: UserRole) => {
    try {
      const updated = await updateAdminUserRole(userId, nextRole);
      setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      pushToast({
        variant: 'success',
        title: 'Role saved in Firestore',
        description: `Assigned ${nextRole}`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update role',
      });
    }
  };

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    setSaving(true);
    try {
      const created = await createAdminUser({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        password,
      });
      setUsers((prev) => [created, ...prev]);
      pushToast({ variant: 'success', title: 'Admin account created', description: created.email });
      setName('');
      setEmail('');
      setPassword('');
      setRole('staff');
      setInviteOpen(false);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Create failed',
        description: err instanceof Error ? err.message : 'Unable to create admin user',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 className="page-title">
            {activeTab === 'customers' ? 'Customer Accounts' : 'Team & Role Access (RBAC)'}
          </h1>
          <p className="page-subtitle">
            {activeTab === 'customers'
              ? 'All registered customer accounts in Firestore (customers collection)'
              : 'Live Firestore admin_users collection — protected by RoleGuard'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
          {activeTab === 'team' && (
            <button type="button" className="btn btn-primary" onClick={() => setInviteOpen(true)}>
              <UserPlus size={16} />
              Add Admin User
            </button>
          )}
        </div>
      </div>

      {/* Tab Switcher: Customer Accounts vs Admin Team */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button
          type="button"
          className={`btn btn-sm ${activeTab === 'customers' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ borderRadius: 9999 }}
          onClick={() => setActiveTab('customers')}
        >
          <Users size={15} />
          Customer Accounts
          <span className="tabular-nums" style={{ opacity: 0.8 }}>
            ({customers.length})
          </span>
        </button>
        <button
          type="button"
          className={`btn btn-sm ${activeTab === 'team' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ borderRadius: 9999 }}
          onClick={() => setActiveTab('team')}
        >
          <Shield size={15} />
          Admin Team &amp; Roles
          <span className="tabular-nums" style={{ opacity: 0.8 }}>
            ({users.length})
          </span>
        </button>
      </div>

      {activeTab === 'customers' && !loading && !error && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${verifiedFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ borderRadius: 9999 }}
              onClick={() => setVerifiedFilter('all')}
            >
              All ({customers.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${verifiedFilter === 'verified' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ borderRadius: 9999 }}
              onClick={() => setVerifiedFilter('verified')}
            >
              <CheckCircle2 size={14} />
              Verified ({verifiedCount})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${verifiedFilter === 'unverified' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ borderRadius: 9999 }}
              onClick={() => setVerifiedFilter('unverified')}
            >
              Pending OTP ({customers.length - verifiedCount})
            </button>
          </div>

          <div style={{ position: 'relative', minWidth: 250, flex: '0 1 320px' }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              type="text"
              className="input"
              style={{ paddingLeft: 36, minHeight: 38 }}
              placeholder="Search name, email, phone, address..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      )}

      {loading ? (
        <TableSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : activeTab === 'customers' ? (
        filteredCustomers.length === 0 ? (
          <EmptyState
            title="No customer accounts found"
            description={
              customers.length === 0
                ? 'No customers have registered yet.'
                : 'Try adjusting your search or verification filter.'
            }
            action={
              customers.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setSearch('');
                    setVerifiedFilter('all');
                  }}
                >
                  Reset filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Contact</th>
                  <th>Address</th>
                  <th>Orders</th>
                  <th>Status</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {customer.avatar ? (
                          <img
                            src={customer.avatar}
                            alt={customer.name}
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              objectFit: 'cover',
                              border: '1px solid var(--border-subtle)',
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              background: 'var(--bg-subtle)',
                              color: 'var(--accent-primary)',
                              display: 'grid',
                              placeItems: 'center',
                              fontWeight: 700,
                              fontSize: 13.5,
                              flexShrink: 0,
                            }}
                          >
                            {(customer.name[0] || 'C').toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div style={{ fontWeight: 600 }}>{customer.name}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            ID: {customer.id}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'grid', gap: 3, fontSize: 13 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Mail size={13} style={{ color: 'var(--text-muted)' }} />
                          {customer.email || '—'}
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <Phone size={13} style={{ color: 'var(--text-muted)' }} />
                          {customer.phone || 'No phone'}
                        </span>
                      </div>
                    </td>
                    <td style={{ color: 'var(--text-secondary)', maxWidth: 240 }}>
                      {customer.address ? (
                        <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 6 }}>
                          <MapPin size={13} style={{ color: 'var(--text-muted)', marginTop: 3, flexShrink: 0 }} />
                          <span>{customer.address}</span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <div className="tabular-nums" style={{ fontWeight: 600 }}>
                        {customer.ordersCount} {customer.ordersCount === 1 ? 'order' : 'orders'}
                      </div>
                      <div className="tabular-nums" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        ${customer.totalSpent.toFixed(2)} spent
                      </div>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          customer.isVerified ? 'badge-success' : 'badge-neutral'
                        }`}
                      >
                        <UserCheck size={12} />
                        {customer.isVerified ? 'Verified' : 'Pending OTP'}
                      </span>
                    </td>
                    <td className="tabular-nums" style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                      {formatJoinedDate(customer.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {users.map((member) => (
                <tr key={member.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>
                      {member.name}{' '}
                      {member.id === currentUser?.id && (
                        <span className="badge badge-accent" style={{ marginLeft: 6 }}>
                          You
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={{ color: 'var(--text-secondary)' }}>{member.email}</td>
                  <td>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Shield size={14} style={{ color: 'var(--accent-primary)' }} />
                      <select
                        className="select"
                        style={{ minHeight: 34, padding: '4px 10px', width: 'auto' }}
                        value={member.role}
                        disabled={member.id === currentUser?.id || currentUser?.role !== 'super_admin'}
                        onChange={(e) => void changeRole(member.id, e.target.value as UserRole)}
                        aria-label={`Role for ${member.name}`}
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="manager">Manager</option>
                        <option value="staff">Staff</option>
                      </select>
                    </div>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        member.status === 'active'
                          ? 'badge-success'
                          : member.status === 'invited'
                            ? 'badge-info'
                            : 'badge-error'
                      }`}
                    >
                      {member.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={inviteOpen} title="Add Admin User" onClose={() => setInviteOpen(false)}>
        <form onSubmit={(e) => void handleInvite(e)} style={{ display: 'grid', gap: 14 }}>
          <div className="field">
            <label className="field-label">Full Name</label>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label">Email</label>
            <input
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label">Initial Password</label>
            <input
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 10 chars (upper, lower, number)"
              minLength={10}
              required
            />
          </div>
          <div className="field">
            <label className="field-label">Role</label>
            <select
              className="select"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              disabled={currentUser?.role !== 'super_admin'}
            >
              <option value="staff">Staff (Orders &amp; Menu)</option>
              {currentUser?.role === 'super_admin' && (
                <>
                  <option value="manager">Manager (Operations + Team)</option>
                  <option value="super_admin">Super Admin (Full System)</option>
                </>
              )}
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
