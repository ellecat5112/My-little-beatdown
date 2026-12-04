#!/usr/bin/env python3
"""
Generates the G2 Pack add-on: 32 G2 ponies plus 8 holiday ponies (gift-only,
handed out during holiday events), with addon.json, matchup chart, arcade
ladder and holiday gift entries. Names, colours and marks come from
scripts/g2/roster.json; sprites from `npx vite-node scripts/pack-bake.ts g2`.

    python3 scripts/g2/kits.py

Table format: see scripts/g1/kits.py (same builder, scripts/lib/ponykit.py).
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
from ponykit import R, configure, write_characters  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PACK = os.path.join(ROOT, 'public', 'addons-sample', 'g2-pack')
ROSTER = json.load(open(os.path.join(os.path.dirname(__file__), 'roster.json')))
BY_ID = {p['id']: p for p in ROSTER}
VERSION = '1.0.0'

K = {}


def kit(id, radar, tc, sp, aw, A, B, alt, stats=None):
    K[id] = dict(radar=radar, tc=tc, sp=sp, aw=aw, A=A, B=B, alt=alt, stats=stats or {})


# ================================================================ 1997
kit('lightheart', R(3, 3, 3, 4, 3),
    ('Kind Nudge', 'headbutt', 'Heartfelt Buck', 'launch'),
    [('shot', 'Heart Toss', '236L', {'dmg': 40, 'vx': 4.4}),
     ('counter', 'Open Heart', '214M', {'dmg': 95}),
     ('rising', 'Lifted Spirits', '623M', {'dmg': 78})],
    dict(name='Big Heart', mode='install', desc='All heart: 20% less damage taken and +10% damage.',
         statOverrides={'defense': 0.8}, mult=1.1, look={'text': '*aww*', 'textColor': '#ff80b0'}),
    ('Heart to Heart', 'trap', {'shell': 'heart', 'colors': ['#ff4fa0', '#ffc4dc', '#ffffff'], 'prop': 'heart', 'say': 'Let\'s be friends!', 'finish': 'pop', 'lift': 60}, 170),
    ('Heartfall', 'rain', {'prop': 'heart', 'colors': ['#ff4fa0', '#ffffff', '#ffb0d8'], 'say': 'Feel the love!', 'finish': 'giant', 'words': ['LOVE', 'HUG', 'AWW']}, 180),
    ('Rosy', 150))

kit('ivy', R(3, 3, 5, 3, 3),
    ('Vine Lash', 'strike', 'Creeper Sweep', 'sweep'),
    [('quake', 'Ivy Snare', '214L', {'dmg': 56, 'reach': 82}),
     ('shot', 'Leaf Dart', '236L', {'dmg': 36, 'vx': 5.2}),
     ('rush', 'Overgrowth', '41236H', {'dmg': 105, 'vx': 4.2, 'armor': True})],
    dict(name='Overgrown', mode='install', desc='Vines everywhere: +15% damage and more meter.',
         mult=1.15, meter=1.25, aura='#60d070'),
    ('Ivy League', 'bloom', {'prop': 'leaf', 'colors': ['#2a9a3a', '#70d070', '#fff4c8'], 'say': 'Stay a while!'}, 190),
    ('Green Cocoon', 'trap', {'shell': 'bud', 'colors': ['#2a9a3a', '#a0e080'], 'prop': 'leaf', 'say': 'All wrapped up!', 'finish': 'shatter', 'end': 'WEEDED OUT!'}, 170),
    ('Poison Ivy', 120))

kit('g2_sundance', R(4, 3, 3, 3, 3),
    ('Sunbeam Jab', 'jab', 'Solar Buck', 'launch'),
    [('shot', 'Sunray', '236L', {'dmg': 40, 'vx': 5.4}),
     ('rising', 'Daybreak Kick', '623M', {'dmg': 80}),
     ('rush', 'Heatwave', '236M', {'dmg': 70, 'vx': 5.4})],
    dict(name='High Noon', mode='boost', desc='The sun at its peak: +20% damage, a speedier dash.',
         mult=1.2, statOverrides={'dashSpeed': 5}, look={'text': '*sizzle*', 'textColor': '#ffd020'}),
    ('Sunburst', 'beam', {'colors': ['#ffd020', '#ff8020', '#fff8c0'], 'prop': 'sun', 'say': 'Good morning, sunshine!', 'width': 32, 'end': 'SUNBURNT!'}, 170),
    ('Solar Flare', 'skyfall', {'sky': 'day', 'prop': 'sun', 'colors': ['#ffd020', '#ff8020'], 'say': 'Up with the sun!', 'end': 'SUNDOWN!'}, 200),
    ('Sunset', 330))

kit('g2_morningglory', R(3, 3, 4, 3, 4),
    ('Dew Flick', 'strike', 'Bloom Buck', 'wall'),
    [('orb', 'Glory Bloom', '236L', {'dmg': 20, 'vx': 1.3, 'life': 120, 'rehit': 12}),
     ('quake', 'Root Grip', '214L', {'dmg': 54, 'reach': 70}),
     ('hop', 'Petal Hop', '214M', {'dmg': 68})],
    dict(name='First Light', mode='install', desc='She opens with the dawn: +15% damage and more meter.',
         mult=1.15, meter=1.3),
    ('Dawn Chorus', 'bloom', {'prop': 'morningglory', 'colors': ['#4060e0', '#c8b4ff', '#ffffff'], 'say': 'Rise and bloom!'}, 190),
    ('Morning Twister', 'whirl', {'kind': 'petals', 'prop': ['morningglory', 'leaf'], 'colors': ['#4060e0', '#ffffff', '#30a040'], 'say': 'Wakey wakey!', 'end': 'WILTED!'}, 180),
    ('Twilight Glory', 300))

kit('berrybright', R(3, 4, 3, 3, 3),
    ('Berry Bop', 'jab', 'Bramble Kick', 'multi'),
    [('lob', 'Berry Basket', '236L', {'dmg': 50}),
     ('shot', 'Seed Spit', '214L', {'dmg': 28, 'vx': 6, 'count': 2}),
     ('rush', 'Berry Rush', '236M', {'dmg': 68, 'vx': 5.6})],
    dict(name='Berry Season', mode='boost', desc='Ripe and ready: faster, +15% damage.',
         statOverrides={'walkSpeed': 2, 'dashSpeed': 5.2}, mult=1.15, look={'text': '*munch*', 'textColor': '#ff6080'}),
    ('Berry Bonanza', 'rain', {'prop': ['apple', 'peach'], 'colors': ['#c02050', '#ff6080', '#30a030'], 'say': 'Pick of the patch!', 'finish': 'bury', 'count': 90}, 180),
    ('Jam Session', 'barrage', {'hits': 14, 'prop': 'heart', 'colors': ['#c02050', '#ffd0e0'], 'say': 'Time to make jam!', 'words': ['SQUISH', 'SPLAT', 'MASH', 'JAM']}, 180),
    ('Blueberry', 230))

kit('cleverclover', R(3, 3, 4, 3, 5),
    ('Clever Tap', 'cast', 'Lucky Buck', 'launch'),
    [('shot', 'Four-Leaf', '236L', {'dmg': 38, 'vx': 4.6}),
     ('blink', 'Lucky Break', '214M', {'dmg': 60}),
     ('counter', 'Thought Ahead', '41236H', {'dmg': 100})],
    dict(name='Lucky Streak', mode='install', desc='Everything goes her way: +15% damage and much more meter.',
         mult=1.15, meter=1.4, look={'text': '*lucky!*', 'textColor': '#60d070'}),
    ('Pot of Gold', 'drop', {'prop': 'gem', 'size': 56, 'colors': ['#ffd020', '#20903a'], 'say': 'Lucky me!', 'end': 'OUT OF LUCK!'}, 160),
    ('Clover Field', 'rain', {'prop': 'leaf', 'colors': ['#20903a', '#60d070', '#ffd020'], 'say': 'Make a wish!', 'finish': 'burst', 'words': ['LUCKY', 'CLOVER', 'JACKPOT']}, 180),
    ('Shamrock', 160))

kit('petalblossom', R(3, 4, 4, 2, 4),
    ('Petal Spin', 'strike', 'Blossom Twirl', 'spin'),
    [('orb', 'Petal Flurry', '236L', {'dmg': 16, 'vx': 1.6, 'life': 120, 'rehit': 10}),
     ('rising', 'Pirouette Bloom', '623M', {'dmg': 78}),
     ('hop', 'Grand Leap', '214M', {'dmg': 66})],
    dict(name='Spring Dance', mode='boost', desc='Light as a petal: lighter jumps, an extra jump, +10% damage.',
         statOverrides={'gravity': 0.26, 'airJumps': 2}, mult=1.1),
    ('Petal Waltz', 'whirl', {'kind': 'petals', 'prop': 'blossom', 'colors': ['#ff70b8', '#ffe4f0', '#ffe040'], 'say': 'Dance with me!'}, 180),
    ('Cherry Blossom Stage', 'concert', {'colors': ['#ff70b8', '#ffe040', '#ffffff'], 'prop': ['blossom', 'note'], 'say': 'Curtain up!', 'words': ['TWIRL', 'LEAP', 'BOW'], 'end': 'ENCORE!'}, 190),
    ('Lily', 60))

kit('skyskimmer', R(3, 5, 3, 2, 3),
    ('Skim', 'jab', 'Cloud Buck', 'launch'),
    [('rush', 'Skimming Dash', '236M', {'dmg': 68, 'vx': 7}),
     ('dive', 'Cloud Dive', 'j.214M', {'dmg': 60}),
     ('rising', 'Slipstream', '623M', {'dmg': 76})],
    dict(name='Jet Stream', mode='boost', desc='Riding the jet stream: much faster, an extra air dash, +10% damage.',
         statOverrides={'dashSpeed': 5.8, 'airDashes': 2}, mult=1.1, look={'text': '*whoosh*', 'textColor': '#a8d8ff'}),
    ('Cloud Skimmer', 'barrage', {'hits': 14, 'style': 'dash', 'prop': 'sparkle', 'colors': ['#6a7aff', '#ffffff'], 'say': 'Catch me if you can!', 'words': ['ZIP', 'ZOOM', 'WHAM', 'SWOOSH']}, 180),
    ('Stratosphere', 'skyfall', {'sky': 'day', 'prop': 'sparkle', 'colors': ['#a8d8ff', '#ffffff'], 'say': 'Higher!', 'end': 'TOUCHDOWN!'}, 200),
    ('Storm Cloud', 230))

kit('sweetberry', R(3, 3, 3, 3, 4),
    ('Sweet Tap', 'jab', 'Strawberry Smash', 'bounce'),
    [('lob', 'Strawberry Lob', '236L', {'dmg': 50}),
     ('orb', 'Sugar Cloud', '214L', {'dmg': 18, 'vx': 1, 'life': 120, 'rehit': 12}),
     ('counter', 'Sweet Tooth', '214M', {'dmg': 92})],
    dict(name='Sugar High', mode='boost', desc='Way too much sugar: faster and +15% damage.',
         statOverrides={'walkSpeed': 2, 'dashSpeed': 5.2}, mult=1.15, look={'text': '*nom*', 'textColor': '#ff6080'}),
    ('Strawberry Shortcake', 'transform', {'into': 'candy', 'colors': ['#e02040', '#fff0f4'], 'say': 'Dessert time!', 'words': ['Yum!'], 'end': 'EATEN UP!'}, 180),
    ('Giant Strawberry', 'drop', {'prop': 'apple', 'size': 58, 'colors': ['#e02040', '#30a030'], 'say': 'Look up!', 'end': 'SQUASHED!'}, 160),
    ('Cream', 30))

# ================================================================ 1998
kit('cupcake', R(4, 2, 3, 4, 3),
    ('Whisk', 'strike', 'Rolling Pin', 'wall'),
    [('lob', 'Cupcake Toss', '236L', {'dmg': 52}),
     ('rush', 'Oven Mitt', '41236H', {'dmg': 112, 'vx': 4.4, 'armor': True}),
     ('quake', 'Flour Cloud', '214L', {'dmg': 52, 'reach': 70})],
    dict(name='Fresh Batch', mode='install', desc='Straight from the oven: +20% damage, 15% less taken.',
         mult=1.2, statOverrides={'defense': 0.85}, scale=[1.08, 1.06]),
    ('Bake Sale', 'rain', {'prop': 'cupcake', 'colors': ['#ff60b0', '#c08040', '#ffffff'], 'say': 'Fresh out the oven!', 'finish': 'giant', 'words': ['SPLAT', 'YUM', 'FROSTING']}, 180),
    ('Sprinkle Surprise', 'transform', {'into': 'candy', 'colors': ['#ff60b0', '#ffe8c0'], 'prop': 'cupcake', 'say': 'Sprinkles on top!', 'words': ['Sweet!'], 'end': 'HALF-BAKED!'}, 180),
    ('Chocolate', 330), stats={'maxHp': 1060})

kit('secrettale', R(3, 3, 4, 3, 5),
    ('Page Turn', 'cast', 'Plot Twist', 'launch'),
    [('shot', 'Paper Plane', '236L', {'dmg': 36, 'vx': 4.8}),
     ('blink', 'Chapter Skip', '214M', {'dmg': 62}),
     ('orb', 'Once Upon a Time', '214L', {'dmg': 20, 'vx': 1, 'life': 130, 'rehit': 12})],
    dict(name='The Final Chapter', mode='install', desc='She knows the ending: +15% damage, more meter.',
         mult=1.15, meter=1.35, look={'text': '*shh*', 'textColor': '#c0a0ff'}),
    ('Storybook Ending', 'portal', {'colors': ['#6030b0', '#fff8e0', '#ffd020'], 'prop': ['star', 'moon'], 'say': 'Once upon a time...', 'words': ['THE', 'END', 'FIN', 'TWIST']}, 190),
    ('Secret Garden', 'bloom', {'prop': 'rose', 'colors': ['#6030b0', '#c0a0ff', '#30a040'], 'say': 'Can you keep a secret?'}, 190),
    ('Midnight Ink', 220))

kit('sugarbelle', R(3, 3, 4, 3, 4),
    ('Ding', 'jab', 'Dong', 'multi'),
    [('orb', 'Bell Chime', '236L', {'dmg': 20, 'vx': 1.2, 'life': 110, 'rehit': 12}),
     ('shot', 'Sugar Cube', '214L', {'dmg': 36, 'vx': 5}),
     ('rising', 'Peal Up', '623M', {'dmg': 78})],
    dict(name='Ring In', mode='boost', desc='Every bell rings for her: +15% damage and a quicker dash.',
         mult=1.15, statOverrides={'dashSpeed': 5}, look={'text': '*ding*', 'textColor': '#ffd020'}),
    ('Wedding Bells', 'concert', {'colors': ['#ffc820', '#ff9ad0', '#ffffff'], 'prop': ['note', 'heart'], 'say': 'Ring-a-ding!', 'words': ['DING', 'DONG', 'CHIME'], 'end': 'RUNG OUT!'}, 190),
    ('Big Bell', 'drop', {'prop': 'gem', 'size': 60, 'colors': ['#ffc820', '#fff090'], 'say': 'For whom the bell tolls!', 'end': 'DONG!'}, 160),
    ('Silver Bell', 200))

kit('wingsong', R(3, 4, 4, 2, 4),
    ('Trill', 'jab', 'High Note', 'multi'),
    [('shot', 'Song Note', '236L', {'dmg': 36, 'vx': 4.2}),
     ('dive', 'Swan Dive', 'j.214M', {'dmg': 60}),
     ('orb', 'Echo', '214L', {'dmg': 18, 'vx': 1.4, 'life': 120, 'rehit': 12})],
    dict(name='Aria', mode='install', desc='She hits every note: +15% damage, more meter.',
         mult=1.15, meter=1.35, look={'text': '*laaa*', 'textColor': '#ff7ac0'}),
    ('Skyward Aria', 'concert', {'colors': ['#ff7ac0', '#c040a0', '#ffffff'], 'prop': 'note', 'say': 'Sing along!', 'words': ['LAAA', 'DO RE MI', 'TRILL'], 'end': 'BRAVA!'}, 190),
    ('Songbird Flock', 'stampede', {'kind': 'birds', 'colors': ['#ff7ac0', '#ffffff', '#ffe060'], 'say': 'Sing with me, friends!', 'count': 50, 'words': ['TWEET', 'CHIRP', 'SWOOP'], 'end': 'OFF KEY!'}, 180),
    ('Bluebird', 200))

kit('seabreeze', R(3, 4, 4, 3, 3),
    ('Splash', 'strike', 'Tide Kick', 'sweep'),
    [('shot', 'Sea Spray', '236L', {'dmg': 30, 'vx': 5, 'push': 3}),
     ('dive', 'Gull Dive', 'j.214M', {'dmg': 60}),
     ('rising', 'Waterspout', '623M', {'dmg': 78})],
    dict(name='High Tide', mode='boost', desc='The sea rises with her: 20% less damage taken, +10% damage.',
         statOverrides={'defense': 0.8}, mult=1.1),
    ('Tidal Wave', 'stampede', {'kind': 'waves', 'colors': ['#2080c0', '#ffffff', '#b8f0e8'], 'say': 'Surf\'s up!', 'words': ['SPLASH', 'CRASH', 'SPLOOSH'], 'end': 'WASHED UP!'}, 180),
    ('Seashell Whirlpool', 'whirl', {'kind': 'water', 'prop': ['shell', 'drop'], 'colors': ['#2080c0', '#b8f0e8'], 'say': 'Into the deep!', 'end': 'SHIPWRECKED!'}, 180),
    ('Coral', 340))

kit('moonshadow', R(4, 3, 4, 2, 4),
    ('Shade', 'cast', 'Eclipse Buck', 'launch'),
    [('shot', 'Crescent', '236L', {'dmg': 42, 'vx': 4.6}),
     ('blink', 'Shadow Step', '214M', {'dmg': 62}),
     ('sky', 'Moonfall', '214L', {'dmg': 48})],
    dict(name='New Moon', mode='install', desc='Darkness falls: +20% damage.',
         mult=1.2, aura='#8070ff', look={'text': '*...*', 'textColor': '#c0c0ff'}),
    ('Lunar Eclipse', 'skyfall', {'sky': 'night', 'prop': 'moon', 'colors': ['#5a4a9a', '#ffe060'], 'say': 'Lights out.', 'end': 'ECLIPSED!'}, 200),
    ('Shadow Realm', 'portal', {'colors': ['#5a4a9a', '#e0e0ff', '#201040'], 'prop': ['moon', 'star'], 'say': 'Welcome to the dark.', 'words': ['SHADOW', 'GLOOM', 'DUSK', 'VOID']}, 190),
    ('Harvest Moon', 30))

kit('satinsplash', R(3, 3, 4, 3, 3),
    ('Drizzle', 'jab', 'Downpour Buck', 'bounce'),
    [('orb', 'Rain Cloud', '236L', {'dmg': 18, 'vx': 1, 'life': 140, 'rehit': 12, 'up': -0.2}),
     ('rush', 'Puddle Slide', '214M', {'dmg': 64, 'vx': 6, 'low': True, 'sprite': 'pose.crlow1'}),
     ('quake', 'Splash Stomp', '214L', {'dmg': 54, 'reach': 70})],
    dict(name='Monsoon', mode='boost', desc='Pouring rain: faster slides and dashes, +15% damage.',
         statOverrides={'dashSpeed': 5.6}, mult=1.15, look={'text': '*splish*', 'textColor': '#80c0ff'}),
    ('Rainy Day', 'rain', {'prop': 'drop', 'colors': ['#3070ff', '#e0f0ff', '#ffffff'], 'say': 'Splish splash!', 'finish': 'bury', 'count': 100, 'words': ['PLIP', 'PLOP', 'SPLASH']}, 180),
    ('Soap Bubble Bath', 'trap', {'shell': 'bubble', 'colors': ['#c0e8ff', '#ffffff', '#3070ff'], 'prop': 'bubble', 'say': 'Bath time!', 'finish': 'pop', 'lift': 70}, 170),
    ('Satin Rose', 330))

kit('tipsytulip', R(3, 3, 3, 3, 4),
    ('Wobble', 'headbutt', 'Topple', 'sweep'),
    [('lob', 'Tulip Bulb', '236L', {'dmg': 48}),
     ('rush', 'Stumble', '214M', {'dmg': 70, 'vx': 4.6, 'sprite': 'pose.knockdown', 'low': True}),
     ('counter', 'Wibble Wobble', '41236H', {'dmg': 98})],
    dict(name='Dizzy Spell', mode='boost', desc='Hard to pin down: faster, an extra jump, +10% damage.',
         statOverrides={'walkSpeed': 2, 'airJumps': 2}, mult=1.1, look={'text': '*wobble*', 'textColor': '#ff5070'}),
    ('Tulip Tumble', 'bloom', {'prop': 'tulip', 'colors': ['#ff3050', '#fff0c8', '#30a030'], 'say': 'Whoopsie daisy!'}, 190),
    ('Dizzy Whirl', 'whirl', {'kind': 'petals', 'prop': 'tulip', 'colors': ['#ff3050', '#ffe040'], 'say': 'Round and round!', 'end': 'DIZZY!'}, 180),
    ('Golden Tulip', 180))

kit('daintydove', R(3, 3, 3, 4, 4),
    ('Feather Brush', 'jab', 'Peace Offering', 'launch'),
    [('shot', 'Olive Branch', '236L', {'dmg': 38, 'vx': 4.4}),
     ('dive', 'Dove Dive', 'j.214M', {'dmg': 58}),
     ('counter', 'Peacekeeper', '214M', {'dmg': 95})],
    dict(name='White Wings', mode='install', desc='Calm and untouchable: 25% less damage taken and +10% damage.',
         statOverrides={'defense': 0.75}, mult=1.1, aura='#ffffff'),
    ('Dove Release', 'stampede', {'kind': 'birds', 'colors': ['#ffffff', '#a0c8ff', '#f0f4ff'], 'say': 'Fly free!', 'count': 56, 'words': ['COO', 'FLAP', 'PEACE'], 'end': 'AT PEACE!'}, 180),
    ('Heavenly Light', 'beam', {'colors': ['#ffffff', '#a0c8ff', '#fff8c0'], 'prop': 'sparkle', 'say': 'Peace be with you!', 'width': 30, 'end': 'PACIFIED!'}, 170),
    ('Mourning Dove', 30))

# ================================================================ princesses (1999-2001)
kit('crystal', R(3, 3, 4, 4, 4),
    ('Facet', 'cast', 'Prism Buck', 'launch'),
    [('shot', 'Crystal Shard', '236L', {'dmg': 40, 'vx': 5, 'look': 'star', 'ice': True}),
     ('counter', 'Crystal Wall', '214M', {'dmg': 98}),
     ('quake', 'Geode', '214L', {'dmg': 56, 'reach': 72, 'ice': True})],
    dict(name='Crystal Heart', mode='install', desc='Diamond hard: 20% less damage taken, +15% damage.',
         statOverrides={'defense': 0.8}, mult=1.15, aura='#80d0ff', look={'text': '*shine*', 'textColor': '#80d0ff'}),
    ('Crystal Prison', 'trap', {'shell': 'crystal', 'colors': ['#80d0ff', '#ffffff', '#b080ff'], 'prop': 'gem', 'say': 'Crystal clear!', 'finish': 'shatter', 'end': 'SHATTERED!'}, 170),
    ('Prism Beam', 'beam', {'colors': ['#80d0ff', '#b080ff', '#ffffff'], 'prop': 'gem', 'say': 'Behold, the prism!', 'width': 32, 'end': 'REFRACTED!'}, 170),
    ('Rose Quartz', 120))

kit('twinklestar', R(3, 3, 5, 3, 4),
    ('Twinkle Tap', 'cast', 'Wishing Kick', 'launch'),
    [('sky', 'Wishing Star', '236L', {'dmg': 50}),
     ('orb', 'Stardust', '214L', {'dmg': 20, 'vx': 1.2, 'life': 120, 'rehit': 12}),
     ('blink', 'Shooting Star', '214M', {'dmg': 60})],
    dict(name='Make a Wish', mode='install', desc='Every wish comes true: +15% damage, more meter.',
         mult=1.15, meter=1.3, aura='#ffd020'),
    ('Wish Come True', 'rain', {'prop': 'star', 'colors': ['#ffd020', '#ff90c0', '#ffffff'], 'say': 'Make a wish!', 'finish': 'giant', 'words': ['TWINKLE', 'WISH', 'SPARKLE']}, 180),
    ('Constellation', 'skyfall', {'sky': 'space', 'prop': 'star', 'colors': ['#ffd020', '#ff90c0'], 'say': 'To the stars!', 'end': 'STARSTRUCK!'}, 200),
    ('North Star', 200))

kit('trixiebelle', R(3, 3, 4, 3, 4),
    ('Chime', 'cast', 'Royal Ring', 'multi'),
    [('orb', 'Silver Bell', '236L', {'dmg': 20, 'vx': 1.2, 'life': 110, 'rehit': 12}),
     ('rising', 'Bell Tower', '623M', {'dmg': 80}),
     ('shot', 'Tinkle', '214L', {'dmg': 32, 'vx': 5.6, 'count': 2})],
    dict(name='Royal Peal', mode='install', desc='The palace bells ring for her: +20% damage.',
         mult=1.2, look={'text': '*ding-a-ling*', 'textColor': '#ffd020'}),
    ('Bell Choir', 'concert', {'colors': ['#e050c0', '#ffd020', '#ffffff'], 'prop': 'note', 'say': 'Ring in the princess!', 'words': ['DING', 'DONG', 'CLANG'], 'end': 'RUNG OUT!'}, 190),
    ('Royal Bell', 'drop', {'prop': 'crown', 'size': 56, 'colors': ['#ffd020', '#e050c0'], 'say': 'Make way for royalty!', 'end': 'CROWNED!'}, 160),
    ('Plum Princess', 160))

kit('silverswirl', R(3, 4, 4, 3, 4),
    ('Swirl', 'cast', 'Silver Spiral', 'spin'),
    [('orb', 'Silver Swirl', '236L', {'dmg': 18, 'vx': 1.6, 'life': 110, 'rehit': 10}),
     ('rising', 'Spiral Up', '623M', {'dmg': 80}),
     ('rush', 'Twist Dash', '236M', {'dmg': 68, 'vx': 5.6})],
    dict(name='Silver Lining', mode='boost', desc='She spins faster and faster: +15% damage, faster dash.',
         mult=1.15, statOverrides={'dashSpeed': 5.4, 'walkSpeed': 1.9}),
    ('Silver Whirlpool', 'whirl', {'kind': 'wind', 'prop': 'sparkle', 'colors': ['#c0c0e0', '#ffffff', '#a070ff'], 'say': 'Round and round!'}, 180),
    ('Mirror Maze', 'portal', {'colors': ['#c0c0e0', '#a070ff', '#ffffff'], 'prop': ['gem', 'sparkle'], 'say': 'Which one is me?', 'words': ['SWIRL', 'SPIN', 'TWIST', 'GOTCHA']}, 190),
    ('Gold Swirl', 210))

kit('goldenlight', R(4, 3, 4, 3, 3),
    ('Gleam', 'cast', 'Golden Buck', 'wall'),
    [('shot', 'Golden Ray', '236L', {'dmg': 44, 'vx': 5.4}),
     ('counter', 'Gilded Guard', '214M', {'dmg': 100}),
     ('rising', 'Halo', '623M', {'dmg': 80})],
    dict(name='Golden Hour', mode='install', desc='She shines brightest: +20% damage, larger than life.',
         mult=1.2, scale=[1.1, 1.12], aura='#ffd020', look={'text': '*gleam*', 'textColor': '#ffd020'}),
    ('Gold Rush', 'rain', {'prop': ['gem', 'crown'], 'colors': ['#ffc010', '#fff080', '#ff8010'], 'say': 'All that glitters!', 'finish': 'giant', 'words': ['GOLD', 'GLEAM', 'CLINK']}, 180),
    ('Midas Touch', 'transform', {'into': 'stone', 'colors': ['#ffc010', '#ffe080'], 'say': 'Everything I touch...', 'words': ['Golden.'], 'end': 'GILDED!'}, 180),
    ('Rose Gold', 330), stats={'maxHp': 1000})

kit('silverrain', R(3, 3, 5, 3, 4),
    ('Raindrop', 'cast', 'Storm Buck', 'bounce'),
    [('sky', 'Silver Shower', '236L', {'dmg': 46}),
     ('orb', 'Rain Cloud', '214L', {'dmg': 18, 'vx': 0.8, 'life': 150, 'rehit': 14}),
     ('blink', 'Mist Step', '214M', {'dmg': 58})],
    dict(name='Silver Storm', mode='install', desc='The clouds open: +15% damage, more meter.',
         mult=1.15, meter=1.3, aura='#90a8d0'),
    ('Silver Downpour', 'rain', {'prop': 'drop', 'colors': ['#90a8d0', '#4070e0', '#ffffff'], 'say': 'Let it rain!', 'finish': 'bury', 'count': 110, 'words': ['PITTER', 'PATTER', 'SPLASH']}, 180),
    ('Thunderhead', 'skyfall', {'sky': 'night', 'prop': 'bolt', 'colors': ['#90a8d0', '#ffffff'], 'say': 'Storm\'s coming!', 'end': 'WASHED OUT!'}, 200),
    ('Gold Rain', 220))

kit('sapphire', R(4, 2, 4, 4, 4),
    ('Gem Tap', 'cast', 'Jewel Buck', 'wall'),
    [('shot', 'Sapphire Shard', '236L', {'dmg': 44, 'vx': 5, 'look': 'star'}),
     ('counter', 'Royal Treasury', '214M', {'dmg': 102}),
     ('quake', 'Gem Mine', '214L', {'dmg': 58, 'reach': 76})],
    dict(name='Crown Jewel', mode='install', desc='Priceless: +25% damage, 15% less taken.',
         mult=1.25, statOverrides={'defense': 0.85, 'walkSpeed': 1.3}, scale=[1.1, 1.15], look={'text': '*sparkle*', 'textColor': '#80b0ff'}),
    ('Treasure Vault', 'trap', {'shell': 'box', 'colors': ['#2050e0', '#ffd020'], 'prop': 'gem', 'say': 'Mine, all mine!', 'finish': 'drop', 'lift': 60}, 170),
    ('Sapphire Storm', 'barrage', {'hits': 14, 'prop': 'gem', 'colors': ['#2050e0', '#80b0ff', '#ffffff'], 'say': 'You can\'t afford me!', 'words': ['CLINK', 'GLINT', 'SMASH', 'CRACK']}, 180),
    ('Ruby', 230), stats={'maxHp': 1040, 'walkSpeed': 1.35})

kit('fuchsia', R(3, 4, 4, 3, 4),
    ('Petal Tap', 'cast', 'Vine Swing', 'spin'),
    [('shot', 'Fuchsia Bell', '236L', {'dmg': 38, 'vx': 4.6}),
     ('hop', 'Drop In', '214M', {'dmg': 68}),
     ('quake', 'Tangle', '214L', {'dmg': 54, 'reach': 72})],
    dict(name='Royal Garden', mode='install', desc='Her garden grows wild: +15% damage, more meter.',
         mult=1.15, meter=1.25, aura='#e01a90'),
    ('Hanging Garden', 'bloom', {'prop': 'flower', 'colors': ['#e01a90', '#a030e0', '#30a040'], 'say': 'Welcome to my garden!'}, 190),
    ('Petal Storm', 'whirl', {'kind': 'petals', 'prop': ['flower', 'rose'], 'colors': ['#e01a90', '#ffd0f4'], 'say': 'Blossom!', 'end': 'PRUNED!'}, 180),
    ('Lilac Princess', 300))

kit('nightstar', R(4, 3, 4, 2, 4),
    ('Starlight', 'cast', 'Nova Buck', 'launch'),
    [('shot', 'Star Bolt', '236L', {'dmg': 42, 'vx': 5.2, 'look': 'star'}),
     ('sky', 'Meteor', '214L', {'dmg': 50}),
     ('blink', 'Twinkle Out', '214M', {'dmg': 60})],
    dict(name='Brightest Star', mode='install', desc='She outshines the night: +20% damage, more meter.',
         mult=1.2, meter=1.2, aura='#ffe040'),
    ('Meteor Shower', 'rain', {'prop': 'star', 'colors': ['#ffe040', '#ffffff', '#303070'], 'say': 'Make a wish!', 'finish': 'burst', 'count': 80, 'words': ['FWOOSH', 'BOOM', 'STAR']}, 180),
    ('Supernova', 'beam', {'colors': ['#ffe040', '#ffffff', '#8080ff'], 'prop': 'star', 'say': 'Shine!', 'width': 30, 'end': 'SUPERNOVA!'}, 170),
    ('Day Star', 200))

# ================================================================ 2000 / 2002 earth and pegasi
kit('brightbramley', R(4, 2, 3, 4, 3),
    ('Bramble Bump', 'headbutt', 'Orchard Buck', 'wall'),
    [('lob', 'Sour Apple', '236L', {'dmg': 54}),
     ('rush', 'Harvest Charge', '41236H', {'dmg': 112, 'vx': 4.4, 'armor': True}),
     ('quake', 'Root Stomp', '214L', {'dmg': 58, 'reach': 70})],
    dict(name='Cider Season', mode='install', desc='Tough as old roots: +20% damage, 15% less taken.',
         mult=1.2, statOverrides={'defense': 0.85}, scale=[1.08, 1.06]),
    ('Orchard Rain', 'rain', {'prop': 'apple', 'colors': ['#60c030', '#c03030', '#a0e060'], 'say': 'Harvest time!', 'finish': 'giant', 'words': ['THUNK', 'BONK', 'CRUNCH']}, 180),
    ('Apple Cart', 'stampede', {'kind': 'prop', 'prop': 'apple', 'colors': ['#60c030', '#c03030'], 'say': 'Everything must go!', 'count': 40, 'words': ['ROLL', 'TUMBLE', 'SMASH'], 'end': 'APPLE-SAUCED!'}, 180),
    ('Red Delicious', 330), stats={'maxHp': 1060})

kit('sunsparkle', R(3, 5, 3, 2, 3),
    ('Glint', 'jab', 'Sparkle Buck', 'launch'),
    [('shot', 'Sparkle Shot', '236L', {'dmg': 34, 'vx': 6, 'count': 2}),
     ('dive', 'Sunbeam Dive', 'j.214M', {'dmg': 62}),
     ('rush', 'Glitter Dash', '236M', {'dmg': 70, 'vx': 6.6})],
    dict(name='Dazzle', mode='boost', desc='Too bright to look at: faster, an extra air dash, +10% damage.',
         statOverrides={'dashSpeed': 5.6, 'airDashes': 2}, mult=1.1, look={'text': '*sparkle*', 'textColor': '#ffc020'}),
    ('Dazzling Dash', 'barrage', {'hits': 14, 'style': 'dash', 'prop': 'sparkle', 'colors': ['#ffc020', '#ff60a0', '#ffffff'], 'say': 'Dazzled yet?', 'words': ['FLASH', 'GLINT', 'SPARK', 'POW']}, 180),
    ('Sunshower', 'skyfall', {'sky': 'sunset', 'prop': 'sun', 'colors': ['#ffc020', '#ff60a0'], 'say': 'Here comes the sun!', 'end': 'SUNSTRUCK!'}, 200),
    ('Moonsparkle', 200))

kit('applepie', R(4, 2, 3, 4, 3),
    ('Pie Pan', 'strike', 'Lattice Kick', 'bounce'),
    [('lob', 'Pie in the Sky', '236L', {'dmg': 54}),
     ('counter', 'Cooling Rack', '214M', {'dmg': 96}),
     ('hop', 'Rolling Pin Drop', '623M', {'dmg': 72})],
    dict(name='Fresh From the Oven', mode='install', desc='Piping hot: +20% damage and armour on everything heavy.',
         mult=1.2, statOverrides={'defense': 0.9}, look={'text': '*steam*', 'textColor': '#ffd080'}),
    ('Pie Fight', 'barrage', {'hits': 12, 'prop': 'cupcake', 'colors': ['#d09040', '#c02020', '#ffffff'], 'say': 'Pie fight!', 'words': ['SPLAT', 'SPLOT', 'CREAM', 'PIE']}, 180),
    ('The Biggest Pie', 'drop', {'prop': 'apple', 'size': 62, 'colors': ['#d09040', '#c02020'], 'say': 'Order up!', 'end': 'PIE-FACED!'}, 160),
    ('Blueberry Pie', 220), stats={'maxHp': 1060})

kit('bluepearl', R(3, 3, 4, 4, 3),
    ('Clam Snap', 'jab', 'Pearl Buck', 'launch'),
    [('shot', 'Pearl Shot', '236L', {'dmg': 40, 'vx': 4.8}),
     ('orb', 'Bubble Trail', '214L', {'dmg': 16, 'vx': 1, 'life': 140, 'rehit': 12, 'up': -0.2}),
     ('counter', 'Clamshell', '214M', {'dmg': 96})],
    dict(name='Deep Dive', mode='install', desc='Pressure of the deep: 25% less damage taken, +10% damage.',
         statOverrides={'defense': 0.75}, mult=1.1, aura='#6080c0'),
    ('Pearl of the Deep', 'trap', {'shell': 'bubble', 'colors': ['#a0c0e0', '#f0f8ff', '#4070d0'], 'prop': 'shell', 'say': 'Hold your breath!', 'finish': 'pop', 'lift': 80}, 170),
    ('Undertow', 'skyfall', {'sky': 'sea', 'prop': 'shell', 'colors': ['#4070d0', '#a0c0e0'], 'say': 'Down we go!', 'end': 'SUNK!'}, 200),
    ('White Pearl', 200))

kit('globetrotter', R(3, 4, 4, 3, 3),
    ('Postcard', 'jab', 'Jet Lag', 'wall'),
    [('shot', 'Paper Map', '236L', {'dmg': 36, 'vx': 5}),
     ('dive', 'Touchdown', 'j.214M', {'dmg': 62}),
     ('rush', 'Express Flight', '236M', {'dmg': 70, 'vx': 6.4})],
    dict(name='Frequent Flyer', mode='boost', desc='Seen it all: much longer flight, +15% damage.',
         statOverrides={'flight': {'mode': 'hover', 'speed': 1.7, 'maxFrames': 200}}, mult=1.15),
    ('Around the World', 'portal', {'colors': ['#3080e0', '#40b040', '#ffffff'], 'prop': ['compass', 'hotair'], 'say': 'Next stop: everywhere!', 'words': ['PARIS', 'TOKYO', 'CAIRO', 'RIO']}, 200),
    ('Hot Air Tour', 'skyfall', {'sky': 'day', 'prop': 'hotair', 'colors': ['#3080e0', '#ffe040'], 'say': 'All aboard!', 'end': 'JET LAGGED!'}, 200),
    ('Desert Sand', 40))

# ================================================================ holiday ponies (gift-only)
kit('midnightfizz', R(4, 4, 4, 2, 3),
    ('Countdown', 'cast', 'Midnight Strike', 'multi'),
    [('shot', 'Party Popper', '236L', {'dmg': 30, 'vx': 5.6, 'count': 2}),
     ('lob', 'Rocket', '214L', {'dmg': 54, 'g': 0.16}),
     ('blink', 'Stroke of Twelve', '214M', {'dmg': 62})],
    dict(name='Happy New Year', mode='install', desc='The clock strikes twelve: +20% damage, more meter.',
         mult=1.2, meter=1.25, look={'text': '*pop!*', 'textColor': '#ffd020'}),
    ('Ten, Nine, Eight...', 'rain', {'prop': 'firework', 'colors': ['#ffd020', '#ff50c0', '#40c0ff', '#ffffff'], 'say': 'Count with me!', 'finish': 'burst', 'words': ['THREE', 'TWO', 'ONE', 'BOOM']}, 190),
    ('Midnight Spectacular', 'beam', {'colors': ['#ffd020', '#ff50c0', '#40c0ff'], 'prop': ['firework', 'star'], 'say': 'HAPPY NEW YEAR!', 'width': 32, 'end': 'AULD LANG SYNE!'}, 170),
    ('Confetti', 300))

kit('candyheart', R(3, 4, 3, 3, 4),
    ('Love Tap', 'jab', 'Smooch', 'launch'),
    [('shot', 'Valentine', '236L', {'dmg': 40, 'vx': 4.6}),
     ('rush', 'Special Delivery', '236M', {'dmg': 70, 'vx': 6}),
     ('counter', 'Heartbreaker', '214M', {'dmg': 96})],
    dict(name='True Love', mode='install', desc='Love conquers all: +15% damage and more meter.',
         mult=1.15, meter=1.3, aura='#ff4080', look={'text': '*smooch*', 'textColor': '#ff80b0'}),
    ('Love Letter', 'trap', {'shell': 'heart', 'colors': ['#e02050', '#ffffff', '#ff90c0'], 'prop': 'heart', 'say': 'Be my valentine!', 'finish': 'shatter', 'end': 'HEARTBROKEN!'}, 170),
    ('Box of Chocolates', 'transform', {'into': 'candy', 'colors': ['#e02050', '#804020'], 'prop': 'heart', 'say': 'Sweets for my sweet!', 'words': ['Mwah!'], 'end': 'LOVESICK!'}, 180),
    ('Rosebud', 300))

kit('thawflurry', R(3, 5, 3, 3, 3),
    ('Sweep', 'strike', 'Snowmelt Kick', 'sweep'),
    [('rush', 'Snow Plough', '236M', {'dmg': 68, 'vx': 6.4}),
     ('dive', 'Icicle Drop', 'j.214M', {'dmg': 60}),
     ('orb', 'Spring Breeze', '214L', {'dmg': 16, 'vx': 2.4, 'life': 80, 'rehit': 8, 'push': 2.4})],
    dict(name='Wrap It Up', mode='boost', desc='Winter is over: much faster and +10% damage.',
         statOverrides={'walkSpeed': 2.1, 'dashSpeed': 5.8}, mult=1.1, look={'text': '*whistle*', 'textColor': '#60c0a0'}),
    ('Big Thaw', 'transform', {'into': 'snowman', 'colors': ['#80c0ff', '#60c0a0'], 'prop': 'snowflake', 'say': 'Time to melt!', 'words': ['Drip...'], 'end': 'SPRING IS HERE!'}, 180),
    ('Clean Sweep', 'whirl', {'kind': 'snow', 'colors': ['#ffffff', '#80c0ff', '#60c0a0'], 'say': 'Winter Wrap Up!', 'words': ['SWEEP', 'SWISH', 'CLEAR'], 'end': 'WRAPPED UP!'}, 180),
    ('Spring Green', 120))

kit('solsticeshine', R(4, 3, 4, 3, 3),
    ('Sunrise', 'strike', 'Zenith Buck', 'launch'),
    [('shot', 'Solar Flare', '236L', {'dmg': 42, 'vx': 5.4}),
     ('dive', 'Sunset Dive', 'j.214M', {'dmg': 62}),
     ('rising', 'Daybreak', '623M', {'dmg': 80})],
    dict(name='Longest Day', mode='install', desc='The sun never sets: +20% damage, faster flight.',
         mult=1.2, statOverrides={'dashSpeed': 5.2}, aura='#ffd020'),
    ('Raise the Sun', 'skyfall', {'sky': 'sunset', 'prop': 'sun', 'colors': ['#ffd020', '#ff7010'], 'say': 'Celebrate the sun!', 'end': 'SUNSET!'}, 200),
    ('Solar Crown', 'beam', {'colors': ['#ffd020', '#ff7010', '#fff8c0'], 'prop': ['sun', 'crown'], 'say': 'Behold the summer sun!', 'width': 34, 'end': 'SCORCHED!'}, 170),
    ('Eclipse', 200))

kit('mapledash', R(3, 5, 3, 3, 3),
    ('Leaf Kick', 'jab', 'Pile Jump', 'bounce'),
    [('rush', 'Running Start', '236M', {'dmg': 70, 'vx': 7}),
     ('shot', 'Maple Seed', '236L', {'dmg': 34, 'vx': 5.6}),
     ('hop', 'Leaf Pile Leap', '214M', {'dmg': 68})],
    dict(name='Full Gallop', mode='boost', desc='First across the line: much faster, +10% damage.',
         statOverrides={'walkSpeed': 2.2, 'dashSpeed': 6}, mult=1.1, look={'text': '*crunch*', 'textColor': '#ffc040'}),
    ('Running of the Leaves', 'stampede', {'kind': 'ponies', 'colors': ['#d0743a', '#ffc040', '#e04010', '#a05020'], 'say': 'And they\'re off!', 'count': 40, 'words': ['GALLOP', 'CRUNCH', 'RUSTLE'], 'end': 'FINISH LINE!'}, 190),
    ('Autumn Gust', 'whirl', {'kind': 'wind', 'prop': 'leaf', 'colors': ['#e04010', '#ffc040', '#a05020'], 'say': 'Fall is here!', 'end': 'RAKED!'}, 180),
    ('Sugar Maple', 330))

kit('pumpkinhex', R(4, 3, 4, 2, 4),
    ('Hex', 'cast', 'Cauldron Kick', 'launch'),
    [('lob', 'Jack-o\'-Lantern', '236L', {'dmg': 54}),
     ('orb', 'Wisp', '214L', {'dmg': 20, 'vx': 1, 'life': 140, 'rehit': 12}),
     ('blink', 'Vanish', '214M', {'dmg': 62})],
    dict(name='Witching Hour', mode='install', desc='Midnight on Nightmare Night: +20% damage and more meter.',
         mult=1.2, meter=1.2, aura='#ff8010', look={'text': '*cackle*', 'textColor': '#ff8010'}),
    ('Trick or Treat', 'transform', {'into': 'candy', 'colors': ['#ff8010', '#3a2a50'], 'say': 'Trick or treat!', 'words': ['Trick!'], 'end': 'NO TREATS!'}, 180),
    ('Haunted Hollow', 'portal', {'colors': ['#ff8010', '#3a2a50', '#40a040'], 'prop': ['moon', 'leaf'], 'say': 'Boo!', 'words': ['BOO', 'EEK', 'HEX', 'CACKLE']}, 190),
    ('Ghostly', 180))

kit('hollyhearth', R(3, 3, 3, 4, 4),
    ('Jingle', 'jab', 'Yule Buck', 'wall'),
    [('lob', 'Present', '236L', {'dmg': 52}),
     ('quake', 'Snowdrift', '214L', {'dmg': 54, 'reach': 76, 'ice': True}),
     ('counter', 'Warm Welcome', '214M', {'dmg': 96})],
    dict(name='Warmth of Friendship', mode='install', desc='The fire of friendship: 20% less damage taken, +15% damage.',
         statOverrides={'defense': 0.8}, mult=1.15, aura='#ff4040', look={'text': '*jingle*', 'textColor': '#40c050'}),
    ('Gift Wrapped', 'transform', {'into': 'gift', 'colors': ['#d02030', '#208a30'], 'prop': 'bow', 'say': 'Happy Hearth\'s Warming!', 'words': ['For you!'], 'end': 'UNWRAPPED!'}, 180),
    ('Windigo Chase', 'whirl', {'kind': 'snow', 'colors': ['#ffffff', '#a0d0ff', '#d02030'], 'say': 'Keep the fire lit!', 'words': ['BRRR', 'HOWL', 'WHOOSH'], 'end': 'WARMED UP!'}, 180),
    ('Mistletoe', 120))

kit('jadelantern', R(3, 4, 4, 3, 4),
    ('Lantern Swing', 'cast', 'Dragon Kick', 'spin'),
    [('orb', 'Paper Lantern', '236L', {'dmg': 20, 'vx': 0.8, 'life': 140, 'rehit': 12, 'up': -0.3}),
     ('shot', 'Firecracker', '214L', {'dmg': 30, 'vx': 5.6, 'count': 2}),
     ('rising', 'Dragon Rise', '623M', {'dmg': 80})],
    dict(name='Year of the Pony', mode='install', desc='Luck and fire: +20% damage.',
         mult=1.2, aura='#ffd020', look={'text': '*bang*', 'textColor': '#ffd020'}),
    ('Lantern Festival', 'skyfall', {'sky': 'night', 'prop': 'balloon', 'colors': ['#e83030', '#ffd040'], 'say': 'Light the way!', 'end': 'LIT UP!'}, 200),
    ('Dragon Dance', 'stampede', {'kind': 'prop', 'prop': 'firework', 'colors': ['#e83030', '#ffd040', '#20a060'], 'say': 'Happy new year!', 'count': 40, 'words': ['BANG', 'POP', 'DRAGON'], 'end': 'GOOD FORTUNE!'}, 190),
    ('Gold Lantern', 60))

assert len(K) == 40 and set(K) == set(BY_ID), set(BY_ID) ^ set(K)

# Bits to unlock (a win pays about 120). The princesses cost more; Sapphire is the ladder boss.
PRICES = {'crystal': 900, 'twinklestar': 900, 'trixiebelle': 900, 'silverswirl': 900, 'goldenlight': 1000,
          'silverrain': 900, 'fuchsia': 900, 'sapphire': 1500, 'nightstar': 1000}


def unlock(pid):
    return {'giftOnly': True} if 'holiday' in BY_ID[pid] else {'unlockCost': PRICES.get(pid, 600)}


def main():
    configure('g2', PACK, ROSTER, K, lambda pid: pid, unlock, lambda pid: 'holiday' if 'holiday' in BY_ID[pid] else 'g2')
    files = write_characters(ROSTER)

    groups = [{'id': 'g2', 'name': 'G2', 'color': '#9ad8ff', 'description': 'Ponyland ponies of 1997-2002 (G2 Pack).'},
              {'id': 'holiday', 'name': 'Holiday', 'color': '#ffd040', 'description': 'Holiday ponies, gifted during events (G2 Pack).'}]
    rel = [
        {'attacker': 'g2', 'defender': 'g1', 'bonus': 'slight', 'note': 'The next generation learned from the classics'},
        {'attacker': 'friends', 'defender': 'g2', 'bonus': 'slight', 'note': 'Friendship is magic'},
        {'attacker': 'holiday', 'defender': 'friends', 'bonus': 'slight', 'note': 'Holiday spirit'},
    ]
    json.dump({'schema': 'mlb.matchups/1', 'groups': groups, 'bonuses': {}, 'relationships': rel},
              open(os.path.join(PACK, 'matchup_chart.json'), 'w'), indent=2)

    calls = {
        'lightheart': 'Let\'s be friends! After this.', 'ivy': 'You look tangled up.',
        'skyskimmer': 'Try to keep up!', 'cupcake': 'Fresh out of the oven!', 'secrettale': 'I know how this ends.',
        'moonshadow': 'The moon is up. So am I.', 'crystal': 'Crystal clear: you lose.', 'goldenlight': 'All that glitters is mine.',
        'sapphire': 'Ponyland\'s treasure is not for you.',
    }
    where = ['ponyville', 'sweet_apple_acres', 'cloudsdale', 'everfree', 'ponyville', 'everfree', 'canterlot', 'cloudsdale', 'canterlot']
    stages = [{'opponent': o, 'stage': where[i], 'difficulty': 2 + i // 2 if o != 'sapphire' else 8, 'rivalCallout': c} for i, (o, c) in enumerate(calls.items())]
    ladder = {'schema': 'mlb.arcade/1', 'ladders': [{
        'id': 'ponyland', 'name': 'Ponyland Royal Tour', 'description': 'Eight Ponyland ponies, then Princess Sapphire.',
        'stages': stages, 'clearReward': {'type': 'currency', 'amount': 600},
    }]}
    json.dump(ladder, open(os.path.join(PACK, 'arcade_ladders.json'), 'w'), indent=2)

    # Each holiday pony is a gift during its event (added to the core holiday's gift list).
    holidays = {'schema': 'mlb.holidays/1', 'holidays': [
        {'id': p['holiday'], 'extend': True, 'gifts': [{'giftId': f"g2_gift_{p['id']}", 'name': f"{p['name']} joins you!", 'type': 'character', 'id': p['id']}]}
        for p in ROSTER if 'holiday' in p]}
    json.dump(holidays, open(os.path.join(PACK, 'holidays.json'), 'w'), indent=2)

    manifest = {
        'schema': 'mlb.addon/1', 'id': 'g2-pack', 'name': 'G2 Pack', 'version': VERSION, 'author': 'My Little Beatdown',
        'description': '32 Ponyland ponies from 1997-2002 (16 earth ponies, 6 pegasi, 10 unicorns incl. 8 princesses) plus 8 holiday ponies gifted during holiday events. Each has a personal combo, three specials, an awakening and two cinematic supers.',
        'engine': '>=0.1.0 <1.0.0', 'dependencies': {},
        'contributes': {'atlases': ['sprites/g2.atlas.json'], 'characters': files, 'matchups': 'matchup_chart.json',
                        'arcadeLadders': 'arcade_ladders.json', 'holidays': 'holidays.json'},
    }
    json.dump(manifest, open(os.path.join(PACK, 'addon.json'), 'w'), indent=2)
    print('wrote', len(files), 'characters')


if __name__ == '__main__':
    main()
