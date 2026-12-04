#!/usr/bin/env python3
"""
Generates the G1 Pack add-on: 32 character files, addon.json, matchup chart,
arcade ladder and achievements, from the table below and scripts/g1/roster.json
(names, colours, marks; the sprites come from scripts/pack-bake.ts g1).

    python3 scripts/g1/kits.py

Every pony gets: a two-hit personal combo off 5L, three specials built from
shared move shapes (shot, lob, orb, sky, rush, rising, dive, quake, counter,
hop, blink) with their own names and numbers, an awakening, and two
cinematic supers (default + awakened) that use the data-driven cutscene
templates (render/cineTemplates.ts) with their own settings.
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
from ponykit import R, configure, write_characters  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PACK = os.path.join(ROOT, 'public', 'addons-sample', 'g1-pack')
ROSTER = json.load(open(os.path.join(os.path.dirname(__file__), 'roster.json')))
BY_ID = {p['id']: p for p in ROSTER}

# ------------------------------------------------------------- the table
# tc:  (tc1 name, tc1 style, tc2 name, tc2 finisher)
#      tc1 style: jab | strike | headbutt | stomp | cast
#      finisher: launch | bounce | wall | sweep | multi | spin
# sp:  (shape, name, input, {options})
# aw:  awakening dict (name, mode, desc, + optional stats/mult/look/scale/meter/aura)
# A/B: (super name, template, params, hold)   A = default, B = awakened
K = {}

def kit(id, radar, tc, sp, aw, A, B, alt, stats=None):
    K[id] = dict(radar=radar, tc=tc, sp=sp, aw=aw, A=A, B=B, alt=alt, stats=stats or {})

# ---------------- Earth ponies
kit('applejack', R(4, 2, 3, 4, 2),
    ('Wooden Spoon', 'strike', 'Kitchen Slip', 'sweep'),
    [('lob', 'Apple Lob', '236L', {'dmg': 55}),
     ('rush', 'Tumble Trip', '214M', {'dmg': 70, 'vx': 4.5, 'sprite': 'pose.knockdown', 'low': True}),
     ('counter', 'Oops-a-Daisy', '41236H', {'dmg': 95})],
    dict(name='Kitchen Disaster', mode='boost', desc='Everything she touches goes wrong for you: +20% damage and armour on her rush.',
         mult=1.2, look={'text': '*oops*', 'textColor': '#ffe070'}),
    ('Apple Harvest', 'rain', {'prop': 'apple', 'colors': ['#e02020', '#30a030', '#ffe070'], 'say': 'Soup\'s on!', 'finish': 'giant', 'words': ['BONK', 'THUNK', 'PLOP']}, 190),
    ('Bake-Off Blowout', 'transform', {'into': 'candy', 'colors': ['#f09848', '#ff5070'], 'say': 'Taste test!', 'words': ['Bon appetit!'], 'end': 'OVERCOOKED!'}, 180),
    ('Green Apple', 90), stats={'maxHp': 1060})

kit('cottoncandy', R(2, 4, 3, 3, 4),
    ('Polka Pat', 'jab', 'Sugar Spin', 'spin'),
    [('orb', 'Cotton Puff', '236L', {'dmg': 22, 'vx': 1.4, 'life': 120}),
     ('hop', 'Polka Hop', '214M', {'dmg': 65}),
     ('rising', 'Sweet Twirl', '623M', {'dmg': 80})],
    dict(name='Sugar Rush', mode='boost', desc='Faster walk, dash and jumps for 10 seconds.',
         statOverrides={'walkSpeed': 2.1, 'dashSpeed': 5.2, 'airJumps': 2}, mult=1.1, look={'text': '*bzzz*', 'textColor': '#ff80c0'}),
    ('Cotton Cocoon', 'trap', {'shell': 'cotton', 'colors': ['#ffa8cc', '#ffe0f0', '#ff60a0'], 'prop': 'cotton', 'say': 'So fluffy!', 'finish': 'pop', 'words': ['squish', 'fluff', 'poof']}, 170),
    ('The First Six', 'stampede', {'kind': 'ponies', 'colors': ['#ffa8cc', '#ffe070', '#a0d0ff', '#c8a0ff', '#f09848', '#ffffff'], 'say': 'Girls, NOW!', 'count': 36, 'end': 'DREAM VALLEY!'}, 200),
    ('Mint Candy', 150))

kit('blossom', R(3, 3, 4, 3, 3),
    ('Petal Brush', 'strike', 'Root Kick', 'sweep'),
    [('shot', 'Petal Shot', '236L', {'dmg': 38, 'vx': 4.6}),
     ('quake', 'Root Snare', '214L', {'dmg': 55, 'reach': 70}),
     ('rising', 'Spring Rise', '623M', {'dmg': 75})],
    dict(name='Full Bloom', mode='install', desc='Petals everywhere: +15% damage and more meter from hits.',
         mult=1.15, meter=1.3, scale=[1.05, 1.08]),
    ('Garden of Thorns', 'bloom', {'prop': 'blossom', 'colors': ['#c060f0', '#ff80d0', '#ffe040'], 'say': 'Bloom for me!'}, 190),
    ('Petal Storm', 'whirl', {'kind': 'petals', 'prop': ['blossom', 'flower'], 'colors': ['#c060f0', '#ff80d0', '#ffffff'], 'say': 'Spring is HERE!', 'end': 'DEADHEADED!'}, 180),
    ('Lilac', 210))

kit('bluebelle', R(3, 3, 3, 5, 3),
    ('Leader\'s Jab', 'jab', 'Star Buck', 'launch'),
    [('shot', 'Star Toss', '236L', {'dmg': 40, 'vx': 4.2, 'look': 'star'}),
     ('orb', 'Belle Chime', '214L', {'dmg': 20, 'vx': 1.0, 'life': 110, 'rehit': 12}),
     ('rush', 'Leader\'s Charge', '41236H', {'dmg': 110, 'vx': 5, 'armor': True})],
    dict(name='Leader\'s Resolve', mode='boost', desc='She keeps the others safe: takes 25% less damage and hits 10% harder.',
         statOverrides={'defense': 0.75}, mult=1.1),
    ('Wish Upon a Star', 'rain', {'prop': 'star', 'colors': ['#ffe066', '#4a7aff', '#ffffff'], 'say': 'Make a wish!', 'finish': 'burst', 'words': ['TWINKLE', 'PING', 'SHINE']}, 180),
    ('Starlit Flight', 'skyfall', {'sky': 'night', 'prop': 'star', 'colors': ['#4a7aff', '#ffe066'], 'say': 'Follow me!', 'words': ['STARFALL!'], 'end': 'LIGHTS OUT!'}, 200),
    ('Sapphire', 300))

kit('butterscotch', R(3, 3, 4, 3, 3),
    ('Flit', 'jab', 'Monarch Buck', 'wall'),
    [('orb', 'Butterfly Swarm', '236L', {'dmg': 18, 'vx': 1.6, 'life': 130, 'rehit': 10}),
     ('rush', 'Butter Dash', '214M', {'dmg': 75, 'vx': 5.2}),
     ('rising', 'Flutter Kick', '623M', {'dmg': 78})],
    dict(name='Kaleidoscope', mode='install', desc='Butterflies cling to her: +15% damage and an armoured rush.',
         mult=1.15, stateOverrides={}),
    ('Migration', 'stampede', {'kind': 'butterflies', 'colors': ['#ff9020', '#ffd040', '#ffffff', '#ff6040'], 'say': 'Fly, my friends!', 'count': 60, 'words': ['FLUTTER', 'FLAP', 'SWOOP']}, 180),
    ('Sunset Flight', 'skyfall', {'sky': 'sunset', 'prop': 'butterfly', 'colors': ['#ff9020', '#ffd040'], 'say': 'Hold on tight!', 'end': 'GROUNDED!'}, 190),
    ('Blue Morpho', 180))

kit('minty', R(3, 3, 3, 3, 3),
    ('Clumsy Bump', 'headbutt', 'Sock Snap', 'bounce'),
    [('shot', 'Mint Flick', '236L', {'dmg': 34, 'vx': 6.2}),
     ('counter', 'Sock Snag', '214M', {'dmg': 90}),
     ('quake', 'Trip Up', '2363L', {'dmg': 50, 'reach': 56})],
    dict(name='Mint Condition', mode='boost', desc='Fresh breath, fresh moves: +15% damage and a speedier dash.',
         mult=1.15, statOverrides={'dashSpeed': 5}, look={'text': '*crunch*', 'textColor': '#a0ffd0'}),
    ('Mint Avalanche', 'rain', {'prop': 'mint', 'colors': ['#20b060', '#ffffff', '#a0ffd0'], 'say': 'Have a mint!', 'finish': 'bury', 'count': 90}, 170),
    ('One Giant Sock', 'drop', {'prop': 'sock', 'size': 60, 'colors': ['#ff70a0', '#ffffff'], 'say': 'Found my sock!', 'end': 'DARNED!'}, 160),
    ('Cherry Mint', 200))

kit('snuzzle', R(3, 2, 3, 5, 2),
    ('Nuzzle', 'headbutt', 'Big Snuggle', 'launch'),
    [('orb', 'Snooze Bubble', '236L', {'dmg': 16, 'vx': 0.9, 'life': 150, 'rehit': 14, 'stun': 30}),
     ('rush', 'Pillow Bump', '214M', {'dmg': 80, 'vx': 3.6, 'armor': True}),
     ('rising', 'Wake-Up Call', '623M', {'dmg': 72})],
    dict(name='Snuggle Up', mode='install', desc='Big, soft and hard to move: 30% less damage taken, armour on her rush.',
         statOverrides={'defense': 0.7, 'walkSpeed': 1.2}, scale=[1.15, 1.1], look={'text': '*zzz*', 'textColor': '#d0d0ff'}),
    ('Group Hug', 'trap', {'shell': 'heart', 'colors': ['#ff80b0', '#ffffff'], 'prop': 'heart', 'say': 'Hug time!', 'finish': 'drop', 'words': ['squeeze', 'hug', 'SQUEEZE']}, 170),
    ('Sweet Dreams', 'skyfall', {'sky': 'dream', 'prop': 'moon', 'colors': ['#c0c0ff', '#ffb0e0'], 'say': 'Night night!', 'words': ['ZZZ...'], 'end': 'OUT COLD!'}, 210),
    ('Pewter', 260), stats={'maxHp': 1100, 'walkSpeed': 1.3})

kit('licketysplit', R(3, 4, 3, 2, 4),
    ('Scoop', 'strike', 'Sprinkle Kick', 'multi'),
    [('lob', 'Scoop Lob', '236L', {'dmg': 50}),
     ('orb', 'Brain Freeze', '214L', {'dmg': 20, 'vx': 2, 'life': 80, 'rehit': 10}),
     ('rush', 'Sprinkle Slide', '236M', {'dmg': 60, 'vx': 5.5, 'low': True, 'sprite': 'pose.crlow1'})],
    dict(name='Triple Scoop', mode='boost', desc='Three scoops of speed: faster everything, +10% damage.',
         statOverrides={'walkSpeed': 2, 'dashSpeed': 5.4}, mult=1.1, look={'text': '*slurp*', 'textColor': '#ffc0e0'}),
    ('Ice Cream Social', 'drop', {'prop': 'cone', 'size': 56, 'colors': ['#ff80c0', '#ffe0a0', '#ffffff'], 'say': 'Who wants a scoop?', 'end': 'SPLAT!'}, 160),
    ('Brain Freeze Sundae', 'transform', {'into': 'ice', 'colors': ['#bfe8ff', '#ff80c0'], 'say': 'Chill out!', 'words': ['Brr!'], 'end': 'BRAIN FREEZE!'}, 180),
    ('Mint Chip', 120))

kit('posey', R(3, 3, 4, 3, 3),
    ('Trowel Tap', 'stomp', 'Weed Pull', 'bounce'),
    [('lob', 'Tulip Toss', '236L', {'dmg': 48}),
     ('quake', 'Thorn Patch', '214L', {'dmg': 58, 'reach': 80}),
     ('hop', 'Garden Hop', '214M', {'dmg': 70})],
    dict(name='Green Hoof', mode='install', desc='Her garden fights with her: +15% damage, more meter.',
         mult=1.15, meter=1.25),
    ('Tulip Mania', 'bloom', {'prop': 'tulip', 'colors': ['#ff3a7a', '#ffe040', '#ff8020'], 'say': 'Grow, grow, GROW!'}, 190),
    ('Spring Planting', 'rain', {'prop': ['tulip', 'flower', 'leaf'], 'colors': ['#ff3a7a', '#30a040'], 'say': 'Planting season!', 'finish': 'giant', 'words': ['PLANT', 'SPROUT', 'DIG']}, 180),
    ('Bluebell', 200))

kit('bubbles', R(2, 3, 4, 3, 4),
    ('Soap Swipe', 'jab', 'Bubble Buck', 'launch'),
    [('orb', 'Bubble Blow', '236L', {'dmg': 18, 'vx': 1.2, 'life': 140, 'rehit': 12, 'up': -0.2}),
     ('rush', 'Soap Slide', '214M', {'dmg': 65, 'vx': 6, 'low': True, 'sprite': 'pose.crlow1'}),
     ('rising', 'Pop Up', '623M', {'dmg': 76})],
    dict(name='Bubble Bath', mode='install', desc='Bubbles everywhere: slower to fall, extra jump, +10% damage.',
         statOverrides={'gravity': 0.24, 'airJumps': 2}, mult=1.1, look={'text': '*blub*', 'textColor': '#9ad6ff'}),
    ('Bubble Trouble', 'trap', {'shell': 'bubble', 'colors': ['#9ad6ff', '#ffffff', '#c0a0ff'], 'prop': 'bubble', 'say': 'Pop goes the pony!', 'finish': 'pop', 'lift': 80}, 170),
    ('Bath Time', 'whirl', {'kind': 'fizz', 'colors': ['#9ad6ff', '#c0f0ff', '#ffffff'], 'say': 'Rub-a-dub-dub!', 'end': 'SQUEAKY CLEAN!'}, 180),
    ('Lagoon', 190))

kit('peachy', R(4, 2, 3, 4, 2),
    ('Fuzzy Bump', 'headbutt', 'Pit Stop', 'wall'),
    [('shot', 'Peach Pit', '236L', {'dmg': 45, 'vx': 5}),
     ('rush', 'Orchard Charge', '41236H', {'dmg': 115, 'vx': 4.4, 'armor': True}),
     ('counter', 'Peachy Keen', '214M', {'dmg': 95})],
    dict(name='Ripe', mode='install', desc='Fully ripe and twice as tough: +20% damage, 15% less taken.',
         mult=1.2, statOverrides={'defense': 0.85}, scale=[1.1, 1.08]),
    ('Peach Orchard', 'rain', {'prop': 'peach', 'colors': ['#ffa070', '#ff6a50', '#40a040'], 'say': 'Pick of the crop!', 'finish': 'giant'}, 180),
    ('Fuzz Buster', 'barrage', {'hits': 12, 'prop': 'peach', 'colors': ['#ffa070', '#ffd0a0'], 'say': 'Just peachy!', 'words': ['FUZZ', 'BOP', 'SQUISH', 'PIT']}, 180),
    ('Plum', 280), stats={'maxHp': 1080})

kit('bowtie', R(3, 3, 4, 3, 4),
    ('Ribbon Flick', 'strike', 'Big Bow', 'spin'),
    [('shot', 'Ribbon Lash', '236L', {'dmg': 36, 'vx': 4.4}),
     ('quake', 'Tie Down', '214L', {'dmg': 52, 'reach': 64}),
     ('rising', 'Twirl Up', '623M', {'dmg': 78})],
    dict(name='All Tied Up', mode='boost', desc='Neat as a bow: +15% damage, a faster dash and quicker meter.',
         mult=1.15, meter=1.2, statOverrides={'dashSpeed': 5}),
    ('Wrapped Up', 'trap', {'shell': 'ribbon', 'colors': ['#ff4aa8', '#ffffff'], 'prop': 'bow', 'say': 'Hold still!', 'finish': 'drop', 'lift': 50}, 170),
    ('Special Delivery Bow', 'transform', {'into': 'gift', 'colors': ['#4a8aff', '#ff4aa8'], 'say': 'A present for you!', 'words': ['For me?'], 'end': 'RETURN TO SENDER!'}, 180),
    ('Navy Bow', 180))

kit('sundance', R(3, 4, 3, 3, 3),
    ('Shuffle', 'jab', 'Sun Stomp', 'bounce'),
    [('shot', 'Sun Toss', '236L', {'dmg': 40, 'vx': 4.8}),
     ('orb', 'Sun Dance', '214L', {'dmg': 22, 'vx': 0, 'life': 70, 'rehit': 10, 'near': True}),
     ('rush', 'Shuffle Step', '236M', {'dmg': 68, 'vx': 5.4})],
    dict(name='Showtime', mode='boost', desc='She dances circles round you: faster, +15% damage.',
         statOverrides={'walkSpeed': 2, 'dashSpeed': 5.2}, mult=1.15, look={'text': '*dancing*', 'textColor': '#ffe040'}),
    ('Main Stage', 'concert', {'colors': ['#ffe040', '#ff80c0', '#ffa020'], 'prop': ['note', 'star'], 'say': 'Hit it!', 'words': ['STEP', 'KICK', 'TURN'], 'end': 'BRAVO!'}, 190),
    ('Solar Spotlight', 'beam', {'colors': ['#ffe040', '#ffa020', '#fff6c0'], 'prop': 'sun', 'say': 'Feel the sunshine!', 'width': 30, 'end': 'SUNBURNT!'}, 170),
    ('Moondance', 220))

# ---------------- Pegasi
kit('firefly', R(4, 5, 2, 2, 3),
    ('Bolt Jab', 'jab', 'Lightning Buck', 'launch'),
    [('rush', 'Bolt Dash', '236M', {'dmg': 70, 'vx': 7}),
     ('dive', 'Sky Dive', 'j.214M', {'dmg': 60}),
     ('shot', 'Thunder Shot', '236L', {'dmg': 42, 'vx': 6})],
    dict(name='Thunder Flyer', mode='boost', desc='Pure speed: faster flight and dashes, an extra air dash, +10% damage.',
         statOverrides={'dashSpeed': 5.6, 'airDashes': 2}, mult=1.1, look={'text': '*zoom*', 'textColor': '#80c0ff'}),
    ('Lightning Loop', 'barrage', {'hits': 14, 'style': 'dash', 'prop': 'bolt', 'colors': ['#3a8aff', '#ff60c0', '#ffffff'], 'say': 'Try to keep up!', 'words': ['ZAP', 'WHAM', 'ZING', 'POW']}, 180),
    ('Thunderhead', 'skyfall', {'sky': 'night', 'prop': 'bolt', 'colors': ['#3a8aff', '#ffffff'], 'say': 'Up we go!', 'words': ['KA-BOOM!'], 'end': 'THUNDERSTRUCK!'}, 190),
    ('Storm Front', 230))

kit('medley', R(3, 3, 4, 3, 4),
    ('Tempo Tap', 'jab', 'Crescendo', 'multi'),
    [('shot', 'Melody Note', '236L', {'dmg': 36, 'vx': 4, 'up': 0}),
     ('orb', 'Harmony', '214L', {'dmg': 20, 'vx': 1.2, 'life': 120, 'rehit': 12}),
     ('dive', 'Downbeat', 'j.214M', {'dmg': 58})],
    dict(name='Encore', mode='install', desc='The music carries her: +15% damage and much more meter.',
         mult=1.15, meter=1.4, look={'text': '*la la*', 'textColor': '#c080ff'}),
    ('Ballad', 'concert', {'colors': ['#7a40d0', '#40c0a0', '#ffffff'], 'prop': 'note', 'say': 'A one, a two...', 'words': ['LA LA LA', 'DO RE MI', 'FORTISSIMO'], 'end': 'ENCORE!'}, 190),
    ('Symphony Storm', 'whirl', {'kind': 'notes', 'colors': ['#7a40d0', '#40c0a0', '#ffe060'], 'say': 'Feel the music!', 'words': ['TA-DA', 'CLANG', 'BOOM'], 'end': 'FINALE!'}, 180),
    ('Sheet Music', 120))

kit('windwhistler', R(3, 4, 4, 3, 3),
    ('Breeze', 'strike', 'Whistle Kick', 'wall'),
    [('shot', 'Whistle Gust', '236L', {'dmg': 30, 'vx': 5, 'push': 3.2}),
     ('rising', 'Updraft', '623M', {'dmg': 76}),
     ('dive', 'Gale Dive', 'j.214M', {'dmg': 60})],
    dict(name='Tailwind', mode='boost', desc='The wind at her back: faster walk, dash and flight, +10% damage.',
         statOverrides={'walkSpeed': 2, 'dashSpeed': 5.2}, mult=1.1),
    ('Whirlwind Whistle', 'whirl', {'kind': 'wind', 'prop': ['leaf', 'whistle'], 'colors': ['#a0e0ff', '#ffffff', '#80c080'], 'say': 'Listen to the wind!'}, 180),
    ('Flock Together', 'stampede', {'kind': 'birds', 'colors': ['#3a6aff', '#ffffff', '#a0e0ff'], 'say': 'Everyone, fly!', 'count': 50, 'words': ['TWEET', 'PECK', 'SWOOP'], 'end': 'FLOCKED!'}, 180),
    ('Sky Blue', 200))

kit('surprise', R(3, 5, 3, 2, 3),
    ('Boo!', 'jab', 'Pop!', 'bounce'),
    [('lob', 'Balloon Pop', '236L', {'dmg': 46, 'g': 0.08}),
     ('rush', 'SURPRISE!', '214M', {'dmg': 72, 'vx': 6.4, 'invuln': True}),
     ('rising', 'Loop-de-Loop', '623M', {'dmg': 80})],
    dict(name='SURPRISE!!', mode='boost', desc='Way too much energy: much faster, an extra jump, +10% damage.',
         statOverrides={'walkSpeed': 2.2, 'dashSpeed': 5.6, 'airJumps': 2}, mult=1.1, look={'text': '*SURPRISE*', 'textColor': '#ffe040'}),
    ('Balloon Bonanza', 'trap', {'shell': 'balloon', 'colors': ['#ff4060', '#ffe040', '#40a0ff'], 'prop': 'balloon', 'say': 'SURPRISE!', 'finish': 'pop', 'lift': 90}, 170),
    ('Out of Nowhere', 'portal', {'colors': ['#ffe040', '#ff4060', '#40a0ff'], 'prop': ['balloon', 'star'], 'say': 'Guess who!', 'words': ['BOO!', 'GOTCHA', 'SURPRISE', 'HI!']}, 190),
    ('Blue Raspberry', 180))

kit('heartthrob', R(3, 3, 3, 3, 4),
    ('Blown Kiss', 'jab', 'Heartbreaker', 'launch'),
    [('shot', 'Heart Shot', '236L', {'dmg': 40, 'vx': 4.2, 'up': 0}),
     ('counter', 'Swoon', '214M', {'dmg': 92}),
     ('dive', 'Cupid Dive', 'j.214M', {'dmg': 58})],
    dict(name='Lovestruck', mode='install', desc='Head over hooves: +15% damage and more meter from every hit.',
         mult=1.15, meter=1.3, look={'text': '*swoon*', 'textColor': '#ff80b0'}),
    ('Love Letters', 'rain', {'prop': 'heart', 'colors': ['#ff3a6a', '#ffb0d0', '#ffffff'], 'say': 'Be mine!', 'finish': 'burst', 'words': ['XOXO', 'SMOOCH', 'LOVE']}, 180),
    ('Heart of Glass', 'trap', {'shell': 'heart', 'colors': ['#ff3a6a', '#ffffff'], 'prop': 'heart', 'say': 'You stole my heart!', 'finish': 'shatter', 'end': 'HEARTBROKEN!'}, 170),
    ('Lilac Love', 300))

kit('northstar', R(3, 4, 4, 3, 3),
    ('Bearing', 'strike', 'Due North', 'launch'),
    [('shot', 'Compass Shot', '236L', {'dmg': 40, 'vx': 5, 'look': 'star'}),
     ('orb', 'Guiding Star', '214L', {'dmg': 20, 'vx': 1.4, 'life': 120, 'rehit': 12, 'up': -0.3}),
     ('dive', 'Polar Dive', 'j.214M', {'dmg': 62})],
    dict(name='True North', mode='boost', desc='She never loses her way: +15% damage and faster flight.',
         mult=1.15, statOverrides={'dashSpeed': 5}),
    ('Night Navigation', 'skyfall', {'sky': 'space', 'prop': 'compass', 'colors': ['#ffd040', '#80c0ff'], 'say': 'This way!', 'end': 'LOST!'}, 200),
    ('Off the Map', 'portal', {'colors': ['#ffd040', '#80c0ff', '#ffffff'], 'prop': ['compass', 'star'], 'say': 'Take a shortcut!', 'words': ['NORTH', 'SOUTH', 'EAST', 'WEST']}, 190),
    ('Aurora', 150))

kit('paradise', R(3, 3, 4, 3, 3),
    ('Beach Swat', 'strike', 'Sand Kick', 'sweep'),
    [('shot', 'Sun Shot', '236L', {'dmg': 40, 'vx': 4.4}),
     ('rising', 'Parasol Twirl', '623M', {'dmg': 78}),
     ('dive', 'Cannonball', 'j.214M', {'dmg': 64})],
    dict(name='Vacation Mode', mode='boost', desc='Relaxed and unbothered: 20% less damage taken, +10% damage.',
         statOverrides={'defense': 0.8}, mult=1.1, look={'text': '*relaxing*', 'textColor': '#ffe080'}),
    ('Surf\'s Up', 'stampede', {'kind': 'waves', 'colors': ['#3aa0d8', '#ffffff'], 'say': 'Surf\'s up!', 'words': ['SPLASH', 'SPLOOSH', 'WAVE'], 'end': 'WIPEOUT!'}, 180),
    ('Whirlpool', 'whirl', {'kind': 'water', 'prop': ['shell', 'drop'], 'colors': ['#3aa0d8', '#8ad8f8'], 'say': 'Swim time!', 'end': 'SOAKED!'}, 180),
    ('Lagoon', 180))

kit('lofty', R(3, 2, 5, 3, 3),
    ('Sandbag', 'stomp', 'Ballast Drop', 'bounce'),
    [('sky', 'Balloon Drop', '236L', {'dmg': 50}),
     ('rising', 'Lift Off', '623M', {'dmg': 74}),
     ('quake', 'Ballast', '214L', {'dmg': 56, 'reach': 70})],
    dict(name='High Altitude', mode='install', desc='She rides the thermals: much longer flight, +15% damage.',
         statOverrides={'flight': {'mode': 'hover', 'speed': 1.7, 'maxFrames': 220}}, mult=1.15),
    ('Up, Up and Away', 'skyfall', {'sky': 'day', 'prop': 'hotair', 'colors': ['#ff5a3a', '#ffe040'], 'say': 'Going up!', 'end': 'TOUCHDOWN!'}, 200),
    ('Hot Air Crash', 'drop', {'prop': 'hotair', 'size': 60, 'colors': ['#ff5a3a', '#ffe040', '#806040'], 'say': 'Look out below!', 'end': 'CRASH LANDING!'}, 160),
    ('Sky High', 200))

kit('morningglory', R(3, 3, 4, 3, 3),
    ('Dewdrop', 'jab', 'Daybreak Buck', 'launch'),
    [('shot', 'Dawn Petal', '236L', {'dmg': 38, 'vx': 4.4}),
     ('rising', 'Sunrise', '623M', {'dmg': 78}),
     ('dive', 'Dew Dive', 'j.214M', {'dmg': 60})],
    dict(name='Daybreak', mode='install', desc='The sun comes up for her: +15% damage, more meter.',
         mult=1.15, meter=1.2),
    ('Morning Bloom', 'bloom', {'prop': 'morningglory', 'colors': ['#6a60ff', '#c0b0ff', '#ffe040'], 'say': 'Good morning!'}, 190),
    ('Sunrise Flight', 'skyfall', {'sky': 'sunset', 'prop': 'sun', 'colors': ['#ff9040', '#6a60ff'], 'say': 'Rise and shine!', 'end': 'GOOD NIGHT!'}, 200),
    ('Dusk', 280))

kit('rosedust', R(4, 3, 3, 3, 4),
    ('Royal Swat', 'strike', 'Queen\'s Buck', 'wall'),
    [('shot', 'Thorn Shot', '236L', {'dmg': 42, 'vx': 5}),
     ('counter', 'Royal Decree', '214M', {'dmg': 100}),
     ('dive', 'Rose Dive', 'j.214M', {'dmg': 62})],
    dict(name='Queen of the Flutters', mode='install', desc='Her Majesty takes the field: +20% damage, bigger and grander.',
         mult=1.2, scale=[1.1, 1.15], look={'text': '*royal*', 'textColor': '#ff80c0'}),
    ('Thorny Throne', 'whirl', {'kind': 'petals', 'prop': 'rose', 'colors': ['#d01040', '#ff80c0', '#30a040'], 'say': 'Kneel!', 'end': 'DETHRONED!'}, 180),
    ('Flutter Valley Charge', 'stampede', {'kind': 'ponies', 'colors': ['#ff80c0', '#c080ff', '#ffe060', '#80d0ff'], 'say': 'Flutter Ponies, to me!', 'count': 34, 'words': ['FLUTTER', 'CHARGE', 'STOMP'], 'end': 'BY ROYAL DECREE!'}, 200),
    ('Thornrose', 300))

# ---------------- Unicorns
kit('twilightg1', R(3, 4, 4, 2, 5),
    ('Twinkle', 'cast', 'Star Kick', 'launch'),
    [('shot', 'Star Flash', '236L', {'dmg': 40, 'vx': 5, 'look': 'star'}),
     ('blink', 'Blink', '214M', {'dmg': 60}),
     ('orb', 'Twinkle Burst', '214L', {'dmg': 20, 'vx': 1.4, 'life': 100, 'rehit': 10})],
    dict(name='Twinkle Twinkle', mode='boost', desc='Her horn shines bright: faster, +15% damage.',
         statOverrides={'walkSpeed': 1.9, 'dashSpeed': 5.2}, mult=1.15),
    ('Blink and Gone', 'portal', {'colors': ['#e070ff', '#ffe066', '#ffffff'], 'prop': 'star', 'say': 'Now you see me...', 'words': ['BLINK', 'ZAP', 'FLASH', 'POP']}, 190),
    ('Twinkle Beam', 'beam', {'colors': ['#e070ff', '#ffe066', '#ffffff'], 'prop': 'star', 'say': 'Twinkle twinkle!', 'width': 30, 'end': 'STARSTRUCK!'}, 170),
    ('Starry Night', 230))

kit('moondancer', R(3, 4, 3, 3, 4),
    ('Plié', 'jab', 'Grand Jeté', 'spin'),
    [('shot', 'Moon Disc', '236L', {'dmg': 40, 'vx': 4.6}),
     ('rising', 'Pirouette', '623M', {'dmg': 80}),
     ('hop', 'Moonlit Leap', '214M', {'dmg': 68})],
    dict(name='Moonrise', mode='install', desc='She dances by moonlight: +15% damage, lighter on her hooves.',
         mult=1.15, statOverrides={'gravity': 0.26, 'airJumps': 2}),
    ('Over the Moon', 'skyfall', {'sky': 'night', 'prop': 'moon', 'colors': ['#ffe680', '#c0a0ff'], 'say': 'Dance with me!', 'end': 'LUNATIC!'}, 200),
    ('Moonlight Ballet', 'concert', {'colors': ['#c0a0ff', '#ffe680', '#ffffff'], 'prop': ['moon', 'star', 'note'], 'say': 'And... curtain!', 'words': ['PIROUETTE', 'ARABESQUE', 'JETE'], 'end': 'CURTAIN CALL!'}, 190),
    ('Eclipse', 200))

kit('glory', R(3, 3, 4, 3, 4),
    ('Frost Tap', 'cast', 'Icicle Buck', 'bounce'),
    [('shot', 'Snowflake', '236L', {'dmg': 38, 'vx': 4.2, 'ice': True}),
     ('rising', 'Icicle Rise', '623M', {'dmg': 78}),
     ('quake', 'Frost Patch', '214L', {'dmg': 54, 'reach': 76, 'ice': True})],
    dict(name='Blizzard Queen', mode='install', desc='Winter answers her: +15% damage, more meter, a snowy coat.',
         mult=1.15, meter=1.2, aura='#c0e8ff'),
    ('Snow Pony', 'transform', {'into': 'snowman', 'colors': ['#4a8aff', '#ffffff'], 'prop': 'snowflake', 'say': 'Let it snow!', 'words': ['Brrr!'], 'end': 'MELTDOWN!'}, 180),
    ('Whiteout', 'whirl', {'kind': 'snow', 'colors': ['#e8f6ff', '#4a8aff'], 'say': 'Winter is here!', 'words': ['WHOOSH', 'BRRR', 'FREEZE'], 'end': 'FROZEN SOLID!'}, 180),
    ('Midnight Snow', 220))

kit('sparkler', R(4, 3, 4, 2, 4),
    ('Spark', 'cast', 'Flare Buck', 'launch'),
    [('shot', 'Sparkler Shot', '236L', {'dmg': 30, 'vx': 5.4, 'count': 2}),
     ('lob', 'Firecracker', '214L', {'dmg': 52, 'g': 0.16}),
     ('blink', 'Flash Step', '214M', {'dmg': 58})],
    dict(name='Fireworks Finale', mode='install', desc='Everything goes bang: +20% damage.',
         mult=1.2, look={'text': '*fizzle*', 'textColor': '#ffe060'}),
    ('Grand Finale', 'rain', {'prop': 'firework', 'colors': ['#ff6060', '#ffe060', '#60a0ff', '#ffffff'], 'say': 'Light it up!', 'finish': 'burst', 'words': ['BANG', 'CRACKLE', 'FWOOSH']}, 180),
    ('Golden Flare', 'beam', {'colors': ['#ffd040', '#ff8040', '#ffffff'], 'prop': ['firework', 'sparkle'], 'say': 'Ooooh! Aaaah!', 'width': 28, 'end': 'KABOOM!'}, 170),
    ('Sea Spark', 160))

kit('gusty', R(3, 4, 4, 3, 3),
    ('Leaf Slice', 'strike', 'Gale Buck', 'wall'),
    [('shot', 'Leaf Cutter', '236L', {'dmg': 38, 'vx': 5.6}),
     ('orb', 'Gust', '214L', {'dmg': 14, 'vx': 2.6, 'life': 70, 'rehit': 8, 'push': 2.4}),
     ('rising', 'Tornado Spin', '623M', {'dmg': 80})],
    dict(name='Gale Force', mode='boost', desc='A storm in pony form: faster everything, +15% damage.',
         statOverrides={'walkSpeed': 2, 'dashSpeed': 5.4}, mult=1.15),
    ('Autumn Twister', 'whirl', {'kind': 'wind', 'prop': 'leaf', 'colors': ['#e07020', '#ffb040', '#a03010'], 'say': 'Here comes the wind!'}, 180),
    ('Hurricane Hooves', 'barrage', {'hits': 14, 'style': 'dash', 'prop': 'leaf', 'colors': ['#e07020', '#ffffff'], 'say': 'Blow you away!', 'words': ['WHOOSH', 'SWISH', 'GUST', 'WHAM']}, 180),
    ('Spring Breeze', 120))

kit('galaxy', R(4, 2, 5, 3, 3),
    ('Comet Tap', 'cast', 'Supernova Kick', 'launch'),
    [('sky', 'Starfall', '236L', {'dmg': 48}),
     ('orb', 'Nebula', '214L', {'dmg': 22, 'vx': 0.8, 'life': 140, 'rehit': 14}),
     ('rush', 'Comet Dash', '236M', {'dmg': 74, 'vx': 5.4})],
    dict(name='Supernova', mode='install', desc='Bigger and brighter: +20% damage, more meter.',
         mult=1.2, meter=1.2, scale=[1.15, 1.2]),
    ('Wormhole', 'portal', {'colors': ['#a060ff', '#40e0ff', '#ffffff'], 'prop': ['star', 'moon'], 'say': 'Into the stars!', 'words': ['NEBULA', 'COMET', 'QUASAR', 'NOVA']}, 200),
    ('Big Bang', 'rain', {'prop': 'star', 'colors': ['#ffe066', '#a060ff', '#40e0ff'], 'say': 'Behold the cosmos!', 'finish': 'giant', 'count': 80, 'end': 'BIG BANG!'}, 190),
    ('Deep Space', 240), stats={'walkSpeed': 1.3})

kit('powder', R(3, 4, 3, 3, 3),
    ('Snow Flick', 'jab', 'Mogul Kick', 'sweep'),
    [('orb', 'Powder Puff', '236L', {'dmg': 20, 'vx': 1.8, 'life': 100, 'rehit': 12, 'ice': True}),
     ('rush', 'Ski Slide', '214M', {'dmg': 62, 'vx': 6, 'low': True, 'sprite': 'pose.crlow1'}),
     ('quake', 'Avalanche', '214L', {'dmg': 60, 'reach': 84})],
    dict(name='Fresh Powder', mode='boost', desc='Perfect snow: faster slides and dashes, +15% damage.',
         statOverrides={'dashSpeed': 5.6}, mult=1.15, look={'text': '*whoosh*', 'textColor': '#e8f6ff'}),
    ('Avalanche', 'rain', {'prop': 'snowflake', 'colors': ['#e8f6ff', '#a0d0ff', '#ffffff'], 'say': 'Snow day!', 'finish': 'bury', 'count': 100, 'words': ['FWUMP', 'CRUNCH', 'THUD']}, 180),
    ('Deep Freeze', 'transform', {'into': 'ice', 'colors': ['#bfe8ff', '#ffffff'], 'say': 'Stay frosty!', 'words': ['Chilly!'], 'end': 'ON ICE!'}, 180),
    ('Slush', 200))

kit('majesty', R(5, 2, 4, 4, 3),
    ('Royal Touch', 'cast', 'Throne Buck', 'wall'),
    [('shot', 'Royal Bolt', '236L', {'dmg': 46, 'vx': 4.6}),
     ('counter', 'Royal Guard', '214M', {'dmg': 105}),
     ('rising', 'Ascension', '623M', {'dmg': 82})],
    dict(name='Queen of Dream Castle', mode='install', desc='All bow before her: +25% damage, 15% less taken, larger than life.',
         mult=1.25, statOverrides={'defense': 0.85, 'walkSpeed': 1.25}, scale=[1.15, 1.2], look={'text': '*regal*', 'textColor': '#ffd020'}),
    ('Crown Jewel', 'beam', {'colors': ['#ffd020', '#ff60c0', '#ffffff'], 'prop': ['crown', 'gem'], 'say': 'Bow to your queen!', 'width': 32, 'end': 'DETHRONED!'}, 170),
    ('Decree of Stone', 'transform', {'into': 'stone', 'colors': ['#ffd020', '#8a8a90'], 'say': 'You are dismissed.', 'words': ['Statuesque.'], 'end': 'SHATTERED!'}, 180),
    ('Amethyst', 250), stats={'maxHp': 1040, 'walkSpeed': 1.35})

kit('fizzy', R(3, 4, 3, 2, 4),
    ('Fizz', 'cast', 'Soda Buck', 'multi'),
    [('shot', 'Fizz Shot', '236L', {'dmg': 34, 'vx': 5.2}),
     ('rising', 'Soda Pop', '623M', {'dmg': 78}),
     ('orb', 'Bubble Twirl', '214L', {'dmg': 16, 'vx': 1, 'life': 130, 'rehit': 10, 'up': -0.2})],
    dict(name='Shaken Up', mode='boost', desc='Shaken, not stirred: faster, an extra jump, +15% damage.',
         statOverrides={'walkSpeed': 2, 'airJumps': 2}, mult=1.15, look={'text': '*fizz*', 'textColor': '#a0ffe0'}),
    ('Soda Fountain', 'whirl', {'kind': 'fizz', 'colors': ['#40e0c0', '#ff80c0', '#ffffff'], 'say': 'Twirl time!'}, 180),
    ('Pop Fizz Bang', 'barrage', {'hits': 16, 'prop': 'bubble', 'colors': ['#40e0c0', '#ff80c0'], 'say': 'Shake it up!', 'words': ['FIZZ', 'POP', 'BANG', 'BLUB']}, 180),
    ('Lime Soda', 150))

assert len(K) == 32 and set(K) == set(BY_ID), set(BY_ID) ^ set(K)

# Bits to unlock (a win pays about 120). Majesty is the Gauntlet's final boss.
PRICES = {'twilightg1': 1000, 'galaxy': 1000, 'rosedust': 1200, 'majesty': 1500}


def char_id(pid):
    return f'g1_{pid}' if pid == 'applejack' else pid


def main():
    configure('g1', PACK, ROSTER, K, char_id, lambda pid: {'unlockCost': PRICES.get(pid, 600)}, lambda pid: 'g1')
    files = write_characters(ROSTER)

    groups = [{'id': 'g1', 'name': 'G1', 'color': '#ff9ad8', 'description': 'Classic Dream Valley ponies (G1 Pack).'}]
    rel = [
        {'attacker': 'g1', 'defender': 'friends', 'bonus': 'slight', 'note': 'The originals know a trick or two'},
        {'attacker': 'unicorn', 'defender': 'g1', 'bonus': 'standard', 'note': 'Modern magic has more range'},
    ]
    json.dump({'schema': 'mlb.matchups/1', 'groups': groups, 'bonuses': {}, 'relationships': rel},
              open(os.path.join(PACK, 'matchup_chart.json'), 'w'), indent=2)
    calls = {
        'cottoncandy': 'Oh! A new friend! Let\'s play!', 'g1_applejack': 'Careful, I just mopped... whoops!',
        'firefly': 'Bet you can\'t catch me!', 'glory': 'It\'s snowing just for you.', 'surprise': 'SURPRISE! Did I scare you?',
        'posey': 'Mind the tulips!', 'galaxy': 'The stars said you\'d come.', 'rosedust': 'You stand before the Flutter Queen.',
        'majesty': 'Dream Castle has no room for intruders.',
    }
    where = ['ponyville', 'sweet_apple_acres', 'cloudsdale', 'everfree', 'ponyville', 'sweet_apple_acres', 'cloudsdale', 'everfree', 'canterlot']
    stages = [{'opponent': o, 'stage': where[i], 'difficulty': 2 + i // 2 if o != 'majesty' else 8, 'rivalCallout': c} for i, (o, c) in enumerate(calls.items())]
    ladder = {'schema': 'mlb.arcade/1', 'ladders': [{
        'id': 'dream_valley', 'name': 'Dream Valley Gauntlet', 'description': 'Eight Dream Valley ponies, then Majesty herself.',
        'stages': stages, 'clearReward': {'type': 'currency', 'amount': 600},
    }]}
    json.dump(ladder, open(os.path.join(PACK, 'arcade_ladders.json'), 'w'), indent=2)
    manifest = {
        'schema': 'mlb.addon/1', 'id': 'g1-pack', 'name': 'G1 Pack', 'version': '1.0.2', 'author': 'My Little Beatdown',
        'description': '32 classic ponies from Dream Valley: 13 earth ponies, 10 pegasi and 9 unicorns, each with a personal combo, three specials, an awakening and two cinematic supers.',
        'engine': '>=0.1.0 <1.0.0', 'dependencies': {},
        'contributes': {'atlases': ['sprites/g1.atlas.json'], 'characters': files, 'matchups': 'matchup_chart.json', 'arcadeLadders': 'arcade_ladders.json'},
    }
    json.dump(manifest, open(os.path.join(PACK, 'addon.json'), 'w'), indent=2)
    print('wrote', len(files), 'characters')


if __name__ == '__main__':
    main()
