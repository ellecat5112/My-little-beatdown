"""
Shared builder for pony pack kits (scripts/g1/kits.py, scripts/g2/kits.py):
turns a compact table row per pony (personal combo, three specials from
shared move shapes, awakening, two cinematic supers, alt palette) into a full
character file. Call configure() first with the pack's settings.
"""
import colorsys
import json
import os
from PIL import Image

ANCHORS = {
    'twilight': {'head': [12, -36], 'horn': [20, -49]},
    'rarity': {'head': [12, -37], 'horn': [18, -52]},
    'moonoc': {'head': [10, -32], 'horn': [13, -51]},
    'pinkie': {'head': [12, -36], 'horn': [16, -46]},
    'dash': {'head': [15, -36], 'horn': [18, -46]},
    'fluttershy': {'head': [11, -36], 'horn': [16, -44]},
    'goldoc': {'head': [12, -34], 'horn': [18, -46]},
}

R = lambda p, s, r, d, t: {'power': p, 'speed': s, 'range': r, 'defense': d, 'technique': t}


class _Cfg:
    pass


C = _Cfg()


def configure(tag, pack_dir, roster, kits, char_id, unlock, group):
    """tag: state/cell prefix ("g1"); kits: {pony id: table row};
    char_id(pid) -> character id; unlock(pid) -> {'unlockCost': n} / {'giftOnly': True}; group(pid) -> matchup group."""
    C.tag, C.pack = tag, pack_dir
    C.by_id = {p['id']: p for p in roster}
    C.kits, C.char_id, C.unlock, C.group = kits, char_id, unlock, group
    C.atlas = json.load(open(os.path.join(pack_dir, 'sprites', f'{tag}.atlas.json')))
    C.sheet = Image.open(os.path.join(pack_dir, 'sprites', C.atlas['image'])).convert('RGBA')


def write_characters(roster):
    os.makedirs(os.path.join(C.pack, 'characters'), exist_ok=True)
    files = []
    for p in roster:
        c = build(p['id'])
        fn = f"characters/{c['id']}.json"
        with open(os.path.join(C.pack, fn), 'w') as f:
            json.dump(c, f, indent=2)
            f.write('\n')
        files.append(fn)
    return files

# ------------------------------------------------------------ colours



def hexc(rgb):
    return '#%02x%02x%02x' % tuple(int(round(v)) for v in rgb[:3])


def frame_colors(pid):
    """Colours of the pony's stand and walk frames, most common first."""
    counts = {}
    for fr in ('stand', 'walk1'):
        x, y, w, h = C.atlas['cells'][f'{C.tag}_{pid}.{fr}']['rect']
        for px in C.sheet.crop((x, y, x + w, y + h)).get_flattened_data():
            if px[3] < 16:
                continue
            counts[px[:3]] = counts.get(px[:3], 0) + 1
    return [c for c, _ in sorted(counts.items(), key=lambda kv: -kv[1])]


def shift(rgb, dh=0.0, ds=0.0, dl=0.0, toward=None, amt=0.0):
    r, g, b = (v / 255 for v in rgb)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if toward is not None:
        th, tl, ts = colorsys.rgb_to_hls(*(int(toward[i:i + 2], 16) / 255 for i in (1, 3, 5)))
        h = th
        s = s + (ts - s) * amt
    h = (h + dh) % 1
    s = max(0, min(1, s + ds))
    l = max(0, min(1, l + dl))
    return tuple(v * 255 for v in colorsys.hls_to_rgb(h, l, s))


def palette_map(pid, fn):
    """Recolour every coat / mane / eye shade (not outlines, whites or the mark)."""
    mark = {c.lower() for c in C.by_id[pid]['symbol']['legend'].values()}
    out = {}
    for c in frame_colors(pid):
        hx = hexc(c)
        r, g, b = (v / 255 for v in c)
        h, l, s = colorsys.rgb_to_hls(r, g, b)
        if hx in mark or l < 0.12 or (l > 0.94 and s < 0.3) or s < 0.08:
            continue
        out[hx] = hexc(fn(c))
    return out

