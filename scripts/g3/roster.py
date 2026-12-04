"""The G3 Pack roster: 32 ponies from the 2003-2009 toy line (Ponyville, the
Core 7, Unicornia and Celebration Castle). Who they are, which base body they
are baked from, colours and cutie mark pixel art. Writes scripts/g3/roster.json,
read by `scripts/pack-bake.ts g3` (sprites) and scripts/g3/kits.py (move sets).

Colours and pony kinds are hand-picked approximations of the toys."""
import json, os

P = []
def pony(id, name, title, kind, base, coat, mane, eye, legend, rows, blurb, hat=None):
    d = dict(id=id, name=name, title=title, kind=kind, base=base, coat=coat, mane=mane, eye=eye,
             symbol=dict(legend=legend, rows=rows), blurb=blurb)
    if hat: d['hat'] = hat
    P.append(d)

# ------------------------------------------------------------- earth ponies
pony('g3_pinkiepie', 'Pinkie Pie (G3)', 'Party Planner', 'earth', 'pinkie', '#ffb4d8', '#ff4fa0', '#d02a80',
     {'p': '#ff60b0', 'y': '#ffe040', 'b': '#40a0ff', 'k': '#806080'}, ['.p...y.', 'ppp.yyy', 'ppp.yyy', '.p.b.y.', '..kbk..', '...k...'],
     "Throws the best parties in Ponyville. Throws hooves too.")
pony('g3_rainbowdash', 'Rainbow Dash (G3)', 'Fashion Pony', 'earth', 'rarity', '#c8a8ff', '#ff6080', '#a03070',
     {'r': '#ff4040', 'o': '#ff9020', 'y': '#ffe040', 'g': '#40c040', 'b': '#4080ff', 'w': '#ffffff'}, ['.rrrrr.', 'roooooo', 'roy.yyo', 'royg.w.', 'roygbww'],
     "Always in style. Her rainbows never clash, but her hooves do.")
pony('cheerilee', 'Cheerilee', 'Head Cheerleader', 'earth', 'twilight', '#e080c0', '#ff3a9a', '#a01060',
     {'y': '#ffe040', 'k': '#603050', 'w': '#ffffff'}, ['.yyy.', 'ykykyy', 'yyyyy', 'ykkky', '.yyy.'],
     "Gimme a P! Gimme an O! Gimme a W!")
pony('toolaroola', 'Toola-Roola', 'Painter', 'earth', 'moonoc', '#ffffff', '#ff60c0', '#c03090',
     {'r': '#ff4060', 'b': '#40a0ff', 'y': '#ffe040', 'g': '#40c040'}, ['r..b..', '.r..b.', '..y..g', '.y..g.', 'y..g..'],
     "Paints the town every colour. Paints you black and blue.")
pony('g3_minty', 'Minty (G3)', 'Sock Collector', 'earth', 'pinkie', '#a8f0c0', '#ff70b0', '#20a060',
     {'g': '#20b060', 'w': '#ffffff', 'p': '#ff70b0'}, ['.ggg..', 'gwgwg.', 'ggwgg.', '.ggg..', '...pp.', '...ppp'],
     "Still collecting socks. Still clumsy. Still dangerous.")
pony('sunnydaze', 'Sunny Daze', 'Sunshine Friend', 'earth', 'twilight', '#ffe4f0', '#ff9030', '#c05010',
     {'y': '#ffd020', 'o': '#ff8020', 'p': '#ff60b0'}, ['y.y.y.', '.yyy..', 'yyoyy.', '.yyy.p', 'y.y.ppp', '.....p.'],
     "Every day is a sunny day. Every fight is a sunny fight.")
pony('wysteria', 'Wysteria', 'Gentle Gardener', 'earth', 'rarity', '#e0c8ff', '#a050e0', '#6020a0',
     {'p': '#a050e0', 'P': '#d0a0ff', 'g': '#30a040'}, ['gggggg', '.p.p.p', '.P.P.P', '.p.p.p', '..P.P.', '..p...'],
     "Soft-spoken, kind, and absolutely relentless.")
