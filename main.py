#!/usr/bin/env python3
"""One Pound, One Perfect Banana Cake - make.fun entry.

The program writes the complete recipe to $MAKEFUN_OUTPUT_DIR/entry.txt
(default /output). Python 3 standard library only; no dependencies;
the output is identical on every run, and the recipe stays under the
judge's 1000-character cap. One pound (454g) each of flour, butter,
sugar, eggs and bananas keeps the recipe easy to remember and to scale:
halve it for a 450g tin, double it for two tins.
"""

import os

# The recipe text below is the entry itself, written verbatim to entry.txt.
RECIPE = """One-Pound Banana Cake
454g (1 lb) plain flour, 454g (1 lb) soft unsalted butter, 454g (1 lb) caster sugar, 454g (1 lb) eggs (about 9), 454g (1 lb) very ripe bananas, mashed, 2 tsp (9g) baking powder, 1 tsp (4g) vanilla, pinch of salt.
Heat the oven to 180°C (350°F, fan 160°C) and line a 900g loaf tin. Cream butter and sugar 4–5 min until pale and fluffy. Beat in eggs one at a time with the vanilla, then stir in the bananas. Fold in flour, baking powder and salt until just combined. Pour into the tin and bake 55–65 min, until a skewer comes out clean. Cool 10 min in the tin, then turn out.
Variations: fold in 100g dark chocolate chips; or 80g toasted walnuts with 1 tsp (3g) cinnamon.
Tips: use black-peeled, very soft bananas for flavour and moisture; stop mixing once the flour disappears, or the crumb turns tough and the rise suffers; tent with foil if the top browns before the centre is done.
"""


def main():
    out_dir = os.environ.get("MAKEFUN_OUTPUT_DIR", "/output")
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, "entry.txt")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(RECIPE)
    print("wrote %s (%d characters)" % (path, len(RECIPE)))


if __name__ == "__main__":
    main()
