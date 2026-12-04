"""The G2 Pack roster: 32 G2 ponies (1997-2002 toy line) and 8 original holiday
ponies handed out as gifts during holiday events. Who they are, which base body
they are baked from, colours, cutie mark pixel art and hats. Writes
scripts/g2/roster.json, read by `scripts/pack-bake.ts g2` (sprites) and
scripts/g2/kits.py (move sets).

Colours are hand-picked approximations of the toys, not exact matches."""
import json, os

P = []
def pony(id, name, title, kind, base, coat, mane, eye, legend, rows, blurb, hat=None, holiday=None, year=None):
    d = dict(id=id, name=name, title=title, kind=kind, base=base, coat=coat, mane=mane, eye=eye,
             symbol=dict(legend=legend, rows=rows), blurb=blurb)
    if hat: d['hat'] = hat
    if holiday: d['holiday'] = holiday
    if year: d['year'] = year
    P.append(d)

# ------------------------------------------------------------------ 1997
pony('lightheart', 'Light Heart', 'Ponyland Sweetheart', 'earth', 'pinkie', '#ffc4dc', '#ff4fa0', '#d0307a',
     {'p': '#ff3f8f', 'P': '#ffa0c8'}, ['.pp.pp.', 'pPpppPp', 'ppppppp', '.ppppp.', '..ppp..', '...p...'],
     "Kind to everypony. Unless you start something.", year=1997)
pony('ivy', 'Ivy', 'Garden Climber', 'earth', 'rarity', '#fff4c8', '#3faa4a', '#208040',
     {'g': '#2a9a3a', 'G': '#70d070'}, ['...gg.', '..gGg.', '.g.g..', 'gGg...', '.g.gg.', '...gGg'],
     "Wraps around a problem until it gives up.", year=1997)
pony('g2_sundance', 'Sundance (G2)', 'Ray of Sunshine', 'earth', 'twilight', '#ffe070', '#ff7a2a', '#c05010',
     {'y': '#ffd020', 'o': '#ff8020'}, ['y..y..y', '.y.y.y.', '..ooo..', 'yyoooyy', '..ooo..', '.y.y.y.'],
     "Wakes up early and wakes you up harder.", year=1997)
pony('g2_morningglory', 'Morning Glory (G2)', 'Dawn Bloomer', 'earth', 'moonoc', '#c8b4ff', '#4a7ae8', '#3050c0',
     {'b': '#4060e0', 'w': '#ffffff', 'g': '#30a040'}, ['.bbb.', 'bbwbb', 'bwwwb', 'bbwbb', '.bbb.', '..g..'],
     "Opens up at sunrise. So does her combo.", year=1997)
pony('berrybright', 'Berry Bright', 'Berry Picker', 'earth', 'pinkie', '#ffd0e0', '#c0306a', '#901a4a',
     {'r': '#c02050', 'R': '#ff6080', 'g': '#30a030'}, ['..g.g..', '.rr.rr.', 'rRr.rRr', 'rrr.rrr', '.r...r.'],
     "Picks berries. Picks fights. Wins both.", year=1997)
pony('cleverclover', 'Clever Clover', 'Lucky Thinker', 'earth', 'twilight', '#d0f0b0', '#2d8a4a', '#1a6030',
     {'g': '#20903a', 'G': '#60d070', 'k': '#106020'}, ['.gg.gg.', 'gGg.gGg', '.gg.gg.', 'gGgkgGg', '.gg.gg.', '...k...'],
     "Thinks three moves ahead and lucks into a fourth.", year=1997)
pony('petalblossom', 'Petal Blossom', 'Flower Dancer', 'earth', 'rarity', '#ffe4f0', '#ff8ac8', '#d04090',
     {'p': '#ff70b8', 'y': '#ffe040'}, ['..p..', '.ppp.', 'ppypp', '.ppp.', '..p..'],
     "Every spin scatters petals. Every petal stings.", year=1997)
pony('skyskimmer', 'Sky Skimmer', 'Cloud Racer', 'pegasus', 'dash', '#a8d8ff', '#6a7aff', '#3a4ad0',
     {'w': '#ffffff', 'b': '#4060ff', 'k': '#203080'}, ['.ww....', 'wwww.k.', 'wwwwk.k', '.ww....', '....b.b', '.....b.'],
     "Skims the clouds and then skims your health bar.", year=1997)
pony('sweetberry', 'Sweet Berry', 'Strawberry Pony', 'earth', 'moonoc', '#fff0f4', '#e02a5a', '#b01a40',
     {'r': '#e02040', 'y': '#ffe080', 'g': '#30a030'}, ['.ggg.', 'rrrrr', 'ryrry', 'rrryr', '.ryr.', '..r..'],
     "Sweet as a berry. Tart as a berry too.", year=1997)
