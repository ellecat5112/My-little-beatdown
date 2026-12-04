#!/usr/bin/env python3
"""
Generates the G1 Pack 2 add-on: 13 non-pony characters from the 1980s
cartoons (villains, monsters and odd friends). Sprites come from
`python3 scripts/g1b/draw.py`; this writes the character files, addon.json,
matchup chart and arcade ladder into public/addons-sample/g1b-pack.

    python3 scripts/g1b/draw.py && python3 scripts/g1b/kits.py

Uses the shared move builder (scripts/lib/ponykit.py) for personal combos,
specials and cinematic supers, plus a few extras of its own: projectiles
drawn from the character's own cells (magma, rocks, ice orcs, troggles...),
awakened-only special moves (stateOverrides) and awakened body forms
(awakening.spritePrefix).
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
import ponykit  # noqa: E402
from ponykit import R, Builder, configure, hexc, palette_map, shift  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PACK = os.path.join(ROOT, 'public', 'addons-sample', 'g1b-pack')
META = json.load(open(os.path.join(os.path.dirname(__file__), 'sprites.json')))
VERSION = '1.0.0'
TAG = 'g1b'

K = {}


def kit(id, name, title, blurb, color, radar, stats, tc, sp, aw, A, B, alt, awsp=(), mimic=False, groups=('g1villain',), cost=800):
    K[id] = dict(name=name, title=title, blurb=blurb, color=color, radar=radar, stats=stats, tc=tc, sp=sp, aw=aw, A=A, B=B,
                 alt=alt, awsp=list(awsp), mimic=mimic, groups=list(groups), cost=cost)


# Specials: (shape, name, input, options). Extra options over ponykit's:
#   cell: the projectile is drawn from this cell of the character (magma, rock, orc, troggle...)
# awsp: awakened-only specials that replace the normal ones in order while awakened.

kit('lavan', 'Lavan', 'The Lava Demon', 'A living volcano who flings magma from across the arena and floods the ground with fire.', '#ff7a10',
    R(5, 2, 5, 4, 3), {'maxHp': 1120, 'weight': 130, 'walkSpeed': 1.25, 'dashSpeed': 3.4, 'jumpVelocity': 5.2, 'pushWidth': 30, 'attack': 1.05},
    ('Magma Fist', 'strike', 'Eruption', 'launch'),
    [('shot', 'Magma Fling', '236L', {'dmg': 46, 'vx': 4.2, 'cell': 'magma', 'count': 2}),
     ('lob', 'Lava Bomb', '214L', {'dmg': 58, 'cell': 'magma'}),
     ('quake', 'Fissure', '236M', {'dmg': 84, 'reach': 110})],
    dict(name='Obsidian Breath', mode='stance', desc='He holds his breath and sets into solid obsidian: armour on every hit, much tougher, slower.',
         statOverrides={'defense': 1.6, 'walkSpeed': 0.9, 'dashSpeed': 2.8}, mult=1.1, aura='#6a4aa0', obsidian=True,
         look={'text': '*holds breath*', 'textColor': '#b090ff'}),
    ('Lava Surf', 'wave', {'say': 'SURF\'S UP!', 'ride': 'p.lean', 'char': 'yes', 'end': 'WIPED OUT!'}, 190),
    ('Molten Gullet', 'pour', {'say': 'Open wide.'}, 200),
    ('Basalt', 200),
    awsp=[('shot', 'Obsidian Shard', '236L', {'dmg': 60, 'vx': 5, 'cell': 'rock', 'count': 3}),
          ('rush', 'Obsidian Charge', '214L', {'dmg': 90, 'armor': True, 'vx': 4.4}),
          ('quake', 'Caldera', '236M', {'dmg': 110, 'reach': 150})])

kit('mimic', 'Mimic', 'The Copycat Chest', 'A treasure chest with teeth. In a match it becomes a copy of its opponent, right down to their supers.', '#ffc030',
    R(3, 3, 3, 3, 5), {'maxHp': 1000, 'walkSpeed': 1.5, 'jumpVelocity': 5.8},
    ('Lid Snap', 'jab', 'Gold Spill', 'multi'),
    [('shot', 'Spare Change', '236L', {'dmg': 36, 'vx': 5, 'cell': 'chompy'}),
     ('hop', 'Chest Slam', '214M', {'dmg': 70}),
     ('counter', 'Trapped Treasure', '214L', {'dmg': 96})],
    dict(name='Gold Rush', mode='boost', desc='Coins everywhere: faster, more meter.', statOverrides={'walkSpeed': 2}, meter=1.4,
         look={'text': '*clink*', 'textColor': '#ffc030'}),
    ('Copycat Chomp', 'trap', {'shell': 'box', 'colors': ['#9a5a2a', '#ffc030'], 'say': 'Ooh, treasure!', 'finish': 'drop', 'lift': 80, 'end': 'CHOMPED!'}, 160),
    ('Treasure Trove', 'rain', {'prop': 'gem', 'colors': ['#ffc030', '#e02050', '#40a0ff'], 'say': 'Take it ALL!', 'finish': 'bury', 'end': 'BURIED IN GOLD!'}, 180),
    ('Fool\'s Gold', 40), mimic=True, groups=('g1villain',), cost=1200)

kit('ruff', 'Ruff', 'The Speedy Eagle', 'A fierce eagle who never stops moving: fast pecks, dive bombs and talons from every angle.', '#7a4a20',
    R(3, 5, 3, 2, 4), {'maxHp': 900, 'weight': 85, 'walkSpeed': 1.9, 'dashSpeed': 5.2, 'jumpVelocity': 6, 'airJumps': 2, 'airDashes': 1,
                       'flight': {'mode': 'hover', 'speed': 2, 'maxFrames': 140}, 'attack': 0.95},
    ('Peck Peck', 'jab', 'Talon Rake', 'multi'),
    [('dive', 'Dive Bomb', '214L', {'dmg': 62}),
     ('rush', 'Wing Rush', '236M', {'dmg': 64, 'vx': 6.4}),
     ('shot', 'Feather Darts', '236L', {'dmg': 30, 'vx': 6, 'cell': 'feather', 'count': 3})],
    dict(name='Thermal Rider', mode='boost', desc='She catches an updraft: faster still, endless flight, +10% damage.',
         statOverrides={'walkSpeed': 2.4, 'dashSpeed': 6, 'airJumps': 3}, mult=1.1, look={'text': '*SCREE*', 'textColor': '#ffffff'}),
    ('Beak Pin', 'pin', {'say': 'SCREEEE!', 'hits': 16, 'words': ['PECK', 'PECK', 'PECK!'], 'colors': ['#ffc020', '#ffffff'], 'end': 'PINNED!'}, 200),
    ('Stratosphere Drop', 'skyfall', {'sky': 'space', 'say': 'Going up!', 'colors': ['#ffffff', '#7a4a20'], 'end': 'SPLAT!'}, 200),
    ('Bald Eagle', 30))

kit('eminence', 'His Royal Elevated Eminence', 'The Living Mountain', 'A mountain with a crown. He cannot move a step, but nothing within a rock\'s throw is safe.', '#7a7a86',
    R(5, 1, 5, 5, 3), {'maxHp': 1400, 'weight': 220, 'walkSpeed': 0, 'backWalkSpeed': 0, 'dashSpeed': 0, 'backdashSpeed': 0,
                       'jumpVelocity': 0.01, 'jumpForwardSpeed': 0, 'pushWidth': 44, 'defense': 1.2},
    ('Pebble Toss', 'strike', 'Rockfall', 'bounce'),
    [('shot', 'Rock Throw', '236L', {'dmg': 50, 'vx': 4.4, 'cell': 'rock', 'count': 2}),
     ('lob', 'Boulder Lob', '214L', {'dmg': 80, 'cell': 'boulder', 'g': 0.1}),
     ('sky', 'Rubble Rain', '214M', {'dmg': 64, 'cell': 'rock'})],
    dict(name='Pin-Up Legs', mode='install', desc='He stands up on a fabulous pair of legs: he can finally walk, dash and jump.',
         statOverrides={'walkSpeed': 1.4, 'backWalkSpeed': 1.1, 'dashSpeed': 3.6, 'backdashSpeed': 3, 'jumpVelocity': 5.4, 'jumpForwardSpeed': 1.6},
         mult=1.1, form=True, look={'text': '*strut*', 'textColor': '#ff60a0'}),
    ('Landslide', 'landslide', {'kind': 'slide', 'say': 'Bow before the mountain!', 'end': 'BURIED!'}, 180),
    ('Royal Seat', 'crush', {'style': 'sit', 'say': 'Mind if I sit?', 'colors': ['#ff60a0', '#ffd030'], 'end': 'THRONED!'}, 190),
    ('Snowcap', 200),
    awsp=[('shot', 'Rock Throw', '236L', {'dmg': 50, 'vx': 4.8, 'cell': 'rock', 'count': 3}),
          ('rush', 'High-Heel Strut', '214L', {'dmg': 80, 'vx': 5}),
          ('hop', 'Can-Can Stomp', '214M', {'dmg': 90})], cost=1000)

kit('grogar', 'Grogar', 'The Sorcerer Goat', 'An ancient ram sorcerer who fights with deceit: feints, teleports and spells that are never quite where you think.', '#4a68b0',
    R(4, 3, 4, 3, 5), {'maxHp': 1000, 'walkSpeed': 1.35, 'jumpVelocity': 5.5},
    ('Feint', 'cast', 'False Bell', 'spin'),
    [('blink', 'Deceiver\'s Step', '214L', {'dmg': 70}),
     ('orb', 'Hex Orb', '236L', {'dmg': 30, 'vx': 1.2, 'cell': 'spell'}),
     ('counter', 'Mirage', '214M', {'dmg': 100})],
    dict(name='Ascension', mode='install', desc='He sacrifices his mortal form and ascends to godhood: blood-magic specials, +20% damage.',
         mult=1.2, meter=1.2, form=True, aura='#ff2040', look={'text': '*ascended*', 'textColor': '#ff4060'}),
    ('Ocean From Beyond', 'flood', {'say': 'Drink deep.', 'colors': ['#8040ff', '#40e0ff'], 'end': 'WASHED UP!'}, 200),
    ('Inside Out', 'insideout', {'say': 'Let me see your INSIDES.', 'colors': ['#ff2040', '#ffd0a0'], 'end': 'INSIDE OUT!'}, 190),
    ('Tambelon', 290),
    awsp=[('blink', 'Blood Step', '214L', {'dmg': 90}),
          ('shot', 'Blood Lance', '236L', {'dmg': 48, 'vx': 5.5, 'cell': 'bloodspell', 'count': 3}),
          ('rising', 'Crimson Pillar', '214M', {'dmg': 110})], cost=1400)

kit('gnash', "G'Nash", 'The Ice Orc', 'A hulking ice orc with slow, crushing blows. Awakened, his three brothers join in.', '#a8d8f0',
    R(5, 1, 3, 5, 2), {'maxHp': 1180, 'weight': 140, 'walkSpeed': 1.15, 'dashSpeed': 3.2, 'jumpVelocity': 5, 'pushWidth': 30, 'attack': 1.15},
    ('Club Swing', 'strike', 'Glacier Smash', 'bounce'),
    [('rush', 'Avalanche Charge', '236M', {'dmg': 96, 'armor': True, 'vx': 4}),
     ('quake', 'Permafrost', '214M', {'dmg': 90, 'ice': True, 'reach': 90}),
     ('shot', 'Icicle Hurl', '236L', {'dmg': 52, 'vx': 3.6, 'cell': 'icicle', 'ice': True})],
    dict(name='Orc Entourage', mode='install', desc='Three more ice orcs join him: team-up specials, and he hits faster.',
         statOverrides={'walkSpeed': 1.4}, mult=1.15, form=True, look={'text': '*the boys are here*', 'textColor': '#c8f0ff'}),
    ('Deep Freeze', 'freeze', {'say': 'Stay cold.', 'end': 'SHATTERED!'}, 190),
    ('Thousand-Year Iceberg', 'eons', {'helper': 'orc', 'years': 1000, 'say': 'Boys! ICEBERG!', 'end': 'THAWED OUT!'}, 260),
    ('Glacier', 190),
    awsp=[('rush', 'Orc Pile-Up', '236M', {'dmg': 110, 'armor': True, 'vx': 4.6}),
          ('shot', 'Orc Toss', '236L', {'dmg': 70, 'vx': 3.8, 'cell': 'orc'}),
          ('orb', 'Orc Rampage', '214M', {'dmg': 28, 'vx': 1.6, 'cell': 'orcb', 'near': True, 'rehit': 10})], cost=1000)

kit('erebus', 'Erebus', 'The Cloud Wizard', 'A wizard made of cloud and wind, who blows foes about with gusts. Awakened, he becomes the storm.', '#e8eef8',
    R(3, 3, 5, 3, 4), {'maxHp': 950, 'weight': 80, 'walkSpeed': 1.45, 'jumpVelocity': 5.6, 'airJumps': 1, 'flight': {'mode': 'hover', 'speed': 1.4, 'maxFrames': 120}},
    ('Breeze', 'cast', 'Gale Force', 'wall'),
    [('shot', 'Gust', '236L', {'dmg': 30, 'vx': 4, 'push': 4, 'cell': 'gust'}),
     ('orb', 'Whirlwind', '214L', {'dmg': 24, 'vx': 1.2, 'cell': 'gust'}),
     ('rising', 'Updraft', '623M', {'dmg': 78})],
    dict(name='Thunderhead', mode='install', desc='Storm clouds gather: lightning specials and +15% damage.',
         mult=1.15, form=True, aura='#ffff80', look={'text': '*rumble*', 'textColor': '#ffff80'}),
    ('Smother Cloud', 'engulf', {'say': 'Breathe me in.', 'colors': ['#e8eef8', '#c0c8e0'], 'end': 'SMOTHERED!'}, 190),
    ("Zeus's Wrath", 'wrath', {'say': 'BEHOLD THE STORM!', 'hits': 12, 'end': 'SMITED!'}, 220),
    ('Overcast', 220),
    awsp=[('sky', 'Lightning Strike', '236L', {'dmg': 60, 'cell': 'bolt'}),
          ('shot', 'Ball Lightning', '214L', {'dmg': 46, 'vx': 5.5, 'cell': 'bolt', 'count': 2}),
          ('rising', 'Thunderclap', '623M', {'dmg': 100})])

kit('dragongang', 'Dragon Gang', 'Three Dragons, One Brawl', 'A fat one, a tall one and a little one, fighting as one squabbling trio.', '#4aa040',
    R(4, 3, 4, 3, 3), {'maxHp': 1100, 'weight': 125, 'walkSpeed': 1.4, 'jumpVelocity': 5.4, 'pushWidth': 34},
    ('Tail Whip Trio', 'strike', 'Pig Pile', 'multi'),
    [('shot', 'Fireball', '236L', {'dmg': 44, 'vx': 4.6, 'cell': 'fireball'}),
     ('lob', 'Little Brother Toss', '214L', {'dmg': 66, 'cell': 'tossdragon'}),
     ('rush', 'Stampede', '236M', {'dmg': 78, 'vx': 5})],
    dict(name='Dragon Tower', mode='install', desc='They climb onto each other\'s shoulders: longer reach, +15% damage.',
         mult=1.15, form=True, look={'text': '*wobble*', 'textColor': '#ff9020'}),
    ('Dragon Toss', 'toss', {'cell': 'tossdragon', 'say': 'Hold him steady!', 'end': 'TOASTED!'}, 190),
    ('Timber!', 'crush', {'style': 'topple', 'say': 'Whoa whoa WHOA-', 'words': ['CRUNCH', 'SPLAT']}, 190),
    ('Ruby Scales', 330),
    awsp=[('sky', 'Fire Rain', '236L', {'dmg': 58, 'cell': 'fireball'}),
          ('lob', 'Tower Toss', '214L', {'dmg': 80, 'cell': 'tossdragon'}),
          ('quake', 'Topple Slam', '236M', {'dmg': 96, 'reach': 100})])

kit('crunch', 'Crunch', 'The Rock Dog', 'A snarling dog of living stone who turns anything he touches to rock. Feral, nasty and fast.', '#8a8070',
    R(4, 4, 2, 4, 3), {'maxHp': 1050, 'weight': 115, 'walkSpeed': 1.75, 'dashSpeed': 4.8, 'jumpVelocity': 5.8, 'attack': 1.05},
    ('Bite', 'jab', 'Frenzy', 'multi'),
    [('rush', 'Pounce', '236M', {'dmg': 72, 'vx': 6}),
     ('rising', 'Snap Up', '623M', {'dmg': 76}),
     ('shot', 'Stone Spit', '236L', {'dmg': 34, 'vx': 5, 'cell': 'pebble', 'count': 2})],
    dict(name='Diamond Crown', mode='boost', desc='He crowns himself king: faster, tougher, +15% damage.',
         statOverrides={'walkSpeed': 2.1, 'defense': 1.25}, mult=1.15, form=True, aura='#c8f4ff', look={'text': '*king*', 'textColor': '#c8f4ff'}),
    ('Maul', 'maul', {'say': 'GRRRAAH!', 'colors': ['#ffffff', '#8a8070']}, 190),
    ('Continental Drop', 'landslide', {'kind': 'continent', 'say': 'Heel.', 'colors': ['#8a7a5a', '#5a4a3a', '#9a8a6a', '#b0a080'], 'end': 'CONTINENTAL!'}, 220),
    ('Granite', 200), cost=1000)

kit('crank', 'Crank', 'The Purple Lobster', 'A big purple lobster with a pressure-hose claw. Waves, bubbles and claws.', '#7a3ab0',
    R(4, 2, 4, 4, 3), {'maxHp': 1080, 'weight': 120, 'walkSpeed': 1.3, 'jumpVelocity': 5.3, 'pushWidth': 28},
    ('Claw Snap', 'strike', 'Tidal Pinch', 'wall'),
    [('shot', 'Water Jet', '236L', {'dmg': 40, 'vx': 6.5, 'cell': 'water'}),
     ('orb', 'Bubble Trap', '214L', {'dmg': 26, 'vx': 1, 'cell': 'bubble', 'stun': 22}),
     ('counter', 'Shell Guard', '214M', {'dmg': 96})],
    dict(name='High Tide', mode='boost', desc='The tide comes in: faster and tougher, more meter.',
         statOverrides={'walkSpeed': 1.7, 'defense': 1.2}, meter=1.3, look={'text': '*splash*', 'textColor': '#60c0ff'}),
    ('Sonic Jet', 'beam', {'colors': ['#40a0ff', '#c0e8ff', '#ffffff'], 'say': 'Faster than sound!', 'width': 20, 'char': 'no', 'end': 'KA-BOOM!'}, 170),
    ('Whirlpool', 'whirl', {'kind': 'water', 'colors': ['#1a7ab8', '#8ad8f8'], 'say': 'Down you go!', 'end': 'SUNK!'}, 190),
    ('Boiled', 0))

kit('crabnasty', 'Captain Crabnasty', 'Pirate of the Sea', 'A pirate crab captain with a cutlass claw, a cannon and a very bad temper.', '#d03020',
    R(4, 3, 4, 4, 3), {'maxHp': 1020, 'weight': 105, 'walkSpeed': 1.45, 'jumpVelocity': 5.4},
    ('Cutlass Slash', 'strike', 'Keelhaul', 'spin'),
    [('shot', 'Cannonball', '236L', {'dmg': 56, 'vx': 4, 'cell': 'cannonball'}),
     ('rush', 'Sideways Scuttle', '236M', {'dmg': 70, 'vx': 5.5, 'low': True}),
     ('lob', 'Grapeshot', '214L', {'dmg': 50, 'cell': 'cannonball', 'g': 0.14})],
    dict(name='Pirate King', mode='install', desc='Hoist the colours: +20% damage and more meter.', mult=1.2, meter=1.2,
         look={'text': '*yarr*', 'textColor': '#ffd040'}),
    ('Broadside', 'barrage', {'hits': 10, 'style': 'dash', 'colors': ['#ff6a40', '#303038'], 'say': 'FIRE ALL CANNONS!', 'words': ['BOOM', 'KA-BOOM'], 'end': 'SCUTTLED!'}, 190),
    ("Davy Jones' Locker", 'whirl', {'kind': 'water', 'colors': ['#0a5a98', '#3aa0d8'], 'say': 'To the locker with ye!', 'end': 'DAVY JONES!'}, 200),
    ('Ghost Ship', 150))

kit('bray', 'Bray', 'Warlord of the Troggles', 'A donkey warlord who commands the Troggles and charges in with his spear.', '#8a8a96',
    R(4, 3, 4, 4, 3), {'maxHp': 1060, 'weight': 110, 'walkSpeed': 1.45, 'jumpVelocity': 5.5},
    ('Spear Thrust', 'strike', 'War Cry', 'wall'),
    [('shot', 'Send a Troggle', '236L', {'dmg': 48, 'vx': 3.2, 'cell': 'troggle'}),
     ('rush', 'Spear Charge', '236M', {'dmg': 76, 'vx': 5.2}),
     ('orb', 'Troggle Swarm', '214L', {'dmg': 22, 'vx': 1.6, 'cell': 'troggle', 'rehit': 10})],
    dict(name='War Bray', mode='stance', desc='He sounds the war horn and grows huge: armour and +15% damage.',
         statOverrides={'defense': 1.3}, mult=1.15, scale=1.2, look={'text': '*HEE-HAW*', 'textColor': '#d8d0b0'}),
    ('Troggle Horde', 'stampede', {'kind': 'cell', 'cell': 'troggle', 'count': 40, 'say': 'TROGGLES! ATTACK!', 'words': ['STOMP', 'TROGGLE'], 'end': 'OVERRUN!'}, 200),
    ('Siege', 'landslide', {'kind': 'slide', 'say': 'Bring down the walls!', 'end': 'BESIEGED!'}, 180),
    ('Mule', 30))

kit('catrina', 'Catrina', 'The Potion Cat', 'A sly cat-creature who brews potions that make her bigger, stronger and meaner.', '#8a5ab0',
    R(3, 4, 4, 3, 4), {'maxHp': 960, 'weight': 90, 'walkSpeed': 1.65, 'dashSpeed': 4.6, 'jumpVelocity': 6},
    ('Claw Swipe', 'jab', 'Pounce Combo', 'multi'),
    [('lob', 'Potion Toss', '236L', {'dmg': 52, 'cell': 'potion'}),
     ('blink', 'Prowl', '214L', {'dmg': 66}),
     ('rising', 'Tail Lash', '623M', {'dmg': 76})],
    dict(name="Rep's Potion", mode='install', desc='She downs the potion and grows huge: +20% damage and tougher.',
         statOverrides={'defense': 1.2}, mult=1.2, scale=1.3, aura='#60e0a0', look={'text': '*glug glug*', 'textColor': '#60e0a0'}),
    ('Bubbling Cauldron', 'trap', {'shell': 'bubble', 'colors': ['#60e0a0', '#8a5ab0'], 'say': 'Into the brew!', 'finish': 'pop', 'lift': 90, 'end': 'BREWED!'}, 170),
    ('Nine Lives', 'barrage', {'hits': 9, 'style': 'teleport', 'colors': ['#ff60a0', '#8a5ab0'], 'say': 'Here, kitty kitty!', 'words': ['SWIPE', 'HISS'], 'end': 'NINE LIVES!'}, 190),
    ('Midnight', 200))

ROSTER = list(K)
assert len(ROSTER) == 13

CALLS = {'crabnasty': 'Arr, a landlubber!', 'catrina': 'One sip and I\'m twice your size.', 'bray': 'Troggles, take them!',
         'crank': 'Snip snap!', 'ruff': 'SCREEE!', 'crunch': 'Grrrr...', 'dragongang': 'Three on one, sounds fair.',
         'erebus': 'The wind takes all.', 'mimic': 'Hey, that\'s my face!', 'gnash': 'You look cold.', 'lavan': 'Burn.',
         'eminence': 'Kneel before the mountain.', 'grogar': 'Bow, little pony. Bow to Grogar.'}


def stage_for(i):
    return ['everfree', 'maretime_bay', 'everfree', 'maretime_bay', 'sweet_apple_acres', 'cloudsdale', 'canterlot', 'ponyville',
            'everfree', 'canterlot', 'cloudsdale', 'canterlot', 'canterlot'][i]


def cellify(b, sid, cell):
    """Point a special's projectile at one of the character's own cells."""
    for pid, proj in b.projs.items():
        if pid == f'{sid}_p':
            an = f'p_{TAG}_{cell}'
            b.anims[an] = {'loop': True, 'frames': [{'sprite': cell, 'ticks': 60}]}
            proj['anim'] = an
            proj.pop('look', None)


def awake_palette(cid, k, aw):
    if aw.get('obsidian'):
        return palette_map(cid, lambda c: shift(c, dl=-0.32, ds=-0.2, toward='#6a4aa0', amt=0.6))
    return palette_map(cid, lambda c: shift(c, dl=0.08, ds=0.1, toward=aw.get('aura') or k['color'], amt=0.3))


def build(cid):
    k = K[cid]
    m = META[cid]
    b = Builder(cid, {})
    b.tc(k['tc'], k['color'])
    for i, (shape, name, inp, o) in enumerate(k['sp']):
        sid = b.special(shape, name, inp, o, i + 1)
        if o.get('cell'):
            cellify(b, sid, o['cell'])
    # Awakened-only specials: built as extra states, swapped in by the awakening's stateOverrides.
    overrides = {}
    for i, (shape, name, inp, o) in enumerate(k['awsp']):
        sid = b.special(shape, name, inp, o, i + 4)
        b.cmds.pop()
        if o.get('cell'):
            cellify(b, sid, o['cell'])
        overrides[f'{TAG}_sp{i + 1}'] = sid
    cmd_b = b.super('superb', k['B'], True)
    cmd_a = b.super('supera', k['A'], False)
    b.cmds += [cmd_b, cmd_a]
    b.anims[f'p_{TAG}'] = {'loop': True, 'frames': [{'sprite': m['extras'][0], 'ticks': 60}]}

    stats = dict(k['stats'])
    aw = k['aw']
    aura = aw.get('aura') or k['color']
    alt_name, alt_hue = k['alt']
    palettes = [
        {'id': 'default', 'name': 'Classic', 'accent': k['color'], 'map': {}},
        {'id': 'alt', 'name': alt_name, 'accent': hexc(shift(tuple(int(k['color'][i:i + 2], 16) for i in (1, 3, 5)), dh=alt_hue / 360)),
         'lockedByDefault': True, 'unlockCost': 200, 'map': palette_map(cid, lambda c: shift(c, dh=alt_hue / 360, ds=-0.05))},
        {'id': 'awake', 'name': f"{aw['name']} (Awakened)", 'accent': aura, 'map': {} if aw.get('form') else awake_palette(cid, k, aw)},
    ]
    awakening = {'name': aw['name'], 'description': f"Spend 1 bar: {aw['desc']} The Super becomes {k['B'][0]}.", 'mode': aw['mode'],
                 'trigger': {'type': 'meter', 'resource': 'meter', 'cost': 1000}, 'durationFrames': 600, 'palette': 'awake', 'auraColor': aura}
    for src, dst in (('statOverrides', 'statOverrides'), ('mult', 'damageMultiplier'), ('meter', 'meterGainMultiplier'), ('scale', 'bodyScale'), ('look', 'look')):
        if aw.get(src):
            awakening[dst] = aw[src]
    if aw.get('form'):
        assert 'awake' in m['forms'], cid
        awakening['spritePrefix'] = f'{TAG}_{cid}.awake.'
    if aw['mode'] == 'stance':
        awakening.setdefault('statOverrides', {})
    if overrides:
        awakening['stateOverrides'] = overrides

    cpu = b.cpu
    hidden = set(overrides.values())
    for key in ('pokes', 'antiAir', 'zoning'):
        cpu[key] = [x for x in cpu[key] if x not in hidden]
    cpu['pokes'] = list(dict.fromkeys(cpu['pokes'])) or ['5M']
    cpu['combos'].append(['2L', '2M', cpu['antiAir'][0] if cpu['antiAir'] else (cpu['zoning'] or cpu['pokes'])[-1]])
    for key in ('antiAir', 'zoning'):
        if not cpu[key]:
            del cpu[key]
    if stats.get('walkSpeed') == 0:
        cpu['zoning'] = cpu.get('zoning', []) + [s for s in cpu['pokes'] if s not in cpu.get('zoning', [])]

    anchors = {'legLine': m['legLine'], 'front': 6, 'rear': -6, 'head': m['head'], 'horn': m['horn'], 'magic': k['color']}
    c = {
        'schema': 'mlb.character/1', 'id': cid,
        'name': k['name'], 'title': k['title'], 'description': k['blurb'], 'extends': 'base_pony',
        'groups': k['groups'], 'lockedByDefault': True, 'unlockCost': k['cost'], 'radar': k['radar'], 'stats': stats,
        'sprite': {'type': 'sheet', 'atlas': f'{TAG}pack', 'prefix': f'{TAG}_{cid}.', 'emblem': f'{TAG}_{cid}.mark', 'anchors': anchors,
                   'derive': {'charged': {'from': 'cast1', 'ops': [{'op': 'glow', 'at': 'horn', 'r': 3, 'color': k['color']}]}}},
        'resources': [{'id': 'meter', 'name': 'Power', 'kind': 'meter', 'max': 3000, 'start': 0, 'segments': 3, 'color': k['color']}],
        'palettes': palettes, 'animations': b.anims, 'projectiles': b.projs, 'states': b.states, 'commands': b.cmds,
        'cpu': cpu, 'awakening': awakening,
    }
    if k['mimic']:
        c['mimic'] = True
    return c


def main():
    roster = [{'id': cid, 'symbol': {'legend': {}}} for cid in ROSTER]
    configure(TAG, PACK, roster, {}, lambda pid: pid, lambda pid: {}, lambda pid: 'g1villain')
    os.makedirs(os.path.join(PACK, 'characters'), exist_ok=True)
    files = []
    for cid in ROSTER:
        c = build(cid)
        fn = f'characters/{cid}.json'
        with open(os.path.join(PACK, fn), 'w') as f:
            json.dump(c, f, indent=2)
            f.write('\n')
        files.append(fn)

    groups = [{'id': 'g1villain', 'name': 'G1 Foes', 'color': '#a03020', 'description': 'Villains, monsters and odd friends of the 1980s cartoons (G1 Pack 2).'}]
    rel = [
        {'attacker': 'g1', 'defender': 'g1villain', 'bonus': 'slight', 'note': 'Friendship beats villainy'},
        {'attacker': 'g1villain', 'defender': 'earth', 'bonus': 'slight', 'note': 'Monsters prey on the grounded'},
    ]
    json.dump({'schema': 'mlb.matchups/1', 'groups': groups, 'bonuses': {}, 'relationships': rel},
              open(os.path.join(PACK, 'matchup_chart.json'), 'w'), indent=2)

    order = ['crabnasty', 'catrina', 'bray', 'crank', 'ruff', 'crunch', 'dragongang', 'erebus', 'mimic', 'gnash', 'lavan', 'eminence', 'grogar']
    stages = [{'opponent': o, 'stage': stage_for(i), 'difficulty': min(8, 2 + i // 2) if o != 'grogar' else 9, 'rivalCallout': CALLS[o]} for i, o in enumerate(order)]
    ladder = {'schema': 'mlb.arcade/1', 'ladders': [{
        'id': 'villains_gauntlet', 'name': "Villains' Gauntlet", 'description': 'Twelve foes of the 1980s, then Grogar himself.',
        'stages': stages, 'clearReward': {'type': 'currency', 'amount': 800},
    }]}
    json.dump(ladder, open(os.path.join(PACK, 'arcade_ladders.json'), 'w'), indent=2)

    manifest = {
        'schema': 'mlb.addon/1', 'id': 'g1b-pack', 'name': 'G1 Pack Part 2', 'version': VERSION, 'author': 'My Little Beatdown',
        'description': '13 non-pony characters from the 1980s cartoons: Lavan, the Mimic, Ruff, His Royal Elevated Eminence, Grogar, G\'Nash, Erebus, the Dragon Gang, Crunch, Crank, Captain Crabnasty, Bray and Catrina.',
        'engine': '>=0.1.0 <1.0.0', 'dependencies': {},
        'contributes': {'atlases': ['sprites/g1b.atlas.json'], 'characters': files, 'matchups': 'matchup_chart.json',
                        'arcadeLadders': 'arcade_ladders.json'},
    }
    json.dump(manifest, open(os.path.join(PACK, 'addon.json'), 'w'), indent=2)
    print('wrote', len(files), 'characters')


if __name__ == '__main__':
    main()