# ---------------------------------------------------------- move shapes

def hit(dmg, stun=16, block=10, stop=6, guard='mid', **kw):
    h = {'damage': dmg, 'hitstun': stun, 'blockstun': block, 'hitstop': stop, 'guard': guard}
    h.update(kw)
    return h


class Builder:
    def __init__(self, pid, p):
        self.pid, self.p = pid, p
        self.anims, self.states, self.cmds, self.projs = {}, {}, [], {}
        self.cpu = {'pokes': ['5M'], 'antiAir': [], 'zoning': [], 'combos': []}
        self.ice = False

    def tc(self, spec, accent):
        n1, style, n2, fin = spec
        s1 = {'jab': ('jab0', 'jab1', 'jab2'), 'strike': ('strikeW', 'strike1', 'strike2'), 'headbutt': ('strike0', 'strike1', 'strike2'),
              'stomp': ('stomp0', 'stomp1', 'stomp2'), 'cast': ('cast0', 'cast1', 'cast2')}[style]
        self.anims[f'a_{C.tag}_tc1'] = {'frames': [{'sprite': s1[0], 'ticks': 4}, {'sprite': s1[1], 'ticks': 3, 'hit': [[10, -38, 24, 18]], 'sfx': 'hit_magic' if style == 'cast' else 'hit_light', **({'vfx': 'sparkle'} if style == 'cast' else {})}, {'sprite': s1[2], 'ticks': 11}]}
        self.states[f'{C.tag}_tc1'] = {'kind': 'command', 'posture': 'stand', 'anim': f'a_{C.tag}_tc1', 'cancels': ['special', 'super'], 'chain': [f'{C.tag}_tc2'],
                                 'hit': hit(40, 17, 12, 5, pushback=1, spark='medium')}
        f = {'launch': ([{'sprite': 'riseM', 'ticks': 6}, {'sprite': 'rise1', 'ticks': 4, 'hit': [[4, -60, 28, 52]], 'sfx': 'whoosh', 'vfx': 'shockwave'}, {'sprite': 'fall', 'ticks': 16}],
                        hit(80, 26, 14, 10, launch=[0.8, 6], airLaunch=[0.8, 5], spark='heavy')),
             'bounce': ([{'sprite': 'stomp0', 'ticks': 8}, {'sprite': 'stomp2', 'ticks': 4, 'hit': [[0, -30, 40, 30]], 'sfx': 'hit_heavy', 'vfx': 'quake'}, {'sprite': 'stomp1', 'ticks': 16}],
                        hit(88, 26, 14, 12, launch=[1.4, -4], groundBounce=True, shake=6, spark='heavy')),
             'wall': ([{'sprite': 'buckW', 'ticks': 8}, {'sprite': 'buck1', 'ticks': 4, 'hit': [[6, -38, 32, 26]], 'sfx': 'whoosh', 'vfx': 'shockwave'}, {'sprite': 'buck3', 'ticks': 4}, {'sprite': 'buck2', 'ticks': 14}],
                      hit(95, 26, 16, 12, pushback=3, launch=[4.5, 2.5], wallBounce=True, knockdown='soft', shake=5, spark='heavy')),
             'sweep': ([{'sprite': 'sweepW', 'ticks': 6}, {'sprite': 'sweep', 'ticks': 4, 'hit': [[0, -14, 40, 14]], 'sfx': 'whoosh'}, {'sprite': 'crouch', 'ticks': 16}],
                       hit(75, 24, 12, 8, guard='low', knockdown='soft', launch=[1, 1.5], spark='heavy')),
             'multi': ([{'sprite': 'buckW', 'ticks': 6}, {'sprite': 'buck1', 'ticks': 3, 'hit': [[6, -38, 30, 24]], 'hitGroup': 0, 'sfx': 'hit_light'}, {'sprite': 'buck3', 'ticks': 3}, {'sprite': 'buck1', 'ticks': 3, 'hit': [[6, -38, 30, 24]], 'hitGroup': 1, 'sfx': 'hit_light'}, {'sprite': 'buck3', 'ticks': 3}, {'sprite': 'buck1', 'ticks': 3, 'hit': [[6, -38, 32, 26]], 'hitGroup': 2, 'sfx': 'hit_heavy', 'vfx': 'shockwave'}, {'sprite': 'buck2', 'ticks': 14}],
                       None),
             'spin': ([{'sprite': 'strikeW', 'ticks': 5}, {'sprite': 'strike1', 'ticks': 4, 'hit': [[-14, -40, 50, 34]], 'hitGroup': 0, 'sfx': 'whoosh', 'vfx': 'sparkle'}, {'sprite': 'buck1', 'ticks': 4, 'hit': [[-14, -40, 50, 34]], 'hitGroup': 1, 'sfx': 'whoosh'}, {'sprite': 'strike2', 'ticks': 14}],
                      None)}[fin]
        self.anims[f'a_{C.tag}_tc2'] = {'frames': f[0]}
        st = {'kind': 'command', 'posture': 'stand', 'anim': f'a_{C.tag}_tc2', 'cancels': ['special', 'super']}
        if fin == 'multi':
            st['hits'] = [hit(30, 16, 10, 4, pushback=0.4, spark='light'), hit(30, 16, 10, 4, pushback=0.4, spark='light'), hit(50, 26, 12, 10, launch=[2.5, 3], knockdown='soft', spark='heavy')]
        elif fin == 'spin':
            st['hits'] = [hit(40, 18, 10, 5, spark='medium'), hit(55, 24, 12, 9, launch=[2, 3.5], knockdown='soft', spark='heavy')]
        else:
            st['hit'] = f[1]
        self.states[f'{C.tag}_tc2'] = st
        self.cmds += [{'name': n1, 'input': 'M', 'state': f'{C.tag}_tc1', 'chainOnly': True}, {'name': n2, 'input': 'H', 'state': f'{C.tag}_tc2', 'chainOnly': True}]
        # 5L opens the personal combo (override the template's 5L to add the route)
        self.states['5L'] = {'kind': 'normal', 'posture': 'stand', 'anim': 'a_5L', 'chain': [f'{C.tag}_tc1', '5L', '5M', '2L', '2M'], 'cancels': ['special', 'super'],
                             'hit': hit(30, 12, 8, 5, pushback=1.6, spark='light')}
        self.cpu['combos'].append(['5L', f'{C.tag}_tc1', f'{C.tag}_tc2'])

    def special(self, shape, name, inp, o, idx):
        sid = f'{C.tag}_sp{idx}'
        an = f'a_{sid}'
        dmg = o.get('dmg', 50)
        sfx_hit = 'hit_ice' if o.get('ice') else 'hit_magic'
        if shape in ('shot', 'lob', 'orb', 'sky'):
            pj = f'{sid}_p'
            if shape == 'shot':
                proj = {'speed': [o.get('vx', 4.5), o.get('up', 0)], 'life': 90, 'durability': 1, 'spawnOffset': [20, -30], 'hitbox': [-7, -7, 14, 14],
                        'hit': hit(dmg, 15, 10, 4, pushback=o.get('push', 1.4), spark='special', sfx=sfx_hit)}
            elif shape == 'lob':
                proj = {'speed': [2.8, 4.2], 'gravity': o.get('g', 0.12), 'life': 120, 'durability': 1, 'spawnOffset': [16, -40], 'hitbox': [-7, -7, 14, 14],
                        'hit': hit(dmg, 20, 10, 6, guard='overhead', launch=[0.8, 2.5], knockdown='soft', spark='medium', sfx='thud')}
            elif shape == 'orb':
                near = o.get('near')
                proj = {'speed': [o.get('vx', 1.4), o.get('up', 0)], 'life': o.get('life', 110), 'durability': 3, 'rehit': o.get('rehit', 12),
                        'spawnOffset': [10 if near else 20, -34], 'hitbox': [-12 if near else -9, -9, 24 if near else 18, 18], 'look': 'orb',
                        'hit': hit(dmg, o.get('stun', 16), 10, 5, pushback=o.get('push', 1), airLaunch=[0.8, 1.5], juggleCost=0, minDamage=8, spark='special', sfx=sfx_hit)}
            else:
                proj = {'speed': [2.4, -4.4], 'gravity': 0.05, 'life': 80, 'durability': 2, 'spawnOffset': [60, -120], 'hitbox': [-8, -10, 16, 20],
                        'hit': hit(dmg, 22, 10, 4, guard='overhead', launch=[0.4, 3], juggleCost=0, minDamage=20, spark='special', sfx='thud')}
            if o.get('look') == 'star':
                proj['look'] = 'star'
            proj['anim'] = f'p_{C.tag}'
            self.projs[pj] = proj
            frames = [{'sprite': 'cast0', 'ticks': 8 if shape != 'sky' else 12}, {'sprite': 'charged', 'ticks': 3, 'spawn': pj, 'sfx': 'magic'}]
            for _ in range(o.get('count', 1) - 1):
                frames += [{'sprite': 'cast1', 'ticks': 6}, {'sprite': 'charged', 'ticks': 3, 'spawn': pj, 'sfx': 'magic'}]
            frames.append({'sprite': 'cast1', 'ticks': 18 if shape == 'shot' else 22})
            self.anims[an] = {'frames': frames}
            self.states[sid] = {'kind': 'special', 'posture': 'stand', 'anim': an, 'cancels': ['super']}
            (self.cpu['zoning'] if shape != 'sky' else self.cpu['pokes']).append(sid)
        elif shape == 'rush':
            sp = o.get('sprite', 'dash')
            self.anims[an] = {'frames': [{'sprite': 'buckW' if o.get('armor') else 'charge', 'ticks': 10 if o.get('armor') else 7, **({'armor': True} if o.get('armor') else {})},
                                         {'sprite': sp, 'ticks': 14, 'velocity': [o.get('vx', 5), 0], 'hit': [[0, -24 if o.get('low') else -40, 34, 24 if o.get('low') else 36]], 'sfx': 'whoosh', 'vfx': 'sparkle'},
                                         {'sprite': 'stand', 'ticks': 14, 'velocity': [0, 0]}]}
            st = {'kind': 'special', 'posture': 'stand', 'anim': an, 'afterimage': True, 'friction': 0.92, 'cancels': ['super'],
                  'hit': hit(dmg, 22, 14, 9, guard='low' if o.get('low') else 'mid', pushback=2.4, launch=[3, 2.5], knockdown='soft', spark='heavy')}
            if o.get('armor'):
                st['armorHits'] = 1
                st['hit']['wallBounce'] = True
            if o.get('invuln'):
                st['invuln'] = [0, 10]
            self.states[sid] = st
            self.cpu['pokes'].append(sid)
        elif shape == 'rising':
            self.anims[an] = {'frames': [{'sprite': 'riseM', 'ticks': 3},
                                         {'sprite': 'rise1', 'ticks': 5, 'velocity': [1, 5], 'hit': [[-6, -48, 30, 40]], 'hitGroup': 0, 'sfx': 'whoosh', 'vfx': 'sparkle'},
                                         {'sprite': 'airbuck', 'ticks': 5, 'hit': [[-6, -52, 30, 34]], 'hitGroup': 1}, {'sprite': 'fall', 'ticks': 18}]}
            self.states[sid] = {'kind': 'special', 'posture': 'stand', 'anim': an, 'invuln': [0, 5], 'physics': 'keep', 'next': 'fall',
                                'hits': [hit(int(dmg * 0.45), 20, 10, 5, launch=[0.5, 5], airLaunch=[0.5, 4], juggleCost=0, spark='light'),
                                         hit(int(dmg * 0.55), 24, 12, 8, airLaunch=[1.6, 4], knockdown='soft', spark='medium')]}
            self.cpu['antiAir'].append(sid)
        elif shape == 'dive':
            self.anims[an] = {'frames': [{'sprite': 'diveW', 'ticks': 4, 'velocity': [0, 0.5]}, {'sprite': 'dive', 'ticks': 30, 'velocity': [4, -5], 'hit': [[0, -22, 26, 22]], 'vfx': 'sparkle', 'sfx': 'whoosh'}]}
            self.states[sid] = {'kind': 'special', 'posture': 'air', 'anim': an, 'gravity': 0, 'afterimage': True,
                                'hit': hit(dmg, 16, 10, 7, guard='high', pushback=2.5, spark='medium')}
        elif shape == 'quake':
            reach = o.get('reach', 64)
            self.anims[an] = {'frames': [{'sprite': 'stomp0', 'ticks': 12}, {'sprite': 'stomp2', 'ticks': 5, 'hit': [[0, -14, reach, 14]], 'vfx': 'quake', 'sfx': 'rumble'}, {'sprite': 'stomp1', 'ticks': 20}]}
            self.states[sid] = {'kind': 'special', 'posture': 'stand', 'anim': an, 'cancels': ['super'],
                                'hit': hit(dmg, 24, 12, 8, guard='low', otg=True, launch=[0.6, 3], knockdown='soft', spark='heavy', sfx='hit_ice' if o.get('ice') else 'hit_earth', shake=4)}
            self.cpu['pokes'].append(sid)
        elif shape == 'counter':
            ctr = f'{sid}_hit'
            self.anims[an] = {'frames': [{'sprite': 'block', 'ticks': 4}, {'sprite': 'block', 'ticks': 22, 'guardPoint': True}, {'sprite': 'crouch', 'ticks': 14}]}
            self.anims[f'a_{ctr}'] = {'frames': [{'sprite': 'buckW', 'ticks': 3}, {'sprite': 'buck1', 'ticks': 4, 'hit': [[6, -40, 30, 28]], 'vfx': 'sparkle'}, {'sprite': 'buck2', 'ticks': 14}]}
            self.states[sid] = {'kind': 'parry', 'posture': 'stand', 'anim': an, 'onGuardPoint': ctr}
            self.states[ctr] = {'kind': 'special', 'posture': 'stand', 'anim': f'a_{ctr}', 'invuln': [0, 4], 'cancels': ['super'],
                                'hit': hit(dmg, 24, 14, 12, launch=[3, 3], knockdown='soft', spark='heavy', sfx='counter')}
        elif shape == 'hop':
            self.anims[an] = {'frames': [{'sprite': 'crouch', 'ticks': 5}, {'sprite': 'jump', 'ticks': 14, 'velocity': [2.6, 5]},
                                         {'sprite': 'stomp2', 'ticks': 12, 'hit': [[0, -26, 30, 26]], 'sfx': 'boing'}, {'sprite': 'stand', 'ticks': 10}]}
            self.states[sid] = {'kind': 'special', 'posture': 'stand', 'anim': an, 'physics': 'keep',
                                'hit': hit(dmg, 20, 12, 8, guard='overhead', launch=[1, 2], knockdown='soft', spark='heavy', sfx='hit_heavy')}
            self.cpu['pokes'].append(sid)
        elif shape == 'blink':
            self.anims[an] = {'frames': [{'sprite': 'cast0', 'ticks': 6, 'sfx': 'shimmer'}, {'sprite': 'dash', 'ticks': 8, 'velocity': [7, 0], 'invuln': True, 'vfx': 'sparkle'},
                                         {'sprite': 'strike1', 'ticks': 4, 'velocity': [0, 0], 'hit': [[8, -40, 28, 30]], 'sfx': 'hit_magic'}, {'sprite': 'strike2', 'ticks': 14}]}
            self.states[sid] = {'kind': 'special', 'posture': 'stand', 'anim': an, 'afterimage': True, 'invuln': [6, 13], 'friction': 0.8, 'cancels': ['super'],
                                'hit': hit(dmg, 20, 12, 8, launch=[2, 3], knockdown='soft', spark='special')}
            self.cpu['pokes'].append(sid)
        else:
            raise ValueError(shape)
        self.cmds.append({'name': name, 'input': inp, 'state': sid})
        return sid

    def super(self, key, spec, awakened):
        name, tpl, params, hold = spec
        sid = f'{C.tag}_{key}'
        cine = f'{sid}_cine'
        dmg = 400 if awakened else 330
        reach = 200 if tpl in ('beam', 'portal', 'skyfall', 'rain', 'drop') else 150
        self.anims[f'a_{sid}'] = {'frames': [
            {'sprite': 'super0', 'ticks': 18, 'telegraph': [[0, -64, reach, 64]], 'camera': {'zoom': 1.2, 'focus': 'self'}},
            {'sprite': 'throw0', 'ticks': 4, 'throw': [[0, -64, reach, 64]], 'telegraph': [[0, -64, reach, 64]]},
            {'sprite': 'throw1', 'ticks': 24}]}
        # The attacker's own pose during the cutscene: a short act-out that settles into a victory pose.
        seq = [('cast0', 0.1, 'magic'), ('cast1', 0.25, 'whoosh'), ('cast2', 0.25, None), ('stand', 0.25, 'boom'), ('win0', 0.15 + 12 / hold, None)]
        frames, used = [], 0
        for i, (spr, frac, sfx) in enumerate(seq):
            t = max(4, round(hold * frac)) if i < len(seq) - 1 else hold + 12 - used
            fr = {'sprite': spr, 'ticks': t}
            if sfx:
                fr['sfx'] = sfx
            if i == 0:
                fr['camera'] = {'zoom': 1.2, 'focus': 'target'}
            if i == 3:
                fr['camera'] = {'zoom': 1.0, 'focus': 'mid'}
            frames.append(fr)
            used += t
        self.anims[f'a_{cine}'] = {'frames': frames}
        self.states[sid] = {'kind': 'super', 'posture': 'stand', 'anim': f'a_{sid}', 'cost': {'resource': 'meter', 'amount': 1000}, 'superFreeze': 24, 'invuln': [0, 22],
                            'throw': {'techWindow': 0, 'damage': 0, 'holdFrames': 1, 'hold': 'inPlace', 'anyState': True, 'onGrab': cine}}
        if awakened:
            self.states[sid]['requiresAwakening'] = True
        self.states[cine] = {'kind': 'super', 'posture': 'stand', 'anim': f'a_{cine}', 'invuln': [0, hold + 22], 'cinematic': f'kit.{tpl}', 'cineParams': params,
                             'throw': {'techWindow': 0, 'damage': dmg, 'launch': [1, 3.6], 'holdFrames': hold, 'hold': 'inPlace'}}
        c = {'name': name, 'input': '236S', 'state': sid}
        if awakened:
            c['requiresAwakening'] = True
        return c


