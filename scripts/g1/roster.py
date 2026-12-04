"""The G1 Pack roster: who they are, which base body they are baked from,
their colours and cutie mark pixel art. Writes scripts/g1/roster.json, read by
scripts/pack-bake.ts g1 (sprites) and scripts/g1/kits.py (move sets)."""
import json, os

# id, name, title, kind, base, coat, mane, eye, symbol legend, symbol rows
P = []
def pony(id, name, title, kind, base, coat, mane, eye, legend, rows, blurb):
    P.append(dict(id=id, name=name, title=title, kind=kind, base=base, coat=coat, mane=mane, eye=eye,
                  symbol=dict(legend=legend, rows=rows), blurb=blurb))

# ---------------------------------------------------------------- earth ponies
pony('applejack', 'Applejack (G1)', 'Dream Valley Cook', 'earth', 'twilight', '#f09848', '#ffe070', '#c04020',
     {'r': '#e02020', 'R': '#ff8080', 'g': '#30a030'}, ['.g...g.', 'rRr.rRr', 'rrr.rrr', '.r...r.'],
     "Means well, cooks with gusto, trips over everything. Her apples hit hard.")
pony('cottoncandy', 'Cotton Candy', 'Original Pretty Pony', 'earth', 'pinkie', '#ffa8cc', '#ff5a9a', '#e04080',
     {'p': '#ff3f8f', 'w': '#ffffff'}, ['.p.w.', 'w.p.p', '.p.w.', 'p.w.p'],
     "Sweet as spun sugar, sticky as spun sugar. Traps you in fluff.")
pony('blossom', 'Blossom', 'Original Pretty Pony', 'earth', 'rarity', '#c8a0ec', '#9050d0', '#7020a0',
     {'p': '#a030e0', 'y': '#ffe040'}, ['.p...p.', 'pyp.pyp', '.p...p.', '...p...', '..pyp..', '...p...'],
     "The first pony of Dream Valley. Flowers bloom where she fights.")
pony('bluebelle', 'Bluebelle', 'Original Pretty Pony', 'earth', 'moonoc', '#86bff2', '#3a66d0', '#2040a0',
     {'b': '#3050d8', 'w': '#ffffff', 'g': '#30a030'}, ['.g..g.', 'bb.bbg', 'bwbbwb', 'b.bb.b'],
     "Rings her bluebells and the whole meadow answers.")
pony('butterscotch', 'Butterscotch', 'Original Pretty Pony', 'earth', 'twilight', '#ffd070', '#ff9030', '#c06010',
     {'o': '#ff7a10', 'y': '#fff070', 'k': '#603010'}, ['oo.oo', 'oykyo', '.oko.', 'oo.oo'],
     "Floats like a butterfly. A whole swarm of them, actually.")
pony('minty', 'Minty', 'Clumsy Collector', 'earth', 'pinkie', '#a8ecb4', '#3cb070', '#208050',
     {'g': '#20b060', 'w': '#ffffff'}, ['.ggg.', 'gwgwg', 'ggwgg', 'gwgwg', '.ggg.'],
     "Collects socks, knocks things over, apologises with peppermint.")
pony('snuzzle', 'Snuzzle', 'Original Pretty Pony', 'earth', 'moonoc', '#bcbccc', '#f6f0ff', '#806090',
     {'p': '#ff5aa8', 'P': '#ffb0d8'}, ['pP.pP', 'pp.pp', '..pP.', '..pp.'],
     "Sleepy, snuggly and impossible to wake once she has you in a hug.")
pony('licketysplit', 'Lickety-Split', 'Ice Cream Pony', 'earth', 'rarity', '#ffc6e2', '#b060d8', '#8030b0',
     {'p': '#ff70c0', 'w': '#ffffff', 'c': '#c88a48'}, ['.ppp.', 'pwppp', 'ppppp', '.ccc.', '.ccc.', '..c..'],
     "Brain freeze is a valid fighting style.")
pony('posey', 'Posey', 'Gardener', 'earth', 'pinkie', '#fff094', '#ff6aae', '#d03070',
     {'r': '#ff3070', 'g': '#30a030'}, ['r.r.r.r', 'rrr.rrr', '.g...g.', '.g...g.'],
     "Proud of her tulips. Do not step on the tulips.")
