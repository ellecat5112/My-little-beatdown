#!/usr/bin/env python3
"""
Generates the G3 Pack add-on: 32 ponies from the 2003-2009 toys with
addon.json, matchup chart and arcade ladder. Names, colours and marks come
from scripts/g3/roster.json; sprites from `npx vite-node scripts/pack-bake.ts g3`.

    python3 scripts/g3/kits.py

Table format: see scripts/g1/kits.py (same builder, scripts/lib/ponykit.py).
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib'))
from ponykit import R, configure, write_characters  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PACK = os.path.join(ROOT, 'public', 'addons-sample', 'g3-pack')
ROSTER = json.load(open(os.path.join(os.path.dirname(__file__), 'roster.json')))
BY_ID = {p['id']: p for p in ROSTER}
VERSION = '1.0.0'

K = {}


def kit(id, radar, tc, sp, aw, A, B, alt, stats=None):
    K[id] = dict(radar=radar, tc=tc, sp=sp, aw=aw, A=A, B=B, alt=alt, stats=stats or {})


# ================================================================ earth ponies
kit('g3_pinkiepie', R(3, 4, 3, 3, 4),
    ('Party Popper', 'jab', 'Streamer Spin', 'spin'),
    [('lob', 'Balloon Bomb', '236L', {'dmg': 48, 'g': 0.08}),
     ('hop', 'Party Bounce', '214M', {'dmg': 66}),
     ('rising', 'Confetti Cannon', '623M', {'dmg': 78})],
    dict(name='Party Time', mode='boost', desc='Nopony parties harder: faster, an extra jump, +10% damage.',
         statOverrides={'walkSpeed': 2.1, 'airJumps': 2}, mult=1.1, look={'text': '*woo!*', 'textColor': '#ff60b0'}),
    ('Surprise Party', 'trap', {'shell': 'balloon', 'colors': ['#ff60b0', '#ffe040', '#40a0ff'], 'prop': 'balloon', 'say': 'SURPRISE!', 'finish': 'pop', 'lift': 90}, 170),
    ('Ponyville Parade', 'stampede', {'kind': 'ponies', 'colors': ['#ffb4d8', '#c8a8ff', '#e080c0', '#ffffff', '#ffd070', '#e070e0'], 'say': 'Everypony, PARTY!', 'count': 36, 'words': ['WOO', 'YAY', 'PARTY'], 'end': 'PARTY POOPED!'}, 200),
    ('Lemonade', 60))

kit('g3_rainbowdash', R(3, 3, 4, 3, 4),
    ('Runway Strut', 'strike', 'Haute Couture', 'wall'),
    [('shot', 'Rainbow Ribbon', '236L', {'dmg': 38, 'vx': 4.8}),
     ('counter', 'Fashion Police', '214M', {'dmg': 96}),
     ('rush', 'Catwalk', '236M', {'dmg': 68, 'vx': 5.6})],
    dict(name='Dressed to Thrill', mode='install', desc='She looks fabulous: +15% damage, more meter.',
         mult=1.15, meter=1.3, look={'text': '*fabulous*', 'textColor': '#ff6080'}),
    ('Rainbow Runway', 'beam', {'colors': ['#ff4040', '#ffe040', '#4080ff'], 'prop': ['sparkle', 'star'], 'say': 'Strike a pose!', 'width': 32, 'end': 'OUT OF FASHION!'}, 170),
    ('Makeover', 'transform', {'into': 'gift', 'colors': ['#c8a8ff', '#ff6080'], 'prop': 'bow', 'say': 'Let me fix that look!', 'words': ['Darling!'], 'end': 'SO LAST SEASON!'}, 180),
    ('Sunset Stripes', 150))

kit('cheerilee', R(3, 4, 3, 3, 4),
    ('Pom-Pom', 'jab', 'Cheer Kick', 'launch'),
    [('shot', 'Megaphone', '236L', {'dmg': 30, 'vx': 5, 'push': 3}),
     ('rising', 'Pyramid Toss', '623M', {'dmg': 80}),
     ('hop', 'Cartwheel', '214M', {'dmg': 66})],
    dict(name='Go Team Go', mode='boost', desc='She cheers herself on: faster, +15% damage.',
         statOverrides={'walkSpeed': 2, 'dashSpeed': 5.2}, mult=1.15, look={'text': '*rah rah*', 'textColor': '#ffe040'}),
    ('Cheer Squad', 'concert', {'colors': ['#ff3a9a', '#ffe040', '#ffffff'], 'prop': ['star', 'heart'], 'say': 'Ready? OK!', 'words': ['GIMME A P', 'GO TEAM', 'RAH RAH'], 'end': 'TOUCHDOWN!'}, 190),
    ('Spirit Stampede', 'stampede', {'kind': 'ponies', 'colors': ['#e080c0', '#ffe040', '#ffffff'], 'say': 'Let\'s hear it!', 'count': 34, 'words': ['CHEER', 'CLAP', 'STOMP'], 'end': 'BENCHED!'}, 180),
    ('Varsity', 200))

kit('toolaroola', R(3, 3, 5, 2, 4),
    ('Brush Stroke', 'strike', 'Splatter', 'multi'),
    [('shot', 'Paint Blob', '236L', {'dmg': 36, 'vx': 4.6, 'count': 2}),
     ('quake', 'Paint Puddle', '214L', {'dmg': 52, 'reach': 80}),
     ('lob', 'Paint Bucket', '214M', {'dmg': 52})],
    dict(name='Masterpiece', mode='install', desc='Inspiration strikes: +15% damage and much more meter.',
         mult=1.15, meter=1.4, look={'text': '*splat*', 'textColor': '#40a0ff'}),
    ('Paint the Town', 'rain', {'prop': 'drop', 'colors': ['#ff4060', '#40a0ff', '#ffe040', '#40c040'], 'say': 'Hold still, I\'m painting!', 'finish': 'burst', 'count': 90, 'words': ['SPLAT', 'SPLOTCH', 'DRIP']}, 180),
    ('Work of Art', 'transform', {'into': 'stone', 'colors': ['#ff60c0', '#ffffff'], 'say': 'Perfect! Don\'t move!', 'words': ['Art!'], 'end': 'FRAMED!'}, 180),
    ('Watercolour', 210))

kit('g3_minty', R(3, 3, 3, 3, 3),
    ('Oops Bump', 'headbutt', 'Sock Whip', 'bounce'),
    [('shot', 'Peppermint', '236L', {'dmg': 34, 'vx': 6}),
     ('rush', 'Trip and Fall', '214M', {'dmg': 72, 'vx': 4.6, 'sprite': 'pose.knockdown', 'low': True}),
     ('counter', 'Sorry!', '41236H', {'dmg': 96})],
    dict(name='Clumsy Streak', mode='boost', desc='Nothing goes to plan, for you: +15% damage, a faster dash.',
         mult=1.15, statOverrides={'dashSpeed': 5.2}, look={'text': '*oops*', 'textColor': '#a0ffd0'}),
    ('Sock Drawer', 'stampede', {'kind': 'prop', 'prop': 'sock', 'colors': ['#ff70b0', '#20b060', '#ffffff'], 'say': 'My collection!', 'count': 44, 'words': ['FLOP', 'SOCK', 'WHAP'], 'end': 'SOCKED!'}, 180),
    ('Candy Cane Crash', 'drop', {'prop': 'mint', 'size': 58, 'colors': ['#20b060', '#ffffff', '#ff4060'], 'say': 'Watch out!', 'end': 'MINTED!'}, 160),
    ('Spearmint', 150))

kit('sunnydaze', R(3, 3, 4, 3, 3),
    ('Sunbeam', 'jab', 'Daze Buck', 'launch'),
    [('shot', 'Sun Ray', '236L', {'dmg': 40, 'vx': 5.2}),
     ('orb', 'Warm Glow', '214L', {'dmg': 20, 'vx': 0, 'life': 70, 'rehit': 10, 'near': True}),
     ('rising', 'Sunrise Kick', '623M', {'dmg': 78})],
    dict(name='Endless Summer', mode='install', desc='The sun never sets on her: +15% damage, 15% less taken.',
         mult=1.15, statOverrides={'defense': 0.85}, aura='#ffd020'),
    ('Sunny Side Up', 'skyfall', {'sky': 'day', 'prop': 'sun', 'colors': ['#ffd020', '#ff8020'], 'say': 'What a sunny day!', 'end': 'SUNNY SIDE DOWN!'}, 200),
    ('Daze of Sunshine', 'beam', {'colors': ['#ffd020', '#ff60b0', '#fff8c0'], 'prop': 'sun', 'say': 'Soak it up!', 'width': 30, 'end': 'DAZED!'}, 170),
    ('Sunset Daze', 330))

kit('wysteria', R(3, 3, 5, 3, 3),
    ('Vine Tap', 'strike', 'Trellis Kick', 'sweep'),
    [('quake', 'Wisteria Roots', '214L', {'dmg': 56, 'reach': 84}),
     ('orb', 'Petal Drift', '236L', {'dmg': 16, 'vx': 1, 'life': 140, 'rehit': 12}),
     ('counter', 'Gentle Grip', '214M', {'dmg': 94})],
    dict(name='In Full Bloom', mode='install', desc='Her garden blooms: +15% damage and more meter.',
         mult=1.15, meter=1.3, aura='#d0a0ff'),
    ('Wisteria Arbour', 'bloom', {'prop': 'bluebell', 'colors': ['#a050e0', '#d0a0ff', '#30a040'], 'say': 'Isn\'t it lovely?'}, 190),
    ('Purple Rain', 'rain', {'prop': ['flower', 'leaf'], 'colors': ['#a050e0', '#d0a0ff', '#ffffff'], 'say': 'Let it bloom!', 'finish': 'bury', 'count': 90, 'words': ['FLUTTER', 'DRIFT', 'BLOOM']}, 180),
    ('White Wisteria', 200))

kit('kimono', R(3, 4, 4, 2, 5),
    ('Fan Flick', 'strike', 'Fan Dance', 'spin'),
    [('shot', 'Folding Fan', '236L', {'dmg': 38, 'vx': 5}),
     ('blink', 'Petal Step', '214M', {'dmg': 62}),
     ('orb', 'Blossom Breeze', '214L', {'dmg': 14, 'vx': 2.4, 'life': 80, 'rehit': 8, 'push': 2.2})],
    dict(name='Spring Festival', mode='install', desc='Graceful and deadly: +20% damage.',
         mult=1.2, look={'text': '*flutter*', 'textColor': '#ff70b8'}),
    ('Cherry Blossom Storm', 'whirl', {'kind': 'petals', 'prop': 'blossom', 'colors': ['#ff70b8', '#ffffff', '#e02050'], 'say': 'Hanami!'}, 180),
    ('Thousand Petals', 'barrage', {'hits': 16, 'prop': 'blossom', 'colors': ['#ff70b8', '#ffd0e8'], 'say': 'Too slow!', 'words': ['SWISH', 'FLICK', 'SNAP', 'FWIP']}, 180),
    ('Indigo Silk', 240))

kit('sewandso', R(3, 3, 4, 3, 5),
    ('Needle Jab', 'jab', 'Hem Kick', 'multi'),
    [('shot', 'Pin Throw', '236L', {'dmg': 28, 'vx': 6.4, 'count': 3}),
     ('quake', 'Thread Snare', '214L', {'dmg': 52, 'reach': 72}),
     ('counter', 'Patch Up', '214M', {'dmg': 92})],
    dict(name='Sew Busy', mode='boost', desc='Her needle never stops: faster, +15% damage.',
         statOverrides={'walkSpeed': 1.9, 'dashSpeed': 5.2}, mult=1.15),
    ('All Sewn Up', 'trap', {'shell': 'ribbon', 'colors': ['#ff3a6a', '#4060e0', '#ffffff'], 'prop': 'heart', 'say': 'Hold still for your fitting!', 'finish': 'drop', 'lift': 50}, 170),
    ('Quilted', 'transform', {'into': 'toy', 'colors': ['#ff3a6a', '#ffd8a0'], 'say': 'Good as new!', 'words': ['Stitch!'], 'end': 'UNRAVELLED!'}, 180),
    ('Gingham', 30))

kit('daisyjo', R(4, 2, 3, 4, 3),
    ('Hay Bale', 'stomp', 'Farm Kick', 'wall'),
    [('lob', 'Pail Toss', '236L', {'dmg': 54}),
     ('rush', 'Barnyard Charge', '41236H', {'dmg': 112, 'vx': 4.4, 'armor': True}),
     ('quake', 'Plough', '214L', {'dmg': 58, 'reach': 72})],
    dict(name='Harvest Moon', mode='install', desc='Farm-strong: +20% damage, 15% less taken.',
         mult=1.2, statOverrides={'defense': 0.85}, scale=[1.08, 1.06]),
    ('Daisy Chain', 'bloom', {'prop': 'flower', 'colors': ['#ffffff', '#ffd020', '#40a040'], 'say': 'Pretty, ain\'t it?'}, 190),
    ('Hay Day', 'drop', {'prop': 'apple', 'size': 58, 'colors': ['#ffd020', '#c08040'], 'say': 'Heads up, city pony!', 'end': 'BALED!'}, 160),
    ('Dandelion', 60), stats={'maxHp': 1060})

kit('razzaroo', R(3, 4, 5, 2, 3),
    ('Kite Tail', 'strike', 'String Pull', 'launch'),
    [('sky', 'Kite Dive', '236L', {'dmg': 48}),
     ('shot', 'Raspberry', '214L', {'dmg': 34, 'vx': 5.4}),
     ('rising', 'Updraft', '623M', {'dmg': 78})],
    dict(name='Windy Day', mode='boost', desc='Perfect kite weather: lighter jumps, an extra jump, +10% damage.',
         statOverrides={'gravity': 0.25, 'airJumps': 2}, mult=1.1),
    ('Kite Festival', 'skyfall', {'sky': 'day', 'prop': 'balloon', 'colors': ['#e02060', '#40c0ff'], 'say': 'Up, up, up!', 'end': 'GROUNDED!'}, 200),
    ('Razzle Dazzle', 'whirl', {'kind': 'wind', 'prop': 'sparkle', 'colors': ['#e02060', '#ff70a0', '#40c0ff'], 'say': 'Razzle dazzle!', 'end': 'DAZZLED!'}, 180),
    ('Blue Raspberry', 200))

kit('puzzlemint', R(3, 3, 4, 3, 5),
    ('Piece', 'cast', 'Click Together', 'bounce'),
    [('shot', 'Puzzle Piece', '236L', {'dmg': 38, 'vx': 4.6}),
     ('blink', 'Missing Piece', '214M', {'dmg': 60}),
     ('counter', 'Figured Out', '41236H', {'dmg': 100})],
    dict(name='Eureka', mode='install', desc='She\'s solved you: +15% damage and much more meter.',
         mult=1.15, meter=1.4, look={'text': '*click*', 'textColor': '#40c080'}),
    ('Jigsaw', 'portal', {'colors': ['#4070ff', '#40c080', '#ffd020'], 'prop': ['gem', 'star'], 'say': 'Where does this go?', 'words': ['CLICK', 'SNAP', 'FIT', 'SOLVED']}, 190),
    ('Puzzle Box', 'trap', {'shell': 'box', 'colors': ['#4070ff', '#ff60b0'], 'prop': 'gem', 'say': 'Let\'s see you solve this!', 'finish': 'shatter', 'end': 'PUZZLED!'}, 170),
    ('Peppermint', 330))

kit('desertrose', R(4, 3, 3, 3, 3),
    ('Thorn', 'strike', 'Dust Devil', 'sweep'),
    [('shot', 'Cactus Needle', '236L', {'dmg': 30, 'vx': 6, 'count': 2}),
     ('rush', 'Sandstorm Dash', '236M', {'dmg': 70, 'vx': 6}),
     ('quake', 'Quicksand', '214L', {'dmg': 56, 'reach': 76})],
    dict(name='Desert Bloom', mode='install', desc='Tough as a cactus: +15% damage, 20% less taken.',
         mult=1.15, statOverrides={'defense': 0.8}),
    ('Sandstorm', 'whirl', {'kind': 'wind', 'prop': 'rose', 'colors': ['#ffc890', '#e02040', '#c08040'], 'say': 'Feel the desert wind!', 'end': 'DESERTED!'}, 180),
    ('Rose of the Dunes', 'bloom', {'prop': 'rose', 'colors': ['#e02040', '#ffc890', '#30a040'], 'say': 'Even here, I bloom.'}, 190),
    ('Moonlit Dune', 220))

kit('islandrainbow', R(3, 3, 4, 4, 3),
    ('Coconut Bop', 'headbutt', 'Hula Kick', 'spin'),
    [('lob', 'Coconut', '236L', {'dmg': 54}),
     ('rush', 'Surf Slide', '214M', {'dmg': 64, 'vx': 6, 'low': True, 'sprite': 'pose.crlow1'}),
     ('orb', 'Sea Spray', '214L', {'dmg': 18, 'vx': 1.6, 'life': 110, 'rehit': 10})],
    dict(name='Island Time', mode='boost', desc='No worries: 20% less damage taken, +10% damage.',
         statOverrides={'defense': 0.8}, mult=1.1, look={'text': '*aloha*', 'textColor': '#ff70b0'}),
    ('Big Wave', 'stampede', {'kind': 'waves', 'colors': ['#40a0ff', '#a0e8ff', '#ffffff'], 'say': 'Cowabunga!', 'words': ['SPLASH', 'CRASH', 'WAVE'], 'end': 'WIPEOUT!'}, 180),
    ('Rainbow Lagoon', 'skyfall', {'sky': 'sea', 'prop': 'shell', 'colors': ['#40a0ff', '#ff70b0'], 'say': 'Dive in!', 'end': 'BEACHED!'}, 200),
    ('Coral Reef', 330))

kit('skywishes', R(3, 3, 5, 3, 3),
    ('Kite Swat', 'strike', 'Tailspin', 'launch'),
    [('sky', 'Falling Kite', '236L', {'dmg': 48}),
     ('orb', 'Wish Breeze', '214L', {'dmg': 16, 'vx': 2, 'life': 90, 'rehit': 8, 'push': 2}),
     ('hop', 'Kite Hop', '214M', {'dmg': 66})],
    dict(name='Wish Upon a Kite', mode='install', desc='Every wish lifts her higher: +15% damage, lighter jumps.',
         mult=1.15, statOverrides={'gravity': 0.26}),
    ('Kite Swarm', 'stampede', {'kind': 'prop', 'prop': 'balloon', 'colors': ['#ff60c0', '#40a0ff', '#ffe040'], 'say': 'Fly, kites, fly!', 'count': 40, 'words': ['SWOOP', 'WHIP', 'FLAP'], 'end': 'STRUNG UP!'}, 180),
    ('Wishing Star', 'rain', {'prop': 'star', 'colors': ['#ffe040', '#ff60c0', '#ffffff'], 'say': 'I wish... you\'d lose!', 'finish': 'giant', 'words': ['WISH', 'TWINKLE', 'POOF']}, 180),
    ('Twilight Kite', 220))

kit('twinkletwirl', R(3, 5, 3, 2, 4),
    ('Plié', 'jab', 'Twirl Kick', 'spin'),
    [('rising', 'Pirouette', '623M', {'dmg': 80}),
     ('rush', 'Chassé', '236M', {'dmg': 66, 'vx': 6}),
     ('orb', 'Ribbon Twirl', '236L', {'dmg': 16, 'vx': 0, 'life': 70, 'rehit': 10, 'near': True})],
    dict(name='Prima Ballerina', mode='boost', desc='Centre stage: much faster, an extra jump, +10% damage.',
         statOverrides={'walkSpeed': 2.2, 'dashSpeed': 5.6, 'airJumps': 2}, mult=1.1),
    ('Grand Recital', 'concert', {'colors': ['#4080ff', '#ff60c0', '#ffe040'], 'prop': ['note', 'star'], 'say': 'And one, and two...', 'words': ['TWIRL', 'LEAP', 'SPIN'], 'end': 'CURTAIN CALL!'}, 190),
    ('Ribbon Cyclone', 'whirl', {'kind': 'wind', 'prop': 'bow', 'colors': ['#4080ff', '#ff60c0'], 'say': 'Spin with me!', 'end': 'DIZZY!'}, 180),
    ('Rose Tutu', 330))

kit('dancingbutterflies', R(3, 4, 4, 2, 4),
    ('Flit', 'jab', 'Wing Kick', 'multi'),
    [('orb', 'Butterfly Swarm', '236L', {'dmg': 18, 'vx': 1.6, 'life': 130, 'rehit': 10}),
     ('hop', 'Flutter Leap', '214M', {'dmg': 66}),
     ('rising', 'Wing Dance', '623M', {'dmg': 78})],
    dict(name='Monarch Waltz', mode='boost', desc='Light as a butterfly: lighter jumps, faster, +10% damage.',
         statOverrides={'gravity': 0.26, 'walkSpeed': 1.9}, mult=1.1, look={'text': '*flutter*', 'textColor': '#ff9020'}),
    ('Butterfly Ball', 'stampede', {'kind': 'butterflies', 'colors': ['#ff9020', '#ffe040', '#ff60c0'], 'say': 'Dance, my friends!', 'count': 60, 'words': ['FLUTTER', 'FLAP', 'TWIRL']}, 180),
    ('Chrysalis', 'trap', {'shell': 'cotton', 'colors': ['#ffe040', '#ff9020'], 'prop': 'butterfly', 'say': 'Time to transform!', 'finish': 'shatter', 'end': 'METAMORPHOSIS!'}, 170),
    ('Blue Morpho', 180))

# ================================================================ pegasi
kit('starsong', R(3, 4, 4, 3, 4),
    ('Harmony', 'jab', 'High C', 'multi'),
    [('shot', 'Star Note', '236L', {'dmg': 38, 'vx': 4.4, 'look': 'star'}),
     ('dive', 'Star Dive', 'j.214M', {'dmg': 60}),
     ('orb', 'Echo Chorus', '214L', {'dmg': 18, 'vx': 1.2, 'life': 120, 'rehit': 12})],
    dict(name='Headliner', mode='install', desc='The crowd goes wild: +15% damage, much more meter.',
         mult=1.15, meter=1.4, look={'text': '*la la*', 'textColor': '#ffe040'}),
    ('Starlight Concert', 'concert', {'colors': ['#e070e0', '#ffe040', '#ffffff'], 'prop': ['star', 'note'], 'say': 'This one\'s for you!', 'words': ['LA LA', 'OOH', 'YEAH'], 'end': 'ENCORE!'}, 190),
    ('Shooting Star Finale', 'skyfall', {'sky': 'space', 'prop': 'star', 'colors': ['#ffe040', '#e070e0'], 'say': 'Reach for the stars!', 'end': 'STARSTRUCK!'}, 200),
    ('Superstar', 200))

kit('scootaloo', R(3, 5, 3, 2, 3),
    ('Scoot', 'jab', 'Scooter Kick', 'launch'),
    [('rush', 'Scoot Dash', '236M', {'dmg': 68, 'vx': 7}),
     ('dive', 'Butterfly Net', 'j.214M', {'dmg': 58}),
     ('rising', 'Big Air', '623M', {'dmg': 78})],
    dict(name='Full Throttle', mode='boost', desc='Pure energy: much faster, an extra air dash, +10% damage.',
         statOverrides={'dashSpeed': 5.8, 'airDashes': 2}, mult=1.1, look={'text': '*zoom*', 'textColor': '#ff60b0'}),
    ('Butterfly Hunt', 'barrage', {'hits': 14, 'style': 'dash', 'prop': 'butterfly', 'colors': ['#ff60b0', '#40a0ff', '#ffd070'], 'say': 'Gotcha!', 'words': ['WHOOSH', 'SWISH', 'BONK', 'GOT IT']}, 180),
    ('Sky High Stunt', 'skyfall', {'sky': 'day', 'prop': 'butterfly', 'colors': ['#ffd070', '#ff60b0'], 'say': 'Watch this!', 'end': 'STUCK THE LANDING!'}, 200),
    ('Midnight Scoot', 240))

kit('starcatcher', R(3, 4, 4, 3, 4),
    ('Starlight Tap', 'jab', 'Comet Buck', 'launch'),
    [('sky', 'Falling Star', '236L', {'dmg': 50}),
     ('dive', 'Comet Dive', 'j.214M', {'dmg': 62}),
     ('counter', 'Catch!', '214M', {'dmg': 96})],
    dict(name='Star Keeper', mode='install', desc='She holds the stars: +15% damage, faster flight.',
         mult=1.15, statOverrides={'dashSpeed': 5.2}, aura='#ffe040'),
    ('Catch a Falling Star', 'rain', {'prop': 'star', 'colors': ['#ffe040', '#ff60c0', '#a050ff'], 'say': 'Caught one!', 'finish': 'giant', 'words': ['TWINKLE', 'CATCH', 'SHINE']}, 180),
    ('Rainbow Bridge', 'beam', {'colors': ['#ff60c0', '#ffe040', '#a050ff'], 'prop': ['star', 'heart'], 'say': 'Over the rainbow!', 'width': 32, 'end': 'STARGAZED!'}, 170),
    ('Starless Night', 210))

kit('thistlewhistle', R(3, 5, 3, 2, 3),
    ('Whistle', 'jab', 'Breezie Kick', 'wall'),
    [('shot', 'Whistle Blast', '236L', {'dmg': 30, 'vx': 5, 'push': 3.2}),
     ('dive', 'Thistle Dive', 'j.214M', {'dmg': 60}),
     ('rush', 'Zoom Zoom', '236M', {'dmg': 68, 'vx': 7})],
    dict(name='Breezie Escort', mode='boost', desc='Her breezie friends help out: faster, an extra air dash, +10% damage.',
         statOverrides={'dashSpeed': 5.6, 'airDashes': 2}, mult=1.1, look={'text': '*tweet*', 'textColor': '#ff80e0'}),
    ('Breezie Swarm', 'stampede', {'kind': 'butterflies', 'colors': ['#c040e0', '#ff80e0', '#b0f0a0'], 'say': 'Breezies, help!', 'count': 56, 'words': ['BUZZ', 'ZIP', 'ZOOM'], 'end': 'BLOWN AWAY!'}, 180),
    ('Thistle Twister', 'whirl', {'kind': 'wind', 'prop': ['flower', 'whistle'], 'colors': ['#c040e0', '#b0f0a0'], 'say': 'Here comes the breeze!', 'end': 'WHISTLED OUT!'}, 180),
    ('Sea Thistle', 160))

kit('zipzee', R(3, 5, 3, 2, 4),
    ('Sting', 'jab', 'Buzz Kick', 'multi'),
    [('shot', 'Stinger', '236L', {'dmg': 30, 'vx': 6.6, 'count': 2}),
     ('dive', 'Bee Line', 'j.214M', {'dmg': 60}),
     ('blink', 'Zip Away', '214M', {'dmg': 58})],
    dict(name='Busy Bee', mode='boost', desc='Buzzing around: much faster, +10% damage.',
         statOverrides={'walkSpeed': 2.1, 'dashSpeed': 5.8}, mult=1.1, look={'text': '*bzzz*', 'textColor': '#ffd020'}),
    ('Hive Mind', 'barrage', {'hits': 16, 'style': 'dash', 'prop': 'sparkle', 'colors': ['#ffd020', '#302010'], 'say': 'Bzzz-bzzz!', 'words': ['BZZ', 'STING', 'ZIP', 'ZAP']}, 180),
    ('Honey Trap', 'trap', {'shell': 'bubble', 'colors': ['#ffd020', '#ffa020', '#ffffff'], 'prop': 'drop', 'say': 'Sweet as honey!', 'finish': 'pop', 'lift': 60}, 170),
    ('Bumblebee', 200))

kit('windwishes', R(3, 4, 5, 3, 3),
    ('Gust', 'strike', 'Gale Buck', 'wall'),
    [('shot', 'Wind Slice', '236L', {'dmg': 36, 'vx': 5.6}),
     ('orb', 'Whirlwind', '214L', {'dmg': 14, 'vx': 2.6, 'life': 70, 'rehit': 8, 'push': 2.4}),
     ('rising', 'Cyclone Rise', '623M', {'dmg': 80})],
    dict(name='Trade Winds', mode='boost', desc='The wind obeys her: much longer flight, +15% damage.',
         statOverrides={'flight': {'mode': 'hover', 'speed': 1.7, 'maxFrames': 200}}, mult=1.15),
    ('Wind Wish', 'whirl', {'kind': 'wind', 'prop': 'leaf', 'colors': ['#80c0ff', '#ffffff', '#ff80c0'], 'say': 'I wish for wind!'}, 180),
    ('Jet Stream', 'skyfall', {'sky': 'day', 'prop': 'sparkle', 'colors': ['#80c0ff', '#ffffff'], 'say': 'Ride the wind!', 'end': 'BLOWN OVER!'}, 200),
    ('Storm Wish', 230))

kit('whistlewishes', R(3, 4, 4, 3, 4),
    ('Toot', 'jab', 'Whistle Stop', 'bounce'),
    [('shot', 'Sound Wave', '236L', {'dmg': 32, 'vx': 5, 'push': 3}),
     ('dive', 'Swoop', 'j.214M', {'dmg': 60}),
     ('counter', 'Time Out', '214M', {'dmg': 94})],
    dict(name='Final Whistle', mode='install', desc='She calls the game: +15% damage and more meter.',
         mult=1.15, meter=1.3, look={'text': '*tweeet*', 'textColor': '#ffd020'}),
    ('Whistle Symphony', 'concert', {'colors': ['#ffd020', '#6070ff', '#ffffff'], 'prop': ['whistle', 'note'], 'say': 'Everypony, listen!', 'words': ['TWEET', 'TOOT', 'WHEEE'], 'end': 'FULL TIME!'}, 190),
    ('Wish Flock', 'stampede', {'kind': 'birds', 'colors': ['#6070ff', '#ffd0e8', '#ffffff'], 'say': 'Come when I call!', 'count': 50, 'words': ['TWEET', 'FLAP', 'SWOOP'], 'end': 'WHISTLED DOWN!'}, 180),
    ('Golden Whistle', 40))

# ================================================================ unicorns
kit('g3_rarity', R(4, 3, 4, 3, 4),
    ('Sparkle Tap', 'cast', 'Royal Flourish', 'wall'),
    [('shot', 'Unicornia Star', '236L', {'dmg': 44, 'vx': 5, 'look': 'star'}),
     ('counter', 'Royal Grace', '214M', {'dmg': 102}),
     ('blink', 'Shimmer Step', '214L', {'dmg': 60})],
    dict(name='Princess of Unicornia', mode='install', desc='All Unicornia shines for her: +25% damage, 15% less taken.',
         mult=1.25, statOverrides={'defense': 0.85, 'walkSpeed': 1.3}, scale=[1.1, 1.15], aura='#ffffff', look={'text': '*sparkle*', 'textColor': '#ffffff'}),
    ('Unicornia Sparkle', 'beam', {'colors': ['#ffffff', '#ff70c0', '#ffe040'], 'prop': ['sparkle', 'crown'], 'say': 'Behold, Unicornia!', 'width': 34, 'end': 'OUTSHONE!'}, 170),
    ('Crystal Crown', 'trap', {'shell': 'crystal', 'colors': ['#c8b0ff', '#ffffff'], 'prop': 'crown', 'say': 'Bow, darling.', 'finish': 'shatter', 'end': 'DETHRONED!'}, 170),
    ('Amethyst', 120), stats={'maxHp': 1040, 'walkSpeed': 1.35})

kit('sweetiebelle', R(3, 3, 4, 3, 4),
    ('Whisk Tap', 'cast', 'Mixing Spin', 'spin'),
    [('lob', 'Cupcake Lob', '236L', {'dmg': 50}),
     ('orb', 'Sugar Sparkle', '214L', {'dmg': 18, 'vx': 1.2, 'life': 120, 'rehit': 12}),
     ('hop', 'Oven Hop', '214M', {'dmg': 66})],
    dict(name='Baking Spree', mode='boost', desc='Fresh batch every second: faster, +15% damage.',
         statOverrides={'walkSpeed': 1.9, 'dashSpeed': 5.2}, mult=1.15, look={'text': '*yum*', 'textColor': '#ff70c0'}),
    ('Cupcake Bonanza', 'rain', {'prop': 'cupcake', 'colors': ['#ff70c0', '#c08040', '#ffffff'], 'say': 'Who wants cupcakes?', 'finish': 'giant', 'words': ['YUM', 'SPLAT', 'SPRINKLE']}, 180),
    ('Sweet Surprise', 'transform', {'into': 'candy', 'colors': ['#ff70c0', '#ffffff'], 'prop': 'cupcake', 'say': 'Taste test!', 'words': ['Sweet!'], 'end': 'HALF-BAKED!'}, 180),
    ('Lavender Frosting', 300))

kit('sparkleworks', R(4, 3, 4, 2, 4),
    ('Spark', 'cast', 'Flare Kick', 'launch'),
    [('shot', 'Sparkler', '236L', {'dmg': 30, 'vx': 5.6, 'count': 2}),
     ('lob', 'Roman Candle', '214L', {'dmg': 52, 'g': 0.16}),
     ('rising', 'Rocket Rise', '623M', {'dmg': 80})],
    dict(name='Grand Display', mode='install', desc='Everything sparkles and goes bang: +20% damage.',
         mult=1.2, look={'text': '*fizz*', 'textColor': '#40c0ff'}),
    ('Firework Finale', 'rain', {'prop': 'firework', 'colors': ['#ff4060', '#ffe040', '#40c0ff', '#ffffff'], 'say': 'Light it up!', 'finish': 'burst', 'words': ['BANG', 'CRACKLE', 'FWOOSH']}, 180),
    ('Sparkle Beam', 'beam', {'colors': ['#40c0ff', '#ffe040', '#ffffff'], 'prop': ['firework', 'sparkle'], 'say': 'Ooooh!', 'width': 30, 'end': 'KA-BOOM!'}, 170),
    ('Golden Spark', 30))

kit('tinkatinkatoo', R(3, 3, 4, 3, 5),
    ('Tink', 'cast', 'Tink-a-Too', 'multi'),
    [('orb', 'Chime', '236L', {'dmg': 20, 'vx': 1.2, 'life': 110, 'rehit': 12}),
     ('shot', 'Tinkle', '214L', {'dmg': 30, 'vx': 5.8, 'count': 2}),
     ('blink', 'Too!', '214M', {'dmg': 60})],
    dict(name='Unicornia Chimes', mode='install', desc='The bells of Unicornia ring: +15% damage, more meter.',
         mult=1.15, meter=1.3, aura='#ffd020', look={'text': '*tink*', 'textColor': '#ffd020'}),
    ('Bell Chorus', 'concert', {'colors': ['#ffd020', '#ff60c0', '#c0e8ff'], 'prop': 'note', 'say': 'Tink! Tink! Too!', 'words': ['TINK', 'TINK', 'TOO'], 'end': 'RUNG!'}, 190),
    ('Shimmer Portal', 'portal', {'colors': ['#c0e8ff', '#ff70d0', '#ffffff'], 'prop': ['sparkle', 'star'], 'say': 'Off to Unicornia!', 'words': ['TINK', 'SHIMMER', 'POOF', 'TOO']}, 190),
    ('Silver Bell', 200))

kit('brightsbrightly', R(4, 3, 4, 3, 3),
    ('Glow', 'cast', 'Light Burst', 'launch'),
    [('shot', 'Light Beam', '236L', {'dmg': 42, 'vx': 6}),
     ('orb', 'Lantern Glow', '214L', {'dmg': 20, 'vx': 0, 'life': 70, 'rehit': 10, 'near': True}),
     ('blink', 'Flash', '214M', {'dmg': 60})],
    dict(name='Celebration Lights', mode='install', desc='Lights up the whole castle: +20% damage.',
         mult=1.2, aura='#ffe040', look={'text': '*glow*', 'textColor': '#ffe040'}),
    ('Castle Lights', 'beam', {'colors': ['#ffe040', '#ff9020', '#ffff90'], 'prop': 'sparkle', 'say': 'Let there be light!', 'width': 34, 'end': 'LIGHTS OUT!'}, 170),
    ('Fireworks Night', 'skyfall', {'sky': 'night', 'prop': 'firework', 'colors': ['#ffe040', '#ff9020'], 'say': 'Celebrate!', 'end': 'BURNT OUT!'}, 200),
    ('Neon', 160))

kit('lilylightly', R(3, 3, 4, 4, 4),
    ('Lily Pad', 'cast', 'Glow Kick', 'bounce'),
    [('shot', 'Glowing Petal', '236L', {'dmg': 38, 'vx': 4.6}),
     ('quake', 'Lily Pond', '214L', {'dmg': 54, 'reach': 74}),
     ('counter', 'Gentle Glow', '214M', {'dmg': 94})],
    dict(name='Night Bloom', mode='install', desc='She glows brighter in the dark: 20% less damage taken, +15% damage.',
         statOverrides={'defense': 0.8}, mult=1.15, aura='#40e0d0'),
    ('Lily Lantern', 'bloom', {'prop': 'flower', 'colors': ['#ffa0d8', '#40e0d0', '#ffffff'], 'say': 'Bloom and glow!'}, 190),
    ('Glow Worm Night', 'rain', {'prop': 'sparkle', 'colors': ['#40e0d0', '#ffe040', '#ffffff'], 'say': 'Light the way!', 'finish': 'burst', 'count': 90, 'words': ['GLOW', 'TWINKLE', 'SHINE']}, 180),
    ('Moonlily', 270))

kit('gemblossom', R(4, 2, 4, 4, 3),
    ('Gem Tap', 'cast', 'Crystal Kick', 'wall'),
    [('shot', 'Gem Shard', '236L', {'dmg': 42, 'vx': 5, 'look': 'star'}),
     ('quake', 'Crystal Garden', '214L', {'dmg': 58, 'reach': 76}),
     ('rush', 'Diamond Charge', '41236H', {'dmg': 110, 'vx': 4.4, 'armor': True})],
    dict(name='Gem Bloom', mode='install', desc='Diamond-hard petals: +20% damage, 15% less taken.',
         mult=1.2, statOverrides={'defense': 0.85}, scale=[1.08, 1.1]),
    ('Jewel Garden', 'bloom', {'prop': 'gem', 'colors': ['#40c0ff', '#e040b0', '#c0f0ff'], 'say': 'My prettiest gems!'}, 190),
    ('Gemstone Rain', 'rain', {'prop': 'gem', 'colors': ['#40c0ff', '#e040b0', '#ffffff'], 'say': 'Shiny!', 'finish': 'giant', 'words': ['CLINK', 'SHINE', 'CRASH']}, 180),
    ('Emerald', 150), stats={'maxHp': 1040})

kit('heartbright', R(3, 3, 4, 4, 4),
    ('Kind Touch', 'cast', 'Bright Heart', 'launch'),
    [('shot', 'Heartbeam', '236L', {'dmg': 40, 'vx': 4.6}),
     ('counter', 'Heart Shield', '214M', {'dmg': 96}),
     ('orb', 'Warm Heart', '214L', {'dmg': 18, 'vx': 1, 'life': 130, 'rehit': 12})],
    dict(name='Heart of Gold', mode='install', desc='Pure kindness: 25% less damage taken, +10% damage.',
         statOverrides={'defense': 0.75}, mult=1.1, aura='#ff4080', look={'text': '*aww*', 'textColor': '#ff80b0'}),
    ('Heartlight', 'beam', {'colors': ['#ff3070', '#ffe040', '#ffffff'], 'prop': 'heart', 'say': 'With all my heart!', 'width': 30, 'end': 'HEARTFELT!'}, 170),
    ('Heart Locket', 'trap', {'shell': 'heart', 'colors': ['#ff3070', '#ffe040'], 'prop': 'heart', 'say': 'Keep you close!', 'finish': 'drop', 'lift': 60}, 170),
    ('Golden Heart', 40))

assert len(K) == 32 and set(K) == set(BY_ID), set(BY_ID) ^ set(K)

# Bits to unlock (a win pays about 120). The Core 7 cost a bit more; Rarity (G3) is the ladder boss.
PRICES = {'g3_pinkiepie': 900, 'g3_rainbowdash': 900, 'cheerilee': 900, 'toolaroola': 900, 'starsong': 900,
          'scootaloo': 900, 'sweetiebelle': 900, 'starcatcher': 1000, 'g3_rarity': 1500}


def main():
    configure('g3', PACK, ROSTER, K, lambda pid: pid, lambda pid: {'unlockCost': PRICES.get(pid, 600)}, lambda pid: 'g3')
    files = write_characters(ROSTER)

    groups = [{'id': 'g3', 'name': 'G3', 'color': '#ffb0f0', 'description': 'Ponyville and Unicornia ponies of 2003-2009 (G3 Pack).'}]
    rel = [
        {'attacker': 'g3', 'defender': 'g2', 'bonus': 'slight', 'note': 'A new Ponyville'},
        {'attacker': 'g1', 'defender': 'g3', 'bonus': 'slight', 'note': 'The originals still have it'},
    ]
    json.dump({'schema': 'mlb.matchups/1', 'groups': groups, 'bonuses': {}, 'relationships': rel},
              open(os.path.join(PACK, 'matchup_chart.json'), 'w'), indent=2)

    calls = {
        'g3_pinkiepie': 'Is this a party? It\'s a party!', 'g3_minty': 'Sorry! Sorry! Sorry!',
        'scootaloo': 'Bet I\'m faster!', 'toolaroola': 'Hold still, I\'m painting you!', 'cheerilee': 'Ready? OK!',
        'starsong': 'This is my stage.', 'kimono': 'Watch the fan.', 'starcatcher': 'I catch stars. You\'re easy.',
        'g3_rarity': 'Welcome to Unicornia, darling. Now leave.',
    }
    where = ['ponyville', 'sweet_apple_acres', 'cloudsdale', 'ponyville', 'everfree', 'cloudsdale', 'everfree', 'cloudsdale', 'canterlot']
    stages = [{'opponent': o, 'stage': where[i], 'difficulty': 2 + i // 2 if o != 'g3_rarity' else 8, 'rivalCallout': c} for i, (o, c) in enumerate(calls.items())]
    ladder = {'schema': 'mlb.arcade/1', 'ladders': [{
        'id': 'unicornia', 'name': 'Road to Unicornia', 'description': 'Eight Ponyville ponies, then Rarity, Princess of Unicornia.',
        'stages': stages, 'clearReward': {'type': 'currency', 'amount': 600},
    }]}
    json.dump(ladder, open(os.path.join(PACK, 'arcade_ladders.json'), 'w'), indent=2)

    manifest = {
        'schema': 'mlb.addon/1', 'id': 'g3-pack', 'name': 'G3 Pack', 'version': VERSION, 'author': 'My Little Beatdown',
        'description': '32 ponies from Ponyville and Unicornia (2003-2009): 17 earth ponies, 7 pegasi and 8 unicorns, each with a personal combo, three specials, an awakening and two cinematic supers.',
        'engine': '>=0.1.0 <1.0.0', 'dependencies': {},
        'contributes': {'atlases': ['sprites/g3.atlas.json'], 'characters': files, 'matchups': 'matchup_chart.json',
                        'arcadeLadders': 'arcade_ladders.json'},
    }
    json.dump(manifest, open(os.path.join(PACK, 'addon.json'), 'w'), indent=2)
    print('wrote', len(files), 'characters')


if __name__ == '__main__':
    main()