def build(pid):
    p, k = C.by_id[pid], C.kits[pid]
    b = Builder(pid, p)
    accent = list(k['A'][2].get('colors', [p['mane']]))[0]
    b.tc(k['tc'], accent)
    for i, (shape, name, inp, o) in enumerate(k['sp']):
        b.special(shape, name, inp, o, i + 1)
    cmd_b = b.super('superb', k['B'], True)
    cmd_a = b.super('supera', k['A'], False)
    b.cmds += [cmd_b, cmd_a]
    b.anims[f'p_{C.tag}'] = {'loop': True, 'frames': [{'sprite': 'proj', 'ticks': 60}]}

    kind = p['kind']
    stats = {'earth': {'maxHp': 1020, 'walkSpeed': 1.55, 'jumpVelocity': 5.7},
             'pegasus': {'maxHp': 960, 'walkSpeed': 1.6, 'dashSpeed': 4.5, 'jumpVelocity': 5.8, 'airJumps': 1, 'flight': {'mode': 'hover', 'speed': 1.5, 'maxFrames': 90}},
             'unicorn': {'maxHp': 960, 'walkSpeed': 1.45, 'jumpVelocity': 5.6}}[kind]
    stats = {**stats, **k['stats']}

    # Palettes: the sheet is already in the pony's colours; the alt recolours coat/mane/eyes,
    # the awakened one brightens them toward the awakening's aura.
    alt_name, alt_hue = k['alt']
    aw = k['aw']
    aura = aw.get('aura') or accent
    palettes = [
        {'id': 'default', 'name': 'Classic', 'accent': p['mane'], 'map': {}},
        {'id': 'alt', 'name': alt_name, 'accent': hexc(shift(tuple(int(p['mane'][i:i + 2], 16) for i in (1, 3, 5)), dh=alt_hue / 360)), 'lockedByDefault': True, 'unlockCost': 200,
         'map': palette_map(pid, lambda c: shift(c, dh=alt_hue / 360, ds=-0.05))},
        {'id': 'awake', 'name': f"{aw['name']} (Awakened)", 'accent': aura, 'map': palette_map(pid, lambda c: shift(c, dl=0.1, ds=0.15, toward=aura, amt=0.35))},
    ]

    awakening = {'name': aw['name'], 'description': f"Spend 1 bar: {aw['desc']} Her Super becomes {k['B'][0]}.", 'mode': aw['mode'],
                 'trigger': {'type': 'meter', 'resource': 'meter', 'cost': 1000}, 'durationFrames': 600, 'palette': 'awake', 'auraColor': aura}
    for src, dst in (('statOverrides', 'statOverrides'), ('mult', 'damageMultiplier'), ('meter', 'meterGainMultiplier'), ('scale', 'bodyScale'), ('look', 'look')):
        if aw.get(src):
            awakening[dst] = aw[src]

    cpu = b.cpu
    cpu['pokes'] = list(dict.fromkeys(cpu['pokes']))
    cpu['combos'].append(['2L', '2M', cpu['antiAir'][0] if cpu['antiAir'] else (cpu['zoning'] or cpu['pokes'])[-1]])
    for key in ('antiAir', 'zoning'):
        if not cpu[key]:
            del cpu[key]

    anchors = {'legLine': -12, 'front': 6, 'rear': -6, **ANCHORS[p['base']], 'magic': accent}
    return {
        'schema': 'mlb.character/1', 'id': C.char_id(pid),
        'name': p['name'], 'title': p['title'], 'description': p['blurb'], 'extends': 'base_pony',
        'groups': [C.group(pid), kind], 'lockedByDefault': True, **C.unlock(pid), 'radar': k['radar'], 'stats': stats,
        'sprite': {'type': 'sheet', 'atlas': f'{C.tag}pack', 'prefix': f'{C.tag}_{pid}.', 'emblem': f'{C.tag}_{pid}.mark', 'anchors': anchors,
                   'derive': {'charged': {'from': 'cast1', 'ops': [{'op': 'glow', 'at': 'horn' if kind == 'unicorn' else 'head', 'r': 3, 'color': accent}]}}},
        'resources': [{'id': 'meter', 'name': 'Magic', 'kind': 'meter', 'max': 3000, 'start': 0, 'segments': 3, 'color': accent}],
        'palettes': palettes, 'animations': b.anims, 'projectiles': b.projs, 'states': b.states, 'commands': b.cmds,
        'cpu': cpu, 'awakening': awakening,
    }