# ------------------------------------------------------------------ 1998
pony('cupcake', 'Cupcake', 'Bakery Pony', 'earth', 'pinkie', '#ffe8c0', '#ff6ab0', '#d03080',
     {'p': '#ff60b0', 'w': '#ffffff', 'c': '#c08040', 'r': '#e02040'}, ['..r..', '.ppp.', 'pwpwp', 'ccccc', '.ccc.'],
     "Always baking. Always has a spare cake to throw.", year=1998)
pony('secrettale', 'Secret Tale', 'Keeper of Stories', 'earth', 'twilight', '#e0d0ff', '#7a3ac8', '#5020a0',
     {'b': '#6030b0', 'w': '#fff8e0', 'y': '#ffd020'}, ['bbb.bbb', 'bwwbwwb', 'bwwbwwb', 'bwwbwwb', 'bbbybbb'],
     "Knows how every fight ends. Will not spoil it.", year=1998)
pony('sugarbelle', 'Sugar Belle', 'Bell Ringer', 'earth', 'rarity', '#fff4fa', '#ff9ad0', '#d05090',
     {'y': '#ffc820', 'Y': '#fff090', 'r': '#ff4080'}, ['..r..', '.yyy.', '.yYy.', 'yyYyy', 'yyyyy', '..y..'],
     "Rings the bell. Rounds over.", year=1998)
pony('wingsong', 'Wingsong', 'Singing Flyer', 'pegasus', 'fluttershy', '#f4f0ff', '#ff7ac0', '#c03a90',
     {'p': '#c040a0', 'k': '#602060'}, ['..pppp', '..p..p', '..p..p', 'pp.pp.', 'pp.pp.'],
     "Sings while she flies. The high notes hurt.", year=1998)
pony('seabreeze', 'Seabreeze', 'Shore Flyer', 'pegasus', 'goldoc', '#b8f0e8', '#2a90c0', '#1a6090',
     {'b': '#2080c0', 'w': '#ffffff', 'p': '#ffb0c0'}, ['..ppp..', '.ppppp.', 'pp.p.pp', 'p..p..p', '.......', 'bwbwbwb'],
     "Brings the tide in. Right over your head.", year=1998)
pony('moonshadow', 'Moon Shadow', 'Night Watcher', 'unicorn', 'moonoc', '#5a4a9a', '#e0e0ff', '#c0c0ff',
     {'y': '#ffe060', 'w': '#ffffff'}, ['..yyy.', '.yy...', 'yy..w.', 'yy....', '.yy...', '..yyy.'],
     "Keeps watch when the moon is up. Hits from the dark.", year=1998)
pony('satinsplash', 'Satin Splash', 'Rain Dancer', 'earth', 'twilight', '#c0e8ff', '#4060e0', '#2040b0',
     {'b': '#3070ff', 'w': '#e0f0ff'}, ['..b...b', '.bwb.bw', '.bbb.bb', 'b.....b', 'wb...bw', 'bb...bb'],
     "Splash first, apologise for the wet mane later.", year=1998)
pony('tipsytulip', 'Tipsy Tulip', 'Wobbly Gardener', 'earth', 'pinkie', '#fff0c8', '#ff5070', '#c02a40',
     {'r': '#ff3050', 'g': '#30a030'}, ['r.r.r', 'rrrrr', 'rrrrr', '.rrr.', '..g..', '.gg..'],
     "Wobbles everywhere. Somehow always lands the hit.", year=1998)
pony('daintydove', 'Dainty Dove', 'Peace Flyer', 'pegasus', 'fluttershy', '#ffffff', '#a0c8ff', '#4070c0',
     {'w': '#f0f4ff', 'k': '#7080a0', 'g': '#40a040'}, ['.kk....', 'kwwk...', '.kwwkkk', '..kwwwk', '...kkg.', '.....gg'],
     "Brings peace. By force, if needed.", year=1998)
# ------------------------------------------------------------- princesses
pony('crystal', 'Princess Crystal', 'Crystal Princess', 'unicorn', 'rarity', '#e8f8ff', '#b080ff', '#6040c0',
     {'c': '#80d0ff', 'C': '#ffffff', 'k': '#4080c0'}, ['.kkk.', 'kcCck', 'kccck', '.kck.', '..k..'],
     "Clear, bright and harder than she looks.", hat='tiara', year=1999)
pony('twinklestar', 'Princess Twinkle Star', 'Wishing Star Princess', 'unicorn', 'twilight', '#fff8c0', '#ff90c0', '#d04080',
     {'y': '#ffd020', 'w': '#ffffff'}, ['...y...', '..yyy..', 'yyywyyy', '.yyyyy.', '.yy.yy.', 'y.....y'],
     "Make a wish. It is probably 'please stop'.", hat='tiara', year=1999)
