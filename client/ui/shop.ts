import type { App } from '../app.ts';
import type { ColorId, GlassesId, HatId, ScarfId, WeaponId } from '../../shared/types.ts';
import {
  MAX_REFINE,
  MAX_LOADOUT,
  WEAPONS,
  WEAPON_ORDER,
  clampRefine,
  refineCost,
  weaponDamage,
} from '../../shared/weapons.ts';
import { ANT_PALETTES, COLORS, COSMETIC_PRICE, GLASSES, HATS, SCARVES, type CosmeticDef } from '../../shared/cosmetics.ts';
import { getProfile, updateProfile } from '../profile.ts';
import { AntPreview } from '../game/antPreview.ts';
import { audio } from '../game/audio.ts';
import { coinPill, panelShell } from './common.ts';
import { fmt, h } from './dom.ts';
import { toast } from './toast.ts';

type ShopTab = 'weapons' | 'cosmetics';
type CosmeticKind = 'hat' | 'glasses' | 'scarf' | 'color';

const COSMETIC_KINDS: { kind: CosmeticKind; title: string; icon: string; items: CosmeticDef<string>[] }[] = [
  { kind: 'hat', title: 'Topi', icon: '🎩', items: HATS },
  { kind: 'glasses', title: 'Kacamata', icon: '🕶️', items: GLASSES },
  { kind: 'scarf', title: 'Syal', icon: '🧣', items: SCARVES },
  { kind: 'color', title: 'Warna Badan', icon: '🎨', items: COLORS },
];

function ownedList(profile: ReturnType<typeof getProfile>, kind: CosmeticKind): string[] {
  if (kind === 'hat') return profile.ownedCosmetics.hats;
  if (kind === 'glasses') return profile.ownedCosmetics.glasses;
  if (kind === 'scarf') return profile.ownedCosmetics.scarves;
  return profile.ownedCosmetics.colors;
}

function equip(profile: ReturnType<typeof getProfile>, kind: CosmeticKind, id: string): void {
  if (kind === 'hat') profile.cosmetic.hat = id as HatId;
  else if (kind === 'glasses') profile.cosmetic.glasses = id as GlassesId;
  else if (kind === 'scarf') profile.cosmetic.scarf = id as ScarfId;
  else profile.cosmetic.color = id as ColorId;
}

function buyCosmetic(kind: CosmeticKind, id: string): boolean {
  const price = COSMETIC_PRICE[`${kind}:${id}`] ?? 0;
  const p = getProfile();
  if (ownedList(p, kind).includes(id)) {
    updateProfile((prof) => equip(prof, kind, id));
    return true;
  }
  if (p.coins < price) {
    toast('Koin belum cukup untuk membeli ini.', 'warn');
    audio.error();
    return false;
  }
  updateProfile((prof) => {
    prof.coins -= price;
    if (kind === 'hat') prof.ownedCosmetics.hats.push(id as HatId);
    else if (kind === 'glasses') prof.ownedCosmetics.glasses.push(id as GlassesId);
    else if (kind === 'scarf') prof.ownedCosmetics.scarves.push(id as ScarfId);
    else prof.ownedCosmetics.colors.push(id as ColorId);
    equip(prof, kind, id);
  });
  audio.buy();
  toast('Kosmetik baru dibeli & langsung dipakai! ✨', 'success');
  return true;
}