pony('kimono', 'Kimono', 'Blossom Fan Dancer', 'earth', 'pinkie', '#ffd0e8', '#ff5aa0', '#c02a70',
     {'p': '#ff70b8', 'r': '#e02050', 'k': '#603020'}, ['.ppppp.', 'ppppppp', 'pr.r.rp', '.k.k.k.', '..kkk..', '...k...'],
     "A flick of her fan, a flurry of petals, a world of hurt.")
pony('sewandso', 'Sew-and-So', 'Seamstress', 'earth', 'twilight', '#ffd8a0', '#6060e0', '#3030a0',
     {'r': '#ff3a6a', 's': '#a0a0b0', 'b': '#4060e0'}, ['.r.r..s', 'rrrrr.s', 'rrrrrs.', '.rrr.s.', '..rbs..', '...b...'],
     "Stitches you up. Then stitches you down.")
pony('daisyjo', 'Daisy Jo', 'Farm Girl', 'earth', 'moonoc', '#fff090', '#ff6020', '#c04010',
     {'w': '#ffffff', 'y': '#ffd020', 'g': '#40a040'}, ['.w...w.', 'wyw.wyw', '.w...w.', '.g...g.', '..g.g..'],
     "Up at dawn, done with you by breakfast.")
pony('razzaroo', 'Razzaroo', 'Kite Flyer', 'earth', 'pinkie', '#e0a0ff', '#40c0ff', '#2080c0',
     {'r': '#e02060', 'R': '#ff70a0', 'k': '#806040'}, ['...r...', '..rRr..', '.rRRRr.', '..rRr..', '...rk..', '.....k.'],
     "Her kite string is longer than you think.")
pony('puzzlemint', 'Puzzlemint', 'Puzzle Solver', 'earth', 'rarity', '#b8f0d8', '#4080ff', '#2050c0',
     {'b': '#4070ff', 'g': '#40c080', 'y': '#ffd020', 'p': '#ff60b0'}, ['bb.gg', 'bbbgg', '.b.g.', 'yy.pp', 'yyypp', '.y.p.'],
     "Figures you out in three moves. You lose in four.")
pony('desertrose', 'Desert Rose', 'Wanderer', 'earth', 'twilight', '#ffc890', '#e04060', '#a02040',
     {'r': '#e02040', 'g': '#30a040', 'G': '#60c060'}, ['.rr.....', 'rrrr.g..', '.rr.gGg.', '..g.gGg.', '..g..g..', '..g..g..'],
     "Blooms where nothing else can. Thorny about it.")
pony('islandrainbow', 'Island Rainbow', 'Beach Pony', 'earth', 'moonoc', '#a0e8ff', '#ff70b0', '#c03080',
     {'g': '#30a040', 'k': '#906030', 'y': '#ffe080'}, ['gg.gg', '.ggg.', 'g.k.g', '..k..', '..k..', 'yyyyy'],
     "Brings the island breeze. And the island hurricane.")
pony('skywishes', 'Skywishes', 'Kite Dreamer', 'earth', 'pinkie', '#fff4a0', '#ff70c0', '#c03080',
     {'p': '#ff60c0', 'b': '#40a0ff', 'k': '#806080'}, ['.p...b.', 'ppp.bbb', '.p...b.', '..k.k..', '...k...'],
     "Wishes on every kite. Most wishes are about winning.")
pony('twinkletwirl', 'Twinkle Twirl', 'Dancer', 'earth', 'rarity', '#ffe0ff', '#40a0ff', '#2060c0',
     {'b': '#4080ff', 'p': '#ff60c0', 'y': '#ffe040'}, ['..y..', '.bbb.', 'b.p.b', '.bpb.', '..p..', '.p.p.'],
     "Twirls so fast she makes the arena spin.")