pony('trixiebelle', 'Princess Trixiebelle', 'Bell Princess', 'unicorn', 'moonoc', '#ffe0f0', '#c040b0', '#902080',
     {'p': '#e050c0', 'y': '#ffd020'}, ['.y...y.', 'ppp.ppp', 'ppp.ppp', 'ppp.ppp', '.y...y.'],
     "Her bells chime once for hello, twice for goodbye.", hat='crown', year=1999)
pony('silverswirl', 'Princess Silver Swirl', 'Swirling Princess', 'unicorn', 'rarity', '#e8e8f0', '#9070e0', '#6040b0',
     {'s': '#a0a0c0', 'S': '#ffffff', 'p': '#a070ff'}, ['.ssss.', 's....s', 's.SS.s', 's.S..s', 's.SSss', '.s....'],
     "Spins a silver whirlpool around the arena.", hat='tiara', year=1999)
# ------------------------------------------------------------------ 2000
pony('goldenlight', 'Princess Golden Light', 'Golden Princess', 'unicorn', 'twilight', '#ffeaa0', '#ff9a20', '#c06010',
     {'y': '#ffc010', 'Y': '#fff080', 'o': '#ff8010'}, ['y.y.y', '.YYY.', 'yYoYy', '.YYY.', 'y.y.y'],
     "Glows so bright you cannot see her coming.", hat='crown', year=2000)
pony('silverrain', 'Princess Silver Rain', 'Rain Princess', 'unicorn', 'moonoc', '#d8e8ff', '#6080c0', '#304080',
     {'s': '#90a8d0', 'b': '#4070e0'}, ['.sss.', 'sssss', '.....', 'b.b.b', '.b.b.', 'b.b.b'],
     "Silver clouds, silver rain, silver lining for nopony.", hat='tiara', year=2000)
pony('brightbramley', 'Bright Bramley', 'Orchard Keeper', 'earth', 'rarity', '#f0ffc0', '#c03030', '#902020',
     {'g': '#60c030', 'G': '#a0e060', 'k': '#603010'}, ['..k..', '.gkg.', 'gGggg', 'ggggg', '.ggg.'],
     "Green apples, sour attitude, sweet uppercut.", year=2000)
pony('sunsparkle', 'Sunsparkle', 'Sparkle Flyer', 'pegasus', 'dash', '#ffe8a0', '#ff70a0', '#c03070',
     {'y': '#ffc020', 'w': '#ffffff', 'p': '#ff60a0'}, ['p..y..p', '..yyy..', 'yyywyyy', '..yyy..', 'p..y..p'],
     "Sparkles in the sun. Burns in the sun too.", year=2000)
# ------------------------------------------------------------------ 2001
pony('sapphire', 'Princess Sapphire', 'Jewel Princess', 'unicorn', 'rarity', '#c8d8ff', '#2040c0', '#102080',
     {'b': '#2050e0', 'B': '#80b0ff', 'k': '#102070'}, ['.kkkkk.', 'kBbBbBk', '.kbbbk.', '..kbk..', '...k...'],
     "Rare, blue and worth a fortune in bits.", hat='crown', year=2001)
pony('fuchsia', 'Princess Fuchsia', 'Blossom Princess', 'unicorn', 'twilight', '#ffd0f4', '#e020a0', '#a01070',
     {'f': '#e01a90', 'p': '#a030e0', 'g': '#30a040'}, ['..g..', '.fff.', 'fffff', 'f.f.f', '.p.p.', '.p.p.'],
     "Dangles from the vine, drops on your head.", hat='tiara', year=2001)
pony('nightstar', 'Night Star', 'Starlight Unicorn', 'unicorn', 'moonoc', '#303070', '#ffe070', '#ffd040',
     {'y': '#ffe040', 'w': '#ffffff'}, ['...w...', '..yyy..', 'yyyyyyy', '.yyyyy.', '.yy.yy.', 'y.....y'],
     "Born under the brightest star. Fights like it.", year=2001)
# ------------------------------------------------------------------ 2002
pony('applepie', 'Apple Pie', 'Pie Baker', 'earth', 'pinkie', '#ffe0b0', '#c04020', '#902a10',
     {'c': '#d09040', 'C': '#ffd080', 'r': '#c02020'}, ['.ccccc.', 'cCcCcCc', 'crrrrrc', 'ccccccc', '.ccccc.'],
     "Fresh from the oven, straight to your face.", year=2002)
pony('bluepearl', 'Blue Pearl', 'Pearl Diver', 'earth', 'moonoc', '#c8e0ff', '#4070d0', '#2040a0',
     {'w': '#f0f8ff', 'b': '#a0c0e0', 'p': '#6080c0'}, ['.ppppp.', 'pbbbbbp', 'pbwwbbp', 'pbwbbbp', 'pbbbbbp', '.ppppp.'],
     "Dives deep. Comes up swinging.", year=2002)