export function buildShopPanel(app: App, initialTab: ShopTab = 'weapons'): HTMLElement {
  let tab: ShopTab = initialTab;

  const weaponsBox = h('div', { class: 'shop-list' });
  const cosmeticListBox = h('div', { class: 'cosmetic-list' });
  const previewMount = h('div', { class: 'ant-preview-mount' });
  const previewInfo = h('div', { class: 'preview-info' });
  const cosmeticLayout = h(
    'div',
    { class: 'cosmetic-layout' },
    h('div', { class: 'preview-panel' }, previewMount, previewInfo),
    cosmeticListBox,
  );
  const weaponsHint = h(
    'div',
    { class: 'shop-hint' },
    '💡 Senjata bisa di-refine hingga +10 (+4% damage per level). Loadout maksimal 3 senjata — atur di sini atau di menu Kustomisasi.',
  );

  const tabWeapons = h('button', { class: 'tab-btn', type: 'button' }, '🔫 Senjata') as HTMLButtonElement;
  const tabCosmetics = h('button', { class: 'tab-btn', type: 'button' }, '🎨 Kosmetik') as HTMLButtonElement;
  const tabs = h('div', { class: 'tabs' }, tabWeapons, tabCosmetics);

  let preview: AntPreview | null = null;
  let previewLoading = false;
  let destroyed = false;

  const ensurePreview = () => {
    if (preview || previewLoading) return;
    previewLoading = true;
    const p = getProfile();
    AntPreview.create(previewMount, p.cosmetic, 250)
      .then((pv) => {
        if (destroyed) {
          pv.destroy();
          return;
        }
        preview = pv;
        previewLoading = false;
        updatePreviewInfo();
      })
      .catch(() => {
        previewLoading = false;
      });
  };

  const updatePreviewInfo = () => {
    const p = getProfile();
    const parts = [
      HATS.find((x) => x.id === p.cosmetic.hat)?.name,
      GLASSES.find((x) => x.id === p.cosmetic.glasses)?.name,
      SCARVES.find((x) => x.id === p.cosmetic.scarf)?.name,
      COLORS.find((x) => x.id === p.cosmetic.color)?.name,
    ].filter((x) => x && !x.startsWith('Tanpa'));
    previewInfo.textContent = parts.length ? parts.join(' • ') : 'Tampilan polos — yuk beli aksesori!';
  };

  // ===== Render senjata =====
  const renderWeapons = () => {
    const p = getProfile();
    weaponsBox.replaceChildren();
    weaponsBox.appendChild(weaponsHint);
    const grid = h('div', { class: 'weapon-shop-grid' });
    for (const id of WEAPON_ORDER) {
      const def = WEAPONS[id];
      const owned = p.ownedWeapons.includes(id);
      const refine = clampRefine(p.upgrades[id]);
      const baseDmg = def.split ? def.split.damage : def.damage;
      const dmgNow = weaponDamage(id, refine);
      const cost = refineCost(refine);
      const cleared = p.stats.expeditionsCleared;
      const levelOk = def.unlockLevel === 0 || p.level >= def.unlockLevel;
      const expOk = !def.expeditionUnlock || cleared.includes(def.expeditionUnlock);
      const canUnlock = levelOk && expOk;
      const inLoadout = p.loadout.includes(id);

      const pips = h('div', { class: 'refine-pips' });
      for (let i = 0; i < MAX_REFINE; i++) {
        pips.appendChild(h('span', { class: `pip${i < refine ? ' on' : ''}${i === 9 ? ' last' : ''}` }));
      }

      const actions = h('div', { class: 'ws-actions' });
      if (!owned) {
        if (def.buyable) {
          const blocked = !canUnlock;
          const poor = p.coins < def.price;
          const label = !levelOk
            ? `🔒 Butuh Level ${def.unlockLevel}`
            : !expOk
              ? `🔒 Selesaikan Ekspedisi Tahap 5`
              : `Beli • 🪙 ${fmt(def.price)}`;
          const btn = h(
            'button',
            {
              class: 'btn btn-primary btn-sm',
              type: 'button',
              disabled: blocked || poor,
              title: blocked ? 'Belum terbuka' : poor ? 'Koin belum cukup' : 'Beli senjata ini',
              onClick: () => {
                const cur = getProfile();
                if (cur.coins < def.price) {
                  toast('Koin belum cukup.', 'warn');
                  audio.error();
                  return;
                }
                updateProfile((prof) => {
                  prof.coins -= def.price;
                  prof.ownedWeapons.push(id);
                  if (prof.loadout.length < MAX_LOADOUT) prof.loadout.push(id);
                });
                audio.buy();
                toast(`${def.name} berhasil dibeli! 🎉`, 'success');
                renderWeapons();
              },
            },
            label,
          ) as HTMLButtonElement;
          actions.appendChild(btn);
        } else {
          actions.appendChild(h('span', { class: 'ws-note' }, 'Sudah dimiliki sejak awal'));
        }
      } else {
        // refine
        if (cost !== null) {
          const poor = p.coins < cost;
          const btn = h(
            'button',
            {
              class: 'btn btn-secondary btn-sm',
              type: 'button',
              disabled: poor,
              title: poor ? 'Koin belum cukup' : `Naikkan refine ke +${refine + 1}`,
              onClick: () => {
                const cur = getProfile();
                const c = refineCost(clampRefine(cur.upgrades[id]));
                if (c === null) return;
                if (cur.coins < c) {
                  toast('Koin belum cukup untuk refine.', 'warn');
                  audio.error();
                  return;
                }
                updateProfile((prof) => {
                  prof.coins -= c;
                  prof.upgrades[id] = clampRefine(prof.upgrades[id]) + 1;
                });
                audio.buy();
                toast(`${def.name} berhasil di-refine ke +${clampRefine(getProfile().upgrades[id])}! ✨`, 'success');
                renderWeapons();
              },
            },
            `Refine +${refine + 1} • 🪙 ${fmt(cost)}`,
          ) as HTMLButtonElement;
          actions.appendChild(btn);
        } else {
          actions.appendChild(h('span', { class: 'ws-note maxed' }, `✨ Refine maksimal +${MAX_REFINE}`));
        }
        // loadout toggle
        const toggle = h(
          'button',
          {
            class: `btn btn-sm ${inLoadout ? 'btn-ghost' : 'btn-secondary'}`,
            type: 'button',
            title: inLoadout ? 'Lepas dari loadout' : 'Pasang ke loadout',
            onClick: () => {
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
                audio.select();
              } else {
                if (cur.loadout.length >= MAX_LOADOUT) {
                  toast(`Loadout maksimal ${MAX_LOADOUT} senjata. Lepas salah satu dulu.`, 'warn');
                  audio.error();
                  return;
                }
                updateProfile((prof) => {
                  prof.loadout.push(id as WeaponId);
                });
                audio.select();
              }
              renderWeapons();
            },
          },
          inLoadout ? '✓ Dipakai' : '+ Pakai',
        );
        actions.appendChild(toggle);
      }

      const card = h(
        'div',
        { class: `weapon-shop-card${owned ? ' owned' : ' locked'}${inLoadout ? ' equipped' : ''}` },
        h(
          'div',
          { class: 'wsc-head' },
          h('div', { class: 'wsc-emoji', style: { background: def.color + '33' } }, def.emoji),
          h(
            'div',
            { class: 'wsc-title' },
            h('h4', {}, def.name),
            h('div', { class: 'wsc-tags' }, h('span', { class: 'tag-pill' }, `Ammo ${def.ammo === -1 ? '∞' : def.ammo + '×'}`), h('span', { class: 'tag-pill' }, `Radius ${def.radius}`), owned ? h('span', { class: 'tag-pill tag-ok' }, 'Dimiliki') : null, inLoadout ? h('span', { class: 'tag-pill tag-eq' }, 'Di loadout') : null),
          ),
          h('div', { class: 'wsc-dmg' }, h('span', { class: 'dmg-label' }, def.split ? 'Damage / bom' : 'Damage'), h('b', {}, `${dmgNow}`), owned && refine > 0 ? h('small', {}, `dari ${baseDmg}`) : null),
        ),
        h('p', { class: 'wsc-desc' }, def.desc),
        h('div', { class: 'wsc-refine' }, h('span', { class: 'refine-label' }, `Refine +${refine}`), pips),
        actions,
      );
      grid.appendChild(card);
    }
    weaponsBox.appendChild(grid);
  };

  // ===== Render kosmetik =====
  const renderCosmetics = () => {
    const p = getProfile();
    cosmeticListBox.replaceChildren();
    for (const section of COSMETIC_KINDS) {
      const owned = ownedList(p, section.kind);
      const grid = h('div', { class: 'cos-grid' });
      for (const raw of section.items) {
        const item = raw as CosmeticDef<HatId | GlassesId | ScarfId | ColorId>;
        const isOwned = owned.includes(item.id);
        const equipped = (p.cosmetic as unknown as Record<string, string>)[section.kind] === item.id;
        const price = COSMETIC_PRICE[`${section.kind}:${item.id}`] ?? 0;
        const swatch =
          section.kind === 'color'
            ? h('span', { class: 'cos-swatch', style: { background: section.kind === 'color' ? ANT_PALETTES[item.id as ColorId][1] : '#ccc' } })
            : h('span', { class: 'cos-emoji' }, item.emoji);
        const btn = h(
          'button',
          {
            class: `cos-card${equipped ? ' equipped' : ''}${isOwned ? ' owned' : ''}`,
            type: 'button',
            title: item.desc,
            onClick: () => {
              if (buyCosmetic(section.kind, item.id)) {
                const updated = getProfile();
                preview?.setCosmetic(updated.cosmetic);
                updatePreviewInfo();
                renderCosmetics();
              }
            },
          },
          swatch,
          h(
            'span',
            { class: 'cos-text' },
            h('b', {}, item.name),
            h('small', {}, equipped ? '✓ Dipakai' : isOwned ? 'Dimiliki • klik untuk pakai' : `🪙 ${fmt(price)}`),
          ),
        ) as HTMLButtonElement;
        if (!isOwned && p.coins < price) btn.classList.add('poor');
        grid.appendChild(btn);
      }
      cosmeticListBox.appendChild(
        h('div', { class: 'cos-section' }, h('h4', { class: 'cos-title' }, `${section.icon} ${section.title}`), grid),
      );
    }
  };

  // ===== Switching tab =====
  const updateTab = () => {
    tabWeapons.classList.toggle('active', tab === 'weapons');
    tabCosmetics.classList.toggle('active', tab === 'cosmetics');
    weaponsBox.style.display = tab === 'weapons' ? '' : 'none';
    cosmeticLayout.style.display = tab === 'cosmetics' ? '' : 'none';
    if (tab === 'weapons') renderWeapons();
    else {
      ensurePreview();
      updatePreviewInfo();
      renderCosmetics();
    }
  };
  tabWeapons.addEventListener('click', () => {
    tab = 'weapons';
    audio.click();
    updateTab();
  });
  tabCosmetics.addEventListener('click', () => {
    tab = 'cosmetics';
    audio.click();
    updateTab();
  });

  const root = panelShell(
    {
      title: 'Warung Semut',
      emoji: '🛒',
      subtitle: 'Beli senjata, refine, dan lengkapi gaya semutmu!',
      onBack: () => {
        audio.click();
        app.closePanel();
      },
      wide: true,
    },
    h('div', { class: 'shop-top' }, tabs, coinPill()),
    weaponsBox,
    cosmeticLayout,
  );

  app.addPanelCleanup(() => {
    destroyed = true;
    preview?.destroy();
    preview = null;
  });

  updateTab();
  return root;
}