pony('bubbles', 'Bubbles', 'Bubble Blower', 'earth', 'twilight', '#c4e2ff', '#ff86d6', '#4080e0',
     {'b': '#50a8ff', 'w': '#ffffff'}, ['.bb...', 'bwbb..', 'bbbb.b', '.bb.bw', '....bb'],
     "Every bubble is a trap. Every trap is adorable.")
pony('peachy', 'Peachy', 'Orchard Pony', 'earth', 'rarity', '#ffb4a4', '#ff7a7a', '#c04040',
     {'o': '#ffa070', 'r': '#ff5040', 'g': '#40a040'}, ['.g...g.', 'oro.oro', 'ooo.ooo', '.o...o.'],
     "Ripe, sweet and a lot heavier than she looks.")
pony('bowtie', 'Bow Tie', 'Ribbon Pony', 'earth', 'moonoc', '#86b4ff', '#ff6ec2', '#d03090',
     {'b': '#ff4aa8', 'B': '#ffa8d8'}, ['b...b', 'bB.Bb', 'bbbbb', 'bB.Bb', 'b...b'],
     "Ties things up neatly. Things. Ponies. You.")
pony('sundance', 'Sundance', 'Cheer Captain', 'earth', 'pinkie', '#ff9ed2', '#8a40c8', '#6020a0',
     {'y': '#ffe040', 'o': '#ff9020'}, ['..y..', '.yoy.', 'yyoyy', '.y.y.'],
     "Twirls a baton, never stops cheering, never stops hitting.")
# --------------------------------------------------------------------- pegasi
pony('firefly', 'Firefly', 'Daredevil Flyer', 'pegasus', 'dash', '#ff9ccb', '#4aa0ff', '#2060d0',
     {'b': '#2878ff', 'w': '#c8e4ff'}, ['...bb', '..bw.', '.bbbb', '..wb.', '.bb..', 'bb...'],
     "The original high-flying tomboy. Dives first, asks questions never.")
pony('medley', 'Medley', 'Songbird', 'pegasus', 'goldoc', '#5878d8', '#8a50d8', '#3020a0',
     {'p': '#e0d0ff', 'k': '#3a2070'}, ['..pppp', '..p..p', '..p..p', 'pp.pp.', 'pp.pp.'],
     "Hums a tune and the beat drops. On you.")
pony('windwhistler', 'Wind Whistler', 'Know-It-All', 'pegasus', 'fluttershy', '#86d6e6', '#ff9ccc', '#3080a0',
     {'k': '#506080', 'w': '#f0f4ff'}, ['..kkkkk', 'kkwwwwk', 'kwwwwwk', '.kkkkk.'],
     "Calculates every angle, then whistles up a gale.")
pony('surprise', 'Surprise', 'Hyper Flyer', 'pegasus', 'dash', '#ffffff', '#ffe04a', '#e0a000',
     {'y': '#ffd020', 'b': '#40a0ff', 'k': '#707070'}, ['.yy.bb', 'yyybbb', '.yy.bb', '..k.k.', '..k.k.'],
     "SURPRISE! (She says it before every hit.)")
pony('heartthrob', 'Heart Throb', 'Romantic', 'pegasus', 'fluttershy', '#ff9cbc', '#d8306c', '#a01040',
     {'r': '#e01848', 'p': '#ff90b0'}, ['rr.rr', 'rprrr', 'rrrrr', '.rrr.', '..r..'],
     "Falls in love with every opponent. Then breaks their heart.")
pony('northstar', 'North Star', 'Navigator', 'pegasus', 'goldoc', '#f4f0ff', '#e070c4', '#5070c0',
     {'y': '#ffc820', 'w': '#ffffff'}, ['...y...', '..yyy..', 'yyywyyy', '..yyy..', '...y...'],
     "Never lost, never late, never misses.")
pony('paradise', 'Paradise', 'Beach Pony', 'pegasus', 'fluttershy', '#fff0d4', '#ff6090', '#e04070',
     {'p': '#ff4a90', 'w': '#ffffff', 'k': '#806040'}, ['.ppp.', 'pwpwp', '..k..', '..k..', '.kk..'],
     "Brought a parasol, a sunhat and a tidal wave.")
pony('lofty', 'Lofty', 'Balloonist', 'pegasus', 'goldoc', '#b4daff', '#ff84c4', '#c04090',
     {'r': '#ff5a3a', 'y': '#ffe040', 'k': '#806040'}, ['.rrr.', 'ryryr', 'ryryr', '.rrr.', '..k..', '.kkk.'],
     "Takes you up, up and away in her hot air balloon. Lets go.")