pony('dancingbutterflies', 'Dancing Butterflies', 'Butterfly Dancer', 'earth', 'twilight', '#c8f0ff', '#ff9a40', '#c05010',
     {'o': '#ff9020', 'y': '#ffe040', 'k': '#603010', 'p': '#ff60c0'}, ['oo.oo..', 'oykyo..', '.oko...', 'oo.oo.p', '....pkp', '...pp.p'],
     "Dances with butterflies. Fights like a whole swarm of them.")
# --------------------------------------------------------------------- pegasi
pony('starsong', 'Starsong', 'Pop Star Pegasus', 'pegasus', 'fluttershy', '#e070e0', '#ff70c0', '#a02090',
     {'y': '#ffe040', 'w': '#ffffff', 'p': '#ff60c0'}, ['...y...', '..yyy..', 'yyywyyy', '.yyyyy.', '.y.p.y.', 'p..p..p'],
     "Sings to the stars. The stars sing back, very loudly.")
pony('scootaloo', 'Scootaloo (G3)', 'Butterfly Chaser', 'pegasus', 'dash', '#ffd070', '#ff60b0', '#c03080',
     {'p': '#ff60b0', 'b': '#40a0ff', 'k': '#603050'}, ['pp...bb', 'ppp.bbb', '.ppkbb.', '..kkk..', '.pp.bb.'],
     "Chases butterflies. Catches opponents.")
pony('starcatcher', 'Star Catcher', 'Pegasus of the Sky', 'pegasus', 'goldoc', '#ffffff', '#c060ff', '#7030c0',
     {'p': '#ff60c0', 'y': '#ffe040', 'v': '#a050ff'}, ['y...y..', '.pp.pp.', 'ppppppp', '.ppppp.', '..ppp..', 'v..p..y'],
     "Catches falling stars with her bare hooves. You are slower than a star.")
pony('thistlewhistle', 'Thistle Whistle', 'Breezie Friend', 'pegasus', 'dash', '#b0f0a0', '#ff70c0', '#c03080',
     {'p': '#c040e0', 'P': '#ff80e0', 'g': '#30a040'}, ['.p.p.p.', 'pPpPpPp', '.ppppp.', '..ggg..', '...g...', '...g...'],
     "Whistles a tune that calls every breeze in Ponyville.")
pony('zipzee', 'Zipzee', 'Buzzing Flyer', 'pegasus', 'fluttershy', '#ffe060', '#4060e0', '#203090',
     {'k': '#302010', 'y': '#ffd020', 'w': '#e0f0ff'}, ['.ww.ww.', '.wwkww.', '.ykyky.', 'ykykyky', '.ykyky.', '...k...'],
     "Buzzes in, stings, buzzes out.")
pony('windwishes', 'Wind Wishes', 'Wind Rider', 'pegasus', 'goldoc', '#d0f0ff', '#ff9ad0', '#c04080',
     {'w': '#ffffff', 'b': '#80c0ff', 'p': '#ff80c0'}, ['.bbb...', 'b...b..', '...b...', '.bbbb.p', 'b....pp', '.bbb..p'],
     "Rides every gust. Makes a few of her own.")
pony('whistlewishes', 'Whistle Wishes', 'Wishing Whistler', 'pegasus', 'dash', '#ffd0e8', '#6070ff', '#3040c0',
     {'y': '#ffd020', 'k': '#806020', 'b': '#60a0ff'}, ['....b.', '...b.b', 'yyyy..', 'yyyyyk', 'yyyy.k', '.....k'],
     "One whistle and the whole sky turns up for her.")
# ------------------------------------------------------------------- unicorns
pony('g3_rarity', 'Rarity (G3)', 'Princess of Unicornia', 'unicorn', 'rarity', '#c8b0ff', '#ff70c0', '#a03090',
     {'w': '#ffffff', 'y': '#ffe040', 'b': '#60c0ff'}, ['..w..', '.www.', 'wwywww', '.www.', 'b.w.b', '..b..'],
     "Sparkles brightest in Unicornia, and knows it.", hat='tiara')
