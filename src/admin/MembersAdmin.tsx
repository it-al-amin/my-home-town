import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { api, firstError } from '../lib/api';
import { btnGhost, btnPrimary, inputCls } from '../components/cms/ContentFieldsForm';

interface Member { userId: string; fullName: string; email: string; isActive: boolean; roles: string[]; lastLoginAtUtc: string | null }
interface RoleInfo { name: string; permissions: string[]; isSystem: boolean }

const PASSWORD_HINT = { bn: 'কমপক্ষে ১০ অক্ষর, বড় হাতের ও ছোট হাতের অক্ষর এবং একটি সংখ্যা', en: 'At least 10 characters with upper-case, lower-case and a digit' };

/** Staff accounts (members.manage): create accounts, give roles, deactivate/re-activate, reset passwords, and
 *  (roles.manage) edit what each role may do. Visitors never have accounts; this is only for site staff. */
export const MembersAdmin: React.FC = () => {
  const { can, me } = useAuth();
  const { language } = useLanguage();
  const bn = language === 'bn';
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [perms, setPerms] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ fullName: '', email: '', password: '', roles: [] as string[] });
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const load = useCallback(async () => {
    try {
      setMembers(await api<Member[]>('/api/admin/members'));
      const r = await api<{ roles: RoleInfo[]; permissions: string[] }>('/api/admin/members/roles');
      setRoles(r.roles); setPerms(r.permissions);
    } catch (e) { setMsg(firstError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const guard = async (fn: () => Promise<void>, done?: string) => {
    setMsg('');
    try { await fn(); if (done) setMsg(done); await load(); } catch (e) { setMsg(firstError(e)); }
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    void guard(async () => {
      await api('/api/admin/members', { json: { ...form, email: form.email.trim(), fullName: form.fullName.trim() } });
      setForm({ fullName: '', email: '', password: '', roles: [] });
    }, bn ? 'অ্যাকাউন্ট তৈরি হয়েছে।' : 'Account created.');
  };
  const setRolesFor = (m: Member, role: string, on: boolean) =>
    guard(() => api('/api/admin/members/' + m.userId + '/roles', { method: 'PUT', json: { roles: on ? [...m.roles, role] : m.roles.filter((r) => r !== role) } }));
  const setActive = (m: Member, active: boolean) => guard(async () => {
    if (active) { await api(`/api/admin/members/${m.userId}/activate`, { method: 'POST' }); return; }
    if (window.confirm(bn ? `${m.email}-এর অ্যাকাউন্ট নিষ্ক্রিয় করবেন? তিনি সঙ্গে সঙ্গে লগআউট হবেন; পরে আবার সক্রিয় করা যাবে।` : `Deactivate ${m.email}? They are signed out at once; you can re-activate the account later.`))
      await api('/api/admin/members/' + m.userId, { method: 'DELETE' });
  });
  const resetPassword = (m: Member) => guard(async () => {
    await api(`/api/admin/members/${m.userId}/password`, { json: { password: newPassword } });
    setResetFor(null); setNewPassword('');
  }, bn ? `${m.email}-এর নতুন পাসওয়ার্ড সেট হয়েছে।` : `New password set for ${m.email}.`);
  const togglePerm = (r: RoleInfo, p: string) =>
    guard(() => api(`/api/admin/members/roles/${encodeURIComponent(r.name)}/permissions`, { method: 'PUT', json: { permissions: r.permissions.includes(p) ? r.permissions.filter((x) => x !== p) : [...r.permissions, p] } }));

  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(bn ? 'bn-BD' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : bn ? 'কখনো নয়' : 'never');
  const card = 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3';
  const label = 'text-xs font-semibold text-slate-600 dark:text-slate-300';

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">{bn ? 'সদস্য ও ভূমিকা' : 'Members & roles'}</h1>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {bn
          ? 'সাইট পরিচালনাকারী কর্মীদের অ্যাকাউন্ট। ভূমিকা অনুযায়ী তাঁরা কী করতে পারবেন তা নির্ধারিত হয়। দর্শনার্থীদের অ্যাকাউন্ট লাগে না।'
          : 'Accounts for the staff who run the site. Their roles decide what they can do. Visitors never need an account.'}
      </p>
      {msg && <p role="status" className="text-sm text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 rounded-xl px-3 py-2">{msg}</p>}

      <form className={card} onSubmit={create}>
        <h2 className="font-bold text-slate-900 dark:text-slate-100">{bn ? 'নতুন অ্যাকাউন্ট তৈরি করুন' : 'Create an account'}</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="space-y-1"><span className={label}>{bn ? 'পূর্ণ নাম' : 'Full name'}</span>
            <input className={inputCls} required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>{bn ? 'ইমেইল' : 'Email'}</span>
            <input className={inputCls} type="email" required autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>{bn ? 'প্রাথমিক পাসওয়ার্ড' : 'Initial password'}</span>
            <input className={inputCls} type="password" required minLength={10} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">{bn ? PASSWORD_HINT.bn : PASSWORD_HINT.en}</p>
        <fieldset className="flex gap-3 flex-wrap items-center">
          <legend className={`${label} mb-1`}>{bn ? 'ভূমিকা' : 'Roles'}</legend>
          {roles.map((r) => (
            <label key={r.name} className="text-xs flex items-center gap-1 text-slate-700 dark:text-slate-200">
              <input type="checkbox" checked={form.roles.includes(r.name)}
                onChange={(e) => setForm({ ...form, roles: e.target.checked ? [...form.roles, r.name] : form.roles.filter((x) => x !== r.name) })} />
              {r.name}
            </label>
          ))}
        </fieldset>
        <button type="submit" className={`${btnPrimary} inline-flex items-center gap-2`} disabled={form.roles.length === 0}>
          <UserPlus className="w-4 h-4" />{bn ? 'অ্যাকাউন্ট তৈরি করুন' : 'Create account'}
        </button>
        {form.roles.length === 0 && <p className="text-xs text-slate-500 dark:text-slate-400">{bn ? 'অন্তত একটি ভূমিকা দিন (ভূমিকা ছাড়া লগইন করা যায় না)।' : 'Give at least one role (an account without a role cannot sign in).'}</p>}
      </form>

      <div className={card}>
        <h2 className="font-bold text-slate-900 dark:text-slate-100">{bn ? 'কর্মী অ্যাকাউন্টসমূহ' : 'Staff accounts'}</h2>
        <div className="space-y-3">
          {members.map((m) => {
            const self = me?.id === m.userId;
            return (
              <div key={m.userId} className={`rounded-xl border border-slate-200 dark:border-slate-700 p-3 ${m.isActive ? '' : 'opacity-60'}`}>
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {m.fullName} <span className="font-normal text-slate-500">· {m.email}</span>
                      {!m.isActive && <span className="ms-2 text-xs font-bold text-red-700 dark:text-red-400">{bn ? 'নিষ্ক্রিয়' : 'Inactive'}</span>}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{bn ? 'সর্বশেষ লগইন' : 'Last sign-in'}: {date(m.lastLoginAtUtc)}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" className={btnGhost} title={bn ? 'পাসওয়ার্ড রিসেট' : 'Reset password'} aria-label={bn ? 'পাসওয়ার্ড রিসেট' : 'Reset password'}
                      onClick={() => { setResetFor(resetFor === m.userId ? null : m.userId); setNewPassword(''); }}>
                      <KeyRound className="w-4 h-4" />
                    </button>
                    {m.isActive ? (
                      !self && (
                        <button type="button" className={`${btnGhost} text-red-600`} title={bn ? 'নিষ্ক্রিয় করুন' : 'Deactivate'} aria-label={bn ? 'নিষ্ক্রিয় করুন' : 'Deactivate'} onClick={() => setActive(m, false)}>
                          <UserX className="w-4 h-4" />
                        </button>
                      )
                    ) : (
                      <button type="button" className={`${btnGhost} text-emerald-700`} title={bn ? 'সক্রিয় করুন' : 'Re-activate'} aria-label={bn ? 'সক্রিয় করুন' : 'Re-activate'} onClick={() => setActive(m, true)}>
                        <UserCheck className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                {resetFor === m.userId && (
                  <div className="flex gap-2 flex-wrap mt-2">
                    <input className={`${inputCls} flex-1 min-w-52`} type="password" autoComplete="new-password" placeholder={bn ? 'নতুন পাসওয়ার্ড' : 'New password'}
                      value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                    <button type="button" className={btnPrimary} disabled={newPassword.length < 10} onClick={() => resetPassword(m)}>{bn ? 'সেট করুন' : 'Set password'}</button>
                  </div>
                )}
                {m.isActive && (
                  <div className="flex gap-3 flex-wrap mt-2">
                    {roles.map((r) => (
                      <label key={r.name} className="text-xs flex items-center gap-1 text-slate-700 dark:text-slate-200">
                        <input type="checkbox" checked={m.roles.includes(r.name)} onChange={(e) => setRolesFor(m, r.name, e.target.checked)} />{r.name}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {can('roles.manage') && (
        <div className={`${card} overflow-x-auto`}>
          <h2 className="font-bold text-slate-900 dark:text-slate-100">{bn ? 'ভূমিকা ও অনুমতি' : 'Role permissions'}</h2>
          <table className="text-xs text-slate-800 dark:text-slate-100">
            <thead><tr><th className="text-left pr-4 pb-2">{bn ? 'অনুমতি' : 'Permission'}</th>{roles.map((r) => <th key={r.name} className="px-2 pb-2">{r.name}</th>)}</tr></thead>
            <tbody>
              {perms.map((p) => (
                <tr key={p} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="pr-4 py-1 font-mono">{p}</td>
                  {roles.map((r) => (
                    <td key={r.name} className="text-center">
                      <input type="checkbox" checked={r.permissions.includes(p)} disabled={r.name === 'SuperAdmin'} onChange={() => togglePerm(r, p)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
