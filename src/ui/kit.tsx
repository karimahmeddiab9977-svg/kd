import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Icon } from './Icon';
import { navigate, useT } from './hooks';

export function TopBar({ title, back, right, sub }: { title: ReactNode; back?: string | boolean; right?: ReactNode; sub?: ReactNode }) {
  const { lang } = useT();
  return (
    <header className="topbar">
      <div className="row" style={{ minWidth: 0 }}>
        {back && (
          <button className="back" aria-label="back" onClick={() => (typeof back === 'string' ? navigate(back) : history.back())}>
            <Icon name={lang === 'ar' ? 'chevron' : 'chevronL'} size={18} />
          </button>
        )}
        <div style={{ minWidth: 0 }}>
          <h1 className="h1 ellipsis">{title}</h1>
          {sub && <div className="small muted">{sub}</div>}
        </div>
      </div>
      <div className="row" style={{ gap: 6 }}>{right}</div>
    </header>
  );
}

export function Card({ title, action, children, className = '', flat }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flat?: boolean }) {
  return (
    <section className={`card ${flat ? 'flat' : ''} ${className}`}>
      {(title || action) && <div className="card-h"><h2 className="h3">{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="seg" role="tablist">
      {options.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export function Chips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="chips">
      {options.map(([v, l]) => <button key={v} type="button" className={`chip ${v === value ? 'on' : ''}`} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="overlay sheet-ov" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true">
        <div className="sheet-grip" />
        {title && <div className="sheet-h"><h2 className="h2">{title}</h2><button className="icon-btn" onClick={onClose} aria-label="close"><Icon name="close" size={20} /></button></div>}
        <div className="stack">{children}</div>
        {footer && <div style={{ marginTop: 18 }}>{footer}</div>}
      </div>
    </>
  );
}

export function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />;
}

export function Empty({ glyph = '○', children, action }: { glyph?: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><div className="glyph">{glyph}</div><div>{children}</div>{action}</div>;
}

export function Bar({ value, max, level }: { value: number; max: number; level?: 'ok' | 'near' | 'over' }) {
  const p = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return <div className={`bar ${level === 'near' ? 'warn' : level === 'over' ? 'bad' : ''}`} role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${p}%` }} /></div>;
}

export function Ring({ value, size = 56, stroke = 5, children }: { value: number; size?: number; stroke?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} className="ring" aria-hidden="true">
        <circle className="trk" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle className="val" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeDasharray={c} strokeDashoffset={c * (1 - v)} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: size > 60 ? 15 : 12, fontWeight: 600 }}>{children}</div>
    </div>
  );
}

export function Check({ on, onClick, square, label }: { on: boolean; onClick?: () => void; square?: boolean; label?: string }) {
  return (
    <button type="button" className={`check ${square ? 'sq' : ''} ${on ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); onClick?.(); }} aria-pressed={on} aria-label={label}>
      <Icon name="check" size={14} stroke={2.4} />
    </button>
  );
}

// ---------- global confirm dialog + toast ----------
type DlgState = { title: string; body?: string; okText: string; cancelText: string; danger?: boolean; typed?: string; resolve: (v: boolean) => void } | null;
let dlg: DlgState = null;
let toastState: { text: string; action?: { label: string; fn: () => void }; id: number } | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function confirmDialog(o: { title: string; body?: string; okText: string; cancelText: string; danger?: boolean; typed?: string }): Promise<boolean> {
  return new Promise((resolve) => { dlg = { ...o, resolve }; emit(); });
}
export function toast(text: string, action?: { label: string; fn: () => void }, ms = 3200) {
  const id = Date.now();
  toastState = { text, action, id };
  emit();
  setTimeout(() => { if (toastState?.id === id) { toastState = null; emit(); } }, ms);
}

export function GlobalLayers() {
  useSyncExternalStore(sub, () => (dlg ? 1 : 0) + (toastState?.id ?? 0));
  const [typed, setTyped] = useState('');
  const close = (v: boolean) => { const d = dlg; dlg = null; setTyped(''); emit(); d?.resolve(v); };
  return (
    <>
      {dlg && (
        <>
          <div className="overlay dlg-ov" onClick={() => close(false)} />
          <div className="dialog" role="alertdialog" aria-modal="true">
            <h2 className="h2" style={{ marginBottom: 8 }}>{dlg.title}</h2>
            {dlg.body && <p className="dim small" style={{ marginTop: 0 }}>{dlg.body}</p>}
            {dlg.typed && <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={dlg.typed} style={{ marginBottom: 12 }} />}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn ghost" onClick={() => close(false)}>{dlg.cancelText}</button>
              <button className={`btn ${dlg.danger ? 'danger' : 'primary'}`} disabled={!!dlg.typed && typed.trim() !== dlg.typed} onClick={() => close(true)}>{dlg.okText}</button>
            </div>
          </div>
        </>
      )}
      {toastState && (
        <div className="toast" role="status">
          <span>{toastState.text}</span>
          {toastState.action && <button onClick={() => { toastState!.action!.fn(); toastState = null; emit(); }}>{toastState.action.label}</button>}
        </div>
      )}
    </>
  );
}

export function useConfirm() {
  const { t } = useT();
  return (title: string, body?: string, danger = true) => confirmDialog({ title, body, danger, okText: danger ? t('امسح', 'Delete') : t('تمام', 'OK'), cancelText: t('إلغاء', 'Cancel') });
}