pony('sweetiebelle', 'Sweetie Belle (G3)', 'Little Baker', 'unicorn', 'moonoc', '#ffffff', '#ff70c0', '#c03090',
     {'p': '#ff70c0', 'c': '#c08040', 'w': '#ffffff', 'r': '#e02040'}, ['..r..', '.ppp.', 'ppwpp', 'ccccc', '.ccc.'],
     "Bakes cupcakes. Bakes them very hard.")
pony('sparkleworks', 'Sparkleworks', 'Firework Unicorn', 'unicorn', 'twilight', '#ffffff', '#40a0ff', '#2060c0',
     {'r': '#ff4060', 'y': '#ffe040', 'b': '#40c0ff'}, ['r.y.b', '.ryb.', 'yy.yy', '.byr.', 'b.y.r'],
     "Every sparkle is a firework. Every firework is aimed at you.")
pony('tinkatinkatoo', 'Tink-a-Tink-a-Too', 'Unicornia Chimer', 'unicorn', 'rarity', '#c0e8ff', '#ff70d0', '#c030a0',
     {'y': '#ffd020', 'Y': '#fff090', 'p': '#ff60c0'}, ['..p..', '.yyy.', '.yYy.', 'yyYyy', 'yyyyy', '..y..'],
     "Tink. Tink. Too. That is the sound of you losing.")
pony('brightsbrightly', 'Brights Brightly', 'Celebration Light', 'unicorn', 'moonoc', '#ffb0a0', '#ffe040', '#c06010',
     {'y': '#ffe040', 'Y': '#ffff90', 'o': '#ff9020', 'k': '#a0a0b0'}, ['.y.y.y.', 'y.YYY.y', '.YYYYY.', '.oYYYo.', '..kkk..', '..kkk..'],
     "Lights up the castle and lights up her opponents.")
pony('lilylightly', 'Lily Lightly', 'Glowing Unicorn', 'unicorn', 'twilight', '#ffd0f0', '#40e0d0', '#20a0a0',
     {'w': '#ffffff', 'p': '#ffa0d8', 'g': '#40a040', 'y': '#ffe040'}, ['p.w.p', '.pwp.', 'wwyww', '.pwp.', 'p.g.p', '..g..'],
     "Her horn glows in the dark. So does your bruise.")
pony('gemblossom', 'Gem Blossom', 'Jewel Gardener', 'unicorn', 'rarity', '#e0f0ff', '#e040b0', '#a02080',
     {'p': '#e040b0', 'b': '#40c0ff', 'B': '#c0f0ff', 'g': '#30a040'}, ['.p.p.', 'pbBbp', '.bBb.', 'pbBbp', '.p.p.', '..g..'],
     "Grows gems instead of flowers. Throws them too.")
pony('heartbright', 'Heart Bright', 'Kindhearted Unicorn', 'unicorn', 'moonoc', '#ffe0e8', '#ff4080', '#c02050',
     {'r': '#ff3070', 'y': '#ffe040', 'w': '#ffffff'}, ['.rr.rr.', 'rrrrrrr', 'rrwyrrr', '.rrrrr.', '..rrr..', '...r...'],
     "Her heart shines so bright it hurts. Literally.")

for p in P:
    for r in p['symbol']['rows']:
        for ch in r:
            assert ch == '.' or ch in p['symbol']['legend'], (p['id'], ch)
assert len(P) == 32 and len({p['id'] for p in P}) == 32, len(P)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'roster.json')
json.dump(P, open(out, 'w'), indent=1)
print('ponies:', len(P), {k: sum(1 for p in P if p['kind'] == k) for k in ('earth', 'pegasus', 'unicorn')})
