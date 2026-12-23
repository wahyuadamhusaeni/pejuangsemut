import type { App } from '../app.ts';
import type { ColorId, GlassesId, HatId, ScarfId, WeaponId } from '../../shared/types.ts';
import { ANT_PALETTES, COLORS, GLASSES, HATS, SCARVES, type CosmeticDef } from '../../shared/cosmetics.ts';
import { MAX_LOADOUT, WEAPONS, WEAPON_ORDER, clampRefine, weaponDamage } from '../../shared/weapons.ts';
import { expToNext } from '../../shared/progress.ts';
import { getProfile, setProfileName, updateProfile } from '../profile.ts';
import { AntPreview } from '../game/antPreview.ts';
import { audio } from '../game/audio.ts';
import { expBar, panelShell } from './common.ts';
import { fmt, h } from './dom.ts';
import { promptDialog } from './modal.ts';
import { toast } from './toast.ts';

export function buildCustomizePanel(app: App): HTMLElement {
  let preview: AntPreview | null = null;
  let destroyed = false;

  const previewMount = h('div', { class: 'ant-preview-mount' });
  const nameEl = h('div', { class: 'cust-name js-name' }, getProfile().name);
  const metaEl = h('div', { class: 'cust-meta' });
  const loadoutBox = h('div', { class: 'cust-loadout' });
  const lookBox = h('div', { class: 'cust-look' });

  const refreshMeta = () => {
    const p = getProfile();
    metaEl.textContent = `Lv.${p.level} • 🪙 ${fmt(p.coins)} koin`;
  };

  const renameBtn = h(
    'button',
    {
      class: 'btn btn-secondary btn-sm',
      type: 'button',
      onClick: async () => {
        audio.click();
        const next = await promptDialog({
          title: 'Ubah Nama Semut',
          emoji: '✏️',
          label: 'Nama panggilanmu (maks 16 karakter)',
          value: getProfile().name,
          maxLength: 16,
          hint: 'Nama ini tampil di pertarungan PvE dan PvP.',
        });
        if (next === null) return;
        const clean = setProfileName(next);
        nameEl.textContent = clean;
        toast('Nama berhasil diubah!', 'success');
        audio.buy();
      },
    },
    '✏️ Ubah Nama',
  );

  // ===== Loadout =====
  const renderLoadout = () => {
    const p = getProfile();
    loadoutBox.replaceChildren();
    loadoutBox.appendChild(
      h('p', { class: 'cust-hint' }, `Pilih ${MAX_LOADOUT} senjata untuk dibawa bertempur (terpilih ${p.loadout.length}/${MAX_LOADOUT}). Senjata yang belum dimiliki bisa dibeli di Toko.`),
    );
    const grid = h('div', { class: 'loadout-grid' });
    for (const id of WEAPON_ORDER) {
      const def = WEAPONS[id];
      const owned = p.ownedWeapons.includes(id);
      const selected = p.loadout.includes(id);
      const refine = clampRefine(p.upgrades[id]);
      const card = h(
        'button',
        {
          class: `loadout-card${selected ? ' selected' : ''}${owned ? '' : ' locked'}`,
          type: 'button',
          title: owned ? def.desc : 'Belum dimiliki — beli di Toko',
          onClick: () => {
            if (!owned) {
              toast(`${def.name} belum dimiliki. Beli dulu di Toko!`, 'info');
              audio.error();
              return;
            }
            const cur = getProfile();
            if (cur.loadout.includes(id)) {
              if (cur.loadout.length <= 1) {
                toast('Loadout minimal berisi 1 senjata.', 'warn');
                audio.error();
                return;
              }
              updateProfile((prof) => {
                prof.loadout = prof.loadout.filter((w) => w !== id);
              });
            } else {
              if (cur.loadout.length >= MAX_LOADOUT) {
                toast(`Loadout maksimal ${MAX_LOADOUT} senjata. Lepas salah satu dulu.`, 'warn');
                audio.error();
                return;
              }
              updateProfile((prof) => {
                prof.loadout.push(id as WeaponId);
              });
            }
            audio.select();
            renderLoadout();
          },
        },
        h('span', { class: 'lc-check' }, selected ? '✓' : owned ? '' : '🔒'),
        h('span', { class: 'lc-emoji' }, def.emoji),
        h(
          'span',
          { class: 'lc-info' },
          h('b', {}, def.name),
          h('small', {}, owned ? `Dmg ${weaponDamage(id, refine)} • Ammo ${def.ammo === -1 ? '∞' : def.ammo + '×'}${refine ? ` • +${refine}` : ''}` : `🪙 ${fmt(def.price)} di Toko`),
        ),
      );
      grid.appendChild(card);
    }
    loadoutBox.appendChild(grid);
  };

  // ===== Penampilan =====
  const renderLook = () => {
    const p = getProfile();
    lookBox.replaceChildren();
    const sections: { kind: 'hat' | 'glasses' | 'scarf' | 'color'; title: string; items: CosmeticDef<string>[]; owned: string[] }[] = [
      { kind: 'hat', title: '🎩 Topi', items: HATS, owned: p.ownedCosmetics.hats },
      { kind: 'glasses', title: '🕶️ Kacamata', items: GLASSES, owned: p.ownedCosmetics.glasses },
      { kind: 'scarf', title: '🧣 Syal', items: SCARVES, owned: p.ownedCosmetics.scarves },
      { kind: 'color', title: '🎨 Warna Badan', items: COLORS, owned: p.ownedCosmetics.colors },
    ];
    for (const sec of sections) {
      const row = h('div', { class: 'look-row' });
      for (const raw of sec.items) {
        const item = raw as CosmeticDef<HatId | GlassesId | ScarfId | ColorId>;
        if (!sec.owned.includes(item.id)) continue;
        const equipped = (p.cosmetic as unknown as Record<string, string>)[sec.kind] === item.id;
        const visual =
          sec.kind === 'color'
            ? h('span', { class: 'cos-swatch', style: { background: ANT_PALETTES[item.id as ColorId][1] } })
            : h('span', { class: 'cos-emoji' }, item.emoji);
        row.appendChild(
          h(
            'button',
            {
              class: `look-chip${equipped ? ' equipped' : ''}`,
              type: 'button',
              title: item.desc,
              onClick: () => {
                updateProfile((prof) => {
                  if (sec.kind === 'hat') prof.cosmetic.hat = item.id as HatId;
                  else if (sec.kind === 'glasses') prof.cosmetic.glasses = item.id as GlassesId;
                  else if (sec.kind === 'scarf') prof.cosmetic.scarf = item.id as ScarfId;
                  else prof.cosmetic.color = item.id as ColorId;
                });
                audio.select();
                preview?.setCosmetic(getProfile().cosmetic);
                renderLook();
              },
            },
            visual,
            h('span', {}, item.name),
          ),
        );
      }
      lookBox.appendChild(h('div', { class: 'look-section' }, h('h4', { class: 'look-title' }, sec.title), row));
    }
    lookBox.appendChild(
      h(
        'button',
        {
          class: 'btn btn-secondary btn-sm',
          type: 'button',
          onClick: () => {
            audio.click();
            app.openShop('cosmetics');
          },
        },
        '🛒 Beli Kosmetik di Toko',
      ),
    );
  };

  const root = panelShell(
    {
      title: 'Kustomisasi Semut',
      emoji: '🎨',
      subtitle: 'Atur gaya semut & senjata yang dibawa bertempur.',
      onBack: () => {
        audio.click();
        app.closePanel();
      },
      wide: true,
    },
    h(
      'div',
      { class: 'customize-layout' },
      h(
        'div',
        { class: 'cust-left preview-panel' },
        previewMount,
        nameEl,
        metaEl,
        expBar(),
        renameBtn,
        h('p', { class: 'cust-tip' }, '💡 Semua perubahan otomatis tersimpan.'),
      ),
      h(
        'div',
        { class: 'cust-right' },
        h('div', { class: 'cust-section' }, h('h3', { class: 'cust-section-title' }, '🔫 Loadout Senjata'), loadoutBox),
        h('div', { class: 'cust-section' }, h('h3', { class: 'cust-section-title' }, '✨ Penampilan'), lookBox),
      ),
    ),
  );

  app.addPanelCleanup(() => {
    destroyed = true;
    preview?.destroy();
    preview = null;
  });

  AntPreview.create(previewMount, getProfile().cosmetic, 250)
    .then((pv) => {
      if (destroyed) {
        pv.destroy();
        return;
      }
      preview = pv;
    })
    .catch(() => undefined);

  refreshMeta();
  renderLoadout();
  renderLook();
  const unsub = setInterval(() => {
    if (destroyed) return;
    refreshMeta();
  }, 1200);
  app.addPanelCleanup(() => clearInterval(unsub));
  void expToNext;
  return root;
}