pony('morningglory', 'Morning Glory', 'Flutter Pony', 'pegasus', 'fluttershy', '#b8a8ff', '#ff74c4', '#5040c0',
     {'b': '#5058ff', 'w': '#ffffff', 'g': '#30a040'}, ['.bbb.', 'bbwbb', '.bbb.', '..g..'],
     "A Flutter Pony from Flutter Valley. Her wings sing.")
pony('rosedust', 'Rosedust', 'Queen of the Flutter Ponies', 'pegasus', 'dash', '#ffb6c6', '#e02c62', '#a01040',
     {'r': '#d01040', 'R': '#ff6080', 'g': '#30a040'}, ['.rrr.', 'rRrRr', '.rrr.', '..g..', '.gg..'],
     "Queen of Flutter Valley. Every rose has its thorns.")
# ------------------------------------------------------------------- unicorns
pony('twilightg1', 'Twilight (G1)', 'Teleporter', 'unicorn', 'twilight', '#ffb0d8', '#ffffff', '#c03080',
     {'w': '#ffffff', 'p': '#ff5ac0'}, ['..w...', '.wpw.w', '..w.wpw', '....w.'],
     "The original Twilight. Blink and she is behind you.")
pony('moondancer', 'Moondancer', 'Night Dancer', 'unicorn', 'rarity', '#ffffff', '#c450c8', '#8030a0',
     {'y': '#ffe060', 'w': '#fff8c0'}, ['..yy.w', '.y....', 'y...w.', 'y.....', '.y....', '..yy..'],
     "Dances under the moon. The moon dances with her.")
pony('glory', 'Glory', 'Shooting Star', 'unicorn', 'moonoc', '#ffffff', '#6a6cf0', '#4040c0',
     {'p': '#b030ff', 'w': '#fff0a0'}, ['....w.', '...www', 'p.p.w.', '.ppp..', 'p.p...'],
     "Rides a shooting star into battle.")
pony('sparkler', 'Sparkler', 'Firework Pony', 'unicorn', 'twilight', '#a8b4ff', '#e070e0', '#6040d0',
     {'b': '#30c0ff', 'y': '#ffff70'}, ['.b....', 'bbb.y.', '.b.yyy', '....y.'],
     "Lights the fuse. Stands back. Not far enough.")
pony('gusty', 'Gusty', 'Wind Warrior', 'unicorn', 'rarity', '#ffffff', '#38c07a', '#208050',
     {'g': '#2a9a50', 'o': '#e08030'}, ['.gg..', 'gggg.', '.ggo.', '...oo', '..oo.'],
     "Fought Grogar's goblins with a gust of wind. You are next.")
pony('galaxy', 'Galaxy', 'Twinkle-Eyed Star', 'unicorn', 'moonoc', '#e474c4', '#ffe0f8', '#a02080',
     {'y': '#ffe060', 'w': '#ffffff'}, ['.y..w.', 'yyy.www', '.y...w.', '...y...', '..yyy..'],
     "Twinkle eyes, starry mark, a whole universe at her horn tip.")
pony('powder', 'Powder', 'Snow Pony', 'unicorn', 'twilight', '#cce8ff', '#8a96e8', '#4060c0',
     {'b': '#6aa0ff', 'w': '#ffffff'}, ['b.b.b', '.bwb.', 'bwwwb', '.bwb.', 'b.b.b'],
     "Brings winter with her. Every time.")
pony('majesty', 'Majesty', 'Queen of Dream Castle', 'unicorn', 'rarity', '#ecdcff', '#9030b8', '#601890',
     {'y': '#ffd020', 'r': '#e02040'}, ['y.y.y', 'yryry', 'yyyyy', 'yyyyy'],
     "Rules Dream Castle with grace. Bow.")
pony('fizzy', 'Fizzy', 'Twinkle-Eyed Fizz', 'unicorn', 'moonoc', '#94e4cc', '#ff98d8', '#20a080',
     {'w': '#ffffff', 'p': '#ff50c0'}, ['.ww.', 'w..w', '..w.', '.p..', 'p.p.'],
     "Shaken, not stirred. Mostly shaken.")

assert len(P) == 32, len(P)
assert len({p['id'] for p in P}) == 32
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'roster.json')
json.dump(P, open(out, 'w'), indent=1)
print('ponies:', len(P), {k: sum(1 for p in P if p['kind'] == k) for k in ('earth', 'pegasus', 'unicorn')})