pony('globetrotter', 'Globe Trotter', 'World Traveller', 'pegasus', 'goldoc', '#c8f0c0', '#3060c0', '#204080',
     {'b': '#3080e0', 'g': '#40b040', 'k': '#204070'}, ['.kkkkk.', 'kbbggbk', 'kbgggbk', 'kbbgbbk', 'kbbbbbk', '.kkkkk.'],
     "Has fought ponies on every continent. You are next.", year=2002)

# ------------------------------------------------------------- holiday ponies (originals)
pony('midnightfizz', 'Midnight Fizz', 'New Year Countdown', 'unicorn', 'twilight', '#2a3070', '#ffd040', '#ffe080',
     {'y': '#ffd020', 'p': '#ff50c0', 'b': '#40c0ff'}, ['p.y.b', '.pyb.', 'yy.yy', '.byp.', 'b.y.p'],
     "Counts down from ten. You will not last to one.", hat='party', holiday='new_year')
pony('candyheart', 'Candy Heart', 'Valentine Courier', 'earth', 'rarity', '#ffd6e8', '#e0205a', '#a01040',
     {'r': '#e02050', 'w': '#ffffff', 'p': '#ff90c0'}, ['.rr.rr.', 'rwrrprr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'],
     "Delivers love letters. Hand-delivered. Very hard.", hat='heartband', holiday='hearts_and_hooves')
pony('thawflurry', 'Thaw Flurry', 'Spring Sweeper', 'pegasus', 'dash', '#d8f0ff', '#60c0a0', '#208070',
     {'w': '#ffffff', 'b': '#80c0ff', 'g': '#40b040'}, ['w.b.w', '.www.', 'bw.wb', '.www.', 'w.b.g', '...gg'],
     "Clears the snow, clears the arena.", hat='earmuffs', holiday='winter_wrap_up')
pony('solsticeshine', 'Solstice Shine', 'Sunrise Herald', 'pegasus', 'fluttershy', '#ffd880', '#ff6a20', '#c04010',
     {'y': '#ffd020', 'o': '#ff7010', 'r': '#e02020'}, ['o.o.o', '.yyy.', 'oyryo', '.yyy.', 'o.o.o'],
     "Raises the sun with the princess. Lowers the boom on you.", hat='sunhat', holiday='summer_sun')
pony('mapledash', 'Maple Dash', 'Leaf Runner', 'earth', 'pinkie', '#d0743a', '#ffc040', '#803010',
     {'r': '#e04010', 'o': '#ff9020', 'k': '#602010'}, ['...r...', '.r.r.r.', 'rrorrrr', '.rrorr.', 'rrrorrr', '...k...'],
     "First across the line at the Running of the Leaves. Every year.", hat='leafcrown', holiday='running_of_the_leaves')
pony('pumpkinhex', 'Pumpkin Hex', 'Nightmare Night Witch', 'unicorn', 'moonoc', '#3a2a50', '#ff8a20', '#ffa040',
     {'o': '#ff8010', 'O': '#ffb040', 'k': '#201010', 'g': '#40a040'}, ['..g..', '.ooo.', 'oOkOo', 'oookoo', '.ooo.'],
     "Trick or treat? Trick. Always trick.", hat='witch', holiday='nightmare_night')
pony('hollyhearth', 'Holly Hearth', "Hearth's Warming Spirit", 'earth', 'twilight', '#ffffff', '#d02030', '#208040',
     {'g': '#208a30', 'G': '#40c050', 'r': '#e02030'}, ['gg...gg', 'gGg.gGg', '.gGrGg.', '..rrr..', '...r...'],
     "Brings warmth to every hearth. And every face.", hat='santa', holiday='hearths_warming')
pony('jadelantern', 'Jade Lantern', 'Lantern Festival Dancer', 'unicorn', 'rarity', '#e83030', '#ffd040', '#30a060',
     {'g': '#20a060', 'G': '#70e0a0', 'y': '#ffd020'}, ['...y...', '..ggg..', '.gGGGg.', 'gGGyGGg', '.gGGGg.', '..ggg..'],
     "Lights the lanterns. Then lights you up.", hat='lantern', holiday='lunar_new_year')

for p in P:
    for r in p['symbol']['rows']:
        for ch in r:
            assert ch == '.' or ch in p['symbol']['legend'], (p['id'], ch)
g2 = [p for p in P if 'holiday' not in p]
assert len(g2) == 32 and len(P) == 40, (len(g2), len(P))
assert len({p['id'] for p in P}) == 40
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'roster.json')
json.dump(P, open(out, 'w'), indent=1)
print('ponies:', len(P), {k: sum(1 for p in g2 if p['kind'] == k) for k in ('earth', 'pegasus', 'unicorn')}, 'holiday:', len(P) - len(g2))
