// Brand kits: colours, fonts and logos reused in briefs.
import { useEffect, useState } from 'react';
import { FONT_FAMILIES, type BrandKit } from '../../../shared/types';
import { api } from '../lib/api';
import { assetUrl } from '../lib/render';
import { Button, ColorInput, Field, Modal, inputCls, pickFiles } from './ui';

export function BrandKits() {
  const [kits, setKits] = useState<BrandKit[]>([]);
  const [edit, setEdit] = useState<BrandKit | null>(null);
  const load = () => api.brands().then(setKits).catch(() => {});
  useEffect(() => { load(); }, []);
  const blank = (): BrandKit => ({ id: '', name: 'My brand', colors: ['#111827', '#8b5cf6'], headingFont: 'Playfair Display', bodyFont: 'Inter', logoAssetIds: [], updatedAt: '' });
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {kits.map((k) => (
        <button key={k.id} onClick={() => setEdit(k)} className="rounded-xl border border-ink-600 bg-ink-850 p-4 text-left hover:border-violet-400">
          <div className="flex items-center justify-between"><p className="font-semibold">{k.name}</p>{k.logoAssetIds[0] && <img src={assetUrl(k.logoAssetIds[0])} alt="" className="h-7 max-w-20 object-contain" />}</div>
          <div className="mt-3 flex gap-1">{k.colors.map((c, i) => <span key={i} className="h-6 w-6 rounded-md border border-white/10" style={{ background: c }} />)}</div>
          <p className="mt-2 text-xs text-slate-400"><span style={{ fontFamily: k.headingFont }}>{k.headingFont}</span> · <span style={{ fontFamily: k.bodyFont }}>{k.bodyFont}</span></p>
        </button>
      ))}
      <button onClick={() => setEdit(blank())} className="flex min-h-28 items-center justify-center rounded-xl border border-dashed border-ink-500 text-sm text-slate-400 hover:border-violet-400 hover:text-violet-300">+ New brand kit</button>
      {edit && <BrandEditor kit={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function BrandEditor({ kit, onClose, onSaved }: { kit: BrandKit; onClose: () => void; onSaved: () => void }) {
  const [k, setK] = useState(kit);
  const [color, setColor] = useState('#ffffff');
  const set = (p: Partial<BrandKit>) => setK({ ...k, ...p });
  async function save() { if (k.id) await api.updateBrand(k); else await api.createBrand(k); onSaved(); }
  async function addLogo() {
    const files = await pickFiles('image/*', true);
    const metas = await Promise.all(files.map((f) => api.uploadAsset(f, 'logo', f.name)));
    set({ logoAssetIds: [...k.logoAssetIds, ...metas.map((m) => m.id)] });
  }
  return (
    <Modal title={k.id ? 'Edit brand kit' : 'New brand kit'} onClose={onClose} footer={<>
      {k.id && <Button variant="danger" className="mr-auto" onClick={async () => { if (confirm(`Delete brand kit “${k.name}”?`)) { await api.deleteBrand(k.id); onSaved(); } }}>Delete</Button>}
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" onClick={save}>Save</Button>
    </>}>
      <div className="space-y-4">
        <Field label="Name"><input className={inputCls} value={k.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Colours">
          <div className="flex flex-wrap items-center gap-1.5">
            {k.colors.map((c, i) => <button key={i} title="Remove" onClick={() => set({ colors: k.colors.filter((_, j) => j !== i) })} className="h-8 w-8 rounded-md border border-white/20" style={{ background: c }} />)}
            <div className="w-36"><ColorInput value={color} onChange={setColor} /></div>
            <Button size="sm" onClick={() => /^#[0-9a-f]{6}$/i.test(color) && set({ colors: [...k.colors, color] })}>Add</Button>
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Heading font"><select className={inputCls} value={k.headingFont} onChange={(e) => set({ headingFont: e.target.value })}>{FONT_FAMILIES.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Body font"><select className={inputCls} value={k.bodyFont} onChange={(e) => set({ bodyFont: e.target.value })}>{FONT_FAMILIES.map((f) => <option key={f}>{f}</option>)}</select></Field>
        </div>
        <Field label="Logos">
          <div className="flex flex-wrap gap-2">
            {k.logoAssetIds.map((id) => (
              <div key={id} className="group relative">
                <img src={assetUrl(id)} alt="" className="checker h-14 w-20 rounded-md object-contain p-1" />
                <button onClick={() => set({ logoAssetIds: k.logoAssetIds.filter((x) => x !== id) })} className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 rounded-full bg-rose-500 text-[10px] text-white group-hover:block">✕</button>
              </div>
            ))}
            <button onClick={addLogo} className="flex h-14 w-20 items-center justify-center rounded-md border border-dashed border-ink-500 text-xs text-slate-400 hover:border-violet-400">+ Logo</button>
          </div>
        </Field>
      </div>
    </Modal>
  );
}
